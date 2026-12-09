/**
 * Complaint status timeline with department handoff history (#2846).
 *
 * Keeps an append-only record of what happened to a complaint and shows it to
 * the resident as a readable timeline: received, assigned, in progress,
 * referred, resolved and reopened, each with a time and the department that
 * was responsible at that moment. Referrals between departments are listed as
 * a handoff history with how long the complaint sat in each department.
 *
 * Rules enforced here, not left to the screen:
 *  - only legal moves between states, times that never go backwards and never
 *    lie in the future, and a department that changes only by a referral;
 *  - an officer can only write to a complaint that is currently with their own
 *    department; a moderator or administrator can correct an entry with a
 *    reason; a resident can only ask to reopen their own resolved complaint
 *    within a window; nobody edits history in place (corrections keep every
 *    earlier version);
 *  - public notes are checked for phone numbers, e-mail addresses and ID
 *    numbers and are refused if they contain them;
 *  - every complaint carries an official source link and a last-verified time,
 *    and an old verification is shown as stale.
 *
 * Pure in-process module: no network, no storage. Departments, officers and
 * complaints in the demo data are synthetic. Results are information from the
 * records handed to the store; they are not a live feed from any government
 * system.
 */

export const COMPLAINT_STATES = Object.freeze(['received', 'assigned', 'in_progress', 'referred', 'resolved', 'reopened']);

const TRANSITIONS = Object.freeze({
  '': ['received'],
  received: ['assigned', 'referred'],
  assigned: ['in_progress', 'referred'],
  in_progress: ['resolved', 'referred'],
  referred: ['assigned'],
  resolved: ['reopened'],
  reopened: ['assigned', 'in_progress', 'referred'],
});

export const STATE_LABELS = Object.freeze({
  received: 'Received',
  assigned: 'Assigned',
  in_progress: 'In progress',
  referred: 'Referred to another department',
  resolved: 'Resolved',
  reopened: 'Reopened',
});

export const REOPEN_WINDOW_DAYS = 30;
export const STALE_UPDATE_DAYS = 14;
export const STALE_VERIFICATION_DAYS = 30;
const MAX_NOTE = 280;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const DAY_MS = 86400000;

export class TimelineError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TimelineError';
    this.code = code;
  }
}

const err = (code, message) => new TimelineError(code, message);

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

export function findPersonalData(text) {
  const t = String(text || '');
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(t)) return 'an e-mail address';
  if (/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/.test(t)) return 'a 12 digit ID number';
  if (/(?:\+?\d[\s().-]?){10,}/.test(t)) return 'a phone number';
  if (/\b[A-Z]{5}\d{4}[A-Z]\b/i.test(t)) return 'a PAN-style number';
  return null;
}

