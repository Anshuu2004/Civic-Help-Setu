/**
 * Pothole repair quality verification with before-after image alignment (#2780).
 *
 * A pure, dependency-free, in-process core that judges whether an authorised before and after
 * pair of repair photographs supports "the defect is repaired". The image work itself (OpenCV
 * registration, defect segmentation) is done by a worker; this module takes its numbers, checks
 * the evidence for integrity, registration quality and weather, light and angle mismatch,
 * computes a residual-defect interval, and produces an ADVISORY verdict. A named inspector must
 * sign off every case. Nothing here accepts a repair, releases a payment, issues a penalty or
 * makes a legal finding on its own.
 *
 * Relationship to `potholeDetectionService` (#2738): that module triages new defect reports
 * from citizens. This module starts from a completed repair job and compares two captures of
 * the same spot. It shares no code and imports nothing from it; a job may carry the triage
 * defect id as an opaque reference.
 *
 * Thresholds are SYNTHETIC placeholders. The operator sets real values after evaluating its own
 * worker and cameras. No raw images are held (hashes and metrics only), no people or plates are
 * analysed, and captures must carry a redaction attestation.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const SCHEMA_VERSION = 'repair-verify/1';
export const POLICY_VERSION = 'repair-verify-policy/2026.12.08';

const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

export class RepairVerifyError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'RepairVerifyError';
    this.code = code;
  }
}

export const VERDICTS = Object.freeze(['repair_likely_complete', 'residual_defect_likely', 'inconclusive_registration', 'inconclusive_conditions', 'inconclusive_segmentation', 'evidence_rejected']);
export const MISMATCH_KINDS = Object.freeze(['weather', 'lighting', 'angle', 'surface']);
export const CAPTURER_ROLES = Object.freeze(['inspector', 'citizen', 'contractor']);
export const SIGN_OFFS = Object.freeze(['accept_repair', 'reject_repair', 'request_reinspection']);
export const SLICE_ENUMS = Object.freeze({ lighting: ['day', 'dusk', 'night'], weather: ['clear', 'rain', 'fog'], surface: ['dry', 'wet'], angle: ['aligned', 'moderate', 'large'] });

export const DEFAULT_CONFIG = Object.freeze({
  maxResidualFraction: 0.1,
  minBeforeDefectFraction: 0.01,
  minSegmentationConfidence: 0.6,
  minGapHours: 1,
  maxAfterAgeDays: 14,
  futureSkewMin: 5,
  maxDistanceFromJobM: 30,
  maxTiltDeltaDeg: 15,
  maxHeadingDeltaDeg: 30,
  minPHashDistance: 4,
  registration: Object.freeze({ minInlierRatio: 0.5, maxReprojectionErrorPx: 3, scaleRange: Object.freeze([0.6, 1.6]), maxRotationDeg: 30, minRoiOverlap: 0.5 }),
  quality: Object.freeze({ minBlurVariance: 60, minMeanLuma: 45, maxMeanLuma: 215, maxClippedFraction: 0.4, minShortSidePx: 480 }),
  reinspectionHours: 72,
  escalateAfterRejections: 2,
  retention: Object.freeze({ rawImageDays: 7, metricsDays: 730 }),
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const PHASH_RE = /^[a-f0-9]{16}$/;
const REF_RE = /^[A-Za-z0-9_.-]{4,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const FORBIDDEN_RE = /face|biometric|plate|licen[cs]e|person|people|pedestrian|rider|driver|name|phone|mobile|photo(?!Hash)|image(?!Hash)|video|embed|track|identity|aadhaar|imei|vehicle(?!Class)/i;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const iso = (t) => new Date(t).toISOString();

export function parseUtc(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === value.slice(0, 10) ? t : null;
}

export function mergeConfig(o = {}) {
  const c = { ...DEFAULT_CONFIG, ...o, registration: { ...DEFAULT_CONFIG.registration, ...(o.registration || {}) }, quality: { ...DEFAULT_CONFIG.quality, ...(o.quality || {}) }, retention: { ...DEFAULT_CONFIG.retention, ...(o.retention || {}) } };
  for (const k of ['maxResidualFraction', 'minBeforeDefectFraction', 'minSegmentationConfidence']) if (!isNum(c[k]) || c[k] <= 0 || c[k] >= 1) throw new RepairVerifyError(`config.${k} must be in (0, 1)`, 'invalid_config');
  for (const k of ['minGapHours', 'maxAfterAgeDays', 'futureSkewMin', 'maxDistanceFromJobM', 'maxTiltDeltaDeg', 'maxHeadingDeltaDeg', 'minPHashDistance', 'reinspectionHours']) if (!isNum(c[k]) || c[k] < 0) throw new RepairVerifyError(`config.${k} must be a non-negative number`, 'invalid_config');
  if (!Number.isInteger(c.escalateAfterRejections) || c.escalateAfterRejections < 1) throw new RepairVerifyError('config.escalateAfterRejections must be a positive integer', 'invalid_config');
  const r = c.registration;
  if (!Array.isArray(r.scaleRange) || r.scaleRange.length !== 2 || r.scaleRange[0] <= 0 || r.scaleRange[0] >= r.scaleRange[1]) throw new RepairVerifyError('config.registration.scaleRange must be an increasing positive pair', 'invalid_config');
  if (!(r.minInlierRatio > 0 && r.minInlierRatio <= 1) || !(r.minRoiOverlap > 0 && r.minRoiOverlap <= 1) || r.maxReprojectionErrorPx <= 0) throw new RepairVerifyError('config.registration thresholds out of range', 'invalid_config');
  return Object.freeze(c);
}

// ---------------------------------------------------------------------------
// Roles and audit
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze(['contractor', 'inspector', 'supervisor', 'privacy_officer', 'auditor', 'admin', 'system']);
const PERMISSIONS = Object.freeze({
  contractor: ['submit_evidence', 'view_own_case', 'file_appeal'],
  inspector: ['submit_evidence', 'view_case', 'sign_off', 'override_mismatch'],
  supervisor: ['view_case', 'sign_off', 'override_mismatch', 'resolve_appeal', 'export_report'],
  privacy_officer: ['view_audit', 'purge'],
  auditor: ['view_audit'],
  admin: ['configure', 'view_audit', 'purge'],
  system: ['run_verification'],
});
export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}
function requireRole(role, action) {
  if (!can(role, action)) throw new RepairVerifyError(`role ${String(role)} may not ${action}`, 'forbidden');
}

export const GENESIS = '0'.repeat(64);

export function createAuditLog({ now = () => new Date().toISOString(), salt = 'repair-verify-audit' } = {}) {
  const entries = [];
  const pseudo = (id) => sha256Hex(`${salt}|${String(id)}`).slice(0, 16);
  return {
    pseudonym: pseudo,
    append({ action, role, actorId, subject = null, codes = [] }) {
      if (!CODE_RE.test(String(action))) throw new RepairVerifyError('bad action code', 'invalid_input');
      if (codes.some((c) => !CODE_RE.test(String(c)))) throw new RepairVerifyError('bad reason code', 'invalid_input');
      const body = { seq: entries.length + 1, at: now(), action, role, actor: pseudo(actorId), subject, codes: [...codes] };
      const prev = entries.length ? entries[entries.length - 1].hash : GENESIS;
      const e = { ...body, prev, hash: sha256Hex(prev + canonicalStringify(body)) };
      entries.push(e);
      return e;
    },
    entries: () => entries.map((e) => ({ ...e })),
    verify: () => verifyAuditChain(entries),
  };
}

export function verifyAuditChain(entries) {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i += 1) {
    const { prev: p, hash, ...body } = entries[i];
    if (p !== prev || sha256Hex(prev + canonicalStringify(body)) !== hash || body.seq !== i + 1) return { ok: false, brokenAt: i + 1 };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const JOB_KEYS = ['jobId', 'defectRef', 'segmentId', 'workOrderRef', 'claimedRepairedAt'];
const CAPTURE_KEYS = ['captureId', 'capturedAt', 'capturedByRole', 'deviceId', 'imageHash', 'perceptualHash', 'redactionAttested', 'distanceFromJobM', 'quality', 'pose', 'conditions'];
const QUALITY_KEYS = ['blurVariance', 'meanLuma', 'underexposedFraction', 'overexposedFraction', 'widthPx', 'heightPx'];
const POSE_KEYS = ['tiltDeg', 'headingDeg'];
const COND_KEYS = ['lighting', 'weather', 'surface'];
const REG_KEYS = ['method', 'inlierRatio', 'reprojectionErrorPx', 'scale', 'rotationDeg', 'roiOverlap'];
const SEG_SIDE_KEYS = ['defectAreaFraction', 'uncertaintyFraction', 'confidence'];

function scanKeys(obj, allowed, codes) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) codes.push(FORBIDDEN_RE.test(k) ? 'forbidden_content' : 'unknown_field');
}
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Validate a repair job. `defectRef` is an opaque reference to the earlier defect record. */
export function validateJob(raw, { now = Date.now(), config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const codes = [];
  if (!isObj(raw)) return { ok: false, codes: ['not_an_object'], job: null };
  scanKeys(raw, JOB_KEYS, codes);
  for (const k of JOB_KEYS) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], job: null };
  for (const k of ['jobId', 'segmentId']) if (typeof raw[k] !== 'string' || !ID_RE.test(raw[k])) codes.push(`bad_${k}`);
  for (const k of ['defectRef', 'workOrderRef']) if (typeof raw[k] !== 'string' || !REF_RE.test(raw[k])) codes.push(`bad_${k}`);
  const t = parseUtc(raw.claimedRepairedAt);
  if (t === null) codes.push('bad_claimedRepairedAt'); else if (t > now + cfg.futureSkewMin * MIN) codes.push('in_the_future');
  if (codes.length) return { ok: false, codes: [...new Set(codes)], job: null };
  return { ok: true, codes: [], job: { jobId: raw.jobId, defectRef: raw.defectRef, segmentId: raw.segmentId, workOrderRef: raw.workOrderRef, claimedAt: t } };
}

