/**
 * Government hospital facility fault and accessibility reporting (#2784).
 *
 * A pure, dependency-free core for reporting and triaging infrastructure faults in a
 * government hospital building: lifts, ramps, toilets, signage and waiting areas.
 * It handles the building and its assets only. It has no field for a patient, a
 * diagnosis, a bed or a record, and it rejects such data. It does NOT include a
 * camera app, a trained vision model, OpenCV, storage, HTTP routes or UI.
 *
 * Sections:
 *   1. Capture guidance and image-quality checks (pure functions over metadata or a
 *      gray buffer, no model).
 *   2. Closed report schema, privacy and emergency guards.
 *   3. Replaceable vision contract with fallback, calibration and visible limits.
 *      A suggestion never sets a defect or a priority.
 *   4. Deterministic priority rules and an escalation ladder (advisory).
 *   5. Duplicate clustering and before/after repair comparison.
 *   6. Service: roles, human confirmation, appeals, work orders, retention, audit.
 *   7. Robustness evaluation across weather, lighting, device and camera angle.
 *
 * Generic building blocks (hash, audit chain, calibration, review queue, retention,
 * redaction, message catalog) are imported from toiletInspectionService.js and the
 * blur metric from floodDepthEstimationService.js instead of being copied.
 *
 * Outputs are advisory. Nothing here is a legal finding, a fine, an accreditation or a
 * safety or fitness certification, and every priority needs a human to confirm it.
 * All thresholds, SLA hours and role names are PLACEHOLDERS for tests; the hospital
 * authority sets and reviews its own.
 */
import {
  sha256Hex,
  stableStringify,
  findForbiddenContent,
  sanitizeNote,
  isOpaqueId,
  parseIsoUtc,
  createAuditLog,
  calibrateScore,
  evaluateClassifier,
  runInferenceSafely,
  applyRetention,
  createReviewQueue,
  createMessageCatalog,
} from './toiletInspectionService.js';
import { laplacianVariance } from './floodDepthEstimationService.js';

export { redactRegions } from './toiletInspectionService.js';

export const SCHEMA_VERSION = 'hospital-fault/1';
export const RULES_VERSION = 'hospital-fault-rules/1';
export const MODEL_CONTRACT_VERSION = 'hospital-fault-model-contract/1';

/** Categories and the defect codes allowed for each. */
export const CATEGORY_DEFECTS = Object.freeze({
  lift: Object.freeze(['out_of_service', 'door_fault', 'leveling_fault', 'no_floor_indicator', 'no_alarm_or_intercom', 'braille_buttons_missing']),
  ramp: Object.freeze(['blocked', 'damaged_surface', 'missing_handrail', 'steep_or_no_landing', 'slippery_surface']),
  toilet: Object.freeze(['accessible_toilet_locked', 'fixture_broken', 'no_grab_bars', 'water_supply_fault', 'floor_wet_or_blocked', 'no_emergency_call']),
  signage: Object.freeze(['missing_directional', 'illegible', 'no_tactile_or_braille', 'no_accessible_route_sign', 'wrong_or_outdated']),
  waiting_area: Object.freeze(['no_seating', 'broken_seating', 'no_space_for_wheelchair', 'poor_lighting', 'obstructed_path']),
});
export const CATEGORIES = Object.freeze(Object.keys(CATEGORY_DEFECTS));
export const ANGLES = Object.freeze(['front', 'oblique', 'close_up', 'wide']);
export const ZONE_KINDS = Object.freeze(['emergency', 'critical_care_access', 'opd', 'ward_access', 'pharmacy_diagnostics', 'general']);
export const PRIORITIES = Object.freeze(['P1_urgent', 'P2_high', 'P3_routine', 'P4_low']);

/**
 * Base rule per defect: starting priority plus two flags. `access` marks a fault that can
 * remove a step-free or assisted route. `safety` marks a fault that can hurt someone.
 */
export const DEFECT_RULES = Object.freeze({
  'lift.out_of_service': { base: 'P2_high', access: true, safety: false },
  'lift.door_fault': { base: 'P2_high', access: true, safety: true },
  'lift.leveling_fault': { base: 'P2_high', access: true, safety: true },
  'lift.no_floor_indicator': { base: 'P3_routine', access: false, safety: false },
  'lift.no_alarm_or_intercom': { base: 'P2_high', access: false, safety: true },
  'lift.braille_buttons_missing': { base: 'P3_routine', access: false, safety: false },
  'ramp.blocked': { base: 'P2_high', access: true, safety: false },
  'ramp.damaged_surface': { base: 'P3_routine', access: true, safety: true },
  'ramp.missing_handrail': { base: 'P2_high', access: false, safety: true },
  'ramp.steep_or_no_landing': { base: 'P3_routine', access: true, safety: false },
  'ramp.slippery_surface': { base: 'P2_high', access: false, safety: true },
  'toilet.accessible_toilet_locked': { base: 'P2_high', access: true, safety: false },
  'toilet.fixture_broken': { base: 'P3_routine', access: false, safety: false },
  'toilet.no_grab_bars': { base: 'P3_routine', access: true, safety: false },
  'toilet.water_supply_fault': { base: 'P2_high', access: false, safety: false },
  'toilet.floor_wet_or_blocked': { base: 'P2_high', access: false, safety: true },
  'toilet.no_emergency_call': { base: 'P2_high', access: false, safety: true },
  'signage.missing_directional': { base: 'P3_routine', access: false, safety: false },
  'signage.illegible': { base: 'P4_low', access: false, safety: false },
  'signage.no_tactile_or_braille': { base: 'P4_low', access: false, safety: false },
  'signage.no_accessible_route_sign': { base: 'P3_routine', access: false, safety: false },
  'signage.wrong_or_outdated': { base: 'P4_low', access: false, safety: false },
  'waiting_area.no_seating': { base: 'P3_routine', access: false, safety: false },
  'waiting_area.broken_seating': { base: 'P3_routine', access: false, safety: true },
  'waiting_area.no_space_for_wheelchair': { base: 'P3_routine', access: true, safety: false },
  'waiting_area.poor_lighting': { base: 'P3_routine', access: false, safety: false },
  'waiting_area.obstructed_path': { base: 'P2_high', access: false, safety: true },
});

