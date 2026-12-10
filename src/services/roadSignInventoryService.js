/**
 * Road-sign readability and missing-sign inventory (#2730).
 *
 * A pure, dependency-free core for an inspection mode: it takes sign detections
 * (from a replaceable detector), scores readability and occlusion deterministically,
 * matches detections to a geospatial sign inventory, flags signs that are likely
 * missing, damaged or hard to read, and ranks them for HUMAN inspection. It has no
 * storage, network or UI of its own; the manual inspection workflow
 * (roadSignInspectionWorkflowService.js, #2750) builds on it.
 *
 * Layers (kept separate on purpose):
 *   1. Detection validation and privacy gate   validateDetection
 *   2. Readability scoring (deterministic)     scoreReadability
 *   3. Crop minimisation plan                  planCrop
 *   4. Geospatial inventory matching           matchDetection
 *   5. Missing-sign inference over a survey    findMissingSigns
 *   6. Rules-based inspection priority         prioritiseFinding
 *   7. Human approval to inspection task       buildInspectionTask
 *   8. Review queue, audit, evaluation         shared helpers below
 *
 * Safety and privacy rules enforced in code:
 *   - Only taxonomy sign classes are accepted. Any person, face, vehicle or plate
 *     class is rejected and never recorded (`prohibited_class`).
 *   - Only a tight crop of the sign is ever kept, never a full frame, and only when
 *     a human needs it.
 *   - "Missing" is a hint for inspection, never a conclusion. Nothing is enforced,
 *     fined or removed from the inventory without a human decision.
 *   - Model confidence changes only whether a finding is shown, never its priority.
 *
 * Weights, thresholds and zone names are PLACEHOLDERS for tests; a road authority
 * must set them and check them against its own sign standards.
 */

export const MODEL_VERSION_NONE = 'none';
export const RULES_VERSION = 'road-sign-rules-1.0.0';
export const SCHEMA_VERSION = 1;

/** Generic sign taxonomy for tests. A real taxonomy follows the national sign code. */
export const SIGN_CLASSES = Object.freeze([
  'stop',
  'give_way',
  'speed_limit',
  'school_zone',
  'pedestrian_crossing',
  'no_entry',
  'warning_generic',
  'direction_info',
]);

export const PROHIBITED_CLASSES = Object.freeze(['person', 'face', 'pedestrian', 'vehicle', 'license_plate', 'number_plate', 'plate']);

export const ZONES = Object.freeze(['school_zone', 'intersection', 'high_risk', 'standard']);

export const DEFAULT_POLICY = Object.freeze({
  acceptConfidence: 0.8,
  reviewConfidence: 0.5,
  readabilityBands: Object.freeze({ readable: 0.75, degraded: 0.5, poor: 0.25 }),
  weights: Object.freeze({ occlusion: 0.4, contrast: 0.25, blur: 0.15, tilt: 0.1, size: 0.1 }),
  blurFullScore: 300,
  minSignHeightFraction: 0.04,
  maxCropAreaFraction: 0.35,
  cropPaddingFraction: 0.1,
  cropRetentionDays: 30,
  matchRadiusM: 20,
  maxMatchRadiusM: 60,
  headingToleranceDeg: 45,
  ambiguityMargin: 0.1,
  coverageRadiusM: 40,
  coverageHalfAngleDeg: 60,
  minCoveringFrames: 2,
  minGoodQualityFrameFraction: 0.5,
  zoneWeight: Object.freeze({ school_zone: 40, intersection: 30, high_risk: 30, standard: 10 }),
  classWeight: Object.freeze({ stop: 30, give_way: 28, school_zone: 30, pedestrian_crossing: 25, no_entry: 20, speed_limit: 15, warning_generic: 12, direction_info: 5 }),
  findingWeight: Object.freeze({ likely_missing: 30, unreadable: 25, poor: 15, degraded: 5, readable: 0 }),
  overdueInspectionDays: 365,
  overdueBonus: 10,
  bands: Object.freeze({ P1: 80, P2: 60, P3: 35 }),
});


