import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  PermitConflictError,
  baselineStart,
  createGridIndex,
  createPermitRegistry,
  earliestFeasibleStart,
  evaluateRescheduling,
  findConflicts,
  footprintDistanceM,
  normalizeFootprint,
  parseDay,
  validateConfig,
  verifyAuditChain,
} from './excavationPermitConflictService';

// All fixtures below are synthetic: invented ids, organisations and coordinates.
const NOW = Date.parse('2026-12-08T09:00:00Z');
const DAY = 86400000;
const day = (n) => new Date(Date.parse('2026-12-08T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

const LNG0 = 77.2;
const LAT0 = 28.6;
// Offsets in metres from the fixture origin.
const xy = (x, y) => [LNG0 + x / 97760, LAT0 + y / 110540];
const line = (x0, y0, x1, y1) => ({ type: 'LineString', coordinates: [xy(x0, y0), xy(x1, y1)] });
const pt = (x, y) => ({ type: 'Point', coordinates: xy(x, y) });

const water = { id: 'ap-w', role: 'applicant', orgId: 'ORG-WATER' };
const gas = { id: 'ap-g', role: 'applicant', orgId: 'ORG-GAS' };
const reviewer = { id: 'rv-1', role: 'reviewer' };
const head = { id: 'hd-1', role: 'authority_head' };
const officer = { id: 'wo-1', role: 'ward_officer', wards: ['W1'] };
const auditor = { id: 'au-1', role: 'auditor' };
const admin = { id: 'ad-1', role: 'admin' };
const publicUser = { id: 'pub', role: 'public' };

function permit(over = {}) {
  return {
    utilityType: 'water',
    workType: 'trench',
    ward: 'W1',
    roadId: 'ROAD-1',
    footprint: line(0, 0, 100, 0),
    startDate: day(10),
    endDate: day(20),
    ...over,
  };
}
function newRegistry(config = {}, clock = { t: NOW }) {
  const reg = createPermitRegistry({ config, now: () => clock.t });
  return { reg, clock };
}

// Pure records for the detector tests.
function rec(over = {}) {
  const base = {
    id: 'R1', kind: 'permit', state: 'approved', utilityType: 'water', workType: 'trench', applicantOrgId: 'ORG-WATER',
    ward: 'W1', roadId: 'ROAD-1', footprint: line(0, 0, 100, 0), widthM: 1,
    startMs: Date.parse(`${day(10)}T00:00:00Z`), endMs: Date.parse(`${day(20)}T00:00:00Z`), isEmergency: false, revision: 1,
  };
  return { ...base, ...over };
}
const types = (cs) => cs.map((c) => `${c.type}:${c.severity}`);

describe('configuration and geometry', () => {
  it('validates configuration', () => {
    expect(validateConfig().clearanceM).toBe(DEFAULT_CONFIG.clearanceM);
    expect(() => validateConfig({ maxDurationDays: 0 })).toThrow(PermitConflictError);
    expect(() => validateConfig({ clearanceM: -1 })).toThrow();
    expect(() => validateConfig({ defaultWidthM: 99 })).toThrow();
    expect(() => validateConfig({ incompatibleUtilities: [['gas', 'moon']] })).toThrow();
    expect(() => validateConfig('x')).toThrow();
  });
  it('normalises and rejects footprints', () => {
    expect(normalizeFootprint({ type: 'Point', coordinates: [77.1234567891, 28.1] }).coordinates[0]).toBe(77.123457);
    expect(normalizeFootprint({ type: 'LineString', coordinates: [[0, 0]] })).toBeNull();
    expect(normalizeFootprint({ type: 'Point', coordinates: [0, 99] })).toBeNull();
    expect(normalizeFootprint({ type: 'Polygon' })).toBeNull();
    expect(normalizeFootprint([1, 2])).toBeNull();
    expect(normalizeFootprint({ type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 2]] }, 2)).toBeNull();
  });
  it('parses dates strictly', () => {
    expect(parseDay('2026-02-28')).not.toBeNull();
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('26-1-1')).toBeNull();
    expect(parseDay(20260101)).toBeNull();
  });
  it('measures distance between points, lines and crossings', () => {
    expect(footprintDistanceM(line(0, 0, 100, 0), line(0, 10, 100, 10))).toBeCloseTo(10, 0);
    expect(footprintDistanceM(line(0, 0, 100, 0), line(50, -20, 50, 20))).toBe(0);
    expect(footprintDistanceM(pt(50, 7), line(0, 0, 100, 0))).toBeCloseTo(7, 0);
    expect(footprintDistanceM(pt(0, 0), pt(30, 40))).toBeCloseTo(50, 0);
    expect(footprintDistanceM(line(0, 0, 10, 0), line(0, 0, 10, 0))).toBe(0);
    const a = footprintDistanceM(line(0, 0, 40, 0), line(60, 5, 90, 25));
    expect(footprintDistanceM(line(60, 5, 90, 25), line(0, 0, 40, 0))).toBeCloseTo(a, 6);
  });
});

