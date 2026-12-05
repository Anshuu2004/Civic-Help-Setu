import { describe, it, expect } from 'vitest';
import {
  DASHBOARD_VERSION, STORAGE_KEY, MAX_SOURCE_AGE_DAYS, CLOSING_SOON_DAYS, MAX_STUDENTS, SCHEME_REGISTRY, PROGRESS_STAGES, DEADLINE_STATUS, CURRENCY,
  istDate, daysBetween, normalizeName, findSensitive, createDashboard, addStudent, trackScheme, updateItem, removeStudent,
  sourceFreshness, deadlineStatus, itemCurrency, studentView, familyOverview, proposeDeadlineChange, reviewDeadlineChange,
  migrateDashboard, saveDashboard, loadDashboard, printableSummary,
} from './issue2355FamilyStudentDashboardService.js';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';

const NOW = new Date('2026-03-20T10:00:00+05:30');
const POST_MATRIC = 'sch_post_matric_sc_st';
const INSPIRE = 'sch_inspire_dst';
const NOTICE = { noticeUrl: 'https://scholarships.gov.in/student-announcements', noticePublishedOn: '2026-03-01' };
const deadline = (date) => ({ date, ...NOTICE });

const must = (r) => { expect(r.ok, JSON.stringify(r)).toBe(true); return r; };
function family() {
  let d = createDashboard(NOW);
  const a = must(addStudent(d, { nickname: 'Asha', birthYear: 2008, level: 'Class 12' }, { now: NOW })); d = a.dashboard;
  const b = must(addStudent(d, { nickname: 'Ravi', birthYear: 2005, level: 'Undergraduate' }, { now: NOW })); d = b.dashboard;
  return { d, asha: a.student, ravi: b.student };
}
const track = (d, student, schemeId, extra = {}) => trackScheme(d, { studentId: student.id, schemeId, academicYear: '2026-27', ...extra }, { now: NOW });

describe('data model and registry', () => {
  it('is versioned and starts empty', () => {
    const d = createDashboard(NOW);
    expect(d).toMatchObject({ version: DASHBOARD_VERSION, students: [], items: [], history: [], createdOn: '2026-03-20' });
  });
  it('takes every scheme from the repository directory and nothing else', () => {
    expect(SCHEME_REGISTRY.map((s) => s.id)).toEqual(SCHOLARSHIP_DIRECTORY.map((s) => s.id));
    for (const s of SCHEME_REGISTRY) expect(s.sourceUrl).toMatch(/^https:\/\/[^/]+\.(gov|nic)\.in\//);
  });
});

describe('date helpers', () => {
  it('uses the India calendar date, not the UTC one', () => {
    expect(istDate(new Date('2026-03-19T19:00:00Z'))).toBe('2026-03-20');
    expect(istDate(new Date('2026-03-19T18:29:59Z'))).toBe('2026-03-19');
    expect(() => istDate('nonsense')).toThrow();
  });
  it('counts calendar days across a leap day and year end', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-03-20', '2026-03-19')).toBe(-1);
  });
});

describe('deadline boundaries', () => {
  const at = (date, iso) => deadlineStatus(deadline(date), new Date(iso));
  it('is open through the whole deadline day in India time and expired the next day', () => {
    expect(at('2026-03-20', '2026-03-20T23:59:59+05:30').status).toBe(DEADLINE_STATUS.DUE_TODAY);
    expect(at('2026-03-20', '2026-03-21T00:00:00+05:30').status).toBe(DEADLINE_STATUS.EXPIRED);
    expect(at('2026-03-20', '2026-03-20T00:00:00+05:30').status).toBe(DEADLINE_STATUS.DUE_TODAY);
  });
  it('flips to closing soon exactly at the limit', () => {
    expect(at('2026-04-03', '2026-03-20T09:00:00+05:30')).toMatchObject({ status: DEADLINE_STATUS.CLOSING_SOON, daysLeft: CLOSING_SOON_DAYS });
    expect(at('2026-04-04', '2026-03-20T09:00:00+05:30')).toMatchObject({ status: DEADLINE_STATUS.UPCOMING, daysLeft: CLOSING_SOON_DAYS + 1 });
  });
  it('shows not announced when there is no deadline, and unverified when no official notice backs it', () => {
    expect(deadlineStatus(null, NOW).status).toBe(DEADLINE_STATUS.NOT_ANNOUNCED);
    expect(deadlineStatus({ date: '2026-04-30', noticeUrl: null, noticePublishedOn: null }, NOW).status).toBe(DEADLINE_STATUS.UNVERIFIED);
  });
});

