import { describe, it, expect } from 'vitest';
import {
  NoticeError,
  buildModerationQueue,
  createNotice,
  dayNumber,
  describeNotice,
  findDuplicateNotices,
  listWards,
  moderateNotice,
  noticeStatus,
  searchNotices,
  todayIn,
  validateNoticeInput,
} from './roadworkNoticeService.js';
import { SEED_ROADWORK_NOTICES } from '../data/roadworkNoticeSeed.js';

const NOW = '2026-12-09T06:30:00.000Z'; // 2026-12-09 in India
const admin = { id: 'mod-1', role: 'admin', jurisdiction: '*' };
const citizen = { id: 'cit-1', role: 'citizen' };
const source = { name: 'Demo PWD order (synthetic)', url: 'https://example.org/order' };
const seed = () => structuredClone(SEED_ROADWORK_NOTICES);

const good = (over = {}) => ({
  title: 'Cable laying on Demo Temple Road',
  ward: 'Ward 4 (demo)',
  segments: [{ road: 'Demo Temple Road', from: 'Demo Gate', to: 'Demo Corner' }],
  diversion: 'Use Demo Lane 5 for both directions.',
  startDate: '2026-12-15',
  endDate: '2026-12-30',
  department: { name: 'Demo Power Unit', phone: '0000 000 0003', email: '' },
  ...over,
});

const throwsCode = (fn, code) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(NoticeError);
    expect(e.code).toBe(code);
    return e;
  }
  throw new Error(`expected NoticeError ${code}`);
};

describe('dates', () => {
  it('dayNumber accepts real dates only', () => {
    expect(dayNumber('2026-12-09')).toBeGreaterThan(0);
    expect(dayNumber('2026-02-30')).toBeNaN();
    expect(dayNumber('2026-13-01')).toBeNaN();
    expect(dayNumber('09-12-2026')).toBeNaN();
    expect(dayNumber(20261209)).toBeNaN();
    expect(dayNumber('2028-02-29') - dayNumber('2028-02-28')).toBe(1);
    expect(dayNumber('2027-02-29')).toBeNaN();
  });

  it('todayIn reads India time at the day boundary', () => {
    expect(todayIn('2026-12-09T18:29:00.000Z')).toBe('2026-12-09');
    expect(todayIn('2026-12-09T18:30:00.000Z')).toBe('2026-12-10');
  });

  it('noticeStatus covers the boundaries', () => {
    const n = { startDate: '2026-12-10', endDate: '2026-12-12' };
    expect(noticeStatus(n, '2026-12-09')).toBe('upcoming');
    expect(noticeStatus(n, '2026-12-10')).toBe('active');
    expect(noticeStatus(n, '2026-12-12')).toBe('active');
    expect(noticeStatus(n, '2026-12-13')).toBe('expired');
    expect(noticeStatus({ startDate: 'x', endDate: 'y' }, '2026-12-13')).toBe('unknown');
  });
});

