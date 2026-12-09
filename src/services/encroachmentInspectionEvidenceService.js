/**
 * Encroachment and right-of-way inspection evidence manager (#2786).
 *
 * A pure, dependency-free core for an authorised inspection workflow. It organises
 * field captures (location, time, device, conditions, survey and notice references),
 * checks image quality, routes detections deterministically, clusters duplicates,
 * compares before and after captures, plans retention, controls access and builds
 * an escalation request. It has no storage, network, OpenCV or UI and nothing
 * imports it yet.
 *
 * Layers:
 *   1. Capture guidance and image-quality checks   captureGuidance, assessImageQuality
 *   2. Capture validation and privacy gate         validateCapture
 *   3. Deterministic routing, advisory display     routeCapture, buildDisplay
 *   4. Duplicate clustering, before/after compare  clusterDuplicates, compareBeforeAfter
 *   5. Permissions, retention, escalation          authorize, planRetention, buildEscalation
 *   6. Human review, audit, robustness evaluation  createInspectionWorkspace, evaluateRobustness
 *
 * Rules enforced in code:
 *   - A model flags objects only. It never identifies occupants or owners and never
 *     decides legality. Any legal-outcome field (fine, violation, notice outcome,
 *     owner, occupant) is rejected as `prohibited_outcome`.
 *   - Person, face, vehicle and plate classes are rejected and never recorded; the
 *     capture is only marked as needing redaction before any staff view.
 *   - Every result needs a human decision. Manual inspection mode works with no model.
 *   - Raw media is short-lived; the audit trail never holds image content or free text.
 *
 * Thresholds, role names and retention periods are PLACEHOLDERS for tests; the
 * authority must set them and have them reviewed locally.
 */

import {
  PROHIBITED_CLASSES,
  createAuditLog,
  createReviewQueue,
  evaluatePredictions,
  haversineMeters,
  headingDiff,
} from './roadSignInventoryService.js';

export const SCHEMA_VERSION = 1;
export const RULES_VERSION = 'encroachment-evidence-rules-1.0.0';
export const MODEL_VERSION_NONE = 'none';

export const OBJECT_CLASSES = Object.freeze(['temporary_structure', 'stacked_material', 'signboard', 'barrier', 'fixed_extension', 'unclassified_object']);
export const WEATHER = Object.freeze(['clear', 'overcast', 'rain', 'fog', 'dust']);
export const LIGHTING = Object.freeze(['day', 'dusk', 'night', 'backlit']);
export const DEVICE_CLASSES = Object.freeze(['phone_low', 'phone_mid', 'phone_high', 'tablet', 'dedicated_camera']);
export const ANGLE_BANDS = Object.freeze(['frontal', 'oblique', 'steep']);
export const ROLES = Object.freeze(['field_inspector', 'reviewer', 'supervisor', 'auditor']);

export const DEFAULT_POLICY = Object.freeze({
  acceptConfidence: 0.8,
  reviewConfidence: 0.5,
  maxLocationAccuracyM: 100,
  maxFutureSkewMs: 5 * 60000,
  maxCaptureAgeDays: 400,
  minBlurVariance: 100,
  minBrightness: 50,
  maxBrightness: 220,
  minContrast: 20,
  maxGlareFraction: 0.15,
  minShortSidePx: 720,
  maxTiltDeg: 25,
  unusableBrightness: 20,
  unusableShortSidePx: 240,
  dupRadiusM: 25,
  dupMaxHamming: 8,
  dupSameBurstMs: 30000,
  dupMaxGapMs: 24 * 3600000,
  compareRadiusM: 30,
  compareMaxHeadingDiff: 45,
  compareMinGapMs: 3600000,
  rawMediaDays: 30,
  rejectedMediaDays: 7,
  recordDays: 1095,
});

export const LIMITATIONS = Object.freeze([
  'The model only suggests that an object may be present. It cannot tell who owns or occupies it.',
  'The model cannot tell whether an object is lawful. Only an authorised officer can decide that.',
  'Accuracy can drop in rain, fog, dust, low light, strong backlight and steep camera angles.',
  'A flagged object may be a temporary or permitted item. Confirm on site.',
]);

