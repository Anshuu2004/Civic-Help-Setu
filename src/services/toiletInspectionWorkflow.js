/**
 * Public toilet inspection checklist and maintenance workflow (#2746).
 *
 * Application layer over the merged inspection core in
 * src/services/toiletInspectionService.js (#2726, PR #2905). It does not copy that
 * module: scoring (computeScore), the scoring config, the role matrix
 * (ROLE_PERMISSIONS), note and personal-data checks, ids, time parsing, hashing,
 * the audit-chain verifier, the offline retry schedule and the message catalog
 * all come from there.
 *
 * What this layer adds, as the maintainer asked on #2746:
 *   - a structured checklist submission with manually chosen condition values
 *     (no photos, no image analysis, no model);
 *   - record-level rules that work on stored records, so a serverless API with a
 *     persistent store can apply them (the core service keeps its state in memory);
 *   - staff review that confirms or corrects the reported conditions;
 *   - maintenance tickets created by the existing rule only on confirmation;
 *   - ticket status tracking, in-app notifications and a hash-chained audit trail;
 *   - createToiletInspectionWorkflow(), which runs these rules against any store
 *     with the interface described in docs/toilet-inspection-workflow.md.
 *
 * Every function here is deterministic given its inputs (time is injected).
 */
import {
  DEFAULT_SCORING,
  DEFAULT_POLICY,
  ROLE_PERMISSIONS,
  MESSAGES,
  computeScore,
  createMessageCatalog,
  findForbiddenContent,
  isOpaqueId,
  parseIsoUtc,
  sanitizeNote,
  scoringConfigHash,
  sha256Hex,
  stableStringify,
  validateScoringConfig,
  verifyAuditChain,
} from './toiletInspectionService.js';

export const CHECKLIST_SCHEMA_VERSION = 'toilet-checklist/1';
export const INSPECTION_ROLES = Object.freeze(Object.keys(ROLE_PERMISSIONS));
export const INSPECTION_STATUSES = Object.freeze(['submitted', 'confirmed', 'rejected']);
export const TICKET_STATUSES = Object.freeze(['open', 'in_progress', 'done']);
/** Same lifecycle as the core service's updateTicket: in_progress or done, and done is final. */
export const TICKET_TRANSITIONS = Object.freeze({ open: ['in_progress', 'done'], in_progress: ['done'], done: [] });

/** Plain-language labels for the five checklist items of the default scoring config. */
export const CHECKLIST_LABELS = Object.freeze({
  water_availability: {
    label: 'Water availability',
    hint: 'Water at the taps, flush and washbasin.',
    states: { available: 'Available', intermittent: 'Low pressure or only sometimes', none: 'No water' },
  },
  fixtures: {
    label: 'Broken fixtures',
    hint: 'Taps, flush, doors, locks, washbasins, mirrors.',
    states: { intact: 'Nothing broken', minor_damage: 'Minor damage', broken: 'Broken fixtures' },
  },
  cleanliness: {
    label: 'Cleanliness',
    hint: 'Floors, washbasins, smell, waste bins.',
    states: { clean: 'Clean', acceptable: 'Acceptable', dirty: 'Dirty' },
  },
  accessibility: {
    label: 'Accessibility',
    hint: 'Ramp, door width, grab bars, clear path to the entrance.',
    states: { accessible: 'Accessible', partial: 'Partly accessible', not_accessible: 'Not accessible' },
  },
  lighting: {
    label: 'Lighting',
    hint: 'Lights inside and at the entrance.',
    states: { good: 'Good', dim: 'Dim', none: 'No working lights' },
  },
});

/**
 * SYNTHETIC facility registry used for the demo and as the API default. A deployment
 * passes its own list ({ id, label, jurisdiction }) to the handler factory.
 */
export const DEMO_FACILITIES = Object.freeze([
  Object.freeze({ id: 'TF-DEMO-A1', label: 'Demo toilet block A1 (market road)', jurisdiction: 'demo-ward-a' }),
  Object.freeze({ id: 'TF-DEMO-A2', label: 'Demo toilet block A2 (bus stand)', jurisdiction: 'demo-ward-a' }),
  Object.freeze({ id: 'TF-DEMO-B1', label: 'Demo toilet block B1 (park gate)', jurisdiction: 'demo-ward-b' }),
]);

const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
// Wider than the core key list (which anchors some words), for request bodies only.
const PERSONAL_KEY_RE = /(name|phone|mobile|e-?mail|address|aadhaa?r|contact|birth|gender|caste|religion|selfie)/i;
const JURISDICTION_RE = /^[A-Za-z0-9 _.*-]{1,64}$/;
const AUDIT_TYPE_RE = /^[a-z0-9_.]{1,64}$/;
const SUBMISSION_KEYS = new Set(['inspectionId', 'facilityId', 'startedAt', 'states', 'note', 'schemaVersion', 'deviceClockOffsetSeconds']);
const REVIEW_KEYS = new Set(['decision', 'finalStates', 'note']);
const TICKET_UPDATE_KEYS = new Set(['status', 'note']);
const MAX_HISTORY = 50;