export const DEFAULT_POLICY = Object.freeze({
  quality: Object.freeze({ minWidthPx: 640, minHeightPx: 480, minBlurVariance: 60, minLuma: 45, maxLuma: 215, maxClippedFraction: 0.3 }),
  thresholds: Object.freeze({ suggestMin: 0.85, reviewMin: 0.5 }),
  maxPhotos: 4,
  maxMaskedFraction: 0.4,
  maxReportAgeDays: 14,
  maxBatch: 50,
  duplicateWindowDays: 14,
  repeatBumpAt: 3,
  slaHours: Object.freeze({ P1_urgent: 24, P2_high: 72, P3_routine: 240, P4_low: 720 }),
  escalationLadder: Object.freeze(['facility_supervisor', 'hospital_administrator', 'external_grievance_officer']),
  escalationMultipliers: Object.freeze([1, 2, 4]),
  retentionDays: Object.freeze({ report: 730, work_order: 1095, audit_event: 1095 }),
  rawMediaMaxDays: 7,
});

export const ROLE_PERMISSIONS = Object.freeze({
  reporter: ['submit', 'view_own', 'appeal'],
  facility_reviewer: ['submit', 'view_own', 'view_all', 'list', 'claim', 'decide', 'appeal', 'create_work_order', 'verify_repair'],
  lead_reviewer: ['view_all', 'list', 'resolve_appeal', 'view_work_orders', 'view_overdue'],
  maintenance: ['view_work_orders', 'update_work_order'],
  auditor: ['view_all', 'view_audit', 'view_work_orders', 'view_overdue'],
  privacy_officer: ['run_retention', 'view_audit'],
});

/** Shown with every model suggestion. */
export const MODEL_LIMITATIONS = Object.freeze([
  'The suggestion comes from a replaceable image model that may be wrong, and it can miss faults that are out of frame, hidden or dark.',
  'It was not validated for every device, weather, lighting condition or camera angle. See the robustness report for the groups that were tested.',
  'It cannot see whether a lift or ramp works. Only a person using or testing it can confirm that.',
  'It is not a safety, accessibility or legal finding and not a certification of the building.',
]);

// ---- 1. capture guidance and image quality -------------------------------------------------------------

const GUIDANCE = Object.freeze({
  resolution_too_low: 'Move a little closer or use the main camera. The photo is too small to check.',
  too_blurry: 'Hold the phone steady, tap to focus and retake the photo.',
  too_dark: 'The photo is too dark. Switch on the light or step toward a lit area and retake it.',
  too_bright: 'The photo is too bright. Avoid pointing the camera at windows or lamps and retake it.',
  glare_or_saturation: 'There is glare or a washed-out area. Tilt the camera slightly and retake the photo.',
  missing_quality_metadata: 'The photo could not be checked. Retake it or use manual mode.',
  too_much_masked: 'Too much of the photo had to be hidden to protect privacy. Retake it when fewer people are in view.',
});

/** Data for the capture screen: what to photograph for each category and what to avoid. */
export function captureGuidance(category) {
  if (!CATEGORY_DEFECTS[category]) throw new Error('unknown category');
  return {
    category,
    warnings: [
      'Photograph the equipment or the space, not people. If someone is in view, wait or retake the photo.',
      'Do not photograph patients, beds, records, screens or notice boards that show names or numbers.',
      'Faces and number plates are hidden on your device before the photo is sent.',
      'If someone is hurt or trapped, call the hospital emergency number first. This form is not an emergency line.',
    ],
    steps: [
      { step: 1, text: 'Stand about two metres back and take one wide photo that shows where the fault is.' },
      { step: 2, text: 'Take one close photo of the fault itself.' },
      { step: 3, text: 'Choose the fault types that apply, or use manual mode if you cannot take a photo.' },
    ],
    defectCodes: CATEGORY_DEFECTS[category].slice(),
    angles: ANGLES.slice(),
    manualModeAvailable: true,
  };
}

/** Quality measures from a gray buffer (row-major 0-255). The blur metric is the Laplacian variance. */
export function measureGrayImage(gray, width, height) {
  const blurVariance = laplacianVariance(gray, width, height);
  let sum = 0; let clipped = 0;
  for (let i = 0; i < gray.length; i += 1) {
    sum += gray[i];
    if (gray[i] <= 5 || gray[i] >= 250) clipped += 1;
  }
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { widthPx: width, heightPx: height, blurVariance: r4(blurVariance), meanLuma: r4(sum / gray.length), clippedFraction: r4(clipped / gray.length) };
}

/** Pass or fail with reasons and plain-language retake guidance. Poor quality is a normal outcome, not an error. */
export function assessPhotoQuality(meta, policy = DEFAULT_POLICY) {
  const q = policy.quality; const reasons = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!meta || typeof meta !== 'object') reasons.push('missing_quality_metadata');
  else {
    if (!num(meta.widthPx) || !num(meta.heightPx) || meta.widthPx < q.minWidthPx || meta.heightPx < q.minHeightPx) reasons.push('resolution_too_low');
    if (!num(meta.blurVariance) || meta.blurVariance < q.minBlurVariance) reasons.push('too_blurry');
    if (!num(meta.meanLuma)) reasons.push('missing_quality_metadata');
    else if (meta.meanLuma < q.minLuma) reasons.push('too_dark');
    else if (meta.meanLuma > q.maxLuma) reasons.push('too_bright');
    if (num(meta.clippedFraction) && meta.clippedFraction > q.maxClippedFraction && !reasons.includes('too_dark') && !reasons.includes('too_bright')) reasons.push('glare_or_saturation');
    if (num(meta.maskedFraction) && meta.maskedFraction > (policy.maxMaskedFraction ?? 0.4)) reasons.push('too_much_masked');
  }
  const uniq = [...new Set(reasons)];
  return { ok: uniq.length === 0, reasons: uniq, guidance: uniq.map((r) => GUIDANCE[r]) };
}

