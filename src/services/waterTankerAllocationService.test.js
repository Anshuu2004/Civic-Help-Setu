import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  TankerAllocationError,
  allocateFcfs,
  allocateProportional,
  allocateWater,
  createTankerSystem,
  detectSurge,
  evaluateAllocationFairness,
  evaluateSurgeDetection,
  jainIndex,
  normalizePlate,
  validateConfig,
  verifyAuditChain,
  wilsonInterval,
} from './waterTankerAllocationService';

// All fixtures below are synthetic: invented wards, populations, plates and volumes.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const SALT = 'synthetic-salt-000001';
const H = 3600000;
const ago = (hours) => new Date(NOW - hours * H).toISOString();

const admin = { id: 'ad-1', role: 'admin' };
const authority = { id: 'auth-1', role: 'authority' };
const authority2 = { id: 'auth-2', role: 'authority' };
const dispatcher = { id: 'dp-1', role: 'dispatcher' };
const officer1 = { id: 'wo-1', role: 'ward_officer', wards: ['W1'] };
const officer2 = { id: 'wo-2', role: 'ward_officer', wards: ['W2'] };
const citizen = { id: 'cz-1', role: 'citizen' };
const auditor = { id: 'au-1', role: 'auditor' };
const publicUser = { id: 'pub', role: 'public' };

function makeSystem(config = {}) {
  const clock = { t: NOW };
  const sys = createTankerSystem({ config, now: () => clock.t, salt: SALT });
  sys.registerWard(admin, { id: 'W1', population: 20000, vulnerabilityIndex: 0.8 });
  sys.registerWard(admin, { id: 'W2', population: 30000, vulnerabilityIndex: 0.2 });
  sys.registerWard(admin, { id: 'W3', population: 10000, vulnerabilityIndex: 0.5, pipedSupplyHours: 2 });
  return { sys, clock };
}
const dispatchOf = (sys, over = {}) => sys.createDispatch(dispatcher, { ward: 'W1', plate: 'TK 01 AB 1234', tankerCapacityL: 10000, plannedLitres: 8000, dispatchedAt: ago(5), ...over });
const confirm = (sys, id, litres, over = {}) => sys.confirmDelivery(officer1, { dispatchId: id, deliveredLitres: litres, deliveredAt: ago(4), method: 'ward_officer', ...over });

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

describe('configuration and helpers', () => {
  it('validates configuration and requires a salt', () => {
    expect(validateConfig().unitLitres).toBe(DEFAULT_CONFIG.unitLitres);
    expect(() => validateConfig({ perCapitaLitresPerDay: 0 })).toThrow(TankerAllocationError);
    expect(() => validateConfig({ shortRatio: 2 })).toThrow();
    expect(() => validateConfig({ unitLitres: 0 })).toThrow();
    expect(() => validateConfig({ vulnerabilityBoost: 99 })).toThrow();
    expect(() => validateConfig(1)).toThrow();
    expect(() => createTankerSystem({ salt: 'short' })).toThrow(/salt/);
  });
  it('normalises plates and computes intervals and the Jain index', () => {
    expect(normalizePlate('tk-01 ab 1234')).toBe('TK01AB1234');
    expect(normalizePlate('x')).toBeNull();
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1, n: 0 });
    expect(jainIndex([1, 1, 1, 1])).toBe(1);
    expect(jainIndex([1, 0, 0, 0])).toBe(0.25);
    expect(jainIndex([])).toBeNull();
    expect(jainIndex([0, 0])).toBe(1);
  });
});