/* ------------------------------------------------------------------ shared helpers */

export class RoadSignError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RoadSignError';
    this.code = code;
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const MS_MIN = 60000;

function fail(code, message) {
  throw new RoadSignError(code, message);
}

function isFiniteNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function toMs(value, field) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid_time', `${field} must be a valid time`);
  return ms;
}

function checkId(value, field) {
  if (typeof value !== 'string' || !ID_RE.test(value)) fail('invalid_id', `${field} must match ${ID_RE}`);
  return value;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

/** Non-cryptographic 53-bit hash (cyrb53). Tamper-evidence for tests; use a real signature in production. */
export function stableHash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/* ------------------------------------------------------------------ audit log */

const PII_KEY_RE = /(name|email|phone|mobile|address|aadhaar|image|photo|face|plate|token|password|secret|gps|lat|lng|lon|text|body|crop)/i;

/** Hash-chained append-only audit log. Detail keys that look personal are dropped. */
export function createAuditLog(options = {}) {
  const events = [];
  const sign = options.sign || ((s) => stableHash(s));
  function sanitize(detail) {
    const clean = {};
    for (const [k, v] of Object.entries(detail || {})) {
      if (PII_KEY_RE.test(k)) continue;
      if (typeof v === 'string') clean[k] = v.slice(0, 200);
      else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
    }
    return clean;
  }
  return {
    append(type, actorId, subjectId, detail, at) {
      if (typeof type !== 'string' || !/^[a-z_.]{3,48}$/.test(type)) fail('invalid_event', 'event type must be snake_case');
      const prevHash = events.length ? events[events.length - 1].hash : 'genesis';
      const body = {
        seq: events.length + 1,
        at: iso(toMs(at, 'at')),
        type,
        actorId: String(actorId).slice(0, 64),
        subjectId: String(subjectId).slice(0, 64),
        detail: sanitize(detail),
        prevHash,
      };
      const event = { ...body, hash: sign(JSON.stringify(body)) };
      events.push(event);
      return event;
    },
    all: () => events.map((e) => ({ ...e })),
    /** Recompute the chain; returns the first broken sequence number or null. */
    verify() {
      let prev = 'genesis';
      for (const e of events) {
        const { hash, ...body } = e;
        if (body.prevHash !== prev || sign(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: e.seq };
        prev = hash;
      }
      return { ok: true, brokenAt: null };
    },
  };
}

/* ------------------------------------------------------------------ review queue */

function assertHuman(actor, allowedRoles) {
  if (!actor || actor.type !== 'human' || typeof actor.id !== 'string' || !ID_RE.test(actor.id)) fail('human_required', 'a human actor is required');
  if (!allowedRoles.includes(actor.role)) fail('forbidden', `role ${actor.role} cannot decide this item`);
}

/**
 * Human review queue. `roles` maps a required role to the roles allowed to decide
 * (for example `{ reviewer: ['reviewer', 'supervisor'] }`). Only `type: 'human'`
 * actors can decide; a system or model actor never can. Decisions need a written
 * reason. A decided item can be appealed and the appeal must be resolved by a
 * different person.
 */
export function createReviewQueue({ audit, now, roles }) {
  const items = new Map();
  const clock = () => toMs(typeof now === 'function' ? now() : now, 'now');
  return {
    enqueue({ subjectId, requiredRole, summary }) {
      checkId(subjectId, 'subjectId');
      if (!roles[requiredRole]) fail('invalid_role', 'unknown required role');
      if (items.has(subjectId)) fail('duplicate', 'subject already queued');
      const item = { subjectId, requiredRole, summary: summary || {}, status: 'pending', decision: null, correction: null, appeal: null };
      items.set(subjectId, item);
      audit.append('review.enqueued', 'system', subjectId, { requiredRole, ...(summary || {}) }, clock());
      return { ...item };
    },
    list: (status) => [...items.values()].filter((i) => !status || i.status === status).map((i) => ({ ...i })),
    get: (subjectId) => (items.has(subjectId) ? { ...items.get(subjectId) } : null),
    decide(subjectId, actor, decision, note, correction) {
      const item = items.get(subjectId);
      if (!item) fail('not_found', 'no such item');
      if (item.status !== 'pending') fail('not_pending', `item is ${item.status}`);
      assertHuman(actor, roles[item.requiredRole]);
      if (!['approve', 'reject', 'correct'].includes(decision)) fail('invalid_decision', 'decision must be approve, reject or correct');
      if (typeof note !== 'string' || note.trim().length < 5) fail('note_required', 'a reason of at least 5 characters is required');
      if (decision === 'correct') {
        if (!correction || typeof correction !== 'object') fail('correction_required', 'a correction object is required');
        item.correction = { ...correction };
      }
      item.status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'corrected';
      item.decision = { by: actor.id, role: actor.role, decision, at: iso(clock()) };
      audit.append(`review.${item.status}`, actor.id, subjectId, { role: actor.role, noteLength: note.length }, clock());
      return { ...item };
    },
    /** Anyone affected may appeal. The appeal text is stored as a length only. */
    appeal(subjectId, appellantRef, reasonText) {
      const item = items.get(subjectId);
      if (!item || item.status === 'pending') fail('not_appealable', 'only decided items can be appealed');
      if (item.appeal) fail('already_appealed', 'an appeal already exists');
      if (typeof reasonText !== 'string' || reasonText.trim().length < 5) fail('note_required', 'appeal reason is required');
      item.appeal = { status: 'open', at: iso(clock()) };
      audit.append('review.appealed', String(appellantRef), subjectId, { reasonLength: reasonText.length }, clock());
      return { ...item };
    },
    resolveAppeal(subjectId, actor, outcome) {
      const item = items.get(subjectId);
      if (!item || !item.appeal || item.appeal.status !== 'open') fail('no_open_appeal', 'no open appeal');
      assertHuman(actor, roles[item.requiredRole]);
      if (actor.id === item.decision.by) fail('four_eyes', 'appeal must be resolved by a different person');
      if (!['uphold', 'overturn'].includes(outcome)) fail('invalid_decision', 'outcome must be uphold or overturn');
      item.appeal = { status: outcome === 'uphold' ? 'upheld' : 'overturned', by: actor.id, at: iso(clock()) };
      if (outcome === 'overturn') item.status = item.status === 'approved' ? 'rejected' : 'approved';
      audit.append('review.appeal_resolved', actor.id, subjectId, { outcome }, clock());
      return { ...item };
    },
  };
}

/* ------------------------------------------------------------------ evaluation */

function ratio(a, b) {
  return b === 0 ? null : a / b;
}

function classMetrics(rows, cls) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const r of rows) {
    if (r.predicted === cls && r.truth === cls) tp += 1;
    else if (r.predicted === cls) fp += 1;
    else if (r.truth === cls) fn += 1;
  }
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const f1 = precision === null || recall === null || precision + recall === 0 ? null : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1, tp, fp, fn, support: tp + fn };
}