const copy = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));

/**
 * Id made of letters only. Hex digests can contain long digit runs, which the
 * core personal-data scan reads as phone numbers, so ids never contain digits.
 */
export function letterId(prefix, seed, length = 20) {
  const hex = sha256Hex(String(seed)).slice(0, length);
  return `${prefix}${hex.replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))}`;
}

/** Pseudonymous staff reference stored in records and audit entries instead of the account id. */
export function pseudonymousActorRef(actorId) {
  if (typeof actorId !== 'string' || !actorId) throw new Error('actorId required');
  return letterId('stf-', `toilet-inspection-staff:${actorId}`, 24);
}

/**
 * Inspection role from server-side account metadata (Clerk publicMetadata, which only
 * the backend can change). `toiletInspectionRole` wins; an app administrator without
 * it acts as supervisor; everyone else has no inspection role.
 */
export function resolveInspectionRole(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.toiletInspectionRole;
  if (typeof raw === 'string') {
    const role = raw.trim().toLowerCase();
    if (INSPECTION_ROLES.includes(role)) return role;
  }
  return appRole === 'admin' ? 'supervisor' : null;
}

/** Jurisdiction from account metadata. Administrators without one get '*'; other staff get none. */
export function resolveInspectionJurisdiction(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.jurisdiction;
  if (typeof raw === 'string' && JURISDICTION_RE.test(raw.trim())) return raw.trim();
  return appRole === 'admin' ? '*' : '';
}

export const jurisdictionKey = (value) => String(value || '').trim().toLowerCase();

export function can(actor, action, permissions = ROLE_PERMISSIONS) {
  return !!actor && isOpaqueId(actor.ref) && (permissions[actor.role] || []).includes(action);
}

export function inJurisdiction(actor, jurisdiction) {
  if (!actor || typeof actor.jurisdiction !== 'string' || !actor.jurisdiction) return false;
  if (actor.jurisdiction === '*') return true;
  return typeof jurisdiction === 'string' && jurisdictionKey(actor.jurisdiction) === jurisdictionKey(jurisdiction);
}

/**
 * Core findForbiddenContent() plus a wider key check (for example `visitorPhone`,
 * `inspectorName`). Returns the offending paths; empty means nothing found.
 */
export function findPersonalData(value, path = '$', out = [], depth = 0) {
  if (depth === 0) findForbiddenContent(value).forEach((p) => out.push(p));
  if (depth > 8 || !value || typeof value !== 'object') return out;
  for (const key of Array.isArray(value) ? [] : Object.keys(value)) {
    if (PERSONAL_KEY_RE.test(key) && !out.includes(`${path}.${key}`)) out.push(`${path}.${key}`);
    findPersonalData(value[key], `${path}.${key}`, out, depth + 1);
  }
  if (Array.isArray(value)) value.forEach((v, i) => findPersonalData(v, `${path}[${i}]`, out, depth + 1));
  return out;
}

/** Core sanitizeNote plus a PAN check. Aadhaar-style numbers are caught by its digit-run rule. */
export function checkNote(text, { required = false } = {}) {
  const n = sanitizeNote(text === undefined || text === null ? '' : text);
  if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
  if (PAN_RE.test(n.value)) return { ok: false, code: 'invalid_note', detail: 'note must not contain identity numbers' };
  if (required && n.value.length < 5) return { ok: false, code: 'note_required' };
  return { ok: true, value: n.value };
}

/** Checklist data for a form: items, states with labels and values, and which states create tickets. */
export function checklistConfig(scoring = DEFAULT_SCORING) {
  return {
    schemaVersion: CHECKLIST_SCHEMA_VERSION,
    scoringVersion: scoring.version,
    scoringConfigHash: scoringConfigHash(scoring),
    ticketAtOrBelow: scoring.ticketAtOrBelow,
    grades: { ...scoring.grades },
    items: Object.keys(scoring.items).map((itemId) => {
      const item = scoring.items[itemId];
      const labels = CHECKLIST_LABELS[itemId] || { label: itemId, hint: '', states: {} };
      return {
        itemId,
        label: labels.label,
        hint: labels.hint,
        weight: item.weight,
        states: Object.entries(item.states).map(([state, value]) => ({
          state,
          label: labels.states[state] || state,
          value,
          critical: (item.critical || []).includes(state),
          createsTicket: value <= scoring.ticketAtOrBelow,
        })),
      };
    }),
  };
}

/** The core rule of createTickets(): one ticket per item whose state value is at or below the level. */
export function planTickets(states, scoring = DEFAULT_SCORING) {
  return Object.keys(scoring.items).sort()
    .filter((id) => states && scoring.items[id].states[states[id]] !== undefined && scoring.items[id].states[states[id]] <= scoring.ticketAtOrBelow)
    .map((id) => ({ itemId: id, state: states[id], priority: (scoring.items[id].critical || []).includes(states[id]) ? 'urgent' : 'normal' }));
}