describe('conflict rules', () => {
  it('flags a block when footprints and dates overlap with an approved permit', () => {
    const cs = findConflicts(rec({ id: 'T', state: 'submitted', startMs: rec().startMs + 5 * DAY, endMs: rec().endMs + 5 * DAY, applicantOrgId: 'ORG-GAS', utilityType: 'telecom' }), [rec()]);
    expect(types(cs)).toEqual(['spatiotemporal_overlap:block']);
    expect(cs[0].overlapDays).toBe(6);
    expect(cs[0].detail).toMatch(/approved permit/);
  });
  it('flags only review when the other permit is still pending', () => {
    const cs = findConflicts(rec({ id: 'T', applicantOrgId: 'ORG-GAS', state: 'submitted' }), [rec({ state: 'submitted' })]);
    expect(types(cs)).toEqual(['spatiotemporal_overlap:review']);
  });
  it('treats planned works as blocking', () => {
    const cs = findConflicts(rec({ id: 'T', applicantOrgId: 'ORG-GAS' }), [rec({ kind: 'planned_work', state: 'approved' })]);
    expect(cs[0].severity).toBe('block');
    expect(cs[0].detail).toMatch(/planned work/);
  });
  it('treats inclusive end and start dates as overlapping and a day gap as not', () => {
    const o = rec();
    const sameDay = rec({ id: 'T', applicantOrgId: 'ORG-GAS', startMs: o.endMs, endMs: o.endMs + 3 * DAY });
    expect(findConflicts(sameDay, [o])[0].overlapDays).toBe(1);
    const nextDay = rec({ id: 'T', applicantOrgId: 'ORG-GAS', startMs: o.endMs + DAY, endMs: o.endMs + 4 * DAY });
    expect(findConflicts(nextDay, [o]).some((c) => c.type === 'spatiotemporal_overlap')).toBe(false);
  });
  it('uses the footprint width when deciding that works touch', () => {
    const o = rec({ widthM: 2 });
    const near = (width) => rec({ id: 'T', applicantOrgId: 'ORG-GAS', widthM: width, footprint: line(0, 2.5, 100, 2.5) });
    expect(findConflicts(near(1), [o]).some((c) => c.type === 'spatiotemporal_overlap')).toBe(false);
    expect(findConflicts(near(4), [o]).some((c) => c.type === 'spatiotemporal_overlap')).toBe(true);
  });
  it('ignores distant, rejected, cancelled and completed records', () => {
    const t = rec({ id: 'T', applicantOrgId: 'ORG-GAS' });
    expect(findConflicts(t, [rec({ footprint: line(0, 500, 100, 500) })])).toEqual([]);
    for (const state of ['rejected', 'cancelled', 'completed']) expect(findConflicts(t, [rec({ state })])).toEqual([]);
    expect(findConflicts(t, [t])).toEqual([]);
  });
  it('flags utility clearance for incompatible pairs close in space and time', () => {
    const power = rec({ id: 'T', utilityType: 'power', applicantOrgId: 'ORG-POWER', footprint: line(0, 3, 100, 3) });
    const cs = findConflicts(power, [rec({ utilityType: 'gas', applicantOrgId: 'ORG-GAS' })]);
    expect(types(cs)).toEqual(['utility_clearance:review']);
    expect(cs[0].detail).toMatch(/placeholder/);
    const water2 = rec({ id: 'T', utilityType: 'telecom', applicantOrgId: 'ORG-TEL', footprint: line(0, 3, 100, 3) });
    expect(findConflicts(water2, [rec({ utilityType: 'water' })])).toEqual([]);
    const far = rec({ id: 'T', utilityType: 'power', applicantOrgId: 'ORG-POWER', footprint: line(0, 12, 100, 12) });
    expect(findConflicts(far, [rec({ utilityType: 'gas' })]).some((c) => c.type === 'utility_clearance')).toBe(false);
    const later = rec({ id: 'T', utilityType: 'power', applicantOrgId: 'ORG-POWER', footprint: line(0, 3, 100, 3), startMs: rec().endMs + 40 * DAY, endMs: rec().endMs + 45 * DAY });
    expect(findConflicts(later, [rec({ utilityType: 'gas' })])).toEqual([]);
    const soon = { ...later, startMs: rec().endMs + 5 * DAY, endMs: rec().endMs + 9 * DAY };
    expect(findConflicts(soon, [rec({ utilityType: 'gas' })]).some((c) => c.type === 'utility_clearance')).toBe(true);
  });
  it('reports both overlap and clearance when different utilities collide', () => {
    const t = rec({ id: 'T', utilityType: 'gas', applicantOrgId: 'ORG-GAS', footprint: line(0, 0, 100, 0) });
    expect(types(findConflicts(t, [rec({ utilityType: 'power' })]))).toEqual(['spatiotemporal_overlap:block', 'utility_clearance:review']);
  });
  it('flags a cut into a recently resurfaced road, downgraded for emergencies', () => {
    const done = { id: 'S1', kind: 'resurfacing', state: 'completed', utilityType: 'roads', footprint: line(0, 0, 100, 0), widthM: 7, completedOnMs: Date.parse(`${day(-100)}T00:00:00Z`), revision: 1 };
    const cut = rec({ id: 'T', state: 'submitted' });
    expect(types(findConflicts(cut, [done]))).toEqual(['resurfacing_moratorium:block']);
    expect(types(findConflicts({ ...cut, isEmergency: true }, [done]))).toEqual(['resurfacing_moratorium:review']);
    expect(findConflicts({ ...cut, workType: 'resurfacing' }, [done])).toEqual([]);
    const old = { ...done, completedOnMs: Date.parse(`${day(-900)}T00:00:00Z`) };
    expect(findConflicts(cut, [old])).toEqual([]);
    expect(findConflicts(cut, [{ ...done, footprint: line(0, 300, 100, 300) }])).toEqual([]);
    expect(findConflicts(done, [cut])).toEqual([]);
  });
  it('flags duplicate applications once, without a second overlap conflict', () => {
    const cs = findConflicts(rec({ id: 'T', state: 'submitted' }), [rec({ state: 'submitted' })]);
    expect(types(cs)).toEqual(['duplicate_application:review']);
  });
  it('suggests coordination for nearby works just before or after, as info only', () => {
    const o = rec();
    const after = rec({ id: 'T', applicantOrgId: 'ORG-GAS', utilityType: 'telecom', footprint: line(0, 10, 100, 10), startMs: o.endMs + 10 * DAY, endMs: o.endMs + 14 * DAY });
    const cs = findConflicts(after, [o]);
    expect(types(cs)).toEqual(['coordination_opportunity:info']);
    expect(findConflicts({ ...after, startMs: o.endMs + 60 * DAY, endMs: o.endMs + 64 * DAY }, [o])).toEqual([]);
  });
  it('marks conflicts that depend on stale data', () => {
    const cs = findConflicts(rec({ id: 'T', applicantOrgId: 'ORG-GAS' }), [rec()], DEFAULT_CONFIG, { staleIds: new Set(['R1']) });
    expect(cs[0].flags).toEqual(['stale_source']);
  });
  it('is deterministic and sorted by severity', () => {
    const others = [rec({ id: 'A', kind: 'planned_work' }), rec({ id: 'B', state: 'submitted', utilityType: 'gas' })];
    const t = rec({ id: 'T', applicantOrgId: 'ORG-X', utilityType: 'power' });
    expect(JSON.stringify(findConflicts(t, others))).toBe(JSON.stringify(findConflicts(t, [...others].reverse())));
    expect(findConflicts(t, others)[0].severity).toBe('block');
  });
});

