import { describe, it, expect } from 'vitest';
import {
  COMPLAINT_STATES,
  DEMO_DEPARTMENTS,
  DEMO_SOURCE,
  REOPEN_WINDOW_DAYS,
  TimelineError,
  checkOfficialSource,
  createComplaintTimelineStore,
  createDemoTimelineStore,
  findPersonalData,
  validateChain,
} from './complaintStatusTimelineService.js';

const NOW = new Date('2026-12-09T10:00:00+05:30');
const clock = (d = NOW) => () => d;
const water = { id: 'o-w', role: 'officer', departmentId: 'dept-water' };
const roads = { id: 'o-r', role: 'officer', departmentId: 'dept-roads' };
const mod = { id: 'm-1', role: 'moderator' };
const admin = { id: 'a-1', role: 'admin' };
const resident = (refs) => ({ id: 'c-1', role: 'citizen', complaintRefs: refs });

function fresh(now = NOW) {
  const store = createComplaintTimelineStore({ departments: DEMO_DEPARTMENTS, now: clock(now) });
  store.openComplaint(water, {
    complaintRef: 'CMP-0001',
    departmentId: 'dept-water',
    receivedAt: '2026-11-20T09:00:00+05:30',
    officialSource: DEMO_SOURCE,
    lastVerifiedAt: '2026-12-01T09:00:00+05:30',
  });
  return store;
}

const code = (fn) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TimelineError);
    return e.code;
  }
  return 'no_error';
};

describe('setup and validation helpers', () => {
  it('lists the six states and validates the store setup', () => {
    expect(COMPLAINT_STATES).toEqual(['received', 'assigned', 'in_progress', 'referred', 'resolved', 'reopened']);
    expect(code(() => createComplaintTimelineStore({ departments: [] }))).toBe('invalid_input');
    expect(code(() => createComplaintTimelineStore({ departments: [{ id: 'Bad Id', name: 'x' }] }))).toBe('invalid_input');
    expect(code(() => createComplaintTimelineStore({ departments: [{ id: 'ok', name: ' ' }] }))).toBe('invalid_input');
  });

  it('accepts only https gov.in or nic.in sources', () => {
    expect(checkOfficialSource('https://example.gov.in/x')).toBe('https://example.gov.in/x');
    expect(checkOfficialSource('https://sub.nic.in/')).toBe('https://sub.nic.in/');
    for (const bad of ['http://example.gov.in', 'https://example.com', 'https://gov.in.evil.com', 'nonsense', 'https://notgov.in']) {
      expect(code(() => checkOfficialSource(bad))).toBe('invalid_source');
    }
  });

  it('detects personal data in notes', () => {
    expect(findPersonalData('call me on 98765 43210')).toBe('a phone number');
    expect(findPersonalData('mail a.b@example.org')).toBe('an e-mail address');
    expect(findPersonalData('id 1234 5678 9012')).toBe('a 12 digit ID number');
    expect(findPersonalData('ABCDE1234F')).toBe('a PAN-style number');
    expect(findPersonalData('Pothole near ward 12 on 2026-11-20 reference DEMO-1001')).toBe(null);
  });
});