function cleanNote(note, { required = false, label = 'note' } = {}) {
  const value = typeof note === 'string' ? note.trim() : '';
  if (!value) {
    if (required) throw err('invalid_input', `A ${label} of at least 5 characters is required.`);
    return '';
  }
  if (required && value.length < 5) throw err('invalid_input', `A ${label} of at least 5 characters is required.`);
  if (value.length > MAX_NOTE) throw err('invalid_input', `The ${label} is longer than ${MAX_NOTE} characters.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/.test(value)) throw err('invalid_input', `The ${label} contains characters that are not allowed.`);
  const pii = findPersonalData(value);
  if (pii) throw err('personal_data', `The ${label} appears to contain ${pii}. Remove it. Notes are shown to the resident and are not for personal details.`);
  return value;
}

function parseTime(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw err('invalid_input', `${label} must be an ISO date and time with a time zone, for example 2026-12-01T10:30:00+05:30.`);
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw err('invalid_input', `${label} is not a real date.`);
  return ms;
}

function checkRef(ref) {
  if (typeof ref !== 'string' || !/^[A-Z0-9][A-Z0-9-]{5,31}$/.test(ref)) {
    throw err('invalid_reference', 'The complaint reference should be 6 to 32 letters, digits or hyphens, in capital letters.');
  }
  return ref;
}

export function checkOfficialSource(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw err('invalid_source', 'The official source must be a web address.');
  }
  if (u.protocol !== 'https:' || !/(^|\.)(gov\.in|nic\.in)$/i.test(u.hostname)) {
    throw err('invalid_source', 'The official source must be an https address on a gov.in or nic.in site.');
  }
  return u.toString();
}

/** Replays a list of events and throws the first rule that is broken. */
export function validateChain(events, departments, nowMs = Date.now()) {
  let prevStatus = '';
  let prevDept = null;
  let prevAt = -Infinity;
  events.forEach((e, i) => {
    if (!COMPLAINT_STATES.includes(e.status)) throw err('invalid_status', `Step ${i + 1}: unknown status.`);
    if (!TRANSITIONS[prevStatus].includes(e.status)) {
      throw err('invalid_transition', `Step ${i + 1}: a complaint cannot go from ${prevStatus || 'nothing'} to ${e.status}.`);
    }
    if (!departments.has(e.departmentId)) throw err('invalid_department', `Step ${i + 1}: unknown department.`);
    if (prevDept !== null) {
      if (e.status === 'referred' && e.departmentId === prevDept) throw err('invalid_department', `Step ${i + 1}: a referral must name a different department.`);
      if (e.status !== 'referred' && e.departmentId !== prevDept) throw err('invalid_department', `Step ${i + 1}: the department can only change by a referral.`);
    }
    const at = Date.parse(e.at);
    if (at < prevAt) throw err('invalid_time', `Step ${i + 1}: the time is earlier than the previous step.`);
    if (at > nowMs + CLOCK_SKEW_MS) throw err('invalid_time', `Step ${i + 1}: the time is in the future.`);
    prevStatus = e.status;
    prevDept = e.departmentId;
    prevAt = at;
  });
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

function needActor(actor) {
  if (!actor || typeof actor.id !== 'string' || !actor.id || typeof actor.role !== 'string') {
    throw err('forbidden', 'You must be signed in to do this.');
  }
  return actor;
}

function officerMayWrite(actor, currentDept) {
  if (actor.role === 'admin') return true;
  return actor.role === 'officer' && typeof actor.departmentId === 'string' && actor.departmentId === currentDept;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export function createComplaintTimelineStore({ departments, now = () => new Date() } = {}) {
  if (!Array.isArray(departments) || departments.length === 0) throw err('invalid_input', 'At least one department is required.');
  const deptMap = new Map();
  for (const d of departments) {
    if (!d || typeof d.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(d.id) || typeof d.name !== 'string' || !d.name.trim()) {
      throw err('invalid_input', 'Each department needs an id (lowercase letters, digits, hyphens) and a name.');
    }
    deptMap.set(d.id, d.name.trim());
  }
  const complaints = new Map();
  let counter = 0;

  const get = (ref) => {
    const c = complaints.get(checkRef(ref));
    if (!c) throw err('not_found', 'No complaint was found for this reference. Check the reference on your acknowledgement and try again.');
    return c;
  };
  const effective = (c) => c.events.filter((e) => !e.withdrawn);
  const current = (c) => {
    const list = effective(c);
    return list[list.length - 1];
  };
  const log = (c, entry) => {
    c.changes.push({ changeId: `c${c.changes.length + 1}`, at: now().toISOString(), ...entry });
  };
  const nowMs = () => now().getTime();

  function makeEvent(c, fields, actor, source) {
    counter += 1;
    return {
      eventId: `e${counter}`,
      status: fields.status,
      departmentId: fields.departmentId,
      at: fields.at,
      note: fields.note || '',
      actorRole: actor.role,
      actorId: actor.id,
      source,
      idempotencyKey: fields.idempotencyKey || null,
      revisions: [],
      withdrawn: false,
    };
  }

  function append(c, actor, fields, source) {
    const candidate = makeEvent(c, fields, actor, source);
    validateChain([...effective(c), candidate], deptMap, nowMs());
    c.events.push(candidate);
    log(c, { kind: 'event_added', eventId: candidate.eventId, actorRole: actor.role, actorId: actor.id, reason: `Step recorded: ${STATE_LABELS[candidate.status]}` });
    return candidate;
  }

  return {
    departments: () => [...deptMap].map(([id, name]) => ({ id, name })),

    /** Opens a complaint with its first (received) entry. */
    openComplaint(actor, input) {
      needActor(actor);
      const ref = checkRef(input && input.complaintRef);
      if (complaints.has(ref)) throw err('duplicate', 'A complaint with this reference already exists.');
      if (!deptMap.has(input.departmentId)) throw err('invalid_department', 'Choose a known department.');
      if (!officerMayWrite(actor, input.departmentId)) throw err('forbidden', 'Only an officer of the receiving department or an administrator can open a complaint.');
      const source = checkOfficialSource(input.officialSource);
      const verified = parseTime(input.lastVerifiedAt, 'The last verified time');
      if (verified > nowMs() + CLOCK_SKEW_MS) throw err('invalid_time', 'The last verified time is in the future.');
      parseTime(input.receivedAt, 'The received time');
      const c = { complaintRef: ref, officialSource: source, lastVerifiedAt: input.lastVerifiedAt, events: [], changes: [] };
      append(c, actor, { status: 'received', departmentId: input.departmentId, at: input.receivedAt, note: cleanNote(input.note) }, 'official');
      complaints.set(ref, c);
      return this.getTimeline(ref);
    },

    /** An officer of the department that currently holds the complaint adds the next step. */
    recordEvent(actor, ref, input) {
      needActor(actor);
      const c = get(ref);
      const cur = current(c);
      if (!officerMayWrite(actor, cur.departmentId)) {
        throw err('forbidden', 'Only an officer of the department that currently holds this complaint, or an administrator, can add a step.');
      }
      if (!input || typeof input !== 'object') throw err('invalid_input', 'Missing step details.');
      if (input.status === 'reopened') throw err('invalid_input', 'A reopened step comes from the resident request. Use the reopen request.');
      if (input.idempotencyKey) {
        const dup = c.events.find((e) => e.idempotencyKey === input.idempotencyKey);
        if (dup) return { event: { ...dup }, duplicate: true };
      }
      const status = input.status;
      const departmentId = status === 'referred' ? input.departmentId : cur.departmentId;
      if (status === 'referred' && !input.departmentId) throw err('invalid_department', 'A referral must name the receiving department.');
      const at = input.at;
      parseTime(at, 'The time');
      if (cur.status === status && cur.departmentId === departmentId && cur.at === at) {
        throw err('duplicate', 'This step is already recorded.');
      }
      const note = cleanNote(input.note, { required: status === 'referred', label: status === 'referred' ? 'reason for the referral' : 'note' });
      const event = append(c, actor, { status, departmentId, at, note, idempotencyKey: input.idempotencyKey }, 'official');
      return { event: { ...event }, duplicate: false };
    },

    /** The resident asks for a resolved complaint to be reopened, with a reason. */
    requestReopen(actor, ref, input) {
      needActor(actor);
      if (actor.role !== 'citizen') throw err('forbidden', 'Only the resident who filed the complaint can ask to reopen it.');
      const c = get(ref);
      if (!Array.isArray(actor.complaintRefs) || !actor.complaintRefs.includes(c.complaintRef)) {
        throw err('forbidden', 'You can only reopen your own complaint.');
      }
      const cur = current(c);
      if (cur.status !== 'resolved') throw err('invalid_transition', 'Only a resolved complaint can be reopened.');
      const reason = cleanNote(input && input.reason, { required: true, label: 'reason' });
      const at = (input && input.at) || now().toISOString();
      parseTime(at, 'The time');
      const days = (Date.parse(at) - Date.parse(cur.at)) / DAY_MS;
      if (days > REOPEN_WINDOW_DAYS) {
        throw err('window_closed', `The ${REOPEN_WINDOW_DAYS} day window to reopen this complaint has passed. File a new complaint and mention this reference.`);
      }
      const event = append(c, actor, { status: 'reopened', departmentId: cur.departmentId, at, note: reason }, 'resident_request');
      return { ...event };
    },

    /** Officer or administrator confirms the official source is still correct. */
    verifySource(actor, ref, { officialSource, verifiedAt } = {}) {
      needActor(actor);
      const c = get(ref);
      if (!officerMayWrite(actor, current(c).departmentId)) throw err('forbidden', 'Only an officer of the current department or an administrator can verify the source.');
      const before = { officialSource: c.officialSource, lastVerifiedAt: c.lastVerifiedAt };
      const nextSource = officialSource ? checkOfficialSource(officialSource) : c.officialSource;
      const at = verifiedAt || now().toISOString();
      const t = parseTime(at, 'The verified time');
      if (t > nowMs() + CLOCK_SKEW_MS) throw err('invalid_time', 'The verified time is in the future.');
      if (t < Date.parse(c.lastVerifiedAt)) throw err('invalid_time', 'The verified time is older than the current one.');
      c.officialSource = nextSource;
      c.lastVerifiedAt = at;
      log(c, { kind: 'source_verified', actorRole: actor.role, actorId: actor.id, reason: 'Source verified', before, after: { officialSource: nextSource, lastVerifiedAt: at } });
      return { officialSource: nextSource, lastVerifiedAt: at };
    },

    /** Moderator or administrator corrects an entry. The earlier version is kept. */
    correctEvent(actor, ref, eventId, patch, reason) {
      needActor(actor);
      if (!['moderator', 'admin'].includes(actor.role)) throw err('forbidden', 'Only a moderator or administrator can correct an entry.');
      const c = get(ref);
      const target = c.events.find((e) => e.eventId === eventId && !e.withdrawn);
      if (!target) throw err('not_found', 'That entry does not exist.');
      const why = cleanNote(reason, { required: true, label: 'reason for the correction' });
      if (!patch || typeof patch !== 'object') throw err('invalid_input', 'Missing correction.');
      const allowed = ['at', 'note', 'departmentId'];
      const unknown = Object.keys(patch).filter((k) => !allowed.includes(k));
      if (unknown.length || Object.keys(patch).length === 0) throw err('invalid_input', 'A correction can change the time, note or department.');
      const next = { ...target };
      if ('at' in patch) {
        parseTime(patch.at, 'The corrected time');
        next.at = patch.at;
      }
      if ('note' in patch) next.note = cleanNote(patch.note, { required: target.status === 'referred' || target.status === 'reopened' });
      if ('departmentId' in patch) next.departmentId = patch.departmentId;
      const trial = c.events.map((e) => (e === target ? next : e)).filter((e) => !e.withdrawn);
      validateChain(trial, deptMap, nowMs());
      const before = { at: target.at, note: target.note, departmentId: target.departmentId };
      target.revisions.push({ ...before, replacedAt: now().toISOString(), replacedBy: actor.id, reason: why });
      target.at = next.at;
      target.note = next.note;
      target.departmentId = next.departmentId;
      log(c, { kind: 'event_corrected', eventId, actorRole: actor.role, actorId: actor.id, reason: why, before, after: { at: next.at, note: next.note, departmentId: next.departmentId } });
      return { ...target, revisions: target.revisions.map((r) => ({ ...r })) };
    },

    /** Moderator or administrator withdraws an entry entered by mistake (it stays in the history). */
    withdrawEvent(actor, ref, eventId, reason) {
      needActor(actor);
      if (!['moderator', 'admin'].includes(actor.role)) throw err('forbidden', 'Only a moderator or administrator can withdraw an entry.');
      const c = get(ref);
      const target = c.events.find((e) => e.eventId === eventId && !e.withdrawn);
      if (!target) throw err('not_found', 'That entry does not exist.');
      if (target.status === 'received' && effective(c).length === 1) throw err('invalid_transition', 'The first entry cannot be withdrawn.');
      const why = cleanNote(reason, { required: true, label: 'reason for withdrawing' });
      const trial = effective(c).filter((e) => e !== target);
      validateChain(trial, deptMap, nowMs());
      target.withdrawn = true;
      log(c, { kind: 'event_withdrawn', eventId, actorRole: actor.role, actorId: actor.id, reason: why });
      return true;
    },

    getTimeline(ref, options = {}) {
      const c = get(ref);
      return buildTimelineView(c, deptMap, options.now ? options.now() : now());
    },

    /** Full change log with actor ids, for moderators and administrators only. */
    auditLog(actor, ref) {
      needActor(actor);
      if (!['moderator', 'admin'].includes(actor.role)) throw err('forbidden', 'Only a moderator or administrator can read the audit log.');
      return get(ref).changes.map((x) => ({ ...x }));
    },

    /** Reference numbers and current status only, for officers and above. */
    listOpen(actor) {
      needActor(actor);
      if (!['officer', 'moderator', 'admin'].includes(actor.role)) throw err('forbidden', 'Only staff can list complaints.');
      return [...complaints.values()]
        .map((c) => ({ c, cur: current(c) }))
        .filter(({ cur }) => cur.status !== 'resolved')
        .filter(({ cur }) => actor.role !== 'officer' || cur.departmentId === actor.departmentId)
        .map(({ c, cur }) => ({ complaintRef: c.complaintRef, status: cur.status, departmentId: cur.departmentId }));
    },
  };
}

// ---------------------------------------------------------------------------
// View model for the resident
// ---------------------------------------------------------------------------

function describe(e, prev, name) {
  const dept = name(e.departmentId);
  switch (e.status) {
    case 'received': return `${dept} received your complaint.`;
    case 'assigned': return `${dept} assigned an officer to your complaint.`;
    case 'in_progress': return `${dept} is working on your complaint.`;
    case 'referred': return `${name(prev.departmentId)} referred your complaint to ${dept}.`;
    case 'resolved': return `${dept} marked your complaint as resolved.`;
    case 'reopened': return `Your complaint was reopened with ${dept}.`;
    default: return '';
  }
}

export function buildTimelineView(c, deptMap, nowDate) {
  const name = (id) => deptMap.get(id) || 'Unknown department';
  const events = c.events.filter((e) => !e.withdrawn);
  const nowMs = nowDate.getTime();
  const steps = events.map((e, i) => ({
    eventId: e.eventId,
    seq: i + 1,
    status: e.status,
    label: STATE_LABELS[e.status],
    description: describe(e, events[i - 1], name),
    departmentId: e.departmentId,
    departmentName: name(e.departmentId),
    at: e.at,
    note: e.note,
    byResident: e.source === 'resident_request',
    corrected: e.revisions.length > 0,
  }));

  const handoffs = [];
  let heldSince = events[0].at;
  events.forEach((e, i) => {
    if (e.status === 'referred') {
      const prev = events[i - 1];
      handoffs.push({
        fromDepartmentId: prev.departmentId,
        fromDepartmentName: name(prev.departmentId),
        toDepartmentId: e.departmentId,
        toDepartmentName: name(e.departmentId),
        at: e.at,
        reason: e.note,
        daysInPreviousDepartment: Math.max(0, Math.round(((Date.parse(e.at) - Date.parse(heldSince)) / DAY_MS) * 10) / 10),
      });
      heldSince = e.at;
    }
  });

  const cur = events[events.length - 1];
  const open = cur.status !== 'resolved';
  const idleDays = Math.floor((nowMs - Date.parse(cur.at)) / DAY_MS);
  const verifiedAge = Math.floor((nowMs - Date.parse(c.lastVerifiedAt)) / DAY_MS);
  const resolvedAge = !open ? (nowMs - Date.parse(cur.at)) / DAY_MS : null;

  return {
    complaintRef: c.complaintRef,
    currentStatus: cur.status,
    currentStatusLabel: STATE_LABELS[cur.status],
    currentDepartmentId: cur.departmentId,
    currentDepartmentName: name(cur.departmentId),
    summary: `${STATE_LABELS[cur.status]}. With ${name(cur.departmentId)} since ${cur.at}.`,
    steps,
    handoffs,
    openDays: Math.max(0, Math.floor((nowMs - Date.parse(events[0].at)) / DAY_MS)),
    idleDays: open ? Math.max(0, idleDays) : 0,
    noRecentUpdate: open && idleDays >= STALE_UPDATE_DAYS,
    reopen: {
      allowed: !open && resolvedAge <= REOPEN_WINDOW_DAYS,
      until: !open ? new Date(Date.parse(cur.at) + REOPEN_WINDOW_DAYS * DAY_MS).toISOString() : null,
    },
    nextStates: (TRANSITIONS[cur.status] || []).filter((s) => s !== 'reopened'),
    source: {
      officialSource: c.officialSource,
      lastVerifiedAt: c.lastVerifiedAt,
      verificationAgeDays: Math.max(0, verifiedAge),
      verificationStale: verifiedAge > STALE_VERIFICATION_DAYS,
    },
    changeHistory: c.changes.map((x) => ({
      changeId: x.changeId,
      at: x.at,
      kind: x.kind,
      actorRole: x.actorRole,
      reason: x.reason,
    })),
    advisory: 'This timeline shows the records entered by the departments. It is not a live feed from any government system.',
  };
}

// ---------------------------------------------------------------------------
// Synthetic demo data (no real complaints, people or departments)
// ---------------------------------------------------------------------------

export const DEMO_DEPARTMENTS = Object.freeze([
  { id: 'dept-water', name: 'Example Water Supply Department' },
  { id: 'dept-roads', name: 'Example Roads Department' },
  { id: 'dept-sanitation', name: 'Example Sanitation Department' },
]);

export const DEMO_SOURCE = 'https://example.gov.in/grievance-redressal';

export function createDemoTimelineStore(now = () => new Date()) {
  const store = createComplaintTimelineStore({ departments: DEMO_DEPARTMENTS, now });
  const base = now().getTime();
  // Seed times are offsets from the store clock so the demo is never "in the future".
  const ago = (days) => new Date(base - days * DAY_MS).toISOString();
  const water = { id: 'demo-officer-water', role: 'officer', departmentId: 'dept-water' };
  const roads = { id: 'demo-officer-roads', role: 'officer', departmentId: 'dept-roads' };
  const sanitation = { id: 'demo-officer-sanitation', role: 'officer', departmentId: 'dept-sanitation' };
  const open = (actor, ref, dept, at) =>
    store.openComplaint(actor, { complaintRef: ref, departmentId: dept, receivedAt: at, officialSource: DEMO_SOURCE, lastVerifiedAt: ago(8) });

  open(water, 'DEMO-1001', 'dept-water', ago(19));
  store.recordEvent(water, 'DEMO-1001', { status: 'assigned', at: ago(18) });
  store.recordEvent(water, 'DEMO-1001', { status: 'in_progress', at: ago(16) });
  store.recordEvent(water, 'DEMO-1001', { status: 'referred', departmentId: 'dept-roads', at: ago(13), note: 'The leak is under the road surface and needs road cutting.' });
  store.recordEvent(roads, 'DEMO-1001', { status: 'assigned', at: ago(12) });
  store.recordEvent(roads, 'DEMO-1001', { status: 'in_progress', at: ago(9) });

  open(sanitation, 'DEMO-1002', 'dept-sanitation', ago(1));

  open(roads, 'DEMO-1003', 'dept-roads', ago(34));
  store.recordEvent(roads, 'DEMO-1003', { status: 'assigned', at: ago(33) });
  store.recordEvent(roads, 'DEMO-1003', { status: 'in_progress', at: ago(31) });
  store.recordEvent(roads, 'DEMO-1003', { status: 'resolved', at: ago(19), note: 'Pothole filled and surface levelled.' });
  return store;
}

export const DEMO_REFERENCES = Object.freeze(['DEMO-1001', 'DEMO-1002', 'DEMO-1003']);
