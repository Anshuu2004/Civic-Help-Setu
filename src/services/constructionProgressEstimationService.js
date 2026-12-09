/**
 * Civic construction progress estimation from dated, fixed-view site images (#2785).
 *
 * A pure, dependency-free core that turns dated observations from an authorized fixed
 * camera into a visible-progress estimate per milestone, with an uncertainty interval, a
 * time series that flags regressions and implausible jumps, and a comparison with the
 * planned schedule. It does NOT include a camera app, a trained vision model, OpenCV,
 * storage, HTTP routes or UI.
 *
 * Sections:
 *   1. Capture guidance, image quality and a fixed-view check (view signature drift).
 *   2. Plan and observation schemas (closed, privacy guards, camera authorization).
 *   3. Replaceable model contract and the per-observation estimate with uncertainty.
 *   4. Time series: monotone smoothing, regression and jump flags, schedule comparison.
 *   5. Duplicate clustering and before/after comparison.
 *   6. Service: roles, human review, appeal, engineer measurement and approval, retention.
 *   7. Estimator evaluation across weather, lighting, device and camera angle.
 *
 * The estimate is a visual aid. It is never a measurement of quantity or quality, never
 * a certification, and never a payment decision: every result carries
 * `paymentDecision: 'never_automated'`, and a payment-relevant milestone needs an engineer's
 * measurement and a second person's approval, which this module records but does not act on.
 *
 * Generic building blocks (hash, audit chain, calibration, review queue, retention, message
 * catalog) come from toiletInspectionService.js and the blur metric from
 * floodDepthEstimationService.js instead of being copied. All thresholds, weights and roles
 * are PLACEHOLDERS for tests.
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
  runInferenceSafely,
  applyRetention,
  createReviewQueue,
  createMessageCatalog,
} from './toiletInspectionService.js';
import { laplacianVariance } from './floodDepthEstimationService.js';

export const SCHEMA_VERSION = 'construction-progress/1';
export const MODEL_CONTRACT_VERSION = 'construction-progress-model-contract/1';
export const SIGNATURE_GRID = 8;
export const PAYMENT_DECISION = 'never_automated';

export const DEFAULT_POLICY = Object.freeze({
  quality: Object.freeze({ minWidthPx: 800, minHeightPx: 600, minBlurVariance: 60, minLuma: 45, maxLuma: 215, maxClippedFraction: 0.3 }),
  softBlurVariance: 100,
  maxViewDrift: 0.12,
  softViewDrift: 0.06,
  thresholds: Object.freeze({ suggestMin: 0.8, reviewMin: 0.5 }),
  baseHalfWidth: 0.05,
  uncertaintyScale: 0.3,
  driftScale: 1,
  softQualityPenalty: 0.03,
  regressionTolerance: 0.05,
  maxDailyGain: 0.08,
  sequenceMinPrereq: 0.5,
  sequenceMaxDependent: 0.3,
  duplicateWindowMinutes: 30,
  maxObservationAgeDays: 30,
  retentionDays: Object.freeze({ observation: 1825, measurement: 3650, audit_event: 1095 }),
  rawMediaMaxDays: 7,
});

export const ROLE_PERMISSIONS = Object.freeze({
  site_uploader: ['submit', 'view_own'],
  progress_reviewer: ['view_all', 'list', 'claim', 'decide', 'appeal', 'view_report'],
  lead_reviewer: ['view_all', 'list', 'resolve_appeal', 'view_report'],
  project_stakeholder: ['appeal', 'view_report'],
  engineer: ['measure', 'view_all', 'view_report'],
  approver: ['approve_measurement', 'view_all', 'view_report'],
  auditor: ['view_all', 'view_audit', 'view_report'],
  privacy_officer: ['run_retention', 'view_audit'],
});

export const MODEL_LIMITATIONS = Object.freeze([
  'The estimate is read from pictures. It cannot see inside walls, below ground or the quality of work, and hidden or covered work is not counted.',
  'Changes in weather, light, season, scaffolding or camera position can move the estimate. A view check and an uncertainty range are shown, and both can be wrong.',
  'It was not validated for every device, light condition or camera angle. See the evaluation report for the groups that were tested.',
  'It is not a measurement, not a quality finding and not a basis for payment. An engineer must measure and a second person must approve any payment-relevant milestone.',
]);

// ---- 1. capture guidance, quality, fixed view --------------------------------------------------------------

const GUIDANCE = Object.freeze({
  resolution_too_low: 'Use the main camera at full resolution. The photo is too small.',
  too_blurry: 'Hold the camera steady or use a fixed mount, then retake the photo.',
  too_dark: 'The photo is too dark. Retake it in daylight, at about the same time of day as earlier photos.',
  too_bright: 'The photo is too bright. Avoid pointing at the sun and retake it.',
  glare_or_saturation: 'There is glare or a washed-out area. Retake it from the marked spot at a different hour.',
  missing_quality_metadata: 'The photo could not be checked. Retake it or use manual mode.',
  view_mismatch: 'The view does not match the registered camera position. Re-aim at the reference marks or ask a reviewer to re-register the camera.',
  missing_view_signature: 'The view check is missing. Update the capture app and retake the photo.',
});

/** Data for the capture screen. Safety first: never enter a hazard zone to take a photo. */
export function captureGuidance() {
  return {
    warnings: [
      'Stay outside hazard zones and behind barriers. No photo is worth entering a work area.',
      'Photograph the structure, not workers or the public. Faces and number plates are hidden on your device before upload.',
      'Take photos from the registered spot only, with the same framing, and at about the same time of day.',
    ],
    steps: [
      { step: 1, text: 'Stand on the marked position and line up the reference marks on the screen.' },
      { step: 2, text: 'Take one photo with the whole structure in view.' },
      { step: 3, text: 'If the view is blocked or unsafe, use manual mode and describe it to a reviewer.' },
    ],
    manualModeAvailable: true,
    fixedView: true,
  };
}