describe('weighted water-filling', () => {
  it('gives everyone their need when there is enough water', () => {
    const r = allocateWater([{ id: 'A', needL: 1000, weight: 1 }, { id: 'B', needL: 2000, weight: 5 }], 10000);
    expect(r.map((x) => x.allocatedL)).toEqual([1000, 2000]);
    expect(r.every((x) => x.fillRatio === 1)).toBe(true);
  });
  it('shares scarce water by weight and redistributes what capped wards leave', () => {
    const r = allocateWater([{ id: 'A', needL: 500, weight: 1 }, { id: 'B', needL: 10000, weight: 1 }, { id: 'C', needL: 10000, weight: 3 }], 8500, { unitL: 100 });
    expect(r.find((x) => x.id === 'A').allocatedL).toBe(500);
    const b = r.find((x) => x.id === 'B').allocatedL;
    const c = r.find((x) => x.id === 'C').allocatedL;
    expect(b + c).toBe(8000);
    expect(c / b).toBeCloseTo(3, 0);
  });
  it('splits equally with equal weights', () => {
    const r = allocateWater([{ id: 'A', needL: 9000, weight: 1 }, { id: 'B', needL: 9000, weight: 1 }], 6000);
    expect(r.map((x) => x.allocatedL)).toEqual([3000, 3000]);
  });
  it('handles zero water, zero need and bad input', () => {
    expect(allocateWater([{ id: 'A', needL: 100, weight: 1 }], 0)[0].allocatedL).toBe(0);
    expect(allocateWater([{ id: 'A', needL: 0, weight: 1 }], 100)[0]).toMatchObject({ allocatedL: 0, fillRatio: null });
    expect(allocateWater([], 100)).toEqual([]);
    expect(() => allocateWater('x', 1)).toThrow();
    expect(() => allocateWater([], -1)).toThrow();
    expect(allocateWater([{ id: 'A', needL: 100, weight: -5 }], 100)[0].weight).toBe(1);
  });
  it('never exceeds need or supply, and is deterministic, on seeded random cases', () => {
    const rnd = mulberry32(21);
    for (let i = 0; i < 300; i += 1) {
      const wards = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, k) => ({ id: `W${k}`, needL: Math.floor(rnd() * 20000), weight: 1 + rnd() * 2 }));
      const available = Math.floor(rnd() * 60000);
      const a = allocateWater(wards, available);
      const total = a.reduce((s, x) => s + x.allocatedL, 0);
      const need = wards.reduce((s, w) => s + w.needL, 0);
      expect(total).toBeLessThanOrEqual(available);
      for (const x of a) expect(x.allocatedL).toBeLessThanOrEqual(x.needL);
      if (available >= need) expect(total).toBe(need);
      else expect(available - total).toBeLessThan(100 * wards.length + 1);
      expect(JSON.stringify(allocateWater([...wards].reverse(), available))).toBe(JSON.stringify(a));
    }
  });
  it('baselines: first come first served and proportional', () => {
    const wards = [{ id: 'A', needL: 6000 }, { id: 'B', needL: 6000 }, { id: 'C', needL: 6000 }];
    expect(allocateFcfs(wards, 9000).map((x) => x.allocatedL)).toEqual([6000, 3000, 0]);
    expect(allocateProportional(wards, 9000).map((x) => x.allocatedL)).toEqual([3000, 3000, 3000]);
    expect(allocateProportional(wards, 99999).every((x) => x.fillRatio === 1)).toBe(true);
    expect(allocateProportional([], 1)).toEqual([]);
  });
});

describe('fairness evaluation against baselines', () => {
  function scenarios() {
    const rnd = mulberry32(5);
    return Array.from({ length: 30 }, () => {
      const wards = Array.from({ length: 6 }, (_, k) => {
        const vulnerable = rnd() < 0.4;
        return { id: `W${k}`, needL: 5000 + Math.floor(rnd() * 15000), weight: vulnerable ? 1.8 : 1, vulnerable };
      });
      const total = wards.reduce((s, w) => s + w.needL, 0);
      return { availableL: Math.floor(total * (0.4 + rnd() * 0.3)), wards };
    });
  }
  it('beats first come first served on fairness and keeps vulnerable wards better filled than proportional', () => {
    const r = evaluateAllocationFairness(scenarios());
    expect(r.rule.meanJain).toBeGreaterThan(r.firstComeFirstServed.meanJain);
    expect(r.jainDifferenceVsFcfs.mean).toBeGreaterThan(0);
    expect(r.jainDifferenceVsFcfs.interval95.low).toBeGreaterThan(0);
    expect(r.rule.meanVulnerableFill).toBeGreaterThan(r.proportionalToNeed.meanVulnerableFill);
    expect(r.rule.meanMinFill).toBeGreaterThan(r.firstComeFirstServed.meanMinFill);
    expect(r.note).toMatch(/Synthetic/);
    expect(evaluateAllocationFairness(scenarios())).toEqual(r);
  });
  it('validates input', () => {
    expect(() => evaluateAllocationFairness([])).toThrow();
    expect(() => evaluateAllocationFairness('x')).toThrow();
  });
});

