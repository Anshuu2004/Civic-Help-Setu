import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  NoShowError,
  backtest,
  binomialUpperTail,
  buildForecastTable,
  buildSyntheticHistory,
  calibrationByGroup,
  can,
  createWaitlistDesk,
  forecastSlot,
  orderWaitlist,
  planWaitlist,
  sha256Hex,
  validateConfig,
  validateHistoryRow,
} from './appointmentNoShowWaitlistService';

// All history below is synthetic and invented for tests. It describes no real service.
const HISTORY = buildSyntheticHistory(42, 12);
const SLOT = { service: 'syn-licence', weekday: 1, hour: 10 };
const admin = { id: 'staff-admin', role: 'admin' };
const sched = { id: 'staff-sched', role: 'scheduler' };
const auditor = { id: 'staff-audit', role: 'auditor' };

const wl = (n, cls = 'standard', start = 1000) => Array.from({ length: n }, (_, i) => ({ ticket: `t-${cls}-${i}`, priorityClass: cls, joinedAt: start + i }));

describe('hash helper', () => {
  it('matches node:crypto', () => {
    for (const t of ['', 'abc', 'x'.repeat(64), 'y'.repeat(200)]) expect(sha256Hex(t)).toBe(createHash('sha256').update(t).digest('hex'));
  });
});

describe('config and aggregate data validation', () => {
  it('accepts the default config and rejects bad ones', () => {
    expect(validateConfig(DEFAULT_CONFIG)).toEqual([]);
    expect(validateConfig({ ...DEFAULT_CONFIG, priorityOrder: ['a', 'a'] }).length).toBe(1);
    expect(validateConfig({ ...DEFAULT_CONFIG, maxOverflowRisk: 0.9 }).length).toBe(1);
    expect(validateConfig({ ...DEFAULT_CONFIG, ml: { enabled: true, weight: 0.9 } }).length).toBe(1);
    expect(validateConfig({ ...DEFAULT_CONFIG, minCellCount: 1 }).length).toBe(1);
    expect(validateConfig(null)).toEqual(['config must be an object']);
  });
  it('accepts aggregate rows and rejects anything person-level', () => {
    expect(validateHistoryRow({ service: 'syn-a', weekday: 0, hour: 9, booked: 10, noShow: 2 }).noShow).toBe(2);
    for (const f of ['name', 'phone', 'citizenId', 'applicant', 'previousNoShows', 'riskScore', 'caste', 'gender', 'age']) {
      expect(() => validateHistoryRow({ service: 'syn-a', weekday: 0, hour: 9, booked: 10, noShow: 2, [f]: 1 })).toThrow(/aggregate data only/);
    }
    expect(() => validateHistoryRow({ service: 'syn-a', weekday: 0, hour: 9, booked: 10, noShow: 2, extra: 1 })).toThrow(/Unknown/);
  });
  it('rejects out-of-range numbers and bad ids', () => {
    const ok = { service: 'syn-a', weekday: 0, hour: 9, booked: 10, noShow: 2 };
    expect(() => validateHistoryRow({ ...ok, noShow: 11 })).toThrow(/noShow/);
    expect(() => validateHistoryRow({ ...ok, noShow: -1 })).toThrow(/noShow/);
    expect(() => validateHistoryRow({ ...ok, weekday: 7 })).toThrow(/weekday/);
    expect(() => validateHistoryRow({ ...ok, hour: 24 })).toThrow(/hour/);
    expect(() => validateHistoryRow({ ...ok, service: 'Bad Id!' })).toThrow(/service/);
    expect(() => validateHistoryRow({ ...ok, booked: 1.5 })).toThrow(/booked/);
    expect(() => validateHistoryRow(null)).toThrow(NoShowError);
  });
});

