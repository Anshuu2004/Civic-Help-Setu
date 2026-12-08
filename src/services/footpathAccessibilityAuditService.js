/**
 * Accessible-footpath obstruction and broken-ramp audit pipeline (#2742): obstructions,
 * missing tactile paving, curb-ramp defects and inaccessible crossings, combining vision
 * suggestions with manual measurements and a configurable accessibility checklist, and
 * producing reviewable remediation ticket drafts.
 *
 * A pure, dependency-free library, split into stages that mirror the issue:
 *   ingestion      validateSubmission, sanitizeNote          (minimised, no raw media)
 *   preprocessing  assessQuality                             (verdict over OpenCV metrics)
 *   inference      runInference, normalizeModelOutput        (replaceable adapter, fallback)
 *   policy         decideRoute, severityFor                  (deterministic, advisory)
 *   duplicates     clusterReports, validateChecklist, evaluateChecklist, combineEvidence, buildRemediationTicket
 *   human review   createReviewTask, applyReviewAction       (confirm, correct, escalate, appeal)
 *   notification   describeForScreenReader, translate        (message keys only)
 *   governance     appendAudit, sweepRetention, projectTask, can
 *   evaluation     evaluateDetections, checkSliceRobustness
 *
 * Nothing here decodes an image, loads a model, stores data or sends a message. The OpenCV
 * worker supplies quality metrics, the model supplies detections through an adapter, and
 * storage and notification are the caller's. Model output is only a suggestion: no code
 * path creates a work order, penalty, eligibility denial or emergency action without a
 * human confirmation recorded in the audit chain.
 */

const DOMAIN = Object.freeze({
  id: 'footpath-accessibility-audit',
  labels: Object.freeze(['obstruction', 'missing_tactile_paving', 'curb_ramp_defect', 'inaccessible_crossing']),
  nonDefect: Object.freeze([]),
  // Severities and SLA hours are placeholder policy values for the department. Accessibility
  // thresholds are NOT built in: they come from a checklist the department configures from
  // the standard it has adopted.
  classes: Object.freeze({
    obstruction: Object.freeze({ baseSeverity: 2, safetyCritical: false }),
    missing_tactile_paving: Object.freeze({ baseSeverity: 3, safetyCritical: false }),
    curb_ramp_defect: Object.freeze({ baseSeverity: 3, safetyCritical: false }),
    inaccessible_crossing: Object.freeze({ baseSeverity: 3, safetyCritical: false }),
  }),
  slaHours: Object.freeze({ 1: 24, 2: 72, 3: 168, 4: 336 }),
  escalationStepHours: 24,
  escalationLadder: Object.freeze(['ward_engineer', 'accessibility_officer', 'chief_engineer_roads']),
  messages: Object.freeze({
    label_obstruction: 'footpath obstruction',
    label_missing_tactile_paving: 'missing tactile paving',
    label_curb_ramp_defect: 'curb ramp defect',
    label_inaccessible_crossing: 'inaccessible crossing',
  }),
});

const ALL_LABELS = DOMAIN.labels;
export const LABELS = DOMAIN.labels;
export const SLA_HOURS = DOMAIN.slaHours;
export const ESCALATION_LADDER = DOMAIN.escalationLadder;

// ---------------------------------------------------------------------------
// Shared pipeline core (ingestion validation, quality gate, model adapter with
// offline fallback, calibration, deterministic policy/routing, duplicate
// clustering, human-review state machine with appeal, SLA escalation,
// hash-chained audit, retention, role projection, evaluation, i18n helpers).
// ---------------------------------------------------------------------------

const MS_HOUR = 3600000;
const MS_DAY = 86400000;
const EARTH_RADIUS_M = 6371000;
const RAD = Math.PI / 180;

export const SCHEMA_VERSION = 1;
export const POLICY_VERSION = '2026-12-08.1';

export const ROLES = Object.freeze(['citizen', 'reviewer', 'supervisor', 'auditor', 'admin', 'system']);

// Role-based access. Note that no role can authorise work from model output alone, and
// admin and auditor cannot see media.
const PERMISSIONS = Object.freeze({
  submit: ['citizen'],
  view_own: ['citizen'],
  appeal: ['citizen'],
  claim: ['reviewer', 'supervisor'],
  review: ['reviewer', 'supervisor'],
  escalate: ['reviewer', 'supervisor'],
  resolve_appeal: ['supervisor'],
  authorise_work_order: ['supervisor'],
  view_media: ['reviewer', 'supervisor'],
  view_audit: ['auditor', 'admin'],
  configure: ['admin'],
  purge: ['admin'],
});

export function can(role, action) {
  if (typeof role !== 'string' || typeof action !== 'string') return false;
  if (!Object.hasOwn(PERMISSIONS, action)) return false;
  return PERMISSIONS[action].includes(role);
}

// Placeholder policy values. They are deterministic defaults for the engine and its tests;
// the operating department must set and sign off real values after evaluating a real model.
export const DEFAULT_THRESHOLDS = Object.freeze({
  highConfidence: 0.85,
  reviewConfidence: 0.5,
  difficultConditionMargin: 0.05,
  maxLocationAccuracyM: 100,
  quality: Object.freeze({
    minBlurVariance: 60,
    minMeanLuma: 45,
    maxMeanLuma: 215,
    maxClippedFraction: 0.4,
    minShortSidePx: 480,
    minScore: 0.4,
    conditionScore: 0.5,
  }),
});

export const DEFAULT_RETENTION = Object.freeze({
  rawMediaDays: 7,
  redactedMediaDays: 90,
  unconfirmedRecordDays: 180,
  confirmedRecordDays: 730,
  appealWindowDays: 30,
  auditDays: 1825,
});

export const REASON_CODES = Object.freeze([
  'duplicate',
  'not_a_defect',
  'unclear_media',
  'out_of_jurisdiction',
  'wrong_label',
  'wrong_location',
  'wrong_severity',
  'safety_concern',
  'redaction_issue',
  'sla_breach',
  'appeal_upheld',
  'appeal_overturned',
  'other_see_ticket',
]);

export class PipelineError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'PipelineError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, dp) => {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};