/**
 * Coarse view signature: an 8x8 grid of mean luma, each scaled to 0..1, then shifted so its mean
 * is zero and divided by its range, so a global brightness change does not count as drift.
 * Pure and deterministic. A device or worker (for example OpenCV.js) can produce the same shape.
 */
export function computeViewSignature(gray, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < SIGNATURE_GRID || height < SIGNATURE_GRID) throw new Error('image too small');
  if (!gray || gray.length !== width * height) throw new Error('gray length must equal width * height');
  const g = SIGNATURE_GRID; const sums = new Array(g * g).fill(0); const counts = new Array(g * g).fill(0);
  for (let y = 0; y < height; y += 1) {
    const gy = Math.min(g - 1, Math.floor((y * g) / height));
    for (let x = 0; x < width; x += 1) {
      const idx = gy * g + Math.min(g - 1, Math.floor((x * g) / width));
      sums[idx] += gray[y * width + x]; counts[idx] += 1;
    }
  }
  const means = sums.map((s, i) => s / counts[i] / 255);
  const avg = means.reduce((a, b) => a + b, 0) / means.length;
  const centred = means.map((m) => m - avg);
  const range = Math.max(...centred) - Math.min(...centred);
  return centred.map((c) => Math.round((range > 1e-9 ? c / range : 0) * 1e4) / 1e4);
}

/** Mean absolute difference between two view signatures: 0 is identical. Returns null for bad input. */
export function viewDrift(reference, observed) {
  const ok = (s) => Array.isArray(s) && s.length === SIGNATURE_GRID * SIGNATURE_GRID && s.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 2);
  if (!ok(reference) || !ok(observed)) return null;
  let sum = 0;
  for (let i = 0; i < reference.length; i += 1) sum += Math.abs(reference[i] - observed[i]);
  return Math.round((sum / reference.length) * 1e4) / 1e4;
}

/** Same blur, luma and clipping measures as a worker would produce, from a gray buffer. */
export function measureGrayImage(gray, width, height) {
  const blurVariance = laplacianVariance(gray, width, height);
  let sum = 0; let clipped = 0;
  for (let i = 0; i < gray.length; i += 1) { sum += gray[i]; if (gray[i] <= 5 || gray[i] >= 250) clipped += 1; }
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { widthPx: width, heightPx: height, blurVariance: r4(blurVariance), meanLuma: r4(sum / gray.length), clippedFraction: r4(clipped / gray.length) };
}

/** Pass or fail with reasons and retake guidance. `drift` is a viewDrift() value or null. */
export function assessCapture(meta, drift, policy = DEFAULT_POLICY) {
  const q = policy.quality; const reasons = []; const soft = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!meta || typeof meta !== 'object') reasons.push('missing_quality_metadata');
  else {
    if (!num(meta.widthPx) || !num(meta.heightPx) || meta.widthPx < q.minWidthPx || meta.heightPx < q.minHeightPx) reasons.push('resolution_too_low');
    if (!num(meta.blurVariance) || meta.blurVariance < q.minBlurVariance) reasons.push('too_blurry');
    else if (meta.blurVariance < policy.softBlurVariance) soft.push('soft_blur');
    if (!num(meta.meanLuma)) reasons.push('missing_quality_metadata');
    else if (meta.meanLuma < q.minLuma) reasons.push('too_dark');
    else if (meta.meanLuma > q.maxLuma) reasons.push('too_bright');
    if (num(meta.clippedFraction) && meta.clippedFraction > q.maxClippedFraction && !reasons.includes('too_dark') && !reasons.includes('too_bright')) reasons.push('glare_or_saturation');
  }
  if (drift === null || drift === undefined) reasons.push('missing_view_signature');
  else if (drift > policy.maxViewDrift) reasons.push('view_mismatch');
  else if (drift > policy.softViewDrift) soft.push('view_drift');
  const uniq = [...new Set(reasons)];
  return { ok: uniq.length === 0, reasons: uniq, softFlags: soft, guidance: uniq.map((r) => GUIDANCE[r]) };
}

// ---- 2. plan and observation schemas --------------------------------------------------------------------------

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;

/** A plan is `{ planId, version, milestones: [{ id, name, weight, plannedStart, plannedEnd, requires? }] }`, weights summing to 1. */
export function validatePlan(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object') return { ok: false, errors: ['plan must be an object'] };
  if (!isOpaqueId(plan.planId)) errors.push('planId invalid');
  if (!Number.isInteger(plan.version) || plan.version < 1) errors.push('version must be a positive integer');
  const ms = plan.milestones;
  if (!Array.isArray(ms) || ms.length < 1 || ms.length > 30) return { ok: false, errors: [...errors, 'milestones needs 1 to 30 entries'] };
  const ids = new Set(); let sum = 0;
  for (const m of ms) {
    if (!m || !ID_RE.test(m.id || '') || ids.has(m.id)) { errors.push(`milestone id invalid or repeated: ${String(m && m.id).slice(0, 30)}`); continue; }
    ids.add(m.id);
    if (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > 80) errors.push(`${m.id}.name invalid`);
    if (!Number.isFinite(m.weight) || m.weight <= 0 || m.weight > 1) errors.push(`${m.id}.weight invalid`); else sum += m.weight;
    const s = parseIsoUtc(m.plannedStart); const e = parseIsoUtc(m.plannedEnd);
    if (s === null || e === null || e <= s) errors.push(`${m.id} planned dates invalid`);
  }
  for (const m of ms) for (const r of (m && m.requires) || []) if (!ids.has(r) || r === m.id) errors.push(`${m.id}.requires refers to unknown or own milestone`);
  if (Math.abs(sum - 1) > 1e-9) errors.push('weights must sum to 1');
  return { ok: errors.length === 0, errors };
}

const OBS_KEYS = new Set(['schemaVersion', 'observationId', 'siteId', 'cameraId', 'capturedAt', 'photo', 'manualMode', 'note']);
const PHOTO_KEYS = new Set(['sha256', 'widthPx', 'heightPx', 'blurVariance', 'meanLuma', 'clippedFraction', 'viewSignature', 'personDetectedBeforeMask', 'privacy']);
const PRIVACY_KEYS = new Set(['facesMasked', 'personsMasked', 'platesMasked', 'maskVersion']);

