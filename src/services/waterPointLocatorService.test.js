import { describe, it, expect } from 'vitest';
import {
  LocatorError,
  addStatusReport,
  buildModerationQueue,
  createPoint,
  describePoint,
  findDuplicatePoints,
  isOpenNow,
  listWards,
  moderatePoint,
  moderateReport,
  reporterKeyFor,
  searchPoints,
  validatePointInput,
  verificationFreshness,
} from './waterPointLocatorService.js';
import { SEED_WATER_POINTS } from '../data/waterPointLocatorSeed.js';

const NOW = '2026-12-09T06:30:00.000Z'; // 12:00 in India
const admin = { id: 'mod-1', role: 'admin', jurisdiction: '*' };
const citizen = { id: 'cit-1', role: 'citizen' };
const source = { name: 'Demo Water Department (synthetic)', url: 'https://example.org/register' };
const seed = () => structuredClone(SEED_WATER_POINTS);

const goodInput = (over = {}) => ({
  name: 'Test Tap by Demo Temple',
  ward: 'Ward 4 (demo)',
  locality: 'Demo Temple Road',
  lat: 26.9,
  lng: 81.0,
  sourceType: 'tap',
  hours: { open: '06:00', close: '20:00' },
  accessibilityNotes: 'Level approach.',
  ...over,
});

const throwsCode = (fn, code) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(LocatorError);
    expect(e.code).toBe(code);
    return e;
  }
  throw new Error(`expected LocatorError ${code}`);
};

describe('validatePointInput', () => {
  it('accepts a complete submission and rounds coordinates', () => {
    const r = validatePointInput(goodInput({ lat: '26.90000049', lng: 81 }));
    expect(r.valid).toBe(true);
    expect(r.value.lat).toBe(26.9);
    expect(r.value.hours).toEqual({ allDay: false, open: '06:00', close: '20:00' });
  });

  it('rejects a non-object body', () => {
    expect(validatePointInput(null).valid).toBe(false);
    expect(validatePointInput([]).valid).toBe(false);
    expect(validatePointInput('x').errors[0].field).toBe('body');
  });

  it.each([
    ['name', { name: '' }],
    ['name', { name: 'ab' }],
    ['name', { name: '<b>tap</b> here' }],
    ['name', { name: '!!! tap' }],
    ['ward', { ward: '   ' }],
    ['lat', { lat: 91 }],
    ['lat', { lat: 'abc' }],
    ['lat', { lat: '' }],
    ['lng', { lng: -181 }],
    ['lng', { lng: null }],
    ['sourceType', { sourceType: 'fountain' }],
    ['hours', { hours: undefined }],
    ['hours', { hours: { open: '25:00', close: '26:00' } }],
    ['hours', { hours: { open: '20:00', close: '06:00' } }],
    ['hours', { hours: { open: '06:00', close: '06:00' } }],
    ['hours', { hours: [] }],
  ])('reports an error on %s for %j', (field, over) => {
    const r = validatePointInput(goodInput(over));
    expect(r.valid).toBe(false);
    expect(r.errors.some((e) => e.field === field)).toBe(true);
  });

  it('accepts all-day hours without times', () => {
    const r = validatePointInput(goodInput({ hours: { allDay: true } }));
    expect(r.valid).toBe(true);
    expect(r.value.hours.allDay).toBe(true);
  });

  it('rejects personal details and markup in free text', () => {
    expect(validatePointInput(goodInput({ accessibilityNotes: 'call 9876543210' })).errors[0].message).toMatch(/phone/);
    expect(validatePointInput(goodInput({ accessibilityNotes: 'mail me a@b.co' })).errors[0].message).toMatch(/email/);
    expect(validatePointInput(goodInput({ accessibilityNotes: 'id 1234 5678 9012' })).errors[0].message).toMatch(/Aadhaar/);
    expect(validatePointInput(goodInput({ locality: 'x<script>' })).errors[0].message).toMatch(/< or >/);
  });

  it('enforces length limits and strips control characters', () => {
    expect(validatePointInput(goodInput({ accessibilityNotes: 'a'.repeat(301) })).valid).toBe(false);
    const r = validatePointInput(goodInput({ name: 'Tap\u0000   with   gaps' }));
    expect(r.value.name).toBe('Tap with gaps');
  });

  it('requires an https official source when asked', () => {
    expect(validatePointInput(goodInput(), { requireOfficialSource: true }).errors[0].field).toBe('officialSource');
    const http = validatePointInput(goodInput({ officialSource: { name: 'X dept', url: 'http://example.org' } }));
    expect(http.errors.some((e) => e.field === 'officialSource.url')).toBe(true);
    const bad = validatePointInput(goodInput({ officialSource: { name: 'X dept', url: 'not a url' } }));
    expect(bad.valid).toBe(false);
    const ok = validatePointInput(goodInput({ officialSource: { name: 'X dept', url: 'https://example.org/a', referenceDate: '2026-01-02' } }), { requireOfficialSource: true });
    expect(ok.valid).toBe(true);
    expect(ok.value.officialSource.referenceDate).toBe('2026-01-02T00:00:00.000Z');
    const badDate = validatePointInput(goodInput({ officialSource: { name: 'X dept', referenceDate: 'nope' } }));
    expect(badDate.errors.some((e) => e.field === 'officialSource.referenceDate')).toBe(true);
    expect(validatePointInput(goodInput({ officialSource: 'x' })).valid).toBe(false);
  });
});