const GUIDANCE_TEXT = Object.freeze({
  hold_steady: 'Hold the camera steady and wait for focus.',
  more_light: 'Move to better light or wait for daylight.',
  less_light: 'Avoid direct glare; shade the lens.',
  reduce_glare: 'Change position to avoid reflections and bright sources.',
  move_closer_or_higher_res: 'Move closer or use a higher resolution.',
  level_camera: 'Keep the camera level with the road edge.',
  low_contrast: 'Capture a view with a clear background behind the object.',
  improve_location_fix: 'Wait for a better location fix, then capture again.',
});

const BASE_STEPS = Object.freeze([
  'frame_whole_site_first',
  'include_fixed_landmark_for_reference',
  'photograph_from_the_public_side_only',
  'keep_people_and_vehicle_plates_out_of_frame',
  'capture_close_up_after_wide_view',
  'note_survey_reference_if_known',
]);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/;
const HASH_RE = /^[0-9a-f]{16}$/;
const PROHIBITED_OUTCOME_RE = /(fine|penalt|legal|verdict|violation|illegal|unauthori[sz]ed|demoli|seiz|challan|occupant|owner|identity|culprit)/i;
const PERSONAL_KEY_RE = /(name|email|phone|mobile|address|aadhaar|face|plate|token|password|secret|exif|image|photo|binary|dataurl)/i;
const ALLOWED_KEYS = new Set([
  'assetId', 'inspectionId', 'jurisdictionId', 'capturedBy', 'capturedAt', 'location', 'cameraHeadingDeg', 'cameraAngleDeg',
  'deviceClass', 'weather', 'lighting', 'surveyRef', 'noticeRef', 'metrics', 'perceptualHash', 'modelVersion',
  'detections', 'redaction', 'evidenceHold', 'mediaRef',
]);

export class EncroachmentEvidenceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'EncroachmentEvidenceError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new EncroachmentEvidenceError(code, message);
}

function isNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid_time', `${field} must be a valid time`);
  return ms;
}

function policyOf(overrides) {
  if (!overrides) return DEFAULT_POLICY;
  const merged = { ...DEFAULT_POLICY, ...overrides };
  for (const [k, v] of Object.entries(merged)) if (!isNum(v) || v < 0) fail('invalid_policy', `policy.${k} must be a non-negative number`);
  if (merged.reviewConfidence > merged.acceptConfidence) fail('invalid_policy', 'reviewConfidence cannot exceed acceptConfidence');
  return Object.freeze(merged);
}

export function angleBand(deg) {
  if (!isNum(deg) || deg < 0 || deg > 90) return 'steep';
  if (deg < 15) return 'frontal';
  return deg < 35 ? 'oblique' : 'steep';
}

/* ------------------------------------------------------------ 1. guidance and quality */

/** Plain step codes for the capture screen. The UI renders them in the user's language. */
export function captureGuidance({ lighting, weather, deviceClass } = {}) {
  const steps = [...BASE_STEPS];
  if (lighting === 'night' || lighting === 'dusk') steps.push('use_steady_support_and_avoid_flash_on_people');
  if (lighting === 'backlit') steps.push('step_aside_so_the_sun_is_not_behind_the_object');
  if (weather === 'rain' || weather === 'fog' || weather === 'dust') steps.push('wipe_lens_and_recapture_when_visibility_improves');
  if (deviceClass === 'phone_low') steps.push('tap_to_focus_and_hold_still');
  steps.push('manual_inspection_mode_is_always_available');
  return { steps, manualModeAvailable: true, versions: { rules: RULES_VERSION } };
}

/**
 * Check image-quality measurements. The numbers come from an upstream image step
 * (for example OpenCV); this function only applies thresholds. Missing numbers
 * mean `unknown`, which routes to manual inspection rather than a guess.
 */
