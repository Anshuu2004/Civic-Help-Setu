/**
 * Public-asset damage reports for benches, bus stops and shelters (#2729).
 *
 * A pure, dependency-free core for the workflow around a citizen photo report:
 * validate the report, take an optional model suggestion of asset class and visible
 * defects, match the report to an asset registry, merge duplicates, route by
 * ownership and urgency, and keep a lifecycle history with human validation.
 * It has no storage, network or UI. The application workflow in
 * publicAssetDamageWorkflow.js (#2749) wires it to the API, storage and pages.
 *
 * Layers (kept separate on purpose):
 *   1. Report validation and minimisation   validateReport
 *   2. Model suggestion handling            interpretSuggestion (replaceable `infer`)
 *   3. Registry matching                    matchToRegistry
 *   4. Duplicate detection and merge        findDuplicates, mergeReports
 *   5. Deterministic routing rules          routeReport
 *   6. Lifecycle with history               transitionReport
 *   7. Privacy-aware media plan, public view  planMediaHandling, toPublicView
 *   8. Review queue, audit, evaluation      shared helpers below
 *
 * Safety rules enforced in code:
 *   - A model suggestion never changes status, ownership or urgency by itself; staff
 *     must validate every report before it is assigned.
 *   - Staff cannot open images that are not yet marked redacted.
 *   - A citizen cannot close or resolve a report; resolution needs staff evidence.
 *   - Routing and urgency come from deterministic rules, not from model scores.
 *   - The public view never contains reporter reference, media or exact location.
 *
 * Thresholds, routes and retention periods are PLACEHOLDERS for tests; a real
 * deployment sets them with the owning bodies.
 */

export const MODEL_VERSION_NONE = 'none';
export const RULES_VERSION = 'public-asset-rules-1.0.0';
export const SCHEMA_VERSION = 1;

/** `public_fixture` (#2749) covers fixed street furniture such as drinking-water posts, railings and bollards. */
export const ASSET_CLASSES = Object.freeze(['bench', 'bus_stop', 'shelter', 'public_fixture']);
export const DEFECT_CODES = Object.freeze([
  'broken_slat',
  'missing_part',
  'structural_damage',
  'broken_glass',
  'sharp_edge',
  'loose_anchor',
  'corrosion',
  'graffiti',
  'other',
]);

/** Defects that can hurt a person. They raise urgency by rule. */
const HAZARD_DEFECTS = Object.freeze(['structural_damage', 'broken_glass', 'sharp_edge', 'loose_anchor']);

export const DEFAULT_POLICY = Object.freeze({
  minSuggestionConfidence: 0.6,
  matchRadiusM: 25,
  maxMatchRadiusM: 100,
  ambiguityMargin: 0.1,
  duplicateWindowDays: 14,
  unregisteredDuplicateRadiusM: 15,
  mediaRetentionDaysAfterClose: 30,
  coarseLocationDecimals: 3,
  quality: Object.freeze({ minBlurVariance: 50, minLuma: 40, maxLuma: 225, minWidthPx: 320, minHeightPx: 240 }),
  slaHours: Object.freeze({ urgent: 24, high: 72, normal: 240, low: 720 }),
  /** Placeholder ownership routes; real ones come from the registry owner. */
  ownerRoutes: Object.freeze({
    municipal_works: 'queue.municipal_works',
    transit_authority: 'queue.transit_authority',
    ward_office: 'queue.ward_office',
  }),
});


/* ------------------------------------------------------------------ shared helpers */

export class PublicAssetError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PublicAssetError';
    this.code = code;
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const MS_MIN = 60000;

