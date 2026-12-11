/**
 * Complaint triage workflow (#2752): citizen submission, staff review, department
 * routing, tracking, corrections, appeals, notifications, retention and audit.
 *
 * It does not add a classifier or copy the existing rules. It connects:
 *   - src/services/multilingualComplaintTriageService.js (#2732): redaction, script
 *     detection, emergency and statutory rules, `triageComplaint`, the human review
 *     queue (`createReviewQueue`), `requestClosure`, the feedback store, the drift
 *     report and the audit-detail filter;
 *   - src/services/grievanceDepartmentRoutingService.js (#1445): its phrase rules,
 *     department catalogue and rule provenance, through complaintTriageRouting.js;
 *   - src/services/municipalGrievanceWorkflowService.js (#1669): once a person routes a
 *     complaint it becomes a municipal grievance with escalation stages, SLA due dates,
 *     reason codes, overdue detection and the citizen appeal rule;
 *   - complaintTriagePrivacy.js: name and address redaction on top of the core's.
 *
 * Rules:
 *   - Nothing is decided by the software. Routing, rejection, resolution, closure,
 *     corrections and appeals are each a human action with a written reason.
 *   - Urgent (emergency keyword or the citizen says someone is in danger) and statutory
 *     complaints need a supervisor at review, and a supervisor to reject or close.
 *   - An appeal is decided by a supervisor who did not make the appealed decision.
 *   - Raw complaint text is never stored. Text is redacted before storage, refused if
 *     personal data is still found, and erased on the retention schedule.
 *   - Staff and citizens are stored only as pseudonymous references.
 *
 * The store is MemoryComplaintTriageStore (complaintTriageMemoryStore.js) or the
 * Firestore store in api/_lib/complaintTriageStore.js. Errors are
 * ComplaintWorkflowError with a stable `code`; `statusForErrorCode` maps it to HTTP.
 */
import {
  CATEGORIES,
  ComplaintTriageError,
  MODEL_FAMILY,
  REVIEW_ROLES,
  RULES_VERSION,
  SCHEMA_VERSION,
  createAuditLog,
  createFeedbackStore,
  createReviewQueue,
  driftReport,
  requestClosure,
  stableHash,
  triageComplaint,
} from './multilingualComplaintTriageService.js';
import MunicipalGrievanceWorkflowService, { ESCALATION_STAGES, GRIEVANCE_STATUS, REASON_CODES } from './municipalGrievanceWorkflowService.js';
import { personalDataKeys, redactComplaintText, redactNote, residualPersonalData, toTriageText, withoutTokens } from './complaintTriagePrivacy.js';
import { KEYWORD_CLASSIFIER, createKeywordClassifier, routingEvidence, ruleForDepartment } from './complaintTriageRouting.js';
import { DEMO_COMPLAINT_AREAS } from '../data/complaintTriageAreas.js';

export const WORKFLOW_VERSION = 'complaint-triage-workflow-1.0.0';
export const WORKFLOW_SCHEMA_VERSION = 1;

export const STAFF_ROLES = Object.freeze(['triage_officer', 'supervisor', 'department_officer', 'auditor']);
export const ROLE_PERMISSIONS = Object.freeze({
  citizen: Object.freeze([]),
  triage_officer: Object.freeze(['list', 'review', 'corrections', 'department', 'close']),
  supervisor: Object.freeze(['list', 'review', 'review_urgent', 'corrections', 'department', 'close', 'appeals', 'audit', 'quality', 'retention']),
  department_officer: Object.freeze(['list', 'department']),
  auditor: Object.freeze(['list', 'audit', 'quality']),
});

export const NOTIFY_LANGUAGES = Object.freeze(['en', 'hi', 'bn', 'ta']);
export const CITIZEN_CATEGORIES = Object.freeze([...CATEGORIES, 'not_sure']);
export const LANDMARK_TYPES = Object.freeze(['none', 'school', 'hospital', 'market', 'residential_lane', 'main_road', 'park', 'public_office', 'other']);
export const STARTED_WHEN = Object.freeze(['today', 'this_week', 'this_month', 'longer']);
export const URGENCY_LEVELS = Object.freeze(['urgent', 'high', 'normal']);
export const QUEUES = Object.freeze(['review', 'department', 'appeals', 'corrections', 'decided', 'closed']);
export const REVIEW_DECISIONS = Object.freeze(['approve', 'correct', 'reject']);
export const TRIAGE_REJECT_REASONS = Object.freeze([REASON_CODES.LACK_OF_JURISDICTION, REASON_CODES.DUPLICATE_REPORT, REASON_CODES.INSUFFICIENT_EVIDENCE]);

/** Department actions and the municipal reason codes each accepts. START_WORK is added by this workflow. */
export const DEPARTMENT_ACTIONS = Object.freeze({
  START_WORK: Object.freeze([REASON_CODES.FIELD_INSPECTION_PENDING]),
  RETURN_FOR_INFO: Object.freeze([REASON_CODES.INSUFFICIENT_EVIDENCE, REASON_CODES.FIELD_INSPECTION_PENDING]),
  ESCALATE: Object.freeze([REASON_CODES.BUDGET_ALLOCATION_REQUIRED, REASON_CODES.LACK_OF_JURISDICTION, REASON_CODES.FIELD_INSPECTION_PENDING]),
  RESOLVE: Object.freeze([REASON_CODES.SATISFACTORILY_RESOLVED]),
  REJECT: Object.freeze([REASON_CODES.LACK_OF_JURISDICTION, REASON_CODES.DUPLICATE_REPORT, REASON_CODES.INSUFFICIENT_EVIDENCE]),
});
const NOTE_REQUIRED_ACTIONS = Object.freeze(['RETURN_FOR_INFO', 'RESOLVE', 'REJECT']);

/**
 * Placeholder time limits. They are not legal advice and need review by the
 * responsible department and a legal team before real use.
 */
export const WORKFLOW_POLICY = Object.freeze({
  descriptionMin: 10,
  descriptionMax: 1000,
  noteMin: 5,
  noteMax: 500,
  closeReasonMin: 10,
  appealGroundsMin: 15,
  appealGroundsMax: 1000,
  correctionTextMin: 10,
  correctionTextMax: 500,
  appealWindowDays: 30,
  maxAppeals: 2,
  maxOpenCorrections: 2,
  maxCorrections: 5,
  retention: Object.freeze({
    eraseTextDaysAfterFinal: 90,
    deleteRecordDaysAfterFinal: 365,
    withdrawnDeleteDays: 30,
    notificationDays: 90,
  }),
});

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTOR_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{2,63}$/;
const COMPLAINT_ID_RE = /^CT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const CLIENT_REQUEST_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.replace(/[IO]/g, '');
const REPLAY_NOTE = 'replayed from the stored decision';

/** Our status for each municipal grievance status, once a complaint is routed. */
const STATUS_BY_GRIEVANCE = Object.freeze({
  [GRIEVANCE_STATUS.SUBMITTED]: 'routed',
  [GRIEVANCE_STATUS.IN_PROGRESS]: 'in_progress',
  [GRIEVANCE_STATUS.RETURNED_FOR_INFO]: 'needs_information',
  [GRIEVANCE_STATUS.RESOLVED]: 'resolved',
  [GRIEVANCE_STATUS.REJECTED]: 'rejected_by_department',
  [GRIEVANCE_STATUS.APPEALED]: 'appealed',
  [GRIEVANCE_STATUS.CLOSED]: 'closed',
});

export const QUEUE_OF_STATUS = Object.freeze({
  awaiting_review: 'review',
  routed: 'department',
  in_progress: 'department',
  needs_information: 'department',
  appealed: 'appeals',
  rejected: 'decided',
  resolved: 'decided',
  rejected_by_department: 'decided',
  closed: 'closed',
  withdrawn: 'closed',
});

const DEPARTMENT_STATUSES = Object.freeze(['routed', 'in_progress', 'needs_information']);
const APPEALABLE_STATUSES = Object.freeze(['rejected', 'resolved', 'rejected_by_department']);
const CORRECTABLE_STATUSES = Object.freeze(['awaiting_review', ...DEPARTMENT_STATUSES]);
const ACTIONS_BY_STATUS = Object.freeze({
  routed: ['START_WORK', 'RETURN_FOR_INFO', 'ESCALATE', 'RESOLVE', 'REJECT'],
  in_progress: ['RETURN_FOR_INFO', 'ESCALATE', 'RESOLVE', 'REJECT'],
  needs_information: ['START_WORK', 'ESCALATE', 'RESOLVE', 'REJECT'],
});
const TIMELINE_BY_ACTION = Object.freeze({
  START_WORK: 'work_started',
  RETURN_FOR_INFO: 'information_requested',
  ESCALATE: 'escalated',
  RESOLVE: 'resolved',
  REJECT: 'rejected_by_department',
});
const MUNICIPAL_ROLE = Object.freeze({ triage_officer: 'OFFICER', department_officer: 'OFFICER', supervisor: 'ZONAL_OFFICER' });

const STATUS_BY_CODE = Object.freeze({
  invalid_input: 400,
  personal_data_rejected: 400,
  personal_data_remaining: 400,
  note_required: 400,
  invalid_decision: 400,
  invalid_reason_code: 400,
  invalid_category: 400,
  invalid_department: 400,
  invalid_ward: 400,
  correction_required: 400,
  invalid_query: 400,
  invalid_cursor: 400,
  invalid_id: 400,
  unauthenticated: 401,
  forbidden: 403,
  jurisdiction_forbidden: 403,
  four_eyes: 403,
  supervisor_required: 403,
  own_complaint: 403,
  human_required: 403,
  not_found: 404,
  bad_state: 409,
  version_conflict: 409,
  idempotency_conflict: 409,
  already_exists: 409,
  appeal_window_closed: 409,
  appeal_limit_reached: 409,
  closure_not_allowed_yet: 409,
  no_suggestion: 409,
  correction_limit_reached: 409,
  max_escalation_reached: 409,
  not_pending: 409,
  no_open_appeal: 409,
  storage_full: 503,
  storage_unavailable: 503,
});