describe('grid index agrees with a brute-force scan', () => {
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  it('finds exactly the same conflicts on seeded random data', () => {
    const r = mulberry32(99);
    const utilities = ['water', 'sewer', 'power', 'telecom', 'gas'];
    const { reg } = newRegistry();
    const all = [];
    for (let i = 0; i < 160; i += 1) {
      const x = Math.floor(r() * 1200);
      const y = Math.floor(r() * 1200);
      const horizontal = r() < 0.5;
      const len = 20 + Math.floor(r() * 80);
      const start = Math.floor(r() * 40);
      const dur = 2 + Math.floor(r() * 10);
      const raw = permit({
        utilityType: utilities[Math.floor(r() * 5)],
        footprint: horizontal ? line(x, y, x + len, y) : line(x, y, x, y + len),
        startDate: day(start),
        endDate: day(start + dur),
      });
      const { id } = reg.registerPlannedWork(reviewer, raw);
      all.push({
        id, kind: 'planned_work', state: 'approved', utilityType: raw.utilityType, applicantOrgId: 'AUTHORITY', ward: 'W1', roadId: 'ROAD-1',
        footprint: normalizeFootprint(raw.footprint), widthM: 1, startMs: parseDay(raw.startDate), endMs: parseDay(raw.endDate), revision: 1, isEmergency: false,
      });
    }
    let withConflicts = 0;
    for (const t of all) {
      const brute = findConflicts(t, all).map((c) => `${c.type}|${c.otherId}`).sort();
      const viaGrid = reg.getConflicts(reviewer, t.id).conflicts.map((c) => `${c.type}|${c.otherId}`).sort();
      expect(viaGrid).toEqual(brute);
      if (brute.length) withConflicts += 1;
    }
    expect(withConflicts).toBeGreaterThan(10);
  });
  it('bounds candidates to nearby cells', () => {
    const idx = createGridIndex(0.002, 20);
    const mk = (id, x, y) => ({ id, footprint: pt(x, y), widthM: 1 });
    idx.add(mk('a', 0, 0));
    idx.add(mk('b', 10, 0));
    idx.add(mk('c', 5000, 5000));
    expect([...idx.candidates(mk('a', 0, 0))]).toEqual(['b']);
    idx.remove('b');
    expect([...idx.candidates(mk('a', 0, 0))]).toEqual([]);
  });
});