describe('separate student profiles', () => {
  it('keeps each student\'s schemes, stages and notes apart, even for the same scheme', () => {
    const { d, asha, ravi } = family();
    let x = must(track(d, asha, POST_MATRIC, { stage: PROGRESS_STAGES.APPLIED, note: 'Asha applied' })).dashboard;
    x = must(track(x, ravi, POST_MATRIC, { stage: PROGRESS_STAGES.PREPARING, note: 'Ravi not yet' })).dashboard;
    x = must(track(x, ravi, INSPIRE)).dashboard;
    const a = studentView(x, asha.id, NOW);
    const r = studentView(x, ravi.id, NOW);
    expect(a.items).toHaveLength(1);
    expect(r.items).toHaveLength(2);
    expect(a.items[0]).toMatchObject({ stage: 'applied', note: 'Asha applied' });
    expect(r.items.find((i) => i.schemeId === POST_MATRIC)).toMatchObject({ stage: 'preparing', note: 'Ravi not yet' });
    expect(a.items.every((i) => i.studentId === asha.id)).toBe(true);
    expect(new Set([...a.items, ...r.items].map((i) => i.id)).size).toBe(3);
  });
  it('updating one student\'s item never changes a sibling\'s', () => {
    const { d, asha, ravi } = family();
    let x = must(track(d, asha, POST_MATRIC)).dashboard;
    x = must(track(x, ravi, POST_MATRIC)).dashboard;
    const ashaItem = x.items.find((i) => i.studentId === asha.id);
    x = must(updateItem(x, ashaItem.id, { stage: 'applied', note: 'done' }, { now: NOW })).dashboard;
    expect(studentView(x, ravi.id, NOW).items[0]).toMatchObject({ stage: 'discovered', note: '' });
  });
  it('removing a student removes only that student\'s items', () => {
    const { d, asha, ravi } = family();
    let x = must(track(d, asha, POST_MATRIC)).dashboard;
    x = must(track(x, ravi, INSPIRE)).dashboard;
    const r = must(removeStudent(x, asha.id, { now: NOW }));
    expect(r.removedItems).toBe(1);
    expect(r.dashboard.items.map((i) => i.studentId)).toEqual([ravi.id]);
    expect(removeStudent(r.dashboard, 'nope').code).toBe('unknown_student');
  });
  it('the family overview has one group per student and never merges them', () => {
    const { d, asha, ravi } = family();
    const x = must(track(must(track(d, asha, POST_MATRIC)).dashboard, ravi, POST_MATRIC)).dashboard;
    const o = familyOverview(x, NOW);
    expect(o.students.map((g) => g.student.nickname)).toEqual(['Asha', 'Ravi']);
    expect(o.students.map((g) => g.items.length)).toEqual([1, 1]);
  });
  it('rejects tracking for a student who is not in the list', () => {
    expect(trackScheme(createDashboard(NOW), { studentId: 's-9', schemeId: POST_MATRIC, academicYear: '2026-27' }).code).toBe('unknown_student');
  });
});