function sliceMetrics(rows, classes, minSupport) {
  const out = { n: rows.length, abstained: rows.filter((r) => r.predicted === null).length, perClass: {} };
  for (const c of classes) out.perClass[c] = classMetrics(rows, c);
  const answered = rows.filter((r) => r.predicted !== null);
  out.accuracyOnAnswered = ratio(answered.filter((r) => r.predicted === r.truth).length, answered.length);
  out.coverage = ratio(answered.length, rows.length);
  if (rows.length < minSupport) {
    out.insufficientSupport = true;
    out.accuracyOnAnswered = null;
    for (const c of classes) Object.assign(out.perClass[c], { precision: null, recall: null, f1: null });
  }
  return out;
}

/**
 * Evaluate predictions against labels. Each sample is
 * `{ truth, predicted, subgroup, quality }`; `predicted: null` means the system
 * abstained and sent the case to a human. Reports precision and recall per class,
 * per subgroup and for the low-quality slice. Slices below `minSupport` get no
 * numbers. The result describes only the samples given.
 */
export function evaluatePredictions(samples, { classes, minSupport = 10 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) fail('invalid_samples', 'samples must be a non-empty array');
  const labels = classes || [...new Set(samples.map((s) => s.truth))].sort();
  const rows = samples.map((s) => ({
    truth: s.truth,
    predicted: s.predicted === undefined ? null : s.predicted,
    subgroup: s.subgroup || 'unspecified',
    quality: s.quality === 'low' ? 'low' : 'ok',
  }));
  const bySubgroup = {};
  for (const g of [...new Set(rows.map((r) => r.subgroup))].sort()) bySubgroup[g] = sliceMetrics(rows.filter((r) => r.subgroup === g), labels, minSupport);
  return {
    classes: labels,
    overall: sliceMetrics(rows, labels, minSupport),
    bySubgroup,
    lowQuality: sliceMetrics(rows.filter((r) => r.quality === 'low'), labels, minSupport),
    goodQuality: sliceMetrics(rows.filter((r) => r.quality === 'ok'), labels, minSupport),
    minSupport,
    note: 'Metrics describe only the supplied samples. They are not a claim about real-world performance.',
  };
}