describe('surge detection and its baseline', () => {
  const tight = [100, 110, 95, 105, 100, 108];
  it('robust-z catches a modest surge in a stable series that the 2x rule misses', () => {
    expect(detectSurge(tight, 130)).toMatchObject({ flagged: true, method: 'robust_z' });
    expect(detectSurge(tight, 130, { method: 'fixed' })).toMatchObject({ flagged: false, method: 'fixed', fallbackReason: 'requested' });
    expect(detectSurge(tight, 112).flagged).toBe(false);
  });
  it('falls back to the fixed rule with too little history or no spread', () => {
    expect(detectSurge([100, 100], 300)).toMatchObject({ flagged: true, method: 'fixed', fallbackReason: 'too_little_history' });
    expect(detectSurge([100, 100, 100, 100, 100], 150)).toMatchObject({ flagged: false, fallbackReason: 'no_spread' });
    expect(detectSurge([], 50)).toMatchObject({ flagged: false, score: null });
    expect(() => detectSurge(tight, -1)).toThrow();
  });
  it('reports precision and recall with intervals for both methods', () => {
    const cases = [
      { history: tight, recent: 130, surge: true },
      { history: tight, recent: 112, surge: false },
      { history: tight, recent: 240, surge: true },
      { history: [100, 100], recent: 105, surge: false },
    ];
    const r = evaluateSurgeDetection(cases);
    expect(r.baselineFixed).toMatchObject({ tp: 1, fp: 0, fn: 1, recall: 0.5 });
    expect(r.robustZ).toMatchObject({ tp: 2, fp: 0, fn: 0, recall: 1, precision: 1 });
    expect(r.robustZ.recallInterval.low).toBeLessThan(1);
    expect(r.note).toMatch(/Synthetic/);
    expect(() => evaluateSurgeDetection([])).toThrow();
  });
});