describe('findDuplicatePoints and createPoint', () => {
  it('finds a same-name point in the same ward, ignoring case and punctuation', () => {
    const d = findDuplicatePoints(seed(), { ...goodInput({ name: 'sample tap near DEMO park!', lat: 27, lng: 82 }) });
    expect(d).toHaveLength(1);
    expect(d[0].reason).toBe('same_name_in_ward');
  });

  it('finds a point of the same type within 30 m but not a different type', () => {
    const near = { ward: 'Ward 9 (demo)', name: 'Another', lat: 26.8467, lng: 80.94623, sourceType: 'tap' };
    expect(findDuplicatePoints(seed(), near).map((x) => x.id)).toEqual(['wp-seed-001']);
    expect(findDuplicatePoints(seed(), { ...near, sourceType: 'kiosk' })).toEqual([]);
    expect(findDuplicatePoints(seed(), { ...near, lat: 26.8477 })).toEqual([]);
  });

  it('ignores rejected points and the point being edited', () => {
    const pts = seed();
    pts[0].reviewStatus = 'rejected';
    expect(findDuplicatePoints(pts, { ward: 'x', name: 'y', lat: 26.8467, lng: 80.9462, sourceType: 'tap' })).toEqual([]);
    expect(findDuplicatePoints(seed(), { ward: 'x', name: 'y', lat: 26.8467, lng: 80.9462, sourceType: 'tap' }, { ignoreId: 'wp-seed-001' })).toEqual([]);
  });

  it('creates a pending point for a citizen with history', () => {
    const p = createPoint(seed(), goodInput(), citizen, { now: NOW });
    expect(p.reviewStatus).toBe('pending');
    expect(p.lastVerifiedAt).toBeNull();
    expect(p.history).toHaveLength(1);
    expect(p.history[0]).toMatchObject({ action: 'suggested', actorRole: 'citizen' });
  });

  it('ignores a citizen trying to publish directly', () => {
    const p = createPoint(seed(), { ...goodInput(), publish: true, officialSource: source }, citizen, { now: NOW });
    expect(p.reviewStatus).toBe('pending');
  });

  it('publishes at once only for a moderator with an official source', () => {
    const p = createPoint(seed(), { ...goodInput(), publish: true, officialSource: source }, admin, { now: NOW });
    expect(p.reviewStatus).toBe('published');
    expect(p.lastVerifiedAt).toBe(NOW);
    expect(p.history[0].action).toBe('published');
    const e = throwsCode(() => createPoint(seed(), { ...goodInput(), publish: true }, admin, { now: NOW }), 'VALIDATION_FAILED');
    expect(e.details[0].field).toBe('officialSource');
  });

  it('refuses a duplicate and lists the match', () => {
    const e = throwsCode(() => createPoint(seed(), goodInput({ name: 'Sample Tap near Demo Park' }), citizen, { now: NOW }), 'DUPLICATE_POINT');
    expect(e.details[0].id).toBe('wp-seed-001');
  });

  it('refuses invalid input with field errors', () => {
    const e = throwsCode(() => createPoint(seed(), goodInput({ lat: 500 }), citizen, { now: NOW }), 'VALIDATION_FAILED');
    expect(e.details[0].field).toBe('lat');
  });
});