export function assessImageQuality(metrics, options = {}) {
  const policy = policyOf(options.policy);
  if (!metrics || typeof metrics !== 'object') return { grade: 'unknown', reasons: ['metrics_missing'], guidance: [] };
  const { blurVariance, meanBrightness, contrastStd, glareFraction, widthPx, heightPx, tiltDeg } = metrics;
  const reasons = [];
  let unusable = false;
  const known = [blurVariance, meanBrightness, contrastStd, glareFraction, widthPx, heightPx].every(isNum);
  if (!known) return { grade: 'unknown', reasons: ['metrics_missing'], guidance: [] };
  if (blurVariance < policy.minBlurVariance) reasons.push('blurry');
  if (meanBrightness < policy.minBrightness) reasons.push('too_dark');
  if (meanBrightness > policy.maxBrightness) reasons.push('too_bright');
  if (meanBrightness < policy.unusableBrightness) unusable = true;
  if (contrastStd < policy.minContrast) reasons.push('low_contrast');
  if (glareFraction > policy.maxGlareFraction) reasons.push('glare');
  const shortSide = Math.min(widthPx, heightPx);
  if (shortSide < policy.minShortSidePx) reasons.push('low_resolution');
  if (shortSide < policy.unusableShortSidePx) unusable = true;
  if (isNum(tiltDeg) && Math.abs(tiltDeg) > policy.maxTiltDeg) reasons.push('tilted');
  const map = { blurry: 'hold_steady', too_dark: 'more_light', too_bright: 'less_light', low_contrast: 'low_contrast', glare: 'reduce_glare', low_resolution: 'move_closer_or_higher_res', tilted: 'level_camera' };
  const guidance = [...new Set(reasons.map((r) => map[r]))].map((code) => ({ code, text: GUIDANCE_TEXT[code] }));
  return { grade: unusable ? 'unusable' : reasons.length ? 'retake_recommended' : 'ok', reasons, guidance };
}

/* ------------------------------------------------------------ 2. capture validation */

function scanOutcomeKeys(obj, path = '') {
  if (!obj || typeof obj !== 'object') return null;
  for (const [k, v] of Object.entries(obj)) {
    if (PROHIBITED_OUTCOME_RE.test(k)) return `${path}${k}`;
    const inner = scanOutcomeKeys(v, `${path}${k}.`);
    if (inner) return inner;
  }
  return null;
}

/**
 * Validate one capture. Returns `{ ok, asset, issues, droppedKeys, prohibitedDetections,
 * redactionRequired }`. Unknown keys are dropped. Personal-looking keys are dropped
 * and counted. Legal-outcome keys reject the whole capture.
 */
