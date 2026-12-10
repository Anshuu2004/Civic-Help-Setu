/**
 * Public-building accessibility audit workflow (#2751).
 *
 * Application layer over the merged core in buildingAccessibilityWalkthroughService.js
 * (#2731, PR #2890). It does not copy the core rules. Answer validation
 * (validateAnswer), the session lifecycle (createAuditSession: record, submit, reopen,
 * observation resolution, sign-off with four eyes and a credential), deterministic
 * evaluation, the remediation report and the text and HTML exports all come from the core.
 *
 * The core keeps a session in memory. A serverless API needs stored records, so every
 * step here rebuilds the core session from the stored record (rehydrateSession), runs
 * the core operation on it, and stores the result. A signed-off record is re-signed in
 * memory on every read and its content hash compared with the stored one, so a stored
 * record that was changed after sign-off is reported as `mismatch`.
 *
 * Added here, as the maintainer asked on #2751:
 *   - a guided audit over the five core elements with manual measurements, yes/no
 *     answers, "not assessed" with a reason and documented exceptions;
 *   - manual observations (no photos, no image analysis) that an auditor confirms or
 *     rejects; submission waits until they are resolved, and the core blocks sign-off too;
 *   - independent sign-off: the core four-eyes rule plus "the signer recorded nothing in
 *     this audit"; the credential reference comes from the server, never the request;
 *   - jurisdiction-scoped roles, history and status, in-app notifications and a
 *     hash-chained audit log in the core createAuditLog() format;
 *   - remediation priorities and reports through the core export, with the standards
 *     pack status (synthetic, pending review, reviewed) stated in every export.
 *
 * Every function is deterministic given its inputs (time is injected). No ML, no images.
 */
import {
  AccessibilityAuditError,
  ELEMENTS,
  IMPACTS,
  MEASURE_SOURCES,
  OBSERVATION_KINDS,
  RESULTS,
  buildRemediationReport,
  createAuditSession,
  renderReportHtml,
  renderReportText,
  resolveStandard,
  stableHash,
  validateAnswer,
} from './buildingAccessibilityWalkthroughService.js';
import {
  SYNTHETIC_PACK_CONFIG,
  packContentHash,
  packNotice,
  packSummary,
  packsForJurisdiction,
  registerPackConfigs,
} from './buildingAccessibilityStandardsConfig.js';

export const AUDIT_SCHEMA = 'building-accessibility-audit/1';
export const AUDIT_ROLES = Object.freeze(['surveyor', 'auditor', 'coordinator']);
export const ROLE_PERMISSIONS = Object.freeze({
  surveyor: Object.freeze(['view_own', 'create', 'record', 'submit']),
  auditor: Object.freeze(['view_all', 'create', 'record', 'submit', 'resolve_observation', 'return', 'sign_off', 'view_audit_log']),
  coordinator: Object.freeze(['view_all', 'view_audit_log']),
});
export const AUDIT_STATUSES = Object.freeze(['draft', 'submitted', 'signed_off']);
/** The guided walkthrough visits the core elements in this order. */
export const GUIDED_STEPS = ELEMENTS;
/** Manual observation kinds: the core kinds plus a few a person records on site. */
export const MANUAL_OBSERVATION_KINDS = Object.freeze([...OBSERVATION_KINDS, 'obstruction', 'surface_damage', 'signage_missing', 'maintenance_issue', 'other']);
export const NOTIFICATION_TYPES = Object.freeze(['audit_submitted', 'observation_recorded', 'observation_resolved', 'audit_returned', 'audit_signed_off']);
export { ELEMENTS, IMPACTS, MEASURE_SOURCES, RESULTS };

/**
 * SYNTHETIC building registry for the demo and for local development. Production and
 * preview use only the buildings configured in ACCESSIBILITY_AUDIT_BUILDINGS_JSON
 * (see parseBuildingsJson); the handler factory also accepts a list.
 */
export const DEMO_BUILDINGS = Object.freeze([
  Object.freeze({ id: 'BLD-DEMO-A1', label: 'Demo ward office (synthetic)', jurisdiction: 'demo-ward-a' }),
  Object.freeze({ id: 'BLD-DEMO-A2', label: 'Demo public library (synthetic)', jurisdiction: 'demo-ward-a' }),
  Object.freeze({ id: 'BLD-DEMO-B1', label: 'Demo health centre (synthetic)', jurisdiction: 'demo-ward-b' }),
]);