function toMs(value) {
  if (value instanceof Date) return value.getTime();
  if (isNum(value)) return value;
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function validLatLng(loc) {
  return (
    loc !== null &&
    typeof loc === 'object' &&
    isNum(loc.lat) &&
    isNum(loc.lng) &&
    loc.lat >= -90 &&
    loc.lat <= 90 &&
    loc.lng >= -180 &&
    loc.lng <= 180
  );
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/**
 * Deterministic 106-bit non-cryptographic digest (two cyrb53 lanes). It gives tamper
 * evidence inside a process and test determinism only. A deployment must inject a SHA-256
 * implementation through the `hash` option of the audit functions.
 */
export function hashHex(input) {
  const str = String(input);
  const lane = (seed) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  };
  return lane(0) + lane(7919);
}

// ---------------------------------------------------------------------------
// 1. Ingestion: validation and data minimisation
// ---------------------------------------------------------------------------

const ALLOWED_MIME = Object.freeze({
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
});

// Fields that must never arrive in a submission: raw bytes, biometrics, direct identifiers.
const FORBIDDEN_KEYS = Object.freeze([
  'bytes',
  'base64',
  'dataUrl',
  'blob',
  'rawMedia',
  'pixels',
  'embedding',
  'faceEmbedding',
  'biometric',
  'plateText',
  'plateNumber',
  'name',
  'phone',
  'email',
  'aadhaar',
]);

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 30;
const MAX_NOTE = 500;
const MAX_AGE_MS = 30 * MS_DAY;
const MAX_FUTURE_MS = 5 * 60 * 1000;
const REDACTION_STATES = Object.freeze(['complete', 'not_required', 'pending', 'failed']);

export function sanitizeNote(text) {
  if (typeof text !== 'string') return '';
  const printable = Array.from(text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 || ch === '<' || ch === '>' || ch === '`' ? ' ' : ch;
  }).join('');
  return printable
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[removed]')
    .replace(/\+?\d[\d\s().-]{5,}\d/g, '[removed]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NOTE);
}

/**
 * Validates one citizen submission and returns only the minimised fields the pipeline
 * keeps. It never sees pixel data: the media itself is handled by the storage layer and
 * is referred to by `redactedMediaRef`, an opaque id of the already-redacted copy.
 */
export function validateSubmission(input, { now = Date.now() } = {}) {
  const errors = [];
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['payload_not_object'], value: null };
  }
  for (const key of FORBIDDEN_KEYS) {
    if (Object.hasOwn(input, key)) errors.push(`forbidden_field:${key}`);
  }
  const nowMs = toMs(now);

  const idOk = (v, min) => typeof v === 'string' && new RegExp(`^[A-Za-z0-9_-]{${min},64}$`).test(v);
  if (!idOk(input.submissionId, 6)) errors.push('invalid_submissionId');
  if (!idOk(input.reporterRef, 8) || /^\d{10,}$/.test(input.reporterRef || '')) {
    errors.push('invalid_reporterRef');
  }
  if (!idOk(input.redactedMediaRef, 6)) errors.push('invalid_redactedMediaRef');

  const kind = typeof input.mimeType === 'string' && Object.hasOwn(ALLOWED_MIME, input.mimeType)
    ? ALLOWED_MIME[input.mimeType]
    : null;
  if (!kind) errors.push('invalid_mimeType');
  if (!Number.isInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > MAX_BYTES) {
    errors.push('invalid_byteSize');
  }
  for (const dim of ['widthPx', 'heightPx']) {
    if (!Number.isInteger(input[dim]) || input[dim] < 1 || input[dim] > 20000) {
      errors.push(`invalid_${dim}`);
    }
  }
  let durationSec = null;
  if (kind === 'video') {
    if (!isNum(input.durationSec) || input.durationSec <= 0 || input.durationSec > MAX_VIDEO_SECONDS) {
      errors.push('invalid_durationSec');
    } else {
      durationSec = round(input.durationSec, 1);
    }
  }

  let capturedAt = null;
  if (typeof input.capturedAt !== 'string' || !ISO_UTC.test(input.capturedAt)) {
    errors.push('invalid_capturedAt');
  } else {
    const t = Date.parse(input.capturedAt);
    if (!Number.isFinite(t) || t > nowMs + MAX_FUTURE_MS || t < nowMs - MAX_AGE_MS) {
      errors.push('capturedAt_out_of_range');
    } else {
      capturedAt = new Date(t).toISOString();
    }
  }

  const loc = input.location;
  let location = null;
  if (!validLatLng(loc) || !isNum(loc.accuracyM) || loc.accuracyM < 0 || loc.accuracyM > 10000) {
    errors.push('invalid_location');
  } else {
    // 5 decimal places is about 1 m, which is the most the pipeline needs.
    location = { lat: round(loc.lat, 5), lng: round(loc.lng, 5), accuracyM: round(loc.accuracyM, 1) };
  }

  if (typeof input.locale !== 'string' || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(input.locale)) {
    errors.push('invalid_locale');
  }
  if (input.consent !== true) errors.push('consent_required');

  const red = input.redaction;
  let redaction = null;
  if (
    red === null ||
    typeof red !== 'object' ||
    !REDACTION_STATES.includes(red.status) ||
    !Number.isInteger(red.facesDetected) ||
    !Number.isInteger(red.platesDetected) ||
    red.facesDetected < 0 ||
    red.platesDetected < 0
  ) {
    errors.push('invalid_redaction');
  } else {
    redaction = {
      status: red.status,
      facesDetected: red.facesDetected,
      platesDetected: red.platesDetected,
    };
  }

  if (errors.length) return { ok: false, errors: [...new Set(errors)].sort(), value: null };
  return {
    ok: true,
    errors: [],
    value: Object.freeze({
      schemaVersion: SCHEMA_VERSION,
      submissionId: input.submissionId,
      reporterRef: input.reporterRef,
      redactedMediaRef: input.redactedMediaRef,
      mediaKind: kind,
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      widthPx: input.widthPx,
      heightPx: input.heightPx,
      durationSec,
      capturedAt,
      location,
      locale: input.locale,
      note: sanitizeNote(input.note),
      redaction,
      consent: true,
    }),
  };
}

/** Media may be shown to reviewers or sent to a model only after redaction is done. */
export function isMediaReviewable(submission) {
  const status = submission && submission.redaction && submission.redaction.status;
  return status === 'complete' || status === 'not_required';
}

// ---------------------------------------------------------------------------
// 2. Preprocessing: quality gate over metrics produced by the OpenCV worker
// ---------------------------------------------------------------------------

/**
 * `metrics` come from the image worker (for example a Laplacian variance for blur and a
 * luma histogram for exposure). This function only turns numbers into a deterministic
 * verdict; it does not touch pixels. All thresholds are configurable.
 */
export function assessQuality(metrics, thresholds = DEFAULT_THRESHOLDS.quality) {
  const t = { ...DEFAULT_THRESHOLDS.quality, ...thresholds };
  const m = metrics || {};
  const flags = [];
  const need = ['blurVariance', 'meanLuma', 'underexposedFraction', 'overexposedFraction'];
  if (need.some((k) => !isNum(m[k])) || !isNum(m.widthPx) || !isNum(m.heightPx)) {
    return { usable: false, score: 0, flags: ['metrics_missing'], conditions: [], retakeAdvice: ['retake_try_again'] };
  }
  const shortSide = Math.min(m.widthPx, m.heightPx);
  if (m.blurVariance < t.minBlurVariance) flags.push('blurry');
  if (m.meanLuma < t.minMeanLuma || m.underexposedFraction > t.maxClippedFraction) flags.push('too_dark');
  if (m.meanLuma > t.maxMeanLuma || m.overexposedFraction > t.maxClippedFraction) flags.push('too_bright');
  if (shortSide < t.minShortSidePx) flags.push('low_resolution');

  const sharp = clamp(m.blurVariance / (t.minBlurVariance * 2), 0, 1);
  const exposure = clamp(1 - Math.max(m.underexposedFraction, m.overexposedFraction), 0, 1);
  const resolution = clamp(shortSide / (t.minShortSidePx * 1.5), 0, 1);
  const score = round(Math.cbrt(sharp * exposure * resolution), 3);

  const conditions = [];
  if (m.meanLuma < t.minMeanLuma + 25 || m.underexposedFraction > 0.25) conditions.push('low_light');
  if (m.overexposedFraction > 0.15) conditions.push('glare');
  if (isNum(m.rainStreakScore) && m.rainStreakScore > t.conditionScore) conditions.push('rain');
  if (isNum(m.fogScore) && m.fogScore > t.conditionScore) conditions.push('fog');

  const retakeAdvice = [];
  if (flags.includes('blurry')) retakeAdvice.push('retake_hold_steady');
  if (flags.includes('too_dark')) retakeAdvice.push('retake_more_light');
  if (flags.includes('too_bright')) retakeAdvice.push('retake_avoid_glare');
  if (flags.includes('low_resolution')) retakeAdvice.push('retake_move_closer');

  return {
    usable: flags.length === 0 && score >= t.minScore,
    score,
    flags,
    conditions: conditions.length ? conditions : ['normal'],
    retakeAdvice,
  };
}

// ---------------------------------------------------------------------------
// 3. Inference: replaceable model adapter, validation, calibration, fallback
// ---------------------------------------------------------------------------