export function validateCapture(raw, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  const issues = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, issues: ['not_an_object'], asset: null };
  const bad = scanOutcomeKeys(raw);
  if (bad) return { ok: false, issues: ['prohibited_outcome'], asset: null };
  const droppedKeys = Object.keys(raw).filter((k) => !ALLOWED_KEYS.has(k));
  const personalDropped = droppedKeys.filter((k) => PERSONAL_KEY_RE.test(k)).length;
  for (const f of ['assetId', 'inspectionId', 'jurisdictionId', 'capturedBy']) if (typeof raw[f] !== 'string' || !ID_RE.test(raw[f])) issues.push(`invalid_${f}`);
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
  if (!DEVICE_CLASSES.includes(raw.deviceClass)) issues.push('invalid_deviceClass');
  if (!WEATHER.includes(raw.weather)) issues.push('invalid_weather');
  if (!LIGHTING.includes(raw.lighting)) issues.push('invalid_lighting');
  if (!isNum(raw.cameraAngleDeg) || raw.cameraAngleDeg < 0 || raw.cameraAngleDeg > 90) issues.push('invalid_cameraAngleDeg');
  if (raw.cameraHeadingDeg !== undefined && (!isNum(raw.cameraHeadingDeg) || raw.cameraHeadingDeg < 0 || raw.cameraHeadingDeg >= 360)) issues.push('invalid_cameraHeadingDeg');
  for (const f of ['surveyRef', 'noticeRef']) if (raw[f] !== undefined && (typeof raw[f] !== 'string' || !REF_RE.test(raw[f]))) issues.push(`invalid_${f}`);
  if (raw.perceptualHash !== undefined && (typeof raw.perceptualHash !== 'string' || !HASH_RE.test(raw.perceptualHash))) issues.push('invalid_perceptualHash');
  if (raw.modelVersion !== undefined && (typeof raw.modelVersion !== 'string' || !REF_RE.test(raw.modelVersion))) issues.push('invalid_modelVersion');
  if (raw.redaction !== undefined && !['not_needed', 'pending', 'applied', 'failed'].includes(raw.redaction)) issues.push('invalid_redaction');
  if (raw.detections !== undefined && !Array.isArray(raw.detections)) issues.push('invalid_detections');
  if (issues.length) return { ok: false, issues, asset: null };

  const detections = [];
  let prohibited = 0;
  let invalidDetections = 0;
  for (const d of raw.detections || []) {
    const cls = d && typeof d.objectClass === 'string' ? d.objectClass.toLowerCase() : '';
    if (PROHIBITED_CLASSES.includes(cls) || /(person|people|face|pedestrian|vehicle|plate|human)/.test(cls)) {
      prohibited += 1;
      continue;
    }
    const box = d && d.bbox;
    const boxOk = box && ['x', 'y', 'w', 'h'].every((k) => isNum(box[k])) && box.x >= 0 && box.y >= 0 && box.w > 0 && box.h > 0 && box.x + box.w <= 1.000001 && box.y + box.h <= 1.000001;
    if (!d || typeof d.detectionId !== 'string' || !ID_RE.test(d.detectionId) || !OBJECT_CLASSES.includes(cls) || !isNum(d.confidence) || d.confidence < 0 || d.confidence > 1 || !boxOk) {
      invalidDetections += 1;
      continue;
    }
    detections.push({ detectionId: d.detectionId, objectClass: cls, confidence: d.confidence, bbox: { x: box.x, y: box.y, w: box.w, h: box.h } });
  }
  const redactionRequired = prohibited > 0;
  const redaction = raw.redaction || (redactionRequired ? 'pending' : 'not_needed');
  const asset = {
    schemaVersion: SCHEMA_VERSION,
    assetId: raw.assetId,
    inspectionId: raw.inspectionId,
    jurisdictionId: raw.jurisdictionId,
    capturedBy: raw.capturedBy,
    capturedAt: new Date(capturedMs).toISOString(),
    location: { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM },
    cameraHeadingDeg: raw.cameraHeadingDeg === undefined ? null : raw.cameraHeadingDeg,
    cameraAngleDeg: raw.cameraAngleDeg,
    angleBand: angleBand(raw.cameraAngleDeg),
    deviceClass: raw.deviceClass,
    weather: raw.weather,
    lighting: raw.lighting,
    surveyRef: raw.surveyRef || null,
    noticeRef: raw.noticeRef || null,
    perceptualHash: raw.perceptualHash || null,
    modelVersion: raw.modelVersion || MODEL_VERSION_NONE,
    quality: assessImageQuality(raw.metrics, { policy }),
    detections,
    redaction: redactionRequired && redaction === 'not_needed' ? 'pending' : redaction,
    evidenceHold: raw.evidenceHold === true,
    mediaRef: typeof raw.mediaRef === 'string' && REF_RE.test(raw.mediaRef) ? raw.mediaRef : null,
  };
  const flags = [];
  if (loc.accuracyM > policy.maxLocationAccuracyM) flags.push('low_location_accuracy');
  if (!asset.surveyRef) flags.push('no_survey_reference');
  return { ok: true, asset, issues: [], flags, droppedKeys: droppedKeys.length, personalKeysDropped: personalDropped, prohibitedDetections: prohibited, invalidDetections, redactionRequired };
}

/* ------------------------------------------------------------ 3. routing and display */

/**
 * Route a validated capture. Everything still goes to a human. The route only
 * decides which queue and how the capture is described.
 */