function readStates(states, scoring, errors, field) {
  if (!states || typeof states !== 'object' || Array.isArray(states)) {
    errors.push(`${field} required`);
    return null;
  }
  for (const id of Object.keys(states)) if (!scoring.items[id]) errors.push(`${field}: unknown item ${id}`);
  const out = {};
  for (const id of Object.keys(scoring.items)) {
    const s = states[id];
    if (s === undefined || s === null || s === '') errors.push(`${field}: choose a condition for ${id}`);
    else if (typeof s !== 'string' || scoring.items[id].states[s] === undefined) errors.push(`${field}: ${id} has an invalid condition`);
    else out[id] = s;
  }
  return out;
}

/**
 * Closed-schema check of a checklist submission. Personal data, media and photo
 * fields are refused. Returns { ok, facility, value } or { ok:false, code, errors }.
 */
export function validateChecklistSubmission(body, {
  facilities = DEMO_FACILITIES, scoring = DEFAULT_SCORING, policy = DEFAULT_POLICY, nowMs = Date.now(), maxFutureMs = 5 * 60000,
} = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, code: 'invalid_submission', errors: ['body must be an object'] };
  const forbidden = findPersonalData(body);
  if (forbidden.length) return { ok: false, code: 'personal_data_rejected', errors: forbidden.slice(0, 3).map((p) => `personal data or media is not accepted (${p})`) };
  const errors = [];
  for (const k of Object.keys(body)) {
    if (!SUBMISSION_KEYS.has(k)) errors.push(k === 'photos' ? 'photos are not accepted: use the checklist only' : `unknown field: ${k}`);
  }
  if (body.schemaVersion !== undefined && body.schemaVersion !== CHECKLIST_SCHEMA_VERSION) errors.push('unsupported schemaVersion');
  if (!isOpaqueId(body.inspectionId)) errors.push('inspectionId must be an opaque id');
  const facility = isOpaqueId(body.facilityId) ? facilities.find((f) => f.id === body.facilityId) : null;
  if (!facility) errors.push('facilityId unknown');
  const t = parseIsoUtc(body.startedAt);
  if (t === null) errors.push('startedAt must be UTC ISO-8601');
  else if (t > nowMs + maxFutureMs) errors.push('startedAt is in the future');
  else if (nowMs - t > policy.maxDraftAgeDays * 86400000) errors.push('inspection is too old to submit');
  if (body.deviceClockOffsetSeconds !== undefined && !(Number.isFinite(body.deviceClockOffsetSeconds) && Math.abs(body.deviceClockOffsetSeconds) <= 86400)) {
    errors.push('deviceClockOffsetSeconds invalid');
  }
  const states = readStates(body.states, scoring, errors, 'states');
  const note = checkNote(body.note);
  if (!note.ok) errors.push(note.detail || 'note invalid');
  if (errors.length) return { ok: false, code: 'invalid_submission', errors };
  return {
    ok: true,
    facility,
    value: { inspectionId: body.inspectionId, facilityId: body.facilityId, startedAt: body.startedAt, states, note: note.value },
  };
}

/** Content hash of a submission. The device clock offset is excluded, as in the core service. */
export function submissionHash(value) {
  return sha256Hex(stableStringify({
    inspectionId: value.inspectionId, facilityId: value.facilityId, startedAt: value.startedAt, states: value.states, note: value.note,
  }));
}

export function buildInspectionRecord(value, { facility, actor, now, nowMs, scoring = DEFAULT_SCORING }) {
  return {
    inspectionId: value.inspectionId,
    facilityId: value.facilityId,
    jurisdiction: facility.jurisdiction,
    jurisdictionKey: jurisdictionKey(facility.jurisdiction),
    schemaVersion: CHECKLIST_SCHEMA_VERSION,
    inspectorRef: actor.ref,
    inspectorRole: actor.role,
    startedAt: value.startedAt,
    submittedAt: now,
    submittedAtMs: nowMs,
    status: 'submitted',
    contentHash: submissionHash(value),
    // The reported score is provisional: shown to the reviewer, never used for tickets.
    reported: { states: { ...value.states }, note: value.note, score: computeScore(value.states, scoring) },
    review: null,
    ticketIds: [],
  };
}

export function ticketIdFor(inspectionId, itemId) {
  return letterId('tkt-', `${inspectionId}:${itemId}`);
}

/**
 * Staff review of a submitted inspection: confirm (with or without corrections) or
 * reject. Pure: returns the next record and the tickets the confirmation creates.
 */