const REF_RE = /^[A-Za-z][A-Za-z0-9_-]{2,63}$/;
const CORE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const JURISDICTION_RE = /^[A-Za-z0-9 _.*-]{1,64}$/;
const STANDARD_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}@\d+\.\d+\.\d+$/;
const PERSONAL_KEY_RE = /(name|phone|mobile|e-?mail|address|aadhaa?r|contact|birth|gender|caste|religion|selfie|face)/i;
const MEDIA_KEY_RE = /(photo|image|picture|video|media|camera|upload|file|frame)/i;
const PHONE_RE = /(?:\+\d{1,3}[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/;
const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const MAX_ANSWERS_PER_SAVE = 40;
const MAX_OBSERVATIONS = 50;
const MAX_HISTORY = 200;
const LIST_LIMIT_MAX = 100;

const ANSWER_KEYS = new Set(['checkId', 'value', 'unit', 'source', 'uncertainty', 'notAssessed', 'reason', 'exception']);
const BODY_KEYS = Object.freeze({
  create: new Set(['auditId', 'buildingId', 'standardKey']),
  answers: new Set(['answers', 'revision']),
  observation: new Set(['observationId', 'element', 'kind', 'note']),
  resolve: new Set(['decision', 'note']),
  submit: new Set(['revision']),
  return: new Set(['reason']),
  signOff: new Set(['statement']),
});

const copy = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const isRef = (v) => typeof v === 'string' && REF_RE.test(v);

const MAX_BUILDINGS = 5000;
const BUILDING_KEYS = new Set(['id', 'label', 'jurisdiction']);

/**
 * Validate a building registry: a list of { id, label, jurisdiction }. Ids are letters,
 * digits, "-" and "_" starting with a letter; labels are public building names (3 to 120
 * characters, no contact details); jurisdiction is one area, never "*".
 */
export function validateBuildings(list) {
  if (!Array.isArray(list)) return { ok: false, errors: ['buildings: not_a_list'] };
  if (list.length > MAX_BUILDINGS) return { ok: false, errors: ['buildings: too_many'] };
  const errors = [];
  const seen = new Set();
  const buildings = [];
  list.forEach((b, i) => {
    const at = `buildings[${i}]`;
    if (!b || typeof b !== 'object' || Array.isArray(b)) {
      errors.push(`${at}: not_an_object`);
      return;
    }
    if (Object.keys(b).some((k) => !BUILDING_KEYS.has(k))) errors.push(`${at}: unknown_keys`);
    if (!isRef(b.id)) errors.push(`${at}.id: invalid`);
    else if (seen.has(b.id)) errors.push(`${at}.id: duplicate`);
    else seen.add(b.id);
    const label = checkText(b.label, { min: 3, max: 120 });
    if (!label.ok) errors.push(`${at}.label: ${label.code}`);
    if (typeof b.jurisdiction !== 'string' || !JURISDICTION_RE.test(b.jurisdiction) || b.jurisdiction.includes('*')) errors.push(`${at}.jurisdiction: invalid`);
    if (label.ok) buildings.push(Object.freeze({ id: b.id, label: label.value, jurisdiction: b.jurisdiction }));
  });
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, buildings: Object.freeze(buildings) };
}

/** Building registry from a JSON text (ACCESSIBILITY_AUDIT_BUILDINGS_JSON). Empty means none. */
export function parseBuildingsJson(text) {
  if (text === undefined || text === null || String(text).trim() === '') return { ok: true, buildings: Object.freeze([]) };
  let parsed;
  try {
    parsed = JSON.parse(String(text));
  } catch {
    return { ok: false, errors: ['buildings: invalid_json'] };
  }
  return validateBuildings(parsed);
}

/* ------------------------------------------------------------------ ids, roles, scope */

/** Id of letters only, from the core stableHash, so text scans never read it as a phone number. */
export function letterId(prefix, seed, length = 24) {
  let hex = '';
  for (let i = 0; hex.length < length; i += 1) hex += stableHash(`${i}|${seed}`);
  return `${prefix}${hex.slice(0, length).replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))}`;
}

/**
 * Audit role from server-side account metadata (Clerk publicMetadata).
 * `accessibilityAuditRole` wins; an app administrator without it is a read-only
 * coordinator; everyone else has no role.
 */
export function resolveAuditRole(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.accessibilityAuditRole;
  if (typeof raw === 'string' && AUDIT_ROLES.includes(raw.trim().toLowerCase())) return raw.trim().toLowerCase();
  return appRole === 'admin' ? 'coordinator' : null;
}

/** Jurisdiction from account metadata. Administrators without one get '*'; others get none. */
export function resolveAuditJurisdiction(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.jurisdiction;
  if (typeof raw === 'string' && JURISDICTION_RE.test(raw.trim())) return raw.trim();
  return appRole === 'admin' ? '*' : '';
}

/** Auditor credential reference (for example a registration number reference) from metadata. */
export function resolveAuditorCredential(publicMetadata) {
  const raw = publicMetadata && publicMetadata.accessibilityAuditCredentialRef;
  return typeof raw === 'string' && CORE_ID_RE.test(raw.trim()) ? raw.trim() : null;
}

export const jurisdictionKey = (value) => String(value || '').trim().toLowerCase();

export function can(actor, action) {
  return !!actor && isRef(actor.ref) && (ROLE_PERMISSIONS[actor.role] || []).includes(action);
}

export function inJurisdiction(actor, jurisdiction) {
  if (!actor || typeof actor.jurisdiction !== 'string' || !actor.jurisdiction) return false;
  if (actor.jurisdiction === '*') return true;
  return typeof jurisdiction === 'string' && jurisdictionKey(actor.jurisdiction) === jurisdictionKey(jurisdiction);
}

/* ------------------------------------------------------------------ input checks */

/** Paths of keys that look personal or like media. Values are checked by checkText. */
export function findPersonalKeys(value, path = '$', out = [], depth = 0) {
  if (depth > 6 || !value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => findPersonalKeys(v, `${path}[${i}]`, out, depth + 1));
    return out;
  }
  for (const key of Object.keys(value)) {
    if (PERSONAL_KEY_RE.test(key) || MEDIA_KEY_RE.test(key)) out.push(`${path}.${key}`);
    findPersonalKeys(value[key], `${path}.${key}`, out, depth + 1);
  }
  return out;
}

export function textHasPersonalData(text) {
  return typeof text === 'string' && (PHONE_RE.test(text) || AADHAAR_RE.test(text) || EMAIL_RE.test(text) || PAN_RE.test(text));
}

/** Free text (notes, reasons, statements): trimmed, length-checked, no contact or identity numbers. */
export function checkText(value, { min = 0, max = 500 } = {}) {
  const v = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value === undefined || value === null ? '' : null;
  if (v === null) return { ok: false, code: 'invalid_text' };
  if (textHasPersonalData(v)) return { ok: false, code: 'personal_data_rejected' };
  if (v.length < min) return { ok: false, code: 'note_required' };
  if (v.length > max) return { ok: false, code: 'invalid_text' };
  return { ok: true, value: v };
}

function closedBody(body, kind) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, code: 'invalid_body', errors: ['body must be an object'] };
  const keys = findPersonalKeys(body);
  if (keys.length) {
    const media = keys.some((p) => MEDIA_KEY_RE.test(p.split('.').pop()));
    return { ok: false, code: media ? 'media_not_accepted' : 'personal_data_rejected', errors: keys.slice(0, 3) };
  }
  const unknown = Object.keys(body).filter((k) => !BODY_KEYS[kind].has(k));
  if (unknown.length) return { ok: false, code: 'invalid_body', errors: unknown.slice(0, 5).map((k) => `unknown field: ${k}`) };
  return { ok: true };
}

/**
 * Turn one submitted answer into the canonical core answer, checked by the core
 * validateAnswer(). An image estimate as a measuring source is refused by the core
 * (`source:image_estimates_not_allowed`). Returns { ok, answer } or { ok:false, errors }.
 */