export function routeCapture(asset, options = {}) {
  const policy = policyOf(options.policy);
  const modelAvailable = asset.modelVersion !== MODEL_VERSION_NONE && options.inferenceAvailable !== false;
  const counts = { candidate: 0, review: 0, discarded: 0 };
  const kept = [];
  for (const d of asset.detections) {
    const disposition = d.confidence >= policy.acceptConfidence ? 'candidate' : d.confidence >= policy.reviewConfidence ? 'review' : 'discard';
    counts[disposition === 'discard' ? 'discarded' : disposition] += 1;
    if (disposition !== 'discard') kept.push({ ...d, disposition });
  }
  const qualityVerdict = asset.quality.grade;
  let route;
  let reason;
  if (qualityVerdict === 'unusable') {
    route = 'retake';
    reason = 'image_unusable';
  } else if (!modelAvailable) {
    route = 'manual_inspection';
    reason = asset.modelVersion === MODEL_VERSION_NONE ? 'no_model_configured' : 'inference_unavailable';
  } else if (qualityVerdict === 'unknown') {
    route = 'manual_inspection';
    reason = 'quality_unknown';
  } else if (counts.candidate > 0 && qualityVerdict === 'ok') {
    route = 'human_review_priority';
    reason = 'high_confidence_candidates';
  } else if (kept.length > 0) {
    route = 'human_review';
    reason = qualityVerdict === 'ok' ? 'moderate_confidence' : 'quality_downgrade';
  } else {
    route = 'manual_inspection';
    reason = 'nothing_flagged';
  }
  const staffViewAllowed = asset.redaction === 'applied' || asset.redaction === 'not_needed';
  return { assetId: asset.assetId, route, reason, detections: kept, counts, staffViewAllowed, requiresHumanReview: true, versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION, model: asset.modelVersion } };
}

/** What the screen must show next to any model output: confidence, uncertainty, limits, override. */
export function buildDisplay(routing) {
  return {
    items: routing.detections.map((d) => ({
      detectionId: d.detectionId,
      objectClass: d.objectClass,
      confidence: Math.round(d.confidence * 100) / 100,
      uncertainty: Math.round((1 - d.confidence) * 100) / 100,
      label: 'possible_object_not_a_legal_finding',
    })),
    limitations: [...LIMITATIONS],
    modelVersion: routing.versions.model,
    humanOverride: { available: true, actions: ['approve', 'reject', 'correct'], appealable: true },
    manualInspectionModeAvailable: true,
    advisoryOnly: true,
  };
}

/* ------------------------------------------------------------ 4. clustering and comparison */

function hamming(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}