describe('requests, dispatches, deliveries and complaints', () => {
  it('registers wards with validation', () => {
    const { sys } = makeSystem();
    expect(() => sys.registerWard(authority, { id: 'W9', population: 10, vulnerabilityIndex: 0.1 })).toThrow(/cannot/);
    expect(() => sys.registerWard(admin, { id: 'W1', population: 10, vulnerabilityIndex: 0.1 })).toThrow(/exists/);
    for (const bad of [{ id: '!', population: 10, vulnerabilityIndex: 0.1 }, { id: 'W9', population: 0, vulnerabilityIndex: 0.1 }, { id: 'W9', population: 10, vulnerabilityIndex: 2 }, { id: 'W9', population: 10, vulnerabilityIndex: 0.1, pipedSupplyHours: 30 }, { id: 'W9', population: 10, vulnerabilityIndex: 0.1, headName: 'x' }, null]) {
      expect(() => sys.registerWard(admin, bad)).toThrow(TankerAllocationError);
    }
    const small = createTankerSystem({ config: { maxWards: 1 }, salt: SALT });
    small.registerWard(admin, { id: 'A', population: 10, vulnerabilityIndex: 0.1 });
    expect(() => small.registerWard(admin, { id: 'B', population: 10, vulnerabilityIndex: 0.1 })).toThrow(/capacity/);
  });
  it('accepts ward-scoped requests and rejects personal fields', () => {
    const { sys } = makeSystem();
    expect(sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 50000, forDate: '2026-12-09', reasonCode: 'shortage' }).id).toBe('RQ-000001');
    expect(() => sys.submitRequest(officer1, { ward: 'W2', requestedLitres: 1000, forDate: '2026-12-09', reasonCode: 'shortage' })).toThrow(/not your ward/);
    const base = { ward: 'W1', requestedLitres: 1000, forDate: '2026-12-09', reasonCode: 'shortage' };
    for (const bad of [{ ...base, phone: '999' }, { ...base, address: 'x' }, { ...base, requestedLitres: 0 }, { ...base, requestedLitres: 1.5 }, { ...base, forDate: '2026-02-30' }, { ...base, reasonCode: 'vip' }, { ...base, ward: 'W9' }, { ...base, observedAt: 'x' }, { ...base, observedAt: '2027-01-01T00:00:00Z' }, null]) {
      expect(() => sys.submitRequest(officer1, bad)).toThrow(TankerAllocationError);
    }
    expect(() => sys.submitRequest(citizen, base)).toThrow(/cannot/);
    expect(() => sys.submitRequest(publicUser, base)).toThrow(/cannot/);
  });
  it('creates dispatches, hashing the plate and checking quantities', () => {
    const { sys } = makeSystem();
    const d = dispatchOf(sys);
    expect(d.id).toBe('DP-000001');
    expect(d.vehicleRef).toMatch(/^veh-[0-9a-f]{12}$/);
    expect(dispatchOf(sys, { plate: 'tk01ab1234' }).vehicleRef).toBe(d.vehicleRef);
    for (const bad of [{ plate: '?' }, { tankerCapacityL: 100 }, { plannedLitres: 20000 }, { plannedLitres: 0 }, { dispatchedAt: 'noon' }, { dispatchedAt: '2027-05-01T00:00:00Z' }, { ward: 'W9' }, { requestId: 'RQ-000099' }, { driverName: 'x' }]) {
      expect(() => dispatchOf(sys, bad)).toThrow(TankerAllocationError);
    }
    expect(() => sys.createDispatch(officer1, { ward: 'W1' })).toThrow(/cannot/);
  });
  it('links a dispatch to a request from the same ward only', () => {
    const { sys } = makeSystem();
    const rq = sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 8000, forDate: '2026-12-09', reasonCode: 'pipeline_break' });
    expect(dispatchOf(sys, { requestId: rq.id }).id).toBe('DP-000001');
    expect(() => dispatchOf(sys, { ward: 'W2', requestId: rq.id })).toThrow(/does not match/);
  });
  it('confirms deliveries once, in order and within the ward', () => {
    const { sys } = makeSystem();
    const d = dispatchOf(sys);
    expect(() => confirm(sys, d.id, 1000, { deliveredAt: ago(6) })).toThrow(/before the dispatch/);
    expect(() => sys.confirmDelivery(officer2, { dispatchId: d.id, deliveredLitres: 100, deliveredAt: ago(4), method: 'ward_officer' })).toThrow(/not your ward/);
    expect(() => confirm(sys, d.id, 99999)).toThrow(/deliveredLitres/);
    expect(() => confirm(sys, d.id, 100, { method: 'phone_call' })).toThrow(/method/);
    expect(() => confirm(sys, 'DP-999999', 100)).toThrow(/unknown/);
    expect(confirm(sys, d.id, 6000).fillOfPlan).toBe(0.75);
    expect(() => confirm(sys, d.id, 6000)).toThrow(/already/);
    const d2 = dispatchOf(sys);
    expect(confirm(sys, d2.id, 7000, { method: 'community_rep' }).fillOfPlan).toBe(0.875);
  });
  it('counts complaints once per reporter and day without storing the reporter key', () => {
    const { sys } = makeSystem();
    expect(sys.submitComplaint(citizen, { ward: 'W1', type: 'not_delivered', reporterKey: 'device-key-aaaa' })).toEqual({ duplicate: false });
    expect(sys.submitComplaint(citizen, { ward: 'W1', type: 'not_delivered', reporterKey: 'device-key-aaaa' })).toEqual({ duplicate: true });
    expect(sys.submitComplaint(citizen, { ward: 'W1', type: 'quality', reporterKey: 'device-key-aaaa' })).toEqual({ duplicate: false });
    const text = JSON.stringify([sys.dashboard(admin, {}), sys.exportReport(auditor, {}), sys.exportAudit(admin)]);
    expect(text).not.toContain('device-key-aaaa');
    for (const bad of [{ ward: 'W9', type: 'quality', reporterKey: 'device-key-bbbb' }, { ward: 'W1', type: 'rude', reporterKey: 'device-key-bbbb' }, { ward: 'W1', type: 'quality', reporterKey: 'x' }, { ward: 'W1', type: 'quality', reporterKey: 'device-key-bbbb', dispatchId: 'DP-000099' }, { ward: 'W1', type: 'quality', reporterKey: 'device-key-bbbb', name: 'x' }]) {
      expect(() => sys.submitComplaint(citizen, bad)).toThrow(TankerAllocationError);
    }
    expect(() => sys.submitComplaint(publicUser, { ward: 'W1', type: 'quality', reporterKey: 'device-key-cccc' })).toThrow(/cannot/);
  });
  it('enforces a record capacity', () => {
    const { sys } = makeSystem({ maxRecords: 1 });
    sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 1000, forDate: '2026-12-09', reasonCode: 'shortage' });
    expect(() => sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 1000, forDate: '2026-12-10', reasonCode: 'shortage' })).toThrow(/capacity/);
  });
});