describe('submission and validation', () => {
  it('submits a permit and returns a conflict summary', () => {
    const { reg } = newRegistry();
    const first = reg.submitPermit(water, permit());
    expect(first).toMatchObject({ id: 'EP-00001', state: 'submitted', total: 0, requiresAuthorityReview: false });
    const second = reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    expect(second.requiresAuthorityReview).toBe(true);
    expect(second.conflicts.map((c) => c.type).sort()).toEqual(['spatiotemporal_overlap', 'utility_clearance']);
  });
  it('rejects invalid permits', () => {
    const { reg } = newRegistry({ maxDurationDays: 30 });
    const bad = [
      permit({ utilityType: 'steam' }),
      permit({ workType: 'magic' }),
      permit({ ward: '!!' }),
      permit({ roadId: '=cmd' }),
      permit({ footprint: { type: 'Point', coordinates: [500, 0] } }),
      permit({ footprint: line(0, 0, 30000, 0) }),
      permit({ widthM: 0 }),
      permit({ widthM: 500 }),
      permit({ depthM: -1 }),
      permit({ startDate: day(5), endDate: day(2) }),
      permit({ startDate: day(10), endDate: day(80) }),
      permit({ startDate: day(-30), endDate: day(-20) }),
      permit({ startDate: day(900), endDate: day(901) }),
      permit({ startDate: '2026-13-01' }),
      permit({ isEmergency: true }),
      { ...permit(), contactPhone: '9999999999' },
      null,
    ];
    for (const b of bad) expect(() => reg.submitPermit(water, b)).toThrow(PermitConflictError);
    expect(reg.size()).toBe(0);
    expect(() => reg.submitPermit({ id: 'x', role: 'applicant' }, permit())).toThrow(/orgId/);
  });
  it('requires a reason for emergency works', () => {
    const { reg } = newRegistry();
    const ok = reg.submitPermit(water, permit({ isEmergency: true, emergencyReason: 'burst main under test fixture road' }));
    expect(ok.id).toBe('EP-00001');
  });
  it('only applicants submit', () => {
    const { reg } = newRegistry();
    for (const actor of [reviewer, officer, auditor, publicUser, null]) expect(() => reg.submitPermit(actor, permit())).toThrow(/cannot/);
  });
  it('enforces the registry capacity', () => {
    const { reg } = newRegistry({ maxRecords: 1 });
    reg.submitPermit(water, permit());
    expect(() => reg.submitPermit(water, permit({ roadId: 'ROAD-2' }))).toThrow(/capacity/);
  });
});

describe('views and privacy', () => {
  function twoWorks() {
    const { reg, clock } = newRegistry();
    reg.submitPermit(water, permit());
    const g = reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    return { reg, clock, g };
  }
  it('shows applicants what they need to coordinate without identities', () => {
    const { reg } = twoWorks();
    const v = reg.getConflicts(gas, 'EP-00002');
    const c = v.conflicts[0];
    expect(c.other).toMatchObject({ kind: 'permit', utilityType: 'water', ward: 'W1' });
    expect(JSON.stringify(v)).not.toMatch(/ORG-WATER|EP-00001|otherId/);
  });
  it('shows reviewers ids and organisations', () => {
    const { reg } = twoWorks();
    const c = reg.getConflicts(reviewer, 'EP-00002').conflicts[0];
    expect(c.otherId).toBe('EP-00001');
    expect(c.otherOrgId).toBe('ORG-WATER');
  });
  it('limits access by ownership and ward', () => {
    const { reg } = twoWorks();
    expect(() => reg.getConflicts(water, 'EP-00002')).toThrow(/not permitted/);
    expect(() => reg.getConflicts(publicUser, 'EP-00002')).toThrow(/not permitted/);
    expect(reg.getConflicts(officer, 'EP-00002').id).toBe('EP-00002');
    expect(() => reg.getConflicts({ id: 'wo-2', role: 'ward_officer', wards: ['W9'] }, 'EP-00002')).toThrow(/not permitted/);
    expect(() => reg.getConflicts(reviewer, 'nope')).toThrow(/unknown/);
    expect(() => reg.listWard(officer, 'W2')).toThrow(/not your ward/);
    expect(reg.listWard(officer, 'W1').rows).toHaveLength(2);
    expect(() => reg.listWard(water, 'W1')).toThrow(/cannot/);
  });
  it('publishes notices without organisations or conflicts', () => {
    const { reg } = twoWorks();
    reg.startReview(reviewer, 'EP-00001');
    const ack = reg.getConflicts(reviewer, 'EP-00001').conflicts.filter((c) => c.severity !== 'info').map((c) => c.id);
    reg.decide(reviewer, 'EP-00001', { decision: 'approve', reason: 'coordinated with the gas applicant', acknowledgedConflictIds: ack });
    const notices = reg.publicNotices({ ward: 'W1' });
    expect(notices).toEqual([{ ward: 'W1', roadId: 'ROAD-1', utilityType: 'water', startDate: day(10), endDate: day(20), status: 'scheduled' }]);
    expect(JSON.stringify(notices)).not.toMatch(/ORG|conflict/);
    expect(reg.publicNotices({ ward: 'W2' })).toEqual([]);
    expect(reg.publicNotices({ asOf: day(15) })[0].status).toBe('in_progress');
    expect(reg.publicNotices({ asOf: day(40) })).toEqual([]);
    expect(() => reg.publicNotices({ asOf: 'soon' })).toThrow();
  });
});