describe('forecast', () => {
  const table = buildForecastTable(HISTORY);
  it('is deterministic and rebuilds the same table from the same rows', () => {
    expect(forecastSlot(buildForecastTable(HISTORY), SLOT)).toEqual(forecastSlot(table, SLOT));
    expect(forecastSlot(buildForecastTable([...HISTORY].reverse()), SLOT)).toEqual(forecastSlot(table, SLOT));
  });
  it('recovers the synthetic ordering of services and the afternoon effect, within the interval', () => {
    const rec = forecastSlot(table, { service: 'syn-records', weekday: 1, hour: 10 });
    const lic = forecastSlot(table, SLOT);
    const late = forecastSlot(table, { service: 'syn-licence', weekday: 1, hour: 15 });
    expect(lic.rate).toBeGreaterThan(rec.rate);
    expect(late.rate).toBeGreaterThan(lic.rate);
    expect(lic.low).toBeLessThanOrEqual(lic.rate);
    expect(lic.high).toBeGreaterThanOrEqual(lic.rate);
    expect(lic.rate).toBeGreaterThan(0.1);
    expect(lic.rate).toBeLessThan(0.3);
    expect(lic.source).toBe('cell');
  });
  it('small cells fall back to the parent estimate and say so', () => {
    const rows = [
      { service: 'syn-a', weekday: 1, hour: 9, booked: 200, noShow: 40 },
      { service: 'syn-a', weekday: 1, hour: 10, booked: 3, noShow: 3 },
    ];
    const t = buildForecastTable(rows);
    const f = forecastSlot(t, { service: 'syn-a', weekday: 1, hour: 10 });
    expect(f.source).toBe('parent');
    expect(f.evidence).toBe(3);
    expect(f.rate).toBeLessThan(0.5); // one tiny, extreme cell must not drive the rate
  });
  it('boundary: exactly minCellCount bookings is trusted, one fewer is not', () => {
    const mk = (n) => buildForecastTable([{ service: 'syn-a', weekday: 0, hour: 9, booked: n, noShow: 0 }, { service: 'syn-a', weekday: 0, hour: 10, booked: 100, noShow: 50 }]);
    expect(forecastSlot(mk(30), { service: 'syn-a', weekday: 0, hour: 9 }).source).toBe('cell');
    expect(forecastSlot(mk(29), { service: 'syn-a', weekday: 0, hour: 9 }).source).toBe('parent');
  });
  it('reports no_history, and unseen services use the global rate only through their absence', () => {
    expect(forecastSlot(buildForecastTable([]), SLOT)).toMatchObject({ rate: null, source: 'no_history' });
    const f = forecastSlot(table, { service: 'syn-unseen', weekday: 2, hour: 11 });
    expect(f.source).toBe('parent');
    expect(f.rate).toBeGreaterThan(0);
  });
  it('validates the slot', () => {
    expect(() => forecastSlot(table, { service: 'x', weekday: 1, hour: 1 })).toThrow(/slot/);
    expect(() => forecastSlot(table, { service: 'syn-a', weekday: 9, hour: 1 })).toThrow(/slot/);
    expect(() => forecastSlot(table, null)).toThrow(/slot/);
  });
  it('a model blends within bounds and falls back on error', () => {
    const cfg = { ...DEFAULT_CONFIG, version: 'noshow-ml', ml: { enabled: true, weight: 0.3 } };
    const t = buildForecastTable(HISTORY, cfg);
    const base = forecastSlot(t, SLOT).rate;
    const blended = forecastSlot(t, SLOT, { model: { predict: () => 0.9 } });
    expect(blended.modelUsed).toBe(true);
    expect(blended.rate).toBeCloseTo(0.7 * base + 0.3 * 0.9, 5);
    expect(blended.high).toBeGreaterThan(forecastSlot(t, SLOT).high);
    for (const predict of [() => { throw new Error('x'); }, () => NaN, () => 2]) {
      const f = forecastSlot(t, SLOT, { model: { predict } });
      expect(f.rate).toBe(base);
      expect(f.fallback).toBe('model_error');
    }
    // disabled in config: model ignored
    expect(forecastSlot(table, SLOT, { model: { predict: () => 0.9 } }).modelUsed).toBe(false);
  });
  it('the model only receives the slot class', () => {
    const cfg = { ...DEFAULT_CONFIG, version: 'noshow-ml', ml: { enabled: true, weight: 0.3 } };
    let seen;
    forecastSlot(buildForecastTable(HISTORY, cfg), SLOT, { model: { predict: (x) => { seen = Object.keys(x).sort(); return 0.1; } } });
    expect(seen).toEqual(['hour', 'service', 'weekday']);
  });
  it('backtest beats or matches a pooled baseline on held-out synthetic weeks', () => {
    const train = buildSyntheticHistory(1, 10);
    const test = buildSyntheticHistory(2, 4);
    const r = backtest(train, test);
    expect(r.mae).not.toBeNull();
    expect(r.mae).toBeLessThanOrEqual(r.baselineMae);
    expect(r.improved).toBe(true);
    expect(backtest(train, []).mae).toBeNull();
  });
});