describe('duplicates', () => {
  it('refuses the same family member however the name is written', () => {
    const { d, asha } = family();
    for (const n of ['asha', '  ASHA  ', 'Ásha', 'Asha.']) {
      const r = addStudent(d, { nickname: n, birthYear: 2008 }, { now: NOW });
      expect(r).toMatchObject({ ok: false, code: 'duplicate_member', existingId: asha.id });
    }
  });
  it('treats a missing birth year as the same person, but allows the same name with a different birth year', () => {
    const { d } = family();
    expect(addStudent(d, { nickname: 'Asha' }, { now: NOW }).code).toBe('duplicate_member');
    expect(addStudent(d, { nickname: 'Asha', birthYear: 2010 }, { now: NOW }).ok).toBe(true);
  });
  it('refuses the same scheme and academic year twice for one student, but allows another year', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC)).dashboard;
    expect(track(x, asha, POST_MATRIC)).toMatchObject({ ok: false, code: 'duplicate_item' });
    expect(trackScheme(x, { studentId: asha.id, schemeId: POST_MATRIC, academicYear: '2027-28' }, { now: NOW }).ok).toBe(true);
  });
  it('enforces the student limit', () => {
    let d = createDashboard(NOW);
    for (let i = 0; i < MAX_STUDENTS; i += 1) d = must(addStudent(d, { nickname: `Child ${String.fromCharCode(65 + i)}` }, { now: NOW })).dashboard;
    expect(addStudent(d, { nickname: 'One more' }, { now: NOW }).code).toBe('limit');
  });
  it('normalises names', () => {
    expect(normalizeName('  Ásha   Kumari. ')).toBe('asha kumari');
  });
});

describe('privacy', () => {
  it('rejects forbidden field names at any depth', () => {
    for (const key of ['aadhaar', 'aadhaarNumber', 'bankAccount', 'ifsc', 'password', 'otp', 'documentScan', 'certificateUpload', 'panCard']) {
      expect(findSensitive({ nested: { [key]: 'x' } }).length, key).toBeGreaterThan(0);
    }
  });
  it('rejects identifier-like values in free text', () => {
    expect(findSensitive({ note: 'my aadhaar is 1234 5678 9012' }).length).toBeGreaterThan(0);
    expect(findSensitive({ note: 'IFSC SBIN0001234' }).length).toBeGreaterThan(0);
    expect(findSensitive({ note: 'acct 123456789012345' }).length).toBeGreaterThan(0);
    expect(findSensitive({ note: 'ABCDE1234F' }).length).toBeGreaterThan(0);
    expect(findSensitive({ note: 'Submit by 2026-12-31, form 2026-27' })).toEqual([]);
  });
  it('refuses to store such input in a student, item, update or change', () => {
    const { d, asha } = family();
    expect(addStudent(d, { nickname: 'Meera', aadhaar: '1' }).code).toBe('sensitive_data');
    expect(track(d, asha, POST_MATRIC, { note: 'otp 123456789' }).code).toBe('sensitive_data');
    const x = must(track(d, asha, POST_MATRIC)).dashboard;
    expect(updateItem(x, x.items[0].id, { note: 'acct 123456789012' }).code).toBe('sensitive_data');
    expect(proposeDeadlineChange(x, x.items[0].id, { ...deadline('2026-05-01'), bankAccount: 'x' }).code).toBe('sensitive_data');
  });
  it('never writes anything sensitive when saving, and saves nothing on a bad dashboard', () => {
    const store = new Map();
    const storage = { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) ?? null };
    const { d } = family();
    expect(saveDashboard(storage, d).ok).toBe(true);
    expect(findSensitive(JSON.parse(store.get(STORAGE_KEY)))).toEqual([]);
    expect(saveDashboard(storage, { ...d, note: 'aadhaar 123456789012' }).code).toBe('sensitive_data');
  });
});

