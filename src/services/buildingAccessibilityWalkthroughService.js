/**
 * Public-building accessibility audit from guided walkthroughs (#2731).
 *
 * A pure, dependency-free core for a guided audit of entrances, ramps, lifts,
 * accessible toilets and tactile paths. A structured checklist captures measured
 * dimensions and documented exceptions; computer-vision output is only a PROPOSED
 * observation that an auditor confirms or rejects. The module evaluates the
 * checklist against a versioned standards pack, requires auditor sign-off, and
 * exports a remediation report as accessible text or HTML. It has no storage,
 * network or UI and nothing imports it yet.
 *
 * Layers (kept separate on purpose):
 *   1. Versioned standards packs         registerStandard, resolveStandard
 *   2. Checklist answers + validation    validateAnswer
 *   3. Rule evaluation (deterministic)   evaluateChecklist
 *   4. CV observation proposals          proposeObservation, resolveObservation
 *   5. Privacy gate for media            assertMediaExportable
 *   6. Session lifecycle and sign-off    createAuditSession
 *   7. Remediation report + export       buildRemediationReport, renderReportText, renderReportHtml
 *   8. Review queue, audit log, eval     shared helpers below
 *
 * Rules enforced in code:
 *   - The module NEVER produces a compliance certificate or the word "compliant".
 *     Results are "meets the listed requirement", "does not meet", "inconclusive",
 *     "not assessed" or "exception recorded", and every export says so.
 *   - A dimension can only come from a measuring source (tape, laser, document), never
 *     from an image estimate. CV can only propose observations.
 *   - A report is final only after sign-off by an auditor who is not the surveyor.
 *   - Media must be masked before it is referenced in an export; exports carry
 *     media hashes and counts, never images.
 *
 * The bundled standards pack is a SYNTHETIC TEST PACK. Its numbers are not taken
 * from any real code and must never be used for a real audit; a deployment loads
 * its own jurisdiction pack and has it legally reviewed.
 */

export const RULES_VERSION = 'accessibility-audit-rules-1.0.0';
export const SCHEMA_VERSION = 1;
export const MODEL_VERSION_NONE = 'none';

export const ELEMENTS = Object.freeze(['entrance', 'ramp', 'lift', 'accessible_toilet', 'tactile_path']);
export const MEASURE_SOURCES = Object.freeze(['tape', 'laser', 'document']);
export const IMPACTS = Object.freeze(['blocks_access', 'makes_access_difficult', 'minor']);

export const DISCLAIMER = 'This report records observations and measurements against a listed checklist. It is not a certificate of accessibility or legal compliance. A qualified person must review it before any decision.';

/** Synthetic test pack. NOT real standards. */
export const TEST_STANDARD_PACK = Object.freeze({
  id: 'SYNTHETIC-TEST-PACK',
  version: '1.0.0',
  title: 'Synthetic test pack (not a real standard)',
  effectiveFrom: '2026-01-01',
  checks: Object.freeze([
    { id: 'ent.door_width', element: 'entrance', type: 'min', unit: 'cm', value: 90, impact: 'blocks_access', remediation: 'Widen the opening or provide an alternative accessible entrance.' },
    { id: 'ent.step_free', element: 'entrance', type: 'boolean', expected: true, impact: 'blocks_access', remediation: 'Provide a step-free route to the entrance.' },
    { id: 'ramp.slope', element: 'ramp', type: 'max', unit: 'percent', value: 8, impact: 'blocks_access', remediation: 'Reduce the slope or add a landing and a longer run.' },
    { id: 'ramp.handrail', element: 'ramp', type: 'boolean', expected: true, impact: 'makes_access_difficult', remediation: 'Add handrails on both sides.' },
    { id: 'lift.car_width', element: 'lift', type: 'min', unit: 'cm', value: 110, impact: 'makes_access_difficult', remediation: 'Record for lift replacement planning.' },
    { id: 'lift.audio_call', element: 'lift', type: 'boolean', expected: true, impact: 'minor', remediation: 'Add audible floor announcements.' },
    { id: 'toilet.clear_turn', element: 'accessible_toilet', type: 'min', unit: 'cm', value: 150, impact: 'makes_access_difficult', remediation: 'Increase the clear turning space.' },
    { id: 'toilet.grab_bar', element: 'accessible_toilet', type: 'boolean', expected: true, impact: 'makes_access_difficult', remediation: 'Install a grab bar.' },
    { id: 'tactile.continuous', element: 'tactile_path', type: 'boolean', expected: true, impact: 'makes_access_difficult', remediation: 'Repair or complete the tactile path.' },
    { id: 'tactile.contrast', element: 'tactile_path', type: 'min', unit: 'percent', value: 30, impact: 'minor', remediation: 'Improve luminance contrast.' },
  ]),
});