export function applyReview(record, body, { actor, now, nowMs, scoring = DEFAULT_SCORING }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, code: 'invalid_review', errors: ['body must be an object'] };
  const unknown = Object.keys(body).filter((k) => !REVIEW_KEYS.has(k));
  if (unknown.length) return { ok: false, code: 'invalid_review', errors: unknown.map((k) => `unknown field: ${k}`) };
  if (!['confirm', 'reject'].includes(body.decision)) return { ok: false, code: 'invalid_review', errors: ['decision must be confirm or reject'] };
  if (record.status !== 'submitted') return { ok: false, code: 'already_reviewed' };
  if (record.inspectorRef === actor.ref) return { ok: false, code: 'self_review_not_allowed' };
  const base = { decision: body.decision, byRef: actor.ref, byRole: actor.role, at: now, atMs: nowMs };

  if (body.decision === 'reject') {
    const note = checkNote(body.note, { required: true });
    if (!note.ok) return note;
    return {
      ok: true,
      record: { ...copy(record), status: 'rejected', review: { ...base, finalStates: null, corrections: [], note: note.value, score: null } },
      tickets: [],
    };
  }

  const errors = [];
  const finalStates = readStates(body.finalStates, scoring, errors, 'finalStates');
  if (errors.length) return { ok: false, code: 'incomplete_states', errors };
  const corrections = Object.keys(scoring.items)
    .filter((id) => record.reported.states[id] !== finalStates[id])
    .map((id) => ({ itemId: id, reported: record.reported.states[id], final: finalStates[id] }));
  const note = checkNote(body.note, { required: corrections.length > 0 });
  if (!note.ok) return note;
  const score = computeScore(finalStates, scoring);
  const tickets = planTickets(finalStates, scoring).map((t) => ({
    ticketId: ticketIdFor(record.inspectionId, t.itemId),
    inspectionId: record.inspectionId,
    facilityId: record.facilityId,
    jurisdiction: record.jurisdiction,
    jurisdictionKey: record.jurisdictionKey,
    itemId: t.itemId,
    state: t.state,
    priority: t.priority,
    status: 'open',
    createdByRef: actor.ref,
    createdAt: now,
    createdAtMs: nowMs,
    updatedAt: now,
    updatedAtMs: nowMs,
    scoringConfigHash: score.configHash,
    history: [{ status: 'open', at: now, byRef: actor.ref, note: '' }],
  }));
  return {
    ok: true,
    record: {
      ...copy(record),
      status: 'confirmed',
      review: { ...base, finalStates, corrections, note: note.value, score },
      ticketIds: tickets.map((t) => t.ticketId),
    },
    tickets,
  };
}

/** Maintenance status change on a ticket, with history. Pure. */
export function applyTicketUpdate(ticket, body, { actor, now, nowMs }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, code: 'invalid_ticket_update', errors: ['body must be an object'] };
  const unknown = Object.keys(body).filter((k) => !TICKET_UPDATE_KEYS.has(k));
  if (unknown.length) return { ok: false, code: 'invalid_ticket_update', errors: unknown.map((k) => `unknown field: ${k}`) };
  if (!TICKET_STATUSES.includes(body.status) || body.status === 'open') return { ok: false, code: 'invalid_status' };
  if (ticket.status === body.status) return { ok: false, code: 'no_change' };
  if (!(TICKET_TRANSITIONS[ticket.status] || []).includes(body.status)) return { ok: false, code: 'bad_state' };
  const note = checkNote(body.note);
  if (!note.ok) return note;
  const history = [...(ticket.history || []), { status: body.status, at: now, byRef: actor.ref, note: note.value }].slice(-MAX_HISTORY);
  return { ok: true, ticket: { ...copy(ticket), status: body.status, updatedAt: now, updatedAtMs: nowMs, history }, from: ticket.status };
}

/** Latest confirmed condition, open work and score history for one facility. */
export function summarizeFacility(facility, inspections, tickets) {
  const mine = inspections.filter((r) => r.facilityId === facility.id);
  const confirmed = mine.filter((r) => r.status === 'confirmed' && r.review)
    .sort((a, b) => a.review.atMs - b.review.atMs || (a.inspectionId < b.inspectionId ? -1 : 1));
  const latest = confirmed.length ? confirmed[confirmed.length - 1] : null;
  return {
    facilityId: facility.id,
    label: facility.label,
    jurisdiction: facility.jurisdiction,
    latest: latest ? {
      inspectionId: latest.inspectionId,
      confirmedAt: latest.review.at,
      score: latest.review.score.score,
      grade: latest.review.score.grade,
      states: { ...latest.review.finalStates },
      criticalFailures: latest.review.score.criticalFailures,
    } : null,
    pendingReview: mine.filter((r) => r.status === 'submitted').length,
    openTickets: tickets.filter((t) => t.facilityId === facility.id && t.status !== 'done').length,
    history: confirmed.map((r) => ({
      inspectionId: r.inspectionId, at: r.review.at, score: r.review.score.score, grade: r.review.score.grade, configVersion: r.review.score.configVersion,
    })),
  };
}