describe('missing sources, stale sources and expired items', () => {
  it('refuses a scheme that is not in the source list', () => {
    const { d, asha } = family();
    expect(track(d, asha, 'sch_made_up')).toMatchObject({ ok: false, code: 'unknown_scheme' });
  });
  it('shows a scheme with no official source as missing, never current', () => {
    const registry = [{ id: 'x', name: 'X', owner: 'Y', sourceUrl: null, verifiedOn: '2026-03-01' }, { id: 'h', name: 'H', owner: 'Y', sourceUrl: 'http://example.com/a', verifiedOn: '2026-03-01' }];
    for (const id of ['x', 'h']) {
      expect(sourceFreshness(id, NOW, registry).state).toBe('missing');
      expect(itemCurrency({ schemeId: id, deadline: deadline('2026-12-31') }, NOW, registry)).toBe(CURRENCY.MISSING_SOURCE);
    }
    expect(sourceFreshness('absent', NOW).state).toBe('missing');
  });
  it('marks a source stale just past the age limit and fresh on the limit', () => {
    const verified = SCHEME_REGISTRY.find((s) => s.id === POST_MATRIC).verifiedOn;
    const limit = new Date(Date.parse(`${verified}T12:00:00+05:30`) + MAX_SOURCE_AGE_DAYS * 86400000);
    const past = new Date(limit.getTime() + 86400000);
    expect(sourceFreshness(POST_MATRIC, limit).state).toBe('fresh');
    expect(sourceFreshness(POST_MATRIC, past).state).toBe('stale');
  });
  it('is current only with a fresh source and a notice-backed deadline that has not passed', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-06-30') })).dashboard;
    expect(itemCurrency(x.items[0], NOW)).toBe(CURRENCY.CURRENT);
    expect(itemCurrency(x.items[0], new Date('2026-12-05T10:00:00+05:30'))).toBe(CURRENCY.EXPIRED);
    expect(itemCurrency({ ...x.items[0], deadline: { date: '2026-06-30', noticeUrl: null, noticePublishedOn: null } }, NOW)).toBe(CURRENCY.UNVERIFIED_DEADLINE);
    expect(itemCurrency({ ...x.items[0], deadline: null }, new Date('2026-12-05T10:00:00+05:30'))).toBe(CURRENCY.STALE_SOURCE);
  });
  it('drops an unbacked deadline to unverified instead of trusting it', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC, { deadline: { date: '2026-06-30', noticeUrl: 'https://example.com/post' } })).dashboard;
    expect(x.items[0].deadline).toEqual({ date: '2026-06-30', noticeUrl: null, noticePublishedOn: null });
    expect(studentView(x, asha.id, NOW).items[0].isCurrent).toBe(false);
  });
  it('raises an expired alert for the right student, and does not call it current', () => {
    const { d, asha, ravi } = family();
    let x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-03-19') })).dashboard;
    x = must(track(x, ravi, INSPIRE, { deadline: deadline('2026-05-30') })).dashboard;
    const o = familyOverview(x, NOW);
    expect(o.alerts).toEqual([expect.objectContaining({ kind: 'expired', studentId: asha.id })]);
    expect(o.students[0].items[0].isCurrent).toBe(false);
    expect(o.students[0].expired).toEqual([x.items[0].id]);
  });
  it('raises a closing-soon alert and a stale-source alert', () => {
    const { d, asha } = family();
    let x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-03-25') })).dashboard;
    expect(familyOverview(x, NOW).alerts[0]).toMatchObject({ kind: 'deadline', studentId: asha.id });
    x = must(track(x, asha, INSPIRE)).dashboard;
    const later = familyOverview(x, new Date('2026-12-05T10:00:00+05:30'));
    expect(later.alerts.some((a) => a.kind === 'source')).toBe(true);
  });
  it('sorts the most urgent item first', () => {
    const { d, asha } = family();
    let x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-06-01') })).dashboard;
    x = must(track(x, asha, INSPIRE, { deadline: deadline('2026-03-22') })).dashboard;
    expect(studentView(x, asha.id, NOW).items.map((i) => i.schemeId)).toEqual([INSPIRE, POST_MATRIC]);
  });
});