describe('validateNoticeInput', () => {
  it('accepts a complete notice', () => {
    const r = validateNoticeInput(good());
    expect(r.valid).toBe(true);
    expect(r.value.segments).toHaveLength(1);
  });

  it('rejects non-objects', () => {
    expect(validateNoticeInput(null).valid).toBe(false);
    expect(validateNoticeInput([]).errors[0].field).toBe('body');
  });

  it.each([
    ['title', { title: '' }],
    ['title', { title: 'abc' }],
    ['title', { title: '<b>Road</b> work' }],
    ['ward', { ward: ' ' }],
    ['diversion', { diversion: '' }],
    ['diversion', { diversion: 'short' }],
    ['segments', { segments: [] }],
    ['segments', { segments: undefined }],
    ['segments', { segments: Array.from({ length: 11 }, () => ({ road: 'Road A' })) }],
    ['segments[0].road', { segments: [{ road: '' }] }],
    ['segments[0].from', { segments: [{ road: 'A road', from: 'x'.repeat(81) }] }],
    ['startDate', { startDate: '2026-02-30' }],
    ['endDate', { endDate: 'tomorrow' }],
    ['endDate', { endDate: '2026-12-01' }],
    ['endDate', { endDate: '2029-12-30' }],
    ['department', { department: null }],
    ['department.name', { department: { name: '', phone: '0000 000 0003' } }],
    ['department', { department: { name: 'Demo Unit' } }],
    ['department.phone', { department: { name: 'Demo Unit', phone: 'call me' } }],
    ['department.email', { department: { name: 'Demo Unit', email: 'not-an-email' } }],
  ])('reports an error on %s for %j', (field, over) => {
    const r = validateNoticeInput(good(over));
    expect(r.valid).toBe(false);
    expect(r.errors.some((e) => e.field === field)).toBe(true);
  });

  it('keeps personal details out of free text but allows the department contact', () => {
    expect(validateNoticeInput(good({ diversion: 'Call 9876543210 for the route' })).errors[0].message).toMatch(/phone/);
    expect(validateNoticeInput(good({ title: 'Mail me a@b.co about it' })).errors[0].message).toMatch(/email/);
    expect(validateNoticeInput(good({ segments: [{ road: 'Road 1234 5678 9012' }] })).valid).toBe(false);
    expect(validateNoticeInput(good({ department: { name: 'Demo Unit', email: 'unit@example.org' } })).valid).toBe(true);
  });

  it('requires an https official source when asked', () => {
    expect(validateNoticeInput(good(), { requireOfficialSource: true }).errors[0].field).toBe('officialSource');
    expect(validateNoticeInput(good({ officialSource: { name: 'Order', url: 'http://example.org' } })).valid).toBe(false);
    expect(validateNoticeInput(good({ officialSource: { name: 'Order', url: 'https://example.org/x', referenceDate: '2026-11-02' } }), { requireOfficialSource: true }).valid).toBe(true);
    expect(validateNoticeInput(good({ officialSource: { name: 'Order', referenceDate: 'nope' } })).valid).toBe(false);
    expect(validateNoticeInput(good({ officialSource: 7 })).valid).toBe(false);
  });
});

describe('duplicates and creation', () => {
  it('finds a notice for the same road and ward with overlapping dates', () => {
    const d = findDuplicateNotices(seed(), good({ segments: [{ road: 'demo market road!' }], startDate: '2026-12-20', endDate: '2027-01-05', ward: 'ward 4 (demo)' }));
    expect(d.map((x) => x.id)).toEqual(['rw-seed-001']);
  });

  it('does not flag a different ward, a different road or non-overlapping dates', () => {
    const base = good({ segments: [{ road: 'Demo Market Road' }], startDate: '2026-12-20', endDate: '2027-01-05' });
    expect(findDuplicateNotices(seed(), { ...base, ward: 'Ward 9 (demo)' })).toEqual([]);
    expect(findDuplicateNotices(seed(), { ...base, segments: [{ road: 'Other Road' }] })).toEqual([]);
    expect(findDuplicateNotices(seed(), { ...base, startDate: '2027-02-01', endDate: '2027-02-10' })).toEqual([]);
    expect(findDuplicateNotices(seed(), { ...base, startDate: '2027-01-31', endDate: '2027-02-10' })).toHaveLength(1);
  });

  it('ignores closed, rejected and the edited notice', () => {
    const pts = seed();
    const base = good({ segments: [{ road: 'Demo Market Road' }], startDate: '2026-12-20', endDate: '2027-01-05' });
    expect(findDuplicateNotices(pts, base, { ignoreId: 'rw-seed-001' })).toEqual([]);
    pts[0].reviewStatus = 'closed';
    expect(findDuplicateNotices(pts, base)).toEqual([]);
  });

  it('creates a pending notice for a citizen and ignores a publish flag from them', () => {
    const n = createNotice(seed(), { ...good(), publish: true, officialSource: source }, citizen, { now: NOW });
    expect(n.reviewStatus).toBe('pending');
    expect(n.lastVerifiedAt).toBeNull();
    expect(n.history[0]).toMatchObject({ action: 'suggested', actorRole: 'citizen' });
  });

  it('publishes at once only for a moderator with a source', () => {
    const n = createNotice(seed(), { ...good(), publish: true, officialSource: source }, admin, { now: NOW });
    expect(n.reviewStatus).toBe('published');
    expect(n.lastVerifiedAt).toBe(NOW);
    expect(throwsCode(() => createNotice(seed(), { ...good(), publish: true }, admin, { now: NOW }), 'VALIDATION_FAILED').details[0].field).toBe('officialSource');
  });

  it('refuses a duplicate with the existing notice named, and invalid input with field errors', () => {
    const e = throwsCode(() => createNotice(seed(), good({ segments: [{ road: 'Demo Market Road' }], startDate: '2026-12-20' }), citizen, { now: NOW }), 'DUPLICATE_NOTICE');
    expect(e.details[0].title).toMatch(/Demo Market Road/);
    expect(throwsCode(() => createNotice(seed(), good({ endDate: '2026-01-01' }), citizen, { now: NOW }), 'VALIDATION_FAILED').details[0].field).toBe('endDate');
  });
});