describe('opening a complaint', () => {
  it('creates the received entry and returns the resident view', () => {
    const store = fresh();
    const v = store.getTimeline('CMP-0001');
    expect(v.currentStatus).toBe('received');
    expect(v.steps).toHaveLength(1);
    expect(v.steps[0].description).toBe('Example Water Supply Department received your complaint.');
    expect(v.source).toMatchObject({ officialSource: DEMO_SOURCE, verificationStale: false, verificationAgeDays: 8 });
    expect(v.advisory).toMatch(/not a live feed/);
  });

  it('rejects bad references, duplicates, unknown departments, bad sources and wrong officers', () => {
    const store = fresh();
    const base = { complaintRef: 'CMP-0002', departmentId: 'dept-water', receivedAt: '2026-11-20T09:00:00+05:30', officialSource: DEMO_SOURCE, lastVerifiedAt: '2026-12-01T09:00:00+05:30' };
    expect(code(() => store.openComplaint(water, { ...base, complaintRef: 'bad' }))).toBe('invalid_reference');
    expect(code(() => store.openComplaint(water, { ...base, complaintRef: 'CMP-0001' }))).toBe('duplicate');
    expect(code(() => store.openComplaint(water, { ...base, departmentId: 'nope' }))).toBe('invalid_department');
    expect(code(() => store.openComplaint(water, { ...base, officialSource: 'http://x.gov.in' }))).toBe('invalid_source');
    expect(code(() => store.openComplaint(roads, base))).toBe('forbidden');
    expect(code(() => store.openComplaint({ id: 'c', role: 'citizen' }, base))).toBe('forbidden');
    expect(code(() => store.openComplaint(null, base))).toBe('forbidden');
    expect(code(() => store.openComplaint(water, { ...base, receivedAt: '2026-12-31T09:00:00+05:30' }))).toBe('invalid_time');
    expect(code(() => store.openComplaint(water, { ...base, receivedAt: 'yesterday' }))).toBe('invalid_input');
    expect(code(() => store.openComplaint(water, { ...base, lastVerifiedAt: '2027-01-01T00:00:00Z' }))).toBe('invalid_time');
  });

  it('returns a clear not-found error for an unknown reference', () => {
    const store = fresh();
    expect(code(() => store.getTimeline('CMP-9999'))).toBe('not_found');
    expect(code(() => store.getTimeline('x'))).toBe('invalid_reference');
    expect(code(() => store.getTimeline(undefined))).toBe('invalid_reference');
  });
});

describe('recording steps', () => {
  it('walks received, assigned, in progress, referred, assigned, in progress, resolved with handoff history', () => {
    const store = fresh();
    store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' });
    store.recordEvent(water, 'CMP-0001', { status: 'in_progress', at: '2026-11-23T10:00:00+05:30' });
    store.recordEvent(water, 'CMP-0001', { status: 'referred', departmentId: 'dept-roads', at: '2026-11-26T10:00:00+05:30', note: 'Needs road cutting.' });
    store.recordEvent(roads, 'CMP-0001', { status: 'assigned', at: '2026-11-27T10:00:00+05:30' });
    store.recordEvent(roads, 'CMP-0001', { status: 'in_progress', at: '2026-11-28T10:00:00+05:30' });
    store.recordEvent(roads, 'CMP-0001', { status: 'resolved', at: '2026-12-02T10:00:00+05:30', note: 'Repaired.' });
    const v = store.getTimeline('CMP-0001');
    expect(v.steps.map((s) => s.status)).toEqual(['received', 'assigned', 'in_progress', 'referred', 'assigned', 'in_progress', 'resolved']);
    expect(v.steps[3].description).toBe('Example Water Supply Department referred your complaint to Example Roads Department.');
    expect(v.steps[3].departmentName).toBe('Example Roads Department');
    expect(v.handoffs).toHaveLength(1);
    expect(v.handoffs[0]).toMatchObject({ fromDepartmentName: 'Example Water Supply Department', toDepartmentName: 'Example Roads Department', reason: 'Needs road cutting.', daysInPreviousDepartment: 6 });
    expect(v.currentStatus).toBe('resolved');
    expect(v.idleDays).toBe(0);
    expect(v.noRecentUpdate).toBe(false);
    expect(v.openDays).toBe(19);
    expect(v.reopen.allowed).toBe(true);
    expect(v.nextStates).toEqual([]);
  });

  it('refuses illegal moves, wrong order and a department change without a referral', () => {
    const store = fresh();
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'resolved', at: '2026-11-21T10:00:00+05:30' }))).toBe('invalid_transition');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-19T10:00:00+05:30' }))).toBe('invalid_time');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-12-20T10:00:00+05:30' }))).toBe('invalid_time');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'nonsense', at: '2026-11-21T10:00:00+05:30' }))).toBe('invalid_status');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'referred', at: '2026-11-21T10:00:00+05:30', note: 'Needs roads.' }))).toBe('invalid_department');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'referred', departmentId: 'dept-water', at: '2026-11-21T10:00:00+05:30', note: 'Same department.' }))).toBe('invalid_department');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'referred', departmentId: 'dept-roads', at: '2026-11-21T10:00:00+05:30' }))).toBe('invalid_input');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'reopened', at: '2026-11-21T10:00:00+05:30' }))).toBe('invalid_input');
    expect(code(() => store.recordEvent(water, 'CMP-0001', null))).toBe('invalid_input');
    expect(store.getTimeline('CMP-0001').steps).toHaveLength(1);
  });

  it('lets only the department that holds the complaint write, and an administrator', () => {
    const store = fresh();
    expect(code(() => store.recordEvent(roads, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }))).toBe('forbidden');
    expect(code(() => store.recordEvent(resident(['CMP-0001']), 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }))).toBe('forbidden');
    expect(code(() => store.recordEvent(mod, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }))).toBe('forbidden');
    expect(code(() => store.recordEvent({ id: 'x', role: 'officer' }, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }))).toBe('forbidden');
    expect(store.recordEvent(admin, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }).duplicate).toBe(false);
    // after a referral the old department loses write access
    store.recordEvent(water, 'CMP-0001', { status: 'referred', departmentId: 'dept-roads', at: '2026-11-22T10:00:00+05:30', note: 'Needs roads.' });
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-23T10:00:00+05:30' }))).toBe('forbidden');
    expect(store.recordEvent(roads, 'CMP-0001', { status: 'assigned', at: '2026-11-23T10:00:00+05:30' }).event.status).toBe('assigned');
  });

  it('handles duplicates: same idempotency key returns the first step, same step twice is refused', () => {
    const store = fresh();
    const a = store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30', idempotencyKey: 'k1' });
    const b = store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30', idempotencyKey: 'k1' });
    expect(b.duplicate).toBe(true);
    expect(b.event.eventId).toBe(a.event.eventId);
    expect(store.getTimeline('CMP-0001').steps).toHaveLength(2);
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' }))).toBe('duplicate');
  });

  it('refuses notes with personal data, long notes and markup', () => {
    const store = fresh();
    const at = '2026-11-21T10:00:00+05:30';
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at, note: 'Call 9876543210' }))).toBe('personal_data');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at, note: 'x'.repeat(281) }))).toBe('invalid_input');
    expect(code(() => store.recordEvent(water, 'CMP-0001', { status: 'assigned', at, note: '<script>alert(1)</script>' }))).toBe('invalid_input');
    expect(store.getTimeline('CMP-0001').steps).toHaveLength(1);
  });
});