const MAX_DETECTIONS = 50;

export function normalizeModelOutput(raw) {
  const errors = [];
  if (raw === null || typeof raw !== 'object') return { ok: false, errors: ['output_not_object'] };
  if (typeof raw.modelId !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(raw.modelId)) errors.push('invalid_modelId');
  if (typeof raw.modelVersion !== 'string' || !/^[A-Za-z0-9._+-]{1,32}$/.test(raw.modelVersion)) {
    errors.push('invalid_modelVersion');
  }
  if (!Array.isArray(raw.detections) || raw.detections.length > MAX_DETECTIONS) {
    errors.push('invalid_detections');
  }
  const detections = [];
  if (Array.isArray(raw.detections) && raw.detections.length <= MAX_DETECTIONS) {
    for (const d of raw.detections) {
      const labelOk = d && typeof d.label === 'string' && ALL_LABELS.includes(d.label);
      if (!labelOk || !isNum(d.confidence) || d.confidence < 0 || d.confidence > 1) {
        errors.push('invalid_detection');
        continue;
      }
      let box = null;
      if (d.box !== undefined && d.box !== null) {
        const b = d.box;
        if (
          !Array.isArray(b) ||
          b.length !== 4 ||
          b.some((v) => !isNum(v) || v < 0 || v > 1) ||
          b[0] + b[2] > 1.0001 ||
          b[1] + b[3] > 1.0001
        ) {
          errors.push('invalid_box');
          continue;
        }
        box = b.map((v) => round(v, 4));
      }
      detections.push({ label: d.label, confidence: d.confidence, box });
    }
  }
  const limitations = Array.isArray(raw.limitations)
    ? raw.limitations.filter((s) => typeof s === 'string').slice(0, 10).map((s) => sanitizeNote(s).slice(0, 200))
    : [];
  if (errors.length) return { ok: false, errors: [...new Set(errors)].sort() };
  detections.sort((a, b) => b.confidence - a.confidence || (a.label < b.label ? -1 : 1));
  return {
    ok: true,
    errors: [],
    value: { modelId: raw.modelId, modelVersion: raw.modelVersion, detections, limitations },
  };
}

export function validateCalibrationTable(table) {
  if (!Array.isArray(table) || table.length < 2) return false;
  let prev = null;
  for (const p of table) {
    if (!p || !isNum(p.raw) || !isNum(p.calibrated)) return false;
    if (p.raw < 0 || p.raw > 1 || p.calibrated < 0 || p.calibrated > 1) return false;
    if (prev && (p.raw < prev.raw || p.calibrated < prev.calibrated)) return false;
    prev = p;
  }
  return true;
}

/** Piecewise-linear map from raw model score to calibrated probability. null = identity. */
export function calibrateConfidence(raw, table = null) {
  const v = clamp(isNum(raw) ? raw : 0, 0, 1);
  if (table === null) return v;
  if (!validateCalibrationTable(table)) throw new PipelineError('invalid_calibration_table');
  if (v <= table[0].raw) return table[0].calibrated;
  const last = table[table.length - 1];
  if (v >= last.raw) return last.calibrated;
  for (let i = 1; i < table.length; i += 1) {
    const a = table[i - 1];
    const b = table[i];
    if (v <= b.raw) {
      if (b.raw === a.raw) return b.calibrated;
      return round(a.calibrated + ((v - a.raw) / (b.raw - a.raw)) * (b.calibrated - a.calibrated), 6);
    }
  }
  return last.calibrated;
}

/**
 * Fits a monotone calibration table from labelled (confidence, correct) samples using
 * equal-width bins and pool-adjacent-violators. Returns null when there is not enough data.
 */
export function fitCalibrationTable(samples, { bins = 10, minPerBin = 5 } = {}) {
  if (!Array.isArray(samples)) return null;
  const buckets = Array.from({ length: bins }, () => ({ n: 0, conf: 0, hit: 0 }));
  for (const s of samples) {
    if (!s || !isNum(s.confidence) || s.confidence < 0 || s.confidence > 1) continue;
    const b = buckets[Math.min(bins - 1, Math.floor(s.confidence * bins))];
    b.n += 1;
    b.conf += s.confidence;
    b.hit += s.correct ? 1 : 0;
  }
  let blocks = buckets
    .filter((b) => b.n >= minPerBin)
    .map((b) => ({ x: b.conf / b.n, y: b.hit, w: b.n }));
  if (blocks.length < 2) return null;
  // Pool adjacent violators over accuracy so the table is non-decreasing.
  const merged = [];
  for (const b of blocks) {
    merged.push({ ...b });
    while (merged.length > 1) {
      const hi = merged[merged.length - 1];
      const lo = merged[merged.length - 2];
      if (lo.y / lo.w <= hi.y / hi.w) break;
      merged.splice(merged.length - 2, 2, {
        x: (lo.x * lo.w + hi.x * hi.w) / (lo.w + hi.w),
        y: lo.y + hi.y,
        w: lo.w + hi.w,
      });
    }
  }
  blocks = merged;
  const table = blocks.map((b) => ({ raw: round(b.x, 4), calibrated: round(b.y / b.w, 4) }));
  // Pooled blocks can share a raw value only by coincidence; keep strictly valid output.
  return validateCalibrationTable(table) ? table : null;
}

/** Expected calibration error over equal-width bins. 0 is perfectly calibrated. */
export function expectedCalibrationError(samples, table = null, bins = 10) {
  const buckets = Array.from({ length: bins }, () => ({ n: 0, conf: 0, hit: 0 }));
  let total = 0;
  for (const s of samples) {
    if (!s || !isNum(s.confidence)) continue;
    const c = calibrateConfidence(s.confidence, table);
    const b = buckets[Math.min(bins - 1, Math.floor(c * bins))];
    b.n += 1;
    b.conf += c;
    b.hit += s.correct ? 1 : 0;
    total += 1;
  }
  if (total === 0) return null;
  let ece = 0;
  for (const b of buckets) {
    if (b.n) ece += (b.n / total) * Math.abs(b.conf / b.n - b.hit / b.n);
  }
  return round(ece, 4);
}

function fallbackResult(reason) {
  return { status: 'fallback', reason, model: null, limitations: [], detections: [] };
}

/**
 * Calls a replaceable model adapter: `{ isAvailable?(), classify(input) }` where input is
 * `{ submissionId, redactedMediaRef }` and the result matches `normalizeModelOutput`. The
 * adapter is never called with unredacted media, and any failure (offline, timeout, throw,
 * invalid output) becomes a `fallback` result so the report goes to manual triage.
 */