// ---- 2. report schema and guards --------------------------------------------------------------------------

const HEX64_RE = /^[0-9a-f]{64}$/;
const REPORT_KEYS = new Set(['schemaVersion', 'reportId', 'facilityId', 'zoneId', 'category', 'declaredDefects', 'capturedAt', 'photos', 'manualMode', 'note']);
const PHOTO_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'blurVariance', 'meanLuma', 'clippedFraction', 'maskedFraction', 'angle', 'personDetectedBeforeMask', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'personsMasked', 'platesMasked', 'maskVersion']);

// Patient or record data has no place in a facility fault report. Best-effort, English and key based.
const PATIENT_KEY_RE = /(patient|mrn|uhid|diagnos|prescription|admission|discharge|medical|bedno|bednumber|wardno|opdno|ipno|insurance|abha)/i;
const PATIENT_TEXT_RE = /\b(mrn|uhid|ip\s*no|op\s*no|diagnos\w*|prescription|aadhaa?r|abha)\b|\bbed\s*(no\.?|number)?\s*\d+\b/i;
// An emergency or a person in danger is not handled as a facility fault report.
const EMERGENCY_TEXT_RE = /\b(trapped|stuck inside|on fire|smoke|collapsed|bleeding|unconscious|injured|heart attack|medical emergency|someone fell|person fell)\b/i;

export function findPatientData(value, path = '$', out = [], depth = 0) {
  if (depth > 8) { out.push(`${path} (too deep)`); return out; }
  if (typeof value === 'string') { if (!HEX64_RE.test(value) && PATIENT_TEXT_RE.test(value)) out.push(`${path} (record or patient identifier in text)`); return out; }
  if (Array.isArray(value)) { value.forEach((v, i) => findPatientData(v, `${path}[${i}]`, out, depth + 1)); return out; }
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) {
      if (PATIENT_KEY_RE.test(k)) out.push(`${path}.${k}`); else findPatientData(value[k], `${path}.${k}`, out, depth + 1);
    }
  }
  return out;
}

export function detectEmergencyText(text) {
  return typeof text === 'string' && EMERGENCY_TEXT_RE.test(text);
}

function validatePhoto(p, path, errors) {
  if (!p || typeof p !== 'object') { errors.push(`${path} must be an object`); return; }
  for (const k of Object.keys(p)) if (!PHOTO_KEYS.has(k)) errors.push(`${path}: unknown field ${k}`);
  if (!HEX64_RE.test(p.sha256 || '')) errors.push(`${path}.sha256 must be 64 hex characters`);
  if (p.angle !== undefined && !ANGLES.includes(p.angle)) errors.push(`${path}.angle invalid`);
  if (typeof p.personDetectedBeforeMask !== 'boolean') errors.push(`${path}.personDetectedBeforeMask required`);
  const pr = p.privacy;
  if (!pr || typeof pr !== 'object') { errors.push(`${path}.privacy attestation required`); return; }
  for (const k of Object.keys(pr)) if (!PRIVACY_KEYS.has(k)) errors.push(`${path}: unknown privacy field ${k}`);
  if (pr.facesMasked !== true || pr.personsMasked !== true) errors.push(`${path}: image must be masked before upload`);
  if (typeof pr.maskVersion !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(pr.maskVersion)) errors.push(`${path}.privacy.maskVersion invalid`);
}

/**
 * Validate a draft report. Returns `{ ok, errors }`, plus `code: 'emergency_redirect'` when the
 * note describes an emergency (the report is then not stored) and `code: 'patient_data'`.
 */
export function validateReport(report, { facilities, nowMs = Date.now(), policy = DEFAULT_POLICY, maxFutureMs = 5 * 60000 } = {}) {
  const errors = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) return { ok: false, code: 'invalid_report', errors: ['report must be an object'] };
  const patient = findPatientData(report);
  if (patient.length) return { ok: false, code: 'patient_data', errors: [`patient or record data at ${patient.slice(0, 3).join(', ')}; this form never takes it`] };
  const forbidden = findForbiddenContent(report);
  if (forbidden.length) return { ok: false, code: 'forbidden_content', errors: [`forbidden content at ${forbidden.slice(0, 3).join(', ')}`] };
  if (typeof report.note === 'string' && detectEmergencyText(report.note)) {
    return { ok: false, code: 'emergency_redirect', errors: ['the note describes an emergency; call the hospital emergency number first'] };
  }
  for (const k of Object.keys(report)) if (!REPORT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (report.schemaVersion !== undefined && report.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(report.reportId)) errors.push('reportId must be an opaque id');
  const fac = Array.isArray(facilities) ? facilities.find((f) => f.id === report.facilityId) : null;
  if (!fac) errors.push('facilityId unknown');
  else if (!(fac.zones || []).some((z) => z.zoneId === report.zoneId)) errors.push('zoneId unknown for facility');
  if (!CATEGORY_DEFECTS[report.category]) errors.push('category invalid');
  if (!Array.isArray(report.declaredDefects) || report.declaredDefects.length < 1 || report.declaredDefects.length > 6) errors.push('declaredDefects needs 1 to 6 codes');
  else if (CATEGORY_DEFECTS[report.category]) {
    const seen = new Set();
    for (const c of report.declaredDefects) {
      if (!CATEGORY_DEFECTS[report.category].includes(c)) errors.push(`defect ${String(c).slice(0, 40)} not valid for ${report.category}`);
      if (seen.has(c)) errors.push(`defect repeated: ${String(c).slice(0, 40)}`);
      seen.add(c);
    }
  }
  const t = parseIsoUtc(report.capturedAt);
  if (t === null) errors.push('capturedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('capturedAt is in the future');
  else if (nowMs - t > policy.maxReportAgeDays * 86400000) errors.push('report is too old to submit');
  if (report.note !== undefined) { const n = sanitizeNote(report.note); if (!n.ok) errors.push(n.error); }
  if (report.manualMode !== undefined && typeof report.manualMode !== 'boolean') errors.push('manualMode must be a boolean');
  if (!Array.isArray(report.photos)) errors.push('photos must be an array');
  else if (report.manualMode === true) { if (report.photos.length) errors.push('manual mode reports carry no photos'); }
  else if (report.photos.length < 1) errors.push('at least one photo is required, or use manual mode');
  else if (report.photos.length > policy.maxPhotos) errors.push('too many photos');
  else report.photos.forEach((p, i) => validatePhoto(p, `photos[${i}]`, errors));
  return errors.length ? { ok: false, code: 'invalid_report', errors } : { ok: true, errors: [] };
}

// ---- 3. vision contract --------------------------------------------------------------------------------------------

/** Output contract: `{ modelVersion, defects: [{ code, score }] }` with scores in 0..1. */
export function validateModelOutput(o, category) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!Array.isArray(o.defects) || o.defects.length > 12) return 'defects must be an array of at most 12';
  for (const d of o.defects) {
    if (!d || !CATEGORY_DEFECTS[category] || !CATEGORY_DEFECTS[category].includes(d.code)) return 'defect code invalid for category';
    if (!Number.isFinite(d.score) || d.score < 0 || d.score > 1) return 'score must be within 0..1';
  }
  return null;
}