describe('addStatusReport', () => {
  const published = () => seed()[0];

  it('adds a pending report that does not change the public status yet', () => {
    const { point, report } = addStatusReport(published(), { status: 'broken', note: 'No flow' }, reporterKeyFor('cit-1'), { now: NOW });
    expect(report.moderation).toBe('pending');
    expect(describePoint(point, NOW).operational.status).toBe('unknown');
    expect(describePoint(point, NOW).pendingReports).toBe(1);
  });

  it('rejects an unknown status, bad note and non-object body', () => {
    const k = reporterKeyFor('a');
    throwsCode(() => addStatusReport(published(), { status: 'on_fire' }, k, { now: NOW }), 'VALIDATION_FAILED');
    throwsCode(() => addStatusReport(published(), { status: 'broken', note: 'call 9876543210' }, k, { now: NOW }), 'VALIDATION_FAILED');
    throwsCode(() => addStatusReport(published(), null, k, { now: NOW }), 'VALIDATION_FAILED');
  });

  it('refuses a repeat from the same reporter within 6 hours but allows it later or from another person', () => {
    const k = reporterKeyFor('cit-1');
    const first = addStatusReport(published(), { status: 'broken' }, k, { now: NOW }).point;
    throwsCode(() => addStatusReport(first, { status: 'broken' }, k, { now: '2026-12-09T11:00:00.000Z' }), 'DUPLICATE_REPORT');
    expect(addStatusReport(first, { status: 'broken' }, k, { now: '2026-12-09T12:31:00.000Z' }).point.statusReports).toHaveLength(2);
    expect(addStatusReport(first, { status: 'broken' }, reporterKeyFor('cit-2'), { now: NOW }).point.statusReports).toHaveLength(2);
  });

  it('allows a new report after the earlier one was rejected', () => {
    const k = reporterKeyFor('cit-1');
    let p = addStatusReport(published(), { status: 'broken' }, k, { now: NOW }).point;
    p = moderateReport(p, p.statusReports[0].id, 'reject', admin, { now: NOW });
    expect(addStatusReport(p, { status: 'broken' }, k, { now: NOW }).point.statusReports).toHaveLength(2);
  });

  it('refuses reports on points that are not published', () => {
    const pending = createPoint(seed(), goodInput(), citizen, { now: NOW });
    throwsCode(() => addStatusReport(pending, { status: 'broken' }, 'k', { now: NOW }), 'POINT_NOT_PUBLISHED');
    throwsCode(() => addStatusReport(null, { status: 'broken' }, 'k', { now: NOW }), 'POINT_NOT_PUBLISHED');
  });

  it('keeps at most 100 reports', () => {
    let p = published();
    for (let i = 0; i < 105; i += 1) {
      p = addStatusReport(p, { status: 'broken' }, reporterKeyFor(`u${i}`), { now: NOW }).point;
    }
    expect(p.statusReports).toHaveLength(100);
  });
});