describe('reopening', () => {
  function resolved() {
    const store = fresh();
    store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30' });
    store.recordEvent(water, 'CMP-0001', { status: 'in_progress', at: '2026-11-22T10:00:00+05:30' });
    store.recordEvent(water, 'CMP-0001', { status: 'resolved', at: '2026-11-25T10:00:00+05:30' });
    return store;
  }

  it('lets the owner reopen a resolved complaint with a reason and sends it back to the same department', () => {
    const store = resolved();
    const ev = store.requestReopen(resident(['CMP-0001']), 'CMP-0001', { reason: 'The leak has started again.' });
    expect(ev.status).toBe('reopened');
    expect(ev.departmentId).toBe('dept-water');
    const v = store.getTimeline('CMP-0001');
    expect(v.currentStatus).toBe('reopened');
    expect(v.steps[v.steps.length - 1].byResident).toBe(true);
    expect(v.steps[v.steps.length - 1].description).toContain('reopened');
    expect(v.nextStates).toEqual(['assigned', 'in_progress', 'referred']);
    store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-12-09T10:00:00+05:30' });
  });

  it('refuses reopen for others, for open complaints, without a reason and after the window', () => {
    const store = resolved();
    expect(code(() => store.requestReopen(resident(['OTHER-0001']), 'CMP-0001', { reason: 'It leaks again' }))).toBe('forbidden');
    expect(code(() => store.requestReopen(water, 'CMP-0001', { reason: 'It leaks again' }))).toBe('forbidden');
    expect(code(() => store.requestReopen(resident(['CMP-0001']), 'CMP-0001', { reason: 'no' }))).toBe('invalid_input');
    expect(code(() => store.requestReopen(resident(['CMP-0001']), 'CMP-0001', { reason: 'Call me 9876543210 now' }))).toBe('personal_data');
    const late = new Date(Date.parse('2026-11-25T10:00:00+05:30') + (REOPEN_WINDOW_DAYS + 1) * 86400000);
    const lateStore = createComplaintTimelineStore({ departments: DEMO_DEPARTMENTS, now: clock(late) });
    lateStore.openComplaint(admin, { complaintRef: 'CMP-0001', departmentId: 'dept-water', receivedAt: '2026-11-20T09:00:00+05:30', officialSource: DEMO_SOURCE, lastVerifiedAt: '2026-12-01T09:00:00+05:30' });
    for (const [s, t] of [['assigned', '2026-11-21'], ['in_progress', '2026-11-22'], ['resolved', '2026-11-25']]) lateStore.recordEvent(admin, 'CMP-0001', { status: s, at: `${t}T10:00:00+05:30` });
    expect(code(() => lateStore.requestReopen(resident(['CMP-0001']), 'CMP-0001', { reason: 'It leaks again' }))).toBe('window_closed');
    expect(lateStore.getTimeline('CMP-0001').reopen.allowed).toBe(false);
    const open = fresh();
    expect(code(() => open.requestReopen(resident(['CMP-0001']), 'CMP-0001', { reason: 'It leaks again' }))).toBe('invalid_transition');
  });
});