export const NOTIFICATION_TYPES = Object.freeze(['inspection_submitted', 'inspection_confirmed', 'inspection_rejected', 'ticket_created', 'ticket_updated']);

/** In-app notification for a role in a jurisdiction, or for one staff member (by pseudonymous ref). */
export function buildNotification(type, { audienceRole = null, audienceActorRef = null, jurisdiction, subjectId, facilityId, params = {}, now, nowMs }) {
  if (!NOTIFICATION_TYPES.includes(type)) throw new Error('unknown notification type');
  const bad = findForbiddenContent(params);
  if (bad.length) throw new Error(`notification params rejected: ${bad[0]}`);
  return {
    id: letterId('ntf-', `${type}|${subjectId}|${audienceRole}|${audienceActorRef}|${nowMs}|${stableStringify(params)}`),
    type,
    audienceRole,
    audienceActorRef,
    jurisdiction,
    jurisdictionKey: jurisdictionKey(jurisdiction),
    subjectId,
    facilityId,
    params: copy(params),
    createdAt: now,
    createdAtMs: nowMs,
  };
}

/**
 * Next entry of a hash-chained audit trail, hashed the same way as the core
 * createAuditLog(), so verifyAuditChain() checks a full chain. Data is scanned for
 * personal data and notes are never passed in.
 */
export function chainAuditEntry(head, { type, actorRef = 'system', actorRole = 'system', subjectId = null, data = {}, at }) {
  if (typeof type !== 'string' || !AUDIT_TYPE_RE.test(type)) throw new Error('invalid audit type');
  if (!isOpaqueId(actorRef)) throw new Error('actorRef must be an opaque id');
  const bad = findForbiddenContent(data);
  if (bad.length) throw new Error(`audit data rejected: ${bad[0]}`);
  const entry = {
    seq: head ? head.seq + 1 : 1,
    at,
    type,
    actorRef,
    actorRole,
    subjectId: isOpaqueId(subjectId) ? subjectId : null,
    data: JSON.parse(JSON.stringify(data)),
    prevHash: head ? head.hash : 'GENESIS',
  };
  entry.hash = sha256Hex(stableStringify({ ...entry, hash: undefined }));
  return entry;
}

/** Verify a window of consecutive entries (ascending). From seq 1 this is the core verifyAuditChain. */
export function verifyAuditWindow(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return { ok: true, length: 0 };
  if (entries[0].seq === 1) return verifyAuditChain(entries);
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e.hash !== sha256Hex(stableStringify({ ...e, hash: undefined }))) return { ok: false, brokenAt: e.seq };
    if (i > 0 && (e.seq !== entries[i - 1].seq + 1 || e.prevHash !== entries[i - 1].hash)) return { ok: false, brokenAt: e.seq };
  }
  return { ok: true, length: entries.length, fromSeq: entries[0].seq, toSeq: entries[entries.length - 1].seq };
}

export const WORKFLOW_MESSAGES = Object.freeze({
  'notice.privacy': 'Checklist only: no photos are taken or uploaded. Do not write names, phone numbers or anything about people using the facility.',
  'notice.tickets': MESSAGES['ticket.after_confirmation'],
  'notice.offline_saved': MESSAGES['offline.saved'],
  'notice.offline_conflict': MESSAGES['offline.conflict'],
  'notify.inspection_submitted': 'Inspection {subjectId} at {facilityId} is waiting for review.',
  'notify.inspection_confirmed': 'Inspection {subjectId} at {facilityId} was confirmed with {corrections} correction(s) and {tickets} ticket(s).',
  'notify.inspection_rejected': 'Inspection {subjectId} at {facilityId} was rejected by a reviewer. See the review note.',
  'notify.ticket_created': 'New {priority} maintenance ticket {subjectId} at {facilityId}: {itemId} is {state}.',
  'notify.ticket_updated': 'Ticket {subjectId} at {facilityId} is now {status}.',
  'error.authentication_required': 'Sign in with a staff account to use inspections.',
  'error.authentication_not_configured': 'Staff sign-in is not configured on this server.',
  'error.staff_role_required': 'Your account does not have a toilet inspection staff role. Ask an administrator.',
  'error.forbidden': 'Your role cannot do this.',
  'error.wrong_jurisdiction': 'This facility is outside your jurisdiction.',
  'error.self_review_not_allowed': 'You cannot review an inspection you submitted. Another supervisor must review it.',
  'error.note_required': 'Add a short reason (at least 5 characters) for the correction or rejection.',
  'error.invalid_note': 'The note was not accepted. Remove phone numbers, e-mail addresses and identity numbers.',
  'error.personal_data_rejected': 'Personal data is not accepted. Remove names, contact details and identity numbers.',
  'error.invalid_submission': 'The inspection is incomplete or invalid.',
  'error.incomplete_states': 'Choose a condition for every checklist item.',
  'error.conflict': 'An inspection with this reference was already sent with different content.',
  'error.already_reviewed': 'This inspection was already reviewed. The list has been refreshed.',
  'error.bad_state': 'This ticket cannot move to that status.',
  'error.no_change': 'The ticket already has that status.',
  'error.not_found': 'Not found. It may have been removed or belongs to another area.',
  'error.rate_limited': 'Too many requests. Wait a minute and try again.',
  'error.storage_unavailable': 'Inspection storage is not available right now. Nothing was saved.',
  'error.network_error': 'The server could not be reached.',
  'error.request_failed': 'The request failed. Try again.',
});