/**
 * Validate a draft observation against the site registry. A camera must be registered and
 * authorized at the capture time. Returns `{ ok, errors }` or `{ ok:false, code:'camera_not_authorized' }`.
 */
export function validateObservation(obs, { sites, nowMs = Date.now(), policy = DEFAULT_POLICY, maxFutureMs = 5 * 60000 } = {}) {
  const errors = [];
  if (!obs || typeof obs !== 'object' || Array.isArray(obs)) return { ok: false, code: 'invalid_observation', errors: ['observation must be an object'] };
  const forbidden = findForbiddenContent(obs);
  if (forbidden.length) return { ok: false, code: 'forbidden_content', errors: [`forbidden content at ${forbidden.slice(0, 3).join(', ')}`] };
  for (const k of Object.keys(obs)) if (!OBS_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  if (obs.schemaVersion !== undefined && obs.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(obs.observationId)) errors.push('observationId must be an opaque id');
  const site = Array.isArray(sites) ? sites.find((s) => s.siteId === obs.siteId) : null;
  if (!site) errors.push('siteId unknown');
  const t = parseIsoUtc(obs.capturedAt);
  if (t === null) errors.push('capturedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('capturedAt is in the future');
  else if (nowMs - t > policy.maxObservationAgeDays * 86400000) errors.push('observation is too old to submit');
  let camera = null;
  if (site) {
    camera = (site.cameras || []).find((c) => c.cameraId === obs.cameraId) || null;
    if (!camera) errors.push('cameraId not registered for site');
    else if (t !== null && (t < Date.parse(camera.authorizedFrom) || t > Date.parse(camera.authorizedUntil))) return { ok: false, code: 'camera_not_authorized', errors: ['camera was not authorized at capture time'] };
  }
  if (obs.note !== undefined) { const n = sanitizeNote(obs.note); if (!n.ok) errors.push(n.error); }
  if (obs.manualMode !== undefined && typeof obs.manualMode !== 'boolean') errors.push('manualMode must be a boolean');
  if (obs.manualMode === true) { if (obs.photo !== undefined) errors.push('manual mode carries no photo'); }
  else if (!obs.photo || typeof obs.photo !== 'object') errors.push('photo required, or use manual mode');
  else {
    const p = obs.photo;
    for (const k of Object.keys(p)) if (!PHOTO_KEYS.has(k)) errors.push(`photo: unknown field ${k}`);
    if (!HEX64_RE.test(p.sha256 || '')) errors.push('photo.sha256 must be 64 hex characters');
    if (typeof p.personDetectedBeforeMask !== 'boolean') errors.push('photo.personDetectedBeforeMask required');
    const pr = p.privacy;
    if (!pr || typeof pr !== 'object') errors.push('photo.privacy attestation required');
    else {
      for (const k of Object.keys(pr)) if (!PRIVACY_KEYS.has(k)) errors.push(`photo: unknown privacy field ${k}`);
      if (pr.facesMasked !== true || pr.personsMasked !== true || pr.platesMasked !== true) errors.push('photo: faces, people and number plates must be masked before upload');
      if (typeof pr.maskVersion !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(pr.maskVersion)) errors.push('photo.privacy.maskVersion invalid');
    }
  }
  return errors.length ? { ok: false, code: 'invalid_observation', errors } : { ok: true, errors: [], camera };
}

// ---- 3. model contract and per-observation estimate ----------------------------------------------------------------

/** Output contract: `{ modelVersion, milestones: [{ milestoneId, fraction, score }] }`, fraction and score in 0..1. */
export function validateModelOutput(o, plan) {
  if (!o || typeof o !== 'object') return 'output must be an object';
  if (typeof o.modelVersion !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(o.modelVersion)) return 'modelVersion invalid';
  if (!Array.isArray(o.milestones) || o.milestones.length > plan.milestones.length) return 'milestones must be an array no longer than the plan';
  const seen = new Set();
  for (const m of o.milestones) {
    if (!m || !plan.milestones.some((p) => p.id === m.milestoneId) || seen.has(m.milestoneId)) return 'milestoneId unknown or repeated';
    seen.add(m.milestoneId);
    if (!Number.isFinite(m.fraction) || m.fraction < 0 || m.fraction > 1) return 'fraction must be within 0..1';
    if (!Number.isFinite(m.score) || m.score < 0 || m.score > 1) return 'score must be within 0..1';
  }
  return null;
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * Per-milestone fractions with intervals, then a weighted overall estimate. Half-width is
 * `baseHalfWidth + (1 - confidence) * uncertaintyScale + drift * driftScale + softQualityPenalty * softFlags`.
 * A milestone whose calibrated confidence is below the review threshold is left unknown; unknown
 * milestones widen the overall interval to the full range for their weight. Never throws.
 */
export function estimateObservation({ inference, calibrationSteps, plan, drift = 0, softFlags = [], policy = DEFAULT_POLICY }) {
  const base = { advisory: true, limitations: MODEL_LIMITATIONS.slice(), contractVersion: MODEL_CONTRACT_VERSION, paymentDecision: PAYMENT_DECISION };
  if (!inference || !inference.ok) return { ...base, mode: 'manual_fallback', modelVersion: null, reason: (inference && inference.fallbackReason) || 'inference_not_configured', milestones: [], overall: null, flags: [] };
  const byId = new Map(inference.output.milestones.map((m) => [m.milestoneId, m]));
  const penalty = (drift || 0) * policy.driftScale + softFlags.length * policy.softQualityPenalty;
  const milestones = []; let known = 0; let mid = 0; let low = 0; let high = 0;
  for (const pm of plan.milestones) {
    const m = byId.get(pm.id);
    const c = m ? calibrateScore(calibrationSteps, m.score) : null;
    const band = c === null ? (m ? 'uncalibrated' : 'missing') : c >= policy.thresholds.suggestMin ? 'high' : c >= policy.thresholds.reviewMin ? 'medium' : 'low';
    if (!m || c === null || band === 'low') { milestones.push({ milestoneId: pm.id, fraction: null, low: null, high: null, confidence: c, band }); high += pm.weight; continue; }
    const hw = policy.baseHalfWidth + (1 - c) * policy.uncertaintyScale + penalty;
    const lo = clamp01(m.fraction - hw); const hi = clamp01(m.fraction + hw);
    milestones.push({ milestoneId: pm.id, fraction: r4(m.fraction), low: r4(lo), high: r4(hi), confidence: c, band, halfWidth: r4(hw) });
    known += pm.weight; mid += pm.weight * m.fraction; low += pm.weight * lo; high += pm.weight * hi;
  }
  const complete = milestones.every((m) => m.fraction !== null);
  const flags = [];
  for (const pm of plan.milestones) {
    const dep = milestones.find((m) => m.milestoneId === pm.id);
    for (const req of pm.requires || []) {
      const pre = milestones.find((m) => m.milestoneId === req);
      if (dep.fraction !== null && pre && pre.fraction !== null && dep.fraction > policy.sequenceMaxDependent && pre.fraction < policy.sequenceMinPrereq) flags.push(`sequence_inconsistent:${pm.id}_after_${req}`);
    }
  }
  return {
    ...base, mode: 'model_assisted', modelVersion: inference.output.modelVersion, reason: null, milestones, flags,
    overall: { complete, knownWeight: r4(known), estimate: complete ? r4(mid) : null, low: r4(low), high: r4(Math.min(1, high)) },
  };
}

// ---- 4. time series and schedule comparison ----------------------------------------------------------------------------

/** Weighted isotonic (non-decreasing) regression by pool-adjacent-violators. */
export function isotonicIncreasing(values, weights) {
  const blocks = [];
  values.forEach((v, i) => {
    blocks.push({ sum: v * weights[i], w: weights[i], n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].w > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].w) {
      const b = blocks.pop(); const a = blocks.pop();
      blocks.push({ sum: a.sum + b.sum, w: a.w + b.w, n: a.n + b.n });
    }
  });
  const out = [];
  for (const b of blocks) for (let i = 0; i < b.n; i += 1) out.push(b.sum / b.w);
  return out;
}

/**
 * Progress series from observations `{ observationId, capturedAt, estimate, low, high }` (only
 * complete estimates). Smoothing is monotone because built work does not un-build. A raw drop below
 * the running maximum by more than `regressionTolerance`, or a gain faster than `maxDailyGain`, is
 * flagged for a reviewer rather than corrected silently.
 */
export function buildProgressSeries(points, policy = DEFAULT_POLICY) {
  const list = points.filter((p) => Number.isFinite(p.estimate)).sort((a, b) => (a.capturedAt < b.capturedAt ? -1 : a.capturedAt > b.capturedAt ? 1 : a.observationId < b.observationId ? -1 : 1));
  if (!list.length) return [];
  const smoothed = isotonicIncreasing(list.map((p) => p.estimate), list.map((p) => 1 / (Math.max(0.01, (p.high - p.low) / 2) ** 2)));
  let runMax = -1;
  return list.map((p, i) => {
    const flags = [];
    if (runMax >= 0 && p.estimate < runMax - policy.regressionTolerance) flags.push('regression_needs_review');
    if (i > 0) {
      const days = (Date.parse(p.capturedAt) - Date.parse(list[i - 1].capturedAt)) / 86400000;
      if (days > 0 && (p.estimate - list[i - 1].estimate) / days > policy.maxDailyGain) flags.push('implausible_jump_needs_review');
      else if (days <= 0 && Math.abs(p.estimate - list[i - 1].estimate) > policy.regressionTolerance) flags.push('same_time_disagreement');
    }
    runMax = Math.max(runMax, p.estimate);
    return { observationId: p.observationId, capturedAt: p.capturedAt, raw: r4(p.estimate), low: r4(p.low), high: r4(p.high), smoothed: r4(smoothed[i]), flags };
  });
}

/** Planned completion fraction at a time: each milestone ramps linearly from plannedStart to plannedEnd. */
export function plannedFractionAt(plan, atMs) {
  let f = 0;
  for (const m of plan.milestones) {
    const s = Date.parse(m.plannedStart); const e = Date.parse(m.plannedEnd);
    f += m.weight * clamp01((atMs - s) / (e - s));
  }
  return r4(f);
}

/**
 * Compare a visual estimate with the plan. The wording is visual only. `consistent_with_plan` means
 * the planned value lies inside the uncertainty interval. This is not a delay finding and not a basis
 * for a penalty or a payment.
 */
export function compareToSchedule(point, plan) {
  const planned = plannedFractionAt(plan, Date.parse(point.capturedAt));
  const status = planned >= point.low - 1e-9 && planned <= point.high + 1e-9 ? 'consistent_with_plan' : point.high < planned ? 'visually_behind_plan' : 'visually_ahead_of_plan';
  return { planned, estimate: point.smoothed ?? point.raw, low: point.low, high: point.high, difference: r4((point.smoothed ?? point.raw) - planned), status, advisory: true, paymentDecision: PAYMENT_DECISION };
}

// ---- 5. duplicates and before/after --------------------------------------------------------------------------------------

/** Group observations from one camera taken within the window (and exact photo hash repeats). The earliest is the representative. */
export function clusterObservations(list, policy = DEFAULT_POLICY) {
  const items = [...list].sort((a, b) => (a.capturedAt < b.capturedAt ? -1 : a.capturedAt > b.capturedAt ? 1 : a.observationId < b.observationId ? -1 : 1));
  const win = policy.duplicateWindowMinutes * 60000; const clusters = [];
  for (const o of items) {
    const hit = clusters.find((c) => c.siteId === o.siteId && c.cameraId === o.cameraId
      && (c.members.some((m) => m.photoSha256 && m.photoSha256 === o.photoSha256) || Math.abs(Date.parse(o.capturedAt) - Date.parse(c.members[c.members.length - 1].capturedAt)) <= win));
    if (hit) hit.members.push(o); else clusters.push({ siteId: o.siteId, cameraId: o.cameraId, representativeId: o.observationId, members: [o] });
  }
  return clusters.map((c) => ({ representativeId: c.representativeId, siteId: c.siteId, cameraId: c.cameraId, observationIds: c.members.map((m) => m.observationId), size: c.members.length }));
}

/** Per-milestone change between two estimates. `significant` means the two intervals do not overlap. Advisory. */
export function compareEstimates(before, after) {
  if (!before || !after || !Array.isArray(before.milestones) || !Array.isArray(after.milestones)) return { ok: false, problems: ['both estimates required'] };
  const problems = [];
  if (before.cameraId !== after.cameraId) problems.push('different_camera');
  if (!(Date.parse(after.capturedAt) > Date.parse(before.capturedAt))) problems.push('after_not_later_than_before');
  const changes = after.milestones.map((a) => {
    const b = before.milestones.find((m) => m.milestoneId === a.milestoneId);
    if (!b || b.fraction === null || a.fraction === null) return { milestoneId: a.milestoneId, change: null, significant: null, reason: 'unknown_in_one_estimate' };
    return { milestoneId: a.milestoneId, change: r4(a.fraction - b.fraction), significant: a.low > b.high || a.high < b.low };
  });
  return { ok: problems.length === 0, problems, changes, comparableView: before.cameraId === after.cameraId, advisory: true, paymentDecision: PAYMENT_DECISION };
}

// ---- 7. estimator evaluation ---------------------------------------------------------------------------------------------------

export const EVALUATION_DIMENSIONS = Object.freeze(['weather', 'lighting', 'device', 'angle']);

function blockStats(list, minGroupSize) {
  if (list.length < minGroupSize) return { n: list.length, insufficientData: true };
  const err = list.map((s) => s.estimate - s.truth);
  const covered = list.filter((s) => s.low <= s.truth && s.truth <= s.high).length;
  return { n: list.length, mae: r4(err.reduce((a, e) => a + Math.abs(e), 0) / list.length), bias: r4(err.reduce((a, e) => a + e, 0) / list.length), intervalCoverage: r4(covered / list.length) };
}

/**
 * Evaluate estimates against engineer-measured truth. Samples: `{ truth, estimate, low, high, weather,
 * lighting, device, angle }` (fractions 0..1). Reports mean absolute error, bias and interval coverage
 * overall and per group, flags thin groups, error gaps and under-coverage, and recommends `ok`,
 * `limited` or `block`.
 */
export function evaluateEstimator(samples, { minGroupSize = 20, maxMaeGap = 0.03, maxMae = 0.1, targetCoverage = 0.8 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('samples required');
  for (const s of samples) for (const k of ['truth', 'estimate', 'low', 'high']) if (!Number.isFinite(s[k]) || s[k] < 0 || s[k] > 1) throw new Error(`sample ${k} must be within 0..1`);
  const overall = blockStats(samples, minGroupSize);
  const dimensions = {}; const gaps = [];
  for (const dim of EVALUATION_DIMENSIONS) {
    dimensions[dim] = {};
    for (const g of [...new Set(samples.map((s) => s[dim] ?? 'unknown'))].sort()) {
      const st = blockStats(samples.filter((s) => (s[dim] ?? 'unknown') === g), minGroupSize);
      dimensions[dim][g] = st;
      if (st.insufficientData) gaps.push({ dimension: dim, group: g, issue: 'insufficient_data', n: st.n });
      else {
        if (!overall.insufficientData && st.mae - overall.mae > maxMaeGap) gaps.push({ dimension: dim, group: g, issue: 'error_gap', mae: st.mae, overall: overall.mae });
        if (st.intervalCoverage < targetCoverage) gaps.push({ dimension: dim, group: g, issue: 'under_coverage', intervalCoverage: st.intervalCoverage });
      }
    }
  }
  const release = overall.insufficientData || overall.mae > maxMae || overall.intervalCoverage < targetCoverage ? 'block' : gaps.length ? 'limited' : 'ok';
  return { overall, dimensions, gaps, releaseRecommendation: release, syntheticOnlyWarning: 'Results describe the supplied samples only. Validate on real, authorized, privacy-masked site images with engineer measurements before use.' };
}

// ---- messages ----------------------------------------------------------------------------------------------------------------------------

export const MESSAGES = Object.freeze({
  'result.estimate': 'Visible progress is about {percent} percent, within a range of {low} to {high} percent. This is a visual estimate and it can be wrong.',
  'result.incomplete': 'Not every milestone could be read from this picture. The overall range is wide ({low} to {high} percent).',
  'result.manual': 'No automatic estimate is available ({reason}). A reviewer will record the progress by hand.',
  'result.payment': 'This estimate is not a basis for payment. An engineer must measure and a second person must approve.',
  'privacy.capture': 'Photograph the structure, not people. Faces and number plates are hidden on your device.',
});
export const messageCatalog = createMessageCatalog(MESSAGES);

const pct = (x) => Math.round(x * 100);

/** Plain-text summary for a screen-reader live region. */
export function describeEstimate(est, { locale = 'en', catalog = messageCatalog } = {}) {
  const o = est.overall;
  let headline;
  if (est.mode !== 'model_assisted' || !o) headline = catalog.t(locale, 'result.manual', { reason: est.reason || 'unavailable' });
  else if (o.complete) headline = catalog.t(locale, 'result.estimate', { percent: pct(o.estimate), low: pct(o.low), high: pct(o.high) });
  else headline = catalog.t(locale, 'result.incomplete', { low: pct(o.low), high: pct(o.high) });
  return { headline, details: [catalog.t(locale, 'result.payment'), ...MODEL_LIMITATIONS], flags: est.flags || [] };
}

// ---- 6. service -------------------------------------------------------------------------------------------------------------------------------

export function createProgressService({
  sites, inferFn = null, calibrationSteps = null, policy = DEFAULT_POLICY, permissions = ROLE_PERMISSIONS,
  now = () => new Date().toISOString(), nowMs = () => Date.now(),
} = {}) {
  for (const s of sites || []) { const v = validatePlan(s.plan); if (!v.ok) throw new Error(`invalid plan for ${s.siteId}: ${v.errors[0]}`); }
  const audit = createAuditLog({ now });
  const observations = new Map(); const measurements = new Map(); const tombstones = []; let mCounter = 0;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const can = (actor, a) => !!actor && isOpaqueId(actor.id) && (permissions[actor.role] || []).includes(a);
  const deny = (actor, action, subjectId) => {
    audit.append('access.denied', { actorId: actor && isOpaqueId(actor.id) ? actor.id : 'unknown', actorRole: (actor && actor.role) || 'none', subjectId: subjectId ?? null, data: { action } });
    return { ok: false, code: 'forbidden' };
  };
  const siteOf = (id) => sites.find((s) => s.siteId === id);
  const queue = createReviewQueue({
    audit, permissions, now,
    validateDecision: ({ item, actor }) => {
      const o = observations.get(item.id);
      return o && o.uploaderId === actor.id ? 'reviewer must differ from the uploader' : null;
    },
  });
  const validFractions = (site, list) => Array.isArray(list) && list.length > 0 && new Set(list.map((m) => m && m.milestoneId)).size === list.length
    && list.every((m) => m && site.plan.milestones.some((p) => p.id === m.milestoneId) && Number.isFinite(m.fraction) && m.fraction >= 0 && m.fraction <= 1);
  const overallOf = (site, o) => {
    if (o.reviewed) {
      const w = (id) => site.plan.milestones.find((p) => p.id === id).weight;
      const full = site.plan.milestones.every((p) => o.reviewed.milestones.some((m) => m.milestoneId === p.id));
      if (!full) return null;
      const est = o.reviewed.milestones.reduce((a, m) => a + w(m.milestoneId) * m.fraction, 0);
      return { estimate: r4(est), low: r4(Math.max(0, est - policy.baseHalfWidth)), high: r4(Math.min(1, est + policy.baseHalfWidth)) };
    }
    const ov = o.estimate.overall;
    return ov && ov.complete ? { estimate: ov.estimate, low: ov.low, high: ov.high } : null;
  };

  async function submit(actor, obs) {
    if (!can(actor, 'submit')) return deny(actor, 'submit', obs && isOpaqueId(obs.observationId) ? obs.observationId : null);
    const v = validateObservation(obs, { sites, nowMs: nowMs(), policy });
    if (!v.ok) {
      audit.append('observation.rejected', { actorId: actor.id, actorRole: actor.role, data: { code: v.code, errorCount: v.errors.length } });
      return { ok: false, code: v.code, errors: v.errors };
    }
    const site = siteOf(obs.siteId);
    if (Array.isArray(site.uploaderIds) && !site.uploaderIds.includes(actor.id)) return deny(actor, 'submit_site', obs.siteId);
    const hash = sha256Hex(stableStringify(obs));
    const existing = observations.get(obs.observationId);
    if (existing) return existing.contentHash === hash ? { ok: true, duplicate: true, observation: copy(existing) } : { ok: false, code: 'conflict', existingHash: existing.contentHash, incomingHash: hash };
    const photoSha = obs.manualMode ? null : obs.photo.sha256;
    if (photoSha) {
      const dup = [...observations.values()].find((o) => o.photoSha256 === photoSha);
      if (dup) return { ok: false, code: 'duplicate_photo', duplicateOf: dup.observationId };
    }
    let drift = null; let quality = null;
    if (!obs.manualMode) {
      drift = viewDrift(v.camera.viewSignature, obs.photo.viewSignature);
      quality = assessCapture(obs.photo, drift, policy);
      if (!quality.ok) {
        audit.append('observation.retake_required', { actorId: actor.id, actorRole: actor.role, subjectId: obs.observationId, data: { reasons: quality.reasons } });
        return { ok: false, code: 'retake_required', reasons: quality.reasons, guidance: quality.guidance };
      }
    }
    let estimate;
    if (obs.manualMode) estimate = estimateObservation({ inference: { ok: false, fallbackReason: 'manual_mode' }, plan: site.plan, policy });
    else {
      const inference = await runInferenceSafely(inferFn, { siteId: obs.siteId, cameraId: obs.cameraId, imageSha256: photoSha, milestoneIds: site.plan.milestones.map((m) => m.id) }, { validateOutput: (o) => validateModelOutput(o, site.plan) });
      if (!inference.ok) audit.append('inference.fallback', { subjectId: obs.observationId, data: { reason: inference.fallbackReason } });
      estimate = estimateObservation({ inference, calibrationSteps, plan: site.plan, drift, softFlags: quality.softFlags, policy });
      estimate.softFlags = quality.softFlags;
    }
    const nearDup = clusterObservations([...observations.values(), { observationId: obs.observationId, siteId: obs.siteId, cameraId: obs.cameraId, capturedAt: obs.capturedAt, photoSha256: photoSha }].map((o) => ({ observationId: o.observationId, siteId: o.siteId, cameraId: o.cameraId, capturedAt: o.capturedAt, photoSha256: o.photoSha256 || null }))
      , policy).find((c) => c.observationIds.includes(obs.observationId));
    const rec = {
      observationId: obs.observationId, siteId: obs.siteId, projectId: site.projectId ?? null, cameraId: obs.cameraId, capturedAt: obs.capturedAt, submittedAt: now(),
      uploaderId: actor.id, manualMode: obs.manualMode === true, photoSha256: photoSha, viewDrift: drift, personDetectedBeforeMask: obs.manualMode ? null : obs.photo.personDetectedBeforeMask,
      reviewerMustConfirmNoPeople: !obs.manualMode, note: obs.note ? sanitizeNote(obs.note).value : '', estimate, planId: site.plan.planId, planVersion: site.plan.version,
      nearDuplicateOf: nearDup && nearDup.representativeId !== obs.observationId ? nearDup.representativeId : null,
      status: 'submitted', reviewed: null, contentHash: hash, schemaVersion: SCHEMA_VERSION, paymentDecision: PAYMENT_DECISION,
    };
    observations.set(rec.observationId, rec);
    queue.enqueue({ id: rec.observationId, subjectId: rec.observationId, priority: 0, suggestion: { mode: estimate.mode, flags: estimate.flags }, reason: estimate.mode === 'manual_fallback' ? 'manual_values_needed' : 'review_required' });
    audit.append('observation.submitted', { actorId: actor.id, actorRole: actor.role, subjectId: rec.observationId, data: { siteId: rec.siteId, mode: estimate.mode, modelVersion: estimate.modelVersion, viewDrift: drift } });
    return { ok: true, duplicate: false, observation: copy(rec), description: describeEstimate(estimate) };
  }

  return {
    audit,
    submit,
    get(actor, id) {
      const o = observations.get(id);
      if (!o) return can(actor, 'view_all') || can(actor, 'view_own') ? { ok: false, code: 'not_found' } : deny(actor, 'view', id);
      if (can(actor, 'view_all') || (can(actor, 'view_own') && o.uploaderId === actor.id)) return { ok: true, observation: copy(o) };
      return deny(actor, 'view', id);
    },
    reviewQueue(actor) {
      if (!can(actor, 'list')) return deny(actor, 'list', null);
      return { ok: true, items: [...observations.values()].filter((o) => o.status === 'submitted').sort((a, b) => (a.capturedAt < b.capturedAt ? -1 : 1)).map((o) => ({ observationId: o.observationId, siteId: o.siteId, mode: o.estimate.mode, flags: o.estimate.flags, nearDuplicateOf: o.nearDuplicateOf })) };
    },
    /**
     * A reviewer accepts the model values, supplies corrected values (also used in manual mode), or
     * dismisses the observation (`values: null`). Overrides are recorded next to the model values.
     */
    review(actor, id, values, { note = '' } = {}) {
      if (!can(actor, 'decide')) return deny(actor, 'review', id);
      const o = observations.get(id); if (!o) return { ok: false, code: 'not_found' };
      if (o.status !== 'submitted') return { ok: false, code: 'bad_state' };
      if (o.uploaderId === actor.id) { audit.append('review.self_review_blocked', { actorId: actor.id, actorRole: actor.role, subjectId: id }); return { ok: false, code: 'self_review_not_allowed' }; }
      const site = siteOf(o.siteId); const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      const dismiss = values === null;
      const accept = values === undefined;
      if (accept && o.estimate.mode !== 'model_assisted') return { ok: false, code: 'values_required' };
      if (!dismiss && !accept && !validFractions(site, values)) return { ok: false, code: 'invalid_values' };
      const item = queue.get(id);
      if (item && item.status === 'pending') { const c = queue.claim(actor, id); if (!c.ok) return c; }
      const decision = dismiss ? 'dismissed' : accept ? 'confirmed' : 'corrected';
      const d = queue.decide(actor, id, { decision, finalLabel: decision === 'corrected' ? 'reviewer_values' : null, note: n.value });
      if (!d.ok) return d;
      if (dismiss) o.status = 'dismissed';
      else {
        const final = accept ? o.estimate.milestones.filter((m) => m.fraction !== null).map((m) => ({ milestoneId: m.milestoneId, fraction: m.fraction })) : values.map((m) => ({ milestoneId: m.milestoneId, fraction: r4(m.fraction) }));
        o.reviewed = { by: actor.id, at: now(), milestones: final, overrides: final.map((f) => ({ milestoneId: f.milestoneId, model: (o.estimate.milestones.find((m) => m.milestoneId === f.milestoneId) || {}).fraction ?? null, reviewer: f.fraction })).filter((x) => x.model !== x.reviewer), note: n.value };
        o.status = 'reviewed';
      }
      return { ok: true, observation: copy(o) };
    },
    appeal(actor, id, reason) {
      if (!can(actor, 'appeal')) return deny(actor, 'appeal', id);
      const o = observations.get(id); if (!o) return { ok: false, code: 'not_found' };
      const r = queue.appeal(actor, id, { reason });
      if (r.ok) o.status = 'appealed';
      return r.ok ? { ok: true, observation: copy(o) } : r;
    },
    resolveAppeal(actor, id, { outcome, values = null, note = '' }) {
      if (!can(actor, 'resolve_appeal')) return deny(actor, 'resolve_appeal', id);
      const o = observations.get(id); if (!o) return { ok: false, code: 'not_found' };
      if (outcome === 'upheld' && !validFractions(siteOf(o.siteId), values)) return { ok: false, code: 'invalid_values' };
      const r = queue.resolveAppeal(actor, id, { outcome, finalLabel: outcome === 'upheld' ? 'reviewer_values' : null, note });
      if (!r.ok) return r;
      if (outcome === 'upheld') { o.reviewed = { by: actor.id, at: now(), milestones: values.map((m) => ({ milestoneId: m.milestoneId, fraction: r4(m.fraction) })), overrides: [], note: sanitizeNote(note).value, viaAppeal: true }; o.status = 'reviewed'; } else o.status = o.reviewed ? 'reviewed' : 'dismissed';
      return { ok: true, observation: copy(o) };
    },
    /** An engineer records a measured fraction for a milestone. It does not release payment. */
    recordMeasurement(actor, { siteId, milestoneId, measuredFraction, method, measuredAt, note = '' }) {
      if (!can(actor, 'measure')) return deny(actor, 'measure', siteId ?? null);
      const site = siteOf(siteId);
      if (!site || !site.plan.milestones.some((m) => m.id === milestoneId)) return { ok: false, code: 'unknown_milestone' };
      if (!Number.isFinite(measuredFraction) || measuredFraction < 0 || measuredFraction > 1) return { ok: false, code: 'invalid_fraction' };
      if (!['quantity_survey', 'site_inspection'].includes(method)) return { ok: false, code: 'invalid_method' };
      const t = parseIsoUtc(measuredAt); if (t === null || t > nowMs() + 300000) return { ok: false, code: 'invalid_time' };
      const n = sanitizeNote(note); if (!n.ok) return { ok: false, code: 'invalid_note' };
      mCounter += 1;
      const m = { id: `meas-${String(mCounter).padStart(5, '0')}`, siteId, milestoneId, measuredFraction: r4(measuredFraction), method, measuredAt, measuredBy: actor.id, recordedAt: now(), note: n.value, status: 'recorded', approvedBy: null, paymentDecision: PAYMENT_DECISION };
      measurements.set(m.id, m);
      audit.append('measurement.recorded', { actorId: actor.id, actorRole: actor.role, subjectId: m.id, data: { siteId, milestoneId, method } });
      return { ok: true, measurement: copy(m) };
    },
    /** A different person approves a measurement. Approval records a fact; it is not a payment instruction. */
    approveMeasurement(actor, id) {
      if (!can(actor, 'approve_measurement')) return deny(actor, 'approve_measurement', id);
      const m = measurements.get(id); if (!m) return { ok: false, code: 'not_found' };
      if (m.status !== 'recorded') return { ok: false, code: 'bad_state' };
      if (m.measuredBy === actor.id) return { ok: false, code: 'four_eyes_required' };
      m.status = 'approved'; m.approvedBy = actor.id; m.approvedAt = now();
      audit.append('measurement.approved', { actorId: actor.id, actorRole: actor.role, subjectId: id, data: { siteId: m.siteId, milestoneId: m.milestoneId } });
      return { ok: true, measurement: copy(m) };
    },
    /**
     * Visible progress for a site. Only reviewed observations are used unless `includeUnreviewed` is set.
     * Near-duplicates are skipped. Each point shows its flags; `paymentSupport` states what is still needed.
     */
    progressReport(actor, siteId, { includeUnreviewed = false } = {}) {
      if (!can(actor, 'view_report')) return deny(actor, 'view_report', siteId);
      const site = siteOf(siteId); if (!site) return { ok: false, code: 'not_found' };
      const used = [...observations.values()].filter((o) => o.siteId === siteId && !o.nearDuplicateOf && (o.status === 'reviewed' || (includeUnreviewed && o.status === 'submitted')));
      const pts = used.map((o) => { const ov = overallOf(site, o); return ov ? { observationId: o.observationId, capturedAt: o.capturedAt, estimate: ov.estimate, low: ov.low, high: ov.high } : null; }).filter(Boolean);
      const series = buildProgressSeries(pts, policy);
      const latest = series.length ? series[series.length - 1] : null;
      const approved = [...measurements.values()].filter((m) => m.siteId === siteId && m.status === 'approved');
      return {
        ok: true, siteId, series, latest, includesUnreviewed: includeUnreviewed,
        schedule: latest ? compareToSchedule(latest, site.plan) : null,
        approvedMeasurements: approved.map((m) => ({ id: m.id, milestoneId: m.milestoneId, measuredFraction: m.measuredFraction, method: m.method, measuredAt: m.measuredAt })),
        paymentSupport: { paymentDecision: PAYMENT_DECISION, automatedDecision: false, requiresEngineerMeasurement: true, requiresSecondPersonApproval: true, text: messageCatalog.t('en', 'result.payment') },
        limitations: MODEL_LIMITATIONS.slice(),
      };
    },
    /** Before/after comparison of two observations from the same camera. */
    beforeAfter(actor, beforeId, afterId) {
      if (!can(actor, 'view_report')) return deny(actor, 'before_after', null);
      const a = observations.get(beforeId); const b = observations.get(afterId);
      if (!a || !b || a.siteId !== b.siteId) return { ok: false, code: 'not_found' };
      const shape = (o) => ({ cameraId: o.cameraId, capturedAt: o.capturedAt, milestones: o.reviewed ? o.reviewed.milestones.map((m) => ({ milestoneId: m.milestoneId, fraction: m.fraction, low: Math.max(0, m.fraction - policy.baseHalfWidth), high: Math.min(1, m.fraction + policy.baseHalfWidth) })) : o.estimate.milestones });
      return compareEstimates(shape(a), shape(b));
    },
    /** Pairs of (estimate, engineer measurement) for the evaluation and calibration loop. */
    evaluationPairs(actor, siteId) {
      if (!can(actor, 'view_all')) return deny(actor, 'evaluation_pairs', siteId);
      const out = [];
      for (const m of measurements.values()) {
        if (m.siteId !== siteId || m.status !== 'approved') continue;
        const near = [...observations.values()].filter((o) => o.siteId === siteId && o.estimate.mode === 'model_assisted')
          .map((o) => ({ o, d: Math.abs(Date.parse(o.capturedAt) - Date.parse(m.measuredAt)) })).sort((x, y) => x.d - y.d)[0];
        const ms = near && near.o.estimate.milestones.find((x) => x.milestoneId === m.milestoneId);
        if (ms && ms.fraction !== null) out.push({ truth: m.measuredFraction, estimate: ms.fraction, low: ms.low, high: ms.high, observationId: near.o.observationId, measurementId: m.id, gapHours: Math.round(near.d / 360000) / 10 });
      }
      return { ok: true, pairs: out };
    },
    purgeExpired(actor) {
      if (!can(actor, 'run_retention')) return deny(actor, 'run_retention', null);
      const records = [...observations.values()].filter((o) => ['reviewed', 'dismissed'].includes(o.status)).map((o) => ({ id: o.observationId, class: 'observation', createdAt: o.submittedAt, legalHold: false, hash: o.contentHash }));
      const { tombstones: t } = applyRetention(records, nowMs(), policy.retentionDays);
      for (const x of t) { observations.delete(x.id); tombstones.push(x); }
      audit.append('retention.purged', { actorId: actor.id, actorRole: actor.role, data: { purged: t.length } });
      return { ok: true, purged: t.length, tombstones: t.map(copy) };
    },
    auditView(actor) {
      if (!can(actor, 'view_audit')) return deny(actor, 'view_audit', null);
      return { ok: true, entries: audit.entries(), verify: audit.verify() };
    },
  };
}