describe('published waitlist order', () => {
  it('orders by priority class, then join time, then ticket id', () => {
    const out = orderWaitlist([
      { ticket: 'tb', priorityClass: 'standard', joinedAt: 1 },
      { ticket: 'ta2', priorityClass: 'standard', joinedAt: 5 },
      { ticket: 'ta1', priorityClass: 'standard', joinedAt: 5 },
      { ticket: 'tu', priorityClass: 'urgent', joinedAt: 99 },
      { ticket: 'tp', priorityClass: 'priority', joinedAt: 50 },
    ]);
    expect(out.map((x) => x.ticket)).toEqual(['tu', 'tp', 'tb', 'ta1', 'ta2']);
    expect(out.map((x) => x.position)).toEqual([1, 2, 3, 4, 5]);
  });
  it('does not depend on input order and rejects bad entries', () => {
    const a = orderWaitlist(wl(10, 'standard'));
    expect(orderWaitlist([...wl(10, 'standard')].reverse())).toEqual(a);
    expect(() => orderWaitlist([{ ticket: 'x1', priorityClass: 'vip', joinedAt: 1 }])).toThrow(/published order/);
    expect(() => orderWaitlist([{ ticket: 'x1', priorityClass: 'standard', joinedAt: 1 }, { ticket: 'x1', priorityClass: 'standard', joinedAt: 2 }])).toThrow(/Duplicate/);
    expect(() => orderWaitlist([{ ticket: 'x1', priorityClass: 'standard', joinedAt: 1, noShowRisk: 0.9 }])).toThrow(/aggregate data only/);
    expect(() => orderWaitlist([{ ticket: 'x1', priorityClass: 'standard', joinedAt: 1, note: 'hi' }])).toThrow(/Unknown/);
    expect(() => orderWaitlist([{ ticket: '../x', priorityClass: 'standard', joinedAt: 1 }])).toThrow(/ticket/);
    expect(() => orderWaitlist([{ ticket: 'x1', priorityClass: 'standard', joinedAt: 'soon' }])).toThrow(/joinedAt/);
    expect(() => orderWaitlist('nope')).toThrow(NoShowError);
  });
  it('the forecast can never change the order', () => {
    const list = [...wl(6, 'standard'), ...wl(2, 'urgent', 5000)];
    const lowT = buildForecastTable(buildSyntheticHistory(3, 10));
    const highT = buildForecastTable(buildSyntheticHistory(3, 10).map((r) => ({ ...r, noShow: r.booked })));
    const a = planWaitlist(lowT, { slot: { ...SLOT, capacity: 10, booked: 10 }, waitlist: list });
    const b = planWaitlist(highT, { slot: { ...SLOT, capacity: 10, booked: 10 }, waitlist: list });
    expect(a.order).toEqual(b.order);
    expect(a.order.slice(0, 2).every((x) => x.priorityClass === 'urgent')).toBe(true);
  });
});

describe('binomial tail', () => {
  it('matches closed forms and bounds', () => {
    expect(binomialUpperTail(10, 0.5, 10)).toBe(0);
    expect(binomialUpperTail(10, 0, 3)).toBe(0);
    expect(binomialUpperTail(10, 1, 3)).toBe(1);
    expect(binomialUpperTail(1, 0.3, 0)).toBeCloseTo(0.3, 10);
    expect(binomialUpperTail(2, 0.5, 0)).toBeCloseTo(0.75, 10);
    expect(binomialUpperTail(4, 0.5, 2)).toBeCloseTo(5 / 16, 10);
    expect(binomialUpperTail(500, 0.9, 450)).toBeGreaterThan(0.4);
    expect(binomialUpperTail(500, 0.9, 450)).toBeLessThan(0.5);
  });
});