export function normaliseAnswer(check, raw) {
  const prefix = (e) => `${raw && raw.checkId}: ${e}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['answer must be an object'] };
  const unknown = Object.keys(raw).filter((k) => !ANSWER_KEYS.has(k));
  if (unknown.length) return { ok: false, errors: unknown.map((k) => prefix(`unknown field ${k}`)) };
  let answer;
  if (raw.notAssessed === true) {
    const reason = checkText(raw.reason, { min: 0, max: 300 });
    if (!reason.ok) return { ok: false, errors: [prefix(reason.code === 'personal_data_rejected' ? 'personal_data' : 'reason')] };
    answer = { checkId: raw.checkId, notAssessed: true, reason: reason.value };
  } else if (raw.exception !== undefined) {
    const ex = raw.exception;
    if (!ex || typeof ex !== 'object' || Array.isArray(ex) || Object.keys(ex).some((k) => k !== 'note')) return { ok: false, errors: [prefix('exception.note')] };
    const note = checkText(ex.note, { min: 0, max: 500 });
    if (!note.ok) return { ok: false, errors: [prefix(note.code === 'personal_data_rejected' ? 'personal_data' : 'exception.note')] };
    answer = { checkId: raw.checkId, exception: { note: note.value } };
  } else if (check.type === 'boolean') {
    answer = { checkId: raw.checkId, value: raw.value };
  } else {
    answer = { checkId: raw.checkId, value: raw.value, unit: raw.unit, source: raw.source, uncertainty: raw.uncertainty };
  }
  const v = validateAnswer(check, answer);
  if (!v.ok) return { ok: false, errors: v.errors.map(prefix) };
  return { ok: true, answer, kind: v.kind };
}

/* ------------------------------------------------------------------ rebuilding the core session */

const coreActor = (ref, role) => ({ type: 'human', id: ref, role: role === 'auditor' ? 'auditor' : 'surveyor' });

function coreObservation(o) {
  return {
    observationId: o.observationId,
    element: o.element,
    kind: o.kind,
    confidence: null,
    status: o.status,
    // Manual observation: no media is taken, so there is nothing to mask or export.
    mediaHash: null,
    maskingStatus: 'not_applicable',
    modelVersion: 'none',
    proposedAt: o.recordedAt,
    affectsChecklist: false,
    ...(o.resolvedByRef ? { resolvedBy: o.resolvedByRef, resolvedAt: o.resolvedAt } : {}),
  };
}

/**
 * Rebuild the core session from a stored record by replaying it through the core API:
 * create, record each answer, add the observations, submit and (for a signed-off record)
 * sign off again with the stored statement and time. Throws AccessibilityAuditError when
 * the core refuses a step, or `standard_changed` when the registered pack is not the one
 * the audit used. Returns { session, setClock, replayedSignOff }.
 */
export function rehydrateSession(record) {
  const pack = resolveStandard(record.standard.id, record.standard.version);
  if (packContentHash(pack) !== record.standard.contentHash) {
    throw new AccessibilityAuditError('standard_changed', 'the registered pack differs from the one this audit used');
  }
  let clock = record.createdAt;
  const session = createAuditSession({
    buildingRef: record.buildingId,
    surveyor: coreActor(record.surveyorRef, record.surveyorRole),
    standardId: record.standard.id,
    standardVersion: record.standard.version,
    now: () => clock,
  });
  for (const a of record.answers || []) {
    clock = a.at;
    session.recordAnswer(coreActor(a.byRef, a.byRole), a.answer);
  }
  for (const o of record.observations || []) session.addObservation(coreObservation(o));
  if (record.status === 'submitted' || record.status === 'signed_off') {
    clock = record.submittedAt;
    session.submit(coreActor(record.submittedByRef, record.submittedByRole));
  }
  let replayedSignOff = null;
  if (record.status === 'signed_off' && record.signOff) {
    clock = record.signOff.at;
    replayedSignOff = session.signOff(
      { type: 'human', id: record.signOff.byRef, role: 'auditor', credentialRef: record.signOff.credentialRef },
      record.signOff.statement,
    );
  }
  return { session, setClock: (value) => { clock = value; }, replayedSignOff };
}

const unresolved = (record) => (record.observations || []).filter((o) => o.status === 'proposed');

/** Why sign-off cannot happen yet (the core enforces the same rules again at sign-off). */
export function signOffBlockers(record, evaluation) {
  const out = [];
  if (record.status !== 'submitted') out.push('not_submitted');
  if (evaluation && evaluation.summary.invalid_answer > 0) out.push('invalid_answers');
  if (unresolved(record).length) out.push('unresolved_observations');
  return out;
}

function summarise(record, evaluation) {
  const s = evaluation.summary;
  return {
    results: { ...s },
    actions: s.does_not_meet,
    openItems: s.not_assessed + s.inconclusive_remeasure + s.invalid_answer,
    answered: (record.answers || []).length,
    observations: (record.observations || []).length,
    unresolvedObservations: unresolved(record).length,
    byElement: copy(evaluation.byElement),
  };
}

/** Evaluation, sign-off blockers and integrity of a stored record, all through the core. */
export function describeRecord(record) {
  try {
    const { session, replayedSignOff } = rehydrateSession(record);
    const evaluation = session.evaluate();
    let integrity = 'not_signed';
    if (record.status === 'signed_off') integrity = replayedSignOff && replayedSignOff.contentHash === record.signOff.contentHash ? 'verified' : 'mismatch';
    return { ok: true, evaluation, blockers: signOffBlockers(record, evaluation), integrity, summary: summarise(record, evaluation) };
  } catch (err) {
    return { ok: false, code: err instanceof AccessibilityAuditError ? err.code : 'record_invalid', integrity: record.status === 'signed_off' ? 'mismatch' : 'unreadable' };
  }
}

/* ------------------------------------------------------------------ pure steps on records */

function withHistory(record, event, actor, at) {
  return [...(record.history || []), { at, byRef: actor.ref, event }].slice(-MAX_HISTORY);
}

function coreFailure(err) {
  if (err instanceof AccessibilityAuditError) return { ok: false, code: err.code, errors: [err.message] };
  throw err;
}

function finish(record, session, actor, event, now, nowMs, extra = {}) {
  const evaluation = session.evaluate();
  const next = {
    ...record,
    ...extra,
    revision: (record.revision || 0) + 1,
    updatedAt: now,
    updatedAtMs: nowMs,
    history: withHistory(record, event, actor, now),
  };
  next.summary = summarise(next, evaluation);
  return next;
}

/** New audit record for a building and a pack, created through the core session. */
export function buildAuditRecord({ auditId, building, packConfig, actor, now, nowMs }) {
  const record = {
    schema: AUDIT_SCHEMA,
    auditId,
    buildingId: building.id,
    buildingLabel: building.label,
    jurisdiction: building.jurisdiction,
    jurisdictionKey: jurisdictionKey(building.jurisdiction),
    standard: {
      key: packConfig.key,
      id: packConfig.pack.id,
      version: packConfig.pack.version,
      title: packConfig.pack.title,
      status: packConfig.status,
      contentHash: packConfig.contentHash,
    },
    status: 'draft',
    revision: 0,
    surveyorRef: actor.ref,
    surveyorRole: actor.role,
    createdAt: now,
    createdAtMs: nowMs,
    updatedAt: now,
    updatedAtMs: nowMs,
    answers: [],
    observations: [],
    submittedByRef: null,
    submittedByRole: null,
    submittedAt: null,
    submittedAtMs: null,
    returns: [],
    signOff: null,
    history: [],
    summary: null,
  };
  try {
    const { session } = rehydrateSession(record);
    return { ok: true, record: finish(record, session, actor, 'created', now, nowMs) };
  } catch (err) {
    return coreFailure(err);
  }
}

/** Save a batch of answers (one guided step). All or nothing; each goes through the core. */
export function applyAnswers(record, body, { actor, now, nowMs }) {
  const shape = closedBody(body, 'answers');
  if (!shape.ok) return shape;
  if (!Array.isArray(body.answers) || body.answers.length === 0 || body.answers.length > MAX_ANSWERS_PER_SAVE) {
    return { ok: false, code: 'invalid_body', errors: [`answers must be a list of 1..${MAX_ANSWERS_PER_SAVE}`] };
  }
  if (body.revision !== undefined && body.revision !== record.revision) return { ok: false, code: 'stale' };
  if (record.status !== 'draft') return { ok: false, code: 'not_draft' };
  let rebuilt;
  try {
    rebuilt = rehydrateSession(record);
  } catch (err) {
    return coreFailure(err);
  }
  const checks = new Map(rebuilt.session.pack().checks.map((c) => [c.id, c]));
  const errors = [];
  const normalised = [];
  const seen = new Set();
  for (const raw of body.answers) {
    const check = raw && checks.get(raw.checkId);
    if (!check) { errors.push(`${raw && raw.checkId}: unknown_check`); continue; }
    if (seen.has(check.id)) { errors.push(`${check.id}: duplicate`); continue; }
    seen.add(check.id);
    const n = normaliseAnswer(check, raw);
    if (!n.ok) errors.push(...n.errors);
    else normalised.push(n.answer);
  }
  if (errors.length) {
    const personal = errors.some((e) => e.endsWith('personal_data'));
    return { ok: false, code: personal ? 'personal_data_rejected' : 'invalid_answer', errors };
  }
  rebuilt.setClock(now);
  try {
    for (const answer of normalised) rebuilt.session.recordAnswer(coreActor(actor.ref, actor.role), answer);
  } catch (err) {
    return coreFailure(err);
  }
  const byId = new Map((record.answers || []).map((a) => [a.checkId, a]));
  for (const answer of normalised) byId.set(answer.checkId, { checkId: answer.checkId, answer, byRef: actor.ref, byRole: actor.role, at: now });
  const answers = [...byId.values()].sort((a, b) => (a.checkId < b.checkId ? -1 : 1));
  return { ok: true, record: finish(record, rebuilt.session, actor, 'answers_saved', now, nowMs, { answers }), saved: normalised.length };
}

/** A manual observation that an auditor must confirm or reject. Never a checklist result. */
export function applyObservation(record, body, { actor, now, nowMs }) {
  const shape = closedBody(body, 'observation');
  if (!shape.ok) return shape;
  const errors = [];
  if (typeof body.observationId !== 'string' || !REF_RE.test(body.observationId)) errors.push('observationId');
  if (!ELEMENTS.includes(body.element)) errors.push('element');
  if (!MANUAL_OBSERVATION_KINDS.includes(body.kind)) errors.push('kind');
  const note = checkText(body.note, { min: 5, max: 500 });
  if (!note.ok) {
    if (note.code === 'personal_data_rejected') return { ok: false, code: 'personal_data_rejected' };
    errors.push('note');
  }
  if (errors.length) return { ok: false, code: 'invalid_observation', errors };
  const existing = (record.observations || []).find((o) => o.observationId === body.observationId);
  if (existing) {
    const same = existing.element === body.element && existing.kind === body.kind && existing.note === note.value && existing.recordedByRef === actor.ref;
    return same ? { ok: true, duplicate: true, record } : { ok: false, code: 'conflict' };
  }
  if ((record.observations || []).length >= MAX_OBSERVATIONS) return { ok: false, code: 'too_many_observations' };
  if (record.status !== 'draft') return { ok: false, code: 'not_draft' };
  const observation = {
    observationId: body.observationId,
    element: body.element,
    kind: body.kind,
    note: note.value,
    source: 'manual',
    status: 'proposed',
    recordedByRef: actor.ref,
    recordedByRole: actor.role,
    recordedAt: now,
    resolvedByRef: null,
    resolvedAt: null,
    resolutionNote: null,
  };
  try {
    const rebuilt = rehydrateSession(record);
    rebuilt.session.addObservation(coreObservation(observation));
    const observations = [...(record.observations || []), observation];
    return { ok: true, duplicate: false, record: finish(record, rebuilt.session, actor, 'observation_recorded', now, nowMs, { observations }), observation };
  } catch (err) {
    return coreFailure(err);
  }
}

const recordedSomething = (record, ref) => record.surveyorRef === ref
  || (record.answers || []).some((a) => a.byRef === ref)
  || (record.observations || []).some((o) => o.recordedByRef === ref);

/** Auditor confirms or rejects an observation, through the core session (draft only). */
export function applyResolveObservation(record, observationId, body, { actor, now, nowMs }) {
  const shape = closedBody(body, 'resolve');
  if (!shape.ok) return shape;
  const observation = (record.observations || []).find((o) => o.observationId === observationId);
  if (!observation) return { ok: false, code: 'unknown_observation' };
  if (observation.recordedByRef === actor.ref || record.surveyorRef === actor.ref) return { ok: false, code: 'not_independent' };
  const note = checkText(body.note, { min: 0, max: 500 });
  if (!note.ok) return { ok: false, code: note.code };
  try {
    const rebuilt = rehydrateSession(record);
    rebuilt.setClock(now);
    rebuilt.session.resolveObservation(coreActor(actor.ref, actor.role), observationId, body.decision, note.value);
    const resolved = rebuilt.session.observations().find((o) => o.observationId === observationId);
    const observations = record.observations.map((o) => (o.observationId === observationId
      ? { ...o, status: resolved.status, resolvedByRef: resolved.resolvedBy, resolvedAt: resolved.resolvedAt, resolutionNote: note.value }
      : o));
    return { ok: true, record: finish(record, rebuilt.session, actor, `observation_${resolved.status}`, now, nowMs, { observations }), decision: resolved.status };
  } catch (err) {
    return coreFailure(err);
  }
}

/** Submit for sign-off. Waits until every observation is resolved; core submit. */
export function applySubmit(record, body, { actor, now, nowMs }) {
  const shape = closedBody(body || {}, 'submit');
  if (!shape.ok) return shape;
  if (body && body.revision !== undefined && body.revision !== record.revision) return { ok: false, code: 'stale' };
  if (record.status !== 'draft') return { ok: false, code: 'not_draft' };
  if (!(record.answers || []).length) return { ok: false, code: 'nothing_recorded' };
  if (unresolved(record).length) return { ok: false, code: 'observations_unresolved', errors: unresolved(record).map((o) => o.observationId) };
  try {
    const rebuilt = rehydrateSession(record);
    rebuilt.setClock(now);
    rebuilt.session.submit(coreActor(actor.ref, actor.role));
    return {
      ok: true,
      record: finish(record, rebuilt.session, actor, 'submitted', now, nowMs, {
        status: 'submitted', submittedByRef: actor.ref, submittedByRole: actor.role, submittedAt: now, submittedAtMs: nowMs,
      }),
    };
  } catch (err) {
    return coreFailure(err);
  }
}

/** Auditor sends a submitted audit back to draft with a reason (core reopen). */
export function applyReturn(record, body, { actor, now, nowMs }) {
  const shape = closedBody(body, 'return');
  if (!shape.ok) return shape;
  const reason = checkText(body.reason, { min: 0, max: 500 });
  if (!reason.ok) return { ok: false, code: reason.code };
  try {
    const rebuilt = rehydrateSession(record);
    rebuilt.setClock(now);
    rebuilt.session.reopen(coreActor(actor.ref, actor.role), reason.value);
    const returns = [...(record.returns || []), { byRef: actor.ref, at: now, reason: reason.value }].slice(-20);
    return {
      ok: true,
      record: finish(record, rebuilt.session, actor, 'returned_to_draft', now, nowMs, {
        status: 'draft', submittedByRef: null, submittedByRole: null, submittedAt: null, submittedAtMs: null, returns,
      }),
    };
  } catch (err) {
    return coreFailure(err);
  }
}

/**
 * Independent sign-off. The signer must not have created the audit or recorded any
 * answer or observation in it; the core then checks four eyes against the submitter,
 * the credential, the statement, invalid answers, unresolved observations and the media
 * gate, freezes the session and computes the content hash.
 */
export function applySignOff(record, body, { actor, now, nowMs }) {
  const shape = closedBody(body, 'signOff');
  if (!shape.ok) return shape;
  if (record.status === 'submitted' && recordedSomething(record, actor.ref)) return { ok: false, code: 'not_independent' };
  const statement = checkText(body.statement, { min: 0, max: 600 });
  if (!statement.ok) return { ok: false, code: statement.code };
  try {
    const rebuilt = rehydrateSession(record);
    rebuilt.setClock(now);
    const signed = rebuilt.session.signOff({ type: 'human', id: actor.ref, role: actor.role, credentialRef: actor.credentialRef }, statement.value);
    const signOff = {
      byRef: actor.ref,
      credentialRef: signed.credentialRef,
      at: signed.at,
      statement: statement.value,
      statementLength: signed.statementLength,
      contentHash: signed.contentHash,
    };
    return { ok: true, record: finish(record, rebuilt.session, actor, 'signed_off', now, nowMs, { status: 'signed_off', signOff }) };
  } catch (err) {
    return coreFailure(err);
  }
}

/* ------------------------------------------------------------------ report */

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Remediation report through the core: buildRemediationReport, renderReportText and
 * renderReportHtml (English). Adds the pack status notice, the citations of the checks
 * that need action and the confirmed manual observations. Never a certificate.
 */
export function buildAuditReport(record, packConfig) {
  let rebuilt;
  try {
    rebuilt = rehydrateSession(record);
  } catch (err) {
    return coreFailure(err);
  }
  const integrity = record.status === 'signed_off'
    ? (rebuilt.replayedSignOff && rebuilt.replayedSignOff.contentHash === record.signOff.contentHash ? 'verified' : 'mismatch')
    : 'not_signed';
  const core = buildRemediationReport(rebuilt.session, record.buildingLabel);
  const summary = packSummary(packConfig);
  const notice = packNotice(summary);
  const checkMeta = new Map(summary.checks.map((c) => [c.id, c]));
  const sourceById = new Map(summary.sources.map((s) => [s.id, s]));
  const citationFor = (checkId) => {
    const c = checkMeta.get(checkId);
    if (!c || !c.citation) return null;
    const s = sourceById.get(c.citation.sourceId);
    return { clause: c.citation.clause, page: c.citation.page || null, source: s ? s.title : c.citation.sourceId, url: s ? s.url : null };
  };
  const actions = core.actions.map((a, i) => ({ ...a, priority: i + 1, label: (checkMeta.get(a.checkId) || {}).label || null, citation: citationFor(a.checkId) }));
  const confirmed = (record.observations || []).filter((o) => o.status === 'confirmed').map((o) => ({ observationId: o.observationId, element: o.element, kind: o.kind }));
  const report = {
    ...core,
    auditId: record.auditId,
    actions,
    evidence: { ...core.evidence, mediaHashes: core.evidence.mediaHashes.filter(Boolean), manualObservations: (record.observations || []).length },
    confirmedObservations: confirmed,
    standardStatus: summary.status,
    standardNotice: notice,
    sources: summary.sources,
    integrity,
  };
  const extraText = [
    '',
    'About the standards pack',
    notice,
    ...summary.sources.map((s) => `- Source: ${s.title}, ${s.publisher}, ${s.edition}, ${s.url}`),
    ...actions.filter((a) => a.citation).map((a) => `- ${a.checkId}: ${a.citation.source}, clause ${a.citation.clause}${a.citation.page ? `, page ${a.citation.page}` : ''}`),
    '',
    `Confirmed observations (evidence, not checklist results): ${confirmed.length}`,
    ...confirmed.map((o) => `- ${o.element.replace(/_/g, ' ')}: ${o.kind.replace(/_/g, ' ')}`),
    ...(integrity === 'mismatch' ? ['', 'WARNING: the stored sign-off does not match the stored answers. Do not rely on this report.'] : []),
  ];
  const text = `${renderReportText(core)}\n${extraText.join('\n')}`;
  const coreHtml = renderReportHtml(core, { lang: 'en' });
  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(`Accessibility audit report: ${core.buildingLabel}`)}</title></head>`,
    '<body><main>',
    coreHtml,
    '<section aria-labelledby="pack-notice">',
    '<h2 id="pack-notice">About the standards pack</h2>',
    `<p>${escapeHtml(notice)}</p>`,
    summary.sources.length ? `<ul>${summary.sources.map((s) => `<li>${escapeHtml(`${s.title}, ${s.publisher}, ${s.edition}`)} (<a href="${escapeHtml(s.url)}">${escapeHtml(s.url)}</a>)</li>`).join('')}</ul>` : '',
    `<p>Confirmed observations (evidence, not checklist results): ${confirmed.length}.</p>`,
    integrity === 'mismatch' ? '<p><strong>Warning:</strong> the stored sign-off does not match the stored answers. Do not rely on this report.</p>' : '',
    '</section>',
    '</main></body></html>',
  ].filter(Boolean).join('\n');
  return { ok: true, report, text, html };
}