describe('allocation plans', () => {
  function withRequests(config) {
    const ctx = makeSystem(config);
    const { sys } = ctx;
    sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 700000, forDate: '2026-12-10', reasonCode: 'shortage' });
    sys.submitRequest(officer2, { ward: 'W2', requestedLitres: 900000, forDate: '2026-12-10', reasonCode: 'shortage' });
    sys.submitRequest({ id: 'wo-3', role: 'ward_officer', wards: ['W3'] }, { ward: 'W3', requestedLitres: 100000, forDate: '2026-12-11', reasonCode: 'contamination' });
    return ctx;
  }
  it('computes an explained plan within the available water', () => {
    const { sys } = withRequests();
    const plan = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 1200000 });
    expect(plan.status).toBe('draft');
    expect(plan.lines.map((l) => l.ward)).toEqual(['W1', 'W2', 'W3']);
    expect(plan.lines.reduce((s, l) => s + l.computedL, 0)).toBeLessThanOrEqual(1200000);
    const w1 = plan.lines[0];
    expect(w1.entitlementCapL).toBe(20000 * 40 * 2);
    expect(w1.needL).toBe(700000);
    expect(w1.weightParts).toMatchObject({ base: 1, vulnerability: 0.8 });
    expect(w1.caveats).toContain('no_delivery_history');
    expect(plan.shortfallL).toBe(500000);
    expect(w1.fillRatio).toBeGreaterThan(plan.lines[1].fillRatio);
  });
  it('caps a request at the per-capita entitlement and says so', () => {
    const { sys } = makeSystem();
    sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 9000000, forDate: '2026-12-10', reasonCode: 'event' });
    const plan = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 1, availableLitres: 99999999 });
    expect(plan.lines[0]).toMatchObject({ needL: 800000, computedL: 800000 });
    expect(plan.lines[0].caveats).toContain('request_capped_at_entitlement');
  });
  it('raises priority with days since the last confirmed delivery', () => {
    const { sys, clock } = withRequests();
    const quick = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 500000 });
    const d = dispatchOf(sys, { ward: 'W2', dispatchedAt: ago(30) });
    sys.confirmDelivery(officer2, { dispatchId: d.id, deliveredLitres: 8000, deliveredAt: ago(29), method: 'ward_officer' });
    clock.t = NOW;
    const after = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 500000 });
    const w2Before = quick.lines.find((l) => l.ward === 'W2');
    const w2After = after.lines.find((l) => l.ward === 'W2');
    expect(w2After.caveats).not.toContain('no_delivery_history');
    expect(w2After.daysSinceLastDelivery).toBeGreaterThan(1);
    expect(w2After.weightParts.backlog).toBeLessThan(w2Before.weightParts.backlog);
  });
  it('validates inputs and roles', () => {
    const { sys } = withRequests();
    expect(() => sys.computeAllocation(officer1, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 1 })).toThrow(/cannot/);
    expect(() => sys.computeAllocation(authority, { periodStart: 'x', periodDays: 2, availableLitres: 1 })).toThrow(/periodStart/);
    expect(() => sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 0, availableLitres: 1 })).toThrow(/periodDays/);
    expect(() => sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: -1 })).toThrow(/availableLitres/);
    expect(sys.computeAllocation(authority, { periodStart: '2027-06-01', periodDays: 2, availableLitres: 1000 }).lines).toEqual([]);
  });
  it('needs a second officer to approve and bounds manual changes', () => {
    const { sys } = withRequests();
    const plan = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 1200000 });
    expect(() => sys.approvePlan(authority, plan.id, { reason: 'self approval attempt' })).toThrow(/someone other/);
    expect(() => sys.approvePlan(officer1, plan.id, { reason: 'not an authority' })).toThrow(/cannot/);
    expect(() => sys.approvePlan(authority2, plan.id, { reason: '' })).toThrow(/reason/);
    const w3 = plan.lines.find((l) => l.ward === 'W3');
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'too big a change', overrides: [{ ward: 'W3', litres: Math.floor(w3.computedL * 0.3), reason: 'a long enough reason' }] })).toThrow(/more than 50%/);
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'unknown ward', overrides: [{ ward: 'W9', litres: 1, reason: 'a long enough reason' }] })).toThrow(/not in the plan/);
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'above need', overrides: [{ ward: 'W3', litres: w3.needL + 1, reason: 'a long enough reason' }] })).toThrow(/between 0 and the ward need/);
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'no reason given', overrides: [{ ward: 'W3', litres: w3.computedL - 100, reason: 'short' }] })).toThrow(/10 to 300/);
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'twice', overrides: [{ ward: 'W3', litres: w3.computedL - 100, reason: 'a long enough reason' }, { ward: 'W3', litres: w3.computedL - 200, reason: 'a long enough reason' }] })).toThrow(/one override/);
    expect(sys.publishedPlan(plan.id)).toEqual({ found: false });
    const done = sys.approvePlan(authority2, plan.id, { reason: 'checked against tanker roster', overrides: [{ ward: 'W3', litres: w3.computedL - 1000, reason: 'depot closed for repairs on site' }] });
    expect(done.status).toBe('approved');
    const line = done.lines.find((l) => l.ward === 'W3');
    expect(line).toMatchObject({ computedL: w3.computedL, finalL: w3.computedL - 1000 });
    expect(line.override).toMatchObject({ by: 'auth-2', computedL: w3.computedL });
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'again' })).toThrow(/not a draft/);
    expect(() => sys.approvePlan(authority2, 'PL-9999', { reason: 'unknown plan' })).toThrow(/unknown/);
  });
  it('rejects overrides that push the total above the available water', () => {
    const { sys } = withRequests();
    const plan = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 1200000 });
    const up = plan.lines.map((l) => ({ ward: l.ward, litres: Math.min(l.needL, l.computedL + Math.floor(l.computedL * 0.1)), reason: 'a long enough reason' }));
    expect(() => sys.approvePlan(authority2, plan.id, { reason: 'raising everything', overrides: up })).toThrow(/above the available/);
  });
  it('publishes approved plans without internals', () => {
    const { sys } = withRequests();
    const plan = sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 2, availableLitres: 1200000 });
    sys.approvePlan(authority2, plan.id, { reason: 'checked against tanker roster' });
    const pub = sys.publishedPlan(plan.id);
    expect(pub.lines[0]).toEqual({ ward: 'W1', needL: expect.any(Number), allocatedL: expect.any(Number), adjustedByOfficer: false });
    expect(pub.ruleVersion).toBe('wta-rules-1');
    expect(JSON.stringify(pub)).not.toMatch(/auth-|computedBy|weight/);
    expect(sys.getPlan(auditor, plan.id).lines[0].weightParts).toBeDefined();
    expect(() => sys.getPlan(publicUser, plan.id)).toThrow(/cannot/);
    expect(() => sys.getPlan(auditor, 'PL-9999')).toThrow(/unknown/);
  });
});