/** Core message catalog plus the workflow messages; English base with the core locale hook. */
export const workflowMessages = createMessageCatalog({ ...MESSAGES, ...WORKFLOW_MESSAGES });

// ---------------------------------------------------------------------------
// Workflow over a store
// ---------------------------------------------------------------------------

const LIST_LIMIT_MAX = 100;
const SUMMARY_SCAN_LIMIT = 200;

function parseLimit(value, fallback = 50) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= LIST_LIMIT_MAX ? n : null;
}

/**
 * Runs the checklist workflow against a store (see createMemoryInspectionStore or the
 * Firestore store in api/_lib/toiletInspectionStore.js). The actor is
 * { ref, role, jurisdiction } and is resolved by the caller from a verified session.
 * Every method returns { ok:true, ... } or { ok:false, code }.
 */
export function createToiletInspectionWorkflow({
  store,
  facilities = DEMO_FACILITIES,
  scoring = DEFAULT_SCORING,
  policy = DEFAULT_POLICY,
  now = () => new Date().toISOString(),
  nowMs = () => Date.now(),
} = {}) {
  if (!store || typeof store.runInTransaction !== 'function') throw new Error('store required');
  const sv = validateScoringConfig(scoring);
  if (!sv.ok) throw new Error(`invalid scoring config: ${sv.errors[0]}`);
  const facilityById = new Map(facilities.map((f) => [f.id, f]));
  const scopeKey = (actor) => (actor.jurisdiction === '*' ? null : jurisdictionKey(actor.jurisdiction));
  const actorRefOf = (actor) => (actor && isOpaqueId(actor.ref) ? actor.ref : 'unknown');

  const denyIn = (tx, actor, action, subjectId, code = 'forbidden') => {
    tx.appendAudit({ type: 'access.denied', actorRef: actorRefOf(actor), actorRole: (actor && actor.role) || 'none', subjectId, data: { action, reason: code }, at: now() });
    return { ok: false, code };
  };
  const deny = (actor, action, subjectId, code) => store.runInTransaction(async (tx) => denyIn(tx, actor, action, subjectId, code));
  const facilitiesFor = (actor) => facilities.filter((f) => inJurisdiction(actor, f.jurisdiction));

  return {
    config: () => ({ ok: true, checklist: checklistConfig(scoring), scoring: copy(scoring) }),

    async whoami(actor) {
      if (!actor || !INSPECTION_ROLES.includes(actor.role) || !isOpaqueId(actor.ref)) return { ok: false, code: 'staff_role_required' };
      return {
        ok: true,
        actor: { ref: actor.ref, role: actor.role, jurisdiction: actor.jurisdiction, permissions: [...ROLE_PERMISSIONS[actor.role]] },
        storage: store.mode || 'unknown',
      };
    },

    async listFacilities(actor) {
      if (!actor || !INSPECTION_ROLES.includes(actor.role)) return deny(actor, 'list_facilities', null);
      const list = facilitiesFor(actor);
      if (!can(actor, 'view_all')) return { ok: true, facilities: list.map((f) => ({ ...f })) };
      const key = scopeKey(actor);
      const [confirmed, submitted, tickets] = await Promise.all([
        store.listInspections({ jurisdictionKey: key, status: 'confirmed', limit: SUMMARY_SCAN_LIMIT }),
        store.listInspections({ jurisdictionKey: key, status: 'submitted', limit: SUMMARY_SCAN_LIMIT }),
        store.listTickets({ jurisdictionKey: key, limit: SUMMARY_SCAN_LIMIT }),
      ]);
      const all = [...confirmed, ...submitted];
      return { ok: true, facilities: list.map((f) => ({ ...f, summary: summarizeFacility(f, all, tickets) })) };
    },

    async submit(actor, body) {
      const subject = body && isOpaqueId(body.inspectionId) ? body.inspectionId : null;
      if (!can(actor, 'submit')) return deny(actor, 'submit', subject);
      const v = validateChecklistSubmission(body, { facilities, scoring, policy, nowMs: nowMs() });
      if (!v.ok) {
        await store.runInTransaction(async (tx) => {
          tx.appendAudit({ type: 'inspection.rejected', actorRef: actor.ref, actorRole: actor.role, subjectId: null, data: { code: v.code, errorCount: v.errors.length }, at: now() });
        });
        return v;
      }
      if (!inJurisdiction(actor, v.facility.jurisdiction)) return deny(actor, 'submit', subject, 'wrong_jurisdiction');
      const at = now(); const atMs = nowMs();
      const record = buildInspectionRecord(v.value, { facility: v.facility, actor, now: at, nowMs: atMs, scoring });
      return store.runInTransaction(async (tx) => {
        const existing = await tx.getInspection(record.inspectionId);
        if (existing) {
          if (existing.contentHash === record.contentHash && existing.inspectorRef === actor.ref) return { ok: true, duplicate: true, inspection: existing };
          tx.appendAudit({ type: 'inspection.conflict', actorRef: actor.ref, actorRole: actor.role, subjectId: record.inspectionId, data: { facilityId: record.facilityId }, at });
          return { ok: false, code: 'conflict' };
        }
        tx.putInspection(record);
        tx.addNotification(buildNotification('inspection_submitted', {
          audienceRole: 'supervisor', jurisdiction: record.jurisdiction, subjectId: record.inspectionId, facilityId: record.facilityId,
          params: { provisionalGrade: record.reported.score.grade }, now: at, nowMs: atMs,
        }));
        tx.appendAudit({
          type: 'inspection.submitted', actorRef: actor.ref, actorRole: actor.role, subjectId: record.inspectionId,
          data: { facilityId: record.facilityId, contentHash: record.contentHash, scoringVersion: scoring.version, provisionalGrade: record.reported.score.grade },
          at,
        });
        return { ok: true, duplicate: false, inspection: record };
      });
    },

    async listInspections(actor, query = {}) {
      if (!can(actor, 'view_all') && !can(actor, 'view_own')) return deny(actor, 'list_inspections', null);
      const limit = parseLimit(query.limit);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      if (query.status !== undefined && query.status !== '' && !INSPECTION_STATUSES.includes(query.status)) return { ok: false, code: 'invalid_query', errors: ['status invalid'] };
      if (query.facilityId !== undefined && query.facilityId !== '' && !isOpaqueId(query.facilityId)) return { ok: false, code: 'invalid_query', errors: ['facilityId invalid'] };
      const items = await store.listInspections({
        jurisdictionKey: scopeKey(actor),
        facilityId: query.facilityId || null,
        status: query.status || null,
        inspectorRef: can(actor, 'view_all') ? null : actor.ref,
        limit,
      });
      return { ok: true, items };
    },

    async getInspection(actor, id) {
      if (!isOpaqueId(id)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'view_all') && !can(actor, 'view_own')) return deny(actor, 'view_inspection', id);
      const record = await store.getInspection(id);
      if (!record) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, record.jurisdiction)) return deny(actor, 'view_inspection', id, 'wrong_jurisdiction');
      if (!can(actor, 'view_all') && record.inspectorRef !== actor.ref) return deny(actor, 'view_inspection', id);
      const tickets = (await Promise.all((record.ticketIds || []).map((t) => store.getTicket(t)))).filter(Boolean);
      return { ok: true, inspection: record, tickets };
    },

    /** Confirm (tickets follow from the existing rule) or reject. One transaction. */
    async review(actor, id, body) {
      if (!isOpaqueId(id)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'confirm') || !can(actor, 'create_ticket')) return deny(actor, 'review', id);
      if (body && typeof body === 'object' && findPersonalData(body).length) return { ok: false, code: 'personal_data_rejected' };
      return store.runInTransaction(async (tx) => {
        const record = await tx.getInspection(id);
        if (!record) return { ok: false, code: 'not_found' };
        if (!inJurisdiction(actor, record.jurisdiction)) return denyIn(tx, actor, 'review', id, 'wrong_jurisdiction');
        const at = now(); const atMs = nowMs();
        const r = applyReview(record, body, { actor, now: at, nowMs: atMs, scoring });
        if (!r.ok) {
          if (r.code === 'self_review_not_allowed') return denyIn(tx, actor, 'review', id, r.code);
          return r;
        }
        for (const t of r.tickets) {
          if (await tx.getTicket(t.ticketId)) return { ok: false, code: 'conflict' };
        }
        tx.putInspection(r.record);
        r.tickets.forEach((t) => tx.putTicket(t));
        const confirmed = r.record.status === 'confirmed';
        tx.addNotification(buildNotification(confirmed ? 'inspection_confirmed' : 'inspection_rejected', {
          audienceActorRef: record.inspectorRef, jurisdiction: record.jurisdiction, subjectId: id, facilityId: record.facilityId,
          params: confirmed ? { corrections: r.record.review.corrections.length, tickets: r.tickets.length } : {}, now: at, nowMs: atMs,
        }));
        for (const t of r.tickets) {
          tx.addNotification(buildNotification('ticket_created', {
            audienceRole: 'maintenance', jurisdiction: t.jurisdiction, subjectId: t.ticketId, facilityId: t.facilityId,
            params: { itemId: t.itemId, state: t.state, priority: t.priority }, now: at, nowMs: atMs,
          }));
        }
        tx.appendAudit({
          type: confirmed ? 'inspection.confirmed' : 'inspection.review_rejected', actorRef: actor.ref, actorRole: actor.role, subjectId: id,
          data: confirmed
            ? { facilityId: record.facilityId, score: r.record.review.score.score, grade: r.record.review.score.grade, configHash: r.record.review.score.configHash, corrections: r.record.review.corrections.length, tickets: r.tickets.length }
            : { facilityId: record.facilityId },
          at,
        });
        for (const t of r.tickets) {
          tx.appendAudit({ type: 'ticket.created', actorRef: actor.ref, actorRole: actor.role, subjectId: t.ticketId, data: { inspectionId: id, itemId: t.itemId, state: t.state, priority: t.priority }, at });
        }
        return { ok: true, inspection: r.record, tickets: r.tickets };
      });
    },

    async facilityHistory(actor, facilityId) {
      if (!isOpaqueId(facilityId)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'view_all')) return deny(actor, 'facility_history', facilityId);
      const facility = facilityById.get(facilityId);
      if (!facility) return { ok: false, code: 'not_found' };
      if (!inJurisdiction(actor, facility.jurisdiction)) return deny(actor, 'facility_history', facilityId, 'wrong_jurisdiction');
      const [confirmed, submitted, tickets] = await Promise.all([
        store.listInspections({ facilityId, status: 'confirmed', limit: LIST_LIMIT_MAX }),
        store.listInspections({ facilityId, status: 'submitted', limit: LIST_LIMIT_MAX }),
        store.listTickets({ facilityId, limit: LIST_LIMIT_MAX }),
      ]);
      return { ok: true, summary: summarizeFacility(facility, [...confirmed, ...submitted], tickets), tickets };
    },

    async listTickets(actor, query = {}) {
      if (!can(actor, 'view_tickets') && !can(actor, 'view_all')) return deny(actor, 'list_tickets', null);
      const limit = parseLimit(query.limit);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      if (query.status !== undefined && query.status !== '' && !TICKET_STATUSES.includes(query.status)) return { ok: false, code: 'invalid_query', errors: ['status invalid'] };
      if (query.facilityId !== undefined && query.facilityId !== '' && !isOpaqueId(query.facilityId)) return { ok: false, code: 'invalid_query', errors: ['facilityId invalid'] };
      const items = await store.listTickets({ jurisdictionKey: scopeKey(actor), status: query.status || null, facilityId: query.facilityId || null, limit });
      return { ok: true, items };
    },

    async updateTicket(actor, ticketId, body) {
      if (!isOpaqueId(ticketId)) return { ok: false, code: 'invalid_id' };
      if (!can(actor, 'update_ticket')) return deny(actor, 'update_ticket', ticketId);
      if (body && typeof body === 'object' && findPersonalData(body).length) return { ok: false, code: 'personal_data_rejected' };
      return store.runInTransaction(async (tx) => {
        const ticket = await tx.getTicket(ticketId);
        if (!ticket) return { ok: false, code: 'not_found' };
        if (!inJurisdiction(actor, ticket.jurisdiction)) return denyIn(tx, actor, 'update_ticket', ticketId, 'wrong_jurisdiction');
        const at = now(); const atMs = nowMs();
        const r = applyTicketUpdate(ticket, body, { actor, now: at, nowMs: atMs });
        if (!r.ok) return r;
        tx.putTicket(r.ticket);
        tx.addNotification(buildNotification('ticket_updated', {
          audienceRole: 'supervisor', jurisdiction: ticket.jurisdiction, subjectId: ticketId, facilityId: ticket.facilityId,
          params: { status: r.ticket.status, itemId: ticket.itemId }, now: at, nowMs: atMs,
        }));
        tx.appendAudit({ type: 'ticket.updated', actorRef: actor.ref, actorRole: actor.role, subjectId: ticketId, data: { from: r.from, status: r.ticket.status, facilityId: ticket.facilityId }, at });
        return { ok: true, ticket: r.ticket };
      });
    },

    async listNotifications(actor, query = {}) {
      if (!actor || !INSPECTION_ROLES.includes(actor.role) || !isOpaqueId(actor.ref)) return deny(actor, 'list_notifications', null);
      const limit = parseLimit(query.limit, 30);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      const items = await store.listNotifications({ role: actor.role, jurisdictionKey: scopeKey(actor), actorRef: actor.ref, limit });
      return { ok: true, items };
    },

    async auditLog(actor, query = {}) {
      if (!can(actor, 'view_audit')) return deny(actor, 'view_audit', null);
      const limit = parseLimit(query.limit, 100);
      if (limit === null) return { ok: false, code: 'invalid_query', errors: [`limit must be 1..${LIST_LIMIT_MAX}`] };
      const entries = await store.listAudit({ limit });
      return { ok: true, entries, verify: verifyAuditWindow(entries) };
    },
  };
}