describe('waitlist plan', () => {
  const table = buildForecastTable(HISTORY);
  const full = { ...SLOT, capacity: 20, booked: 20 };

  it('free seats go to the front of the published order, with no forecast needed', () => {
    const plan = planWaitlist(buildForecastTable([]), { slot: { ...SLOT, capacity: 5, booked: 3 }, waitlist: wl(6) });
    expect(plan.free).toBe(2);
    expect(plan.directOffers.map((x) => x.ticket)).toEqual(['t-standard-0', 't-standard-1']);
    expect(plan.suggestedExtra).toBe(0);
    expect(plan.advisory).toBe(true);
  });
  it('suggests bounded extra offers only for a full slot with enough evidence', () => {
    const plan = planWaitlist(table, { slot: full, waitlist: wl(10) });
    expect(plan.directOffers).toHaveLength(0);
    expect(plan.suggestedExtra).toBeGreaterThanOrEqual(1);
    expect(plan.suggestedExtra).toBeLessThanOrEqual(2); // ceil(0.1 * 20)
    expect(plan.overflowRisk).toBeLessThanOrEqual(DEFAULT_CONFIG.maxOverflowRisk);
    expect(plan.extraOffers).toHaveLength(plan.suggestedExtra);
    expect(plan.extraOffers[0].ticket).toBe('t-standard-0');
  });
  it('extra offers never exceed the hard cap, the share cap or the number waiting', () => {
    const generous = buildForecastTable(HISTORY.map((r) => ({ ...r, noShow: Math.floor(r.booked * 0.9) })), { ...DEFAULT_CONFIG, version: 'x' });
    expect(planWaitlist(generous, { slot: { ...SLOT, capacity: 200, booked: 200 }, waitlist: wl(50) }).suggestedExtra).toBeLessThanOrEqual(3);
    expect(planWaitlist(generous, { slot: { ...SLOT, capacity: 10, booked: 10 }, waitlist: wl(50) }).suggestedExtra).toBeLessThanOrEqual(1);
    expect(planWaitlist(generous, { slot: { ...SLOT, capacity: 20, booked: 20 }, waitlist: wl(1) }).suggestedExtra).toBeLessThanOrEqual(1);
    expect(planWaitlist(generous, { slot: { ...SLOT, capacity: 20, booked: 20 }, waitlist: [] }).suggestedExtra).toBe(0);
  });
  it('a tighter risk limit never suggests more', () => {
    const tight = buildForecastTable(HISTORY, { ...DEFAULT_CONFIG, version: 't', maxOverflowRisk: 0.0001 });
    const loose = buildForecastTable(HISTORY, { ...DEFAULT_CONFIG, version: 'l', maxOverflowRisk: 0.5 });
    const a = planWaitlist(tight, { slot: full, waitlist: wl(10) }).suggestedExtra;
    const b = planWaitlist(loose, { slot: full, waitlist: wl(10) }).suggestedExtra;
    expect(a).toBeLessThanOrEqual(b);
  });
  it('no extra offers without a trusted cell, without history, or while the breaker is open', () => {
    const sparse = buildForecastTable([{ service: 'syn-licence', weekday: 1, hour: 10, booked: 5, noShow: 4 }, ...HISTORY]);
    const thin = planWaitlist(buildForecastTable([{ ...SLOT, booked: 500, noShow: 100 }, { ...SLOT, hour: 11, booked: 5, noShow: 5 }]), { slot: { ...full, hour: 11 }, waitlist: wl(5) });
    expect(thin.suggestedExtra).toBe(0);
    expect(thin.reasons.join(' ')).toMatch(/too little history/);
    expect(planWaitlist(buildForecastTable([]), { slot: full, waitlist: wl(5) }).reasons.join(' ')).toMatch(/no history/);
    expect(planWaitlist(sparse, { slot: full, waitlist: wl(5) }, { breakerOpen: true }).reasons.join(' ')).toMatch(/paused/);
    expect(planWaitlist(table, { slot: full, waitlist: wl(5) }, { breakerOpen: true }).suggestedExtra).toBe(0);
  });
  it('validates the slot and carries user-facing notes', () => {
    expect(() => planWaitlist(table, { slot: { ...SLOT, capacity: 0, booked: 0 }, waitlist: [] })).toThrow(/capacity/);
    expect(() => planWaitlist(table, { slot: { ...SLOT, capacity: 5, booked: 6 }, waitlist: [] })).toThrow(/booked/);
    expect(() => planWaitlist(table, null)).toThrow(NoShowError);
    expect(planWaitlist(table, { slot: full, waitlist: [] }).notes.join(' ')).toMatch(/declined without consequence/);
  });
  it('plan output has no per-person risk field', () => {
    const plan = planWaitlist(table, { slot: full, waitlist: wl(5) });
    expect(JSON.stringify(plan)).not.toMatch(/personRisk|likelihood|flag/i);
    [...plan.order, ...plan.extraOffers].forEach((o) => expect(Object.keys(o).sort()).toEqual(['joinedAt', 'position', 'priorityClass', 'ticket']));
  });
});