function isDuplicate(a, b, policy) {
  if (haversineMeters(a.location, b.location) > policy.dupRadiusM) return false;
  const gap = Math.abs(Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
  if (gap > policy.dupMaxGapMs) return false;
  if (a.perceptualHash && b.perceptualHash) return hamming(a.perceptualHash, b.perceptualHash) <= policy.dupMaxHamming;
  return gap <= policy.dupSameBurstMs;
}

/** Group near-identical captures. The earliest capture is the representative. Deterministic. */
export function clusterDuplicates(assets, options = {}) {
  const policy = policyOf(options.policy);
  const sorted = [...assets].sort((x, y) => Date.parse(x.capturedAt) - Date.parse(y.capturedAt) || (x.assetId < y.assetId ? -1 : 1));
  const parent = sorted.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (isDuplicate(sorted[i], sorted[j], policy)) {
        const a = find(i);
        const b = find(j);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
  }
  const groups = new Map();
  sorted.forEach((a, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(a.assetId);
  });
  return [...groups.values()].map((ids) => ({ representative: ids[0], members: ids, size: ids.length }));
}

function classSet(asset) {
  const m = new Map();
  for (const d of asset.detections) if (d.confidence >= DEFAULT_POLICY.reviewConfidence) m.set(d.objectClass, (m.get(d.objectClass) || 0) + 1);
  return m;
}

/**
 * Compare a before and an after capture of the same spot. The result describes what
 * the model flagged in each, never what is lawful, and lists caveats that reduce
 * how far the comparison can be trusted.
 */
export function compareBeforeAfter(before, after, options = {}) {
  const policy = policyOf(options.policy);
  const reasons = [];
  if (Date.parse(after.capturedAt) - Date.parse(before.capturedAt) < policy.compareMinGapMs) reasons.push('after_not_later_than_before');
  if (haversineMeters(before.location, after.location) > policy.compareRadiusM) reasons.push('different_location');
  if (before.cameraHeadingDeg !== null && after.cameraHeadingDeg !== null && headingDiff(before.cameraHeadingDeg, after.cameraHeadingDeg) > policy.compareMaxHeadingDiff) reasons.push('different_viewpoint');
  if (reasons.length) return { comparable: false, reasons, advisoryOnly: true };
  const caveats = [];
  if (before.lighting !== after.lighting) caveats.push('different_lighting');
  if (before.weather !== after.weather) caveats.push('different_weather');
  if (before.deviceClass !== after.deviceClass) caveats.push('different_device');
  if (before.angleBand !== after.angleBand) caveats.push('different_camera_angle');
  if (before.quality.grade !== 'ok' || after.quality.grade !== 'ok') caveats.push('quality_not_ok');
  const b = classSet(before);
  const a = classSet(after);
  const changes = [];
  for (const cls of [...new Set([...b.keys(), ...a.keys()])].sort()) {
    const nb = b.get(cls) || 0;
    const na = a.get(cls) || 0;
    changes.push({ objectClass: cls, before: nb, after: na, change: na < nb ? 'fewer_flagged' : na > nb ? 'more_flagged' : 'same' });
  }
  return { comparable: true, caveats, changes, trust: caveats.length ? 'reduced' : 'normal', note: 'Describes model flags only. A human inspector confirms any change on site.', advisoryOnly: true };
}

/* ------------------------------------------------------------ 5. permissions, retention, escalation */

const CAPABILITIES = Object.freeze({
  field_inspector: ['capture', 'view_own_raw', 'request_retake'],
  reviewer: ['view_redacted', 'decide', 'override', 'request_retake'],
  supervisor: ['view_redacted', 'decide', 'override', 'resolve_appeal', 'escalate', 'set_evidence_hold', 'view_audit'],
  auditor: ['view_audit', 'view_metadata'],
});

/** Role and jurisdiction check. Staff cannot view media until redaction is applied. */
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

/**
 * Retention plan for one asset. It only says what to do and when; the caller
 * performs deletion. A human evidence hold pauses raw-media deletion.
 */
export function planRetention(asset, state, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  const day = 86400000;
  const capturedMs = Date.parse(asset.capturedAt);
  const decidedMs = state && state.decidedAt ? toMs(state.decidedAt, 'decidedAt') : null;
  let rawDays = policy.rawMediaDays;
  let base = capturedMs;
  if (decidedMs !== null && state.decision === 'reject') {
    rawDays = policy.rejectedMediaDays;
    base = decidedMs;
  }
  const rawDue = base + rawDays * day;
  const recordDue = capturedMs + policy.recordDays * day;
  const raw = asset.evidenceHold ? { action: 'hold', reason: 'evidence_hold' } : nowMs >= rawDue ? { action: 'delete_now', dueAt: new Date(rawDue).toISOString() } : { action: 'keep', dueAt: new Date(rawDue).toISOString() };
  const record = nowMs >= recordDue && !asset.evidenceHold ? { action: 'delete_now', dueAt: new Date(recordDue).toISOString() } : { action: 'keep', dueAt: new Date(recordDue).toISOString() };
  return { assetId: asset.assetId, rawMedia: raw, record, derivedMetadataOnly: 'no_image_content_in_audit_trail', policyNote: 'Periods are placeholders and need local legal review.' };
}

/** Escalation request built from a human-decided review item. It is never a legal finding. */
export function buildEscalation(reviewItem, options = {}) {
  if (!reviewItem || !['approved', 'corrected'].includes(reviewItem.status)) fail('human_approval_required', 'escalation needs a human approved or corrected review item');
  if (reviewItem.appeal && reviewItem.appeal.status === 'open') fail('appeal_open', 'resolve the open appeal first');
  const clusterSize = Number.isInteger(options.clusterSize) ? options.clusterSize : 1;
  const level = options.urgentSafety === true ? 'supervisor_same_day' : clusterSize >= 3 ? 'supervisor' : 'field_inspector_site_visit';
  return {
    subjectId: reviewItem.subjectId,
    action: 'request_site_inspection',
    level,
    path: ['field_inspector_site_visit', 'supervisor', 'authority_officer'],
    note: 'Inspection request only. No notice, fine, removal or legal finding is created here.',
    versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION },
  };
}

