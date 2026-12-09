/**
 * Public signage multilingual legibility audit (#2787).
 *
 * A pure, dependency-free core for an inspection mode. It takes OCR text regions
 * from a replaceable OCR step, detects the script of each region, estimates
 * readability from measured values, and flags signs that may lack a required
 * script, show a much smaller secondary script, disagree on numbers between
 * scripts, or mix scripts inside one word. Findings go to human translators and
 * legal reviewers. It has no storage, network, OCR engine, OpenCV or UI and
 * nothing imports it yet.
 *
 * Layers:
 *   1. Script detection and digit normalisation      detectScripts, normaliseDigits
 *   2. Capture guidance and quality                  captureGuidance, assessCaptureQuality
 *   3. Capture validation, OCR text privacy          validateSignCapture, maskText
 *   4. Readability                                   contrastRatio, scoreReadability
 *   5. Multilingual checks                           checkScripts, checkParity
 *   6. Findings, priority, routing                   auditSign, prioritiseFinding
 *   7. Duplicates, before/after                      clusterSigns, compareSigns
 *   8. Review, permissions, retention, robustness    createAuditWorkspace, authorize, planRetention, evaluateScriptDetection
 *
 * Rules enforced in code:
 *   - A finding is a hint for review. Nothing here says a translation is correct,
 *     that wording is lawful, or that a sign breaks a rule; translation and legal
 *     wording status stay `unverified` until a human reviewer decides.
 *   - OCR text can hold phone numbers, emails, ids and plates. They are masked, and
 *     only short masked text, a hash and the scripts are kept.
 *   - Person, face, vehicle and plate classes are rejected and never recorded.
 *   - Required scripts come from the local authority's own policy. Without it the
 *     sign goes to manual inspection, never to a guess.
 *   - A reviewer needs competence in the script under review.
 *
 * Thresholds and weights are PLACEHOLDERS for tests; an authority sets its own.
 */

import { createAuditLog, createReviewQueue, evaluatePredictions, haversineMeters, PROHIBITED_CLASSES, stableHash } from './roadSignInventoryService.js';

export const SCHEMA_VERSION = 1;
export const RULES_VERSION = 'signage-legibility-rules-1.0.0';
export const MODEL_VERSION_NONE = 'none';

export const SIGN_CLASSES = Object.freeze(['direction', 'warning', 'information', 'shop_front', 'government_notice', 'transit', 'safety']);
export const REGULATORY_CLASSES = Object.freeze(['warning', 'government_notice', 'safety']);
export const ZONES = Object.freeze(['school_zone', 'hospital_zone', 'transit_hub', 'standard']);
export const SCRIPTS = Object.freeze(['Latin', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Arabic']);
export const WEATHER = Object.freeze(['clear', 'overcast', 'rain', 'fog', 'dust']);
export const LIGHTING = Object.freeze(['day', 'dusk', 'night', 'backlit']);
export const DEVICE_CLASSES = Object.freeze(['phone_low', 'phone_mid', 'phone_high', 'tablet', 'dedicated_camera']);
export const ROLES = Object.freeze(['surveyor', 'translator_reviewer', 'legal_reviewer', 'supervisor', 'auditor']);

export const DEFAULT_POLICY = Object.freeze({
  minOcrConfidence: 0.6,
  scriptShareMin: 0.2,
  minSecondarySizeRatio: 0.6,
  mmPerMetre: 25,
  minBlurVariance: 100,
  minBrightness: 50,
  maxBrightness: 220,
  maxGlareFraction: 0.15,
  minSignAreaFraction: 0.15,
  maxSkewDeg: 25,
  maxOcclusion: 0.5,
  maxLocationAccuracyM: 100,
  maxFutureSkewMs: 5 * 60000,
  maxCaptureAgeDays: 400,
  dupRadiusM: 15,
  dupMinJaccard: 0.7,
  compareRadiusM: 20,
  rawMediaDays: 30,
  recordDays: 1095,
});

export const LIMITATIONS = Object.freeze([
  'OCR can miss or misread text, especially in small, curved, stylised or dirty signs.',
  'A script found or not found does not show that a translation is correct or complete.',
  'Wording has not been checked for legal meaning. A legal reviewer must do that.',
  'Accuracy can drop in rain, fog, dust, low light and steep camera angles.',
]);

const GUIDANCE_TEXT = Object.freeze({
  hold_steady: 'Hold the camera steady and wait for focus.',
  more_light: 'Move to better light or wait for daylight.',
  less_light: 'Avoid direct glare; shade the lens.',
  reduce_glare: 'Change position to avoid reflections.',
  fill_frame: 'Step closer so the whole sign fills more of the frame.',
  face_the_sign: 'Stand square to the sign instead of at a sharp angle.',
  clear_view: 'Wait until nothing blocks the sign.',
});

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const PROHIBITED_OUTCOME_RE = /(fine|penalt|legal|verdict|violation|illegal|unauthori[sz]ed|seiz|challan|culprit|owner|occupant|identity)/i;
const PERSONAL_KEY_RE = /(name|email|phone|mobile|address|aadhaar|face|plate|token|password|secret|exif|image|photo|binary|dataurl)/i;
const ALLOWED_KEYS = new Set(['signId', 'surveyId', 'jurisdictionId', 'capturedBy', 'capturedAt', 'location', 'signClass', 'zone', 'deviceClass', 'weather', 'lighting', 'cameraAngleDeg', 'metrics', 'visual', 'ocrModelVersion', 'regions', 'evidenceHold', 'mediaRef']);

export class SignageAuditError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SignageAuditError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new SignageAuditError(code, message);
}

function isNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid_time', `${field} must be a valid time`);
  return ms;
}

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