/**
 * Advisory suggestion with visible uncertainty. A defect below the review threshold is dropped;
 * with no usable model the result says `manual_fallback` and the reviewer inspects by hand.
 */
export function buildSuggestion({ inference, calibrationSteps, policy = DEFAULT_POLICY }) {
  const base = { advisory: true, limitations: MODEL_LIMITATIONS.slice(), contractVersion: MODEL_CONTRACT_VERSION };
  if (!inference || !inference.ok) return { ...base, mode: 'manual_fallback', modelVersion: null, defects: [], reason: (inference && inference.fallbackReason) || 'inference_not_configured' };
  const out = [];
  for (const d of inference.output.defects) {
    const c = calibrateScore(calibrationSteps, d.score);
    if (c === null) { out.push({ code: d.code, band: 'uncalibrated', confidence: null, uncertainty: 'unknown' }); continue; }
    const band = c >= policy.thresholds.suggestMin ? 'high' : c >= policy.thresholds.reviewMin ? 'medium' : 'low';
    if (band === 'low') continue;
    out.push({ code: d.code, band, confidence: c, uncertainty: Math.round((1 - c) * 1e4) / 1e4 });
  }
  out.sort((a, b) => (a.code < b.code ? -1 : 1));
  return { ...base, mode: 'model_assisted', modelVersion: inference.output.modelVersion, defects: out, reason: null };
}

// ---- 4. priority and escalation ----------------------------------------------------------------------------------

const rank = (p) => PRIORITIES.indexOf(p);
const bump = (p, to = 'P1_urgent') => (rank(p) > rank(to) ? PRIORITIES[rank(p) - 1] : p);

/**
 * Deterministic, explainable priority from the defects and the zone profile. `zone` is
 * `{ kind, alternateStepFreeRoute }`. `repeatReporters` is the number of distinct reporters in the
 * same duplicate cluster. The result is advisory and always needs human confirmation.
 */
export function prioritize({ category, defects, zone = {}, repeatReporters = 1 }, policy = DEFAULT_POLICY) {
  const reasons = []; let best = 'P4_low';
  const rules = [];
  for (const d of defects || []) {
    const r = DEFECT_RULES[`${category}.${d}`];
    if (!r) continue;
    rules.push({ code: d, ...r });
    if (rank(r.base) < rank(best)) best = r.base;
  }
  if (!rules.length) return { priority: null, reasons: ['no_known_defect'], slaHours: null, rulesVersion: RULES_VERSION, advisory: true, requiresHumanConfirmation: true };
  reasons.push(`base:${best}`);
  const access = rules.some((r) => r.access); const safety = rules.some((r) => r.safety);
  let priority = best;
  if (access && zone.alternateStepFreeRoute === false) { priority = 'P1_urgent'; reasons.push('access_fault_with_no_step_free_alternative'); }
  if (['emergency', 'critical_care_access'].includes(zone.kind) && rank(priority) <= rank('P2_high') && priority !== 'P1_urgent') { priority = bump(priority); reasons.push('zone_is_emergency_or_critical_care_access'); }
  if (safety) reasons.push('safety_related_defect');
  if (repeatReporters >= policy.repeatBumpAt && rank(priority) > rank('P2_high')) { priority = bump(priority, 'P2_high'); reasons.push(`repeated_by_${repeatReporters}_reporters`); }
  return { priority, reasons, slaHours: policy.slaHours[priority], rulesVersion: RULES_VERSION, advisory: true, requiresHumanConfirmation: true };
}

/** Escalation level 0..3 for an unresolved work order of a given age. Level n maps to `escalationLadder[n-1]`. */
export function escalationLevel(priority, ageHours, policy = DEFAULT_POLICY) {
  const sla = policy.slaHours[priority];
  if (!Number.isFinite(sla) || !Number.isFinite(ageHours) || ageHours < 0) return { level: 0, target: null, overdue: false };
  let level = 0;
  policy.escalationMultipliers.forEach((m, i) => { if (ageHours >= sla * m) level = i + 1; });
  return { level, target: level ? policy.escalationLadder[level - 1] : null, overdue: level > 0, slaHours: sla };
}

/** What a reporter is told about next steps. */
export function escalationPath(priority, policy = DEFAULT_POLICY) {
  return {
    priority,
    slaHours: policy.slaHours[priority] ?? null,
    ladder: policy.escalationLadder.map((role, i) => ({ level: i + 1, role, afterHours: (policy.slaHours[priority] ?? 0) * policy.escalationMultipliers[i] })),
    emergencyNote: 'If anyone is in danger, call the hospital emergency number. This channel is not for emergencies.',
  };
}

// ---- 5. duplicates and before/after ----------------------------------------------------------------------------