/** Validate one capture of a pair. No raw image, face, plate or personal field is accepted. */
export function validateCapture(raw, { now = Date.now(), config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const codes = [];
  if (!isObj(raw)) return { ok: false, codes: ['not_an_object'], capture: null };
  scanKeys(raw, CAPTURE_KEYS, codes);
  for (const [k, allowed] of [['quality', QUALITY_KEYS], ['pose', POSE_KEYS], ['conditions', COND_KEYS]]) if (isObj(raw[k])) scanKeys(raw[k], allowed, codes);
  for (const k of CAPTURE_KEYS) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], capture: null };
  for (const k of ['captureId', 'deviceId']) if (typeof raw[k] !== 'string' || !ID_RE.test(raw[k])) codes.push(`bad_${k}`);
  const t = parseUtc(raw.capturedAt);
  if (t === null) codes.push('bad_capturedAt'); else if (t > now + cfg.futureSkewMin * MIN) codes.push('in_the_future');
  if (!CAPTURER_ROLES.includes(raw.capturedByRole)) codes.push('bad_capturedByRole');
  if (typeof raw.imageHash !== 'string' || !HASH_RE.test(raw.imageHash)) codes.push('bad_imageHash');
  if (typeof raw.perceptualHash !== 'string' || !PHASH_RE.test(raw.perceptualHash)) codes.push('bad_perceptualHash');
  if (typeof raw.redactionAttested !== 'boolean') codes.push('bad_redactionAttested');
  if (!isNum(raw.distanceFromJobM) || raw.distanceFromJobM < 0) codes.push('bad_distanceFromJobM');
  for (const k of QUALITY_KEYS) if (!isNum(raw.quality[k])) codes.push(`bad_quality_${k}`);
  for (const k of ['underexposedFraction', 'overexposedFraction']) if (isNum(raw.quality[k]) && (raw.quality[k] < 0 || raw.quality[k] > 1)) codes.push(`bad_quality_${k}`);
  if (!isNum(raw.pose.tiltDeg) || raw.pose.tiltDeg < -90 || raw.pose.tiltDeg > 90) codes.push('bad_pose_tiltDeg');
  if (!isNum(raw.pose.headingDeg) || raw.pose.headingDeg < 0 || raw.pose.headingDeg > 360) codes.push('bad_pose_headingDeg');
  for (const [k, vals] of Object.entries({ lighting: SLICE_ENUMS.lighting, weather: SLICE_ENUMS.weather, surface: SLICE_ENUMS.surface })) if (!vals.includes(raw.conditions[k])) codes.push(`bad_conditions_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], capture: null };
  return {
    ok: true, codes: [],
    capture: { captureId: raw.captureId, t, byRole: raw.capturedByRole, deviceId: raw.deviceId, imageHash: raw.imageHash, perceptualHash: raw.perceptualHash, redactionAttested: raw.redactionAttested, distanceFromJobM: raw.distanceFromJobM, quality: { ...raw.quality }, pose: { tiltDeg: raw.pose.tiltDeg, headingDeg: raw.pose.headingDeg % 360 }, conditions: { ...raw.conditions } },
  };
}

/** Validate the worker's registration and segmentation numbers. */
export function validateAnalysis(raw) {
  const codes = [];
  if (!isObj(raw)) return { ok: false, codes: ['not_an_object'], analysis: null };
  scanKeys(raw, ['model', 'registration', 'segmentation'], codes);
  if (isObj(raw.registration)) scanKeys(raw.registration, REG_KEYS, codes);
  if (isObj(raw.segmentation)) { scanKeys(raw.segmentation, ['before', 'after'], codes); for (const s of ['before', 'after']) if (isObj(raw.segmentation[s])) scanKeys(raw.segmentation[s], SEG_SIDE_KEYS, codes); }
  if (isObj(raw.model)) scanKeys(raw.model, ['name', 'version'], codes);
  for (const k of ['model', 'registration', 'segmentation']) if (!isObj(raw[k])) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], analysis: null };
  const m = raw.model; const r = raw.registration; const s = raw.segmentation;
  if (typeof m.name !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(m.name) || typeof m.version !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(m.version)) codes.push('bad_model');
  if (!['orb_ransac', 'ecc', 'manual_points'].includes(r.method)) codes.push('bad_registration_method');
  for (const k of ['inlierRatio', 'roiOverlap']) if (!isNum(r[k]) || r[k] < 0 || r[k] > 1) codes.push(`bad_registration_${k}`);
  for (const k of ['reprojectionErrorPx', 'scale', 'rotationDeg']) if (!isNum(r[k])) codes.push(`bad_registration_${k}`);
  if (isNum(r.reprojectionErrorPx) && r.reprojectionErrorPx < 0) codes.push('bad_registration_reprojectionErrorPx');
  if (isNum(r.scale) && r.scale <= 0) codes.push('bad_registration_scale');
  for (const side of ['before', 'after']) {
    if (!isObj(s[side])) { codes.push(`missing_segmentation_${side}`); continue; }
    for (const k of SEG_SIDE_KEYS) if (!isNum(s[side][k]) || s[side][k] < 0 || s[side][k] > 1) codes.push(`bad_segmentation_${side}_${k}`);
  }
  if (codes.length) return { ok: false, codes: [...new Set(codes)], analysis: null };
  return { ok: true, codes: [], analysis: { model: { name: m.name, version: m.version }, registration: { ...r }, segmentation: { before: { ...s.before }, after: { ...s.after } } } };
}

export function assessQuality(q, thresholds = DEFAULT_CONFIG.quality) {
  const t = { ...DEFAULT_CONFIG.quality, ...thresholds };
  const flags = []; const guidance = [];
  if (q.blurVariance < t.minBlurVariance) { flags.push('blurry'); guidance.push('hold_steady_and_refocus'); }
  if (q.meanLuma < t.minMeanLuma || q.underexposedFraction > t.maxClippedFraction) { flags.push('too_dark'); guidance.push('retake_in_better_light'); }
  if (q.meanLuma > t.maxMeanLuma || q.overexposedFraction > t.maxClippedFraction) { flags.push('too_bright'); guidance.push('avoid_glare'); }
  if (Math.min(q.widthPx, q.heightPx) < t.minShortSidePx) { flags.push('low_resolution'); guidance.push('move_closer'); }
  return { usable: flags.length === 0, flags, guidance };
}

/** Plain capture steps for an inspector on a phone. The "after" photo repeats the "before" view. */
export function buildCaptureGuidance(stage) {
  if (!['before', 'after'].includes(stage)) throw new RepairVerifyError('stage must be before or after', 'invalid_input');
  const common = ['Stand about 1.5 m from the defect with the whole repair area and two fixed reference points (kerb edge, drain cover, line marking) in frame.', 'Keep people and vehicle plates out of the frame; retake if any appear.', 'Hold the phone steady at the same height and tilt for both photos.'];
  return { stage, steps: stage === 'before' ? [...common, 'Take the photo before work starts and note nothing else; the app records time and place.'] : [...common, 'Stand where the before photo was taken and match the view. Try to match the time of day. Avoid photographing a wet surface; if it is wet, say so in the app.', 'A different person from the contractor should take or confirm this photo if possible.'], manualMode: 'If the app cannot align the photos, the inspector inspects on site and records the decision.' };
}

// ---------------------------------------------------------------------------
// Evidence integrity
// ---------------------------------------------------------------------------

/** Hamming distance between two 64-bit hex perceptual hashes. */
export function hamming(a, b) {
  if (!PHASH_RE.test(a) || !PHASH_RE.test(b)) throw new RepairVerifyError('perceptual hashes must be 16 hex characters', 'invalid_input');
  let d = 0;
  for (let i = 0; i < 16; i += 1) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}

/**
 * Check the pair for reuse and plausibility. Returns blocking `problems` (the evidence is not
 * analysed) and `warnings` (analysed but flagged).
 */
export function checkEvidence(job, before, after, { now = Date.now(), config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const problems = []; const warnings = [];
  if (!before.redactionAttested || !after.redactionAttested) problems.push('redaction_not_attested');
  if (before.imageHash === after.imageHash || hamming(before.perceptualHash, after.perceptualHash) < cfg.minPHashDistance) problems.push('same_image_reused');
  if (after.t < before.t + cfg.minGapHours * HOUR) problems.push('after_not_later_than_before');
  if (after.t < job.claimedAt - cfg.minGapHours * HOUR) problems.push('after_predates_claimed_repair');
  if (now - after.t > cfg.maxAfterAgeDays * DAY) problems.push('after_too_old');
  if (before.distanceFromJobM > cfg.maxDistanceFromJobM || after.distanceFromJobM > cfg.maxDistanceFromJobM) problems.push('too_far_from_job_location');
  for (const [name, c] of [['before', before], ['after', after]]) {
    const q = assessQuality(c.quality, cfg.quality);
    if (!q.usable) problems.push(`${name}_quality_${q.flags[0]}`);
  }
  if (after.byRole === 'contractor') warnings.push('after_supplied_by_contractor');
  if (before.byRole === 'contractor') warnings.push('before_supplied_by_contractor');
  if (before.deviceId === after.deviceId) warnings.push('same_device_both_captures');
  return { problems: [...new Set(problems)], warnings };
}

/** Mismatches that make a before and after comparison unreliable. Each can be overridden by an inspector. */
export function detectMismatches(before, after, { config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const out = [];
  const night = (c) => c.conditions.lighting === 'night';
  if (before.conditions.lighting !== after.conditions.lighting && (night(before) || night(after))) out.push('lighting');
  if (before.conditions.weather !== after.conditions.weather && (before.conditions.weather !== 'clear' || after.conditions.weather !== 'clear')) out.push('weather');
  if (before.conditions.surface !== after.conditions.surface) out.push('surface');
  const dTilt = Math.abs(before.pose.tiltDeg - after.pose.tiltDeg);
  const dHead = Math.abs(((before.pose.headingDeg - after.pose.headingDeg + 540) % 360) - 180);
  if (dTilt > cfg.maxTiltDeltaDeg || dHead > cfg.maxHeadingDeltaDeg) out.push('angle');
  return out;
}

export function checkRegistration(reg, { config = DEFAULT_CONFIG } = {}) {
  const r = mergeConfig(config).registration;
  const failures = [];
  if (reg.inlierRatio < r.minInlierRatio) failures.push('low_inlier_ratio');
  if (reg.reprojectionErrorPx > r.maxReprojectionErrorPx) failures.push('high_reprojection_error');
  if (reg.scale < r.scaleRange[0] || reg.scale > r.scaleRange[1]) failures.push('scale_out_of_range');
  if (Math.abs(reg.rotationDeg) > r.maxRotationDeg) failures.push('rotation_out_of_range');
  if (reg.roiOverlap < r.minRoiOverlap) failures.push('low_roi_overlap');
  return { ok: failures.length === 0, failures };
}

/**
 * Residual defect interval. Areas are fractions of the registered region of interest, each with
 * its own uncertainty, so the ratio uses interval arithmetic: low = smallest possible after over
 * largest possible before, high = largest after over smallest before.
 */
export function residualInterval(seg) {
  const bLo = Math.max(0, seg.before.defectAreaFraction - seg.before.uncertaintyFraction);
  const bHi = seg.before.defectAreaFraction + seg.before.uncertaintyFraction;
  const aLo = Math.max(0, seg.after.defectAreaFraction - seg.after.uncertaintyFraction);
  const aHi = seg.after.defectAreaFraction + seg.after.uncertaintyFraction;
  const point = seg.before.defectAreaFraction > 0 ? seg.after.defectAreaFraction / seg.before.defectAreaFraction : null;
  return { point: round(point), low: round(bHi > 0 ? aLo / bHi : 0), high: bLo > 0 ? round(aHi / bLo) : null };
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/**
 * Produce an advisory verdict. `overrides` lists mismatch kinds an inspector has accepted. The
 * result always requires inspector sign-off and never authorises payment or enforcement.
 */
export function verifyRepair({ job, before, after, analysis }, { now = Date.now(), config = DEFAULT_CONFIG, overrides = [] } = {}) {
  const cfg = mergeConfig(config);
  const base = {
    schemaVersion: SCHEMA_VERSION, policyVersion: POLICY_VERSION, jobId: job.jobId, segmentId: job.segmentId, defectRef: job.defectRef, asOf: iso(now),
    model: analysis.model, signOffRequired: true,
    advisory: { advisoryOnly: true, paymentDecisionAllowed: false, penaltyAllowed: false, text: 'Advisory comparison of two photographs. An inspector must sign off. It is not a finding that the work meets a specification and not a basis for payment or penalty.' },
  };
  const ev = checkEvidence(job, before, after, { now, config: cfg });
  const evidenceIndependence = after.byRole === 'contractor' ? 'contractor_supplied' : 'independent';
  if (ev.problems.length) return { ...base, verdict: 'evidence_rejected', reasons: ev.problems, warnings: ev.warnings, evidenceIndependence, confidence: 0, residual: null, registration: null, mismatches: [], overridden: [], explanation: `Evidence not analysed: ${ev.problems.join(', ')}.`, nextStep: 'retake_or_inspect_on_site' };

  const reg = checkRegistration(analysis.registration, { config: cfg });
  const mismatches = detectMismatches(before, after, { config: cfg });
  const open = mismatches.filter((m) => !overrides.includes(m));
  const common = { warnings: ev.warnings, evidenceIndependence, registration: { ...analysis.registration, ok: reg.ok, failures: reg.failures }, mismatches, overridden: mismatches.filter((m) => overrides.includes(m)) };
  if (!reg.ok) return { ...base, ...common, verdict: 'inconclusive_registration', reasons: reg.failures, confidence: 0, residual: null, explanation: `The photos could not be aligned reliably (${reg.failures.join(', ')}).`, nextStep: 'inspect_on_site_or_retake_from_same_view' };
  if (open.length) return { ...base, ...common, verdict: 'inconclusive_conditions', reasons: open.map((m) => `${m}_mismatch`), confidence: 0, residual: null, explanation: `Conditions differ between the photos (${open.join(', ')}). An inspector may accept the difference with a reason.`, nextStep: 'inspector_override_or_retake' };

  const seg = analysis.segmentation;
  const lowConf = Math.min(seg.before.confidence, seg.after.confidence) < cfg.minSegmentationConfidence;
  if (seg.before.defectAreaFraction < cfg.minBeforeDefectFraction) return { ...base, ...common, verdict: 'inconclusive_segmentation', reasons: ['before_defect_not_visible'], confidence: 0, residual: null, explanation: 'The defect is too small or not visible in the before photo to compare.', nextStep: 'inspect_on_site' };
  const residual = residualInterval(seg);
  if (lowConf) return { ...base, ...common, verdict: 'inconclusive_segmentation', reasons: ['low_segmentation_confidence'], confidence: 0, residual, explanation: 'The defect outline is not reliable enough in at least one photo.', nextStep: 'inspect_on_site' };
  const max = cfg.maxResidualFraction;
  let verdict; let reasons;
  if (residual.high !== null && residual.high <= max) { verdict = 'repair_likely_complete'; reasons = ['residual_interval_below_limit']; }
  else if (residual.low > max) { verdict = 'residual_defect_likely'; reasons = ['residual_interval_above_limit']; }
  else { verdict = 'inconclusive_segmentation'; reasons = ['residual_interval_spans_limit']; }
  const conf = verdict === 'inconclusive_segmentation' ? 0 : clamp(Math.min(seg.before.confidence, seg.after.confidence) * (1 - 0.1 * common.overridden.length - (evidenceIndependence === 'contractor_supplied' ? 0.1 : 0)), 0, 1);
  return {
    ...base, ...common, verdict, reasons, confidence: round(conf, 2), residual: { ...residual, limit: max },
    explanation: verdict === 'repair_likely_complete' ? `Residual defect area is at most ${residual.high} of the original (limit ${max}).` : verdict === 'residual_defect_likely' ? `Residual defect area is at least ${residual.low} of the original (limit ${max}).` : `Residual defect area is between ${residual.low} and ${residual.high} of the original, which spans the limit ${max}.`,
    nextStep: 'inspector_sign_off',
  };
}

/** Find image reuse across jobs: the same hash or a near-identical picture used for different jobs. */
export function detectImageReuse(jobs) {
  const flags = [];
  const items = [];
  for (const j of jobs) for (const stage of ['before', 'after']) items.push({ jobId: j.jobId, stage, imageHash: j[stage].imageHash, perceptualHash: j[stage].perceptualHash });
  for (let i = 0; i < items.length; i += 1) {
    for (let k = i + 1; k < items.length; k += 1) {
      const a = items[i]; const b = items[k];
      if (a.jobId === b.jobId) continue;
      const same = a.imageHash === b.imageHash;
      const near = hamming(a.perceptualHash, b.perceptualHash) < DEFAULT_CONFIG.minPHashDistance;
      if (same || near) flags.push({ jobs: [a.jobId, b.jobId].sort(), stages: [a.stage, b.stage], kind: same ? 'identical_image' : 'near_duplicate_image' });
    }
  }
  return flags;
}

// ---------------------------------------------------------------------------
// Verification desk: sign-off, mismatch override, escalation, appeals
// ---------------------------------------------------------------------------

/** Case desk. A case is created from a validated pair; only an inspector sign-off decides it. */
export function createVerificationDesk(audit, { now = () => Date.now(), config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const cases = [];
  const find = (id) => { const c = cases.find((x) => x.id === id); if (!c) throw new RepairVerifyError('unknown case', 'not_found'); return c; };
  const view = (c) => ({ id: c.id, jobId: c.job.jobId, segmentId: c.job.segmentId, status: c.status, result: c.result, signOff: c.signOff, overrides: c.overrides.map((o) => ({ ...o })), rejections: c.rejections, escalatedTo: c.escalatedTo, reinspectionDue: c.reinspectionDue, appeal: c.appeal ? { ...c.appeal } : null, record: { defectRef: c.job.defectRef, segmentId: c.job.segmentId, beforeAt: iso(c.before.t), afterAt: iso(c.after.t), modelVersion: `${c.analysis.model.name}@${c.analysis.model.version}`, confidence: c.result.confidence, reviewerDecision: c.signOff ? c.signOff.decision : null } });
  const recompute = (c) => { c.result = verifyRepair({ job: c.job, before: c.before, after: c.after, analysis: c.analysis }, { now: now(), config: cfg, overrides: c.overrides.map((o) => o.kind) }); };
  return {
    submit({ job, before, after, analysis }, { actorId, role }) {
      requireRole(role, 'submit_evidence');
      const j = validateJob(job, { now: now(), config: cfg }); const b = validateCapture(before, { now: now(), config: cfg }); const a = validateCapture(after, { now: now(), config: cfg }); const an = validateAnalysis(analysis);
      const bad = [['job', j], ['before', b], ['after', a], ['analysis', an]].filter(([, v]) => !v.ok);
      if (bad.length) throw new RepairVerifyError(`rejected: ${bad.map(([k, v]) => `${k}:${v.codes.join('|')}`).join(', ')}`, bad.some(([, v]) => v.codes.includes('forbidden_content')) ? 'forbidden_content' : 'invalid_input');
      if (b.capture.captureId === a.capture.captureId) throw new RepairVerifyError('before and after must be different captures', 'invalid_input');
      const c = { id: `case-${cases.length + 1}`, job: j.job, before: b.capture, after: a.capture, analysis: an.analysis, overrides: [], signOff: null, status: 'awaiting_inspector', rejections: 0, escalatedTo: null, reinspectionDue: null, appeal: null, submittedBy: audit.pseudonym(actorId) };
      recompute(c);
      cases.push(c);
      audit.append({ action: 'case_submitted', role, actorId, subject: c.id, codes: [c.result.verdict] });
      return view(c);
    },
    overrideMismatch(id, { kind, reasonCode, actorId, role }) {
      requireRole(role, 'override_mismatch');
      const c = find(id);
      if (c.signOff) throw new RepairVerifyError('case already signed off', 'conflict');
      if (!MISMATCH_KINDS.includes(kind) || !CODE_RE.test(String(reasonCode))) throw new RepairVerifyError('bad override', 'invalid_input');
      if (!c.result.mismatches.includes(kind)) throw new RepairVerifyError('that mismatch is not present on this case', 'precondition_failed');
      if (c.overrides.some((o) => o.kind === kind)) throw new RepairVerifyError('mismatch already overridden', 'conflict');
      c.overrides.push({ kind, reasonCode, by: audit.pseudonym(actorId) });
      recompute(c);
      audit.append({ action: `override_${kind}_mismatch`, role, actorId, subject: id, codes: [reasonCode] });
      return view(c);
    },
    signOff(id, { decision, reasonCode, independentCheck = false, actorId, role }) {
      requireRole(role, 'sign_off');
      const c = find(id);
      if (c.signOff) throw new RepairVerifyError('case already signed off', 'conflict');
      if (!SIGN_OFFS.includes(decision) || !CODE_RE.test(String(reasonCode))) throw new RepairVerifyError('bad sign-off', 'invalid_input');
      if (audit.pseudonym(actorId) === c.submittedBy) throw new RepairVerifyError('the submitter cannot sign off their own case', 'forbidden');
      if (decision === 'accept_repair') {
        if (c.result.verdict === 'evidence_rejected') throw new RepairVerifyError('cannot accept a repair on rejected evidence; request reinspection', 'precondition_failed');
        if (c.result.evidenceIndependence === 'contractor_supplied' && independentCheck !== true) throw new RepairVerifyError('contractor-supplied evidence needs an independent check to accept', 'precondition_failed');
      }
      c.signOff = { decision, reasonCode, independentCheck: independentCheck === true, by: audit.pseudonym(actorId), at: iso(now()), verdictAtSignOff: c.result.verdict, agreedWithModel: (decision === 'accept_repair') === (c.result.verdict === 'repair_likely_complete') };
      if (decision === 'accept_repair') c.status = 'accepted';
      else if (decision === 'reject_repair') { c.status = 'rejected_rework_needed'; c.rejections = cases.filter((x) => x.job.jobId === c.job.jobId && x.status === 'rejected_rework_needed').length; if (c.rejections >= cfg.escalateAfterRejections) c.escalatedTo = 'supervisor'; }
      else { c.status = 'reinspection_requested'; c.reinspectionDue = iso(now() + cfg.reinspectionHours * HOUR); }
      audit.append({ action: `signoff_${decision}`, role, actorId, subject: id, codes: [reasonCode] });
      return view(c);
    },
    appeal(id, { reasonCode, actorId, role }) {
      requireRole(role, 'file_appeal');
      const c = find(id);
      if (c.status !== 'rejected_rework_needed') throw new RepairVerifyError('only a rejected case can be appealed', 'precondition_failed');
      if (c.appeal) throw new RepairVerifyError('already appealed', 'conflict');
      if (!CODE_RE.test(String(reasonCode))) throw new RepairVerifyError('a reason code is required', 'invalid_input');
      c.appeal = { status: 'open', reasonCode, by: audit.pseudonym(actorId), outcome: null };
      audit.append({ action: 'appeal_filed', role, actorId, subject: id, codes: [reasonCode] });
      return view(c);
    },
    resolveAppeal(id, { outcome, reasonCode, actorId, role }) {
      requireRole(role, 'resolve_appeal');
      const c = find(id);
      if (!c.appeal || c.appeal.status !== 'open') throw new RepairVerifyError('no open appeal', 'precondition_failed');
      if (audit.pseudonym(actorId) === c.signOff.by) throw new RepairVerifyError('the original inspector cannot resolve the appeal', 'forbidden');
      if (!['upheld', 'overturned'].includes(outcome) || !CODE_RE.test(String(reasonCode))) throw new RepairVerifyError('bad outcome', 'invalid_input');
      c.appeal = { ...c.appeal, status: 'resolved', outcome };
      if (outcome === 'overturned') { c.status = 'reinspection_requested'; c.reinspectionDue = iso(now() + cfg.reinspectionHours * HOUR); }
      audit.append({ action: `appeal_${outcome}`, role, actorId, subject: id, codes: [reasonCode] });
      return view(c);
    },
    /** Cases that have waited too long for a sign-off or whose reinspection is overdue. */
    overdue() {
      const t = now();
      return cases.filter((c) => (c.status === 'reinspection_requested' && c.reinspectionDue && Date.parse(c.reinspectionDue) < t) || (c.status === 'awaiting_inspector' && t - Date.parse(c.result.asOf) > cfg.reinspectionHours * HOUR)).map((c) => ({ id: c.id, status: c.status }));
    },
    get: (id) => view(find(id)),
    list: () => cases.map(view),
  };
}

export function describeForScreenReader(result) {
  const words = { repair_likely_complete: 'the repair looks complete', residual_defect_likely: 'a defect still appears to remain', inconclusive_registration: 'the photos could not be aligned', inconclusive_conditions: 'the photos were taken in different conditions', inconclusive_segmentation: 'the comparison is not conclusive', evidence_rejected: 'the photos could not be used' };
  return { lang: 'en', text: `Job ${result.jobId}: ${words[result.verdict]}. ${result.explanation} An inspector must sign off. This is advisory and not a basis for payment or penalty.` };
}

// ---------------------------------------------------------------------------
// Evaluation, retention
// ---------------------------------------------------------------------------

export function wilson(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return null;
  const p = k / n; const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, c - h)), round(Math.min(1, c + h))];
}

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stats(list) {
  const conclusive = list.filter((s) => s.verdict === 'repair_likely_complete' || s.verdict === 'residual_defect_likely');
  const notRepaired = conclusive.filter((s) => !s.truthRepaired);
  const falseAccepts = notRepaired.filter((s) => s.verdict === 'repair_likely_complete').length;
  const correct = conclusive.filter((s) => (s.verdict === 'repair_likely_complete') === s.truthRepaired).length;
  return { n: list.length, conclusive: conclusive.length, inconclusiveRate: list.length ? round(1 - conclusive.length / list.length) : null, accuracy: conclusive.length ? round(correct / conclusive.length) : null, accuracyCi: wilson(correct, conclusive.length), falseAcceptRate: notRepaired.length ? round(falseAccepts / notRepaired.length) : null, falseAcceptCi: wilson(falseAccepts, notRepaired.length), notRepairedConclusive: notRepaired.length };
}

/**
 * Evaluate verdicts against inspector ground truth by weather, lighting, surface, angle and device.
 * Samples are { truthRepaired, verdict, rawAfterFraction, slice }. The costly error is a false
 * accept (repair_likely_complete when the work is not repaired), so the gate looks at its upper
 * confidence bound per slice. The baseline skips registration and thresholds the after-photo
 * defect area alone; a seeded bootstrap gives an interval on the false-accept difference.
 */
export function evaluateVerification(samples, { minSlice = 20, maxFalseAcceptUpper = 0.2, maxInconclusive = 0.5, baselineThreshold = 0.1, bootstrap = 300, seed = 11 } = {}) {
  if (!Array.isArray(samples) || !samples.length) throw new RepairVerifyError('samples are required', 'invalid_input');
  const dims = {};
  for (const dim of ['lighting', 'weather', 'surface', 'angle', 'device']) {
    const vals = [...new Set(samples.map((s) => s.slice[dim]))].sort();
    dims[dim] = Object.fromEntries(vals.map((v) => {
      const st = stats(samples.filter((s) => s.slice[dim] === v));
      const enough = st.notRepairedConclusive >= minSlice;
      return [v, { ...st, enough, pass: enough && st.falseAcceptCi !== null && st.falseAcceptCi[1] <= maxFalseAcceptUpper && st.inconclusiveRate <= maxInconclusive }];
    }));
  }
  const missing = Object.entries(SLICE_ENUMS).flatMap(([dim, vals]) => vals.filter((v) => !dims[dim][v] || !dims[dim][v].enough).map((v) => `${dim}:${v}`));
  const failing = Object.entries(dims).flatMap(([dim, d]) => Object.entries(d).filter(([, s]) => s.enough && !s.pass).map(([v]) => `${dim}:${v}`));
  const overall = stats(samples);
  const baseVerdict = (s) => (s.rawAfterFraction <= baselineThreshold ? 'repair_likely_complete' : 'residual_defect_likely');
  const baseline = stats(samples.map((s) => ({ ...s, verdict: baseVerdict(s) })));
  const rnd = seededRandom(seed);
  const diffs = [];
  for (let i = 0; i < bootstrap; i += 1) {
    const re = samples.map(() => samples[Math.floor(rnd() * samples.length)]);
    const m = stats(re); const b = stats(re.map((s) => ({ ...s, verdict: baseVerdict(s) })));
    if (m.falseAcceptRate !== null && b.falseAcceptRate !== null) diffs.push(b.falseAcceptRate - m.falseAcceptRate);
  }
  diffs.sort((x, y) => x - y);
  const ci = diffs.length ? [round(diffs[Math.floor(0.025 * (diffs.length - 1))]), round(diffs[Math.ceil(0.975 * (diffs.length - 1))])] : null;
  return { overall, dims, missingSlices: missing, failingSlices: failing, gate: { passes: !missing.length && !failing.length, minSlice, maxFalseAcceptUpper, maxInconclusive }, baseline: { name: 'after_area_threshold_without_registration', ...baseline, falseAcceptReductionByVerification: { ci95: ci, bootstrap, seed } }, caveat: 'Computed on the supplied inspector-labelled sample only; not evidence for other roads, cameras or conditions.' };
}

/** Raw images are not held here. Metrics and cases expire; the storage layer deletes images on the stated schedule. */
export function sweepRetention({ cases = [] }, now = Date.now(), config = DEFAULT_CONFIG) {
  const r = mergeConfig(config).retention;
  const keep = cases.filter((c) => now - Date.parse(c.record.afterAt) <= r.metricsDays * DAY);
  return { cases: keep, dropped: cases.length - keep.length, note: `Raw images should be deleted after ${r.rawImageDays} days by the storage layer.` };
}