function policyOf(overrides) {
  if (!overrides) return DEFAULT_POLICY;
  const merged = { ...DEFAULT_POLICY, ...overrides };
  for (const [k, v] of Object.entries(merged)) if (!isNum(v) || v < 0) fail('invalid_policy', `policy.${k} must be a non-negative number`);
  return Object.freeze(merged);
}

/* ------------------------------------------------------------ 1. scripts and digits */

// [first, last, script]. Unicode block ranges.
const SCRIPT_RANGES = Object.freeze([
  [0x0041, 0x005a, 'Latin'], [0x0061, 0x007a, 'Latin'], [0x00c0, 0x024f, 'Latin'],
  [0x0600, 0x06ff, 'Arabic'], [0x0750, 0x077f, 'Arabic'],
  [0x0900, 0x097f, 'Devanagari'], [0x0980, 0x09ff, 'Bengali'], [0x0a00, 0x0a7f, 'Gurmukhi'], [0x0a80, 0x0aff, 'Gujarati'],
  [0x0b00, 0x0b7f, 'Oriya'], [0x0b80, 0x0bff, 'Tamil'], [0x0c00, 0x0c7f, 'Telugu'], [0x0c80, 0x0cff, 'Kannada'], [0x0d00, 0x0d7f, 'Malayalam'],
]);

// First code point of each ten-digit run (digit zero).
const DIGIT_ZEROS = Object.freeze([0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66]);

function isDigitCp(cp) {
  return (cp >= 0x30 && cp <= 0x39) || DIGIT_ZEROS.some((z) => cp >= z && cp <= z + 9);
}

export function scriptOf(cp) {
  if (isDigitCp(cp)) return null;
  for (const [lo, hi, name] of SCRIPT_RANGES) if (cp >= lo && cp <= hi) return name;
  return null;
}

/** Map digits of any supported script to ASCII digits. Other characters are kept. */
export function normaliseDigits(text) {
  let out = '';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    out += zero === undefined ? ch : String(cp - zero);
  }
  return out;
}

/** Count letters per script. Digits, spaces and punctuation are ignored. */
export function detectScripts(text, options = {}) {
  const policy = policyOf(options.policy);
  const counts = {};
  let letters = 0;
  for (const ch of String(text)) {
    const s = scriptOf(ch.codePointAt(0));
    if (s) {
      counts[s] = (counts[s] || 0) + 1;
      letters += 1;
    }
  }
  const shares = {};
  for (const [s, n] of Object.entries(counts)) shares[s] = n / letters;
  const scripts = Object.keys(shares).filter((s) => shares[s] >= policy.scriptShareMin).sort((a, b) => shares[b] - shares[a] || (a < b ? -1 : 1));
  return { letters, counts, shares, scripts, primary: scripts[0] || null };
}

