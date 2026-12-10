/**
 * Bus-stop accessibility and route-information audit workflow (#2779).
 *
 * A pure, dependency-free, in-process core for an inspection workflow that combines
 * photographs analysed by a replaceable vision/OCR model with manual measurements and the
 * transit asset record. It suggests findings (missing route board, route information that
 * does not match the asset record, damaged or missing shelter, obstructed boarding zone,
 * kerb height, platform gap and clear width, missing tactile paving) and routes every one
 * to a human reviewer. Model output is advisory; measurements outrank vision.
 *
 * Relationship to `busStopAccessibilityService`: that module scores shelter, seating,
 * lighting, kerb, tactile paving and signage from official and moderated citizen
 * observations and leaves routes out of scope. This module adds the photo and measurement
 * workflow and the route-board check, and `toObservations` converts reviewer-confirmed
 * findings into that module's observation shape so the two can be wired together later.
 * Nothing here imports it and no existing code is changed.
 *
 * Out of scope by construction: identifying people, reading plates, automated legal findings,
 * fines, or compliance or safety certification. Captures must carry a redaction attestation,
 * raw images are not held here (only a hash and metrics), and the status wording never says
 * "compliant". Policy numbers are SYNTHETIC placeholders set from the applicable standard by
 * the operator.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const SCHEMA_VERSION = 'busstop-audit/1';
export const POLICY_VERSION = 'busstop-audit-policy/2026.12.08';

const MIN = 60000;
const DAY = 86400000;

export class BusStopAuditError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'BusStopAuditError';
    this.code = code;
  }
}

export const LABELS = Object.freeze(['route_board_present', 'route_board_absent', 'route_board_damaged', 'shelter_intact', 'shelter_damaged', 'shelter_absent', 'boarding_zone_clear', 'boarding_zone_obstructed', 'tactile_paving_present', 'tactile_paving_absent']);
export const MEASUREMENT_KINDS = Object.freeze(['kerb_height_mm', 'platform_gap_mm', 'clear_width_mm']);
export const INSTRUMENTS = Object.freeze({ tape: 5, laser: 2, level: 3 });
export const FINDING_CODES = Object.freeze(['missing_route_board', 'damaged_route_board', 'route_info_mismatch', 'damaged_shelter', 'missing_shelter', 'obstructed_boarding_zone', 'tactile_paving_missing', 'kerb_height_out_of_range', 'platform_gap_too_large', 'clear_width_too_small']);
export const SLICE_ENUMS = Object.freeze({ lighting: ['day', 'dusk', 'night'], weather: ['clear', 'rain', 'fog'], angle: ['front', 'side', 'oblique'] });

export const DEFAULT_POLICY = Object.freeze({
  // SYNTHETIC placeholders. Set from the applicable accessibility standard before real use.
  kerbHeightMm: Object.freeze([100, 200]),
  maxPlatformGapMm: 50,
  minClearWidthMm: 1200,
  highConfidence: 0.8,
  reviewConfidence: 0.5,
  minOcrTokenConfidence: 0.6,
  minRouteTokensForMismatch: 1,
  maxDistanceFromStopM: 50,
  maxLocationAccuracyM: 50,
  futureSkewMin: 5,
  maxCaptureAgeDays: 14,
  corroborationDays: 30,
  quality: Object.freeze({ minBlurVariance: 60, minMeanLuma: 45, maxMeanLuma: 215, maxClippedFraction: 0.4, minShortSidePx: 480 }),
  retention: Object.freeze({ rawImageDays: 7, redactedImageDays: 90, metricsDays: 730, auditDays: 1825 }),
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const ROUTE_RE = /^[A-Z0-9]{1,6}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const FORBIDDEN_RE = /face|biometric|plate|licen[cs]e|person|people|pedestrian|passenger|name|phone|mobile|photo(?!Hash)|image(?!Hash)|video|embed|track|identity|aadhaar|mac|imei/i;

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

export function mergePolicy(o = {}) {
  const p = { ...DEFAULT_POLICY, ...o, quality: { ...DEFAULT_POLICY.quality, ...(o.quality || {}) }, retention: { ...DEFAULT_POLICY.retention, ...(o.retention || {}) } };
  if (!Array.isArray(p.kerbHeightMm) || p.kerbHeightMm.length !== 2 || !p.kerbHeightMm.every(isNum) || p.kerbHeightMm[0] >= p.kerbHeightMm[1] || p.kerbHeightMm[0] < 0) throw new BusStopAuditError('policy.kerbHeightMm must be an increasing pair', 'invalid_config');
  for (const k of ['maxPlatformGapMm', 'minClearWidthMm', 'maxDistanceFromStopM', 'maxLocationAccuracyM', 'futureSkewMin', 'maxCaptureAgeDays', 'corroborationDays']) {
    if (!isNum(p[k]) || p[k] < 0) throw new BusStopAuditError(`policy.${k} must be a non-negative number`, 'invalid_config');
  }
  if (!(p.reviewConfidence > 0 && p.reviewConfidence < p.highConfidence && p.highConfidence <= 1)) throw new BusStopAuditError('policy confidences must satisfy 0 < review < high <= 1', 'invalid_config');
  return Object.freeze(p);
}

// ---------------------------------------------------------------------------
// Roles and audit
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze(['public', 'inspector', 'reviewer', 'supervisor', 'stop_authority', 'privacy_officer', 'auditor', 'admin']);
const PERMISSIONS = Object.freeze({
  public: ['view_public'],
  inspector: ['view_public', 'submit_capture', 'submit_measurement'],
  reviewer: ['view_public', 'view_task', 'decide_task'],
  supervisor: ['view_public', 'view_task', 'decide_task', 'resolve_appeal', 'export_report'],
  stop_authority: ['view_public', 'view_report', 'file_appeal', 'export_report'],
  privacy_officer: ['view_public', 'view_audit', 'purge'],
  auditor: ['view_public', 'view_audit'],
  admin: ['view_public', 'configure', 'view_audit', 'purge'],
});
export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}
function requireRole(role, action) {
  if (!can(role, action)) throw new BusStopAuditError(`role ${String(role)} may not ${action}`, 'forbidden');
}

export const GENESIS = '0'.repeat(64);

export function createAuditLog({ now = () => new Date().toISOString(), salt = 'busstop-audit' } = {}) {
  const entries = [];
  const pseudo = (id) => sha256Hex(`${salt}|${String(id)}`).slice(0, 16);
  return {
    pseudonym: pseudo,
    append({ action, role, actorId, subject = null, codes = [] }) {
      if (!CODE_RE.test(String(action))) throw new BusStopAuditError('bad action code', 'invalid_input');
      if (codes.some((c) => !CODE_RE.test(String(c)))) throw new BusStopAuditError('bad reason code', 'invalid_input');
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
// Asset record and capture validation
// ---------------------------------------------------------------------------

/** Normalise a route token the way a board is read: upper case, no spaces or dashes. */
export function normaliseRoute(token) {
  return typeof token === 'string' ? token.toUpperCase().replace(/[\s-]/g, '') : '';
}