describe('review workflow', () => {
  function setup() {
    const { reg, clock } = newRegistry();
    reg.registerPlannedWork(reviewer, permit({ footprint: line(0, 0, 100, 0), utilityType: 'roads', startDate: day(12), endDate: day(14) }));
    return { reg, clock };
  }
  it('requires review, acknowledgement and an authority head for block conflicts', () => {
    const { reg } = setup();
    const sub = reg.submitPermit(water, permit());
    expect(sub.block).toBe(1);
    expect(() => reg.decide(reviewer, sub.id, { decision: 'approve', reason: 'looks fine to me' })).toThrow(/under review/);
    reg.startReview(reviewer, sub.id);
    expect(() => reg.decide(reviewer, sub.id, { decision: 'approve', reason: 'looks fine to me' })).toThrow(/acknowledge every conflict/);
    const ids = sub.conflicts.map((c) => c.id);
    expect(() => reg.decide(reviewer, sub.id, { decision: 'approve', reason: 'looks fine to me', acknowledgedConflictIds: ids })).toThrow(/authority head/);
    expect(() => reg.decide(head, sub.id, { decision: 'approve', reason: 'looks fine to me', acknowledgedConflictIds: ids, overrideReason: 'too short' })).toThrow(/20 to 300/);
    const done = reg.decide(head, sub.id, { decision: 'approve', reason: 'looks fine to me', acknowledgedConflictIds: ids, overrideReason: 'planned work moved by council order 7' });
    expect(done).toMatchObject({ state: 'approved', overrode: true });
  });
  it('lets a reviewer approve over review-level conflicts after acknowledging them', () => {
    const { reg } = newRegistry();
    reg.submitPermit(water, permit());
    const g = reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    reg.startReview(reviewer, g.id);
    const ids = g.conflicts.map((c) => c.id);
    expect(g.block).toBe(0);
    expect(() => reg.decide(reviewer, g.id, { decision: 'approve', reason: 'coordinated by phone', acknowledgedConflictIds: ids.slice(1) })).toThrow(/acknowledge/);
    expect(reg.decide(reviewer, g.id, { decision: 'approve', reason: 'coordinated by phone', acknowledgedConflictIds: ids }).state).toBe('approved');
  });
  it('blocks self-review, bad input and wrong states', () => {
    const { reg } = newRegistry();
    const sub = reg.submitPermit(water, permit());
    expect(() => reg.startReview(water, sub.id)).toThrow(/cannot/);
    reg.startReview(reviewer, sub.id);
    expect(() => reg.startReview(reviewer, sub.id)).toThrow(/submitted/);
    expect(() => reg.decide(reviewer, sub.id, { decision: 'maybe', reason: 'long enough here' })).toThrow(/approve or reject/);
    expect(() => reg.decide(reviewer, sub.id, { decision: 'reject', reason: '' })).toThrow(/reason/);
    expect(reg.decide(reviewer, sub.id, { decision: 'reject', reason: 'incomplete traffic plan' }).state).toBe('rejected');
    expect(() => reg.decide(reviewer, sub.id, { decision: 'approve', reason: 'second try here' })).toThrow(/under review/);
    const adm = { id: 'ap-w', role: 'admin' };
    const own = reg.submitPermit(water, permit({ roadId: 'ROAD-9', footprint: line(0, 900, 50, 900) }));
    reg.startReview(adm, own.id);
    expect(() => reg.decide(adm, own.id, { decision: 'approve', reason: 'approving my own work' })).toThrow(/submitted/);
  });
  it('supports changes requested, amendment, cancellation and re-detection', () => {
    const { reg } = setup();
    const sub = reg.submitPermit(water, permit());
    reg.startReview(reviewer, sub.id);
    expect(() => reg.amendPermit(water, sub.id, permit())).toThrow(/amended/);
    reg.requestChanges(reviewer, sub.id, { reason: 'move the trench off the planned work' });
    expect(() => reg.amendPermit(gas, sub.id, permit())).toThrow(/not your permit/);
    const amended = reg.amendPermit(water, sub.id, permit({ footprint: line(0, 400, 100, 400) }));
    expect(amended).toMatchObject({ revision: 2, total: 0 });
    expect(reg.cancelPermit(water, sub.id).state).toBe('cancelled');
    expect(() => reg.cancelPermit(water, sub.id)).toThrow(/closed/);
    expect(() => reg.requestChanges(reviewer, sub.id, { reason: 'nothing to do now' })).toThrow(/not under review/);
  });
  it('treats approved permits as blocking for later submissions', () => {
    const { reg } = newRegistry();
    const a = reg.submitPermit(water, permit());
    reg.startReview(reviewer, a.id);
    reg.decide(reviewer, a.id, { decision: 'approve', reason: 'no conflicts found' });
    const b = reg.submitPermit(gas, permit({ utilityType: 'telecom' }));
    expect(b.block).toBe(1);
  });
  it('records completion and a resurfacing record creates a moratorium', () => {
    const { reg } = newRegistry();
    const a = reg.submitPermit(water, permit({ footprint: line(0, 800, 100, 800) }));
    reg.startReview(reviewer, a.id);
    reg.decide(reviewer, a.id, { decision: 'approve', reason: 'no conflicts found' });
    expect(() => reg.markCompleted(reviewer, a.id, { completedOn: 'x' })).toThrow(/completedOn/);
    expect(reg.markCompleted(reviewer, a.id, { completedOn: day(0) }).state).toBe('completed');
    expect(() => reg.markCompleted(reviewer, a.id, { completedOn: day(0) })).toThrow(/approved or active/);
    reg.recordResurfacing(reviewer, { ward: 'W1', roadId: 'ROAD-3', footprint: line(0, 0, 100, 0), widthM: 7, completedOn: day(-30) });
    const cut = reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    expect(cut.conflicts.map((c) => c.type)).toContain('resurfacing_moratorium');
    expect(() => reg.recordResurfacing(reviewer, { ward: 'W1', roadId: 'R', footprint: line(0, 0, 1, 1), completedOn: day(-1), notes: 'x' })).toThrow(/not allowed/);
    expect(() => reg.recordResurfacing(publicUser, {})).toThrow(/cannot/);
  });
});