/** Words that mix Latin with an Indic or Arabic script (possible OCR confusion). */
export function mixedScriptWords(text) {
  const words = String(text).split(/[\s.,;:!?()[\]{}"'/\\|_-]+/).filter(Boolean);
  let count = 0;
  for (const w of words) {
    const set = new Set();
    let letters = 0;
    for (const ch of w) {
      const s = scriptOf(ch.codePointAt(0));
      if (s) {
        set.add(s);
        letters += 1;
      }
    }
    if (letters >= 3 && set.size >= 2) count += 1;
  }
  return count;
}

/* ------------------------------------------------------------ 2. guidance and quality */

export function captureGuidance({ lighting, weather } = {}) {
  const steps = ['frame_the_whole_sign', 'stand_square_to_the_sign', 'include_a_fixed_landmark', 'keep_people_and_vehicle_plates_out_of_frame', 'take_one_close_up_of_each_script_block'];
  if (lighting === 'night' || lighting === 'dusk') steps.push('use_steady_support_and_no_flash_towards_people');
  if (lighting === 'backlit') steps.push('step_aside_so_the_sun_is_not_behind_the_sign');
  if (weather === 'rain' || weather === 'fog' || weather === 'dust') steps.push('wipe_lens_and_recapture_when_visibility_improves');
  steps.push('manual_inspection_mode_is_always_available');
  return { steps, manualModeAvailable: true, versions: { rules: RULES_VERSION } };
}

export function assessCaptureQuality(metrics, options = {}) {
  const policy = policyOf(options.policy);
  if (!metrics || typeof metrics !== 'object') return { grade: 'unknown', reasons: ['metrics_missing'], guidance: [] };
  const { blurVariance, meanBrightness, glareFraction, signAreaFraction, skewDeg, occlusionFraction } = metrics;
  if (![blurVariance, meanBrightness, glareFraction, signAreaFraction].every(isNum)) return { grade: 'unknown', reasons: ['metrics_missing'], guidance: [] };
  const reasons = [];
  if (blurVariance < policy.minBlurVariance) reasons.push('blurry');
  if (meanBrightness < policy.minBrightness) reasons.push('too_dark');
  if (meanBrightness > policy.maxBrightness) reasons.push('too_bright');
  if (glareFraction > policy.maxGlareFraction) reasons.push('glare');
  if (signAreaFraction < policy.minSignAreaFraction) reasons.push('sign_too_small_in_frame');
  if (isNum(skewDeg) && Math.abs(skewDeg) > policy.maxSkewDeg) reasons.push('sharp_angle');
  if (isNum(occlusionFraction) && occlusionFraction > policy.maxOcclusion) reasons.push('occluded');
  const map = { blurry: 'hold_steady', too_dark: 'more_light', too_bright: 'less_light', glare: 'reduce_glare', sign_too_small_in_frame: 'fill_frame', sharp_angle: 'face_the_sign', occluded: 'clear_view' };
  const unusable = meanBrightness < 20 || signAreaFraction < 0.02;
  return { grade: unusable ? 'unusable' : reasons.length ? 'retake_recommended' : 'ok', reasons, guidance: [...new Set(reasons.map((r) => map[r]))].map((code) => ({ code, text: GUIDANCE_TEXT[code] })) };
}

/* ------------------------------------------------------------ 3. validation and text privacy */

const MASKS = Object.freeze([
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b/g,
  /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g,
  /(?:\+?\d{1,3}[ -]?)?\b\d{5}[ -]?\d{5}\b/g,
]);

/** Mask emails, vehicle plates, 12-digit ids and phone numbers; keep at most 120 characters. */
export function maskText(text) {
  let t = normaliseDigits(String(text)).replace(/\s+/g, ' ').trim();
  let masked = 0;
  for (const re of MASKS) {
    t = t.replace(re, () => {
      masked += 1;
      return '[masked]';
    });
  }
  return { text: t.slice(0, 120), masked, truncated: t.length > 120 };
}

function scanOutcomeKeys(obj) {
  if (!obj || typeof obj !== 'object') return false;
  return Object.entries(obj).some(([k, v]) => PROHIBITED_OUTCOME_RE.test(k) || scanOutcomeKeys(v));
}

function normaliseTokens(text) {
  return new Set(normaliseDigits(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
}

/**
 * Validate a capture. Unknown keys are dropped, personal-looking keys are dropped
 * and counted, legal-outcome keys reject the capture, and prohibited regions are
 * counted without being described.
 */
export function validateSignCapture(raw, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, issues: ['not_an_object'] };
  if (scanOutcomeKeys(raw)) return { ok: false, issues: ['prohibited_outcome'] };
  const issues = [];
  for (const f of ['signId', 'surveyId', 'jurisdictionId', 'capturedBy']) if (typeof raw[f] !== 'string' || !ID_RE.test(raw[f])) issues.push(`invalid_${f}`);
  let capturedMs = NaN;
  try {
    capturedMs = toMs(raw.capturedAt, 'capturedAt');
    if (capturedMs > nowMs + policy.maxFutureSkewMs) issues.push('captured_in_future');
    if (capturedMs < nowMs - policy.maxCaptureAgeDays * 86400000) issues.push('captured_too_old');
  } catch {
    issues.push('invalid_capturedAt');
  }
  const loc = raw.location;
  if (!loc || !isNum(loc.lat) || !isNum(loc.lng) || Math.abs(loc.lat) > 90 || Math.abs(loc.lng) > 180) issues.push('invalid_location');
  else if (!isNum(loc.accuracyM) || loc.accuracyM < 0) issues.push('invalid_location_accuracy');
  if (!SIGN_CLASSES.includes(raw.signClass)) issues.push('invalid_signClass');
  if (!ZONES.includes(raw.zone)) issues.push('invalid_zone');
  if (!DEVICE_CLASSES.includes(raw.deviceClass)) issues.push('invalid_deviceClass');
  if (!WEATHER.includes(raw.weather)) issues.push('invalid_weather');
  if (!LIGHTING.includes(raw.lighting)) issues.push('invalid_lighting');
  if (!isNum(raw.cameraAngleDeg) || raw.cameraAngleDeg < 0 || raw.cameraAngleDeg > 90) issues.push('invalid_cameraAngleDeg');
  if (raw.ocrModelVersion !== undefined && (typeof raw.ocrModelVersion !== 'string' || !ID_RE.test(raw.ocrModelVersion))) issues.push('invalid_ocrModelVersion');
  if (raw.regions !== undefined && !Array.isArray(raw.regions)) issues.push('invalid_regions');
  if (issues.length) return { ok: false, issues };

  const droppedKeys = Object.keys(raw).filter((k) => !ALLOWED_KEYS.has(k));
  const regions = [];
  let prohibited = 0;
  let invalidRegions = 0;
  let maskedTotal = 0;
  for (const r of raw.regions || []) {
    const cls = r && typeof r.objectClass === 'string' ? r.objectClass.toLowerCase() : '';
    if (PROHIBITED_CLASSES.includes(cls) || /(person|people|face|pedestrian|vehicle|plate|human)/.test(cls)) {
      prohibited += 1;
      continue;
    }
    const h = r && r.heightFraction;
    if (!r || typeof r.regionId !== 'string' || !ID_RE.test(r.regionId) || typeof r.text !== 'string' || r.text.length > 2000 || !isNum(r.confidence) || r.confidence < 0 || r.confidence > 1 || !isNum(h) || h <= 0 || h > 1) {
      invalidRegions += 1;
      continue;
    }
    const m = maskText(r.text);
    maskedTotal += m.masked;
    const det = detectScripts(m.text.replace(/\[masked\]/g, ' '), { policy });
    regions.push({
      regionId: r.regionId,
      text: m.text,
      textHash: stableHash(normaliseDigits(r.text).toLowerCase().replace(/\s+/g, ' ').trim()),
      scripts: det.scripts,
      primaryScript: det.primary,
      mixedScriptWords: mixedScriptWords(m.text),
      confidence: r.confidence,
      heightFraction: h,
    });
  }
  const v = raw.visual && typeof raw.visual === 'object' ? raw.visual : null;
  const visual = v && isNum(v.charHeightMm) && v.charHeightMm > 0 && isNum(v.viewingDistanceM) && v.viewingDistanceM > 0 && Array.isArray(v.fgRgb) && Array.isArray(v.bgRgb) && [...v.fgRgb, ...v.bgRgb].length === 6 && [...v.fgRgb, ...v.bgRgb].every((c) => isNum(c) && c >= 0 && c <= 255)
    ? { charHeightMm: v.charHeightMm, viewingDistanceM: v.viewingDistanceM, fgRgb: [...v.fgRgb], bgRgb: [...v.bgRgb], occlusionFraction: isNum(v.occlusionFraction) ? clamp01(v.occlusionFraction) : 0 }
    : null;
  const sig = regions.map((r) => r.textHash).sort().join('|');
  return {
    ok: true,
    asset: {
      schemaVersion: SCHEMA_VERSION,
      signId: raw.signId,
      surveyId: raw.surveyId,
      jurisdictionId: raw.jurisdictionId,
      capturedBy: raw.capturedBy,
      capturedAt: new Date(capturedMs).toISOString(),
      location: { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM },
      signClass: raw.signClass,
      zone: raw.zone,
      deviceClass: raw.deviceClass,
      weather: raw.weather,
      lighting: raw.lighting,
      cameraAngleDeg: raw.cameraAngleDeg,
      ocrModelVersion: raw.ocrModelVersion || MODEL_VERSION_NONE,
      quality: assessCaptureQuality(raw.metrics, { policy }),
      visual,
      regions,
      textSignature: stableHash(sig),
      redaction: prohibited > 0 ? 'pending' : 'not_needed',
      evidenceHold: raw.evidenceHold === true,
      mediaRef: typeof raw.mediaRef === 'string' && ID_RE.test(raw.mediaRef) ? raw.mediaRef : null,
    },
    flags: loc.accuracyM > policy.maxLocationAccuracyM ? ['low_location_accuracy'] : [],
    droppedKeys: droppedKeys.length,
    personalKeysDropped: droppedKeys.filter((k) => PERSONAL_KEY_RE.test(k)).length,
    prohibitedRegions: prohibited,
    invalidRegions,
    maskedValues: maskedTotal,
  };
}

/* ------------------------------------------------------------ 4. readability */

function relLuminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two RGB colours, 1 to 21. */
export function contrastRatio(fgRgb, bgRgb) {
  const a = relLuminance(fgRgb);
  const b = relLuminance(bgRgb);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Readability from measured values only: contrast, character height against the
 * intended viewing distance, mean OCR confidence and occlusion. Returns a score,
 * its parts and a band. Without measurements the band is `not_assessed`.
 */
export function scoreReadability(asset, options = {}) {
  const policy = policyOf(options.policy);
  const v = asset.visual;
  if (!v || asset.regions.length === 0) return { band: 'not_assessed', score: null, parts: null, reasons: [v ? 'no_text_regions' : 'visual_measurements_missing'] };
  const ratio = contrastRatio(v.fgRgb, v.bgRgb);
  const legibleDistanceM = v.charHeightMm / policy.mmPerMetre;
  const meanConf = asset.regions.reduce((s, r) => s + r.confidence, 0) / asset.regions.length;
  const parts = {
    contrast: clamp01((ratio - 1) / 6),
    size: clamp01(legibleDistanceM / v.viewingDistanceM),
    ocr: meanConf,
    clear: 1 - v.occlusionFraction,
  };
  const score = Math.round((40 * parts.contrast + 30 * parts.size + 15 * parts.ocr + 15 * parts.clear) * 10) / 10;
  let band = score >= 75 ? 'readable' : score >= 55 ? 'degraded' : score >= 35 ? 'poor' : 'unreadable';
  const reasons = [];
  if (ratio < 3) reasons.push('low_contrast');
  if (legibleDistanceM < v.viewingDistanceM) reasons.push('too_small_for_distance');
  if (v.occlusionFraction > policy.maxOcclusion) reasons.push('occluded');
  if (v.occlusionFraction > policy.maxOcclusion && band === 'readable') band = 'degraded';
  if (ratio < 3 && band === 'readable') band = 'degraded';
  return { band, score, parts: { ...parts, contrastRatio: Math.round(ratio * 100) / 100, legibleDistanceM: Math.round(legibleDistanceM * 10) / 10 }, reasons };
}

/* ------------------------------------------------------------ 5. multilingual checks */

/** Which required scripts were found, and which look missing. Needs a local requirement. */
export function checkScripts(asset, requirement, options = {}) {
  const policy = policyOf(options.policy);
  if (!requirement || !Array.isArray(requirement.scripts) || requirement.scripts.length === 0 || !requirement.scripts.every((s) => SCRIPTS.includes(s))) return { state: 'requirements_unknown', required: [], found: [], missing: [] };
  const confident = asset.regions.filter((r) => r.confidence >= policy.minOcrConfidence);
  const found = [...new Set(confident.flatMap((r) => r.scripts))].sort();
  const required = [...new Set(requirement.scripts)].sort();
  const missing = required.filter((s) => !found.includes(s));
  const lowConfidence = asset.regions.length > confident.length;
  const state = asset.regions.length === 0 ? 'no_text_found' : missing.length === 0 ? 'complete' : lowConfidence || asset.quality.grade !== 'ok' ? 'uncertain' : 'possibly_missing';
  return { state, required, found, missing };
}

function digitSet(text) {
  return new Set(normaliseDigits(text).match(/\d+/g) || []);
}

/** Compare regions of different scripts: number agreement and relative size. */
export function checkParity(asset, requirement, options = {}) {
  const policy = policyOf(options.policy);
  const issues = [];
  const byScript = new Map();
  for (const r of asset.regions) {
    if (r.confidence < policy.minOcrConfidence || !r.primaryScript) continue;
    const prev = byScript.get(r.primaryScript) || { heightFraction: 0, digits: new Set() };
    prev.heightFraction = Math.max(prev.heightFraction, r.heightFraction);
    for (const d of digitSet(r.text)) prev.digits.add(d);
    byScript.set(r.primaryScript, prev);
  }
  const entries = [...byScript.entries()].sort((a, b) => b[1].heightFraction - a[1].heightFraction || (a[0] < b[0] ? -1 : 1));
  if (entries.length >= 2) {
    const [, main] = entries[0];
    const withDigits = entries.filter(([, e]) => e.digits.size > 0);
    if (withDigits.length >= 2) {
      const ref = [...withDigits[0][1].digits].sort().join(',');
      if (withDigits.some(([, e]) => [...e.digits].sort().join(',') !== ref)) issues.push('number_mismatch');
    }
    const required = requirement && Array.isArray(requirement.scripts) ? requirement.scripts : null;
    for (const [script, e] of entries.slice(1)) {
      if ((!required || required.includes(script)) && e.heightFraction < main.heightFraction * policy.minSecondarySizeRatio) issues.push(`secondary_script_small:${script}`);
    }
  }
  if (asset.regions.some((r) => r.mixedScriptWords > 0)) issues.push('mixed_script_word');
  return issues;
}

/* ------------------------------------------------------------ 6. findings and routing */

const ZONE_WEIGHT = Object.freeze({ school_zone: 30, hospital_zone: 30, transit_hub: 20, standard: 0 });
const CLASS_WEIGHT = Object.freeze({ safety: 25, warning: 25, government_notice: 15, direction: 10, transit: 10, information: 5, shop_front: 0 });
const FINDING_WEIGHT = Object.freeze({ script_missing: 30, unreadable: 30, poor_readability: 20, number_mismatch: 25, secondary_script_small: 10, mixed_script_word: 10, degraded_readability: 8 });

export function prioritiseFinding(code, asset) {
  const base = code.split(':')[0];
  const score = (ZONE_WEIGHT[asset.zone] || 0) + (CLASS_WEIGHT[asset.signClass] || 0) + (FINDING_WEIGHT[base] || 0);
  return { score, band: score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low', inputs: { zone: asset.zone, signClass: asset.signClass, finding: base } };
}

/**
 * Audit one validated capture. Everything is routed to a human; the route says which.
 * `requirement` is the local policy for this sign: `{ scripts: [...] }`.
 */
export function auditSign(asset, requirement, options = {}) {
  const policy = policyOf(options.policy);
  const ocrAvailable = asset.ocrModelVersion !== MODEL_VERSION_NONE && options.ocrAvailable !== false;
  const readability = scoreReadability(asset, { policy });
  const scripts = checkScripts(asset, requirement, { policy });
  const parity = checkParity(asset, requirement, { policy });
  const codes = [];
  if (scripts.state === 'possibly_missing') codes.push('script_missing');
  codes.push(...parity);
  if (readability.band === 'unreadable') codes.push('unreadable');
  else if (readability.band === 'poor') codes.push('poor_readability');
  else if (readability.band === 'degraded') codes.push('degraded_readability');
  let route;
  let reason;
  if (asset.quality.grade === 'unusable') [route, reason] = ['retake', 'image_unusable'];
  else if (!ocrAvailable) [route, reason] = ['manual_inspection', asset.ocrModelVersion === MODEL_VERSION_NONE ? 'no_ocr_configured' : 'ocr_unavailable'];
  else if (scripts.state === 'requirements_unknown') [route, reason] = ['manual_inspection', 'requirements_unknown'];
  else if (asset.quality.grade === 'unknown') [route, reason] = ['manual_inspection', 'quality_unknown'];
  else if (scripts.state === 'no_text_found') [route, reason] = ['manual_inspection', 'no_text_found'];
  else if (scripts.state === 'uncertain') [route, reason] = ['human_review', 'uncertain_ocr'];
  else if (codes.length) [route, reason] = ['human_review', 'findings'];
  else [route, reason] = ['sample_check', 'no_findings'];
  const findings = codes.map((c) => ({ code: c, priority: prioritiseFinding(c, asset) })).sort((a, b) => b.priority.score - a.priority.score || (a.code < b.code ? -1 : 1));
  return {
    signId: asset.signId,
    route,
    reason,
    findings,
    scripts,
    readability,
    translationStatus: 'unverified',
    legalWordingStatus: 'not_assessed',
    legalReviewNeeded: REGULATORY_CLASSES.includes(asset.signClass),
    staffViewAllowed: asset.redaction === 'applied' || asset.redaction === 'not_needed',
    display: { limitations: [...LIMITATIONS], humanOverride: { available: true, actions: ['approve', 'reject', 'correct'], appealable: true }, manualInspectionModeAvailable: true, advisoryOnly: true, ocrModelVersion: asset.ocrModelVersion },
    requiresHumanReview: true,
    versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION },
  };
}

/** Checklist for manual inspection mode: the inspector fills it in without OCR. */
export function manualChecklist(requirement) {
  const scripts = requirement && Array.isArray(requirement.scripts) ? requirement.scripts : [];
  return { items: [...scripts.map((s) => `is_${s.toLowerCase()}_script_present`), 'is_text_readable_from_the_intended_distance', 'do_numbers_agree_between_scripts', 'is_any_part_blocked_or_damaged'], note: 'Answers are recorded by a human. No translation or legal check is done here.' };
}

/* ------------------------------------------------------------ 7. duplicates and before/after */

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** Group captures of the same physical sign: close together with mostly the same text. */
export function clusterSigns(assets, options = {}) {
  const policy = policyOf(options.policy);
  const sorted = [...assets].sort((x, y) => Date.parse(x.capturedAt) - Date.parse(y.capturedAt) || (x.signId < y.signId ? -1 : 1));
  const tokens = sorted.map((a) => normaliseTokens(a.regions.map((r) => r.text).join(' ')));
  const parent = sorted.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (haversineMeters(sorted[i].location, sorted[j].location) > policy.dupRadiusM) continue;
      const same = sorted[i].textSignature === sorted[j].textSignature || jaccard(tokens[i], tokens[j]) >= policy.dupMinJaccard;
      if (!same) continue;
      const a = find(i);
      const b = find(j);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  }
  const groups = new Map();
  sorted.forEach((a, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(a.signId);
  });
  return [...groups.values()].map((ids) => ({ representative: ids[0], members: ids, size: ids.length }));
}

/** Compare an earlier and a later capture of the same sign. Describes changes only. */
export function compareSigns(before, after, requirement, options = {}) {
  const policy = policyOf(options.policy);
  const reasons = [];
  if (Date.parse(after.capturedAt) <= Date.parse(before.capturedAt)) reasons.push('after_not_later_than_before');
  if (haversineMeters(before.location, after.location) > policy.compareRadiusM) reasons.push('different_location');
  if (reasons.length) return { comparable: false, reasons, advisoryOnly: true };
  const b = auditSign(before, requirement, { policy });
  const a = auditSign(after, requirement, { policy });
  const caveats = [];
  if (before.lighting !== after.lighting) caveats.push('different_lighting');
  if (before.weather !== after.weather) caveats.push('different_weather');
  if (before.deviceClass !== after.deviceClass) caveats.push('different_device');
  if (before.quality.grade !== 'ok' || after.quality.grade !== 'ok') caveats.push('quality_not_ok');
  const bFound = new Set(b.scripts.found);
  return {
    comparable: true,
    caveats,
    trust: caveats.length ? 'reduced' : 'normal',
    scriptsAdded: a.scripts.found.filter((s) => !bFound.has(s)),
    scriptsRemoved: b.scripts.found.filter((s) => !a.scripts.found.includes(s)),
    readability: { before: b.readability.band, after: a.readability.band },
    textChanged: before.textSignature !== after.textSignature,
    note: 'Describes OCR and measurement differences only. A human confirms any change on site.',
    advisoryOnly: true,
  };
}

/* ------------------------------------------------------------ 8. permissions, retention, review, robustness */

const CAPABILITIES = Object.freeze({
  surveyor: ['capture', 'view_own_raw'],
  translator_reviewer: ['view_redacted', 'decide_translation'],
  legal_reviewer: ['view_redacted', 'decide_legal'],
  supervisor: ['view_redacted', 'decide_translation', 'resolve_appeal', 'escalate', 'set_evidence_hold', 'view_audit'],
  auditor: ['view_audit', 'view_metadata'],
});

export function authorize(actor, action, asset) {
  if (!actor || actor.type !== 'human' || typeof actor.id !== 'string' || !ID_RE.test(actor.id)) return { allowed: false, reason: 'human_required' };
  const caps = CAPABILITIES[actor.role];
  if (!caps || !caps.includes(action)) return { allowed: false, reason: 'role_not_permitted' };
  if (asset) {
    if (!Array.isArray(actor.jurisdictionIds) || !actor.jurisdictionIds.includes(asset.jurisdictionId)) return { allowed: false, reason: 'outside_jurisdiction' };
    if (action === 'view_own_raw' && asset.capturedBy !== actor.id) return { allowed: false, reason: 'not_own_capture' };
    if (action === 'view_redacted' && asset.redaction !== 'applied' && asset.redaction !== 'not_needed') return { allowed: false, reason: 'redaction_required' };
  }
  return { allowed: true, reason: 'ok' };
}

export function planRetention(asset, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  const capturedMs = Date.parse(asset.capturedAt);
  const rawDue = capturedMs + policy.rawMediaDays * 86400000;
  const recordDue = capturedMs + policy.recordDays * 86400000;
  return {
    signId: asset.signId,
    rawMedia: asset.evidenceHold ? { action: 'hold', reason: 'evidence_hold' } : { action: nowMs >= rawDue ? 'delete_now' : 'keep', dueAt: new Date(rawDue).toISOString() },
    record: { action: nowMs >= recordDue && !asset.evidenceHold ? 'delete_now' : 'keep', dueAt: new Date(recordDue).toISOString() },
    storedText: 'masked_text_hash_and_scripts_only',
    policyNote: 'Periods are placeholders and need local legal review.',
  };
}

const REVIEW_ROLE_MAP = Object.freeze({ translator_reviewer: ['translator_reviewer', 'supervisor'], legal_reviewer: ['legal_reviewer'] });

/**
 * Review workspace. A translation item needs a reviewer competent in the scripts
 * under review. Regulatory signs also get a separate legal-wording item. Review
 * corrections that hold legal outcomes or identities are refused.
 */
export function createAuditWorkspace({ now, sign } = {}) {
  toMs(typeof now === 'function' ? now() : now, 'now');
  const audit = createAuditLog({ sign });
  const queue = createReviewQueue({ audit, now, roles: REVIEW_ROLE_MAP });
  return {
    audit,
    queue,
    enqueue(result, asset) {
      if (!result || result.route === 'retake') fail('not_reviewable', 'a capture that needs a retake is not queued');
      const scriptsNeeded = [...new Set([...result.scripts.required, ...result.scripts.found])].sort().join(',');
      const summary = { route: result.route, jurisdiction: asset.jurisdictionId, scriptsNeeded, signClass: asset.signClass };
      const items = [queue.enqueue({ subjectId: result.signId, requiredRole: 'translator_reviewer', summary })];
      if (result.legalReviewNeeded) items.push(queue.enqueue({ subjectId: `${result.signId}.legal`, requiredRole: 'legal_reviewer', summary: { ...summary, scriptsNeeded: '' } }));
      return items;
    },
    decide(subjectId, actor, decision, note, correction) {
      if (correction && scanOutcomeKeys(correction)) fail('prohibited_outcome', 'a correction cannot hold a legal outcome or an identity');
      const item = queue.get(subjectId);
      if (!item) fail('not_found', 'no such item');
      if (!actor || !Array.isArray(actor.jurisdictionIds) || !actor.jurisdictionIds.includes(item.summary.jurisdiction)) fail('outside_jurisdiction', 'reviewer is not assigned to this jurisdiction');
      const needed = String(item.summary.scriptsNeeded || '').split(',').filter(Boolean);
      if (needed.length && item.requiredRole === 'translator_reviewer') {
        const have = Array.isArray(actor && actor.scripts) ? actor.scripts : [];
        const lacking = needed.filter((s) => s !== 'Latin' && !have.includes(s));
        if (lacking.length) fail('script_competence_required', `reviewer lacks competence in: ${lacking.join(', ')}`);
      }
      return queue.decide(subjectId, actor, decision, note, correction);
    },
  };
}

/**
 * Per-script detection accuracy. Samples are `{ truthScripts, predictedScripts }`
 * (arrays; `predictedScripts: null` means the system abstained). Slices below
 * `minSupport` get no numbers.
 */
export function evaluateScriptDetection(samples, { minSupport = 10 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  const scripts = [...new Set(samples.flatMap((s) => s.truthScripts))].sort();
  const out = {};
  for (const sc of scripts) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const s of samples) {
      if (s.predictedScripts === null) continue;
      const t = s.truthScripts.includes(sc);
      const p = s.predictedScripts.includes(sc);
      if (t && p) tp += 1;
      else if (p) fp += 1;
      else if (t) fn += 1;
    }
    const support = tp + fn;
    out[sc] = support < minSupport ? { support, precision: null, recall: null, insufficientSupport: true } : { support, precision: tp + fp ? tp / (tp + fp) : null, recall: tp / support, insufficientSupport: false };
  }
  return { perScript: out, abstained: samples.filter((s) => s.predictedScripts === null).length, total: samples.length, minSupport, note: 'Metrics describe only the supplied samples. They are not a claim about real-world performance.' };
}

const REQUIRED_COVERAGE = Object.freeze({ weather: ['clear', 'rain', 'fog'], lighting: ['day', 'dusk', 'night'], deviceClass: ['phone_low', 'phone_mid', 'phone_high'], angleBand: ['frontal', 'oblique', 'steep'] });

export function angleBand(deg) {
  if (!isNum(deg) || deg < 0 || deg > 90) return 'steep';
  return deg < 15 ? 'frontal' : deg < 35 ? 'oblique' : 'steep';
}

function macroRecall(slice) {
  const vals = Object.values(slice.perClass).filter((m) => m.recall !== null && m.support > 0).map((m) => m.recall);
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

/**
 * Robustness across weather, lighting, device class and camera angle for the
 * readability band (or any label). Samples: `{ truth, predicted, weather, lighting, deviceClass, angleBand }`.
 */
export function evaluateRobustness(samples, { minSupport = 10 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  const classes = [...new Set(samples.map((s) => s.truth))].sort();
  const dimensions = {};
  for (const dim of Object.keys(REQUIRED_COVERAGE)) {
    const rep = evaluatePredictions(samples.map((s) => ({ truth: s.truth, predicted: s.predicted, subgroup: s[dim] || 'unspecified' })), { classes, minSupport });
    dimensions[dim] = {};
    for (const [value, slice] of Object.entries(rep.bySubgroup)) dimensions[dim][value] = { n: slice.n, abstained: slice.abstained, macroRecall: slice.insufficientSupport ? null : macroRecall(slice), insufficientSupport: !!slice.insufficientSupport };
  }
  return { classes, dimensions, minSupport, total: samples.length, note: 'Metrics describe only the supplied samples. They are not a claim about real-world performance.' };
}

/** Fail-closed gate: missing or thin slices, low recall or a large gap are listed. */
export function checkRobustness(report, { maxRecallGap = 0.15, minMacroRecall = 0.8 } = {}) {
  const problems = [];
  for (const [dim, required] of Object.entries(REQUIRED_COVERAGE)) {
    const slices = report.dimensions[dim] || {};
    const recalls = [];
    for (const value of required) {
      const s = slices[value];
      if (!s) problems.push(`${dim}:${value}:coverage_missing`);
      else if (s.insufficientSupport || s.macroRecall === null) problems.push(`${dim}:${value}:insufficient_support`);
      else {
        recalls.push(s.macroRecall);
        if (s.macroRecall < minMacroRecall) problems.push(`${dim}:${value}:recall_below_target`);
      }
    }
    if (recalls.length > 1 && Math.max(...recalls) - Math.min(...recalls) > maxRecallGap) problems.push(`${dim}:recall_gap_exceeds_limit`);
  }
  return { pass: problems.length === 0, problems };
}

/* ------------------------------------------------------------ pipeline */

/** Validate, audit and plan retention for one raw capture. Rejected captures return only issue codes. */
export function processSignCapture(raw, requirements, options = {}) {
  const v = validateSignCapture(raw, options.now, options);
  if (!v.ok) return { ok: false, issues: v.issues };
  const requirement = requirements ? requirements[v.asset.jurisdictionId] : null;
  const result = auditSign(v.asset, requirement, options);
  return { ok: true, asset: v.asset, flags: v.flags, result, manualChecklist: result.route === 'manual_inspection' ? manualChecklist(requirement) : null, guidanceOnRetake: v.asset.quality.guidance, retention: planRetention(v.asset, options.now, options), prohibitedRegions: v.prohibitedRegions, maskedValues: v.maskedValues, droppedKeys: v.droppedKeys };
}