describe('fairness evaluation', () => {
  it('calibration by group flags a group the forecast misjudges', () => {
    const train = buildSyntheticHistory(4, 10);
    const t = buildForecastTable(train);
    const test = buildSyntheticHistory(5, 6);
    const same = calibrationByGroup(t, test, (r) => r.service);
    expect(same.groups).toHaveLength(2);
    expect(same.maxAbsGap).toBeLessThan(0.05);
    expect(same.flagForReview).toBe(false);
    const shifted = test.map((r) => (r.service === 'syn-records' ? { ...r, noShow: Math.min(r.booked, r.noShow + Math.ceil(r.booked * 0.3)) } : r));
    expect(calibrationByGroup(t, shifted, (r) => r.service).flagForReview).toBe(true);
  });
});

describe('desk: config, permissions, overrides, breaker, complaints, audit', () => {
  function makeDesk() {
    let t = Date.parse('2026-12-08T09:00:00Z');
    const d = createWaitlistDesk({ now: () => t, history: HISTORY });
    return d;
  }
  const slot = { ...SLOT, capacity: 20, booked: 20 };

  it('versions config with rollback and reasons; enforces roles', () => {
    const d = makeDesk();
    const c2 = { ...DEFAULT_CONFIG, version: 'noshow-2', maxExtraOffers: 1 };
    expect(() => d.registerConfig(sched, c2, 'scheduler is not an admin')).toThrow(/not allowed/);
    expect(() => d.registerConfig(admin, c2, 'short')).toThrow(/reason/);
    d.registerConfig(admin, c2, 'limit extra offers to one');
    expect(() => d.registerConfig(admin, c2, 'same version again here')).toThrow(/immutable/);
    expect(() => d.registerConfig(admin, { ...c2, version: 'noshow-3', maxOverflowRisk: 2 }, 'invalid risk value')).toThrow(/Invalid config/);
    d.activateConfig(admin, 'noshow-2', 'trial the stricter limit');
    expect(d.activeConfigVersion()).toBe('noshow-2');
    expect(d.plan(sched, { slot, waitlist: wl(10) }).configVersion).toBe('noshow-2');
    expect(d.plan(sched, { slot, waitlist: wl(10) }).suggestedExtra).toBeLessThanOrEqual(1);
    expect(d.rollbackConfig(admin, 'stricter limit was not needed')).toBe('noshow-1');
    expect(() => d.rollbackConfig(admin, 'nothing left to undo')).toThrow(/Nothing/);
    expect(() => d.activateConfig(admin, 'nope', 'unknown version here')).toThrow(/Unknown/);
    expect(can('citizen', 'plan:run')).toBe(false);
    expect(can('x', 'plan:run')).toBe(false);
    expect(() => d.plan({ id: 'c', role: 'citizen' }, { slot, waitlist: [] })).toThrow(/not allowed/);
  });
  it('staff can accept or reduce but never exceed the bounded suggestion', () => {
    const d = makeDesk();
    const plan = d.plan(sched, { slot, waitlist: wl(10) });
    expect(plan.suggestedExtra).toBeGreaterThan(0);
    expect(() => d.decide(sched, plan, plan.suggestedExtra + 1, 'want more than suggested')).toThrow(/bounded/);
    expect(() => d.decide(sched, plan, 0, 'short')).toThrow(/reason/);
    expect(d.decide(sched, plan, 0, 'queue is already long today').extraOffers).toEqual([]);
    expect(d.decide(sched, plan, plan.suggestedExtra, 'accepting the suggestion').extraOffers).toHaveLength(plan.suggestedExtra);
    const actions = d.exportAudit(auditor).map((e) => e.action);
    expect(actions).toContain('plan.reduce');
    expect(actions).toContain('plan.accept');
  });
  it('overflow records priority rebooking claims and trips the circuit breaker', () => {
    const d = makeDesk();
    expect(() => d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 7, displacedTickets: ['t1'] })).toThrow(/displaced/);
    expect(d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 5 }).overflow).toBe(false);
    d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 6, displacedTickets: ['t-a'] });
    d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 6, displacedTickets: ['t-b'] });
    expect(d.isBreakerOpen('syn-licence')).toBe(false);
    const last = d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 7, displacedTickets: ['t-c', 't-d'] });
    expect(last.breakerOpen).toBe(true);
    expect(d.rebookingClaims().map((c) => c.ticket)).toEqual(['t-a', 't-b', 't-c', 't-d']);
    expect(d.plan(sched, { slot, waitlist: wl(10) }).suggestedExtra).toBe(0);
    expect(() => d.resetBreaker(sched, 'syn-licence', 'scheduler cannot reset this')).toThrow(/not allowed/);
    d.resetBreaker(admin, 'syn-licence', 'cause fixed after review');
    expect(d.isBreakerOpen('syn-licence')).toBe(false);
    expect(d.plan(sched, { slot, waitlist: wl(10) }).suggestedExtra).toBeGreaterThan(0);
  });
  it('breaker window forgets old overflows', () => {
    const d = makeDesk();
    d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 6, displacedTickets: ['o1'] });
    d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 6, displacedTickets: ['o2'] });
    for (let i = 0; i < 20; i += 1) d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 4 });
    d.recordOutcome(sched, 'syn-licence', { capacity: 5, arrived: 6, displacedTickets: ['o3'] });
    expect(d.isBreakerOpen('syn-licence')).toBe(false);
  });
  it('complaints are filed by citizens and resolved by staff with a reason', () => {
    const d = makeDesk();
    const id = d.fileComplaint({ id: 'citizen-1', role: 'citizen' }, { service: 'syn-licence', text: 'I was turned away after an extra offer' });
    expect(() => d.fileComplaint({ id: 'c', role: 'citizen' }, { service: 'Bad Id', text: 'long enough text here' })).toThrow(/service/);
    expect(() => d.fileComplaint({ id: 'c', role: 'citizen' }, { service: 'syn-licence', text: 'short' })).toThrow(/Complaint text/);
    expect(() => d.fileComplaint(sched, { service: 'syn-licence', text: 'long enough text here' })).toThrow(/not allowed/);
    expect(() => d.resolveComplaint(sched, id, 'maybe', 'a valid reason is here')).toThrow(/Outcome/);
    d.resolveComplaint(sched, id, 'upheld', 'booking record confirms the claim');
    expect(() => d.resolveComplaint(sched, id, 'upheld', 'second attempt to close')).toThrow(/not open/);
    expect(JSON.stringify(d.exportAudit(auditor))).not.toContain('citizen-1');
  });
  it('audit chain detects tampering; aggregate export suppresses small counts', () => {
    const d = makeDesk();
    for (let i = 0; i < 6; i += 1) d.plan(sched, { slot, waitlist: wl(3) });
    d.registerConfig(admin, { ...DEFAULT_CONFIG, version: 'noshow-9' }, 'single registration');
    const rows = d.exportAudit(auditor);
    expect(d.verifyAuditChain(rows).ok).toBe(true);
    const edited = rows.map((r) => ({ ...r }));
    edited[2].detail = { ...edited[2].detail, suggestedExtra: 99 };
    expect(d.verifyAuditChain(edited)).toEqual({ ok: false, brokenAt: 3 });
    expect(d.verifyAuditChain([rows[0], rows[2]]).ok).toBe(false);
    const agg = d.exportAggregate(auditor, 5);
    expect(agg.find((r) => r.action === 'plan.run')).toEqual({ action: 'plan.run', count: 6, suppressed: false });
    expect(agg.find((r) => r.action === 'config.register').count).toBeNull();
    expect(() => d.exportAggregate(auditor, 1)).toThrow(/k/);
    expect(() => d.exportAudit(sched)).toThrow(/not allowed/);
  });
  it('loadHistory is audited and replaces the table', () => {
    const d = createWaitlistDesk({ now: () => 0 });
    d.loadHistory(admin, HISTORY);
    expect(d.plan(sched, { slot, waitlist: wl(10) }).forecast.source).toBe('cell');
    expect(() => d.loadHistory(sched, HISTORY)).toThrow(/not allowed/);
    expect(() => d.loadHistory(admin, [{ service: 'syn-a', weekday: 0, hour: 9, booked: 1, noShow: 0, phone: 'x' }])).toThrow(/aggregate/);
  });
});

describe('performance sanity', () => {
  it('builds a table from 50k rows and plans quickly', () => {
    const rows = [];
    for (let i = 0; i < 50000; i += 1) rows.push({ service: `syn-s${i % 20}`, weekday: i % 7, hour: 8 + (i % 10), booked: 20, noShow: i % 5 });
    const t0 = Date.now();
    const t = buildForecastTable(rows);
    const plan = planWaitlist(t, { slot: { service: 'syn-s1', weekday: 1, hour: 9, capacity: 200, booked: 200 }, waitlist: wl(500) });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(plan.order).toHaveLength(500);
  });
});