const EARTH_RADIUS_M = 6371000;
const RAD = Math.PI / 180;

export function haversineMeters(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b in degrees, 0 to 360. */
export function bearingDeg(a, b) {
  const y = Math.sin((b.lng - a.lng) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lng - a.lng) * RAD);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}

/** Smallest absolute difference between two headings, 0 to 180. */
export function headingDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function validLatLng(p) {
  return p && isFiniteNum(p.lat) && isFiniteNum(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}

function policyOf(overrides) {
  if (!overrides) return DEFAULT_POLICY;
  const merged = { ...DEFAULT_POLICY, ...overrides };
  for (const k of ['readabilityBands', 'weights', 'zoneWeight', 'classWeight', 'findingWeight', 'bands']) merged[k] = { ...DEFAULT_POLICY[k], ...(overrides[k] || {}) };
  if (merged.reviewConfidence > merged.acceptConfidence) fail('invalid_policy', 'reviewConfidence must not exceed acceptConfidence');
  return merged;
}

/* ------------------------------------------------------------ 1. detection */

/**
 * Validate one detector output. Prohibited classes (people, faces, vehicles,
 * plates) are rejected without recording any other field. Confidence decides the
 * disposition: `accept`, `review` (human looks) or `discard` (noise).
 */
export function validateDetection(raw, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['detection_missing'] };
  const cls = typeof raw.signClass === 'string' ? raw.signClass.toLowerCase() : '';
  if (PROHIBITED_CLASSES.includes(cls)) return { ok: false, errors: ['prohibited_class'], prohibited: true };
  const errors = [];
  if (typeof raw.detectionId !== 'string' || !ID_RE.test(raw.detectionId)) errors.push('detectionId');
  if (!SIGN_CLASSES.includes(raw.signClass)) errors.push('signClass');
  if (!isFiniteNum(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) errors.push('confidence');
  const b = raw.bbox;
  if (!b || ![b.x, b.y, b.w, b.h].every(isFiniteNum) || b.x < 0 || b.y < 0 || b.w <= 0 || b.h <= 0 || b.x + b.w > 1.0001 || b.y + b.h > 1.0001) errors.push('bbox');
  if (!validLatLng(raw.location)) errors.push('location');
  if (!isFiniteNum(raw.locationAccuracyM) || raw.locationAccuracyM < 0 || raw.locationAccuracyM > 200) errors.push('locationAccuracyM');
  if (!isFiniteNum(raw.cameraHeadingDeg) || raw.cameraHeadingDeg < 0 || raw.cameraHeadingDeg >= 360) errors.push('cameraHeadingDeg');
  const capturedMs = Date.parse(raw.capturedAt);
  if (!Number.isFinite(capturedMs) || capturedMs > nowMs + MS_MIN) errors.push('capturedAt');
  const v = raw.visibility;
  if (!v || !isFiniteNum(v.occlusionFraction) || v.occlusionFraction < 0 || v.occlusionFraction > 1 || !isFiniteNum(v.contrast) || v.contrast < 0 || v.contrast > 1
    || !isFiniteNum(v.blurVariance) || v.blurVariance < 0 || !isFiniteNum(v.tiltDeg) || Math.abs(v.tiltDeg) > 90) errors.push('visibility');
  if (errors.length) return { ok: false, errors };
  const disposition = raw.confidence >= policy.acceptConfidence ? 'accept' : raw.confidence >= policy.reviewConfidence ? 'review' : 'discard';
  return {
    ok: true,
    errors: [],
    disposition,
    detection: {
      schema: SCHEMA_VERSION,
      detectionId: raw.detectionId,
      signClass: raw.signClass,
      confidence: raw.confidence,
      bbox: { x: raw.bbox.x, y: raw.bbox.y, w: raw.bbox.w, h: raw.bbox.h },
      location: { lat: raw.location.lat, lng: raw.location.lng },
      locationAccuracyM: raw.locationAccuracyM,
      cameraHeadingDeg: raw.cameraHeadingDeg,
      capturedAt: iso(capturedMs),
      visibility: { occlusionFraction: v.occlusionFraction, contrast: v.contrast, blurVariance: v.blurVariance, tiltDeg: v.tiltDeg },
      modelVersion: typeof raw.modelVersion === 'string' ? raw.modelVersion.slice(0, 64) : MODEL_VERSION_NONE,
    },
  };
}

/* ------------------------------------------------------------ 2. readability */

/**
 * Deterministic readability score from 0 (unreadable) to 1 with named components and
 * a band. It reads only measured visibility values, never the detector confidence.
 */
export function scoreReadability(detection, options = {}) {
  const policy = policyOf(options.policy);
  const v = detection.visibility;
  const w = policy.weights;
  const sizeScore = clamp01(detection.bbox.h / (policy.minSignHeightFraction * 3));
  const components = {
    occlusion: clamp01(1 - v.occlusionFraction),
    contrast: clamp01(v.contrast),
    blur: clamp01(v.blurVariance / policy.blurFullScore),
    tilt: clamp01(1 - Math.abs(v.tiltDeg) / 45),
    size: sizeScore,
  };
  const total = w.occlusion + w.contrast + w.blur + w.tilt + w.size;
  const score = Math.round(((w.occlusion * components.occlusion + w.contrast * components.contrast + w.blur * components.blur + w.tilt * components.tilt + w.size * components.size) / total) * 1000) / 1000;
  const b = policy.readabilityBands;
  let band = score >= b.readable ? 'readable' : score >= b.degraded ? 'degraded' : score >= b.poor ? 'poor' : 'unreadable';
  const reasons = [];
  if (v.occlusionFraction >= 0.5) {
    reasons.push('mostly_occluded');
    if (band === 'readable') band = 'degraded';
  }
  if (detection.bbox.h < policy.minSignHeightFraction) reasons.push('sign_too_small_in_frame');
  if (components.blur < 0.2) reasons.push('image_blurry');
  return { score, band, components, reasons, rulesVersion: RULES_VERSION };
}

/* ------------------------------------------------------------ 3. crop plan */

/**
 * Decide what, if anything, may be kept from the image. Only a padded crop around
 * the sign, only when a human needs to see it (degraded or worse, or review
 * confidence), and never when the box covers so much of the frame that a person or
 * plate could be in it.
 */
export function planCrop(detection, readability, disposition, options = {}) {
  const policy = policyOf(options.policy);
  const pad = policy.cropPaddingFraction;
  const b = detection.bbox;
  const x = Math.max(0, b.x - b.w * pad);
  const y = Math.max(0, b.y - b.h * pad);
  const w = Math.min(1 - x, b.w * (1 + 2 * pad));
  const h = Math.min(1 - y, b.h * (1 + 2 * pad));
  const areaFraction = w * h;
  const needsHuman = readability.band !== 'readable' || disposition === 'review';
  if (!needsHuman) return { retain: false, reason: 'not_needed', cropBox: null };
  if (areaFraction > policy.maxCropAreaFraction) return { retain: false, reason: 'crop_too_large_may_contain_people', cropBox: null };
  const r = (n) => Math.round(n * 10000) / 10000;
  return {
    retain: true,
    reason: 'human_inspection_needed',
    cropBox: { x: r(x), y: r(y), w: r(w), h: r(h) },
    requiresRedactionBeforeStaffView: true,
    deleteAfterDays: policy.cropRetentionDays,
    storeFullFrame: false,
  };
}

/* ------------------------------------------------------------ 4. matching */

/**
 * Match a detection to the sign inventory by class, distance (radius grows with GPS
 * accuracy up to a cap) and facing direction. A sign faces traffic, so the camera
 * heading should be roughly opposite to the sign's facing heading; the check uses
 * the tolerance in the policy. Close calls are `ambiguous`; no match is
 * `unmatched_detection`, a candidate for a human to add to the inventory.
 */
export function matchDetection(detection, inventory, options = {}) {
  const policy = policyOf(options.policy);
  if (!Array.isArray(inventory)) fail('invalid_inventory', 'inventory must be an array');
  const radius = Math.min(policy.maxMatchRadiusM, Math.max(policy.matchRadiusM, detection.locationAccuracyM));
  const scored = [];
  let skipped = 0;
  for (const a of inventory) {
    if (!a || typeof a.assetId !== 'string' || !SIGN_CLASSES.includes(a.signClass) || !validLatLng(a) || !isFiniteNum(a.facingDeg)) {
      skipped += 1;
      continue;
    }
    if (a.status === 'removed' || a.signClass !== detection.signClass) continue;
    const d = haversineMeters(detection.location, a);
    if (d > radius) continue;
    const facingOk = headingDiff(headingDiff(detection.cameraHeadingDeg, a.facingDeg), 180) <= policy.headingToleranceDeg;
    if (!facingOk) continue;
    const score = Math.round((0.7 * (1 - d / radius) + 0.3 * (1 - headingDiff(headingDiff(detection.cameraHeadingDeg, a.facingDeg), 180) / policy.headingToleranceDeg)) * 1000) / 1000;
    scored.push({ assetId: a.assetId, distanceM: Math.round(d * 10) / 10, score });
  }
  scored.sort((x, y) => y.score - x.score || x.distanceM - y.distanceM || (x.assetId < y.assetId ? -1 : 1));
  if (scored.length === 0) return { state: 'unmatched_detection', candidates: [], radiusM: radius, skippedInventoryRows: skipped };
  const ambiguous = scored.length > 1 && scored[0].score - scored[1].score < policy.ambiguityMargin;
  return { state: ambiguous ? 'ambiguous' : 'matched', best: ambiguous ? null : scored[0], candidates: scored.slice(0, 5), radiusM: radius, skippedInventoryRows: skipped };
}

/* ------------------------------------------------------------ 5. missing signs */

/**
 * Look for inventory signs that a survey should have seen but did not.
 * `frames` are `{ frameId, location, headingDeg, quality: 'ok' | 'low' }` for the
 * whole drive, `detections` are validated detections with `matchedAssetId`. A sign
 * counts as covered when at least `minCoveringFrames` frames passed within
 * `coverageRadiusM`, looking toward it within the half angle, and at least the
 * policy fraction of those frames had good quality. A covered sign with no accepted
 * or review detection is `likely_missing`. A sign that is only seen with poor
 * readability is reported with that band. Everything else is `not_assessed`.
 */
export function findMissingSigns(inventory, frames, detections, options = {}) {
  const policy = policyOf(options.policy);
  const findings = [];
  for (const a of inventory) {
    if (!a || typeof a.assetId !== 'string' || !SIGN_CLASSES.includes(a.signClass) || !validLatLng(a) || a.status === 'removed') continue;
    const covering = frames.filter((f) => {
      if (!validLatLng(f.location) || !isFiniteNum(f.headingDeg)) return false;
      if (haversineMeters(f.location, a) > policy.coverageRadiusM) return false;
      return headingDiff(f.headingDeg, bearingDeg(f.location, a)) <= policy.coverageHalfAngleDeg;
    });
    const good = covering.filter((f) => f.quality === 'ok');
    const seen = detections.filter((d) => d.matchedAssetId === a.assetId);
    if (seen.length) {
      const best = seen.reduce((m, d) => (d.readability.score > m.readability.score ? d : m));
      findings.push({ assetId: a.assetId, finding: best.readability.band, evidence: seen.map((d) => d.detectionId).sort(), coveringFrames: covering.length });
      continue;
    }
    if (covering.length < policy.minCoveringFrames || good.length / covering.length < policy.minGoodQualityFrameFraction || good.length < policy.minCoveringFrames) {
      findings.push({ assetId: a.assetId, finding: 'not_assessed', reason: covering.length < policy.minCoveringFrames ? 'insufficient_coverage' : 'low_quality_coverage', coveringFrames: covering.length });
      continue;
    }
    findings.push({ assetId: a.assetId, finding: 'likely_missing', evidence: [], coveringFrames: covering.length, goodFrames: good.length, note: 'hint_for_human_inspection_only' });
  }
  return findings.sort((x, y) => (x.assetId < y.assetId ? -1 : 1));
}

/* ------------------------------------------------------------ 6. priority */

/**
 * Rank a finding for human inspection with fixed weights: zone, sign class,
 * finding type and an overdue-inspection bonus. Detector confidence is not an input.
 */
export function prioritiseFinding(finding, asset, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  if (finding.finding === 'not_assessed') return { score: 0, band: 'P4', reasons: ['not_assessed'], autoAction: 'none', rulesVersion: RULES_VERSION };
  const zone = ZONES.includes(asset.zone) ? asset.zone : 'standard';
  const parts = {
    zone: policy.zoneWeight[zone],
    signClass: policy.classWeight[asset.signClass] || 0,
    finding: policy.findingWeight[finding.finding] || 0,
    overdue: 0,
  };
  const last = Date.parse(asset.lastInspectedAt);
  if (!Number.isFinite(last) || nowMs - last > policy.overdueInspectionDays * 86400000) parts.overdue = policy.overdueBonus;
  const score = parts.zone + parts.signClass + parts.finding + parts.overdue;
  const b = policy.bands;
  const band = finding.finding === 'readable' ? 'P4' : score >= b.P1 ? 'P1' : score >= b.P2 ? 'P2' : score >= b.P3 ? 'P3' : 'P4';
  return { score, band, parts, zone, reasons: [`finding:${finding.finding}`, `zone:${zone}`, `class:${asset.signClass}`], autoAction: 'none', rulesVersion: RULES_VERSION };
}

/* ------------------------------------------------------------ 7. human gate */

/**
 * Turn a finding into an inspection task only after a human approved it in the
 * review queue. The task is a work request for a person to look at the sign; it is
 * never an order to replace, fine or remove anything.
 */
export function buildInspectionTask(finding, priority, reviewItem) {
  if (!reviewItem || reviewItem.status !== 'approved') fail('approval_required', 'a human approval is required before an inspection task is created');
  return {
    taskId: `insp-${stableHash(`${finding.assetId}|${reviewItem.subjectId}`)}`,
    assetId: finding.assetId,
    finding: finding.finding,
    priorityBand: priority.band,
    approvedBy: reviewItem.decision.by,
    action: 'inspect_on_site',
    note: 'Inspection request only. Confirm on site before any repair or inventory change.',
    versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION },
  };
}