export async function runInference(adapter, submission, { timeoutMs = 3000, calibration = null } = {}) {
  if (!adapter || typeof adapter.classify !== 'function') return fallbackResult('adapter_missing');
  if (!isMediaReviewable(submission)) return fallbackResult('redaction_incomplete');
  try {
    if (typeof adapter.isAvailable === 'function' && !adapter.isAvailable()) {
      return fallbackResult('model_offline');
    }
  } catch {
    return fallbackResult('model_offline');
  }
  if (calibration !== null && !validateCalibrationTable(calibration)) {
    return fallbackResult('invalid_calibration_table');
  }
  let timer;
  try {
    const raw = await Promise.race([
      Promise.resolve().then(() =>
        adapter.classify({
          submissionId: submission.submissionId,
          redactedMediaRef: submission.redactedMediaRef,
        }),
      ),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new PipelineError('timeout')), timeoutMs);
      }),
    ]);
    const norm = normalizeModelOutput(raw);
    if (!norm.ok) return fallbackResult('invalid_model_output');
    return {
      status: 'ok',
      reason: null,
      model: { id: norm.value.modelId, version: norm.value.modelVersion },
      limitations: norm.value.limitations,
      detections: norm.value.detections.map((d) => ({
        label: d.label,
        rawConfidence: d.confidence,
        confidence: calibrateConfidence(d.confidence, calibration),
        box: d.box,
      })),
    };
  } catch (err) {
    return fallbackResult(err instanceof PipelineError && err.code === 'timeout' ? 'model_timeout' : 'model_error');
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// 4. Deterministic policy and routing (advisory only)
// ---------------------------------------------------------------------------

export function severityFor(label, { sizeBand = null } = {}) {
  const cls = DOMAIN.classes[label];
  if (!cls) return 1;
  const adj = sizeBand === 'large' ? 1 : sizeBand === 'small' ? -1 : 0;
  return clamp(cls.baseSeverity + adj, 1, 4);
}

function priorityFromSeverity(sev) {
  return sev >= 4 ? 1 : sev === 3 ? 2 : sev === 2 ? 3 : 4;
}

/**
 * Turns the submission, quality verdict and inference result into a routing decision.
 * The decision is advisory: it never creates a work order, penalty, denial or emergency
 * action. `requiresHumanConfirmation` is always true.
 */
export function decideRoute({ submission, quality, inference, measures = {}, thresholds = {} }) {
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const base = {
    advisory: true,
    requiresHumanConfirmation: true,
    automatedActions: [],
    policyVersion: POLICY_VERSION,
    modelVersion: inference && inference.model ? inference.model.version : null,
    suggestedLabel: null,
    confidence: null,
    confidenceBand: null,
    severity: null,
    needsLocationConfirmation: Boolean(
      submission && submission.location && submission.location.accuracyM > t.maxLocationAccuracyM,
    ),
    reasons: [],
  };
  const out = (route, priority, reasons, extra = {}) => ({
    ...base,
    ...extra,
    route,
    priority,
    reasons: [...reasons, ...(base.needsLocationConfirmation ? ['location_uncertain'] : [])],
  });

  if (!isMediaReviewable(submission)) return out('blocked_redaction', 4, ['redaction_incomplete']);
  if (!quality || !quality.usable) {
    return out('retake_request', 3, ['quality_unusable', ...((quality && quality.flags) || [])]);
  }
  if (!inference || inference.status !== 'ok') {
    return out('manual_triage', 3, [`inference_unavailable:${(inference && inference.reason) || 'none'}`]);
  }
  const defects = inference.detections.filter((d) => !DOMAIN.nonDefect.includes(d.label));
  const top = defects[0];
  const difficult = quality.conditions.some((c) => c !== 'normal');
  const high = t.highConfidence + (difficult ? t.difficultConditionMargin : 0);
  if (!top || top.confidence < t.reviewConfidence) {
    return out('manual_triage', 3, ['no_confident_detection']);
  }
  const band = top.confidence >= high ? 'high' : 'medium';
  const severity = severityFor(top.label, measures);
  let priority = priorityFromSeverity(severity);
  const safety = DOMAIN.classes[top.label].safetyCritical === true;
  if (safety) priority = 1;
  if (band === 'medium' && !safety) priority = Math.min(4, priority + 1);
  const route = priority <= 2 ? 'priority_review' : 'standard_review';
  const reasons = [`label:${top.label}`, `band:${band}`];
  if (difficult) reasons.push(`conditions:${quality.conditions.join('+')}`);
  if (safety) reasons.push('safety_critical_class');
  return out(route, priority, reasons, {
    suggestedLabel: top.label,
    confidence: round(top.confidence, 4),
    confidenceBand: band,
    severity,
  });
}

// ---------------------------------------------------------------------------
// 5. Duplicate clustering
// ---------------------------------------------------------------------------

/**
 * Groups reports of the same label that are near each other in space and time. A pair is
 * linked when the distance is within `radiusM`, or within `sameSegmentRadiusM` when both
 * reports carry the same `segmentId`. Linking is transitive. Output order and ids are
 * deterministic and do not depend on input order.
 */
export function clusterReports(reports, opts = {}) {
  const { radiusM = 30, sameSegmentRadiusM = 60, windowHours = 72, maxReports = 5000 } = opts;
  if (!Array.isArray(reports)) throw new PipelineError('reports_not_array');
  if (reports.length > maxReports) throw new PipelineError('too_many_reports');
  const rejected = [];
  const items = [];
  for (const r of reports) {
    const at = toMs(r && r.capturedAt);
    if (
      !r ||
      typeof r.id !== 'string' ||
      typeof r.label !== 'string' ||
      !validLatLng(r.location) ||
      !Number.isFinite(at)
    ) {
      rejected.push(r && typeof r.id === 'string' ? r.id : null);
      continue;
    }
    items.push({ ...r, at, confidence: isNum(r.confidence) ? r.confidence : 0 });
  }
  items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const parent = items.map((_, i) => i);
  const find = (i) => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    let cur = i;
    while (parent[cur] !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };
  const order = items.map((_, i) => i).sort((a, b) => items[a].location.lat - items[b].location.lat || a - b);
  const reachM = Math.max(radiusM, sameSegmentRadiusM);
  const windowMs = windowHours * MS_HOUR;
  for (let x = 0; x < order.length; x += 1) {
    const a = items[order[x]];
    for (let y = x + 1; y < order.length; y += 1) {
      const b = items[order[y]];
      if ((b.location.lat - a.location.lat) * 111195 > reachM) break;
      if (a.label !== b.label || Math.abs(a.at - b.at) > windowMs) continue;
      const d = haversineMeters(a.location.lat, a.location.lng, b.location.lat, b.location.lng);
      const sameSeg = a.segmentId != null && a.segmentId === b.segmentId;
      if (d <= radiusM || (sameSeg && d <= sameSegmentRadiusM)) union(order[x], order[y]);
    }
  }
  const groups = new Map();
  items.forEach((it, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(it);
  });
  const clusters = [...groups.values()].map((members) => {
    const lat = members.reduce((s, m) => s + m.location.lat, 0) / members.length;
    const lng = members.reduce((s, m) => s + m.location.lng, 0) / members.length;
    return {
      clusterId: `cl_${members[0].id}`,
      label: members[0].label,
      memberIds: members.map((m) => m.id),
      count: members.length,
      centroid: { lat: round(lat, 5), lng: round(lng, 5) },
      firstSeen: new Date(Math.min(...members.map((m) => m.at))).toISOString(),
      lastSeen: new Date(Math.max(...members.map((m) => m.at))).toISOString(),
      maxConfidence: round(Math.max(...members.map((m) => m.confidence)), 4),
    };
  });
  clusters.sort((a, b) => (a.clusterId < b.clusterId ? -1 : 1));
  return { clusters, rejected: rejected.sort((a, b) => String(a).localeCompare(String(b))) };
}

// ---------------------------------------------------------------------------
// 6. Audit: hash-chained events without personal data or free text
// ---------------------------------------------------------------------------

const GENESIS = '0'.repeat(28);
const SAFE_REF = /^[A-Za-z0-9_-]{1,64}$/;

export function createAuditChain() {
  return Object.freeze([]);
}

export function appendAudit(chain, event, { hash = hashHex } = {}) {
  const prev = chain.length ? chain[chain.length - 1].hash : GENESIS;
  const body = {
    seq: chain.length + 1,
    at: event.at,
    actorRole: ROLES.includes(event.actorRole) ? event.actorRole : 'unknown',
    actorRef: typeof event.actorRef === 'string' && SAFE_REF.test(event.actorRef) ? event.actorRef : 'unknown',
    action: String(event.action).slice(0, 40),
    taskId: typeof event.taskId === 'string' && SAFE_REF.test(event.taskId) ? event.taskId : null,
    fromState: event.fromState || null,
    toState: event.toState || null,
    outcome: event.outcome === 'denied' ? 'denied' : 'allowed',
    reason: REASON_CODES.includes(event.reason) ? event.reason : null,
    policyVersion: POLICY_VERSION,
    prevHash: prev,
  };
  return Object.freeze([...chain, Object.freeze({ ...body, hash: hash(`${prev}|${stableStringify(body)}`) })]);
}

export function verifyAuditChain(chain, { hash = hashHex } = {}) {
  let prev = GENESIS;
  for (let i = 0; i < chain.length; i += 1) {
    const { hash: h, ...body } = chain[i];
    if (body.seq !== i + 1 || body.prevHash !== prev || h !== hash(`${prev}|${stableStringify(body)}`)) {
      return { valid: false, brokenAt: i + 1 };
    }
    prev = h;
  }
  return { valid: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// 7. Human review, correction, escalation and appeal
// ---------------------------------------------------------------------------

export const TASK_STATES = Object.freeze([
  'queued',
  'in_review',
  'escalated',
  'confirmed',
  'corrected',
  'rejected',
  'appealed',
  'appeal_overturned',
  'appeal_upheld',
  'work_order_authorised',
]);

const ACTIVE_STATES = Object.freeze(['queued', 'in_review', 'escalated']);

const TRANSITIONS = Object.freeze({
  queued: { claim: 'in_review', escalate: 'escalated' },
  in_review: { confirm: 'confirmed', correct: 'corrected', reject: 'rejected', escalate: 'escalated', release: 'queued' },
  escalated: { claim: 'in_review' },
  confirmed: { authorise_work_order: 'work_order_authorised' },
  corrected: { authorise_work_order: 'work_order_authorised' },
  rejected: { appeal: 'appealed' },
  appealed: { resolve_appeal: null },
  appeal_overturned: { authorise_work_order: 'work_order_authorised' },
});

const ACTION_PERMISSION = Object.freeze({
  claim: 'claim',
  release: 'claim',
  confirm: 'review',
  correct: 'review',
  reject: 'review',
  escalate: 'escalate',
  appeal: 'appeal',
  resolve_appeal: 'resolve_appeal',
  authorise_work_order: 'authorise_work_order',
});

const MAX_CORRECTION_M = 2000;

export function createReviewTask(submission, decision, { now = Date.now() } = {}) {
  const nowMs = toMs(now);
  const sla = DOMAIN.slaHours[decision.priority] || DOMAIN.slaHours[4];
  return Object.freeze({
    taskId: `t_${hashHex(submission.submissionId).slice(0, 12)}`,
    submissionId: submission.submissionId,
    reporterRef: submission.reporterRef,
    redactedMediaRef: submission.redactedMediaRef,
    location: submission.location,
    state: 'queued',
    route: decision.route,
    priority: decision.priority,
    suggestedLabel: decision.suggestedLabel,
    finalLabel: null,
    severity: decision.severity,
    confidence: decision.confidence,
    modelVersion: decision.modelVersion,
    policyVersion: decision.policyVersion,
    reasons: decision.reasons,
    createdAt: new Date(nowMs).toISOString(),
    dueAt: new Date(nowMs + sla * MS_HOUR).toISOString(),
    reviewerRef: null,
    humanConfirmedBy: null,
    decidedAt: null,
    decisionReason: null,
    originalReviewerRef: null,
    escalationLevel: 0,
    version: 1,
  });
}

/**
 * Applies one human action to a task. Pure: returns a new task and a new audit chain, and
 * never mutates its inputs. A denied or invalid action returns `{ ok: false }` with the
 * unchanged task and a chain that records the denial.
 *
 * Actions: claim, release, confirm, correct, reject, escalate, appeal, resolve_appeal,
 * authorise_work_order. `authorise_work_order` is only reachable from a state a human has
 * confirmed, by a supervisor who is not the person who confirmed it (four-eyes).
 */
export function applyReviewAction(task, action, actor, payload = {}, ctx = {}) {
  const { now = Date.now(), chain = createAuditChain(), fourEyes = true, hash = hashHex } = ctx;
  const nowMs = toMs(now);
  const at = new Date(nowMs).toISOString();
  const audit = (outcome, toState, reason) =>
    appendAudit(
      chain,
      {
        at,
        actorRole: actor && actor.role,
        actorRef: actor && actor.ref,
        action,
        taskId: task && task.taskId,
        fromState: task && task.state,
        toState,
        outcome,
        reason,
      },
      { hash },
    );
  const deny = (error) => ({ ok: false, error, task, chain: audit('denied', null, null) });

  if (!task || !actor || !ROLES.includes(actor.role)) return deny('invalid_actor');
  const perm = Object.hasOwn(ACTION_PERMISSION, action) ? ACTION_PERMISSION[action] : null;
  if (!perm) return deny('unknown_action');
  if (!can(actor.role, perm)) return deny('forbidden');
  const row = Object.hasOwn(TRANSITIONS, task.state) ? TRANSITIONS[task.state] : null;
  if (!row || !Object.hasOwn(row, action)) return deny('invalid_transition');
  const reason = payload.reason === undefined ? null : payload.reason;
  if (reason !== null && !REASON_CODES.includes(reason)) return deny('invalid_reason');

  if (task.state === 'escalated' && action === 'claim' && actor.role !== 'supervisor') {
    return deny('supervisor_required');
  }

  const next = { ...task, updatedAt: at, version: task.version + 1 };
  let toState = row[action];

  switch (action) {
    case 'claim':
      next.reviewerRef = actor.ref;
      next.originalReviewerRef = next.originalReviewerRef || actor.ref;
      break;
    case 'release':
      if (task.reviewerRef !== actor.ref) return deny('not_assigned_reviewer');
      next.reviewerRef = null;
      break;
    case 'confirm':
    case 'correct':
    case 'reject': {
      if (task.reviewerRef !== actor.ref) return deny('not_assigned_reviewer');
      if (action === 'reject' && reason === null) return deny('reason_required');
      if (action === 'correct') {
        const c = payload.correction || {};
        const changed = {};
        if (c.finalLabel !== undefined) {
          if (!ALL_LABELS.includes(c.finalLabel)) return deny('invalid_label');
          changed.finalLabel = c.finalLabel;
        }
        if (c.location !== undefined) {
          if (!validLatLng(c.location)) return deny('invalid_location');
          const moved = haversineMeters(task.location.lat, task.location.lng, c.location.lat, c.location.lng);
          if (moved > MAX_CORRECTION_M) return deny('correction_too_far');
          changed.location = {
            lat: round(c.location.lat, 5),
            lng: round(c.location.lng, 5),
            accuracyM: 0,
          };
        }
        if (c.severity !== undefined) {
          if (!Number.isInteger(c.severity) || c.severity < 1 || c.severity > 4) return deny('invalid_severity');
          changed.severity = c.severity;
        }
        if (Object.keys(changed).length === 0) return deny('empty_correction');
        Object.assign(next, changed);
      }
      if (action === 'confirm') next.finalLabel = task.finalLabel || task.suggestedLabel;
      if (action !== 'reject') next.humanConfirmedBy = actor.ref;
      next.decidedAt = at;
      next.decisionReason = reason;
      break;
    }
    case 'escalate':
      next.escalationLevel = task.escalationLevel + 1;
      next.reviewerRef = null;
      break;
    case 'appeal': {
      if (actor.ref !== task.reporterRef) return deny('not_reporter');
      const windowMs = (ctx.appealWindowDays || DEFAULT_RETENTION.appealWindowDays) * MS_DAY;
      if (!task.decidedAt || nowMs - Date.parse(task.decidedAt) > windowMs) return deny('appeal_window_closed');
      next.appealedAt = at;
      next.decisionBeforeAppeal = task.state;
      break;
    }
    case 'resolve_appeal': {
      if (actor.ref === task.originalReviewerRef) return deny('same_reviewer');
      if (payload.outcome !== 'overturned' && payload.outcome !== 'upheld') return deny('invalid_outcome');
      toState = payload.outcome === 'overturned' ? 'appeal_overturned' : 'appeal_upheld';
      if (payload.outcome === 'overturned') next.humanConfirmedBy = actor.ref;
      next.decisionReason = payload.outcome === 'overturned' ? 'appeal_overturned' : 'appeal_upheld';
      break;
    }
    case 'authorise_work_order':
      if (!task.humanConfirmedBy) return deny('human_confirmation_missing');
      if (fourEyes && actor.ref === task.humanConfirmedBy) return deny('four_eyes_required');
      next.authorisedBy = actor.ref;
      break;
    default:
      return deny('unknown_action');
  }
  next.state = toState;
  return { ok: true, error: null, task: Object.freeze(next), chain: audit('allowed', toState, next.decisionReason || reason) };
}

/** SLA status for an active task and the escalation level it should be at. */
export function checkSla(task, now = Date.now()) {
  const nowMs = toMs(now);
  if (!task || !ACTIVE_STATES.includes(task.state)) return { active: false, breached: false, level: 0 };
  const overdueMs = nowMs - Date.parse(task.dueAt);
  if (!(overdueMs > 0)) return { active: true, breached: false, level: 0, dueInMinutes: Math.ceil(-overdueMs / 60000) };
  const stepMs = DOMAIN.escalationStepHours * MS_HOUR;
  const level = Math.min(DOMAIN.escalationLadder.length, 1 + Math.floor(overdueMs / stepMs));
  return {
    active: true,
    breached: true,
    level,
    escalateTo: DOMAIN.escalationLadder[level - 1],
    overdueMinutes: Math.floor(overdueMs / 60000),
  };
}

/** Lists tasks that should be escalated now. It only suggests; a human applies `escalate`. */
export function sweepEscalations(tasks, now = Date.now()) {
  const out = [];
  for (const task of tasks) {
    const s = checkSla(task, now);
    if (s.breached && s.level > task.escalationLevel) {
      out.push({ taskId: task.taskId, level: s.level, escalateTo: s.escalateTo, reason: 'sla_breach' });
    }
  }
  return out.sort((a, b) => b.level - a.level || (a.taskId < b.taskId ? -1 : 1));
}

// ---------------------------------------------------------------------------
// 8. Retention and role projection
// ---------------------------------------------------------------------------

/**
 * Decides what to delete now. Raw media goes as soon as redaction completes (or after
 * `rawMediaDays` at the latest). Redacted media and records keep until their limit, but
 * never before an open appeal window has closed. Legal holds skip everything.
 */
export function sweepRetention(records, now = Date.now(), policy = DEFAULT_RETENTION) {
  const p = { ...DEFAULT_RETENTION, ...policy };
  const nowMs = toMs(now);
  const actions = [];
  const skippedHold = [];
  for (const r of records) {
    if (!r || typeof r.id !== 'string') continue;
    if (r.legalHold === true) {
      skippedHold.push(r.id);
      continue;
    }
    const created = Date.parse(r.createdAt);
    if (!Number.isFinite(created)) continue;
    const decided = r.decidedAt ? Date.parse(r.decidedAt) : null;
    const redactionDone = r.redactionStatus === 'complete' || r.redactionStatus === 'not_required';
    if (r.rawMediaStored && (redactionDone || nowMs - created > p.rawMediaDays * MS_DAY)) {
      actions.push({ id: r.id, kind: 'delete_raw_media' });
    }
    const appealOpenUntil = decided ? decided + p.appealWindowDays * MS_DAY : 0;
    if (r.redactedMediaStored && nowMs - (decided || created) > p.redactedMediaDays * MS_DAY && nowMs > appealOpenUntil) {
      actions.push({ id: r.id, kind: 'delete_redacted_media' });
    }
    const keepDays = decided && ['confirmed', 'corrected', 'work_order_authorised'].includes(r.state)
      ? p.confirmedRecordDays
      : p.unconfirmedRecordDays;
    if (nowMs - (decided || created) > keepDays * MS_DAY && nowMs > appealOpenUntil) {
      actions.push({ id: r.id, kind: 'delete_record' });
    }
  }
  actions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.kind < b.kind ? -1 : 1));
  return { actions, skippedHold: skippedHold.sort() };
}

/** Role-based view of a task. Returns null when the actor may not see it at all. */
export function projectTask(task, role, actorRef) {
  if (!task || !ROLES.includes(role)) return null;
  if (role === 'citizen') {
    if (!actorRef || actorRef !== task.reporterRef) return null;
    return Object.freeze({
      taskId: task.taskId,
      state: task.state,
      decidedAt: task.decidedAt,
      appealable: task.state === 'rejected',
    });
  }
  if (role === 'reviewer' || role === 'supervisor') {
    // eslint-disable-next-line no-unused-vars
    const { reporterRef, ...rest } = task;
    return Object.freeze({ ...rest });
  }
  // auditor and admin: process data only, no media reference, coarse location.
  return Object.freeze({
    taskId: task.taskId,
    state: task.state,
    route: task.route,
    priority: task.priority,
    finalLabel: task.finalLabel,
    modelVersion: task.modelVersion,
    createdAt: task.createdAt,
    decidedAt: task.decidedAt,
    location: task.location ? { lat: round(task.location.lat, 3), lng: round(task.location.lng, 3) } : null,
  });
}

// ---------------------------------------------------------------------------
// 9. Evaluation: precision and recall, overall and by difficult-condition slice
// ---------------------------------------------------------------------------

function metricsFor(samples, labels) {
  const perClass = {};
  for (const l of labels) perClass[l] = { tp: 0, fp: 0, fn: 0, support: 0 };
  let correct = 0;
  for (const s of samples) {
    if (s.truth === s.predicted) correct += 1;
    if (Object.hasOwn(perClass, s.truth)) {
      perClass[s.truth].support += 1;
      if (s.truth === s.predicted) perClass[s.truth].tp += 1;
      else perClass[s.truth].fn += 1;
    }
    if (Object.hasOwn(perClass, s.predicted) && s.truth !== s.predicted) perClass[s.predicted].fp += 1;
  }
  let pSum = 0;
  let rSum = 0;
  let fSum = 0;
  let pN = 0;
  let rN = 0;
  let fN = 0;
  for (const l of labels) {
    const c = perClass[l];
    c.precision = c.tp + c.fp > 0 ? round(c.tp / (c.tp + c.fp), 4) : null;
    c.recall = c.support > 0 ? round(c.tp / c.support, 4) : null;
    c.f1 = c.precision !== null && c.recall !== null && c.precision + c.recall > 0
      ? round((2 * c.precision * c.recall) / (c.precision + c.recall), 4)
      : c.precision !== null && c.recall !== null ? 0 : null;
    if (c.precision !== null) { pSum += c.precision; pN += 1; }
    if (c.recall !== null) { rSum += c.recall; rN += 1; }
    if (c.f1 !== null) { fSum += c.f1; fN += 1; }
  }
  return {
    n: samples.length,
    accuracy: samples.length ? round(correct / samples.length, 4) : null,
    macroPrecision: pN ? round(pSum / pN, 4) : null,
    macroRecall: rN ? round(rSum / rN, 4) : null,
    macroF1: fN ? round(fSum / fN, 4) : null,
    perClass,
  };
}

/**
 * `samples`: `{ truth, predicted, slice?: { lighting, weather, quality } }` with labels from
 * the domain label list or 'none'. Slices are reported as `dimension=value` and flagged
 * `insufficient` below `minSupport`, so small slices are not read as evidence.
 */
export function evaluateDetections(samples, { labels = DOMAIN.labels, minSupport = 20 } = {}) {
  if (!Array.isArray(samples)) throw new PipelineError('samples_not_array');
  const valid = samples.filter(
    (s) => s && typeof s.truth === 'string' && typeof s.predicted === 'string',
  );
  const overall = metricsFor(valid, labels);
  const groups = new Map();
  for (const s of valid) {
    if (!s.slice || typeof s.slice !== 'object') continue;
    for (const dim of Object.keys(s.slice).sort()) {
      const key = `${dim}=${String(s.slice[dim])}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
  }
  const slices = {};
  for (const key of [...groups.keys()].sort()) {
    const m = metricsFor(groups.get(key), labels);
    slices[key] = { ...m, insufficient: m.n < minSupport };
  }
  return { overall, slices, skipped: samples.length - valid.length, minSupport };
}

/** Flags slices whose macro recall trails the overall figure by more than `maxRecallGap`. */
export function checkSliceRobustness(report, { maxRecallGap = 0.15 } = {}) {
  const base = report.overall.macroRecall;
  const failures = [];
  for (const [key, s] of Object.entries(report.slices)) {
    if (s.insufficient) failures.push({ slice: key, problem: 'insufficient_support', n: s.n });
    else if (base !== null && s.macroRecall !== null && base - s.macroRecall > maxRecallGap) {
      failures.push({ slice: key, problem: 'recall_gap', gap: round(base - s.macroRecall, 4) });
    }
  }
  return { ok: failures.length === 0, failures };
}

/** Compares a report with minimum targets, for example `{ macroPrecision: 0.8 }`. */
export function meetsTargets(report, targets) {
  const failures = [];
  for (const [k, min] of Object.entries(targets)) {
    const v = report.overall[k];
    if (v === null || v === undefined || v < min) failures.push({ metric: k, value: v ?? null, min });
  }
  return { ok: failures.length === 0, failures };
}

// ---------------------------------------------------------------------------
// 10. Messages and accessible summaries
// ---------------------------------------------------------------------------

/**
 * Message catalogs. Only English ships here. Other locales must be supplied by translators
 * through `translate(..., catalogs)`; missing keys fall back to English and never to a
 * machine translation.
 */
export const MESSAGES = Object.freeze({
  en: Object.freeze({
    advisory_notice: 'This is an automated suggestion. A staff member must confirm it before any action.',
    severity_1: 'low severity',
    severity_2: 'moderate severity',
    severity_3: 'high severity',
    severity_4: 'critical severity',
    route_blocked_redaction: 'Waiting for privacy redaction of the photo',
    route_retake_request: 'The photo could not be used, please take another',
    route_manual_triage: 'Sent to a staff member to check by hand',
    route_standard_review: 'Queued for staff review',
    route_priority_review: 'Queued for priority staff review',
    state_queued: 'Waiting for a reviewer',
    state_in_review: 'Being reviewed',
    state_escalated: 'Escalated to a supervisor',
    state_confirmed: 'Confirmed by staff',
    state_corrected: 'Corrected by staff',
    state_rejected: 'Not accepted by staff. You may appeal.',
    state_appealed: 'Appeal received',
    state_appeal_overturned: 'Appeal accepted',
    state_appeal_upheld: 'Appeal reviewed, original decision kept',
    state_work_order_authorised: 'Work authorised by a supervisor',
    retake_try_again: 'Please take the photo again.',
    retake_hold_steady: 'Hold the phone steady to avoid blur.',
    retake_more_light: 'Take the photo with more light.',
    retake_avoid_glare: 'Avoid direct glare on the lens.',
    retake_move_closer: 'Move a little closer to the problem.',
    summary: 'Report {taskId}: {label}, {severity}, status: {state}. {notice}',
    summary_unknown_label: 'not yet identified',
    ...DOMAIN.messages,
  }),
});

function localeChain(locale) {
  const chain = [];
  if (typeof locale === 'string' && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(locale)) {
    chain.push(locale);
    if (locale.includes('-')) chain.push(locale.split('-')[0]);
  }
  chain.push('en');
  return chain;
}

export function translate(key, locale = 'en', params = {}, catalogs = MESSAGES) {
  let template = key;
  for (const l of localeChain(locale)) {
    if (Object.hasOwn(catalogs, l) && Object.hasOwn(catalogs[l], key)) {
      template = catalogs[l][key];
      break;
    }
  }
  return template.replace(/\{(\w+)\}/g, (m, name) =>
    Object.hasOwn(params, name) ? String(params[name]).replace(/[<>{}]/g, '') : m,
  );
}

/** Plain-text summary for screen readers: no colour or icon-only meaning, no markup. */
export function describeForScreenReader(task, locale = 'en', catalogs = MESSAGES) {
  const labelKey = task.finalLabel || task.suggestedLabel;
  const label = labelKey ? translate(`label_${labelKey}`, locale, {}, catalogs) : translate('summary_unknown_label', locale, {}, catalogs);
  return translate(
    'summary',
    locale,
    {
      taskId: task.taskId,
      label,
      severity: translate(`severity_${task.severity || 1}`, locale, {}, catalogs),
      state: translate(`state_${task.state}`, locale, {}, catalogs),
      notice: translate('advisory_notice', locale, {}, catalogs),
    },
    catalogs,
  );
}

// ---------------------------------------------------------------------------
// 11. Orchestration: ingestion -> preprocessing -> inference -> policy -> review task
// ---------------------------------------------------------------------------

const TASK_ROUTES = Object.freeze(['manual_triage', 'standard_review', 'priority_review']);

/**
 * Runs the stages in order for one submission. Only the routes that need a human create a
 * review task; a blocked or retake route returns no task. The model adapter, calibration
 * table, thresholds and domain context are all injected through `deps`.
 */
export async function processSubmission(input, metrics, deps = {}) {
  const now = deps.now === undefined ? Date.now() : deps.now;
  const v = validateSubmission(input, { now });
  if (!v.ok) return { ok: false, stage: 'validation', errors: v.errors };
  const submission = v.value;
  const quality = assessQuality(metrics, deps.qualityThresholds);
  const inference = await runInference(deps.adapter, submission, {
    timeoutMs: deps.timeoutMs,
    calibration: deps.calibration === undefined ? null : deps.calibration,
  });
  const base = decideRoute({ submission, quality, inference, measures: deps.measures, thresholds: deps.thresholds });
  const decision = refineDecision(base, submission, deps);
  const task = TASK_ROUTES.includes(decision.route) ? createReviewTask(submission, decision, { now }) : null;
  const chain = appendAudit(
    deps.chain || createAuditChain(),
    {
      at: new Date(toMs(now)).toISOString(),
      actorRole: 'system',
      actorRef: 'pipeline',
      action: 'route',
      taskId: task ? task.taskId : null,
      fromState: null,
      toState: task ? task.state : null,
    },
    { hash: deps.hash || hashHex },
  );
  return { ok: true, stage: 'routed', submission, quality, inference, decision, task, chain };
}

// ---------------------------------------------------------------------------
// Domain: configurable checklist, manual measurements, combined evidence, ticket drafts
// ---------------------------------------------------------------------------

const CHECK_OPS = Object.freeze(['gte', 'lte', 'gt', 'lt', 'eq']);

/**
 * ILLUSTRATIVE checklist for tests and demos only. The thresholds are synthetic and are not
 * taken from any accessibility standard. A department must configure its own checklist from
 * the standard it has adopted and record that standard in each item's `source`.
 */
export const EXAMPLE_CHECKLIST = Object.freeze([
  Object.freeze({ id: 'ex-clear-width', label: 'obstruction', measure: 'clear_width_mm', op: 'gte', threshold: 1000, unit: 'mm', source: 'EXAMPLE ONLY, not a standard' }),
  Object.freeze({ id: 'ex-ramp-slope', label: 'curb_ramp_defect', measure: 'ramp_slope_ratio', op: 'lte', threshold: 0.1, unit: 'ratio', source: 'EXAMPLE ONLY, not a standard' }),
  Object.freeze({ id: 'ex-tactile', label: 'missing_tactile_paving', measure: 'tactile_present', op: 'eq', threshold: 1, unit: 'flag', source: 'EXAMPLE ONLY, not a standard' }),
  Object.freeze({ id: 'ex-dropped-kerb', label: 'inaccessible_crossing', measure: 'dropped_kerb_present', op: 'eq', threshold: 1, unit: 'flag', source: 'EXAMPLE ONLY, not a standard' }),
]);

/** Validates a department-supplied checklist and returns a frozen normalised copy. */
export function validateChecklist(items) {
  const errors = [];
  if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
    return { ok: false, errors: ['checklist_invalid'], value: null };
  }
  const seen = new Set();
  const value = [];
  items.forEach((it, i) => {
    const bad = (code) => errors.push(`item_${i}:${code}`);
    if (!it || typeof it !== 'object') return bad('not_object');
    if (typeof it.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(it.id)) bad('invalid_id');
    else if (seen.has(it.id)) bad('duplicate_id');
    else seen.add(it.id);
    if (!ALL_LABELS.includes(it.label)) bad('invalid_label');
    if (typeof it.measure !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(it.measure)) bad('invalid_measure');
    if (!CHECK_OPS.includes(it.op)) bad('invalid_op');
    if (!isNum(it.threshold)) bad('invalid_threshold');
    if (typeof it.unit !== 'string' || it.unit.length === 0 || it.unit.length > 12) bad('invalid_unit');
    if (typeof it.source !== 'string' || it.source.trim().length === 0) bad('source_required');
    value.push({ id: it.id, label: it.label, measure: it.measure, op: it.op, threshold: it.threshold, unit: it.unit, source: sanitizeNote(it.source).slice(0, 120) });
  });
  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value: Object.freeze(value.map(Object.freeze)) };
}

function compare(op, v, t) {
  switch (op) {
    case 'gte': return v >= t;
    case 'lte': return v <= t;
    case 'gt': return v > t;
    case 'lt': return v < t;
    default: return v === t;
  }
}

/**
 * Applies a validated checklist to manual measurements (`{ measureName: number }`). An item
 * is `pass`, `fail`, or `unknown` when its measurement is missing or not a finite number.
 */
export function evaluateChecklist(checklist, measurements) {
  const m = measurements && typeof measurements === 'object' ? measurements : {};
  const results = checklist.map((it) => {
    const v = Object.hasOwn(m, it.measure) ? m[it.measure] : undefined;
    const status = !isNum(v) ? 'unknown' : compare(it.op, v, it.threshold) ? 'pass' : 'fail';
    return { itemId: it.id, label: it.label, status, measured: isNum(v) ? v : null, op: it.op, threshold: it.threshold, unit: it.unit };
  });
  const summary = {};
  for (const l of DOMAIN.labels) {
    const own = results.filter((r) => r.label === l);
    summary[l] = { fail: own.filter((r) => r.status === 'fail').length, pass: own.filter((r) => r.status === 'pass').length, unknown: own.filter((r) => r.status === 'unknown').length };
  }
  return { results, summary };
}

/**
 * Merges the vision suggestion with measurement results for one label:
 *  - `consistent_defect`: vision suggests it and a measurement fails;
 *  - `conflict_needs_review`: vision suggests it but every measurement passes;
 *  - `vision_only_unconfirmed`: vision suggests it, nothing measured;
 *  - `measurement_defect`: a measurement fails and vision did not suggest it (the
 *    measurement is kept, a human decides);
 *  - `no_defect_evidence` otherwise.
 * A person always reviews the outcome.
 */
export function combineEvidence(suggestedLabel, evaluation) {
  const perLabel = {};
  for (const l of DOMAIN.labels) {
    const s = evaluation && evaluation.summary && evaluation.summary[l] ? evaluation.summary[l] : { fail: 0, pass: 0, unknown: 0 };
    const vision = suggestedLabel === l;
    let status = 'no_defect_evidence';
    if (vision && s.fail > 0) status = 'consistent_defect';
    else if (vision && s.pass > 0 && s.unknown === 0) status = 'conflict_needs_review';
    else if (vision) status = 'vision_only_unconfirmed';
    else if (s.fail > 0) status = 'measurement_defect';
    perLabel[l] = { status, ...s };
  }
  return { perLabel, needsHumanReview: true };
}

/**
 * Drafts a remediation ticket from a review task and the combined evidence. The draft is
 * never submitted automatically (`autoSubmit: false`), a rejected task cannot produce one,
 * and a draft from an unconfirmed task says so in `evidenceLevel`.
 */
export function buildRemediationTicket(task, evaluation, { now = Date.now() } = {}) {
  if (!task || typeof task.taskId !== 'string') return { ok: false, error: 'invalid_task', ticket: null };
  if (['rejected', 'appeal_upheld'].includes(task.state)) return { ok: false, error: 'task_rejected', ticket: null };
  const label = task.finalLabel || task.suggestedLabel;
  if (!label || !ALL_LABELS.includes(label)) return { ok: false, error: 'no_label', ticket: null };
  const evidence = combineEvidence(label, evaluation);
  const findings = ((evaluation && evaluation.results) || [])
    .filter((r) => r.label === label && r.status !== 'pass')
    .map((r) => ({ itemId: r.itemId, status: r.status, measured: r.measured, op: r.op, threshold: r.threshold, unit: r.unit }));
  return {
    ok: true,
    error: null,
    ticket: Object.freeze({
      ticketDraftId: `d_${hashHex(`${task.taskId}|${label}`).slice(0, 12)}`,
      status: 'draft_pending_review',
      autoSubmit: false,
      requiresReview: true,
      fromTaskId: task.taskId,
      label,
      evidenceStatus: evidence.perLabel[label].status,
      evidenceLevel: task.humanConfirmedBy ? 'staff_confirmed' : 'unconfirmed',
      findings,
      location: task.location ? { lat: round(task.location.lat, 5), lng: round(task.location.lng, 5) } : null,
      priority: task.priority,
      createdAt: new Date(toMs(now)).toISOString(),
    }),
  };
}

/** Attaches checklist evidence when `deps.checklist` and `deps.measurements` are given. */
export function refineDecision(decision, submission, deps = {}) {
  if (!deps.checklist) return decision;
  const v = validateChecklist(deps.checklist);
  if (!v.ok) return { ...decision, reasons: [...decision.reasons, 'checklist_invalid'] };
  const evaluation = evaluateChecklist(v.value, deps.measurements);
  const evidence = combineEvidence(decision.suggestedLabel, evaluation);
  const reasons = [...decision.reasons];
  const st = decision.suggestedLabel ? evidence.perLabel[decision.suggestedLabel].status : null;
  if (st === 'conflict_needs_review') reasons.push('measurement_conflict');
  if (st === 'vision_only_unconfirmed') reasons.push('measurement_missing');
  if (!decision.suggestedLabel && DOMAIN.labels.some((l) => evidence.perLabel[l].status === 'measurement_defect')) {
    reasons.push('measurement_defect_without_vision');
  }
  return { ...decision, reasons, evidence, evaluation };
}