/**
 * Group reports about the same fault: same facility, zone and category, overlapping defect codes
 * and capture times within the window. Deterministic (union-find over id-sorted input). Identical
 * photo hashes also join a cluster.
 */
export function clusterReports(reports, policy = DEFAULT_POLICY) {
  const list = [...reports].sort((a, b) => (a.reportId < b.reportId ? -1 : 1));
  const parent = new Map(list.map((r) => [r.reportId, r.reportId]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); };
  const win = policy.duplicateWindowDays * 86400000;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]; const b = list[j];
      const sameHash = (a.photoHashes || []).some((h) => (b.photoHashes || []).includes(h));
      const sameSpot = a.facilityId === b.facilityId && a.zoneId === b.zoneId && a.category === b.category
        && a.declaredDefects.some((d) => b.declaredDefects.includes(d))
        && Math.abs(Date.parse(a.capturedAt) - Date.parse(b.capturedAt)) <= win;
      if (sameHash || sameSpot) union(a.reportId, b.reportId);
    }
  }
  const groups = new Map();
  for (const r of list) { const root = find(r.reportId); if (!groups.has(root)) groups.set(root, []); groups.get(root).push(r.reportId); }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([clusterId, ids]) => ({ clusterId, reportIds: ids, size: ids.length }));
}

/**
 * Compare a "before" fault report with an "after" repair report for the same spot. The comparison
 * is metadata only and never marks a repair verified by itself: `verified` stays false until a
 * human checks it.
 */
export function compareBeforeAfter(before, after) {
  const problems = [];
  if (!before || !after) return { ok: false, problems: ['both reports required'] };
  for (const k of ['facilityId', 'zoneId', 'category']) if (before[k] !== after[k]) problems.push(`${k}_differs`);
  const tb = Date.parse(before.capturedAt); const ta = Date.parse(after.capturedAt);
  if (!(ta > tb)) problems.push('after_not_later_than_before');
  const angleB = (before.photoAngles || []); const angleA = (after.photoAngles || []);
  const sharedAngle = angleB.some((x) => angleA.includes(x));
  const beforeSet = new Set(before.confirmedDefects || before.declaredDefects);
  const afterSet = new Set(after.declaredDefects);
  const resolved = [...beforeSet].filter((d) => !afterSet.has(d)).sort();
  const persisting = [...beforeSet].filter((d) => afterSet.has(d)).sort();
  const newDefects = [...afterSet].filter((d) => !beforeSet.has(d)).sort();
  return {
    ok: problems.length === 0,
    problems,
    resolved,
    persisting,
    newDefects,
    comparableViews: sharedAngle,
    daysBetween: Number.isFinite(tb) && Number.isFinite(ta) ? Math.round(((ta - tb) / 86400000) * 100) / 100 : null,
    verified: false,
    note: 'Needs a reviewer to check the repair on site or in the photos. This comparison is advisory.',
  };
}

// ---- 7. robustness evaluation -------------------------------------------------------------------------------------------

export const ROBUSTNESS_DIMENSIONS = Object.freeze(['weather', 'lighting', 'device', 'angle']);

/**
 * Per-dimension evaluation of `{ truth, predicted, weather, lighting, device, angle, quality }`
 * samples. A group is flagged when it has too few samples or its accuracy trails the overall
 * accuracy by more than `maxGap`. `releaseRecommendation` is `ok`, `limited` (use only for groups
 * that passed, manual mode elsewhere) or `block` (overall accuracy below `minAccuracy`).
 */