describe('verification and staleness', () => {
  it('flags an old verification and a long silence', () => {
    const later = new Date('2027-01-20T10:00:00+05:30');
    const store = fresh(later);
    const v = store.getTimeline('CMP-0001');
    expect(v.source.verificationStale).toBe(true);
    expect(v.noRecentUpdate).toBe(true);
    expect(v.idleDays).toBeGreaterThan(14);
  });

  it('lets the current department verify the source and records it, never going backwards', () => {
    const store = fresh();
    expect(code(() => store.verifySource(roads, 'CMP-0001'))).toBe('forbidden');
    const r = store.verifySource(water, 'CMP-0001', { verifiedAt: '2026-12-05T10:00:00+05:30' });
    expect(r.lastVerifiedAt).toBe('2026-12-05T10:00:00+05:30');
    expect(code(() => store.verifySource(water, 'CMP-0001', { verifiedAt: '2026-12-02T10:00:00+05:30' }))).toBe('invalid_time');
    expect(code(() => store.verifySource(water, 'CMP-0001', { verifiedAt: '2027-02-02T10:00:00+05:30' }))).toBe('invalid_time');
    expect(code(() => store.verifySource(water, 'CMP-0001', { officialSource: 'https://example.com' }))).toBe('invalid_source');
    expect(store.getTimeline('CMP-0001').changeHistory.some((c) => c.kind === 'source_verified')).toBe(true);
  });
});

describe('corrections and change history', () => {
  function withSteps() {
    const store = fresh();
    store.recordEvent(water, 'CMP-0001', { status: 'assigned', at: '2026-11-21T10:00:00+05:30', note: 'Assigned to ward team.' });
    store.recordEvent(water, 'CMP-0001', { status: 'in_progress', at: '2026-11-23T10:00:00+05:30' });
    return store;
  }

  it('lets a moderator correct a note with a reason and keeps the earlier version', () => {
    const store = withSteps();
    const id = store.getTimeline('CMP-0001').steps[1].eventId;
    const e = store.correctEvent(mod, 'CMP-0001', id, { note: 'Assigned to the zone team.' }, 'Wrong team named');
    expect(e.note).toBe('Assigned to the zone team.');
    expect(e.revisions).toHaveLength(1);
    expect(e.revisions[0]).toMatchObject({ note: 'Assigned to ward team.', replacedBy: 'm-1', reason: 'Wrong team named' });
    const v = store.getTimeline('CMP-0001');
    expect(v.steps[1].corrected).toBe(true);
    const audit = store.auditLog(mod, 'CMP-0001');
    expect(audit.at(-1)).toMatchObject({ kind: 'event_corrected', before: { note: 'Assigned to ward team.' }, after: { note: 'Assigned to the zone team.' } });
    // public change history has role and reason but no actor id
    expect(JSON.stringify(v.changeHistory)).not.toContain('m-1');
    expect(v.changeHistory.at(-1)).toMatchObject({ kind: 'event_corrected', actorRole: 'moderator', reason: 'Wrong team named' });
  });

  it('refuses a correction that breaks the order, needs a reason and is limited to moderators and admins', () => {
    const store = withSteps();
    const id = store.getTimeline('CMP-0001').steps[2].eventId;
    expect(code(() => store.correctEvent(water, 'CMP-0001', id, { note: 'Fixing it.' }, 'because'))).toBe('forbidden');
    expect(code(() => store.correctEvent(resident(['CMP-0001']), 'CMP-0001', id, { note: 'Fixing it.' }, 'because'))).toBe('forbidden');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, { at: '2026-11-19T10:00:00+05:30' }, 'earlier than received'))).toBe('invalid_time');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, { departmentId: 'dept-roads' }, 'wrong department'))).toBe('invalid_department');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, { note: 'Fixing it.' }, ''))).toBe('invalid_input');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, { status: 'resolved' }, 'cannot change status'))).toBe('invalid_input');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, {}, 'nothing to change'))).toBe('invalid_input');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', 'e-nope', { note: 'Fixing it.' }, 'unknown entry'))).toBe('not_found');
    expect(code(() => store.correctEvent(mod, 'CMP-0001', id, { note: 'Call 9876543210' }, 'phone in note'))).toBe('personal_data');
    expect(store.getTimeline('CMP-0001').steps[2].corrected).toBe(false);
    expect(store.correctEvent(admin, 'CMP-0001', id, { at: '2026-11-24T10:00:00+05:30' }, 'Time typed wrongly').at).toBe('2026-11-24T10:00:00+05:30');
  });

  it('withdraws a mistaken last entry but keeps it in the audit log, and never the first entry', () => {
    const store = withSteps();
    const v = store.getTimeline('CMP-0001');
    expect(code(() => store.withdrawEvent(mod, 'CMP-0001', v.steps[0].eventId, 'first entry'))).toBe('invalid_transition');
    expect(code(() => store.withdrawEvent(mod, 'CMP-0001', v.steps[1].eventId, 'middle entry removal'))).toBe('invalid_transition');
    expect(code(() => store.withdrawEvent(water, 'CMP-0001', v.steps[2].eventId, 'my mistake here'))).toBe('forbidden');
    expect(store.withdrawEvent(mod, 'CMP-0001', v.steps[2].eventId, 'Entered on the wrong complaint')).toBe(true);
    expect(store.getTimeline('CMP-0001').steps).toHaveLength(2);
    expect(store.auditLog(admin, 'CMP-0001').some((c) => c.kind === 'event_withdrawn' && c.eventId === v.steps[2].eventId)).toBe(true);
    expect(code(() => store.auditLog(water, 'CMP-0001'))).toBe('forbidden');
    // a withdrawn step can be recorded again
    expect(store.recordEvent(water, 'CMP-0001', { status: 'in_progress', at: '2026-11-24T10:00:00+05:30' }).duplicate).toBe(false);
  });
});