/* ------------------------------------------------------------------ notifications and audit log */

/** In-app notification for a role in a jurisdiction or for one person (pseudonymous ref). No notes. */
export function buildNotification(type, { audienceRole = null, audienceActorRef = null, jurisdiction, auditId, buildingId, params = {}, now, nowMs }) {
  if (!NOTIFICATION_TYPES.includes(type)) throw new Error('unknown notification type');
  for (const v of Object.values(params)) if (typeof v === 'string' && textHasPersonalData(v)) throw new Error('notification params rejected');
  return {
    id: letterId('ntf-', `${type}|${auditId}|${audienceRole}|${audienceActorRef}|${nowMs}|${JSON.stringify(params)}`),
    type,
    audienceRole,
    audienceActorRef,
    jurisdiction,
    jurisdictionKey: jurisdictionKey(jurisdiction),
    auditId,
    buildingId,
    params: copy(params),
    createdAt: now,
    createdAtMs: nowMs,
  };
}

// Same key filter as the core createAuditLog(): detail keys that look personal are dropped.
const AUDIT_PII_KEY_RE = /(name|email|phone|mobile|address|aadhaar|image|photo|face|plate|token|password|secret|gps|lat|lng|lon|text|body|crop)/i;
const AUDIT_TYPE_RE = /^[a-z_.]{3,48}$/;