describe('anomaly rules and review', () => {
  const types = (r) => r.anomalies.map((a) => a.type);
  it('flags delivery above capacity and unconfirmed dispatches', () => {
    const { sys } = makeSystem();
    const a = dispatchOf(sys, { dispatchedAt: ago(10) });
    confirm(sys, a.id, 11000, { deliveredAt: ago(9) });
    dispatchOf(sys, { plate: 'MH 12 CD 9999', dispatchedAt: ago(30) });
    dispatchOf(sys, { plate: 'KA 05 EF 1111', dispatchedAt: ago(2) });
    const r = sys.detectAnomalies(authority, {});
    expect(types(r).sort()).toEqual(['over_capacity_delivery', 'unconfirmed_dispatch']);
    expect(r.anomalies.every((x) => x.advisory && x.status === 'open')).toBe(true);
    expect(sys.detectAnomalies(authority, {}).anomalies.map((x) => x.id)).toEqual(r.anomalies.map((x) => x.id));
  });
  it('flags a repeated short-delivery pattern for one vehicle', () => {
    const { sys } = makeSystem();
    for (let i = 0; i < 3; i += 1) {
      const d = dispatchOf(sys, { dispatchedAt: ago(40 - i * 10) });
      confirm(sys, d.id, 4000, { deliveredAt: ago(39 - i * 10) });
    }
    const ok = dispatchOf(sys, { plate: 'GJ 01 AA 0001', dispatchedAt: ago(20) });
    confirm(sys, ok.id, 7900, { deliveredAt: ago(19) });
    const r = sys.detectAnomalies(authority, {});
    expect(types(r)).toEqual(['short_delivery_pattern']);
    expect(r.anomalies[0].detail).toMatch(/3 of 3/);
  });
  it('flags one vehicle in two wards at once and excess trips', () => {
    const { sys } = makeSystem({ maxTripsPerDay: 2 });
    dispatchOf(sys, { dispatchedAt: ago(8) });
    dispatchOf(sys, { ward: 'W2', dispatchedAt: new Date(NOW - 8 * H + 10 * 60000).toISOString() });
    dispatchOf(sys, { dispatchedAt: ago(7) });
    const r = sys.detectAnomalies(authority, {});
    expect(types(r)).toContain('concurrent_dispatch');
    expect(types(r)).toContain('excess_trips');
  });
  it('flags a request surge against a stable baseline', () => {
    const { sys } = makeSystem();
    const w = 3 * 24;
    const base = [1000, 1100, 900, 1050, 950, 1000, 1100, 900, 1000, 1050, 950, 1000];
    base.forEach((litres, i) => {
      sys.submitRequest(officer1, { ward: 'W1', requestedLitres: litres, forDate: '2026-12-09', reasonCode: 'shortage', observedAt: ago(w * (i + 1) + 1) });
    });
    sys.submitRequest(officer1, { ward: 'W1', requestedLitres: 3000, forDate: '2026-12-09', reasonCode: 'shortage', observedAt: ago(1) });
    const r = sys.detectAnomalies(authority, {});
    expect(types(r)).toEqual(['request_surge']);
    expect(r.anomalies[0].detail).toMatch(/robust_z/);
  });
  it('flags clusters of distinct complainants, not repeated ones', () => {
    const { sys } = makeSystem({ complaintClusterMin: 3 });
    for (let i = 0; i < 2; i += 1) sys.submitComplaint(citizen, { ward: 'W2', type: 'quality', reporterKey: `reporter-${i}-aaaa` });
    expect(types(sys.detectAnomalies(authority, {}))).toEqual([]);
    sys.submitComplaint(citizen, { ward: 'W2', type: 'quality', reporterKey: 'reporter-9-aaaa' });
    const r = sys.detectAnomalies(authority, {});
    expect(types(r)).toEqual(['complaint_cluster']);
    expect(r.anomalies[0].subject).toBe('W2');
  });
  it('records one human disposition per anomaly and limits who can review', () => {
    const { sys } = makeSystem();
    dispatchOf(sys, { dispatchedAt: ago(30) });
    const [a] = sys.detectAnomalies(authority, {}).anomalies;
    expect(() => sys.detectAnomalies(officer1, {})).toThrow(/cannot/);
    expect(() => sys.reviewAnomaly(officer1, a.id, { disposition: 'dismissed', note: 'not allowed' })).toThrow(/cannot/);
    expect(() => sys.reviewAnomaly(authority, a.id, { disposition: 'maybe', note: 'bad disposition' })).toThrow(/disposition/);
    expect(() => sys.reviewAnomaly(authority, a.id, { disposition: 'explained', note: '' })).toThrow(/reason/);
    const done = sys.reviewAnomaly(authority, a.id, { disposition: 'explained', note: 'driver reported by phone' });
    expect(done.disposition).toMatchObject({ value: 'explained', by: 'auth-1' });
    expect(() => sys.reviewAnomaly(authority, a.id, { disposition: 'confirmed', note: 'second look here' })).toThrow(/already/);
    expect(() => sys.reviewAnomaly(authority, 'AN-nope', { disposition: 'confirmed', note: 'unknown one' })).toThrow(/unknown/);
    expect(() => sys.detectAnomalies(authority, { asOf: 'x' })).toThrow(/asOf/);
  });
});