describe('disputes and corrections', () => {
  function withConflict() {
    const { reg } = newRegistry();
    reg.submitPermit(water, permit());
    const g = reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    return { reg, g };
  }
  it('lets a reviewer accept a dispute on a review conflict and keeps the conflict visible', () => {
    const { reg, g } = withConflict();
    const cid = g.conflicts.find((c) => c.type === 'utility_clearance').id;
    const d = reg.fileDispute(gas, cid, { reason: 'pipe is cased and 2 m deeper than the water main' });
    expect(() => reg.resolveDispute(gas, d.id, { decision: 'accept', note: 'self approve attempt' })).toThrow(/cannot/);
    reg.resolveDispute(reviewer, d.id, { decision: 'accept', note: 'depth drawing checked' });
    const v = reg.getConflicts(reviewer, g.id);
    expect(v.conflicts.find((c) => c.id === cid).overridden).toBe(true);
    expect(v.review).toBeLessThan(2);
    expect(() => reg.fileDispute(gas, cid, { reason: 'trying a second time here' })).toThrow(/already overridden/);
    expect(() => reg.resolveDispute(reviewer, d.id, { decision: 'reject', note: 'already done' })).toThrow(/already/);
  });
  it('needs an authority head to override a block conflict by dispute', () => {
    const { reg } = newRegistry();
    reg.registerPlannedWork(reviewer, permit({ utilityType: 'roads' }));
    const g = reg.submitPermit(gas, permit({ utilityType: 'gas', roadId: 'ROAD-5' }));
    const cid = g.conflicts.find((c) => c.severity === 'block').id;
    const d = reg.fileDispute(gas, cid, { reason: 'the other permit was cancelled last week' });
    expect(() => reg.resolveDispute(reviewer, d.id, { decision: 'accept', note: 'cancelled confirmed' })).toThrow(/authority head/);
    reg.resolveDispute(head, d.id, { decision: 'accept', note: 'cancelled confirmed' });
    expect(reg.getConflicts(reviewer, g.id).block).toBe(0);
  });
  it('rejected disputes leave the conflict active, and bad input is refused', () => {
    const { reg, g } = withConflict();
    const cid = g.conflicts[0].id;
    const d = reg.fileDispute(gas, cid, { reason: 'we think this is wrong somehow' });
    reg.resolveDispute(reviewer, d.id, { decision: 'reject', note: 'drawings do not support it' });
    expect(reg.getConflicts(reviewer, g.id).conflicts.find((c) => c.id === cid).overridden).toBe(false);
    expect(() => reg.fileDispute(gas, 'cf-nope', { reason: 'this conflict does not exist' })).toThrow(/not found/);
    expect(() => reg.fileDispute(water, cid, { reason: 'not my permit at all here' })).toThrow(/not found/);
    expect(() => reg.fileDispute(gas, cid, { reason: 'short' })).toThrow(/reason/);
    expect(() => reg.resolveDispute(reviewer, 'dsp-99', { decision: 'accept', note: 'nothing here' })).toThrow(/unknown/);
  });
});