function sanitizeDetail(detail) {
  const clean = {};
  for (const [k, v] of Object.entries(detail || {})) {
    if (AUDIT_PII_KEY_RE.test(k)) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 200);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
  }
  return clean;
}

/**
 * Next entry of a stored hash chain, in exactly the format of the core createAuditLog()
 * (seq, at, type, actorId, subjectId, detail, prevHash, hash), so the same inputs give the
 * same hash. `sign` defaults to the core stableHash; the Firestore store passes SHA-256.
 */
export function chainAuditEntry(head, { type, actorId = 'system', subjectId = 'none', detail = {}, at }, sign = stableHash) {
  if (typeof type !== 'string' || !AUDIT_TYPE_RE.test(type)) throw new Error('invalid audit type');
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) throw new Error('invalid audit time');
  const body = {
    seq: head ? head.seq + 1 : 1,
    at: new Date(ms).toISOString(),
    type,
    actorId: String(actorId).slice(0, 64),
    subjectId: String(subjectId).slice(0, 64),
    detail: sanitizeDetail(detail),
    prevHash: head ? head.hash : 'genesis',
  };
  return { ...body, hash: sign(JSON.stringify(body)) };
}

/** Verify consecutive stored entries (ascending). Returns { ok, brokenAt }. */
export function verifyAuditWindow(entries, sign = stableHash) {
  if (!Array.isArray(entries) || entries.length === 0) return { ok: true, brokenAt: null, length: 0 };
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (sign(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: body.seq };
    if (i === 0 && body.seq === 1 && body.prevHash !== 'genesis') return { ok: false, brokenAt: body.seq };
    if (i > 0 && (body.seq !== entries[i - 1].seq + 1 || body.prevHash !== entries[i - 1].hash)) return { ok: false, brokenAt: body.seq };
  }
  return { ok: true, brokenAt: null, length: entries.length, fromSeq: entries[0].seq, toSeq: entries[entries.length - 1].seq };
}