describe('reviewed changes and audit log', () => {
  it('records who did what, and keeps old values when a deadline changes', () => {
    const { d, asha } = family();
    let x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-04-10') })).dashboard;
    const id = x.items[0].id;
    const p = must(proposeDeadlineChange(x, id, deadline('2026-05-10'), { now: NOW }));
    expect(p.dashboard.items[0].deadline.date).toBe('2026-04-10');
    expect(p.dashboard.pendingChanges[0].status).toBe('pending');
    x = must(reviewDeadlineChange(p.dashboard, p.change.id, { reviewer: 'Counsellor A', approve: true }, { now: NOW })).dashboard;
    expect(x.items[0].deadline.date).toBe('2026-05-10');
    const last = x.history[x.history.length - 1];
    expect(last).toMatchObject({ action: 'deadline_change_approved', actor: 'Counsellor A', from: { date: '2026-04-10' }, to: { date: '2026-05-10' } });
    expect(x.history.map((h) => h.action)).toEqual(['student_added', 'student_added', 'item_tracked', 'deadline_change_proposed', 'deadline_change_approved']);
  });
  it('rejected changes leave the deadline alone', () => {
    const { d, asha } = family();
    let x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-04-10') })).dashboard;
    const p = must(proposeDeadlineChange(x, x.items[0].id, deadline('2026-05-10'), { now: NOW }));
    x = must(reviewDeadlineChange(p.dashboard, p.change.id, { reviewer: 'Counsellor A', approve: false }, { now: NOW })).dashboard;
    expect(x.items[0].deadline.date).toBe('2026-04-10');
  });
  it('needs a reviewer, an official notice, and a pending change', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC)).dashboard;
    expect(proposeDeadlineChange(x, x.items[0].id, { date: '2026-05-10' }).code).toBe('missing_source');
    expect(proposeDeadlineChange(x, 'nope', deadline('2026-05-10')).code).toBe('unknown_item');
    const p = must(proposeDeadlineChange(x, x.items[0].id, deadline('2026-05-10')));
    expect(reviewDeadlineChange(p.dashboard, p.change.id, { reviewer: '', approve: true }).code).toBe('missing_reviewer');
    expect(reviewDeadlineChange(p.dashboard, 'c-99', { reviewer: 'AB', approve: true }).code).toBe('unknown_change');
    const done = must(reviewDeadlineChange(p.dashboard, p.change.id, { reviewer: 'AB', approve: true }));
    expect(reviewDeadlineChange(done.dashboard, p.change.id, { reviewer: 'AB', approve: true }).code).toBe('unknown_change');
  });
  it('logs stage updates with before and after', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC)).dashboard;
    const y = must(updateItem(x, x.items[0].id, { stage: 'applied' }, { now: NOW, actor: 'Asha' })).dashboard;
    expect(y.history.at(-1)).toMatchObject({ action: 'item_updated', actor: 'Asha', from: { stage: 'discovered' }, to: { stage: 'applied' } });
  });
});

describe('input checks', () => {
  it('validates academic year, stage, note and dates', () => {
    const { d, asha } = family();
    const base = { studentId: asha.id, schemeId: POST_MATRIC };
    expect(trackScheme(d, { ...base, academicYear: '2026' }).code).toBe('invalid_input');
    expect(trackScheme(d, { ...base, academicYear: '2026-28' }).code).toBe('invalid_input');
    expect(trackScheme(d, { ...base, academicYear: '2099-00' }).ok).toBe(true);
    expect(trackScheme(d, { ...base, academicYear: '2026-27', stage: 'won' }).code).toBe('invalid_input');
    expect(trackScheme(d, { ...base, academicYear: '2026-27', note: 'x'.repeat(201) }).code).toBe('invalid_input');
    expect(trackScheme(d, { ...base, academicYear: '2026-27', deadline: { date: '2026-02-30', ...NOTICE } }).code).toBe('invalid_input');
    expect(addStudent(d, { nickname: '' }).code).toBe('invalid_input');
    expect(addStudent(d, { nickname: 'Z', birthYear: 1850 }).code).toBe('invalid_input');
    expect(addStudent(d, null).code).toBe('invalid_input');
  });
  it('does not mutate the dashboard it is given', () => {
    const { d, asha } = family();
    const snapshot = JSON.stringify(d);
    track(d, asha, POST_MATRIC);
    expect(JSON.stringify(d)).toBe(snapshot);
  });
});