describe('rescheduling and evaluation against the baseline', () => {
  const mk = (id, startOff, endOff, over = {}) => rec({ id, startMs: parseDay(day(startOff)), endMs: parseDay(day(endOff)), ...over });
  it('finds the earliest conflict-free start', () => {
    const others = [mk('A', 10, 20, { kind: 'planned_work' })];
    const target = mk('T', 12, 16, { applicantOrgId: 'ORG-GAS', state: 'submitted' });
    expect(earliestFeasibleStart(target, others)).toEqual({ startMs: parseDay(day(21)), delayDays: 9 });
    expect(baselineStart(target, others).delayDays).toBe(9);
    const clear = mk('T', 30, 35, { applicantOrgId: 'ORG-GAS' });
    expect(earliestFeasibleStart(clear, others).delayDays).toBe(0);
  });
  it('returns null when no start fits inside the horizon', () => {
    const others = [mk('A', 0, 400, { kind: 'planned_work' })];
    expect(earliestFeasibleStart(mk('T', 5, 8, { applicantOrgId: 'ORG-GAS' }), others, { ...DEFAULT_CONFIG, rescheduleHorizonDays: 30 })).toBeNull();
  });
  it('the search avoids a second conflict that the naive baseline lands on', () => {
    // After A ends (day 20) the baseline start collides with B, which the search avoids by moving past it.
    const others = [mk('A', 10, 20, { kind: 'planned_work' }), mk('B', 22, 30, { kind: 'planned_work', footprint: line(0, 0, 100, 0) })];
    const target = mk('T', 12, 15, { applicantOrgId: 'ORG-GAS', state: 'submitted' });
    const e = earliestFeasibleStart(target, others);
    expect(e.delayDays).toBe(19);
    const r = evaluateRescheduling([{ target, others }]);
    expect(r.baselineStillConflictingShare).toBe(1);
  });
  it('evaluates the harness with a seeded interval and is deterministic', () => {
    const cases = [];
    for (let i = 0; i < 12; i += 1) {
      const others = [mk(`A${i}`, 10, 18 + i, { kind: 'planned_work' }), mk(`B${i}`, 21 + i, 26 + i, { kind: 'planned_work' })];
      cases.push({ target: mk(`T${i}`, 11, 14, { applicantOrgId: 'ORG-GAS', state: 'submitted' }), others });
    }
    const r = evaluateRescheduling(cases);
    expect(r.cases).toBe(12);
    expect(r.solved).toBe(12);
    expect(r.differenceInterval95.low).toBeLessThanOrEqual(r.differenceInterval95.high);
    expect(r.baselineStillConflictingShare).toBeGreaterThanOrEqual(0);
    expect(evaluateRescheduling(cases)).toEqual(r);
    expect(r.note).toMatch(/Synthetic/);
    expect(() => evaluateRescheduling([])).toThrow();
  });
  it('registry suggestions are advisory and role limited', () => {
    const { reg } = newRegistry();
    reg.registerPlannedWork(reviewer, permit({ startDate: day(10), endDate: day(20), utilityType: 'roads' }));
    const s = reg.submitPermit(water, permit({ startDate: day(12), endDate: day(16) }));
    const out = reg.suggestReschedule(water, s.id);
    expect(out.suggestion).toMatchObject({ startDate: day(21), delayDays: 9 });
    expect(out.advisory).toBe(true);
    expect(() => reg.suggestReschedule(gas, s.id)).toThrow(/not permitted/);
    expect(reg.suggestReschedule(reviewer, s.id).baselineStartDate).toBe(day(21));
  });
});