export const REVIEW_ROLES = Object.freeze({ inspector: ['inspector', 'supervisor'], supervisor: ['supervisor'] });

/* ------------------------------------------------------------ pipeline */

/**
 * Run one survey: validate detections, score, plan crops, match to the inventory,
 * look for missing signs, rank, and return the findings for human review. Rejected
 * and prohibited detections are counted but never described.
 */
export function runSurvey({ detections, frames, inventory }, options = {}) {
  const { now, infer } = options;
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  const accepted = [];
  const counts = { received: 0, invalid: 0, prohibited: 0, discarded: 0, review: 0, accepted: 0 };
  for (const raw of detections || []) {
    counts.received += 1;
    const v = validateDetection(raw, nowMs, { policy });
    if (!v.ok) {
      counts[v.prohibited ? 'prohibited' : 'invalid'] += 1;
      continue;
    }
    if (v.disposition === 'discard') {
      counts.discarded += 1;
      continue;
    }
    counts[v.disposition === 'review' ? 'review' : 'accepted'] += 1;
    const readability = scoreReadability(v.detection, { policy });
    const match = matchDetection(v.detection, inventory, { policy });
    accepted.push({
      ...v.detection,
      disposition: v.disposition,
      readability,
      match,
      matchedAssetId: match.state === 'matched' ? match.best.assetId : null,
      crop: planCrop(v.detection, readability, v.disposition, { policy }),
    });
  }
  let inference = 'not_configured';
  if (typeof infer === 'function') {
    try {
      const out = infer({ count: accepted.length });
      inference = out ? 'ok' : 'unavailable';
    } catch {
      inference = 'unavailable';
    }
  }
  const missing = findMissingSigns(inventory, frames || [], accepted, { policy });
  const byId = new Map(inventory.filter((a) => a && typeof a.assetId === 'string').map((a) => [a.assetId, a]));
  const findings = missing
    .filter((f) => f.finding !== 'not_assessed' && f.finding !== 'readable')
    .map((f) => ({ ...f, priority: prioritiseFinding(f, byId.get(f.assetId), nowMs, { policy }) }))
    .sort((x, y) => y.priority.score - x.priority.score || (x.assetId < y.assetId ? -1 : 1));
  const unmatched = accepted.filter((d) => d.match.state !== 'matched').map((d) => ({ detectionId: d.detectionId, state: d.match.state, signClass: d.signClass }));
  return {
    counts,
    findings,
    unmatched,
    notAssessed: missing.filter((f) => f.finding === 'not_assessed').map((f) => f.assetId),
    detections: accepted,
    inference,
    flags: inference === 'unavailable' ? ['detector_unavailable_findings_may_be_incomplete'] : [],
    versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION },
    requiresHumanReview: true,
  };
}