export const DEFAULT_POLICY = Object.freeze({
  minExceptionNoteLength: 15,
  minObservationConfidence: 0.6,
  unitsByType: Object.freeze({ cm: [0, 5000], percent: [0, 100] }),
  mediaRetentionDays: 30,
});


/* ------------------------------------------------------------------ shared helpers */

export class AccessibilityAuditError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AccessibilityAuditError';
    this.code = code;
  }
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

function fail(code, message) {
  throw new AccessibilityAuditError(code, message);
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


const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const packs = new Map();

function cmpSemver(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/* ------------------------------------------------------------ 1. standards */

/**
 * Register a standards pack. Packs are immutable once registered: the same id and
 * version cannot be replaced, so an old report can always be re-read against the
 * pack it used.
 */
export function registerStandard(pack) {
  if (!pack || typeof pack.id !== 'string' || !ID_RE.test(pack.id)) fail('invalid_pack', 'pack id is invalid');
  if (!SEMVER_RE.test(pack.version || '')) fail('invalid_pack', 'pack version must be x.y.z');
  if (!Number.isFinite(Date.parse(pack.effectiveFrom))) fail('invalid_pack', 'effectiveFrom must be a date');
  if (!Array.isArray(pack.checks) || pack.checks.length === 0) fail('invalid_pack', 'pack needs checks');
  const seen = new Set();
  for (const c of pack.checks) {
    if (!c || typeof c.id !== 'string' || !ID_RE.test(c.id) || seen.has(c.id)) fail('invalid_pack', `bad or duplicate check id ${c && c.id}`);
    seen.add(c.id);
    if (!ELEMENTS.includes(c.element)) fail('invalid_pack', `check ${c.id}: unknown element`);
    if (!IMPACTS.includes(c.impact)) fail('invalid_pack', `check ${c.id}: unknown impact`);
    if (c.type === 'boolean') {
      if (typeof c.expected !== 'boolean') fail('invalid_pack', `check ${c.id}: expected must be boolean`);
    } else if (c.type === 'min' || c.type === 'max') {
      if (!isFiniteNum(c.value) || !DEFAULT_POLICY.unitsByType[c.unit]) fail('invalid_pack', `check ${c.id}: bad value or unit`);
    } else fail('invalid_pack', `check ${c.id}: unknown type`);
    if (typeof c.remediation !== 'string' || !c.remediation.trim()) fail('invalid_pack', `check ${c.id}: remediation text required`);
  }
  const key = `${pack.id}@${pack.version}`;
  if (packs.has(key)) fail('pack_exists', `${key} is already registered and cannot be replaced`);
  packs.set(key, JSON.parse(JSON.stringify(pack)));
  return key;
}

/** Find a pack. Without a version, return the highest version effective on `asOf`. */
export function resolveStandard(id, version, asOf) {
  if (version) {
    const p = packs.get(`${id}@${version}`);
    if (!p) fail('unknown_pack', `no pack ${id}@${version}`);
    return p;
  }
  const asOfMs = toMs(asOf, 'asOf');
  const candidates = [...packs.values()].filter((p) => p.id === id && Date.parse(p.effectiveFrom) <= asOfMs).sort((a, b) => cmpSemver(b.version, a.version));
  if (!candidates.length) fail('unknown_pack', `no effective pack for ${id}`);
  return candidates[0];
}

export function listStandards() {
  return [...packs.keys()].sort();
}

/* ------------------------------------------------------------ 2. answers */

/**
 * Validate one checklist answer for a check.
 * Measured: `{ checkId, value, unit, source, uncertainty }`. Yes/no: `{ checkId, value: true|false }`.
 * Not assessed: `{ checkId, notAssessed: true, reason }`.
 * Exception: `{ checkId, exception: { note } }` (a documented reason the check cannot apply).
 */
export function validateAnswer(check, answer, policy = DEFAULT_POLICY) {
  const errors = [];
  if (!answer || answer.checkId !== check.id) return { ok: false, errors: ['checkId'] };
  if (answer.notAssessed === true) {
    if (typeof answer.reason !== 'string' || answer.reason.trim().length < 5) errors.push('reason');
    return errors.length ? { ok: false, errors } : { ok: true, kind: 'not_assessed' };
  }
  if (answer.exception) {
    if (typeof answer.exception.note !== 'string' || answer.exception.note.trim().length < policy.minExceptionNoteLength) errors.push('exception.note');
    return errors.length ? { ok: false, errors } : { ok: true, kind: 'exception' };
  }
  if (check.type === 'boolean') {
    if (typeof answer.value !== 'boolean') errors.push('value');
    return errors.length ? { ok: false, errors } : { ok: true, kind: 'boolean' };
  }
  const range = policy.unitsByType[check.unit];
  if (answer.unit !== check.unit) errors.push('unit');
  if (!isFiniteNum(answer.value) || answer.value < range[0] || answer.value > range[1]) errors.push('value');
  if (!MEASURE_SOURCES.includes(answer.source)) errors.push(answer.source === 'cv_estimate' ? 'source:image_estimates_not_allowed' : 'source');
  if (!isFiniteNum(answer.uncertainty) || answer.uncertainty < 0 || answer.uncertainty > range[1] / 4) errors.push('uncertainty');
  return errors.length ? { ok: false, errors } : { ok: true, kind: 'measured' };
}

/* ------------------------------------------------------------ 3. evaluation */

export const RESULTS = Object.freeze(['meets_listed_requirement', 'does_not_meet', 'inconclusive_remeasure', 'not_assessed', 'exception_recorded', 'invalid_answer']);

/**
 * Evaluate every check in the pack against the answers. A measurement within its
 * stated uncertainty of the limit is `inconclusive_remeasure`. A missing answer is
 * `not_assessed`, never a pass. The result never says "compliant".
 */
export function evaluateChecklist(pack, answers, policy = DEFAULT_POLICY) {
  const byId = new Map((answers || []).map((a) => [a && a.checkId, a]));
  const rows = pack.checks.map((check) => {
    const answer = byId.get(check.id);
    const base = { checkId: check.id, element: check.element, impact: check.impact };
    if (!answer) return { ...base, result: 'not_assessed', reason: 'no_answer' };
    const v = validateAnswer(check, answer, policy);
    if (!v.ok) return { ...base, result: 'invalid_answer', errors: v.errors };
    if (v.kind === 'not_assessed') return { ...base, result: 'not_assessed', reason: 'auditor_marked_not_assessed' };
    if (v.kind === 'exception') return { ...base, result: 'exception_recorded', exceptionNoteLength: answer.exception.note.length };
    if (v.kind === 'boolean') return { ...base, result: answer.value === check.expected ? 'meets_listed_requirement' : 'does_not_meet', observed: answer.value };
    const margin = check.type === 'min' ? answer.value - check.value : check.value - answer.value;
    let result;
    if (Math.abs(margin) <= answer.uncertainty) result = 'inconclusive_remeasure';
    else result = margin > 0 ? 'meets_listed_requirement' : 'does_not_meet';
    return { ...base, result, observed: answer.value, unit: check.unit, limit: check.value, limitType: check.type, uncertainty: answer.uncertainty, source: answer.source };
  });
  const summary = Object.fromEntries(RESULTS.map((r) => [r, rows.filter((x) => x.result === r).length]));
  const byElement = {};
  for (const e of ELEMENTS) {
    const er = rows.filter((x) => x.element === e);
    if (er.length) byElement[e] = { checks: er.length, doesNotMeet: er.filter((x) => x.result === 'does_not_meet').length, openItems: er.filter((x) => ['not_assessed', 'inconclusive_remeasure', 'invalid_answer'].includes(x.result)).length };
  }
  return { standard: { id: pack.id, version: pack.version }, rows, summary, byElement, rulesVersion: RULES_VERSION };
}

/* ------------------------------------------------------------ 4. CV proposals */

export const OBSERVATION_KINDS = Object.freeze(['ramp_visible', 'handrail_visible', 'step_at_entrance', 'tactile_paving_visible', 'lift_signage_visible', 'grab_bar_visible']);

/**
 * Validate a computer-vision proposal. It is stored as `proposed` with its model
 * version. It cannot set a checklist result; an auditor must resolve it.
 */
export function proposeObservation(raw, now, policy = DEFAULT_POLICY) {
  const nowMs = toMs(now, 'now');
  const errors = [];
  if (!raw || typeof raw.observationId !== 'string' || !ID_RE.test(raw.observationId)) errors.push('observationId');
  if (!raw || !ELEMENTS.includes(raw.element)) errors.push('element');
  if (!raw || !OBSERVATION_KINDS.includes(raw.kind)) errors.push('kind');
  if (!raw || !isFiniteNum(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) errors.push('confidence');
  if (!raw || !raw.frame || typeof raw.frame.mediaHash !== 'string' || !/^[0-9a-f]{14,64}$/.test(raw.frame.mediaHash)) errors.push('frame.mediaHash');
  if (!raw || !['masked', 'pending', 'not_applicable'].includes(raw.frame && raw.frame.maskingStatus)) errors.push('frame.maskingStatus');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    observation: {
      observationId: raw.observationId,
      element: raw.element,
      kind: raw.kind,
      confidence: raw.confidence,
      status: raw.confidence >= policy.minObservationConfidence ? 'proposed' : 'proposed_low_confidence',
      mediaHash: raw.frame.mediaHash,
      maskingStatus: raw.frame.maskingStatus,
      modelVersion: typeof raw.modelVersion === 'string' ? raw.modelVersion.slice(0, 64) : MODEL_VERSION_NONE,
      proposedAt: iso(nowMs),
      affectsChecklist: false,
    },
  };
}

/** Auditor resolves a proposal. Only a human auditor can; the result is evidence, not a check result. */
export function resolveObservation(observation, actor, decision, note, now) {
  assertHuman(actor, ['auditor']);
  if (!['confirm', 'reject'].includes(decision)) fail('invalid_decision', 'decision must be confirm or reject');
  if (typeof note !== 'string' || note.trim().length < 5) fail('note_required', 'a reason is required');
  if (observation.status === 'confirmed' || observation.status === 'rejected') fail('already_resolved', 'observation already resolved');
  return { ...observation, status: decision === 'confirm' ? 'confirmed' : 'rejected', resolvedBy: actor.id, resolvedAt: iso(toMs(now, 'now')) };
}

/* ------------------------------------------------------------ 5. media gate */

/** Only masked media (faces and plates removed upstream) may be referenced in an export. */
export function assertMediaExportable(observations) {
  const blocked = observations.filter((o) => o.maskingStatus === 'pending').map((o) => o.observationId).sort();
  if (blocked.length) fail('media_not_masked', `media not masked for: ${blocked.join(', ')}`);
  return { ok: true, mediaCount: observations.length };
}

/* ------------------------------------------------------------ 6. session */

/**
 * An audit session for one building. The surveyor records answers and observations;
 * only an auditor who is not the surveyor can sign off, and only when no check is
 * `invalid_answer` and every proposed observation is resolved. A signed-off session
 * is frozen and carries a hash of its content.
 */
export function createAuditSession({ buildingRef, surveyor, standardId, standardVersion, now }) {
  checkId(buildingRef, 'buildingRef');
  assertHuman(surveyor, ['surveyor', 'auditor']);
  const pack = resolveStandard(standardId, standardVersion, now);
  const state = { status: 'draft', answers: new Map(), observations: new Map(), signOff: null, events: [] };
  const clock = typeof now === 'function' ? now : () => now;
  const log = (event, by) => state.events.push({ at: iso(toMs(clock(), 'now')), by, event });
  log('created', surveyor.id);
  const mustBeDraft = () => {
    if (state.status !== 'draft') fail('not_draft', `session is ${state.status}`);
  };
  return {
    pack: () => pack,
    status: () => state.status,
    recordAnswer(actor, answer) {
      mustBeDraft();
      assertHuman(actor, ['surveyor', 'auditor']);
      const check = pack.checks.find((c) => c.id === (answer && answer.checkId));
      if (!check) fail('unknown_check', 'checkId is not in the standards pack');
      const v = validateAnswer(check, answer);
      if (!v.ok) fail('invalid_answer', `answer rejected: ${v.errors.join(', ')}`);
      state.answers.set(check.id, JSON.parse(JSON.stringify(answer)));
      log(`answer:${check.id}`, actor.id);
    },
    addObservation(observation) {
      mustBeDraft();
      state.observations.set(observation.observationId, observation);
    },
    resolveObservation(actor, observationId, decision, note) {
      mustBeDraft();
      const o = state.observations.get(observationId);
      if (!o) fail('unknown_observation', 'no such observation');
      state.observations.set(observationId, resolveObservation(o, actor, decision, note, clock()));
      log(`observation_${decision}:${observationId}`, actor.id);
    },
    submit(actor) {
      mustBeDraft();
      assertHuman(actor, ['surveyor', 'auditor']);
      state.status = 'submitted';
      state.submittedBy = actor.id;
      log('submitted', actor.id);
    },
    evaluate: () => evaluateChecklist(pack, [...state.answers.values()]),
    observations: () => [...state.observations.values()].map((o) => ({ ...o })),
    signOff(actor, statement) {
      if (state.status !== 'submitted') fail('not_submitted', 'session must be submitted before sign-off');
      assertHuman(actor, ['auditor']);
      if (actor.id === state.submittedBy) fail('four_eyes', 'the auditor must not be the person who submitted the survey');
      if (typeof statement !== 'string' || statement.trim().length < 10) fail('statement_required', 'a sign-off statement is required');
      if (typeof actor.credentialRef !== 'string' || !ID_RE.test(actor.credentialRef)) fail('credential_required', 'auditor credential reference is required');
      const evaluation = evaluateChecklist(pack, [...state.answers.values()]);
      if (evaluation.summary.invalid_answer > 0) fail('invalid_answers', 'resolve invalid answers first');
      const open = [...state.observations.values()].filter((o) => o.status === 'proposed' || o.status === 'proposed_low_confidence');
      if (open.length) fail('unresolved_observations', `unresolved observations: ${open.map((o) => o.observationId).sort().join(', ')}`);
      assertMediaExportable([...state.observations.values()]);
      state.status = 'signed_off';
      state.signOff = { by: actor.id, credentialRef: actor.credentialRef, at: iso(toMs(clock(), 'now')), statementLength: statement.length };
      const digest = stableHash(JSON.stringify({ b: buildingRef, s: pack.id + pack.version, r: evaluation.rows.map((r) => [r.checkId, r.result, r.observed === undefined ? null : r.observed]), by: actor.id }));
      state.signOff.contentHash = digest;
      log('signed_off', actor.id);
      return { ...state.signOff };
    },
    reopen(actor, reason) {
      if (state.status !== 'submitted') fail('invalid_transition', 'only a submitted, unsigned session can return to draft');
      assertHuman(actor, ['auditor']);
      if (typeof reason !== 'string' || reason.trim().length < 5) fail('note_required', 'a reason is required');
      state.status = 'draft';
      log('returned_to_draft', actor.id);
    },
    snapshot: () => ({ buildingRef, status: state.status, standard: { id: pack.id, version: pack.version }, signOff: state.signOff ? { ...state.signOff } : null, events: state.events.map((e) => ({ ...e })) }),
  };
}

/* ------------------------------------------------------------ 7. report */

const IMPACT_ORDER = { blocks_access: 0, makes_access_difficult: 1, minor: 2 };

/**
 * Build a remediation report from a session. Draft and submitted sessions produce a
 * report marked `unsigned`. Items are ordered by impact then by id. Only
 * `does_not_meet` and open items appear as actions.
 */
export function buildRemediationReport(session, buildingLabel = 'Building') {
  const evaluation = session.evaluate();
  const pack = session.pack();
  const snap = session.snapshot();
  const info = new Map(pack.checks.map((c) => [c.id, c]));
  const actions = evaluation.rows
    .filter((r) => r.result === 'does_not_meet')
    .map((r) => ({ checkId: r.checkId, element: r.element, impact: r.impact, observed: r.observed, limit: r.limit, unit: r.unit, action: info.get(r.checkId).remediation }))
    .sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact] || (a.checkId < b.checkId ? -1 : 1));
  const open = evaluation.rows.filter((r) => ['not_assessed', 'inconclusive_remeasure', 'invalid_answer'].includes(r.result)).map((r) => ({ checkId: r.checkId, element: r.element, result: r.result })).sort((a, b) => (a.checkId < b.checkId ? -1 : 1));
  const obs = session.observations();
  assertMediaExportable(obs);
  return {
    schema: SCHEMA_VERSION,
    buildingLabel: String(buildingLabel).slice(0, 80),
    buildingRef: snap.buildingRef,
    standard: snap.standard,
    status: snap.status === 'signed_off' ? 'signed_off' : 'unsigned',
    signOff: snap.signOff,
    summary: evaluation.summary,
    byElement: evaluation.byElement,
    actions,
    openItems: open,
    evidence: { confirmedObservations: obs.filter((o) => o.status === 'confirmed').length, rejectedObservations: obs.filter((o) => o.status === 'rejected').length, mediaHashes: obs.map((o) => o.mediaHash).sort() },
    disclaimer: DISCLAIMER,
    versions: { rules: RULES_VERSION, schema: SCHEMA_VERSION },
  };
}