describe('dashboard, exports, feeds and audit', () => {
  it('shows the public a table model with suppression, freshness and no vehicle data', () => {
    const { sys } = makeSystem();
    const d = dispatchOf(sys);
    confirm(sys, d.id, 6000);
    sys.submitComplaint(citizen, { ward: 'W1', type: 'short_quantity', reporterKey: 'reporter-0-aaaa', dispatchId: d.id });
    const pub = sys.dashboard(null, {});
    const w1 = pub.rows.find((r) => r.ward === 'W1');
    expect(w1).toMatchObject({ deliveredL: 6000, plannedL: 8000, deliveredShareOfPlan: 0.75, complaints: null, complaintsDisplay: 'fewer than 5', freshness: 'current' });
    expect(pub.rows.find((r) => r.ward === 'W2').freshness).toBe('no_data');
    expect(pub.table.caption).toBeTruthy();
    expect(pub.table.rows[0]).toHaveLength(pub.table.columns.length);
    expect(pub.notices.some((n) => /Ward W2: data is missing/.test(n))).toBe(true);
    expect(pub.colorIndependent).toBe(true);
    expect(JSON.stringify(pub)).not.toMatch(/veh-|TK01/);
    const staff = sys.dashboard(auditor, { ward: 'W1' });
    expect(staff.rows[0].complaints).toBe(1);
  });
  it('limits ward officers to their wards and marks stale data', () => {
    const { sys, clock } = makeSystem();
    dispatchOf(sys, { ward: 'W2' });
    const d = dispatchOf(sys);
    confirm(sys, d.id, 6000);
    expect(sys.dashboard(officer1, {}).rows.map((r) => r.ward)).toEqual(['W1']);
    clock.t += 72 * H;
    expect(sys.dashboard(officer1, {}).rows[0].freshness).toBe('stale');
    expect(() => sys.dashboard({ id: 'x', role: 'wizard' }, {})).toThrow(/unknown role/);
  });
  it('exports json and csv for permitted roles', () => {
    const { sys } = makeSystem();
    confirm(sys, dispatchOf(sys).id, 6000);
    const csv = sys.exportReport(authority, { format: 'csv' }).body.split('\n');
    expect(csv[0]).toBe('ward,requestedL,plannedL,deliveredL,dispatches,confirmed,complaintCount,lastUpdateAt,freshness');
    expect(csv).toHaveLength(4);
    expect(JSON.parse(sys.exportReport(auditor, { ward: 'W1', format: 'json' }).body).rows).toHaveLength(1);
    expect(() => sys.exportReport(officer1, {})).toThrow(/cannot/);
    expect(() => sys.exportReport(authority, { format: 'xml' })).toThrow();
  });
  it('syncs a dispatch feed, keeps last good data on failure and says so on the dashboard', async () => {
    const { sys } = makeSystem({ sourceTimeoutMs: 25 });
    const row = (over) => ({ ward: 'W1', plate: 'RJ 14 GH 2222', tankerCapacityL: 10000, plannedLitres: 6000, dispatchedAt: ago(3), ...over });
    const ok = await sys.syncDispatchFeed(authority, { name: 'depot-feed', fetch: async () => [row(), row({ plannedLitres: 99999 }), row({ ward: 'W9' })] });
    expect(ok).toMatchObject({ ok: true, accepted: 1 });
    expect(ok.rejected.map((r) => r.reason)).toEqual(['invalid_input', 'not_found']);
    expect(sys.dashboard(auditor, { ward: 'W1' }).rows[0].dispatches).toBe(1);
    const fail = await sys.syncDispatchFeed(authority, { name: 'depot-feed', fetch: async () => { throw new Error('down'); } });
    expect(fail).toMatchObject({ ok: false, servingLastGood: true });
    expect((await sys.syncDispatchFeed(authority, { name: 'depot-feed', fetch: () => new Promise(() => {}) })).errorCode).toBe('timeout');
    expect((await sys.syncDispatchFeed(authority, { name: 'depot-feed', fetch: async () => 'nope' })).errorCode).toBe('bad_source_data');
    const dash = sys.dashboard(auditor, { ward: 'W1' });
    expect(dash.rows[0].dispatches).toBe(1);
    expect(dash.notices.join(' ')).toMatch(/feed failed/);
    expect(dash.liveRegionMessage).toMatch(/last good data/);
    await expect(sys.syncDispatchFeed(officer1, { name: 'x', fetch: async () => [] })).rejects.toThrow(/cannot/);
    await expect(sys.syncDispatchFeed(authority, { name: 'bad name', fetch: async () => [] })).rejects.toThrow(/name/);
  });
  it('chains the audit log including denials and keeps plates and the salt out', () => {
    const { sys } = makeSystem();
    dispatchOf(sys);
    try {
      sys.exportAudit(authority);
    } catch {
      /* expected */
    }
    sys.computeAllocation(authority, { periodStart: '2026-12-10', periodDays: 1, availableLitres: 1000 });
    const log = sys.exportAudit(auditor);
    expect(log.some((e) => e.outcome === 'denied')).toBe(true);
    expect(verifyAuditChain(log)).toEqual({ valid: true, brokenAt: null });
    const forged = log.map((e) => ({ ...e }));
    forged[1].actorId = 'someone-else';
    expect(verifyAuditChain(forged)).toMatchObject({ valid: false, brokenAt: 2 });
    const text = JSON.stringify(log);
    expect(text).not.toMatch(/TK01AB1234|TK 01 AB 1234/);
    expect(text).not.toContain(SALT);
  });
  it('rejects invalid clocks', () => {
    const sys = createTankerSystem({ now: () => Number.NaN, salt: SALT });
    expect(() => sys.registerWard(admin, { id: 'W1', population: 10, vulnerabilityIndex: 0.1 })).toThrow(/clock/);
  });
});