/** Validate a transit asset record. Expected routes are what the board should show. */
export function validateStop(raw) {
  const codes = [];
  const allowed = ['stopId', 'expectedRoutes', 'shelterExpected', 'tactileExpected'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], stop: null };
  for (const k of Object.keys(raw)) if (!allowed.includes(k)) codes.push(FORBIDDEN_RE.test(k) ? 'forbidden_content' : 'unknown_field');
  if (typeof raw.stopId !== 'string' || !ID_RE.test(raw.stopId)) codes.push('bad_stopId');
  if (!Array.isArray(raw.expectedRoutes) || raw.expectedRoutes.length > 40 || raw.expectedRoutes.some((r) => !ROUTE_RE.test(normaliseRoute(r)))) codes.push('bad_expectedRoutes');
  for (const k of ['shelterExpected', 'tactileExpected']) if (typeof raw[k] !== 'boolean') codes.push(`bad_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], stop: null };
  return { ok: true, codes: [], stop: { stopId: raw.stopId, expectedRoutes: [...new Set(raw.expectedRoutes.map(normaliseRoute))].sort(), shelterExpected: raw.shelterExpected, tactileExpected: raw.tactileExpected } };
}

const CAPTURE_KEYS = ['captureId', 'stopId', 'capturedAt', 'deviceId', 'distanceFromStopM', 'locationAccuracyM', 'quality', 'slice', 'imageHash', 'redactionAttested', 'detections', 'ocrRoutes', 'measurements'];
const QUALITY_KEYS = ['blurVariance', 'meanLuma', 'underexposedFraction', 'overexposedFraction', 'widthPx', 'heightPx'];
const SLICE_KEYS = ['lighting', 'weather', 'angle'];

/**
 * Validate a capture. The schema is a strict whitelist. The raw image is never part of it: only
 * its SHA-256 hash, quality metrics, model labels with confidences, OCR route tokens and
 * measurements. Keys that look like personal data or image content are `forbidden_content`.
 */
export function validateCapture(raw, { now = Date.now(), policy = DEFAULT_POLICY } = {}) {
  const p = mergePolicy(policy);
  const codes = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], capture: null };
  const scan = (obj, allowed) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) codes.push(FORBIDDEN_RE.test(k) ? 'forbidden_content' : 'unknown_field'); };
  scan(raw, CAPTURE_KEYS);
  if (raw.quality && typeof raw.quality === 'object' && !Array.isArray(raw.quality)) scan(raw.quality, QUALITY_KEYS);
  if (raw.slice && typeof raw.slice === 'object' && !Array.isArray(raw.slice)) scan(raw.slice, SLICE_KEYS);
  for (const list of ['detections', 'ocrRoutes', 'measurements']) {
    if (Array.isArray(raw[list])) for (const it of raw[list]) if (it && typeof it === 'object') scan(it, list === 'detections' ? ['label', 'confidence'] : list === 'ocrRoutes' ? ['token', 'confidence'] : ['kind', 'valueMm', 'instrument']);
  }
  for (const k of CAPTURE_KEYS) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], capture: null };

  if (!ID_RE.test(String(raw.captureId))) codes.push('bad_captureId');
  if (!ID_RE.test(String(raw.stopId))) codes.push('bad_stopId');
  if (!ID_RE.test(String(raw.deviceId))) codes.push('bad_deviceId');
  const t = parseUtc(raw.capturedAt);
  if (t === null) codes.push('bad_capturedAt');
  else if (t > now + p.futureSkewMin * MIN) codes.push('in_the_future');
  else if (t < now - p.maxCaptureAgeDays * DAY) codes.push('too_old');
  if (!isNum(raw.distanceFromStopM) || raw.distanceFromStopM < 0) codes.push('bad_distanceFromStopM');
  else if (raw.distanceFromStopM > p.maxDistanceFromStopM) codes.push('too_far_from_stop');
  if (!isNum(raw.locationAccuracyM) || raw.locationAccuracyM < 0) codes.push('bad_locationAccuracyM');
  else if (raw.locationAccuracyM > p.maxLocationAccuracyM) codes.push('location_too_imprecise');
  if (typeof raw.imageHash !== 'string' || !HASH_RE.test(raw.imageHash)) codes.push('bad_imageHash');
  if (typeof raw.redactionAttested !== 'boolean') codes.push('bad_redactionAttested');
  for (const k of QUALITY_KEYS) if (!isNum(raw.quality[k])) codes.push(`bad_quality_${k}`);
  for (const k of ['underexposedFraction', 'overexposedFraction']) if (isNum(raw.quality[k]) && (raw.quality[k] < 0 || raw.quality[k] > 1)) codes.push(`bad_quality_${k}`);
  for (const [k, vals] of Object.entries(SLICE_ENUMS)) if (!vals.includes(raw.slice[k])) codes.push(`bad_slice_${k}`);

  if (!Array.isArray(raw.detections) || raw.detections.length > 30) codes.push('bad_detections');
  else for (const d of raw.detections) if (!d || !LABELS.includes(d.label) || !isNum(d.confidence) || d.confidence < 0 || d.confidence > 1) { codes.push('bad_detection'); break; }
  if (!Array.isArray(raw.ocrRoutes) || raw.ocrRoutes.length > 60) codes.push('bad_ocrRoutes');
  else for (const o of raw.ocrRoutes) if (!o || typeof o.token !== 'string' || !ROUTE_RE.test(normaliseRoute(o.token)) || !isNum(o.confidence) || o.confidence < 0 || o.confidence > 1) { codes.push('bad_ocrRoute'); break; }
  if (!Array.isArray(raw.measurements) || raw.measurements.length > 20) codes.push('bad_measurements');
  else for (const m of raw.measurements) if (!m || !MEASUREMENT_KINDS.includes(m.kind) || !isNum(m.valueMm) || m.valueMm < 0 || m.valueMm > 5000 || !Object.prototype.hasOwnProperty.call(INSTRUMENTS, m.instrument)) { codes.push('bad_measurement'); break; }
  if (codes.length) return { ok: false, codes: [...new Set(codes)], capture: null };
  return {
    ok: true, codes: [],
    capture: {
      captureId: raw.captureId, stopId: raw.stopId, t, deviceId: raw.deviceId, imageHash: raw.imageHash, redactionAttested: raw.redactionAttested,
      quality: { ...raw.quality }, slice: { ...raw.slice },
      detections: raw.detections.map((d) => ({ label: d.label, confidence: d.confidence })),
      ocrRoutes: raw.ocrRoutes.map((o) => ({ token: normaliseRoute(o.token), confidence: o.confidence })),
      measurements: raw.measurements.map((m) => ({ kind: m.kind, valueMm: m.valueMm, instrument: m.instrument })),
    },
  };
}

/** Quality verdict and capture guidance codes for the inspector. Over device-supplied metrics only. */
export function assessQuality(q, thresholds = DEFAULT_POLICY.quality) {
  const t = { ...DEFAULT_POLICY.quality, ...thresholds };
  const flags = []; const guidance = [];
  if (q.blurVariance < t.minBlurVariance) { flags.push('blurry'); guidance.push('hold_steady_and_refocus'); }
  if (q.meanLuma < t.minMeanLuma || q.underexposedFraction > t.maxClippedFraction) { flags.push('too_dark'); guidance.push('use_torch_or_retake_in_daylight'); }
  if (q.meanLuma > t.maxMeanLuma || q.overexposedFraction > t.maxClippedFraction) { flags.push('too_bright'); guidance.push('avoid_glare_change_angle'); }
  if (Math.min(q.widthPx, q.heightPx) < t.minShortSidePx) { flags.push('low_resolution'); guidance.push('move_closer_keep_board_in_frame'); }
  return { usable: flags.length === 0, flags, guidance, score: round(clamp(1 - flags.length * 0.25, 0, 1), 2) };
}

/** What an inspector should capture and measure, in order. Plain steps for a mobile screen. */
export function buildCaptureChecklist(stop, policy = DEFAULT_POLICY) {
  const p = mergePolicy(policy);
  const steps = [
    { id: 'wide_view', text: 'Take a wide photo of the stop from the road side so the shelter and boarding area are visible. Do not include people or vehicle plates; if any are in view, retake or let the app blur them.' },
    { id: 'route_board', text: stop.expectedRoutes.length ? `Take a straight-on photo of the route board with all text in frame. The record expects ${stop.expectedRoutes.length} route number(s).` : 'Take a straight-on photo of the route board if there is one. The record lists no routes.' },
    { id: 'boarding_zone', text: 'Take a photo along the boarding area showing the kerb and anything that blocks it.' },
    { id: 'measure_kerb', text: `Measure the kerb height with a tape, laser or level and enter it in millimetres. The reference range is ${p.kerbHeightMm[0]} to ${p.kerbHeightMm[1]} mm (placeholder).` },
    { id: 'measure_gap', text: `Measure the gap at the boarding point in millimetres. The reference limit is ${p.maxPlatformGapMm} mm (placeholder).` },
    { id: 'measure_width', text: `Measure the clear width of the boarding area in millimetres. The reference minimum is ${p.minClearWidthMm} mm (placeholder).` },
  ];
  if (stop.shelterExpected) steps.splice(1, 0, { id: 'shelter', text: 'Take a photo of the shelter roof, panels and seating.' });
  if (stop.tactileExpected) steps.push({ id: 'tactile', text: 'Take a photo of the tactile paving at the boarding point.' });
  return { stopId: stop.stopId, steps, manualMode: 'If the app cannot analyse the photos, record what you see and the measurements. A reviewer will decide.' };
}

// ---------------------------------------------------------------------------
// Inference adapter with safe fallback
// ---------------------------------------------------------------------------

export function normalizeModelOutput(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.detections)) return { ok: false, error: 'output_not_object' };
  if (raw.detections.length > 30) return { ok: false, error: 'too_many_detections' };
  const detections = [];
  for (const d of raw.detections) {
    if (!d || !LABELS.includes(d.label) || !isNum(d.confidence) || d.confidence < 0 || d.confidence > 1) return { ok: false, error: 'bad_detection' };
    detections.push({ label: d.label, confidence: d.confidence });
  }
  const ocr = [];
  for (const o of Array.isArray(raw.ocrRoutes) ? raw.ocrRoutes : []) {
    const token = normaliseRoute(o && o.token);
    if (!ROUTE_RE.test(token) || !isNum(o.confidence) || o.confidence < 0 || o.confidence > 1) return { ok: false, error: 'bad_ocr_route' };
    ocr.push({ token, confidence: o.confidence });
  }
  return { ok: true, detections, ocrRoutes: ocr };
}

/** Call a replaceable adapter. Timeout, error and bad output all fall back to manual inspection. */
export async function runInference(adapter, input, { timeoutMs = 3000 } = {}) {
  let timer;
  try {
    const res = await Promise.race([
      Promise.resolve().then(() => adapter(input)),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new BusStopAuditError('timeout', 'timeout')), timeoutMs); }),
    ]);
    const n = normalizeModelOutput(res);
    if (!n.ok) return { ok: false, fallback: 'manual_inspection', reason: n.error, detections: [], ocrRoutes: [] };
    return { ok: true, fallback: null, reason: null, detections: n.detections, ocrRoutes: n.ocrRoutes };
  } catch (err) {
    return { ok: false, fallback: 'manual_inspection', reason: err && err.code === 'timeout' ? 'timeout' : 'adapter_error', detections: [], ocrRoutes: [] };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Route board comparison and measurements
// ---------------------------------------------------------------------------

function editDistanceAtMostOne(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1; else if (a.length < b.length) j += 1; else { i += 1; j += 1; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Compare OCR route tokens with the asset record. Tokens below the confidence floor are ignored.
 * A near match (one character off, tokens of length 3 or more) is "uncertain", not a mismatch.
 */
export function compareRoutes(expected, ocr, policy = DEFAULT_POLICY) {
  const p = mergePolicy(policy);
  const read = [...new Set(ocr.filter((o) => o.confidence >= p.minOcrTokenConfidence).map((o) => o.token))].sort();
  const exp = [...new Set(expected.map(normaliseRoute))].sort();
  const matched = []; const uncertain = []; const missing = [];
  const usedRead = new Set();
  for (const e of exp) {
    if (read.includes(e)) { matched.push(e); usedRead.add(e); continue; }
    const near = read.find((r) => !usedRead.has(r) && e.length >= 3 && r.length >= 3 && editDistanceAtMostOne(e, r));
    if (near) { uncertain.push({ expected: e, read: near }); usedRead.add(near); } else missing.push(e);
  }
  const unexpected = read.filter((r) => !usedRead.has(r) && !exp.includes(r));
  const readable = read.length >= p.minRouteTokensForMismatch;
  return { readable, matched, uncertain, missing: readable ? missing : [], unexpected: readable ? unexpected : [], unreadable: !readable, tokensRead: read.length };
}

/** Evaluate manual measurements against the policy. Within instrument tolerance of a limit is "borderline". */
export function evaluateMeasurements(measurements, policy = DEFAULT_POLICY) {
  const p = mergePolicy(policy);
  const out = [];
  for (const m of measurements) {
    const tol = INSTRUMENTS[m.instrument];
    let code; let margin;
    if (m.kind === 'kerb_height_mm') {
      code = 'kerb_height_out_of_range';
      margin = m.valueMm < p.kerbHeightMm[0] ? p.kerbHeightMm[0] - m.valueMm : m.valueMm > p.kerbHeightMm[1] ? m.valueMm - p.kerbHeightMm[1] : -Math.min(m.valueMm - p.kerbHeightMm[0], p.kerbHeightMm[1] - m.valueMm);
    } else if (m.kind === 'platform_gap_mm') {
      code = 'platform_gap_too_large'; margin = m.valueMm - p.maxPlatformGapMm;
    } else {
      code = 'clear_width_too_small'; margin = p.minClearWidthMm - m.valueMm;
    }
    const status = margin > tol ? 'measured_fail' : margin >= -tol ? 'borderline' : 'measured_pass';
    out.push({ code, status, kind: m.kind, valueMm: m.valueMm, instrument: m.instrument, toleranceMm: tol, marginMm: round(margin, 1) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Findings and routing
// ---------------------------------------------------------------------------

/**
 * Turn one capture into suggested findings. Measurements take priority over vision for the
 * boarding zone. Conflicting labels or low confidence give a finding that needs manual
 * inspection, never a quiet guess.
 */
export function deriveFindings(capture, stop, { policy = DEFAULT_POLICY, inference = null } = {}) {
  const p = mergePolicy(policy);
  const det = inference && inference.ok ? inference.detections : capture.detections;
  const ocr = inference && inference.ok ? inference.ocrRoutes : capture.ocrRoutes;
  const best = (label) => det.filter((d) => d.label === label).reduce((m, d) => Math.max(m, d.confidence), 0);
  const findings = [];
  const add = (code, status, confidence, evidence, extra = {}) => findings.push({ code, status, confidence: round(confidence, 2), needsManual: status === 'conflict' || status === 'borderline' || confidence < p.highConfidence, evidence, ...extra });

  const pairs = [['route_board_present', 'route_board_absent'], ['shelter_intact', 'shelter_absent'], ['shelter_intact', 'shelter_damaged'], ['boarding_zone_clear', 'boarding_zone_obstructed'], ['tactile_paving_present', 'tactile_paving_absent']];
  const conflicted = new Set();
  for (const [a, b] of pairs) if (best(a) >= p.reviewConfidence && best(b) >= p.reviewConfidence) { conflicted.add(a); conflicted.add(b); }

  const vision = (label, code, applies = true) => {
    const c = best(label);
    if (!applies || c < p.reviewConfidence) return;
    if (conflicted.has(label)) add(code, 'conflict', c, [`label_${label}`, 'contradicting_label']);
    else add(code, 'suspected', c, [`label_${label}`]);
  };
  vision('route_board_absent', 'missing_route_board', stop.expectedRoutes.length > 0);
  vision('route_board_damaged', 'damaged_route_board');
  vision('shelter_damaged', 'damaged_shelter', stop.shelterExpected);
  vision('shelter_absent', 'missing_shelter', stop.shelterExpected);
  vision('tactile_paving_absent', 'tactile_paving_missing', stop.tactileExpected);

  const measured = evaluateMeasurements(capture.measurements, p);
  for (const m of measured) {
    if (m.status === 'measured_pass') continue;
    add(m.code, m.status, 1, [`${m.kind}_${m.valueMm}`, `instrument_${m.instrument}`], { measurement: m });
  }
  if (best('boarding_zone_obstructed') >= p.reviewConfidence) {
    if (conflicted.has('boarding_zone_obstructed')) add('obstructed_boarding_zone', 'conflict', best('boarding_zone_obstructed'), ['label_boarding_zone_obstructed', 'contradicting_label']);
    else add('obstructed_boarding_zone', 'suspected', best('boarding_zone_obstructed'), ['label_boarding_zone_obstructed']);
  }

  const boardSeen = best('route_board_present') >= p.reviewConfidence || ocr.length > 0;
  if (stop.expectedRoutes.length && boardSeen && best('route_board_absent') < p.reviewConfidence) {
    const cmp = compareRoutes(stop.expectedRoutes, ocr, p);
    if (cmp.unreadable) add('route_info_mismatch', 'unreadable', 0, ['board_text_not_read'], { routeComparison: cmp });
    else if (cmp.missing.length || cmp.unexpected.length) {
      const conf = ocr.length ? ocr.reduce((s, o) => s + o.confidence, 0) / ocr.length : 0;
      add('route_info_mismatch', 'suspected', conf, ['ocr_vs_asset_record'], { routeComparison: cmp });
    }
  }
  findings.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.status < b.status ? -1 : 1));
  return findings;
}

/** Deterministic routing. Every route ends with a human; none creates an order, fine or certificate. */
export function decideRoute({ capture, findings, quality, inference = null }) {
  const reasons = [];
  if (!capture.redactionAttested) return { route: 'blocked_redaction', reasons: ['redaction_not_attested'], humanRequired: true, advisoryOnly: true };
  if (!quality.usable) return { route: 'retake_request', reasons: quality.flags, humanRequired: false, advisoryOnly: true };
  if (inference && !inference.ok) reasons.push(`inference_${inference.reason}`);
  if (findings.some((f) => f.needsManual)) reasons.push('needs_manual_check');
  if (findings.some((f) => f.status === 'measured_fail')) return { route: 'priority_review', reasons: ['measured_fail', ...reasons], humanRequired: true, advisoryOnly: true };
  if (inference && !inference.ok) return { route: 'manual_inspection', reasons, humanRequired: true, advisoryOnly: true };
  if (findings.some((f) => f.status === 'conflict' || f.status === 'unreadable' || f.status === 'borderline')) return { route: 'manual_inspection', reasons, humanRequired: true, advisoryOnly: true };
  if (findings.length) return { route: 'standard_review', reasons: reasons.length ? reasons : ['suspected_issue'], humanRequired: true, advisoryOnly: true };
  return { route: 'no_issue_suggested', reasons: ['no_finding'], humanRequired: false, advisoryOnly: true, note: 'No issue found in this capture. This is not a statement that the stop is accessible.' };
}

// ---------------------------------------------------------------------------
// Review workflow: decisions, appeals, audit
// ---------------------------------------------------------------------------

export const DECISIONS = Object.freeze(['confirm', 'correct', 'reject', 'escalate']);

/** Review desk. Tasks are created from analysed captures; only a human decision confirms a finding. */
export function createReviewDesk(audit, { now = () => new Date().toISOString() } = {}) {
  const tasks = [];
  const find = (id) => { const t = tasks.find((x) => x.id === id); if (!t) throw new BusStopAuditError('unknown task', 'not_found'); return t; };
  return {
    create({ capture, stop, findings, route }) {
      if (!['priority_review', 'standard_review', 'manual_inspection'].includes(route.route)) throw new BusStopAuditError('route does not create a task', 'invalid_input');
      const task = { id: `task-${tasks.length + 1}`, stopId: stop.stopId, captureId: capture.captureId, deviceId: capture.deviceId, imageHash: capture.imageHash, route: route.route, status: 'open', findings: findings.map((f) => ({ ...f })), decisions: [], appeal: null, createdAt: now() };
      tasks.push(task);
      audit.append({ action: 'task_created', role: 'reviewer', actorId: 'system', subject: task.id, codes: [route.route] });
      return JSON.parse(JSON.stringify(task));
    },
    decide(id, { findingCode, decision, correctedCode = null, reasonCode, actorId, role }) {
      requireRole(role, 'decide_task');
      const t = find(id);
      if (!DECISIONS.includes(decision)) throw new BusStopAuditError('bad decision', 'invalid_input');
      if (!CODE_RE.test(String(reasonCode))) throw new BusStopAuditError('a reason code is required', 'invalid_input');
      const f = t.findings.find((x) => x.code === findingCode);
      if (!f) throw new BusStopAuditError('unknown finding on this task', 'not_found');
      if (decision === 'correct' && !FINDING_CODES.includes(correctedCode)) throw new BusStopAuditError('correct needs a valid finding code', 'invalid_input');
      if (decision !== 'correct' && correctedCode !== null) throw new BusStopAuditError('only correct carries a code', 'invalid_input');
      if (f.review && f.review.decision !== 'escalate') throw new BusStopAuditError('finding already decided', 'conflict');
      f.review = { decision, correctedCode, reasonCode, by: audit.pseudonym(actorId), at: now() };
      t.decisions.push({ findingCode, ...f.review });
      if (t.findings.every((x) => x.review && x.review.decision !== 'escalate')) t.status = 'decided'; else if (decision === 'escalate') t.status = 'escalated';
      audit.append({ action: `finding_${decision}`, role, actorId, subject: id, codes: [reasonCode] });
      return JSON.parse(JSON.stringify(t));
    },
    appeal(id, { findingCode, reasonCode, actorId, role }) {
      requireRole(role, 'file_appeal');
      const t = find(id);
      const f = t.findings.find((x) => x.code === findingCode);
      if (!f || !f.review || f.review.decision === 'reject' || f.review.decision === 'escalate') throw new BusStopAuditError('only a decided, upheld finding can be appealed', 'precondition_failed');
      if (t.appeal) throw new BusStopAuditError('already appealed', 'conflict');
      if (!CODE_RE.test(String(reasonCode))) throw new BusStopAuditError('a reason code is required', 'invalid_input');
      t.appeal = { findingCode, reasonCode, status: 'open', by: audit.pseudonym(actorId), resolvedBy: null, outcome: null };
      audit.append({ action: 'appeal_filed', role, actorId, subject: id, codes: [reasonCode] });
      return JSON.parse(JSON.stringify(t));
    },
    resolveAppeal(id, { outcome, reasonCode, actorId, role }) {
      requireRole(role, 'resolve_appeal');
      const t = find(id);
      if (!t.appeal || t.appeal.status !== 'open') throw new BusStopAuditError('no open appeal', 'precondition_failed');
      const f = t.findings.find((x) => x.code === t.appeal.findingCode);
      if (audit.pseudonym(actorId) === f.review.by) throw new BusStopAuditError('the original reviewer cannot resolve the appeal', 'forbidden');
      if (!['upheld', 'overturned'].includes(outcome) || !CODE_RE.test(String(reasonCode))) throw new BusStopAuditError('bad outcome', 'invalid_input');
      t.appeal.status = 'resolved'; t.appeal.outcome = outcome; t.appeal.resolvedBy = audit.pseudonym(actorId);
      if (outcome === 'overturned') f.review = { ...f.review, decision: 'reject', reasonCode: 'appeal_overturned', at: now() };
      audit.append({ action: `appeal_${outcome}`, role, actorId, subject: id, codes: [reasonCode] });
      return JSON.parse(JSON.stringify(t));
    },
    list: () => JSON.parse(JSON.stringify(tasks)),
  };
}

// ---------------------------------------------------------------------------
// Duplicates, corroboration, before and after, reports
// ---------------------------------------------------------------------------

/**
 * Group suggested findings by stop and code within the corroboration window. A finding is
 * "corroborated" when two different devices agree or any capture carries a failed measurement;
 * a repeated upload from one device never corroborates itself.
 */
export function clusterFindings(analysed, { now = Date.now(), policy = DEFAULT_POLICY } = {}) {
  const p = mergePolicy(policy);
  const groups = new Map();
  for (const a of analysed) {
    if (now - a.capture.t > p.corroborationDays * DAY) continue;
    for (const f of a.findings) {
      const k = `${a.capture.stopId}|${f.code}`;
      const g = groups.get(k) || { stopId: a.capture.stopId, code: f.code, devices: new Set(), captures: new Set(), hashes: new Set(), measuredFail: false };
      g.devices.add(a.capture.deviceId); g.captures.add(a.capture.captureId); g.hashes.add(a.capture.imageHash);
      if (f.status === 'measured_fail') g.measuredFail = true;
      groups.set(k, g);
    }
  }
  return [...groups.values()].map((g) => ({ stopId: g.stopId, code: g.code, captures: g.captures.size, distinctDevices: g.devices.size, distinctImages: g.hashes.size, corroboration: g.measuredFail ? 'corroborated_by_measurement' : g.devices.size >= 2 && g.hashes.size >= 2 ? 'corroborated_by_devices' : 'single_source' }))
    .sort((a, b) => (a.stopId + a.code < b.stopId + b.code ? -1 : 1));
}

/** Before and after a repair or re-audit: which codes resolved, persisted or are new. */
export function compareAudits(beforeCodes, afterCodes) {
  const b = new Set(beforeCodes); const a = new Set(afterCodes);
  return { resolved: [...b].filter((c) => !a.has(c)).sort(), persisted: [...b].filter((c) => a.has(c)).sort(), appeared: [...a].filter((c) => !b.has(c)).sort(), improved: [...b].some((c) => !a.has(c)) && ![...a].some((c) => !b.has(c)) };
}

/** Status wording never says compliant or certified. */
export function buildStopReport(stop, tasks, { now = Date.now() } = {}) {
  const confirmed = new Set(); const suspected = new Set(); let undecided = 0;
  for (const t of tasks.filter((x) => x.stopId === stop.stopId)) {
    for (const f of t.findings) {
      if (f.review && (f.review.decision === 'confirm' || f.review.decision === 'correct')) confirmed.add(f.review.decision === 'correct' ? f.review.correctedCode : f.code);
      else if (!f.review || f.review.decision === 'escalate') { suspected.add(f.code); undecided += 1; }
    }
  }
  const status = confirmed.size ? 'issues_confirmed_by_reviewer' : suspected.size ? 'issues_suspected' : tasks.some((t) => t.stopId === stop.stopId) ? 'no_issue_found_advisory' : 'insufficient_evidence';
  const words = { issues_confirmed_by_reviewer: 'Issues confirmed by a reviewer', issues_suspected: 'Issues suspected, awaiting review', no_issue_found_advisory: 'No issue found in reviewed captures (advisory, not a certification)', insufficient_evidence: 'Not enough evidence' };
  const list = [...confirmed].sort();
  return { schemaVersion: SCHEMA_VERSION, stopId: stop.stopId, asOf: iso(now), status, statusText: words[status], confirmedFindings: list, suspectedFindings: [...suspected].sort(), undecidedFindings: undecided, text: `Stop ${stop.stopId}: ${words[status]}.${list.length ? ` Confirmed: ${list.map((c) => c.replace(/_/g, ' ')).join(', ')}.` : ''} This report is advisory. It is not an accessibility compliance certificate or a legal finding.` };
}

/** Convert reviewer-confirmed findings into the observation shape used by busStopAccessibilityService. */
export function toObservations(tasks, stopId, { observedAt }) {
  const map = { missing_shelter: ['shelter', false], damaged_shelter: ['shelter', false], tactile_paving_missing: ['tactilePaving', false], kerb_height_out_of_range: ['kerbAccess', false], platform_gap_too_large: ['kerbAccess', false], clear_width_too_small: ['kerbAccess', false], obstructed_boarding_zone: ['kerbAccess', false], missing_route_board: ['signage', false], damaged_route_board: ['signage', false], route_info_mismatch: ['signage', false] };
  const out = []; const seen = new Set();
  for (const t of tasks.filter((x) => x.stopId === stopId)) {
    for (const f of t.findings) {
      if (!f.review || !['confirm', 'correct'].includes(f.review.decision)) continue;
      const code = f.review.decision === 'correct' ? f.review.correctedCode : f.code;
      const m = map[code];
      if (!m || seen.has(`${m[0]}`)) continue;
      seen.add(m[0]);
      out.push({ attribute: m[0], present: m[1], source: 'official', observedAt, moderation: 'approved' });
    }
  }
  return out;
}

export function describeFinding(f) {
  const status = { suspected: 'suspected by the model', conflict: 'the photos disagree', unreadable: 'text could not be read', borderline: 'within measurement tolerance of the limit', measured_fail: 'measured outside the reference' }[f.status] || f.status;
  return `${f.code.replace(/_/g, ' ')}: ${status}${f.needsManual ? ', needs a manual check' : ''}.`;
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

function prf(list) {
  const tp = list.filter((s) => s.predicted && s.truth).length; const fp = list.filter((s) => s.predicted && !s.truth).length; const fn = list.filter((s) => !s.predicted && s.truth).length; const tn = list.length - tp - fp - fn;
  return { n: list.length, tp, fp, fn, tn, precision: tp + fp ? round(tp / (tp + fp)) : null, recall: tp + fn ? round(tp / (tp + fn)) : null, recallCi: wilson(tp, tp + fn), precisionCi: wilson(tp, tp + fp), accuracy: round((tp + tn) / list.length), accuracyCi: wilson(tp + tn, list.length) };
}

/**
 * Detector robustness by weather, lighting, device and angle on reviewer-labelled captures
 * ({ truth, predicted, slice }). The gate needs enough samples in every required slice, recall
 * at or above the floor in each, and a small recall gap. Baseline: "always report no issue",
 * which has zero recall by design; the comparison is shown so a detector that only matches the
 * base rate cannot pass. Synthetic labels in tests; not evidence about any real model.
 */
export function evaluateDetector(samples, { minSlice = 20, minRecall = 0.7, maxRecallGap = 0.2 } = {}) {
  if (!Array.isArray(samples) || !samples.length) throw new BusStopAuditError('samples are required', 'invalid_input');
  const dims = {};
  for (const dim of ['lighting', 'weather', 'angle', 'device']) {
    const vals = [...new Set(samples.map((s) => s.slice[dim]))].sort();
    dims[dim] = Object.fromEntries(vals.map((v) => {
      const st = prf(samples.filter((s) => s.slice[dim] === v));
      const positives = st.tp + st.fn;
      return [v, { ...st, enough: positives >= minSlice, pass: positives >= minSlice && st.recall !== null && st.recall >= minRecall }];
    }));
  }
  const missing = Object.entries(SLICE_ENUMS).flatMap(([dim, vals]) => vals.filter((v) => !dims[dim][v] || !dims[dim][v].enough).map((v) => `${dim}:${v}`));
  const failing = Object.entries(dims).flatMap(([dim, d]) => Object.entries(d).filter(([, s]) => s.enough && !s.pass).map(([v]) => `${dim}:${v}`));
  const recalls = Object.values(dims).flatMap((d) => Object.values(d)).filter((s) => s.enough && s.recall !== null).map((s) => s.recall);
  const gap = recalls.length ? round(Math.max(...recalls) - Math.min(...recalls)) : null;
  const overall = prf(samples);
  const base = prf(samples.map((s) => ({ ...s, predicted: false })));
  return { overall, dims, gap, missingSlices: missing, failingSlices: failing, gate: { passes: !missing.length && !failing.length && gap !== null && gap <= maxRecallGap, minSlice, minRecall, maxRecallGap }, baseline: { name: 'always_no_issue', accuracy: base.accuracy, recall: base.recall }, caveat: 'Computed on the supplied reviewer-labelled sample only.' };
}

/** Raw images are not held here. Metrics and findings expire by class; hashes are kept for corroboration only. */
export function sweepRetention({ captures = [], tasks = [] }, now = Date.now(), policy = DEFAULT_POLICY) {
  const r = mergePolicy(policy).retention;
  return {
    captures: captures.filter((c) => now - c.t <= r.metricsDays * DAY),
    tasks: tasks.filter((t) => now - Date.parse(t.createdAt) <= r.metricsDays * DAY),
    droppedCaptures: captures.filter((c) => now - c.t > r.metricsDays * DAY).length,
    note: `Redacted images should be deleted after ${r.redactedImageDays} days and raw images after ${r.rawImageDays} days by the storage layer.`,
  };
}