describe('moderation', () => {
  it('blocks citizens and anonymous actors from every moderation action', () => {
    const p = seed()[0];
    throwsCode(() => moderatePoint(p, 'confirm', citizen, { reason: 'looks right to me' }), 'FORBIDDEN');
    throwsCode(() => moderatePoint(p, 'confirm', null, { reason: 'looks right to me' }), 'FORBIDDEN');
    throwsCode(() => moderateReport(p, 'x', 'approve', citizen), 'FORBIDDEN');
    throwsCode(() => moderateReport(p, 'x', 'approve', { role: 'Admin ' }), 'FORBIDDEN');
  });

  it('keeps a ward-scoped moderator inside their ward', () => {
    const p = seed()[3]; // Ward 7
    const scoped = { id: 'm', role: 'admin', jurisdiction: 'Ward 4 (demo)' };
    throwsCode(() => moderatePoint(p, 'confirm', scoped, { reason: 'checked on site today' }), 'OUT_OF_SCOPE');
    const ok = moderatePoint(seed()[0], 'confirm', scoped, { reason: 'checked on site today' }, { now: NOW });
    expect(ok.lastVerifiedAt).toBe(NOW);
  });

  it('requires a real reason and rejects markup in it', () => {
    const p = seed()[0];
    throwsCode(() => moderatePoint(p, 'confirm', admin, { reason: 'ok' }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'confirm', admin, { reason: '<b>checked today</b>' }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'delete', admin, { reason: 'long enough reason' }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(null, 'confirm', admin, { reason: 'long enough reason' }), 'NOT_FOUND');
  });

  it('confirm refreshes last-verified, publishes a pending point and records history', () => {
    const pending = createPoint(seed(), goodInput(), citizen, { now: '2026-12-01T00:00:00.000Z' });
    throwsCode(() => moderatePoint(pending, 'confirm', admin, { reason: 'visited and checked' }, { now: NOW }), 'VALIDATION_FAILED');
    const out = moderatePoint(pending, 'confirm', admin, { reason: 'visited and checked', officialSource: source }, { now: NOW });
    expect(out.reviewStatus).toBe('published');
    expect(out.lastVerifiedAt).toBe(NOW);
    expect(out.officialSource.name).toBe(source.name);
    expect(out.history.map((h) => h.action)).toEqual(['suggested', 'confirmed']);
    expect(pending.history).toHaveLength(1); // input not mutated
  });

  it('correct keeps old values in history and validates the result', () => {
    const p = seed()[0];
    const out = moderatePoint(p, 'correct', admin, { reason: 'timings changed on notice', officialSource: source, changes: { hours: { open: '07:00', close: '19:00' } } }, { now: NOW, existingPoints: seed() });
    expect(out.hours).toEqual({ allDay: false, open: '07:00', close: '19:00' });
    const h = out.history[out.history.length - 1];
    expect(h.action).toBe('corrected');
    expect(h.changes.hours.from).toEqual(p.hours);
    expect(h.changes.hours.to.open).toBe('07:00');
    expect(h.reason).toBe('timings changed on notice');
    expect(out.lastVerifiedAt).toBe(NOW);
  });

  it('correct rejects unknown fields, empty changes, no-op changes and invalid values', () => {
    const p = seed()[0];
    const base = { reason: 'timings changed on notice', officialSource: source };
    throwsCode(() => moderatePoint(p, 'correct', admin, { ...base, changes: { reviewStatus: 'published' } }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'correct', admin, { ...base, changes: {} }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'correct', admin, { ...base, changes: { name: p.name } }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'correct', admin, { ...base, changes: { lat: 400 } }), 'VALIDATION_FAILED');
    throwsCode(() => moderatePoint(p, 'correct', admin, { reason: 'timings changed on notice', officialSource: { url: 'https://example.org' }, changes: { name: 'New name' } }), 'VALIDATION_FAILED');
  });

  it('correct refuses a change that makes the point a duplicate of another', () => {
    const pts = seed();
    throwsCode(() => moderatePoint(pts[0], 'correct', admin, { reason: 'renamed after survey', officialSource: source, changes: { name: pts[1].name, ward: pts[1].ward } }, { existingPoints: pts }), 'DUPLICATE_POINT');
  });

  it('reject hides a suggestion and keeps the reason', () => {
    const pending = createPoint(seed(), goodInput(), citizen, { now: NOW });
    const out = moderatePoint(pending, 'reject', admin, { reason: 'this tap was removed years ago' }, { now: NOW });
    expect(out.reviewStatus).toBe('rejected');
    expect(searchPoints([out], {}, NOW)).toEqual([]);
    expect(out.history[out.history.length - 1].reason).toMatch(/removed/);
  });

  it('approving two agreeing reports sets the operational status; rejecting one does not', () => {
    let p = seed()[0];
    for (const who of ['a', 'b']) {
      p = addStatusReport(p, { status: 'no_supply' }, reporterKeyFor(who), { now: NOW }).point;
    }
    expect(describePoint(p, NOW).operational.status).toBe('unknown');
    p = moderateReport(p, p.statusReports[0].id, 'approve', admin, { now: NOW });
    expect(describePoint(p, NOW).operational.status).toBe('unconfirmed');
    p = moderateReport(p, p.statusReports[1].id, 'approve', admin, { now: NOW });
    expect(describePoint(p, NOW).operational.status).toBe('no_supply');
    throwsCode(() => moderateReport(p, p.statusReports[1].id, 'reject', admin), 'ALREADY_REVIEWED');
    throwsCode(() => moderateReport(p, 'nope', 'approve', admin), 'NOT_FOUND');
    throwsCode(() => moderateReport(p, p.statusReports[0].id, 'maybe', admin), 'VALIDATION_FAILED');
  });

  it('history is append-only across actions', () => {
    let p = seed()[0];
    const n0 = p.history.length;
    p = moderatePoint(p, 'confirm', admin, { reason: 'checked on site today' }, { now: NOW });
    p = moderatePoint(p, 'correct', admin, { reason: 'ramp added last week', officialSource: source, changes: { accessibilityNotes: 'Ramp and rail.' } }, { now: NOW, existingPoints: seed() });
    expect(p.history).toHaveLength(n0 + 2);
    expect(p.history[0].action).toBe('published');
  });
});

describe('opening hours, freshness and search', () => {
  it('isOpenNow reads India time and handles all-day and boundaries', () => {
    const hours = { allDay: false, open: '06:00', close: '20:00' };
    expect(isOpenNow(hours, '2026-12-09T00:30:00.000Z')).toBe(true); // 06:00 IST
    expect(isOpenNow(hours, '2026-12-09T00:29:00.000Z')).toBe(false); // 05:59 IST
    expect(isOpenNow(hours, '2026-12-09T14:29:00.000Z')).toBe(true); // 19:59 IST
    expect(isOpenNow(hours, '2026-12-09T14:30:00.000Z')).toBe(false); // 20:00 IST
    expect(isOpenNow({ allDay: true }, NOW)).toBe(true);
    expect(isOpenNow(null, NOW)).toBeNull();
    expect(isOpenNow(hours, '2026-12-09T20:00:00.000Z')).toBe(false); // 01:30 IST next day
  });

  it('verificationFreshness classifies fresh, stale and unverified', () => {
    expect(verificationFreshness({ lastVerifiedAt: '2026-12-01T00:00:00.000Z' }, NOW).state).toBe('fresh');
    expect(verificationFreshness({ lastVerifiedAt: '2026-06-02T09:00:00.000Z' }, NOW).state).toBe('stale');
    expect(verificationFreshness({ lastVerifiedAt: null }, NOW)).toEqual({ state: 'unverified', ageDays: null });
    expect(verificationFreshness({ lastVerifiedAt: 'garbage' }, NOW).state).toBe('unverified');
  });

  it('searches by ward, text, type, open now and access notes, published only', () => {
    const pts = seed();
    pts.push(createPoint(pts, goodInput(), citizen, { now: NOW })); // pending, must not show
    expect(searchPoints(pts, {}, NOW)).toHaveLength(6);
    expect(searchPoints(pts, { ward: 'ward 4 (demo)' }, NOW)).toHaveLength(3);
    expect(searchPoints(pts, { query: 'library' }, NOW).map((p) => p.id)).toEqual(['wp-seed-006']);
    expect(searchPoints(pts, { query: 'HANDPUMP' }, NOW)).toHaveLength(1);
    expect(searchPoints(pts, { sourceType: 'kiosk' }, NOW)).toHaveLength(1);
    expect(searchPoints(pts, { accessibleOnly: true }, NOW).every((p) => p.accessibilityNotes)).toBe(true);
    expect(searchPoints(pts, { accessibleOnly: true }, NOW)).toHaveLength(5);
    const night = '2026-12-09T20:00:00.000Z';
    expect(searchPoints(pts, { openNow: true }, night).map((p) => p.id)).toEqual(['wp-seed-003']);
    expect(searchPoints(pts, { query: 'zzz' }, NOW)).toEqual([]);
  });

  it('sorts by distance when a position is given and skips pending points', () => {
    const rows = searchPoints(seed(), { near: { lat: 26.8711, lng: 80.9555 } }, NOW);
    expect(rows[0].id).toBe('wp-seed-006');
    expect(rows[0].distanceM).toBe(0);
    expect(rows.every((r, i) => i === 0 || r.distanceM >= rows[i - 1].distanceM)).toBe(true);
  });

  it('lists wards from published points only', () => {
    const pts = seed();
    pts.push({ ...seed()[0], id: 'x', ward: 'Ward 99', reviewStatus: 'pending' });
    expect(listWards(pts)).toEqual(['Ward 4 (demo)', 'Ward 7 (demo)', 'Ward 9 (demo)']);
  });

  it('public projection hides reporter keys and actor ids', () => {
    let p = seed()[0];
    p = addStatusReport(p, { status: 'broken' }, reporterKeyFor('secret-user'), { now: NOW }).point;
    const json = JSON.stringify(describePoint(p, NOW));
    expect(json).not.toContain('reporterKey');
    expect(json).not.toContain('seed-moderator');
    expect(json).not.toContain(reporterKeyFor('secret-user'));
  });

  it('builds a queue of pending points and reports, oldest first', () => {
    let p = seed()[0];
    p = addStatusReport(p, { status: 'broken' }, 'k', { now: '2026-12-09T05:00:00.000Z' }).point;
    const pending = createPoint(seed(), goodInput(), citizen, { now: '2026-12-09T04:00:00.000Z' });
    const q = buildModerationQueue([p, pending]);
    expect(q.map((i) => i.kind)).toEqual(['point', 'report']);
  });
});

describe('reporterKeyFor', () => {
  it('is stable, distinguishes people and does not expose the id', () => {
    expect(reporterKeyFor('a')).toBe(reporterKeyFor('a'));
    expect(reporterKeyFor('a')).not.toBe(reporterKeyFor('b'));
    expect(reporterKeyFor('user_12345')).not.toContain('user_12345');
    expect(reporterKeyFor(undefined)).toBe(reporterKeyFor('anonymous'));
  });
});