export function statusForErrorCode(code) {
  return STATUS_BY_CODE[code] || 400;
}

export function isKnownErrorCode(code) {
  return Object.prototype.hasOwnProperty.call(STATUS_BY_CODE, code);
}

export class ComplaintWorkflowError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'ComplaintWorkflowError';
    this.code = code;
    if (details) this.details = details;
  }
}

function fail(code, message, details) {
  throw new ComplaintWorkflowError(code, message, details);
}

export function can(role, permission) {
  return (ROLE_PERMISSIONS[role] || []).includes(permission);
}

const clone = (value) => JSON.parse(JSON.stringify(value));

/** JSON with sorted keys, so the same submission always hashes the same. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/** Core and municipal errors keep their meaning but get this workflow's codes. */
const CORE_CODE = Object.freeze({ duplicate: 'already_exists', not_appealable: 'bad_state', invalid_role: 'forbidden', already_appealed: 'bad_state' });
function core(work) {
  try {
    return work();
  } catch (err) {
    if (err instanceof ComplaintTriageError) fail(CORE_CODE[err.code] || err.code, err.message);
    throw err;
  }
}

const MUNICIPAL_CODE = Object.freeze({
  UNAUTHORIZED: 'forbidden',
  INVALID_REASON_CODE: 'invalid_reason_code',
  MAX_ESCALATION_REACHED: 'max_escalation_reached',
  UNKNOWN_ACTION: 'invalid_decision',
  NOT_FOUND: 'not_found',
  FORBIDDEN: 'forbidden',
  APPEAL_PRECONDITION_FAILED: 'bad_state',
  INSUFFICIENT_GROUNDS: 'note_required',
  INVALID_INPUT: 'invalid_input',
});
function municipal(result) {
  if (!result || !result.success) fail(MUNICIPAL_CODE[result && result.code] || 'bad_state', result && result.message);
  return result;
}

/** A fresh municipal grievance service holding copies of stored grievance records. */
function grievanceServiceWith(records) {
  const service = new MunicipalGrievanceWorkflowService();
  for (const record of records) service.grievances.set(record.grievanceId, clone(record));
  return service;
}

function defaultRandomIndex(n) {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoApi.getRandomValues(buf);
    return buf[0] % n;
  }
  return Math.floor(Math.random() * n);
}

export function validateAreas(areas) {
  if (!Array.isArray(areas) || areas.length === 0) throw new TypeError('areas must be a non-empty array');
  const ids = new Set();
  for (const area of areas) {
    if (!area || typeof area.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(area.id) || ids.has(area.id)) throw new TypeError('each area needs a unique lowercase id');
    ids.add(area.id);
    if (!Array.isArray(area.wards) || area.wards.length === 0) throw new TypeError(`area ${area.id} needs wards`);
    for (const ward of area.wards) {
      if (!ward || typeof ward.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,31}$/.test(ward.id)) throw new TypeError(`area ${area.id} has an invalid ward id`);
      if (!ward.departments || typeof ward.departments !== 'object') throw new TypeError(`ward ${ward.id} needs departments`);
    }
  }
  return areas;
}

function validateModel(model) {
  if (model === null || model === undefined) return null;
  if (typeof model !== 'object' || model.family !== MODEL_FAMILY || !Array.isArray(model.categories) || !model.trainedScripts || typeof model.version !== 'string') {
    throw new TypeError('model must be a model from trainNaiveBayes (with fitTemperature for calibration)');
  }
  if (!model.categories.every((c) => CATEGORIES.includes(c))) throw new TypeError('model categories must be core categories');
  return model;
}

/* ------------------------------------------------------------------ input checks */

function detail(field, code) {
  return { field, code };
}

function pickEnum(value, allowed, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return allowed.includes(value) ? value : undefined;
}

const SUBMIT_FIELDS = Object.freeze(['jurisdiction', 'wardId', 'citizenCategory', 'landmarkType', 'startedWhen', 'danger', 'description', 'notifyLanguage', 'clientRequestId', 'consent']);

function checkBodyObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('invalid_input', 'Request body must be an object.');
  const personal = personalDataKeys(body);
  if (personal.length) fail('personal_data_rejected', 'Do not send names, contact details, addresses or photos.', personal.slice(0, 5).map((f) => detail(f, 'personal_data')));
}

function checkAllowedKeys(body, allowed) {
  const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
  if (unknown.length) fail('invalid_input', 'Unknown fields.', unknown.slice(0, 5).map((f) => detail(f, 'unknown_field')));
}

/** A redacted free-text field. Refused when personal data is still found after redaction. */
function redactedField(value, field, { min, max, required = true }) {
  if (value === undefined || value === null || value === '') {
    if (required) fail('note_required', `${field} is required.`, [detail(field, 'required')]);
    return null;
  }
  if (typeof value !== 'string') fail('invalid_input', `${field} must be text.`, [detail(field, 'invalid_format')]);
  const trimmed = value.trim();
  if (trimmed.length < min) fail('note_required', `${field} is too short.`, [detail(field, 'too_short')]);
  if (trimmed.length > max) fail('invalid_input', `${field} is too long.`, [detail(field, 'too_long')]);
  const red = redactNote(trimmed, max);
  if (red.remaining.length) fail('personal_data_remaining', 'Remove identity numbers or contact details from the text.', [detail(field, 'personal_data')]);
  return red.text;
}

/* ------------------------------------------------------------------ the workflow */