export function evaluateRobustness(samples, { labels, minGroupSize = 20, maxGap = 0.1, minAccuracy = 0.8 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('samples required');
  const overall = evaluateClassifier(samples, { labels, groupBy: 'device', minGroupSize }).overall;
  const dims = {}; const gaps = [];
  for (const dim of ROBUSTNESS_DIMENSIONS) {
    const ev = evaluateClassifier(samples, { labels, groupBy: dim, minGroupSize });
    dims[dim] = ev.groups;
    for (const [g, v] of Object.entries(ev.groups)) {
      if (v.insufficientData) gaps.push({ dimension: dim, group: g, issue: 'insufficient_data', n: v.n });
      else if (overall.accuracy - v.accuracy > maxGap) gaps.push({ dimension: dim, group: g, issue: 'accuracy_gap', accuracy: v.accuracy, overall: overall.accuracy });
    }
  }
  const release = overall.insufficientData || overall.accuracy < minAccuracy ? 'block' : gaps.length ? 'limited' : 'ok';
  return { overall, dimensions: dims, gaps, releaseRecommendation: release, syntheticOnlyWarning: 'Results describe the supplied samples only. Evaluate on real, consented, privacy-masked local photos before use.' };
}

// ---- messages -------------------------------------------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'result.suggestion': 'The assistant suggests {count} possible fault(s) for the {category} ({confidence}). It can be wrong. A reviewer decides.',
  'result.manual': 'No automatic suggestion is available ({reason}). A reviewer will inspect this report by hand.',
  'result.priority': 'Proposed priority {priority}. A person confirms it before any repair is ordered.',
  'result.retake': 'Please retake the photo. {guidance}',
  'privacy.no_patient_data': 'Do not enter patient names, record numbers, bed numbers or diagnoses. Describe only the equipment and the place.',
  'emergency.redirect': 'This looks like an emergency. Call the hospital emergency number now. This form is not an emergency line.',
  'escalation.path': 'If this is not fixed within {hours} hours it moves to the next level automatically.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

/** Accessible, plain-text summary suitable for a screen-reader live region. */
export function describeResult(rec, { locale = 'en', catalog = messageCatalog } = {}) {
  const s = rec.suggestion;
  const headline = s.mode === 'model_assisted'
    ? catalog.t(locale, 'result.suggestion', { count: s.defects.length, category: rec.category.replace('_', ' '), confidence: s.defects.length ? s.defects.map((d) => `${d.code} ${d.band}`).join(', ') : 'none above threshold' })
    : catalog.t(locale, 'result.manual', { reason: s.reason });
  return {
    headline,
    details: [catalog.t(locale, 'result.priority', { priority: rec.provisional.priority }), ...MODEL_LIMITATIONS],
    nextSteps: [catalog.t(locale, 'escalation.path', { hours: rec.provisional.slaHours })],
  };
}

// ---- 6. service ------------------------------------------------------------------------------------------------------------------

export function createFacilityFaultService({
  facilities, inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS,
  now = () => new Date().toISOString(), nowMs = () => Date.now(),
} = {}) {
  const audit = createAuditLog({ now });
  const reports = new Map(); const workOrders = new Map(); const tombstones = []; let woCounter = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const can = (actor, a) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(a);
  const deny = (actor, action, subjectId) => {
    audit.append('access.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: subjectId ?? null, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  const zoneOf = (facilityId, zoneId) => {
    const f = facilities.find((x) => x.id === facilityId);
    return f ? (f.zones || []).find((z) => z.zoneId === zoneId) || {} : {};
  };
  const contentHash = (r) => sha256Hex(stableStringify(r));
  const byUrgency = (a, b) => rank(a.provisional.priority) - rank(b.provisional.priority) || (a.capturedAt < b.capturedAt ? -1 : a.capturedAt > b.capturedAt ? 1 : 0) || (a.reportId < b.reportId ? -1 : 1);

  const queue = createReviewQueue({
    audit, permissions, now,
    validateDecision: ({ decision, finalLabel, item, actor }) => {
      const rec = reports.get(item.id);
      if (rec && rec.reporterId === actor.id) return 'reviewer must differ from the reporter';
      if (decision !== 'dismissed' && !PRIORITIES.includes(finalLabel)) return 'finalLabel must be a priority';
      return null;
    },
  });

  const clusterFor = (rec) => {
    const mates = [...reports.values()].filter((r) => r.reportId !== rec.reportId && r.status !== 'dismissed');
    const clusters = clusterReports([rec, ...mates].map((r) => ({ reportId: r.reportId, facilityId: r.facilityId, zoneId: r.zoneId, category: r.category, declaredDefects: r.declaredDefects, capturedAt: r.capturedAt, photoHashes: r.photos.map((p) => p.sha256) })), policy);
    const mine = clusters.find((c) => c.reportIds.includes(rec.reportId));
    const ids = mine.reportIds;
    return { clusterId: mine.clusterId, reportIds: ids, reporters: new Set(ids.map((id) => (id === rec.reportId ? rec : reports.get(id)).reporterId)).size };
  };

  async function submit(actor, report) {
    if (!can(actor, 'submit')) return deny(actor, 'submit', report && isOpaqueId(report.reportId) ? report.reportId : null);
    const v = validateReport(report, { facilities, nowMs: nowMs(), policy });
    if (!v.ok) {
      audit.append('report.rejected', { actorId: actor.id, actorRole: actor.role, data: { code: v.code, errorCount: v.errors.length } });
      return { ok: false, code: v.code, errors: v.errors, ...(v.code === 'emergency_redirect' ? { message: messageCatalog.t('en', 'emergency.redirect') } : {}) };
    }
    const quality = report.photos.map((p) => assessPhotoQuality({ ...p }, policy));
    if (quality.some((q) => !q.ok)) {
      audit.append('report.retake_required', { actorId: actor.id, actorRole: actor.role, subjectId: report.reportId, data: { reasons: [...new Set(quality.flatMap((q) => q.reasons))] } });
      return { ok: false, code: 'retake_required', quality, guidance: [...new Set(quality.flatMap((q) => q.guidance))] };
    }
    const hash = contentHash(report);
    const existing = reports.get(report.reportId);
    if (existing) return existing.contentHash === hash ? { ok: true, duplicate: true, report: copy(existing) } : { ok: false, code: 'conflict', existingHash: existing.contentHash, incomingHash: hash };

    let suggestion;
    if (report.manualMode === true) suggestion = buildSuggestion({ inference: { ok: false, fallbackReason: 'manual_mode' }, calibrationSteps, policy });
    else {
      const inference = await runInferenceSafely(inferFn, { category: report.category, imageSha256: report.photos[0].sha256 }, { validateOutput: (o) => validateModelOutput(o, report.category) });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: report.reportId, data: { reason: inference.fallbackReason } });
      suggestion = buildSuggestion({ inference, calibrationSteps, policy });
    }
    const rec = {
      reportId: report.reportId, facilityId: report.facilityId, zoneId: report.zoneId, category: report.category,
      declaredDefects: report.declaredDefects.slice().sort(), capturedAt: report.capturedAt, submittedAt: now(),
      reporterId: actor.id, manualMode: report.manualMode === true, note: report.note ? sanitizeNote(report.note).value : '',
      photos: report.photos.map((p) => ({ sha256: p.sha256, angle: p.angle ?? null, personDetectedBeforeMask: p.personDetectedBeforeMask, maskVersion: p.privacy.maskVersion, reviewerMustConfirmNoPeople: true })),
      suggestion, additionalModelDefects: suggestion.defects.filter((d) => !report.declaredDefects.includes(d.code)).map((d) => d.code),
      status: 'submitted', contentHash: hash, schemaVersion: SCHEMA_VERSION, rulesVersion: RULES_VERSION,
      provisional: null, cluster: null, confirmed: null, workOrderId: null,
    };
    const cl = clusterFor(rec);
    rec.cluster = { clusterId: cl.clusterId, size: cl.reportIds.length, distinctReporters: cl.reporters };
    rec.provisional = prioritize({ category: rec.category, defects: rec.declaredDefects, zone: zoneOf(rec.facilityId, rec.zoneId), repeatReporters: cl.reporters }, policy);
    reports.set(rec.reportId, rec);
    queue.enqueue({ id: rec.reportId, subjectId: rec.reportId, priority: 5 - rank(rec.provisional.priority), suggestion: { mode: suggestion.mode, defects: suggestion.defects.map((d) => d.code) }, reason: rec.additionalModelDefects.length ? 'model_suggests_additional_defects' : 'confirmation_required' });
    audit.append('report.submitted', { actorId: actor.id, actorRole: actor.role, subjectId: rec.reportId, data: { facilityId: rec.facilityId, category: rec.category, provisionalPriority: rec.provisional.priority, mode: suggestion.mode, modelVersion: suggestion.modelVersion, clusterSize: rec.cluster.size } });
    return { ok: true, duplicate: false, report: copy(rec), escalationPath: escalationPath(rec.provisional.priority, policy) };
  }

  const finishConfirm = (rec, actor, confirmedDefects, decisionNote) => {
    const pr = prioritize({ category: rec.category, defects: confirmedDefects, zone: zoneOf(rec.facilityId, rec.zoneId), repeatReporters: rec.cluster.distinctReporters }, policy);
    rec.confirmed = {
      by: actor.id, at: now(), defects: confirmedDefects.slice().sort(), priority: pr.priority, reasons: pr.reasons, slaHours: pr.slaHours,
      overrides: {
        removedFromDeclared: rec.declaredDefects.filter((d) => !confirmedDefects.includes(d)),
        addedByReviewer: confirmedDefects.filter((d) => !rec.declaredDefects.includes(d)),
        modelSuggestionsRejected: rec.suggestion.defects.map((d) => d.code).filter((c) => !confirmedDefects.includes(c)),
        modelSuggestionsAccepted: rec.suggestion.defects.map((d) => d.code).filter((c) => confirmedDefects.includes(c)),
      },
      note: decisionNote, rulesVersion: RULES_VERSION,
    };
    rec.status = 'confirmed';
    return pr;
  };

  return {
    audit,
    submit,
    async syncBatch(actor, list) {
      if (!can(actor, 'submit')) return deny(actor, 'sync', null);
      if (!Array.isArray(list) || list.length === 0 || list.length > policy.maxBatch) return { ok: false, code: 'invalid_batch' };
      const results = [];
      for (const r of list) {
        const x = await submit(actor, r);
        results.push({ reportId: r && isOpaqueId(r.reportId) ? r.reportId : null, result: x.ok ? (x.duplicate ? 'duplicate' : 'accepted') : x.code === 'conflict' ? 'conflict' : x.code === 'forbidden' ? 'forbidden' : 'rejected', ...(x.ok ? {} : { code: x.code }) });
      }
      return { ok: true, results };
    },
    get(actor, id) {
      const rec = reports.get(id);
      if (!rec) return can(actor, 'view_all') || can(actor, 'view_own') ? { ok: false, code: 'not_found' } : deny(actor, 'view', id);
      if (can(actor, 'view_all') || (can(actor, 'view_own') && rec.reporterId === actor.id)) return { ok: true, report: copy(rec), ...(rec.provisional ? { description: describeResult(rec) } : {}) };
      return deny(actor, 'view', id);
    },
    /** Reviewer queue, most urgent first. */
    reviewQueue(actor) {
      if (!can(actor, 'list')) return deny(actor, 'list', null);
      const open = [...reports.values()].filter((r) => r.status === 'submitted').sort(byUrgency);
      return { ok: true, items: open.map((r) => ({ reportId: r.reportId, category: r.category, provisionalPriority: r.provisional.priority, mode: r.suggestion.mode, additionalModelDefects: r.additionalModelDefects })) };
    },
    /**
     * A human reviewer decides which defects are real. An empty list dismisses the report. The
     * reporter cannot review their own report. Overrides of the model and of the reporter are recorded.
     */
    confirm(actor, id, confirmedDefects, { note = '' } = {}) {
      if (!can(actor, 'decide')) return deny(actor, 'confirm', id);
      const rec = reports.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (rec.status !== 'submitted') return { ok: false, code: 'bad_state' };
      if (rec.reporterId === actor.id) { audit.append('review.self_review_blocked', { actorId: actor.id, actorRole: actor.role, subjectId: id }); return { ok: false, code: 'self_review_not_allowed' }; }
      if (!Array.isArray(confirmedDefects) || confirmedDefects.some((d) => !CATEGORY_DEFECTS[rec.category].includes(d)) || new Set(confirmedDefects).size !== confirmedDefects.length) return { ok: false, code: 'invalid_defects' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      const dismissed = confirmedDefects.length === 0;
      const pr = dismissed ? { priority: null } : prioritize({ category: rec.category, defects: confirmedDefects, zone: zoneOf(rec.facilityId, rec.zoneId), repeatReporters: rec.cluster.distinctReporters }, policy);
      const changed = dismissed || confirmedDefects.slice().sort().join() !== rec.declaredDefects.join() || pr.priority !== rec.provisional.priority;
      const item = queue.get(id);
      if (item && item.status === 'pending') { const c = queue.claim(actor, id); if (!c.ok) return c; }
      const d = queue.decide(actor, id, { decision: dismissed ? 'dismissed' : changed ? 'corrected' : 'confirmed', finalLabel: pr.priority, note: n.value });
      if (!d.ok) return d;
      if (dismissed) { rec.status = 'dismissed'; rec.confirmed = { by: actor.id, at: now(), defects: [], priority: null, note: n.value }; } else finishConfirm(rec, actor, confirmedDefects, n.value);
      return { ok: true, report: copy(rec) };
    },
    /** The reporter (or any permitted actor) contests a decision. */
    appeal(actor, id, reason) {
      if (!can(actor, 'appeal')) return deny(actor, 'appeal', id);
      const rec = reports.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (can(actor, 'view_own') && !can(actor, 'view_all') && rec.reporterId !== actor.id) return deny(actor, 'appeal', id);
      const r = queue.appeal(actor, id, { reason });
      if (r.ok) rec.status = 'appealed';
      return r.ok ? { ok: true, report: copy(rec) } : r;
    },
    /** A different reviewer (four-eyes) settles an appeal. `upheld` needs the corrected defect list. */
    resolveAppeal(actor, id, { outcome, confirmedDefects = [], note = '' }) {
      if (!can(actor, 'resolve_appeal')) return deny(actor, 'resolve_appeal', id);
      const rec = reports.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (outcome === 'upheld' && (!Array.isArray(confirmedDefects) || !confirmedDefects.length || confirmedDefects.some((d) => !CATEGORY_DEFECTS[rec.category].includes(d)))) return { ok: false, code: 'invalid_defects' };
      const pr = outcome === 'upheld' ? prioritize({ category: rec.category, defects: confirmedDefects, zone: zoneOf(rec.facilityId, rec.zoneId), repeatReporters: rec.cluster.distinctReporters }, policy) : { priority: null };
      const r = queue.resolveAppeal(actor, id, { outcome, finalLabel: pr.priority, note });
      if (!r.ok) return r;
      if (outcome === 'upheld') finishConfirm(rec, actor, confirmedDefects, sanitizeNote(note).value); else rec.status = rec.confirmed && rec.confirmed.priority ? 'confirmed' : 'dismissed';
      return { ok: true, report: copy(rec) };
    },
    /** Work orders exist only after confirmation. A confirmed report in an open cluster is linked, not duplicated. */
    createWorkOrder(actor, id) {
      if (!can(actor, 'create_work_order')) return deny(actor, 'create_work_order', id);
      const rec = reports.get(id); if (!rec) return { ok: false, code: 'not_found' };
      if (rec.status !== 'confirmed') return { ok: false, code: 'not_confirmed' };
      if (rec.workOrderId) return { ok: true, created: false, workOrder: copy(workOrders.get(rec.workOrderId)) };
      const open = [...workOrders.values()].find((w) => w.status !== 'done' && w.facilityId === rec.facilityId && w.zoneId === rec.zoneId && w.category === rec.category && w.defects.some((d) => rec.confirmed.defects.includes(d)));
      if (open) {
        open.linkedReportIds.push(id); rec.workOrderId = open.id;
        if (rank(rec.confirmed.priority) < rank(open.priority)) open.priority = rec.confirmed.priority;
        audit.append('work_order.linked', { actorId: actor.id, actorRole: actor.role, subjectId: open.id, data: { reportId: id } });
        return { ok: true, created: false, linked: true, workOrder: copy(open) };
      }
      woCounter += 1;
      const wo = { id: `wo-${String(woCounter).padStart(5, '0')}`, facilityId: rec.facilityId, zoneId: rec.zoneId, category: rec.category, defects: rec.confirmed.defects.slice(), priority: rec.confirmed.priority, status: 'open', createdAt: now(), createdBy: actor.id, reportId: id, linkedReportIds: [id], repairVerified: false };
      workOrders.set(wo.id, wo); rec.workOrderId = wo.id;
      audit.append('work_order.created', { actorId: actor.id, actorRole: actor.role, subjectId: wo.id, data: { reportId: id, priority: wo.priority } });
      return { ok: true, created: true, workOrder: copy(wo) };
    },
    updateWorkOrder(actor, woId, status, note = '') {
      if (!can(actor, 'update_work_order')) return deny(actor, 'update_work_order', woId);
      const wo = workOrders.get(woId); if (!wo) return { ok: false, code: 'not_found' };
      if (!['in_progress', 'repaired'].includes(status) || ['repaired', 'done'].includes(wo.status)) return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      wo.status = status; audit.append('work_order.updated', { actorId: actor.id, actorRole: actor.role, subjectId: woId, data: { status } });
      return { ok: true, workOrder: copy(wo) };
    },
    /** Closing a work order needs a reviewer to verify the repair. A maintenance claim alone is not enough. */
    verifyRepair(actor, woId, { stillFaulty = false, note = '' } = {}) {
      if (!can(actor, 'verify_repair')) return deny(actor, 'verify_repair', woId);
      const wo = workOrders.get(woId); if (!wo) return { ok: false, code: 'not_found' };
      if (wo.status !== 'repaired') return { ok: false, code: 'bad_state' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      wo.status = stillFaulty ? 'in_progress' : 'done'; wo.repairVerified = !stillFaulty;
      audit.append('work_order.repair_verified', { actorId: actor.id, actorRole: actor.role, subjectId: woId, data: { stillFaulty } });
      return { ok: true, workOrder: copy(wo) };
    },
    /** Open work orders past their service level, with the escalation target. */
    overdue(actor) {
      if (!can(actor, 'view_overdue')) return deny(actor, 'view_overdue', null);
      const t = nowMs();
      const items = [...workOrders.values()].filter((w) => w.status !== 'done').map((w) => ({ id: w.id, priority: w.priority, ...escalationLevel(w.priority, (t - Date.parse(w.createdAt)) / 3600000, policy) }))
        .filter((x) => x.overdue).sort((a, b) => b.level - a.level || (a.id < b.id ? -1 : 1));
      return { ok: true, items };
    },
    listWorkOrders(actor) {
      if (!can(actor, 'view_work_orders')) return deny(actor, 'view_work_orders', null);
      return { ok: true, workOrders: [...workOrders.values()].map(copy) };
    },
    /** Remove reports past retention. Only a hash tombstone remains. Open work orders keep their reports. */
    purgeExpired(actor) {
      if (!can(actor, 'run_retention')) return deny(actor, 'run_retention', null);
      const open = new Set([...workOrders.values()].filter((w) => w.status !== 'done').flatMap((w) => w.linkedReportIds));
      const records = [...reports.values()].filter((r) => !open.has(r.reportId) && r.status !== 'submitted' && r.status !== 'appealed').map((r) => ({ id: r.reportId, class: 'report', createdAt: r.submittedAt, legalHold: false, hash: r.contentHash }));
      const { tombstones: t } = applyRetention(records, nowMs(), policy.retentionDays);
      for (const x of t) { reports.delete(x.id); tombstones.push(x); }
      audit.append('retention.purged', { actorId: actor.id, actorRole: actor.role, data: { purged: t.length } });
      return { ok: true, purged: t.length, tombstones: t.map(copy) };
    },
    auditView(actor) {
      if (!can(actor, 'view_audit')) return deny(actor, 'view_audit', null);
      return { ok: true, entries: audit.entries(), verify: audit.verify() };
    },
  };
}