function fail(code, message) {
  throw new PublicAssetError(code, message);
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

function validLatLng(p) {
  return p && isFiniteNum(p.lat) && isFiniteNum(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

function policyOf(overrides) {
  if (!overrides) return DEFAULT_POLICY;
  return {
    ...DEFAULT_POLICY,
    ...overrides,
    quality: { ...DEFAULT_POLICY.quality, ...(overrides.quality || {}) },
    slaHours: { ...DEFAULT_POLICY.slaHours, ...(overrides.slaHours || {}) },
    ownerRoutes: { ...DEFAULT_POLICY.ownerRoutes, ...(overrides.ownerRoutes || {}) },
  };
}

/* ------------------------------------------------------------ 1. validation */

/** Deterministic image quality check on metadata (blur, light, size). */
export function assessImageQuality(meta, policy = DEFAULT_POLICY) {
  const q = policy.quality;
  const reasons = [];
  if (!meta || typeof meta !== 'object') return { ok: false, reasons: ['missing_quality_metadata'] };
  if (!isFiniteNum(meta.widthPx) || !isFiniteNum(meta.heightPx) || meta.widthPx < q.minWidthPx || meta.heightPx < q.minHeightPx) reasons.push('resolution_too_low');
  if (!isFiniteNum(meta.blurVariance) || meta.blurVariance < q.minBlurVariance) reasons.push('too_blurry');
  if (!isFiniteNum(meta.meanLuma)) reasons.push('missing_brightness');
  else if (meta.meanLuma < q.minLuma) reasons.push('too_dark');
  else if (meta.meanLuma > q.maxLuma) reasons.push('too_bright');
  return { ok: reasons.length === 0, reasons };
}

function coarse(value, decimals) {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/**
 * Validate and minimise a citizen report. Only what is needed is kept: an opaque
 * report id, a salted hash of the reporter reference (never contact details), the
 * location rounded to about 1 m, the media hash and metadata, and the class and
 * defects the citizen chose. Free text is not stored; only its length.
 */
export function validateReport(raw, now, options = {}) {
  const nowMs = toMs(now, 'now');
  const policy = policyOf(options.policy);
  const errors = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['report_missing'] };
  if (typeof raw.reportId !== 'string' || !ID_RE.test(raw.reportId)) errors.push('reportId');
  if (!validLatLng(raw.location)) errors.push('location');
  if (!isFiniteNum(raw.locationAccuracyM) || raw.locationAccuracyM < 0 || raw.locationAccuracyM > 1000) errors.push('locationAccuracyM');
  const capturedMs = Date.parse(raw.capturedAt);
  if (!Number.isFinite(capturedMs) || capturedMs > nowMs + MS_MIN) errors.push('capturedAt');
  if (raw.assetClass !== undefined && !ASSET_CLASSES.includes(raw.assetClass)) errors.push('assetClass');
  const defects = Array.isArray(raw.defects) ? raw.defects : [];
  if (!defects.every((d) => DEFECT_CODES.includes(d)) || defects.length > 6) errors.push('defects');
  const media = raw.media;
  if (!media || typeof media.hash !== 'string' || !/^[0-9a-f]{14,64}$/.test(media.hash)) errors.push('media.hash');
  if (!['redacted', 'pending', 'not_applicable'].includes(media && media.redactionStatus)) errors.push('media.redactionStatus');
  if (errors.length) return { ok: false, errors };

  const quality = assessImageQuality(media.quality, policy);
  const salt = String(options.salt || '');
  return {
    ok: true,
    errors: [],
    report: {
      schema: SCHEMA_VERSION,
      reportId: raw.reportId,
      reporterHash: raw.reporterRef ? stableHash(`${salt}|${String(raw.reporterRef)}`) : null,
      location: { lat: coarse(raw.location.lat, 5), lng: coarse(raw.location.lng, 5) },
      locationAccuracyM: raw.locationAccuracyM,
      capturedAt: iso(capturedMs),
      submittedAt: iso(nowMs),
      citizen: { assetClass: raw.assetClass || null, defects: [...new Set(defects)], noteLength: typeof raw.note === 'string' ? raw.note.length : 0 },
      media: { hash: media.hash, redactionStatus: media.redactionStatus, quality, ageOk: true },
      status: 'submitted',
      suggestion: null,
      assetId: null,
      urgency: null,
      route: null,
      mergedFrom: [],
      evidenceHashes: [media.hash],
      history: [],
    },
  };
}

/* ------------------------------------------------------------ 2. suggestion */

/**
 * Interpret an optional model suggestion `{ assetClass, defects: [{ code, confidence }],
 * modelVersion }`. Low confidence entries are dropped. If `infer` throws or returns
 * junk, the citizen's own choice is used and the report is flagged. The suggestion
 * is advisory only: it fills `suggestion`, never status, route or urgency.
 */
export function interpretSuggestion(report, infer, options = {}) {
  const policy = policyOf(options.policy);
  const base = { modelVersion: MODEL_VERSION_NONE, rulesVersion: RULES_VERSION, state: 'not_configured', assetClass: null, defects: [], flags: [] };
  if (typeof infer !== 'function') return { ...base, assetClass: report.citizen.assetClass, defects: [...report.citizen.defects], source: 'citizen' };
  let s;
  try {
    s = infer({ reportId: report.reportId, mediaHash: report.media.hash });
  } catch {
    s = null;
  }
  const valid = s && ASSET_CLASSES.includes(s.assetClass) && Array.isArray(s.defects) && typeof s.modelVersion === 'string'
    && isFiniteNum(s.classConfidence) && s.defects.every((d) => d && DEFECT_CODES.includes(d.code) && isFiniteNum(d.confidence) && d.confidence >= 0 && d.confidence <= 1);
  if (!valid) {
    return { ...base, state: 'unavailable', assetClass: report.citizen.assetClass, defects: [...report.citizen.defects], source: 'citizen', flags: ['inference_unavailable_citizen_input_used'] };
  }
  const keep = s.defects.filter((d) => d.confidence >= policy.minSuggestionConfidence).map((d) => d.code);
  const flags = [];
  const classOk = s.classConfidence >= policy.minSuggestionConfidence;
  if (!classOk) flags.push('low_class_confidence');
  if (report.citizen.assetClass && classOk && report.citizen.assetClass !== s.assetClass) flags.push('class_disagrees_with_citizen');
  if (keep.length < s.defects.length) flags.push('low_confidence_defects_dropped');
  return {
    modelVersion: s.modelVersion.slice(0, 64),
    rulesVersion: RULES_VERSION,
    state: 'suggestion',
    assetClass: classOk ? s.assetClass : report.citizen.assetClass,
    defects: [...new Set([...keep, ...report.citizen.defects])].sort(),
    source: classOk ? 'model_and_citizen' : 'citizen',
    flags,
  };
}

/* ------------------------------------------------------------ 3. registry */

/**
 * Rank registry assets for a report. Each candidate gets a score from distance
 * (within the larger of `matchRadiusM` and the location accuracy, capped at
 * `maxMatchRadiusM`) and class agreement. If the two best candidates are within
 * `ambiguityMargin` the result says `ambiguous` and staff must choose. With no
 * candidate the result says `unregistered`; nothing is created automatically.
 */
export function matchToRegistry(report, registry, assetClass, options = {}) {
  const policy = policyOf(options.policy);
  if (!Array.isArray(registry)) fail('invalid_registry', 'registry must be an array');
  const radius = Math.min(policy.maxMatchRadiusM, Math.max(policy.matchRadiusM, report.locationAccuracyM));
  const scored = [];
  let skipped = 0;
  for (const a of registry) {
    if (!a || typeof a.assetId !== 'string' || !ASSET_CLASSES.includes(a.assetClass) || !validLatLng(a)) {
      skipped += 1;
      continue;
    }
    if (a.status === 'decommissioned') continue;
    const d = haversineMeters(report.location, a);
    if (d > radius) continue;
    const distanceScore = 1 - d / radius;
    const classScore = assetClass ? (a.assetClass === assetClass ? 1 : 0) : 0.5;
    const score = Math.round((0.7 * distanceScore + 0.3 * classScore) * 1000) / 1000;
    scored.push({ assetId: a.assetId, assetClass: a.assetClass, ownerBody: a.ownerBody || null, distanceM: Math.round(d * 10) / 10, score });
  }
  scored.sort((x, y) => y.score - x.score || x.distanceM - y.distanceM || (x.assetId < y.assetId ? -1 : 1));
  if (scored.length === 0) return { state: 'unregistered', candidates: [], radiusM: radius, skippedRegistryRows: skipped };
  const ambiguous = scored.length > 1 && scored[0].score - scored[1].score < policy.ambiguityMargin;
  return {
    state: ambiguous ? 'ambiguous' : 'matched',
    best: ambiguous ? null : scored[0],
    candidates: scored.slice(0, 5),
    radiusM: radius,
    skippedRegistryRows: skipped,
  };
}

/* ------------------------------------------------------------ 4. duplicates */

const OPEN_STATUSES = ['submitted', 'triage', 'validated', 'assigned', 'in_repair', 'reopened'];

/**
 * Find open reports that likely describe the same fault: same asset (or, if both
 * are unregistered, within a short radius), within the window, with an overlapping
 * defect or the same class.
 */
export function findDuplicates(report, openReports, options = {}) {
  const policy = policyOf(options.policy);
  const windowMs = policy.duplicateWindowDays * 86400000;
  const mine = Date.parse(report.capturedAt);
  const out = [];
  for (const o of openReports) {
    if (o.reportId === report.reportId || !OPEN_STATUSES.includes(o.status)) continue;
    if (Math.abs(Date.parse(o.capturedAt) - mine) > windowMs) continue;
    const sameAsset = report.assetId && o.assetId === report.assetId;
    const bothUnregistered = !report.assetId && !o.assetId;
    const near = bothUnregistered && haversineMeters(report.location, o.location) <= policy.unregisteredDuplicateRadiusM;
    if (!sameAsset && !near) continue;
    const a = new Set(report.suggestion ? report.suggestion.defects : report.citizen.defects);
    const b = new Set(o.suggestion ? o.suggestion.defects : o.citizen.defects);
    const overlap = [...a].filter((x) => b.has(x));
    const classSame = (report.suggestion && o.suggestion && report.suggestion.assetClass === o.suggestion.assetClass) || sameAsset;
    if (overlap.length === 0 && !(classSame && (a.size === 0 || b.size === 0))) continue;
    out.push({ reportId: o.reportId, reason: sameAsset ? 'same_asset' : 'nearby_unregistered', sharedDefects: overlap.sort() });
  }
  return out.sort((x, y) => (x.reportId < y.reportId ? -1 : 1));
}

/**
 * Merge a duplicate into a primary report. Nothing is deleted: the duplicate keeps
 * its record with status `duplicate_merged` and a pointer, and the primary gains the
 * union of defects and evidence hashes. Only staff can merge.
 */
export function mergeReports(primary, duplicate, actor, now) {
  assertHuman(actor, ['reviewer', 'supervisor']);
  if (primary.reportId === duplicate.reportId) fail('self_merge', 'cannot merge a report into itself');
  if (!OPEN_STATUSES.includes(primary.status) || !OPEN_STATUSES.includes(duplicate.status)) fail('not_open', 'both reports must be open');
  const at = iso(toMs(now, 'now'));
  const defects = [...new Set([...(primary.suggestion ? primary.suggestion.defects : primary.citizen.defects), ...(duplicate.suggestion ? duplicate.suggestion.defects : duplicate.citizen.defects)])].sort();
  const merged = {
    ...primary,
    mergedFrom: [...primary.mergedFrom, duplicate.reportId],
    evidenceHashes: [...new Set([...primary.evidenceHashes, ...duplicate.evidenceHashes])],
    suggestion: primary.suggestion ? { ...primary.suggestion, defects } : { ...interpretSuggestion(primary), defects },
    history: [...primary.history, { at, by: actor.id, event: 'merged_duplicate', ref: duplicate.reportId }],
  };
  const closedDuplicate = {
    ...duplicate,
    status: 'duplicate_merged',
    mergedInto: primary.reportId,
    history: [...duplicate.history, { at, by: actor.id, event: 'merged_into', ref: primary.reportId }],
  };
  return { primary: merged, duplicate: closedDuplicate };
}

/* ------------------------------------------------------------ 5. routing */

/**
 * Deterministic routing and urgency. Inputs are the validated class and defects and
 * the matched registry asset (owner, sensitive-site flag). Urgency comes from fixed
 * rules; the route comes from the owner table. Unknown owners go to a human triage
 * queue instead of being guessed.
 */
export function routeReport({ assetClass, defects, asset, matchState }, options = {}) {
  const policy = policyOf(options.policy);
  const reasons = [];
  let urgency = 'normal';
  const hazards = (defects || []).filter((d) => HAZARD_DEFECTS.includes(d));
  if (hazards.length) {
    urgency = 'high';
    reasons.push(`hazard_defect:${hazards.join('+')}`);
  }
  if (hazards.length && (assetClass === 'shelter' || assetClass === 'bus_stop')) {
    urgency = 'urgent';
    reasons.push('hazard_at_public_waiting_area');
  }
  if (asset && asset.nearSensitiveSite && urgency !== 'urgent') {
    urgency = urgency === 'high' ? 'urgent' : 'high';
    reasons.push('near_sensitive_site');
  }
  if (!hazards.length && defects && defects.length && defects.every((d) => d === 'graffiti')) {
    urgency = 'low';
    reasons.push('cosmetic_only');
  }
  let route;
  if (asset && asset.ownerBody && policy.ownerRoutes[asset.ownerBody]) {
    route = policy.ownerRoutes[asset.ownerBody];
    reasons.push(`owner:${asset.ownerBody}`);
  } else {
    route = 'queue.triage_unassigned';
    reasons.push(matchState === 'matched' ? 'owner_unknown_to_routing_table' : `registry_${matchState || 'unmatched'}`);
  }
  return { urgency, route, slaHours: policy.slaHours[urgency], reasons, rulesVersion: RULES_VERSION, requiresStaffValidation: true };
}

/* ------------------------------------------------------------ 6. lifecycle */

const TRANSITIONS = Object.freeze({
  submitted: { triage: 'system', rejected: 'staff' },
  triage: { validated: 'staff', rejected: 'staff' },
  validated: { assigned: 'staff', rejected: 'staff' },
  assigned: { in_repair: 'staff', validated: 'staff' },
  in_repair: { resolved: 'staff', assigned: 'staff' },
  resolved: { closed: 'staff', reopened: 'any' },
  closed: { reopened: 'staff' },
  rejected: { triage: 'staff' },
  reopened: { triage: 'staff', assigned: 'staff' },
});

/**
 * Move a report to a new status and append to its history. Rules: a staff step
 * needs a human reviewer or supervisor; `validated` needs a validated class; a
 * report cannot be assigned before a human has validated it; `resolved` needs at
 * least one staff evidence hash; a citizen may only reopen a resolved report.
 */
export function transitionReport(report, to, actor, now, details = {}) {
  const allowed = TRANSITIONS[report.status];
  if (!allowed || !allowed[to]) fail('invalid_transition', `cannot move from ${report.status} to ${to}`);
  const kind = allowed[to];
  const at = iso(toMs(now, 'now'));
  if (kind === 'system') {
    if (!actor || actor.type !== 'system') fail('system_only', 'this step is a system step');
  } else if (kind === 'staff') {
    assertHuman(actor, ['reviewer', 'supervisor']);
  } else if (!actor || (actor.type !== 'human')) {
    fail('human_required', 'a human actor is required');
  }
  if (to === 'validated' && !(details.assetClass && ASSET_CLASSES.includes(details.assetClass))) fail('class_required', 'staff must confirm the asset class');
  if (to === 'assigned' && !report.history.some((h) => h.event === 'validated')) fail('not_validated', 'a human must validate before assignment');
  if (to === 'resolved') {
    if (typeof details.afterMediaHash !== 'string' || !/^[0-9a-f]{14,64}$/.test(details.afterMediaHash)) fail('evidence_required', 'resolution needs staff evidence (after-repair media hash)');
  }
  if ((to === 'rejected' || to === 'reopened') && (typeof details.reason !== 'string' || details.reason.trim().length < 5)) fail('note_required', 'a reason is required');
  const next = {
    ...report,
    status: to,
    assetClass: to === 'validated' ? details.assetClass : report.assetClass,
    evidenceHashes: to === 'resolved' ? [...report.evidenceHashes, details.afterMediaHash] : report.evidenceHashes,
    closedAt: to === 'closed' ? at : report.closedAt,
    history: [...report.history, { at, by: actor.id || 'system', event: to === 'validated' ? 'validated' : to, reasonLength: details.reason ? details.reason.length : 0 }],
  };
  return next;
}

/* ------------------------------------------------------------ 7. media + public view */

/**
 * Staff may only be shown media that is marked redacted (faces and number plates
 * removed upstream). Returns the deletion date for the original and the derivative.
 */
export function planMediaHandling(report, now, options = {}) {
  const policy = policyOf(options.policy);
  const nowMs = toMs(now, 'now');
  const staffMayView = report.media.redactionStatus === 'redacted' || report.media.redactionStatus === 'not_applicable';
  const base = report.closedAt ? Date.parse(report.closedAt) : null;
  return {
    staffMayView,
    blockedReason: staffMayView ? null : 'media_not_redacted',
    retainOriginal: false,
    deleteDerivativeAfter: base === null ? null : iso(base + policy.mediaRetentionDaysAfterClose * 86400000),
    mustDeleteNow: base !== null && nowMs >= base + policy.mediaRetentionDaysAfterClose * 86400000,
    keepOnlyHash: report.media.hash,
  };
}

/** What a citizen or the public may see. No reporter, media, exact place or free text. */
export function toPublicView(report, policy = DEFAULT_POLICY) {
  return {
    reportRef: report.reportId,
    status: report.status,
    assetClass: report.assetClass || (report.suggestion && report.suggestion.assetClass) || null,
    approxLocation: { lat: coarse(report.location.lat, policy.coarseLocationDecimals), lng: coarse(report.location.lng, policy.coarseLocationDecimals) },
    urgency: report.urgency,
    lastUpdate: report.history.length ? report.history[report.history.length - 1].at : report.submittedAt,
    mergedCount: report.mergedFrom.length,
  };
}

const STATUS_TEXT = {
  en: {
    submitted: 'Your report was received. A staff member will check it.',
    triage: 'Your report is waiting for a staff check.',
    validated: 'Staff confirmed the problem.',
    assigned: 'The repair has been assigned.',
    in_repair: 'Repair is in progress.',
    resolved: 'Staff marked the repair as done. You can reopen the report if the problem remains.',
    closed: 'The report is closed.',
    rejected: 'Staff could not accept this report. You can ask for a review.',
    duplicate_merged: 'Your report was joined with an earlier report about the same problem.',
    reopened: 'The report was reopened.',
  },
};

/** Plain-language status line. Unknown locales fall back to English and say so. */
export function describeStatus(status, locale = 'en') {
  const cat = STATUS_TEXT[locale] || STATUS_TEXT[String(locale).split('-')[0]] || STATUS_TEXT.en;
  const text = cat[status];
  if (!text) fail('unknown_status', 'unknown status');
  return { text, locale: cat === STATUS_TEXT.en ? 'en' : locale, localeFallback: cat === STATUS_TEXT.en && locale !== 'en' && !String(locale).startsWith('en'), role: 'status' };
}

/** Add a locale. Every status must be present so no half-translated screen appears. */
export function registerStatusLocale(code, catalog) {
  if (typeof code !== 'string' || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(code)) fail('invalid_locale', 'invalid locale code');
  const missing = Object.keys(STATUS_TEXT.en).filter((k) => typeof catalog[k] !== 'string' || !catalog[k].trim());
  if (missing.length) fail('incomplete_locale', `missing keys: ${missing.join(', ')}`);
  STATUS_TEXT[code] = { ...catalog };
}

/* ------------------------------------------------------------ pipeline */

/**
 * Intake in one call: validate, interpret the suggestion, match the registry, find
 * duplicates and propose a route. The result is a PROPOSAL: the report stays in
 * `triage` for a human, and the proposal lists everything a reviewer needs.
 */
export function intakeReport(raw, { registry, openReports = [], infer, now, salt, policy }) {
  const v = validateReport(raw, now, { salt, policy });
  if (!v.ok) return { ok: false, errors: v.errors };
  let report = v.report;
  report.suggestion = interpretSuggestion(report, infer, { policy });
  const match = matchToRegistry(report, registry, report.suggestion.assetClass, { policy });
  if (match.state === 'matched') report.assetId = match.best.assetId;
  const asset = match.state === 'matched' ? registry.find((a) => a.assetId === match.best.assetId) : null;
  const duplicates = findDuplicates(report, openReports, { policy });
  const routing = routeReport({ assetClass: report.suggestion.assetClass, defects: report.suggestion.defects, asset, matchState: match.state }, { policy });
  report.urgency = routing.urgency;
  report.route = routing.route;
  report = transitionReport(report, 'triage', { type: 'system', id: 'intake' }, now);
  const flags = [...report.suggestion.flags];
  if (!report.media.quality.ok) flags.push(...report.media.quality.reasons.map((r) => `image:${r}`));
  if (match.state !== 'matched') flags.push(`registry:${match.state}`);
  if (duplicates.length) flags.push('possible_duplicate');
  if (report.media.redactionStatus === 'pending') flags.push('media_redaction_pending');
  return {
    ok: true,
    report,
    match,
    duplicates,
    routing,
    flags,
    versions: { model: report.suggestion.modelVersion, rules: RULES_VERSION, schema: SCHEMA_VERSION },
    reviewRole: routing.urgency === 'urgent' ? 'supervisor' : 'reviewer',
  };
}

export const REVIEW_ROLES = Object.freeze({ reviewer: ['reviewer', 'supervisor'], supervisor: ['supervisor'] });