function plain(result) {
  return String(result).replace(/_/g, ' ');
}

/** Plain text export, readable by a screen reader, no tables or colour. */
export function renderReportText(report) {
  const lines = [
    `Accessibility audit report: ${report.buildingLabel}`,
    `Standard: ${report.standard.id} version ${report.standard.version}`,
    `Status: ${report.status === 'signed_off' ? `signed off by auditor ${report.signOff.by} on ${report.signOff.at}` : 'unsigned draft, not final'}`,
    '',
    'Summary',
    ...Object.entries(report.summary).map(([k, v]) => `- ${plain(k)}: ${v}`),
    '',
    `Actions needed (${report.actions.length})`,
    ...(report.actions.length ? report.actions.map((a, i) => `${i + 1}. [${plain(a.impact)}] ${a.element.replace(/_/g, ' ')}, ${a.checkId}: ${a.action}`) : ['None recorded.']),
    '',
    `Open items to check again (${report.openItems.length})`,
    ...(report.openItems.length ? report.openItems.map((o) => `- ${o.checkId}: ${plain(o.result)}`) : ['None.']),
    '',
    report.disclaimer,
  ];
  return lines.join('\n');
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Accessible HTML fragment: a language attribute, one h1, ordered headings, tables
 * with captions and scoped header cells, status stated in words, all text escaped.
 */
export function renderReportHtml(report, { lang = 'en' } = {}) {
  const safeLang = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang) ? lang : 'en';
  const rows = report.actions.map((a) => `<tr><th scope="row">${esc(a.checkId)}</th><td>${esc(plain(a.impact))}</td><td>${esc(a.element.replace(/_/g, ' '))}</td><td>${esc(a.action)}</td></tr>`).join('');
  const open = report.openItems.map((o) => `<li>${esc(o.checkId)}: ${esc(plain(o.result))}</li>`).join('');
  return [
    `<article lang="${safeLang}" aria-labelledby="audit-title">`,
    `<h1 id="audit-title">Accessibility audit report: ${esc(report.buildingLabel)}</h1>`,
    `<p>Standard: ${esc(report.standard.id)} version ${esc(report.standard.version)}. Status: ${report.status === 'signed_off' ? 'signed off' : 'unsigned draft, not final'}.</p>`,
    '<h2>Actions needed</h2>',
    report.actions.length
      ? `<table><caption>Actions ordered by effect on access</caption><thead><tr><th scope="col">Check</th><th scope="col">Effect on access</th><th scope="col">Element</th><th scope="col">Action</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<p>No actions recorded.</p>',
    '<h2>Open items to check again</h2>',
    report.openItems.length ? `<ul>${open}</ul>` : '<p>None.</p>',
    `<p><strong>Notice:</strong> ${esc(report.disclaimer)}</p>`,
    '</article>',
  ].join('\n');
}

export const REVIEW_ROLES = Object.freeze({ auditor: ['auditor'], surveyor: ['surveyor', 'auditor'] });

/** Test helper: clear registered packs. Not for production use. */
export function _resetStandardsForTests() {
  packs.clear();
}