/* ------------------------------------------------------------ 6. workspace and evaluation */

export const REVIEW_ROLE_MAP = Object.freeze({ reviewer: ['reviewer', 'supervisor'], supervisor: ['supervisor'] });

/** Audit log plus review queue. Corrections that contain legal-outcome keys are refused. */
export function createInspectionWorkspace({ now, sign } = {}) {
  toMs(typeof now === 'function' ? now() : now, 'now');
  const audit = createAuditLog({ sign });
  const queue = createReviewQueue({ audit, now, roles: REVIEW_ROLE_MAP });
  return {
    audit,
    queue,
    enqueue(routing, asset) {
      if (!routing || routing.route === 'retake') fail('not_reviewable', 'a capture that needs a retake is not queued');
      return queue.enqueue({ subjectId: routing.assetId, requiredRole: 'reviewer', summary: { route: routing.route, jurisdiction: asset.jurisdictionId, captured: asset.capturedAt.slice(0, 10) } });
    },
    decide(subjectId, actor, decision, note, correction) {
      if (correction && scanOutcomeKeys(correction)) fail('prohibited_outcome', 'a correction cannot hold a legal outcome or an identity');
      return queue.decide(subjectId, actor, decision, note, correction);
    },
  };
}

const REQUIRED_COVERAGE = Object.freeze({
  weather: ['clear', 'rain', 'fog'],
  lighting: ['day', 'dusk', 'night'],
  deviceClass: ['phone_low', 'phone_mid', 'phone_high'],
  angleBand: ['frontal', 'oblique', 'steep'],
});

function macroRecall(slice) {
  const vals = Object.values(slice.perClass).filter((m) => m.recall !== null && m.support > 0).map((m) => m.recall);
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

/**
 * Robustness report across weather, lighting, device class and camera angle.
 * Each sample is `{ truth, predicted, weather, lighting, deviceClass, angleBand, quality }`;
 * `predicted: null` means the system abstained. Describes only the supplied samples.
 */
export function evaluateRobustness(samples, { minSupport = 10 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  const classes = [...new Set(samples.map((s) => s.truth))].sort();
  const dimensions = {};
  for (const dim of Object.keys(REQUIRED_COVERAGE)) {
    const rep = evaluatePredictions(samples.map((s) => ({ truth: s.truth, predicted: s.predicted, quality: s.quality, subgroup: s[dim] || 'unspecified' })), { classes, minSupport });
    const slices = {};
    for (const [value, slice] of Object.entries(rep.bySubgroup)) slices[value] = { n: slice.n, abstained: slice.abstained, macroRecall: slice.insufficientSupport ? null : macroRecall(slice), insufficientSupport: !!slice.insufficientSupport };
    dimensions[dim] = slices;
  }
  return { classes, dimensions, minSupport, total: samples.length, note: 'Metrics describe only the supplied samples. They are not a claim about real-world performance.' };
}

/** Fail-closed robustness gate: missing coverage, thin slices or a large recall gap all fail. */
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

/**
 * Process one raw capture end to end: validate, route, display, retention.
 * Rejected captures return only issue codes.
 */
export function processCapture(raw, options = {}) {
  const { now } = options;
  const v = validateCapture(raw, now, options);
  if (!v.ok) return { ok: false, issues: v.issues };
  const routing = routeCapture(v.asset, options);
  return {
    ok: true,
    asset: v.asset,
    flags: v.flags,
    routing,
    display: buildDisplay(routing),
    guidanceOnRetake: v.asset.quality.guidance,
    retention: planRetention(v.asset, null, now, options),
    redactionRequired: v.redactionRequired,
    prohibitedDetections: v.prohibitedDetections,
    droppedKeys: v.droppedKeys,
  };
}