export function createComplaintTriageWorkflow({
  store,
  areas = DEMO_COMPLAINT_AREAS,
  model = null,
  policy: overrides = {},
  clock = () => Date.now(),
  hash = stableHash,
  randomIndex = defaultRandomIndex,
} = {}) {
  if (!store) throw new TypeError('store is required');
  validateAreas(areas);
  const trainedModel = validateModel(model);
  const policy = { ...WORKFLOW_POLICY, ...overrides, retention: { ...WORKFLOW_POLICY.retention, ...(overrides.retention || {}) } };
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const keywordClassify = createKeywordClassifier();
  const classifierInfo = trainedModel
    ? { mode: 'model', modelVersion: trainedModel.version, calibrated: Boolean(trainedModel.calibration), scripts: Object.keys(trainedModel.trainedScripts).filter((s) => trainedModel.trainedScripts[s] >= 10).sort() }
    : { mode: 'keyword_rules', source: KEYWORD_CLASSIFIER.source, calibrated: false, scripts: [...KEYWORD_CLASSIFIER.scripts] };

  const now = () => {
    const ms = clock();
    return { ms, iso: new Date(ms).toISOString() };
  };

  function newComplaintId() {
    const part = () => Array.from({ length: 4 }, () => ID_ALPHABET[randomIndex(ID_ALPHABET.length)]).join('');
    return `CT-${part()}-${part()}-${part()}`;
  }

  function newNotificationId() {
    return `ntf-${Array.from({ length: 16 }, () => ID_ALPHABET[randomIndex(ID_ALPHABET.length)]).join('').toLowerCase()}`;
  }

  /* ---------------------------------------------------------------- actors */

  function checkActor(actor) {
    if (!actor || actor.type !== 'human' || typeof actor.id !== 'string' || !ACTOR_RE.test(actor.id)) fail('unauthenticated', 'Sign in to continue.');
    const role = STAFF_ROLES.includes(actor.role) ? actor.role : 'citizen';
    const scope = typeof actor.jurisdiction === 'string' ? actor.jurisdiction.trim() : '';
    return { type: 'human', id: actor.id, role, scope };
  }

  function requirePermission(actor, permission) {
    if (!can(actor.role, permission)) fail('forbidden', 'Your role does not allow this action.');
  }

  const inScope = (actor, jurisdiction) => actor.scope === '*' || actor.scope === jurisdiction;

  function scopedJurisdictions(actor, requested) {
    const all = actor.scope === '*' ? areas.map((a) => a.id) : areaById.has(actor.scope) ? [actor.scope] : [];
    if (!all.length) fail('jurisdiction_forbidden', 'Your account has no area assigned.');
    if (requested === undefined || requested === null || requested === '') return all;
    if (!areaById.has(requested)) fail('invalid_input', 'Unknown area.', [detail('jurisdiction', 'invalid_area')]);
    if (!all.includes(requested)) fail('jurisdiction_forbidden', 'This area is outside your assignment.');
    return [requested];
  }

  function requireStaffAccess(actor, record, permission) {
    requirePermission(actor, permission);
    if (!inScope(actor, record.jurisdiction)) fail('jurisdiction_forbidden', 'This complaint is outside your area.');
    if (record.ownerRef && record.ownerRef === actor.id) fail('own_complaint', 'You cannot act on your own complaint.');
  }

  function requireOwner(actor, record) {
    if (!record.ownerRef || record.ownerRef !== actor.id) fail('not_found', 'Complaint not found.');
  }

  function checkExpectedVersion(body, record) {
    if (body.expectedVersion === undefined) return;
    if (!Number.isInteger(body.expectedVersion)) fail('invalid_input', 'expectedVersion must be an integer.', [detail('expectedVersion', 'invalid_format')]);
    if (body.expectedVersion !== record.version) fail('version_conflict', 'Someone else changed this complaint. Reload it.');
  }

  /* ---------------------------------------------------------------- triage */

  function wardTable(area) {
    return Object.fromEntries(area.wards.map((w) => [w.id, { departments: { ...w.departments } }]));
  }

  function runTriage(id, redactedText, area, wardId) {
    const input = { complaintId: id, text: toTriageText(redactedText), ...(wardId ? { wardId } : {}) };
    const options = trainedModel
      ? { model: trainedModel, jurisdiction: wardTable(area) }
      : { jurisdiction: wardTable(area), classify: keywordClassify, classifyScripts: KEYWORD_CLASSIFIER.scripts };
    const kept = { ...core(() => triageComplaint(input, options)) };
    // The workflow stores the redacted text once, in `description`; the core's copy and id are not kept.
    delete kept.trainingCandidate;
    delete kept.complaintId;
    return kept;
  }

  function urgencyOf(triage, danger) {
    const sources = [];
    if (triage.rules.emergencyHits.length) sources.push('emergency_keyword');
    if (danger) sources.push('citizen_reported_danger');
    if (triage.rules.statutoryCategories.length) sources.push('statutory_category');
    const level = sources.includes('emergency_keyword') || sources.includes('citizen_reported_danger') ? 'urgent' : sources.length ? 'high' : 'normal';
    return { level, sources };
  }

  /** The suggestion can be approved as is only when it names a department. */
  function usableSuggestion(record) {
    const s = record.triage.suggestion;
    return Boolean(s && s.department && s.confidence > 0);
  }

  function applyTriage(record, area) {
    const triage = runTriage(record.id, record.description.text, area, record.wardId);
    record.triage = triage;
    record.routingEvidence = routingEvidence(toTriageText(record.description.text), area);
    record.urgency = urgencyOf(triage, record.form.danger);
    record.description.script = triage.language.script;
    record.description.candidates = triage.language.candidates;
    record.description.mixed = triage.language.mixed;
    record.review.requiredRole = record.urgency.level === 'normal' && !record.review.reopenedByAppeal ? 'triage_officer' : 'supervisor';
    const cat = record.form.citizenCategory;
    record.flags = triage.suggestion && cat !== 'not_sure' && triage.suggestion.confidence > 0 && triage.suggestion.category !== cat ? ['citizen_category_differs'] : [];
  }

  /* ---------------------------------------------------------------- derived fields */

  function retentionOf(record) {
    const r = policy.retention;
    const since = Date.parse(record.statusSince);
    let base = null;
    if (record.status === 'withdrawn') {
      return { finalAt: record.statusSince, eraseAt: record.statusSince, deleteAt: new Date(since + r.withdrawnDeleteDays * DAY_MS).toISOString() };
    }
    if (record.status === 'closed') base = since;
    else if (APPEALABLE_STATUSES.includes(record.status)) base = record.appealCount >= policy.maxAppeals ? since : since + policy.appealWindowDays * DAY_MS;
    if (base === null) return { finalAt: null, eraseAt: null, deleteAt: null };
    return {
      finalAt: new Date(base).toISOString(),
      eraseAt: new Date(base + r.eraseTextDaysAfterFinal * DAY_MS).toISOString(),
      deleteAt: new Date(base + r.deleteRecordDaysAfterFinal * DAY_MS).toISOString(),
    };
  }

  function withDerivedFields(record, nowIso) {
    const retention = retentionOf(record);
    const due = retention.finalAt === null ? null : Date.parse(record.description.erased ? retention.deleteAt : retention.eraseAt);
    const openCorrections = record.corrections.filter((c) => c.status === 'open').length;
    return {
      ...record,
      updatedAt: nowIso,
      listKey: `${record.jurisdiction}|${QUEUE_OF_STATUS[record.status]}`,
      correctionKey: openCorrections ? `${record.jurisdiction}|open` : null,
      reviewedKey: record.quality ? `${record.jurisdiction}|reviewed` : null,
      retention: { ...retention, erasedAt: record.description.erasedAt || null },
      retentionDueAtMs: due,
    };
  }

  function setStatus(record, status, nowIso) {
    if (record.status !== status) {
      record.status = status;
      record.statusSince = nowIso;
    }
  }

  function syncFromGrievance(record, nowIso) {
    setStatus(record, STATUS_BY_GRIEVANCE[record.grievance.status] || 'in_progress', nowIso);
  }

  /** Remove every stored free text. Categories, dates and outcomes stay for the audit trail. */
  function eraseText(record, nowIso) {
    record.description.text = null;
    record.description.additions = record.description.additions.map((a) => ({ ...a, text: null }));
    record.description.erased = true;
    record.description.erasedAt = nowIso;
    record.triage.explanation = [];
    record.corrections = record.corrections.map((c) => ({ ...c, text: null, note: null }));
    if (record.review.decision) record.review.decision.note = null;
    record.review.history = record.review.history.map((h) => ({ ...h, note: null }));
    record.actions = record.actions.map((a) => ({ ...a, note: null }));
    if (record.appeal) record.appeal = { ...record.appeal, grounds: null, note: null };
    record.pastAppeals = record.pastAppeals.map((a) => ({ ...a, grounds: null, note: null }));
    if (record.grievance) {
      record.grievance.appeals = (record.grievance.appeals || []).map((a) => ({ ...a, grounds: '' }));
      record.grievance.auditTrail = (record.grievance.auditTrail || []).map((e) => (e.event === 'APPEAL_FILED' ? { ...e, notes: '' } : e));
    }
  }

  /* ---------------------------------------------------------------- audit */

  async function auditOps(jurisdiction, events, at) {
    const head = await store.get('auditHeads', jurisdiction);
    let prev = head ? { seq: head.seq, hash: head.hash } : { seq: 0, hash: 'genesis' };
    const ops = [];
    for (const event of events) {
      // The core audit log's detail filter drops personal-looking keys and long values.
      const filtered = createAuditLog().append(event.type, event.actorId, event.subjectId, event.detail || {}, at).detail;
      const body = {
        seq: prev.seq + 1,
        at,
        type: event.type,
        actorId: String(event.actorId).slice(0, 64),
        subjectId: String(event.subjectId).slice(0, 64),
        detail: filtered,
        prevHash: prev.hash,
      };
      const entryHash = hash(JSON.stringify(body));
      ops.push({ op: 'create', collection: 'auditEntries', doc: { id: `${jurisdiction}.${String(body.seq).padStart(10, '0')}`, version: 1, updatedAt: at, jurisdiction, ...body, hash: entryHash } });
      prev = { seq: body.seq, hash: entryHash };
    }
    ops.push(head
      ? { op: 'replace', collection: 'auditHeads', expectedVersion: head.version, doc: { id: jurisdiction, version: head.version + 1, updatedAt: at, seq: prev.seq, hash: prev.hash } }
      : { op: 'create', collection: 'auditHeads', doc: { id: jurisdiction, version: 1, updatedAt: at, seq: prev.seq, hash: prev.hash } });
    return ops;
  }

  function verifyAuditEntries(entries) {
    let prev = null;
    for (const entry of entries) {
      const { seq, at, type, actorId, subjectId, detail: d, prevHash } = entry;
      const body = { seq, at, type, actorId, subjectId, detail: d, prevHash };
      if (hash(JSON.stringify(body)) !== entry.hash) return { ok: false, brokenAt: seq, checked: entries.length };
      if (prev && (seq !== prev.seq + 1 || prevHash !== prev.hash)) return { ok: false, brokenAt: seq, checked: entries.length };
      if (!prev && seq === 1 && prevHash !== 'genesis') return { ok: false, brokenAt: seq, checked: entries.length };
      prev = entry;
    }
    return { ok: true, brokenAt: null, checked: entries.length };
  }

  /* ---------------------------------------------------------------- notifications */

  function notificationOps(record, items, t) {
    return items.map(({ to, messageKey, params }) => ({
      op: 'create',
      collection: 'notifications',
      doc: {
        id: newNotificationId(),
        version: 1,
        updatedAt: t.iso,
        createdAt: t.iso,
        expiresAtMs: t.ms + policy.retention.notificationDays * DAY_MS,
        recipientKey: to === 'owner' ? `owner|${record.ownerRef}` : `staff|${record.jurisdiction}|${to}`,
        complaintId: record.id,
        jurisdiction: record.jurisdiction,
        language: to === 'owner' ? record.form.notifyLanguage : null,
        messageKey,
        params: params || {},
        read: false,
      },
    })).filter((op) => !op.doc.recipientKey.endsWith('|null'));
  }

  /* ---------------------------------------------------------------- commits */

  function mapStoreError(err) {
    if (err instanceof ComplaintWorkflowError) return err;
    if (err && typeof err.code === 'string' && STATUS_BY_CODE[err.code]) return new ComplaintWorkflowError(err.code, err.message);
    return err;
  }

  /**
   * Read, change and write one complaint, with its notifications and audit entries, in
   * one commit. A concurrent change makes the commit fail; the step is then run again
   * on the new state (all checks included), at most three times.
   */
  async function mutate(id, work) {
    if (typeof id !== 'string' || !COMPLAINT_ID_RE.test(id)) fail('not_found', 'Complaint not found.');
    for (let attempt = 0; ; attempt += 1) {
      const t = now();
      const current = await store.get('complaints', id);
      if (!current) fail('not_found', 'Complaint not found.');
      const plan = work(clone(current), t);
      if (plan.noop) return plan;
      let ops;
      if (plan.remove) {
        ops = [{ op: 'delete', collection: 'complaints', id, expectedVersion: current.version }];
        const receipt = current.receiptId ? await store.get('receipts', current.receiptId) : null;
        if (receipt) ops.push({ op: 'delete', collection: 'receipts', id: receipt.id, expectedVersion: receipt.version });
      } else {
        const next = withDerivedFields({ ...plan.record, version: current.version + 1 }, t.iso);
        plan.record = next;
        ops = [{ op: 'replace', collection: 'complaints', expectedVersion: current.version, doc: next }];
        if (plan.removeReceipt && current.receiptId) {
          const receipt = await store.get('receipts', current.receiptId);
          if (receipt) ops.push({ op: 'delete', collection: 'receipts', id: receipt.id, expectedVersion: receipt.version });
        }
        ops.push(...notificationOps(next, plan.notify || [], t));
      }
      ops.push(...(await auditOps(current.jurisdiction, plan.audit || [], t.iso)));
      try {
        await store.commit(ops);
        return plan;
      } catch (err) {
        if (err && err.code === 'version_conflict' && attempt < 2) continue;
        throw mapStoreError(err);
      }
    }
  }

  async function load(id) {
    if (typeof id !== 'string' || !COMPLAINT_ID_RE.test(id)) fail('not_found', 'Complaint not found.');
    const record = await store.get('complaints', id);
    if (!record) fail('not_found', 'Complaint not found.');
    return record;
  }

  /* ---------------------------------------------------------------- views */

  function appealDeadline(record) {
    if (!APPEALABLE_STATUSES.includes(record.status)) return null;
    return new Date(Date.parse(record.statusSince) + policy.appealWindowDays * DAY_MS).toISOString();
  }

  /** The appeal decider made neither the appealed decision nor an earlier appeal decision. */
  function independentOfAppeal(record, actor) {
    if (record.appeal && record.appeal.appealedDecisionBy === actor.id) return false;
    return !record.pastAppeals.some((a) => a.decidedBy === actor.id);
  }

  function closable(record, nowMs) {
    if (!APPEALABLE_STATUSES.includes(record.status)) return false;
    if (record.citizenConfirmed || record.appealCount >= policy.maxAppeals) return true;
    return nowMs >= Date.parse(appealDeadline(record));
  }

  function citizenActions(record, nowMs) {
    const open = record.corrections.filter((c) => c.status === 'open').length;
    const correctable = CORRECTABLE_STATUSES.includes(record.status) && open < policy.maxOpenCorrections && record.corrections.length < policy.maxCorrections;
    const deadline = appealDeadline(record);
    return {
      canCorrectCategoryOrWard: correctable && record.status === 'awaiting_review',
      canAddDetails: correctable,
      canAppeal: Boolean(deadline) && nowMs <= Date.parse(deadline) && record.appealCount < policy.maxAppeals,
      appealUntil: deadline,
      canConfirmResolution: record.status === 'resolved' && !record.citizenConfirmed,
      canWithdraw: record.status !== 'withdrawn',
      withdrawDeletesNow: record.review.status === 'pending' && !record.grievance && record.review.history.length === 0,
    };
  }

  function citizenView(record, nowMs) {
    return {
      id: record.id,
      trackingCode: record.id,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      status: record.status,
      statusSince: record.statusSince,
      jurisdiction: record.jurisdiction,
      wardId: record.routing ? record.routing.wardId : record.wardId,
      citizenCategory: record.form.citizenCategory,
      category: record.routing ? record.routing.category : null,
      department: record.routing ? record.routing.department : null,
      urgency: record.urgency.level,
      urgencySources: record.urgency.sources,
      notifyLanguage: record.form.notifyLanguage,
      description: {
        text: record.description.text,
        erased: record.description.erased,
        redactionCounts: record.description.redactionCounts,
        additions: record.description.additions.map((a) => ({ at: a.at, text: a.text })),
      },
      explanation: {
        reasons: record.triage.reasons,
        flags: record.triage.flags,
        rejectReason: record.review.decision && record.review.decision.decision === 'reject' ? record.review.decision.reasonCode : null,
        everyDecisionByAPerson: true,
      },
      stage: record.grievance ? record.grievance.currentStage : null,
      dueAt: record.grievance && DEPARTMENT_STATUSES.includes(record.status) ? record.grievance.targetDueAt : null,
      timeline: record.timeline,
      appeal: record.appeal ? { kind: record.appeal.kind, status: record.appeal.status, filedAt: record.appeal.filedAt, decidedAt: record.appeal.decidedAt || null } : null,
      appealCount: record.appealCount,
      corrections: record.corrections.map((c) => ({ id: c.id, field: c.field, status: c.status, at: c.at, proposedCategory: c.proposedCategory, proposedWardId: c.proposedWardId })),
      citizenConfirmed: record.citizenConfirmed,
      actions: citizenActions(record, nowMs),
      retention: record.retention,
    };
  }

  function staffActions(record, actor, nowMs) {
    const own = record.ownerRef && record.ownerRef === actor.id;
    const out = { review: [], corrections: false, department: [], appeal: false, close: false };
    if (own || !inScope(actor, record.jurisdiction)) return out;
    if (record.status === 'awaiting_review' && can(actor.role, 'review') && (record.review.requiredRole !== 'supervisor' || actor.role === 'supervisor')) {
      out.review = usableSuggestion(record) && record.wardId ? ['approve', 'correct', 'reject'] : ['correct', 'reject'];
    }
    out.corrections = can(actor.role, 'corrections') && record.corrections.some((c) => c.status === 'open');
    if (DEPARTMENT_STATUSES.includes(record.status) && can(actor.role, 'department')) {
      out.department = ACTIONS_BY_STATUS[record.status].filter((a) => {
        if (a === 'ESCALATE' && record.grievance.currentStage === ESCALATION_STAGES.APPELLATE_AUTHORITY) return false;
        if (a === 'REJECT' && record.urgency.level !== 'normal' && actor.role !== 'supervisor') return false;
        return true;
      });
    }
    out.appeal = record.status === 'appealed' && can(actor.role, 'appeals') && Boolean(record.appeal) && independentOfAppeal(record, actor);
    out.close = can(actor.role, 'close') && closable(record, nowMs) && (record.urgency.level === 'normal' || actor.role === 'supervisor');
    return out;
  }

  const who = (ref, actor) => (ref && ref === actor.id ? 'you' : ref ? 'other' : null);

  function staffView(record, actor, nowMs, overdue) {
    const area = areaById.get(record.jurisdiction);
    return {
      ...citizenView(record, nowMs),
      wardId: record.wardId,
      ownedByYou: Boolean(record.ownerRef && record.ownerRef === actor.id),
      ownerRemoved: !record.ownerRef,
      form: { ...record.form },
      flags: record.flags,
      description: { ...record.description },
      triage: record.triage,
      classifier: record.classifier,
      routingEvidence: record.routingEvidence,
      suggestedRule: record.triage.suggestion && record.triage.suggestion.department ? ruleForDepartment(record.triage.suggestion.department, area) : null,
      review: {
        requiredRole: record.review.requiredRole,
        status: record.review.status,
        reopenedByAppeal: Boolean(record.review.reopenedByAppeal),
        decision: record.review.decision ? { ...record.review.decision, by: who(record.review.decision.by, actor) } : null,
        history: record.review.history.map((h) => ({ ...h, by: who(h.by, actor) })),
      },
      routing: record.routing,
      grievance: record.grievance
        ? { stage: record.grievance.currentStage, status: record.grievance.status, dueAt: record.grievance.targetDueAt, overdue: Boolean(overdue), appeals: record.grievance.appeals.length }
        : null,
      actionsLog: record.actions.map((a) => ({ ...a, by: who(a.by, actor) })),
      corrections: record.corrections.map((c) => ({ ...c, decidedBy: who(c.decidedBy, actor) })),
      appeal: record.appeal ? { ...record.appeal, appealedDecisionBy: who(record.appeal.appealedDecisionBy, actor), decidedBy: who(record.appeal.decidedBy, actor) } : null,
      closure: record.closure ? { ...record.closure, by: who(record.closure.by, actor) } : null,
      available: staffActions(record, actor, nowMs),
    };
  }

  function overdueIds(records, nowMs) {
    const withGrievance = records.filter((r) => r.grievance);
    if (!withGrievance.length) return new Set();
    const service = grievanceServiceWith(withGrievance.map((r) => r.grievance));
    return new Set(service.evaluateOverdueStatus(new Date(nowMs)).map((o) => o.grievanceId));
  }

  function staffListItem(record, overdue) {
    const s = record.triage.suggestion;
    return {
      id: record.id,
      version: record.version,
      status: record.status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      jurisdiction: record.jurisdiction,
      wardId: record.wardId,
      urgency: record.urgency.level,
      requiredRole: record.review.requiredRole,
      queue: record.triage.queue,
      suggestion: s ? { category: s.category, confidence: s.confidence, department: s.department, calibrated: s.calibrated } : null,
      category: record.routing ? record.routing.category : null,
      department: record.routing ? record.routing.department : null,
      script: record.description.script,
      openCorrections: record.corrections.filter((c) => c.status === 'open').length,
      appeal: record.appeal ? record.appeal.status : null,
      stage: record.grievance ? record.grievance.currentStage : null,
      overdue: Boolean(overdue),
    };
  }

  const URGENCY_RANK = { urgent: 0, high: 1, normal: 2 };

  /* ---------------------------------------------------------------- operations */

  function config() {
    return {
      service: 'complaint-triage',
      workflowVersion: WORKFLOW_VERSION,
      rulesVersion: RULES_VERSION,
      coreSchemaVersion: SCHEMA_VERSION,
      areas: areas.map((a) => ({
        id: a.id,
        synthetic: Boolean(a.synthetic),
        wards: a.wards.map((w) => w.id),
        // The departments a reviewer can route to in each ward (the general desk is always allowed).
        wardDepartments: Object.fromEntries(a.wards.map((w) => [w.id, [...new Set([...Object.values(w.departments), 'dept.general'])].sort()])),
      })),
      categories: CATEGORIES,
      citizenCategories: CITIZEN_CATEGORIES,
      landmarkTypes: LANDMARK_TYPES,
      startedWhen: STARTED_WHEN,
      notifyLanguages: NOTIFY_LANGUAGES,
      urgencyLevels: URGENCY_LEVELS,
      reviewDecisions: REVIEW_DECISIONS,
      triageRejectReasons: TRIAGE_REJECT_REASONS,
      departmentActions: DEPARTMENT_ACTIONS,
      departments: [...new Set(areas.flatMap((a) => a.wards.flatMap((w) => Object.values(w.departments))))].sort(),
      classifier: classifierInfo,
      policy: {
        descriptionMin: policy.descriptionMin,
        descriptionMax: policy.descriptionMax,
        appealWindowDays: policy.appealWindowDays,
        maxAppeals: policy.maxAppeals,
        retention: policy.retention,
      },
    };
  }

  async function submitComplaint(rawActor, body) {
    const actor = checkActor(rawActor);
    checkBodyObject(body);
    checkAllowedKeys(body, SUBMIT_FIELDS);
    const errors = [];
    const area = areaById.get(body.jurisdiction);
    if (!area) errors.push(detail('jurisdiction', 'invalid_area'));
    const wardId = body.wardId === undefined || body.wardId === null || body.wardId === '' ? null : body.wardId;
    if (area && wardId !== null && !area.wards.some((w) => w.id === wardId)) errors.push(detail('wardId', 'invalid_ward'));
    const citizenCategory = pickEnum(body.citizenCategory, CITIZEN_CATEGORIES, 'not_sure');
    if (!citizenCategory) errors.push(detail('citizenCategory', 'invalid_choice'));
    const landmarkType = pickEnum(body.landmarkType, LANDMARK_TYPES, 'none');
    if (!landmarkType) errors.push(detail('landmarkType', 'invalid_choice'));
    const startedWhen = pickEnum(body.startedWhen, STARTED_WHEN, null);
    if (!startedWhen) errors.push(detail('startedWhen', 'required'));
    if (body.danger !== undefined && typeof body.danger !== 'boolean') errors.push(detail('danger', 'invalid_choice'));
    const notifyLanguage = pickEnum(body.notifyLanguage, NOTIFY_LANGUAGES, 'en');
    if (!notifyLanguage) errors.push(detail('notifyLanguage', 'invalid_choice'));
    if (typeof body.clientRequestId !== 'string' || !CLIENT_REQUEST_RE.test(body.clientRequestId)) errors.push(detail('clientRequestId', 'invalid_format'));
    if (body.consent !== true) errors.push(detail('consent', 'consent_required'));
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (typeof body.description !== 'string' || description.length < policy.descriptionMin) errors.push(detail('description', 'too_short'));
    else if (description.length > policy.descriptionMax) errors.push(detail('description', 'too_long'));
    if (errors.length) fail('invalid_input', 'Check the highlighted fields.', errors);

    const red = redactComplaintText(description);
    const remaining = residualPersonalData(red.text);
    if (remaining.length) fail('personal_data_remaining', 'Remove identity numbers or contact details from the description.', [detail('description', 'personal_data')]);
    if (withoutTokens(red.text).length < policy.descriptionMin) fail('invalid_input', 'Describe the problem itself, not only names or numbers.', [detail('description', 'too_short_after_redaction')]);

    const form = { citizenCategory, landmarkType, startedWhen, danger: body.danger === true, notifyLanguage };
    const receiptId = `rcpt-${hash(`${actor.id}|${body.clientRequestId}`)}`;
    const payloadHash = hash(stableStringify({ jurisdiction: area.id, wardId, form, description }));

    for (let attempt = 0; ; attempt += 1) {
      const t = now();
      const receipt = await store.get('receipts', receiptId);
      if (receipt) {
        if (receipt.payloadHash !== payloadHash) fail('idempotency_conflict', 'This request id was already used for a different complaint.');
        const existing = await store.get('complaints', receipt.complaintId);
        if (!existing) fail('not_found', 'Complaint not found.');
        return { replay: true, complaint: citizenView(existing, t.ms) };
      }
      const id = newComplaintId();
      const record = {
        id,
        version: 1,
        schemaVersion: WORKFLOW_SCHEMA_VERSION,
        workflowVersion: WORKFLOW_VERSION,
        jurisdiction: area.id,
        wardId,
        ownerRef: actor.id,
        receiptId,
        createdAt: t.iso,
        status: 'awaiting_review',
        statusSince: t.iso,
        form,
        description: { text: red.text, length: red.text.length, redactionCounts: red.counts, script: null, candidates: [], mixed: false, erased: false, erasedAt: null, additions: [] },
        classifier: classifierInfo,
        review: { requiredRole: 'triage_officer', status: 'pending', decision: null, history: [], reopenedByAppeal: false },
        routing: null,
        grievance: null,
        quality: null,
        actions: [],
        corrections: [],
        appeal: null,
        pastAppeals: [],
        appealCount: 0,
        citizenConfirmed: false,
        closure: null,
        flags: [],
        timeline: [{ at: t.iso, event: 'submitted' }],
      };
      applyTriage(record, area);
      const doc = withDerivedFields(record, t.iso);
      const staffRoles = doc.review.requiredRole === 'supervisor' ? ['supervisor'] : ['triage_officer', 'supervisor'];
      const ops = [
        { op: 'create', collection: 'complaints', doc },
        { op: 'create', collection: 'receipts', doc: { id: receiptId, version: 1, updatedAt: t.iso, complaintId: id, payloadHash } },
        ...notificationOps(doc, [
          { to: 'owner', messageKey: 'submitted', params: { urgency: doc.urgency.level } },
          ...staffRoles.map((role) => ({ to: role, messageKey: doc.urgency.level === 'urgent' ? 'staff_new_urgent' : 'staff_new', params: { urgency: doc.urgency.level } })),
        ], t),
        ...(await auditOps(area.id, [{
          type: 'complaint.submitted',
          actorId: actor.id,
          subjectId: id,
          detail: {
            urgency: doc.urgency.level,
            queue: doc.triage.queue,
            script: doc.description.script,
            requiredRole: doc.review.requiredRole,
            suggested: doc.triage.suggestion ? doc.triage.suggestion.category : 'none',
            redactions: Object.values(red.counts).reduce((a, b) => a + b, 0),
          },
        }], t.iso)),
      ];
      try {
        await store.commit(ops);
        return { replay: false, complaint: citizenView(doc, t.ms) };
      } catch (err) {
        if (err && (err.code === 'already_exists' || err.code === 'version_conflict') && attempt < 2) continue;
        throw mapStoreError(err);
      }
    }
  }

  async function listMine(rawActor, { cursor, limit } = {}) {
    const actor = checkActor(rawActor);
    const t = now();
    const page = await store.list('complaints', { where: { ownerRef: actor.id }, limit: limit || 20, cursor: cursor || null });
    return { items: page.items.map((r) => citizenView(r, t.ms)), nextCursor: page.nextCursor };
  }

  /** Owners get the citizen view; staff in the area get the staff view unless they ask for `as: 'citizen'` on their own complaint. */
  async function getComplaint(rawActor, id, { as } = {}) {
    const actor = checkActor(rawActor);
    const record = await load(id);
    const t = now();
    const owner = Boolean(record.ownerRef && record.ownerRef === actor.id);
    if (owner && (as === 'citizen' || !can(actor.role, 'list'))) return { view: 'citizen', complaint: citizenView(record, t.ms) };
    if (can(actor.role, 'list') && inScope(actor, record.jurisdiction)) {
      const overdue = overdueIds([record], t.ms).has(record.grievance && record.grievance.grievanceId);
      return { view: 'staff', complaint: staffView(record, actor, t.ms, overdue) };
    }
    if (owner) return { view: 'citizen', complaint: citizenView(record, t.ms) };
    fail('not_found', 'Complaint not found.');
    return null;
  }

  async function listQueue(rawActor, { queue = 'review', jurisdiction, cursor, limit } = {}) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'list');
    if (!QUEUES.includes(queue)) fail('invalid_input', 'Unknown queue.', [detail('queue', 'invalid_choice')]);
    const [j] = scopedJurisdictions(actor, jurisdiction || (actor.scope !== '*' ? actor.scope : areas[0].id));
    const where = queue === 'corrections' ? { correctionKey: `${j}|open` } : { listKey: `${j}|${queue}` };
    const page = await store.list('complaints', { where, limit: limit || 50, cursor: cursor || null });
    const t = now();
    const overdue = overdueIds(page.items, t.ms);
    const items = page.items.map((r) => staffListItem(r, r.grievance && overdue.has(r.grievance.grievanceId)));
    if (queue === 'review') items.sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || (a.createdAt < b.createdAt ? -1 : 1));
    return { jurisdiction: j, queue, items, nextCursor: page.nextCursor };
  }

  async function reviewComplaint(rawActor, id, body) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'review');
    checkBodyObject(body);
    checkAllowedKeys(body, ['decision', 'note', 'category', 'department', 'wardId', 'urgency', 'reasonCode', 'expectedVersion']);
    if (!REVIEW_DECISIONS.includes(body.decision)) fail('invalid_decision', 'Decision must be approve, correct or reject.', [detail('decision', 'invalid_choice')]);
    const note = redactedField(body.note, 'note', { min: policy.noteMin, max: policy.noteMax });
    const plan = await mutate(id, (record, t) => {
      requireStaffAccess(actor, record, 'review');
      checkExpectedVersion(body, record);
      if (record.status !== 'awaiting_review') fail('bad_state', 'This complaint is not waiting for review.');
      const area = areaById.get(record.jurisdiction);
      let target = null;
      if (body.decision === 'approve') {
        if (!usableSuggestion(record)) fail('no_suggestion', 'There is no suggestion to approve. Correct it instead.');
        if (!record.wardId) fail('invalid_ward', 'Choose the ward with a correction first.', [detail('wardId', 'required')]);
        target = { category: record.triage.suggestion.category, department: record.triage.suggestion.department, wardId: record.wardId, urgency: record.urgency.level };
      } else if (body.decision === 'correct') {
        const wardId = body.wardId === undefined || body.wardId === '' ? record.wardId : body.wardId;
        const ward = area.wards.find((w) => w.id === wardId);
        if (!ward) fail('invalid_ward', 'Choose a ward in this area.', [detail('wardId', wardId ? 'invalid_ward' : 'required')]);
        if (!CATEGORIES.includes(body.category)) fail('invalid_category', 'Choose a category.', [detail('category', 'invalid_choice')]);
        const departments = [...new Set([...Object.values(ward.departments), 'dept.general'])];
        if (!departments.includes(body.department)) fail('invalid_department', 'Choose a department that serves this ward.', [detail('department', 'invalid_choice')]);
        const urgency = body.urgency === undefined || body.urgency === '' ? record.urgency.level : body.urgency;
        if (!URGENCY_LEVELS.includes(urgency)) fail('invalid_input', 'Unknown urgency.', [detail('urgency', 'invalid_choice')]);
        target = { category: body.category, department: body.department, wardId, urgency };
      } else if (!TRIAGE_REJECT_REASONS.includes(body.reasonCode)) {
        fail('invalid_reason_code', 'Choose a reason for the rejection.', [detail('reasonCode', 'invalid_choice')]);
      }
      // The core review queue checks that a person with the right role decides, with a reason.
      const queue = createReviewQueue({ audit: createAuditLog(), now: t.iso, roles: REVIEW_ROLES });
      core(() => queue.enqueue({ subjectId: record.id, requiredRole: record.review.requiredRole }));
      const decided = core(() => queue.decide(record.id, { type: 'human', id: actor.id, role: actor.role }, body.decision, note, body.decision === 'correct' ? target : undefined));

      const decision = { by: actor.id, role: actor.role, decision: body.decision, at: t.iso, note, reasonCode: body.decision === 'reject' ? body.reasonCode : null, ...(target || {}) };
      record.review = { ...record.review, status: decided.status, decision };
      const notify = [];
      const audit = [];
      if (target) {
        const created = municipal(new MunicipalGrievanceWorkflowService().createGrievance(record.ownerRef || 'owner-removed', {
          title: target.category,
          department: target.department,
          wardNumber: target.wardId,
          description: '',
        }));
        record.grievance = clone(created.grievance);
        record.wardId = target.wardId;
        record.urgency = { level: target.urgency, sources: target.urgency === record.urgency.level ? record.urgency.sources : [...record.urgency.sources, 'set_by_reviewer'] };
        record.routing = { category: target.category, department: target.department, wardId: target.wardId, routedAt: t.iso, rule: ruleForDepartment(target.department, area) };
        if (!record.quality) {
          const s = record.triage.suggestion;
          const suggested = s && s.confidence > 0 ? s.category : null;
          record.quality = { suggestedCategory: suggested, finalCategory: target.category, overridden: suggested !== target.category, by: actor.id, role: actor.role, script: record.description.script, confidence: s ? s.confidence : null, at: t.iso };
        }
        syncFromGrievance(record, t.iso);
        record.timeline.push({ at: t.iso, event: 'routed', params: { category: target.category, department: target.department } });
        notify.push({ to: 'owner', messageKey: 'routed', params: { category: target.category, department: target.department } });
        notify.push({ to: 'department_officer', messageKey: 'staff_routed', params: { department: target.department, urgency: target.urgency } });
        audit.push({ type: `review.${decided.status}`, actorId: actor.id, subjectId: record.id, detail: { role: actor.role, requiredRole: record.review.requiredRole, category: target.category, department: target.department, urgency: target.urgency, overridden: record.quality.overridden, noteLength: note.length } });
      } else {
        setStatus(record, 'rejected', t.iso);
        record.timeline.push({ at: t.iso, event: 'rejected', params: { reasonCode: body.reasonCode } });
        notify.push({ to: 'owner', messageKey: 'rejected', params: { reasonCode: body.reasonCode } });
        audit.push({ type: 'review.rejected', actorId: actor.id, subjectId: record.id, detail: { role: actor.role, requiredRole: record.review.requiredRole, reasonCode: body.reasonCode, noteLength: note.length } });
      }
      return { record, notify, audit };
    });
    const t = now();
    return { complaint: staffView(plan.record, actor, t.ms, false) };
  }

  async function requestCorrection(rawActor, id, body) {
    const actor = checkActor(rawActor);
    checkBodyObject(body);
    checkAllowedKeys(body, ['field', 'proposedCategory', 'proposedWardId', 'text', 'expectedVersion']);
    if (!['category', 'ward', 'details'].includes(body.field)) fail('invalid_input', 'Choose what to correct.', [detail('field', 'invalid_choice')]);
    const text = redactedField(body.text, 'text', { min: policy.correctionTextMin, max: policy.correctionTextMax, required: body.field === 'details' });
    const plan = await mutate(id, (record, t) => {
      requireOwner(actor, record);
      checkExpectedVersion(body, record);
      if (!CORRECTABLE_STATUSES.includes(record.status)) fail('bad_state', 'This complaint can no longer be corrected.');
      if (body.field !== 'details' && record.status !== 'awaiting_review') fail('bad_state', 'Category and ward can only be corrected before review. Add details instead.');
      const open = record.corrections.filter((c) => c.status === 'open').length;
      if (open >= policy.maxOpenCorrections || record.corrections.length >= policy.maxCorrections) fail('correction_limit_reached', 'You have sent the most corrections allowed.');
      const area = areaById.get(record.jurisdiction);
      let proposedCategory = null;
      let proposedWardId = null;
      if (body.field === 'category') {
        if (!CATEGORIES.includes(body.proposedCategory)) fail('invalid_category', 'Choose a category.', [detail('proposedCategory', 'invalid_choice')]);
        proposedCategory = body.proposedCategory;
      }
      if (body.field === 'ward') {
        if (!area.wards.some((w) => w.id === body.proposedWardId)) fail('invalid_ward', 'Choose a ward in this area.', [detail('proposedWardId', 'invalid_ward')]);
        proposedWardId = body.proposedWardId;
      }
      const correction = { id: `cr-${record.corrections.length + 1}`, field: body.field, proposedCategory, proposedWardId, text, status: 'open', at: t.iso, decidedBy: null, decidedAt: null, note: null };
      record.corrections.push(correction);
      record.timeline.push({ at: t.iso, event: 'correction_requested', params: { field: body.field } });
      return {
        record,
        correction,
        notify: [{ to: 'triage_officer', messageKey: 'staff_correction', params: { field: body.field } }],
        audit: [{ type: 'correction.requested', actorId: actor.id, subjectId: record.id, detail: { field: body.field, status: record.status } }],
      };
    });
    return { complaint: citizenView(plan.record, now().ms), correctionId: plan.correction.id };
  }

  async function decideCorrection(rawActor, id, correctionId, body) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'corrections');
    checkBodyObject(body);
    checkAllowedKeys(body, ['decision', 'note', 'expectedVersion']);
    if (!['accept', 'decline'].includes(body.decision)) fail('invalid_decision', 'Decision must be accept or decline.', [detail('decision', 'invalid_choice')]);
    const note = redactedField(body.note, 'note', { min: policy.noteMin, max: policy.noteMax, required: body.decision === 'decline' });
    const plan = await mutate(id, (record, t) => {
      requireStaffAccess(actor, record, 'corrections');
      checkExpectedVersion(body, record);
      const correction = record.corrections.find((c) => c.id === correctionId);
      if (!correction) fail('not_found', 'Correction not found.');
      if (correction.status !== 'open') fail('bad_state', 'This correction was already decided.');
      if (body.decision === 'accept') {
        if (correction.field !== 'details' && record.status !== 'awaiting_review') fail('bad_state', 'The complaint was reviewed in the meantime; decline and explain.');
        if (correction.field === 'details') record.description.additions.push({ at: t.iso, text: correction.text });
        if (correction.field === 'category') record.form.citizenCategory = correction.proposedCategory;
        if (correction.field === 'ward') record.wardId = correction.proposedWardId;
        // A new ward or category runs the core triage again (queue, department, flags).
        if (correction.field !== 'details') applyTriage(record, areaById.get(record.jurisdiction));
      }
      Object.assign(correction, { status: body.decision === 'accept' ? 'accepted' : 'declined', decidedBy: actor.id, decidedAt: t.iso, note });
      record.timeline.push({ at: t.iso, event: `correction_${correction.status}`, params: { field: correction.field } });
      return {
        record,
        notify: [{ to: 'owner', messageKey: `correction_${correction.status}`, params: { field: correction.field } }],
        audit: [{ type: `correction.${correction.status}`, actorId: actor.id, subjectId: record.id, detail: { field: correction.field, role: actor.role, retriaged: body.decision === 'accept' && correction.field !== 'details' } }],
      };
    });
    return { complaint: staffView(plan.record, actor, now().ms, false) };
  }

  async function departmentAction(rawActor, id, body) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'department');
    checkBodyObject(body);
    checkAllowedKeys(body, ['action', 'reasonCode', 'note', 'expectedVersion']);
    const allowedCodes = DEPARTMENT_ACTIONS[body.action];
    if (!allowedCodes) fail('invalid_decision', 'Unknown action.', [detail('action', 'invalid_choice')]);
    const reasonOptional = body.action === 'START_WORK';
    if (!(reasonOptional && (body.reasonCode === undefined || body.reasonCode === '')) && !allowedCodes.includes(body.reasonCode)) {
      fail('invalid_reason_code', 'Choose a reason for this action.', [detail('reasonCode', 'invalid_choice')]);
    }
    const note = redactedField(body.note, 'note', { min: policy.noteMin, max: policy.noteMax, required: NOTE_REQUIRED_ACTIONS.includes(body.action) });
    const plan = await mutate(id, (record, t) => {
      requireStaffAccess(actor, record, 'department');
      checkExpectedVersion(body, record);
      if (!DEPARTMENT_STATUSES.includes(record.status) || !ACTIONS_BY_STATUS[record.status].includes(body.action)) fail('bad_state', 'This action is not possible in the current status.');
      if (body.action === 'REJECT' && record.urgency.level !== 'normal' && actor.role !== 'supervisor') fail('supervisor_required', 'Only a supervisor can reject an urgent complaint.');
      const reasonCode = body.reasonCode || null;
      if (body.action === 'START_WORK') {
        const previousStatus = record.grievance.status;
        record.grievance.status = GRIEVANCE_STATUS.IN_PROGRESS;
        record.grievance.updatedAt = t.iso;
        record.grievance.auditTrail.push({ event: 'CASE_START_WORK', stage: record.grievance.currentStage, previousStatus, newStatus: GRIEVANCE_STATUS.IN_PROGRESS, reasonCode, remarks: '', actor: actor.id, role: MUNICIPAL_ROLE[actor.role], timestamp: t.iso });
      } else {
        const service = grievanceServiceWith([record.grievance]);
        const result = municipal(service.reviewGrievance(record.grievance.grievanceId, { role: MUNICIPAL_ROLE[actor.role], actorId: actor.id }, { action: body.action, reasonCode, remarks: '' }));
        record.grievance = clone(result.grievance);
      }
      syncFromGrievance(record, t.iso);
      record.actions.push({ at: t.iso, by: actor.id, role: actor.role, action: body.action, reasonCode, note, stage: record.grievance.currentStage });
      const event = TIMELINE_BY_ACTION[body.action];
      record.timeline.push({ at: t.iso, event, params: { reasonCode, stage: record.grievance.currentStage } });
      const notify = [{ to: 'owner', messageKey: event, params: { reasonCode, stage: record.grievance.currentStage } }];
      if (body.action === 'ESCALATE') notify.push({ to: 'supervisor', messageKey: 'staff_escalated', params: { stage: record.grievance.currentStage } });
      return {
        record,
        notify,
        audit: [{ type: `department.${body.action.toLowerCase()}`, actorId: actor.id, subjectId: record.id, detail: { role: actor.role, reasonCode: reasonCode || 'none', stage: record.grievance.currentStage, status: record.status } }],
      };
    });
    return { complaint: staffView(plan.record, actor, now().ms, false) };
  }

  async function fileAppeal(rawActor, id, body) {
    const actor = checkActor(rawActor);
    checkBodyObject(body);
    checkAllowedKeys(body, ['grounds', 'expectedVersion']);
    const grounds = redactedField(body.grounds, 'grounds', { min: policy.appealGroundsMin, max: policy.appealGroundsMax });
    if (withoutTokens(grounds).length < policy.appealGroundsMin) fail('note_required', 'Explain why the decision is wrong.', [detail('grounds', 'too_short_after_redaction')]);
    const plan = await mutate(id, (record, t) => {
      requireOwner(actor, record);
      checkExpectedVersion(body, record);
      if (!APPEALABLE_STATUSES.includes(record.status)) fail('bad_state', 'Only a rejected or resolved complaint can be appealed.');
      if (record.appealCount >= policy.maxAppeals) fail('appeal_limit_reached', 'You have used all appeals for this complaint.');
      if (t.ms > Date.parse(appealDeadline(record))) fail('appeal_window_closed', 'The time to appeal has passed.');
      let appeal;
      if (record.status === 'rejected') {
        appeal = { kind: 'triage', status: 'open', grounds, filedAt: t.iso, priorStatus: 'rejected', appealedDecisionBy: record.review.decision.by, stage: null };
        setStatus(record, 'appealed', t.iso);
      } else {
        const priorStatus = record.grievance.status;
        const lastDecision = [...record.actions].reverse().find((a) => a.action === 'RESOLVE' || a.action === 'REJECT');
        const service = grievanceServiceWith([record.grievance]);
        const result = municipal(service.fileAppeal(record.grievance.grievanceId, record.ownerRef, { grounds }));
        record.grievance = clone(result.grievance);
        appeal = { kind: 'department', status: 'open', grounds, filedAt: t.iso, priorStatus, appealedDecisionBy: lastDecision ? lastDecision.by : null, stage: record.grievance.currentStage };
        syncFromGrievance(record, t.iso);
      }
      if (record.appeal) record.pastAppeals.push(record.appeal);
      record.appeal = appeal;
      record.appealCount += 1;
      record.timeline.push({ at: t.iso, event: 'appeal_filed', params: { kind: appeal.kind, stage: appeal.stage } });
      return {
        record,
        notify: [{ to: 'owner', messageKey: 'appeal_filed', params: { kind: appeal.kind } }, { to: 'supervisor', messageKey: 'staff_appeal', params: { kind: appeal.kind } }],
        audit: [{ type: 'appeal.filed', actorId: actor.id, subjectId: record.id, detail: { kind: appeal.kind, stage: appeal.stage || 'triage', appealCount: record.appealCount } }],
      };
    });
    return { complaint: citizenView(plan.record, now().ms) };
  }

  async function decideAppeal(rawActor, id, body) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'appeals');
    checkBodyObject(body);
    checkAllowedKeys(body, ['outcome', 'note', 'expectedVersion']);
    if (!['uphold', 'overturn'].includes(body.outcome)) fail('invalid_decision', 'Outcome must be uphold or overturn.', [detail('outcome', 'invalid_choice')]);
    const note = redactedField(body.note, 'note', { min: policy.closeReasonMin, max: policy.noteMax });
    const plan = await mutate(id, (record, t) => {
      requireStaffAccess(actor, record, 'appeals');
      checkExpectedVersion(body, record);
      if (record.status !== 'appealed' || !record.appeal || record.appeal.status !== 'open') fail('no_open_appeal', 'There is no open appeal.');
      if (!independentOfAppeal(record, actor)) fail('four_eyes', 'Someone other than the people who made the earlier decisions must decide the appeal.');
      const upheld = body.outcome === 'uphold';
      if (record.appeal.kind === 'triage') {
        // Replay the stored decision into the core review queue, which enforces the
        // human-only, role and four-eyes rules for the appeal.
        const original = record.review.decision;
        const queue = createReviewQueue({ audit: createAuditLog(), now: t.iso, roles: REVIEW_ROLES });
        core(() => queue.enqueue({ subjectId: record.id, requiredRole: record.review.requiredRole }));
        core(() => queue.decide(record.id, { type: 'human', id: original.by, role: original.role }, original.decision, REPLAY_NOTE));
        core(() => queue.appeal(record.id, record.ownerRef || 'owner-removed', REPLAY_NOTE));
        core(() => queue.resolveAppeal(record.id, { type: 'human', id: actor.id, role: actor.role }, body.outcome));
        if (upheld) {
          setStatus(record, 'rejected', t.iso);
        } else {
          record.review = { requiredRole: 'supervisor', status: 'pending', decision: null, history: [...record.review.history, original], reopenedByAppeal: true };
          setStatus(record, 'awaiting_review', t.iso);
        }
      } else {
        const previousStatus = record.grievance.status;
        const newStatus = upheld ? record.appeal.priorStatus : GRIEVANCE_STATUS.IN_PROGRESS;
        record.grievance.status = newStatus;
        record.grievance.updatedAt = t.iso;
        record.grievance.auditTrail.push({ event: upheld ? 'APPEAL_UPHELD' : 'APPEAL_OVERTURNED', stage: record.grievance.currentStage, previousStatus, newStatus, reasonCode: REASON_CODES.CITIZEN_APPEAL_FILED, remarks: '', actor: actor.id, role: MUNICIPAL_ROLE[actor.role], timestamp: t.iso });
        syncFromGrievance(record, t.iso);
      }
      record.appeal = { ...record.appeal, status: upheld ? 'upheld' : 'overturned', decidedBy: actor.id, decidedAt: t.iso, note };
      const event = upheld ? 'appeal_upheld' : 'appeal_overturned';
      record.timeline.push({ at: t.iso, event, params: { kind: record.appeal.kind } });
      const notify = [{ to: 'owner', messageKey: event, params: { kind: record.appeal.kind } }];
      if (!upheld) notify.push({ to: record.appeal.kind === 'triage' ? 'supervisor' : 'department_officer', messageKey: 'staff_appeal_overturned', params: { kind: record.appeal.kind } });
      return {
        record,
        notify,
        audit: [{ type: `appeal.${upheld ? 'upheld' : 'overturned'}`, actorId: actor.id, subjectId: record.id, detail: { kind: record.appeal.kind, role: actor.role, noteLength: note.length } }],
      };
    });
    return { complaint: staffView(plan.record, actor, now().ms, false) };
  }

  async function confirmResolution(rawActor, id, body = {}) {
    const actor = checkActor(rawActor);
    checkBodyObject(body);
    checkAllowedKeys(body, ['expectedVersion']);
    const plan = await mutate(id, (record, t) => {
      requireOwner(actor, record);
      checkExpectedVersion(body, record);
      if (record.status !== 'resolved' || record.citizenConfirmed) fail('bad_state', 'Only a resolved complaint can be confirmed.');
      record.citizenConfirmed = true;
      record.timeline.push({ at: t.iso, event: 'resolution_confirmed' });
      return {
        record,
        notify: [{ to: 'triage_officer', messageKey: 'staff_confirmed' }],
        audit: [{ type: 'complaint.resolution_confirmed', actorId: actor.id, subjectId: record.id, detail: {} }],
      };
    });
    return { complaint: citizenView(plan.record, now().ms) };
  }

  async function closeComplaint(rawActor, id, body) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'close');
    checkBodyObject(body);
    checkAllowedKeys(body, ['reason', 'expectedVersion']);
    const reason = redactedField(body.reason, 'reason', { min: policy.closeReasonMin, max: policy.noteMax });
    const plan = await mutate(id, (record, t) => {
      requireStaffAccess(actor, record, 'close');
      checkExpectedVersion(body, record);
      if (!APPEALABLE_STATUSES.includes(record.status)) fail('bad_state', 'Only a rejected or resolved complaint can be closed.');
      if (!closable(record, t.ms)) fail('closure_not_allowed_yet', 'Wait until the citizen confirms or the appeal time has passed.');
      if (record.urgency.level !== 'normal' && actor.role !== 'supervisor') fail('supervisor_required', 'Only a supervisor can close an urgent complaint.');
      // The core closure rule: a person, a written reason, a supervisor for emergency keywords.
      const closure = core(() => requestClosure({ complaintId: record.id, rules: record.triage.rules }, { type: 'human', id: actor.id, role: actor.role }, reason));
      if (record.grievance) {
        const previousStatus = record.grievance.status;
        record.grievance.status = GRIEVANCE_STATUS.CLOSED;
        record.grievance.updatedAt = t.iso;
        record.grievance.auditTrail.push({ event: 'CASE_CLOSED', stage: record.grievance.currentStage, previousStatus, newStatus: GRIEVANCE_STATUS.CLOSED, reasonCode: null, remarks: '', actor: actor.id, role: MUNICIPAL_ROLE[actor.role], timestamp: t.iso });
      }
      record.closure = { by: actor.id, role: actor.role, at: t.iso, reasonLength: closure.reasonLength, priorStatus: record.status };
      setStatus(record, 'closed', t.iso);
      record.timeline.push({ at: t.iso, event: 'closed' });
      return {
        record,
        notify: [{ to: 'owner', messageKey: 'closed' }],
        audit: [{ type: 'complaint.closed', actorId: actor.id, subjectId: record.id, detail: { role: actor.role, priorStatus: record.closure.priorStatus, reasonLength: closure.reasonLength } }],
      };
    });
    return { complaint: staffView(plan.record, actor, now().ms, false) };
  }

  /**
   * The owner can delete a complaint at any time. Before any staff decision it is
   * deleted at once. After that, its text is erased, the link to the owner is removed
   * and the rest is deleted on the withdrawal schedule, because staff acted on it.
   */
  async function withdraw(rawActor, id, body = {}) {
    const actor = checkActor(rawActor);
    checkBodyObject(body);
    checkAllowedKeys(body, ['expectedVersion']);
    const plan = await mutate(id, (record, t) => {
      requireOwner(actor, record);
      checkExpectedVersion(body, record);
      if (record.status === 'withdrawn') fail('bad_state', 'Already withdrawn.');
      const previousStatus = record.status;
      if (record.review.status === 'pending' && !record.grievance && record.review.history.length === 0) {
        return { remove: true, audit: [{ type: 'complaint.deleted_by_owner', actorId: actor.id, subjectId: record.id, detail: { status: record.status } }] };
      }
      const wasOpen = record.status !== 'closed';
      eraseText(record, t.iso);
      record.ownerRef = null;
      if (wasOpen) setStatus(record, 'withdrawn', t.iso);
      record.timeline.push({ at: t.iso, event: 'withdrawn' });
      return {
        record,
        removeReceipt: true,
        notify: wasOpen && record.grievance ? [{ to: 'department_officer', messageKey: 'staff_withdrawn' }] : [],
        audit: [{ type: 'complaint.withdrawn', actorId: actor.id, subjectId: record.id, detail: { previousStatus } }],
      };
    });
    return plan.remove ? { deleted: true, id } : { deleted: false, id, erased: true };
  }

  /* ---------------------------------------------------------------- notifications */

  function recipientKeys(actor) {
    const keys = [`owner|${actor.id}`];
    if (STAFF_ROLES.includes(actor.role)) {
      const jurisdictions = actor.scope === '*' ? areas.map((a) => a.id) : areaById.has(actor.scope) ? [actor.scope] : [];
      for (const j of jurisdictions) keys.push(`staff|${j}|${actor.role}`);
    }
    return keys;
  }

  async function listNotifications(rawActor) {
    const actor = checkActor(rawActor);
    const pages = await Promise.all(recipientKeys(actor).map((key) => store.list('notifications', { where: { recipientKey: key }, limit: 50 })));
    const items = pages.flatMap((p) => p.items).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? 1 : -1)).slice(0, 50);
    return {
      items: items.map((n) => ({ id: n.id, createdAt: n.createdAt, complaintId: n.complaintId, messageKey: n.messageKey, params: n.params, language: n.language || null, read: n.read, forRole: n.recipientKey.startsWith('staff|') ? n.recipientKey.split('|')[2] : null })),
      unread: items.filter((n) => !n.read).length,
    };
  }

  async function markNotificationRead(rawActor, notificationId) {
    const actor = checkActor(rawActor);
    if (typeof notificationId !== 'string' || !/^ntf-[a-z0-9]{16}$/.test(notificationId)) fail('not_found', 'Notification not found.');
    const t = now();
    const current = await store.get('notifications', notificationId);
    if (!current || !recipientKeys(actor).includes(current.recipientKey)) fail('not_found', 'Notification not found.');
    if (current.read) return { id: notificationId, read: true };
    try {
      await store.commit([{ op: 'replace', collection: 'notifications', expectedVersion: current.version, doc: { ...current, version: current.version + 1, updatedAt: t.iso, read: true } }]);
    } catch (err) {
      throw mapStoreError(err);
    }
    return { id: notificationId, read: true };
  }

  /* ---------------------------------------------------------------- dashboard, audit, retention */

  function windowOf(rows) {
    const categories = {};
    const scripts = {};
    let confidence = 0;
    let overridden = 0;
    for (const q of rows) {
      const c = q.suggestedCategory || 'none';
      categories[c] = (categories[c] || 0) + 1;
      scripts[q.script || 'unknown'] = (scripts[q.script || 'unknown'] || 0) + 1;
      confidence += q.confidence || 0;
      overridden += q.overridden ? 1 : 0;
    }
    return { n: rows.length, categories, scripts, meanConfidence: rows.length ? confidence / rows.length : 0, overrideRate: rows.length ? overridden / rows.length : null };
  }

  async function quality(jurisdiction, nowIso) {
    const page = await store.list('complaints', { where: { reviewedKey: `${jurisdiction}|reviewed` }, limit: 100 });
    // Replays the reviewed decisions into the core feedback store for its override statistics.
    const feedback = createFeedbackStore({ now: nowIso });
    const rows = [];
    for (const record of page.items) {
      const q = record.quality;
      if (!q || !CATEGORIES.includes(q.finalCategory)) continue;
      try {
        feedback.record({ type: 'human', id: q.by, role: q.role === 'supervisor' ? 'supervisor' : 'triage_officer' }, {
          complaintId: record.id,
          suggestedCategory: q.suggestedCategory,
          finalCategory: q.finalCategory,
          redactedText: record.description.text || '[erased]',
        });
        rows.push(q);
      } catch {
        // a malformed row is skipped rather than failing the dashboard
      }
    }
    rows.sort((a, b) => (a.at < b.at ? -1 : 1));
    const half = Math.floor(rows.length / 2);
    return {
      jurisdiction,
      reviewed: rows.length,
      feedback: feedback.stats(),
      drift: driftReport(windowOf(rows.slice(0, half)), windowOf(rows.slice(half))),
      note: 'Computed from the latest reviewed complaints only. Synthetic demo data says nothing about real-language accuracy.',
    };
  }

  async function summary(rawActor, { jurisdiction } = {}) {
    const actor = checkActor(rawActor);
    const base = { actor: { ref: actor.id, role: actor.role, scope: actor.scope }, classifier: classifierInfo, storage: { kind: store.kind || 'custom', persistent: Boolean(store.persistent) } };
    if (!can(actor.role, 'list')) return base;
    const [j] = scopedJurisdictions(actor, jurisdiction || (actor.scope !== '*' ? actor.scope : areas[0].id));
    const t = now();
    const counts = {};
    let urgentWaiting = 0;
    let overdue = 0;
    for (const queue of QUEUES) {
      const where = queue === 'corrections' ? { correctionKey: `${j}|open` } : { listKey: `${j}|${queue}` };
      const page = await store.list('complaints', { where, limit: 100 });
      counts[queue] = { count: page.items.length, more: Boolean(page.nextCursor) };
      if (queue === 'review') urgentWaiting = page.items.filter((r) => r.urgency.level === 'urgent').length;
      if (queue === 'department') overdue = overdueIds(page.items, t.ms).size;
    }
    return { ...base, jurisdiction: j, counts, urgentWaiting, overdue, quality: can(actor.role, 'quality') ? await quality(j, t.iso) : null };
  }

  async function auditLog(rawActor, { jurisdiction, limit } = {}) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'audit');
    const [j] = scopedJurisdictions(actor, jurisdiction || (actor.scope !== '*' ? actor.scope : areas[0].id));
    const page = await store.list('auditEntries', { where: { jurisdiction: j }, limit: limit || 100 });
    const entries = [...page.items].sort((a, b) => a.seq - b.seq);
    return {
      jurisdiction: j,
      entries: entries.map((e) => ({ seq: e.seq, at: e.at, type: e.type, subjectId: e.subjectId, actor: e.actorId === actor.id ? 'you' : e.actorId === 'system' ? 'system' : 'person', detail: e.detail, hash: e.hash })),
      verification: verifyAuditEntries(entries),
    };
  }

  /**
   * Apply the retention schedule: erase text that is past `eraseAt`, delete complaints
   * past `deleteAt`, delete expired notifications. Run by a supervisor (or a scheduled
   * job with a supervisor account). Each step is its own commit with an audit entry.
   */
  async function runRetention(rawActor) {
    const actor = checkActor(rawActor);
    requirePermission(actor, 'retention');
    const t = now();
    const due = await store.listDue('complaints', { field: 'retentionDueAtMs', atOrBefore: t.ms, limit: 100 });
    let erased = 0;
    let deleted = 0;
    let skipped = 0;
    for (const found of due) {
      if (!inScope(actor, found.jurisdiction)) {
        skipped += 1;
        continue;
      }
      try {
        const plan = await mutate(found.id, (record, step) => {
          if (record.retentionDueAtMs === null || record.retentionDueAtMs > step.ms) return { noop: true };
          if (!record.description.erased) {
            eraseText(record, step.iso);
            record.timeline.push({ at: step.iso, event: 'text_erased' });
            return { record, kind: 'erased', audit: [{ type: 'retention.text_erased', actorId: 'system', subjectId: record.id, detail: { status: record.status } }] };
          }
          return { remove: true, kind: 'deleted', audit: [{ type: 'retention.deleted', actorId: 'system', subjectId: record.id, detail: { status: record.status } }] };
        });
        if (plan.kind === 'erased') erased += 1;
        if (plan.kind === 'deleted') deleted += 1;
      } catch (err) {
        if (!(err instanceof ComplaintWorkflowError) || !['not_found', 'version_conflict'].includes(err.code)) throw err;
        skipped += 1;
      }
    }
    const expired = await store.listDue('notifications', { field: 'expiresAtMs', atOrBefore: t.ms, limit: 100 });
    const mine = expired.filter((n) => inScope(actor, n.jurisdiction));
    for (let i = 0; i < mine.length; i += MAX_DELETE_BATCH) {
      const batch = mine.slice(i, i + MAX_DELETE_BATCH).map((n) => ({ op: 'delete', collection: 'notifications', id: n.id, expectedVersion: n.version }));
      try {
        await store.commit(batch);
      } catch (err) {
        throw mapStoreError(err);
      }
    }
    return { ranAt: t.iso, erased, deleted, skipped, notificationsDeleted: mine.length, more: due.length === 100 || expired.length === 100 };
  }

  return {
    config,
    submitComplaint,
    listMine,
    getComplaint,
    listQueue,
    reviewComplaint,
    requestCorrection,
    decideCorrection,
    departmentAction,
    fileAppeal,
    decideAppeal,
    confirmResolution,
    closeComplaint,
    withdraw,
    listNotifications,
    markNotificationRead,
    summary,
    auditLog,
    runRetention,
    verifyAuditEntries,
  };
}

const MAX_DELETE_BATCH = 20;