/**
 * Check a benchmark report from `evaluatePredictions` against minimum targets. It
 * fails closed: any evaluated class, or the low-quality slice, with too little
 * support or a metric below target is listed and the benchmark does not pass.
 */
export function checkBenchmark(report, { minPrecision = 0.9, minRecall = 0.9, minLowQualityRecall = 0.7 } = {}) {
  const problems = [];
  for (const [cls, m] of Object.entries(report.overall.perClass)) {
    if (m.precision === null || m.recall === null) problems.push(`${cls}:insufficient_support`);
    else {
      if (m.precision < minPrecision) problems.push(`${cls}:precision_below_target`);
      if (m.recall < minRecall) problems.push(`${cls}:recall_below_target`);
    }
  }
  if (report.lowQuality.insufficientSupport) problems.push('low_quality_slice:insufficient_support');
  else {
    for (const [cls, m] of Object.entries(report.lowQuality.perClass)) {
      if (m.support > 0 && m.recall !== null && m.recall < minLowQualityRecall) problems.push(`${cls}:low_quality_recall_below_target`);
    }
  }
  for (const [g, s] of Object.entries(report.bySubgroup)) if (s.insufficientSupport) problems.push(`subgroup_${g}:insufficient_support`);
  return { pass: problems.length === 0, problems };
}