/* ------------------------------------------------------------------ workflow over a store */

function parseLimit(value, fallback = 50) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= LIST_LIMIT_MAX ? n : null;
}

/** List view of a record: no answers, notes or statements. */
export function auditListItem(record) {
  return {
    auditId: record.auditId,
    buildingId: record.buildingId,
    buildingLabel: record.buildingLabel,
    jurisdiction: record.jurisdiction,
    standard: { ...record.standard },
    status: record.status,
    revision: record.revision,
    surveyorRef: record.surveyorRef,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    submittedAt: record.submittedAt,
    signedOffAt: record.signOff ? record.signOff.at : null,
    signedOffByRef: record.signOff ? record.signOff.byRef : null,
    summary: copy(record.summary),
  };
}

/**
 * Runs the audit workflow against a store (createMemoryAuditStore or the Firestore store in
 * api/_lib/buildingAccessibilityAuditStore.js). The actor is { ref, role, jurisdiction,
 * credentialRef } and is resolved by the caller from a verified session. `packConfigs` are
 * registered in the core registry; synthetic packs are offered only when `allowSynthetic`.
 * Every method returns { ok:true, ... } or { ok:false, code }.
 */
export function createBuildingAccessibilityAuditWorkflow({
  store,
  buildings = DEMO_BUILDINGS,
  packConfigs = [SYNTHETIC_PACK_CONFIG],
  allowSynthetic = false,
  now = () => new Date().toISOString(),
  nowMs = () => Date.now(),
} = {}) {
  if (!store || typeof store.runInTransaction !== 'function') throw new Error('store required');
  const registered = registerPackConfigs(packConfigs);
  if (!registered.ok) {
    const err = new Error(`invalid standards configuration: ${registered.errors[0]}`);
    err.code = 'standards_config_invalid';
    err.errors = registered.errors;
    throw err;
  }
  const packByKey = new Map(registered.configs.map((c) => [c.key, c]));
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  const scopeKey = (actor) => (actor.jurisdiction === '*' ? null : jurisdictionKey(actor.jurisdiction));
  const actorRefOf = (actor) => (actor && isRef(actor.ref) ? actor.ref : 'unknown');
  const sign = store.auditSign || stableHash;
  const known = (actor) => !!actor && AUDIT_ROLES.includes(actor.role) && isRef(actor.ref);

  const denyIn = (tx, actor, action, subjectId, code = 'forbidden') => {
    tx.appendAudit({ type: 'access.denied', actorId: actorRefOf(actor), subjectId: subjectId || 'none', detail: { action, reason: code, role: (actor && actor.role) || 'none' }, at: now() });
    return { ok: false, code };
  };
  const deny = (actor, action, subjectId, code) => store.runInTransaction(async (tx) => denyIn(tx, actor, action, subjectId, code));
  const canSee = (actor, record) => inJurisdiction(actor, record.jurisdiction) && (can(actor, 'view_all') || record.surveyorRef === actor.ref);
  const canEdit = (actor, record) => can(actor, 'record') && inJurisdiction(actor, record.jurisdiction) && (can(actor, 'view_all') || record.surveyorRef === actor.ref);
  const packsFor = (jurisdiction) => packsForJurisdiction(registered.configs, jurisdiction, { allowSynthetic });

  /** Read, check access, apply a pure step, write record + notifications + audit in one transaction. */
  async function mutate(actor, auditId, action, permission, step, after) {
    if (!isRef(auditId)) return { ok: false, code: 'invalid_id' };
    if (!can(actor, permission)) return deny(actor, action, auditId);
    return store.runInTransaction(async (tx) => {
      const record = await tx.getAudit(auditId);
      if (!record) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, record.jurisdiction)) return denyIn(tx, actor, action, auditId, 'wrong_jurisdiction');
      if (permission === 'record' || permission === 'submit') {
        if (!canEdit(actor, record)) return denyIn(tx, actor, action, auditId);
      }
      const at = now(); const atMs = nowMs();
      const r = step(record, { actor, now: at, nowMs: atMs });
      if (!r.ok) {
        if (['not_independent', 'four_eyes', 'credential_required', 'forbidden', 'human_required'].includes(r.code)) return denyIn(tx, actor, action, auditId, r.code);
        return r;
      }
      if (r.duplicate) return { ok: true, duplicate: true, audit: r.record };
      tx.putAudit(r.record);
      after(tx, r, record, { at, atMs });
      return { ok: true, duplicate: false, audit: r.record, ...(r.observation ? { observation: r.observation } : {}), ...(r.decision ? { decision: r.decision } : {}) };
    });
  }

  const notify = (tx, type, record, target, params, at, atMs) => {
    tx.addNotification(buildNotification(type, { ...target, jurisdiction: record.jurisdiction, auditId: record.auditId, buildingId: record.buildingId, params, now: at, nowMs: atMs }));
  };

  return {
    standardsFor: packsFor,

    async whoami(actor) {
      if (!known(actor)) return { ok: false, code: 'staff_role_required' };
      return {
        ok: true,
        actor: { ref: actor.ref, role: actor.role, jurisdiction: actor.jurisdiction, permissions: [...ROLE_PERMISSIONS[actor.role]], hasCredential: Boolean(actor.credentialRef) },
        storage: store.mode || 'unknown',
        allowSynthetic,
      };
    },

    /** Packs the caller can use, with citations and review status. */
    async listStandards(actor) {
      if (!known(actor)) return deny(actor, 'list_standards', null);
      const list = actor.jurisdiction === '*'
        ? registered.configs.filter((c) => allowSynthetic || c.status !== 'synthetic')
        : packsFor(actor.jurisdiction);
      return { ok: true, standards: list.map(packSummary), configuredRealPacks: registered.configs.filter((c) => c.status !== 'synthetic').length };
    },

    async listBuildings(actor) {
      if (!known(actor)) return deny(actor, 'list_buildings', null);
      const list = buildings.filter((b) => inJurisdiction(actor, b.jurisdiction));
      const items = await store.listAudits({ jurisdictionKey: scopeKey(actor), surveyorRef: can(actor, 'view_all') ? null : actor.ref, limit: LIST_LIMIT_MAX });
      return {
        ok: true,
        buildings: list.map((b) => {
          const mine = items.filter((a) => a.buildingId === b.id);
          const signed = mine.filter((a) => a.status === 'signed_off').sort((x, y) => y.updatedAtMs - x.updatedAtMs);
          return {
            ...b,
            standards: packsFor(b.jurisdiction).map((c) => ({ key: c.key, title: c.pack.title, status: c.status })),
            audits: mine.length,
            open: mine.filter((a) => a.status !== 'signed_off').length,
            latestSignedOff: signed.length ? auditListItem(signed[0]) : null,
          };
        }),
      };
    },

    async buildingHistory(actor, buildingId) {
      if (!isRef(buildingId)) return { ok: false, code: 'invalid_id' };
      if (!known(actor)) return deny(actor, 'building_history', buildingId);
      const building = buildingById.get(buildingId);
      if (!building) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, building.jurisdiction)) return deny(actor, 'building_history', buildingId, 'wrong_jurisdiction');
      const items = await store.listAudits({ jurisdictionKey: jurisdictionKey(building.jurisdiction), buildingId, surveyorRef: can(actor, 'view_all') ? null : actor.ref, limit: LIST_LIMIT_MAX });
      return { ok: true, building: { ...building }, audits: items.map(auditListItem) };
    },

    async listAudits(actor, query = {}) {
      if (!can(actor, 'view_all') && !can(actor, 'view_own')) return deny(actor, 'list_audits', null);
      const limit = parseLimit(query.limit);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      if (query.status && !AUDIT_STATUSES.includes(query.status)) return { ok: false, code: 'invalid_query', errors: ['status invalid'] };
      if (query.buildingId && !isRef(query.buildingId)) return { ok: false, code: 'invalid_query', errors: ['buildingId invalid'] };
      const items = await store.listAudits({
        jurisdictionKey: scopeKey(actor),
        buildingId: query.buildingId || null,
        status: query.status || null,
        surveyorRef: can(actor, 'view_all') ? null : actor.ref,
        limit,
      });
      return { ok: true, items: items.map(auditListItem) };
    },

    async getAudit(actor, auditId) {
      if (!isRef(auditId)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'view_all') && !can(actor, 'view_own')) return deny(actor, 'view_audit', auditId);
      const record = await store.getAudit(auditId);
      if (!record) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, record.jurisdiction)) return deny(actor, 'view_audit', auditId, 'wrong_jurisdiction');
      if (!canSee(actor, record)) return deny(actor, 'view_audit', auditId);
      const view = describeRecord(record);
      const packConfig = packByKey.get(record.standard.key);
      return {
        ok: true,
        audit: record,
        standard: packConfig ? packSummary(packConfig) : null,
        evaluation: view.ok ? view.evaluation : null,
        blockers: view.ok ? view.blockers : [view.code],
        integrity: view.integrity,
        independentSignOffPossible: can(actor, 'sign_off') && !recordedSomething(record, actor.ref) && record.submittedByRef !== actor.ref,
      };
    },

    async createAudit(actor, body) {
      if (!can(actor, 'create')) return deny(actor, 'create_audit', null);
      const shape = closedBody(body, 'create');
      if (!shape.ok) return shape;
      const errors = [];
      if (!isRef(body.auditId)) errors.push('auditId');
      const building = isRef(body.buildingId) ? buildingById.get(body.buildingId) : null;
      if (!building) errors.push('buildingId');
      if (typeof body.standardKey !== 'string' || !STANDARD_KEY_RE.test(body.standardKey)) errors.push('standardKey');
      if (errors.length) return { ok: false, code: 'invalid_audit', errors };
      if (!inJurisdiction(actor, building.jurisdiction)) return deny(actor, 'create_audit', body.auditId, 'wrong_jurisdiction');
      const packConfig = packsFor(building.jurisdiction).find((c) => c.key === body.standardKey);
      if (!packConfig) return { ok: false, code: 'standard_unavailable' };
      const at = now(); const atMs = nowMs();
      const built = buildAuditRecord({ auditId: body.auditId, building, packConfig, actor, now: at, nowMs: atMs });
      if (!built.ok) return built;
      return store.runInTransaction(async (tx) => {
        const existing = await tx.getAudit(body.auditId);
        if (existing) {
          const same = existing.buildingId === building.id && existing.standard.key === packConfig.key && existing.surveyorRef === actor.ref;
          if (same) return { ok: true, duplicate: true, audit: existing };
          tx.appendAudit({ type: 'audit.conflict', actorId: actor.ref, subjectId: body.auditId, detail: { buildingId: building.id }, at });
          return { ok: false, code: 'conflict' };
        }
        tx.putAudit(built.record);
        tx.appendAudit({ type: 'audit.created', actorId: actor.ref, subjectId: body.auditId, detail: { buildingId: building.id, standard: packConfig.key, standardStatus: packConfig.status, role: actor.role }, at });
        return { ok: true, duplicate: false, audit: built.record };
      });
    },

    saveAnswers(actor, auditId, body) {
      return mutate(actor, auditId, 'save_answers', 'record', (record, ctx) => applyAnswers(record, body, ctx), (tx, r, before, { at }) => {
        tx.appendAudit({ type: 'audit.answers_saved', actorId: actor.ref, subjectId: auditId, detail: { count: r.saved, revision: r.record.revision }, at });
      });
    },

    addObservation(actor, auditId, body) {
      return mutate(actor, auditId, 'add_observation', 'record', (record, ctx) => applyObservation(record, body, ctx), (tx, r, before, { at, atMs }) => {
        notify(tx, 'observation_recorded', before, { audienceRole: 'auditor' }, { element: r.observation.element, kind: r.observation.kind }, at, atMs);
        tx.appendAudit({ type: 'observation.recorded', actorId: actor.ref, subjectId: auditId, detail: { observationId: r.observation.observationId, element: r.observation.element, kind: r.observation.kind }, at });
      });
    },

    resolveObservation(actor, auditId, observationId, body) {
      if (!isRef(observationId)) return Promise.resolve({ ok: false, code: 'invalid_id' });
      return mutate(actor, auditId, 'resolve_observation', 'resolve_observation', (record, ctx) => applyResolveObservation(record, observationId, body, ctx), (tx, r, before, { at, atMs }) => {
        notify(tx, 'observation_resolved', before, { audienceActorRef: before.surveyorRef }, { observationId, decision: r.decision }, at, atMs);
        tx.appendAudit({ type: 'observation.resolved', actorId: actor.ref, subjectId: auditId, detail: { observationId, decision: r.decision }, at });
      });
    },

    submit(actor, auditId, body) {
      return mutate(actor, auditId, 'submit', 'submit', (record, ctx) => applySubmit(record, body, ctx), (tx, r, before, { at, atMs }) => {
        notify(tx, 'audit_submitted', before, { audienceRole: 'auditor' }, { actions: r.record.summary.actions, openItems: r.record.summary.openItems }, at, atMs);
        tx.appendAudit({ type: 'audit.submitted', actorId: actor.ref, subjectId: auditId, detail: { actions: r.record.summary.actions, openItems: r.record.summary.openItems, answered: r.record.summary.answered }, at });
      });
    },

    returnToDraft(actor, auditId, body) {
      return mutate(actor, auditId, 'return', 'return', (record, ctx) => applyReturn(record, body, ctx), (tx, r, before, { at, atMs }) => {
        notify(tx, 'audit_returned', before, { audienceActorRef: before.surveyorRef }, {}, at, atMs);
        tx.appendAudit({ type: 'audit.returned', actorId: actor.ref, subjectId: auditId, detail: { returns: r.record.returns.length }, at });
      });
    },

    signOff(actor, auditId, body) {
      return mutate(actor, auditId, 'sign_off', 'sign_off', (record, ctx) => applySignOff(record, body, ctx), (tx, r, before, { at, atMs }) => {
        const params = { actions: r.record.summary.actions, openItems: r.record.summary.openItems };
        notify(tx, 'audit_signed_off', before, { audienceActorRef: before.surveyorRef }, params, at, atMs);
        notify(tx, 'audit_signed_off', before, { audienceRole: 'coordinator' }, params, at, atMs);
        tx.appendAudit({ type: 'audit.signed_off', actorId: actor.ref, subjectId: auditId, detail: { contentHash: r.record.signOff.contentHash, credentialRef: r.record.signOff.credentialRef, standard: before.standard.key, standardStatus: before.standard.status }, at });
      });
    },

    async report(actor, auditId) {
      if (!isRef(auditId)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'view_all') && !can(actor, 'view_own')) return deny(actor, 'report', auditId);
      const record = await store.getAudit(auditId);
      if (!record) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, record.jurisdiction)) return deny(actor, 'report', auditId, 'wrong_jurisdiction');
      if (!canSee(actor, record)) return deny(actor, 'report', auditId);
      const packConfig = packByKey.get(record.standard.key);
      if (!packConfig) return { ok: false, code: 'standard_unavailable' };
      return buildAuditReport(record, packConfig);
    },

    async listNotifications(actor, query = {}) {
      if (!known(actor)) return deny(actor, 'list_notifications', null);
      const limit = parseLimit(query.limit, 30);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      const items = await store.listNotifications({ role: actor.role, jurisdictionKey: scopeKey(actor), actorRef: actor.ref, limit });
      return { ok: true, items };
    },

    async auditLog(actor, query = {}) {
      if (!can(actor, 'view_audit_log')) return deny(actor, 'view_audit_log', null);
      const limit = parseLimit(query.limit, 100);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      const entries = await store.listAuditLog({ limit });
      return { ok: true, entries, verify: verifyAuditWindow(entries, sign) };
    },
  };
}