describe('listing and the demo store', () => {
  it('lists open complaints for staff only, scoped by department for officers', () => {
    const store = createDemoTimelineStore(clock());
    expect(store.listOpen(water).map((x) => x.complaintRef)).toEqual([]);
    expect(store.listOpen(roads).map((x) => x.complaintRef)).toEqual(['DEMO-1001']);
    expect(store.listOpen(admin).map((x) => x.complaintRef).sort()).toEqual(['DEMO-1001', 'DEMO-1002']);
    expect(code(() => store.listOpen(resident([])))).toBe('forbidden');
  });

  it('ships synthetic complaints that exercise handoff, received-only and resolved states', () => {
    const store = createDemoTimelineStore(clock());
    const one = store.getTimeline('DEMO-1001');
    expect(one.handoffs).toHaveLength(1);
    expect(one.currentDepartmentName).toBe('Example Roads Department');
    expect(store.getTimeline('DEMO-1002').steps).toHaveLength(1);
    const three = store.getTimeline('DEMO-1003');
    expect(three.currentStatus).toBe('resolved');
    expect(three.reopen.allowed).toBe(true);
    expect(JSON.stringify([one, three])).not.toMatch(/\d{10}/);
  });

  it('validateChain reports the step number of the first broken rule', () => {
    const depts = new Map([['a', 'A'], ['b', 'B']]);
    const ev = (status, departmentId, at) => ({ status, departmentId, at });
    expect(() => validateChain([ev('received', 'a', '2026-01-01T00:00:00Z'), ev('resolved', 'a', '2026-01-02T00:00:00Z')], depts)).toThrow(/Step 2/);
    expect(() => validateChain([ev('assigned', 'a', '2026-01-01T00:00:00Z')], depts)).toThrow(/Step 1/);
    expect(() => validateChain([ev('received', 'zz', '2026-01-01T00:00:00Z')], depts)).toThrow(/unknown department/);
    expect(() => validateChain([ev('received', 'a', '2026-01-01T00:00:00Z'), ev('referred', 'b', '2026-01-02T00:00:00Z')], depts, Date.parse('2026-02-01T00:00:00Z'))).not.toThrow();
  });
});