describe('versions, migration and local storage', () => {
  const memory = () => { const m = new Map(); return { setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null }; };
  it('round-trips through storage', () => {
    const { d, asha } = family();
    const x = must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-06-30') })).dashboard;
    const s = memory();
    expect(saveDashboard(s, x).ok).toBe(true);
    expect(loadDashboard(s, NOW).dashboard).toEqual(x);
  });
  it('starts fresh on empty, corrupt, newer-version or unusable storage', () => {
    expect(loadDashboard(memory(), NOW)).toMatchObject({ ok: true, fresh: true });
    const bad = memory(); bad.setItem(STORAGE_KEY, '{not json');
    expect(loadDashboard(bad, NOW)).toMatchObject({ fresh: true, recovered: expect.any(String) });
    const newer = memory(); newer.setItem(STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(loadDashboard(newer, NOW).recovered).toMatch(/version 99/);
    expect(loadDashboard({ getItem() { throw new Error('blocked'); } }, NOW).fresh).toBe(true);
    expect(saveDashboard({ setItem() { throw new Error('full'); } }, createDashboard(NOW)).code).toBe('storage_unavailable');
  });
  it('migrates version 0 data, adding ids, an empty deadline and an audit entry', () => {
    const r = must(migrateDashboard({ children: [{ name: 'Asha' }, { name: 'Ravi', birthYear: 2005 }], schemes: [{ childId: 's-1', schemeId: POST_MATRIC, academicYear: '2025-26' }] }, NOW));
    expect(r.dashboard.version).toBe(1);
    expect(r.dashboard.students.map((s) => s.id)).toEqual(['s-1', 's-2']);
    expect(r.dashboard.items[0]).toMatchObject({ studentId: 's-1', deadline: null, stage: 'discovered' });
    expect(r.dashboard.history[0].action).toBe('migrated_from_v0');
    expect(addStudent(r.dashboard, { nickname: 'New' }, { now: NOW }).dashboard.students.map((s) => s.id)).toEqual(['s-1', 's-2', 's-4']);
  });
  it('refuses malformed, orphaned or sensitive saved data', () => {
    expect(migrateDashboard(null).code).toBe('invalid_data');
    expect(migrateDashboard({ version: -1 }).code).toBe('invalid_data');
    expect(migrateDashboard({ version: 1, students: [], items: [{ id: 'i-1', studentId: 's-1' }], history: [], nextId: 2 }).code).toBe('invalid_data');
    expect(migrateDashboard({ version: 1, students: [{ id: 's-1', nickname: 'A' }, { id: 's-1', nickname: 'B' }], items: [], history: [] }).code).toBe('invalid_data');
    expect(migrateDashboard({ version: 1, students: [{ id: 's-1', nickname: 'A', aadhaar: '1' }], items: [], history: [] }).code).toBe('sensitive_data');
  });
});

describe('printable output', () => {
  it('has one section per student, the source and the disclaimer', () => {
    const { d, asha, ravi } = family();
    const x = must(track(must(track(d, asha, POST_MATRIC, { deadline: deadline('2026-06-30') })).dashboard, ravi, INSPIRE)).dashboard;
    const t = printableSummary(x, NOW);
    expect(t).toContain('Asha (Class 12)');
    expect(t).toContain('Ravi (Undergraduate)');
    expect(t).toContain('https://socialjustice.gov.in/schemes/post-matric-sc');
    expect(t).toContain('Not announced');
    expect(t).toContain('does not decide eligibility');
    expect(t.indexOf('Asha')).toBeLessThan(t.indexOf('Ravi'));
  });
});