describe('moderation', () => {
  const pending = () => createNotice(seed(), good(), citizen, { now: '2026-12-01T00:00:00.000Z' });

  it('blocks citizens, anonymous and lookalike roles', () => {
    const n = seed()[0];
    const r = { reason: 'checked against the order' };
    throwsCode(() => moderateNotice(n, 'confirm', citizen, r), 'FORBIDDEN');
    throwsCode(() => moderateNotice(n, 'close', null, r), 'FORBIDDEN');
    throwsCode(() => moderateNotice(n, 'confirm', { role: 'Admin ' }, r), 'FORBIDDEN');
    throwsCode(() => moderateNotice(null, 'confirm', admin, r), 'NOT_FOUND');
  });

  it('keeps a ward moderator inside their ward', () => {
    const scoped = { id: 'm', role: 'admin', jurisdiction: 'Ward 4 (demo)' };
    throwsCode(() => moderateNotice(seed()[1], 'confirm', scoped, { reason: 'checked against the order' }), 'OUT_OF_SCOPE');
    expect(moderateNotice(seed()[0], 'confirm', scoped, { reason: 'checked against the order' }, { now: NOW }).lastVerifiedAt).toBe(NOW);
  });

  it('needs a reason without markup and a known action', () => {
    const n = seed()[0];
    throwsCode(() => moderateNotice(n, 'confirm', admin, { reason: 'ok' }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'confirm', admin, { reason: '<i>checked the order</i>' }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'delete', admin, { reason: 'long enough reason' }), 'VALIDATION_FAILED');
  });

  it('publishes a pending notice only with a source and records history', () => {
    const p = pending();
    throwsCode(() => moderateNotice(p, 'confirm', admin, { reason: 'matches the order' }, { now: NOW }), 'VALIDATION_FAILED');
    const out = moderateNotice(p, 'confirm', admin, { reason: 'matches the order', officialSource: source }, { now: NOW });
    expect(out.reviewStatus).toBe('published');
    expect(out.history.map((h) => h.action)).toEqual(['suggested', 'confirmed']);
    expect(p.history).toHaveLength(1);
  });

  it('rejects only pending suggestions and closes only published notices', () => {
    const p = pending();
    const rej = moderateNotice(p, 'reject', admin, { reason: 'no such road works planned' }, { now: NOW });
    expect(rej.reviewStatus).toBe('rejected');
    throwsCode(() => moderateNotice(rej, 'close', admin, { reason: 'closing a rejected one' }), 'ALREADY_REVIEWED');
    throwsCode(() => moderateNotice(seed()[0], 'reject', admin, { reason: 'trying to reject live' }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(p, 'close', admin, { reason: 'closing a pending one' }), 'VALIDATION_FAILED');
  });

  it('closing removes a notice from the public board and keeps the reason', () => {
    const closed = moderateNotice(seed()[3], 'close', admin, { reason: 'work finished, verified on site' }, { now: NOW });
    expect(closed.reviewStatus).toBe('closed');
    expect(searchNotices([closed], { status: 'all' }, NOW)).toEqual([]);
    expect(closed.history.at(-1)).toMatchObject({ action: 'closed', reason: 'work finished, verified on site' });
    throwsCode(() => moderateNotice(closed, 'confirm', admin, { reason: 'reopening a closed one' }), 'ALREADY_REVIEWED');
  });

  it('extending an expired notice reopens it and keeps the old date in history', () => {
    const exp = seed()[3];
    expect(describeNotice(exp, NOW).needsReview).toBe(true);
    const out = moderateNotice(exp, 'correct', admin, { reason: 'work extended per new order', officialSource: source, changes: { endDate: '2026-12-31' } }, { now: NOW, existing: seed() });
    expect(describeNotice(out, NOW)).toMatchObject({ status: 'active', needsReview: false });
    expect(out.history.at(-1).changes.endDate).toEqual({ from: '2026-11-15', to: '2026-12-31' });
  });

  it('rejects unknown fields, empty and no-op corrections, invalid values and duplicates', () => {
    const n = seed()[0];
    const base = { reason: 'checked against the order', officialSource: source };
    throwsCode(() => moderateNotice(n, 'correct', admin, { ...base, changes: { reviewStatus: 'published' } }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'correct', admin, { ...base, changes: {} }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'correct', admin, { ...base, changes: { endDate: n.endDate } }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'correct', admin, { ...base, changes: { endDate: '2020-01-01' } }), 'VALIDATION_FAILED');
    throwsCode(() => moderateNotice(n, 'correct', admin, { reason: 'checked against the order', officialSource: { url: 'https://example.org' }, changes: { title: 'New title here' } }), 'VALIDATION_FAILED');
    const pts = seed();
    throwsCode(() => moderateNotice(pts[2], 'correct', admin, { ...base, changes: { ward: pts[0].ward, segments: pts[0].segments, startDate: '2026-12-01', endDate: '2026-12-30' } }, { existing: pts }), 'DUPLICATE_NOTICE');
  });
});

describe('search, projection and queue', () => {
  it('default board shows active and upcoming notices, not expired ones', () => {
    const rows = searchNotices(seed(), {}, NOW);
    expect(rows.map((r) => r.id)).toEqual(['rw-seed-001', 'rw-seed-002', 'rw-seed-003']);
  });

  it('filters by status, ward and text', () => {
    const pts = seed();
    expect(searchNotices(pts, { status: 'expired' }, NOW).map((r) => r.id)).toEqual(['rw-seed-004']);
    expect(searchNotices(pts, { status: 'upcoming' }, NOW).map((r) => r.id)).toEqual(['rw-seed-003']);
    expect(searchNotices(pts, { status: 'active' }, NOW)).toHaveLength(2);
    expect(searchNotices(pts, { status: 'all' }, NOW)).toHaveLength(4);
    expect(searchNotices(pts, { ward: 'ward 7 (demo)' }, NOW).map((r) => r.id)).toEqual(['rw-seed-002']);
    expect(searchNotices(pts, { query: 'hospital' }, NOW).map((r) => r.id)).toEqual(['rw-seed-002']);
    expect(searchNotices(pts, { query: 'ring road' }, NOW)).toHaveLength(1);
    expect(searchNotices(pts, { query: 'zzz' }, NOW)).toEqual([]);
  });

  it('shows only published notices', () => {
    const pts = seed();
    pts.push(createNotice(pts, good(), citizen, { now: NOW }));
    expect(searchNotices(pts, { status: 'all' }, NOW)).toHaveLength(4);
    expect(listWards(pts)).toEqual(['Ward 4 (demo)', 'Ward 7 (demo)', 'Ward 9 (demo)']);
  });

  it('describeNotice gives day counts and hides actor ids', () => {
    const [a, b, c, d] = seed().map((n) => describeNotice(n, NOW));
    expect(a).toMatchObject({ status: 'active', daysLeft: 53, needsReview: false });
    expect(b.daysLeft).toBe(11);
    expect(c).toMatchObject({ status: 'upcoming', daysToStart: 32 });
    expect(d).toMatchObject({ status: 'expired', daysOverdue: 24, needsReview: true });
    expect(JSON.stringify(a)).not.toContain('seed-moderator');
  });

  it('a notice that ends today is still active until the end of the day in India', () => {
    const n = { ...seed()[1], endDate: '2026-12-09' };
    expect(describeNotice(n, '2026-12-09T18:29:00.000Z').status).toBe('active');
    expect(describeNotice(n, '2026-12-09T18:30:00.000Z').status).toBe('expired');
  });

  it('queue lists pending suggestions and expired notices with details, oldest first', () => {
    const pts = seed();
    pts.push(createNotice(pts, good(), citizen, { now: '2026-12-08T00:00:00.000Z' }));
    const q = buildModerationQueue(pts, NOW);
    expect(q.map((i) => i.kind)).toEqual(['expired', 'pending']);
    expect(q[1]).toMatchObject({ title: 'Cable laying on Demo Temple Road', diversion: expect.any(String) });
    expect(q[1].department.name).toBe('Demo Power Unit');
  });
});