describe('external plans, freshness and failure fallback', () => {
  it('imports plans, keeps last good data on failure and flags stale sources', async () => {
    const { reg, clock } = newRegistry({ sourceTimeoutMs: 25 });
    const ok = await reg.syncExternalPlans(reviewer, { name: 'utility-feed', fetch: async () => [permit({ footprint: line(0, 0, 100, 0), utilityType: 'power' })] });
    expect(ok).toMatchObject({ ok: true, accepted: 1 });
    const failing = await reg.syncExternalPlans(reviewer, { name: 'utility-feed', fetch: async () => { throw new Error('down'); } });
    expect(failing).toMatchObject({ ok: false, servingLastGood: true });
    expect(reg.size()).toBe(1);
    const hang = await reg.syncExternalPlans(reviewer, { name: 'utility-feed', fetch: () => new Promise(() => {}) });
    expect(hang.errorCode).toBe('timeout');
    const bad = await reg.syncExternalPlans(reviewer, { name: 'utility-feed', fetch: async () => 'nope' });
    expect(bad.errorCode).toBe('bad_source_data');
    expect(reg.sourceStatus()[0]).toMatchObject({ degraded: true, stale: false });
    const sub = reg.submitPermit(water, permit());
    expect(sub.conflicts.every((c) => c.flags.length === 0)).toBe(true);
    clock.t += 40 * DAY;
    const later = reg.submitPermit(gas, permit({ startDate: day(50), endDate: day(52), footprint: line(0, 600, 10, 600) }));
    expect(later.total).toBe(0);
    expect(reg.getConflicts(reviewer, sub.id).conflicts.some((c) => c.flags.includes('stale_source'))).toBe(true);
    expect(reg.sourceStatus()[0].stale).toBe(true);
  });
  it('replaces a source batch atomically and counts rejected rows', async () => {
    const { reg } = newRegistry();
    await reg.syncExternalPlans(reviewer, { name: 'feed-a', fetch: async () => [permit(), permit({ roadId: 'ROAD-2', footprint: line(0, 300, 50, 300) })] });
    expect(reg.size()).toBe(2);
    const r = await reg.syncExternalPlans(reviewer, { name: 'feed-a', fetch: async () => [permit({ utilityType: 'bogus' }), permit({ roadId: 'ROAD-3', footprint: line(0, 600, 50, 600) })] });
    expect(r).toMatchObject({ accepted: 1, rejected: 1 });
    expect(reg.size()).toBe(1);
    await expect(reg.syncExternalPlans(water, { name: 'feed-a', fetch: async () => [] })).rejects.toThrow(/cannot/);
    await expect(reg.syncExternalPlans(reviewer, { name: 'bad name', fetch: async () => [] })).rejects.toThrow(/name/);
  });
  it('allows external plans that are already under way', async () => {
    const { reg } = newRegistry();
    const r = await reg.syncExternalPlans(reviewer, { name: 'feed-b', fetch: async () => [permit({ startDate: day(-5), endDate: day(5) })] });
    expect(r.accepted).toBe(1);
    expect(reg.publicNotices({ ward: 'W1' })[0].status).toBe('in_progress');
  });
});

describe('reports and audit', () => {
  it('exports json and csv for permitted roles', () => {
    const { reg } = newRegistry();
    reg.submitPermit(water, permit());
    reg.submitPermit(gas, permit({ utilityType: 'gas' }));
    const csv = reg.exportReport(auditor, { ward: 'W1', format: 'csv' }).body.split('\n');
    expect(csv[0]).toBe('id,kind,state,ward,roadId,utilityType,startDate,endDate,block,review,info');
    expect(csv).toHaveLength(3);
    const json = JSON.parse(reg.exportReport(reviewer, { format: 'json' }).body);
    expect(json.advisory).toBe(true);
    expect(json.rows).toHaveLength(2);
    expect(() => reg.exportReport(water, {})).toThrow(/cannot/);
    expect(() => reg.exportReport(reviewer, { format: 'xml' })).toThrow();
  });
  it('chains the audit log, records denials and keeps free text out', () => {
    const { reg } = newRegistry();
    reg.submitPermit(water, permit());
    try {
      reg.getConflicts(publicUser, 'EP-00001');
    } catch {
      /* expected */
    }
    reg.startReview(reviewer, 'EP-00001');
    reg.requestChanges(reviewer, 'EP-00001', { reason: 'secret internal comment text' });
    const log = reg.exportAudit(admin);
    expect(log.some((e) => e.outcome === 'denied' && e.role === 'public')).toBe(true);
    expect(verifyAuditChain(log).valid).toBe(true);
    const forged = log.map((e) => ({ ...e }));
    forged[0].actorId = 'someone';
    expect(verifyAuditChain(forged)).toMatchObject({ valid: false, brokenAt: 1 });
    expect(JSON.stringify(log)).not.toMatch(/secret internal/);
    expect(() => reg.exportAudit(reviewer)).toThrow(/cannot/);
  });
  it('rejects invalid clocks', () => {
    const reg = createPermitRegistry({ now: () => Number.NaN });
    expect(() => reg.submitPermit(water, permit())).toThrow(/clock/);
  });
});
