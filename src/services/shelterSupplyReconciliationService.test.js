import { describe, expect, it } from 'vitest';
import {
  METRICS,
  ShelterReconError,
  SOURCE_TIERS,
  STATUS_MESSAGES,
  createShelterReconService,
  findForbiddenFields,
  hmacSha256Hex,
  missingLocaleKeys,
  sha256Hex,
  suppressSmall,
  verifyAuditChain,
  withinTolerance,
} from './shelterSupplyReconciliationService';
import { createHmac } from 'node:crypto';

// All fixtures are SYNTHETIC: made-up shelters, counts and reporters.
const NOW = Date.UTC(2026, 11, 8, 6, 0, 0);
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const SALT = 'synthetic-test-salt-0001';
const COORD = { id: 'coord-1', role: 'coordinator' };
const REVIEWER = { id: 'rev-1', role: 'reviewer' };
const REVIEWER_B = { id: 'rev-2', role: 'reviewer' };

function make(extra = {}) {
  let t = NOW;
  const clock = { advance: (ms) => { t += ms; }, now: () => t };
  const svc = createShelterReconService({ now: () => t, salt: SALT, assignments: { s1: ['mgr-1'], s2: ['mgr-2'], s3: ['mgr-3'] }, ...extra });
  svc.registerShelter({ id: 's1', label: 'Shelter One', zone: 'z1', wardCell: 'w1', capacity: 100 });
  svc.registerShelter({ id: 's2', label: 'Shelter Two', zone: 'z1', wardCell: 'w2', capacity: 100 });
  svc.registerShelter({ id: 's3', label: 'Shelter Three', zone: 'z2', wardCell: 'w3', capacity: 50, accessibleCapacity: 10 });
  return { svc, clock };
}

function rep(svc, shelterId, metric, value, minutesAgo = 5, role = 'shelter_manager', id = null, extra = {}) {
  const sid = id || { s1: 'mgr-1', s2: 'mgr-2', s3: 'mgr-3' }[shelterId];
  return svc.submitReport({ shelterId, metric, value, reportedAt: NOW - minutesAgo * MIN, source: { role, id: sid }, ...extra });
}

function fullyStocked(svc, id, occupancy = 40) {
  rep(svc, id, 'occupancy', occupancy);
  rep(svc, id, 'water_litres', 5000);
  rep(svc, id, 'food_meals', 2000);
  rep(svc, id, 'blankets', 200);
  rep(svc, id, 'medical_kits', 10);
  rep(svc, id, 'sanitary_kits', 50);
  rep(svc, id, 'volunteers_on_duty', 10);
  for (const m of ['power_status', 'water_service', 'sanitation_service', 'medical_desk']) rep(svc, id, m, 'up');
}

describe('crypto helpers (shared block)', () => {
  it('sha256 and hmac match node crypto', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hmacSha256Hex('k'.repeat(90), 'm')).toBe(createHmac('sha256', 'k'.repeat(90)).update('m').digest('hex'));
  });
});

describe('helpers', () => {
  it('withinTolerance uses the larger of absolute and relative bounds', () => {
    expect(withinTolerance(100, 110, 0.1, 2)).toBe(true);
    expect(withinTolerance(100, 112, 0.1, 2)).toBe(false);
    expect(withinTolerance(0, 2, 0.1, 2)).toBe(true);
    expect(withinTolerance(0, 3, 0.1, 2)).toBe(false);
  });

  it('suppressSmall hides counts between 1 and min-1 but not 0 or large values', () => {
    expect(suppressSmall(0, 5)).toBe(0);
    expect(suppressSmall(1, 5)).toBe('fewer than 5');
    expect(suppressSmall(4, 5)).toBe('fewer than 5');
    expect(suppressSmall(5, 5)).toBe(5);
    expect(suppressSmall(NaN, 5)).toBeNull();
  });
});

describe('registration and input safety', () => {
  it('validates shelters and rejects duplicates and bad capacity', () => {
    const { svc } = make();
    expect(() => svc.registerShelter({ id: 's1', zone: 'z', capacity: 5 })).toThrow(/already/);
    expect(() => svc.registerShelter({ id: 'bad id', zone: 'z', capacity: 5 })).toThrow(/opaque/);
    expect(() => svc.registerShelter({ id: 's9', zone: 'bad zone', capacity: 5 })).toThrow(/zone/);
    expect(() => svc.registerShelter({ id: 's9', zone: 'z', capacity: -1 })).toThrow(/capacity/);
    expect(() => svc.registerShelter({ id: 's9', zone: 'z', capacity: 5, accessibleCapacity: 9 })).toThrow(/accessibleCapacity/);
    expect(() => svc.dashboard()).not.toThrow();
    expect(() => svc.shelterStatus('s9')).toThrow(/No such shelter/);
  });

  it('rejects resident, personal and medical fields at any depth', () => {
    const { svc } = make();
    for (const bad of [{ residentName: 'x' }, { name: 'x' }, { phone: '1' }, { diagnosis: 'x' }, { meta: { residents: [] } }, { family: 1 }, { age: 4 }, { religion: 'x' }]) {
      expect(() => rep(svc, 's1', 'occupancy', 10, 5, 'shelter_manager', null, bad)).toThrow(ShelterReconError);
    }
    expect(findForbiddenFields({ a: { medicalRecord: 1 } })).toEqual(['a.medicalRecord']);
  });

  it('validates metric, value, time, role, ids, notes', () => {
    const { svc } = make();
    expect(() => rep(svc, 's1', 'nope', 1)).toThrow(/metric/);
    expect(() => rep(svc, 's1', 'occupancy', -1)).toThrow(/non-negative/);
    expect(() => rep(svc, 's1', 'occupancy', 1.5)).toThrow(/whole/);
    expect(() => rep(svc, 's1', 'occupancy', '5')).toThrow(/number/);
    expect(() => rep(svc, 's1', 'occupancy', NaN)).toThrow(/number/);
    expect(() => rep(svc, 's1', 'water_litres', 12.5)).not.toThrow();
    expect(() => rep(svc, 's1', 'power_status', 'maybe')).toThrow(/one of/);
    expect(() => svc.submitReport({ shelterId: 's1', metric: 'occupancy', value: 1, reportedAt: 'x', source: { role: 'volunteer', id: 'v1' } })).toThrow(/valid time/);
    expect(() => rep(svc, 's1', 'occupancy', 1, 5, 'wizard', 'v1')).toThrow(/source role/);
    expect(() => rep(svc, 's1', 'occupancy', 1, 5, 'volunteer', 'bad id')).toThrow(/opaque/);
    expect(() => rep(svc, 's9', 'occupancy', 1)).toThrow(/No such shelter/);
    expect(() => rep(svc, 's1', 'occupancy', 1, 5, 'volunteer', 'v1', { note: '<b>x</b>' })).toThrow(/markup/);
    expect(() => rep(svc, 's1', 'occupancy', 1, 5, 'volunteer', 'v1', { note: 'call 98765 43210' })).toThrow(/phone|identity/);
    expect(() => rep(svc, 's1', 'occupancy', 1, 5, 'volunteer', 'v1', { note: 'x'.repeat(201) })).toThrow(/longer/);
    expect(() => svc.submitReport(null)).toThrow(ShelterReconError);
    expect(() => createShelterReconService({ salt: 'x' }).registerShelter({ id: 'a', zone: 'z', capacity: 1 })).toThrow(/salt/);
  });

  it('a shelter manager may only report for an assigned shelter; roles must match the actor', () => {
    const { svc } = make();
    expect(() => rep(svc, 's1', 'occupancy', 10, 5, 'shelter_manager', 'mgr-2')).toThrow(/not assigned/);
    expect(() => svc.submitReport({ shelterId: 's1', metric: 'occupancy', value: 3, reportedAt: NOW, source: { role: 'shelter_manager', id: 'mgr-1' } }, { role: 'volunteer' })).toThrow(/match/);
    expect(rep(svc, 's1', 'occupancy', 10, 5, 'volunteer', 'vol-9').duplicate).toBe(false);
  });

  it('stores only a pseudonymous reporter token, never the raw id', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 10, 5, 'volunteer', 'volunteer-secret-id');
    const text = JSON.stringify(svc.getReports()) + JSON.stringify(svc.getAudit());
    expect(text).not.toContain('volunteer-secret-id');
    expect(svc.getReports().at(-1).source.reporter).toMatch(/^rt-[0-9a-f]{10}$/);
  });
});

describe('provenance, duplicates and timestamps', () => {
  it('keeps reported and received times and never edits reports', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 10, 30);
    const r = svc.getReports().at(-1);
    expect(r.reportedAt).toBe(new Date(NOW - 30 * MIN).toISOString());
    expect(r.receivedAt).toBe(new Date(NOW).toISOString());
    expect(r.source).toMatchObject({ tier: 'shelter_manager', rank: SOURCE_TIERS.shelter_manager });
  });

  it('drops an identical report from the same reporter in the same window and honours opId', () => {
    const { svc } = make();
    const a = rep(svc, 's1', 'occupancy', 10, 5);
    const b = rep(svc, 's1', 'occupancy', 10, 4);
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    const c = rep(svc, 's1', 'occupancy', 11, 4, 'shelter_manager', null, { opId: 'op-1' });
    const d = rep(svc, 's1', 'occupancy', 12, 3, 'shelter_manager', null, { opId: 'op-1' });
    expect(d).toMatchObject({ duplicate: true, id: c.id });
    expect(() => rep(svc, 's1', 'occupancy', 9, 3, 'shelter_manager', null, { opId: 'bad id' })).toThrow(/opId/);
  });

  it('keeps future-dated reports in the ledger but excludes them from reconciliation', () => {
    const { svc } = make();
    const out = rep(svc, 's1', 'occupancy', 77, -30);
    expect(out.problems).toEqual(['future_timestamp']);
    expect(svc.reconcile('s1', 'occupancy').status).toBe('no_data');
    const skew = rep(svc, 's1', 'occupancy', 20, -4); // inside the 5 minute skew allowance
    expect(skew.problems).toEqual([]);
    expect(svc.reconcile('s1', 'occupancy').value).toBe(20);
  });
});

describe('reconciliation rules', () => {
  it('no data, single source, confirmed, conflict and stale statuses', () => {
    const { svc } = make();
    expect(svc.reconcile('s1', 'occupancy')).toMatchObject({ status: 'no_data', value: null, confidence: 0 });
    rep(svc, 's1', 'occupancy', 40, 10);
    expect(svc.reconcile('s1', 'occupancy')).toMatchObject({ status: 'single_source', value: 40 });
    rep(svc, 's1', 'occupancy', 41, 8, 'volunteer', 'v1');
    const confirmed = svc.reconcile('s1', 'occupancy');
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.explanation).toMatch(/1 other independent/);
    rep(svc, 's1', 'occupancy', 90, 7, 'volunteer', 'v2');
    const conflict = svc.reconcile('s1', 'occupancy');
    expect(conflict.status).toBe('conflict');
    expect(conflict.value).toBe(40);
    expect(conflict.conflictingValues[0]).toMatchObject({ value: 90, tier: 'volunteer' });
    const stale = svc.reconcile('s1', 'occupancy', NOW + 7 * HOUR);
    expect(stale.status).toBe('stale');
    expect(stale.confidence).toBeLessThan(0.2);
    expect(stale.explanation).toMatch(/field validation/);
  });

  it('freshness boundary: exactly at the limit is still fresh, one minute later is stale', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 40, 0);
    expect(svc.reconcile('s1', 'occupancy', NOW + 360 * MIN).status).toBe('single_source');
    expect(svc.reconcile('s1', 'occupancy', NOW + 361 * MIN).status).toBe('stale');
  });

  it('higher tier wins and a validator resolves a conflict', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 40, 20, 'volunteer', 'v1');
    rep(svc, 's1', 'occupancy', 70, 10, 'shelter_manager');
    expect(svc.reconcile('s1', 'occupancy')).toMatchObject({ value: 70, status: 'conflict' });
    rep(svc, 's1', 'occupancy', 55, 1, 'validator', 'val-1');
    const r = svc.reconcile('s1', 'occupancy');
    expect(r).toMatchObject({ value: 55, status: 'single_source' });
    expect(r.confidence).toBeGreaterThan(0.8);
  });

  it('a public tip alone is low confidence and cannot overrule a manager', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 40, 20);
    rep(svc, 's1', 'occupancy', 5, 1, 'public_tip', 'tip-1');
    expect(svc.reconcile('s1', 'occupancy').value).toBe(40);
    rep(svc, 's2', 'occupancy', 12, 1, 'public_tip', 'tip-2');
    expect(svc.reconcile('s2', 'occupancy').confidence).toBeLessThan(0.4);
  });

  it('confidence stays in range, drops with age, rises with corroboration and is deterministic', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 40, 5);
    const a = svc.reconcile('s1', 'occupancy').confidence;
    rep(svc, 's1', 'occupancy', 40, 4, 'volunteer', 'v1');
    const b = svc.reconcile('s1', 'occupancy').confidence;
    expect(b).toBeGreaterThan(a);
    expect(svc.reconcile('s1', 'occupancy', NOW + 300 * MIN).confidence).toBeLessThan(b);
    expect(svc.reconcile('s1', 'occupancy')).toEqual(svc.reconcile('s1', 'occupancy'));
    for (const c of [a, b]) { expect(c).toBeGreaterThan(0); expect(c).toBeLessThanOrEqual(1); }
  });

  it('enum metrics need exact agreement', () => {
    const { svc } = make();
    rep(svc, 's1', 'power_status', 'up', 10);
    rep(svc, 's1', 'power_status', 'down', 5, 'volunteer', 'v1');
    expect(svc.reconcile('s1', 'power_status').status).toBe('conflict');
    expect(() => svc.reconcile('s1', 'zzz')).toThrow(/metric/);
  });
});

describe('rules and flags', () => {
  const rules = (svc) => svc.listFlags().filter((f) => f.active).map((f) => `${f.rule}:${f.metric}:${f.severity}`);

  it('a healthy, fresh shelter raises no flags', () => {
    const { svc } = make();
    fullyStocked(svc, 's1');
    svc.evaluate();
    expect(rules(svc).filter((r) => r.includes('s1')).concat(svc.listFlags().filter((f) => f.shelterId === 's1' && f.active).map((f) => f.rule))).toEqual([]);
  });

  it('flags over-capacity at warning and critical thresholds', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 100);
    svc.evaluate();
    expect(svc.listFlags().some((f) => f.shelterId === 's1' && f.rule === 'over_capacity')).toBe(false);
    const { svc: s2 } = make();
    fullyStocked(s2, 's1', 105);
    s2.evaluate();
    expect(s2.listFlags().find((f) => f.rule === 'over_capacity' && f.shelterId === 's1').severity).toBe('warning');
    const { svc: s3 } = make();
    fullyStocked(s3, 's1', 120);
    s3.evaluate();
    expect(s3.listFlags().find((f) => f.rule === 'over_capacity' && f.shelterId === 's1').severity).toBe('critical');
  });

  it('flags shortage by days of cover with warning and critical boundaries', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 40);
    rep(svc, 's1', 'water_litres', 40 * 15 * 1.5, 1, 'validator', 'val-1'); // 1.5 days
    svc.evaluate();
    expect(svc.listFlags().find((f) => f.rule === 'shortage' && f.metric === 'water_litres' && f.shelterId === 's1').severity).toBe('warning');
    const { svc: b } = make();
    fullyStocked(b, 's1', 40);
    rep(b, 's1', 'water_litres', 40 * 15 * 0.5, 1, 'validator', 'val-1'); // 0.5 days
    b.evaluate();
    expect(b.listFlags().find((f) => f.rule === 'shortage' && f.metric === 'water_litres' && f.shelterId === 's1').severity).toBe('critical');
    const { svc: c } = make();
    fullyStocked(c, 's1', 40);
    rep(c, 's1', 'water_litres', 40 * 15 * 2, 1, 'validator', 'val-1'); // exactly 2 days: no flag
    c.evaluate();
    expect(c.listFlags().some((f) => f.rule === 'shortage' && f.metric === 'water_litres' && f.shelterId === 's1')).toBe(false);
  });

  it('flags blanket shortage, service down, volunteer gap, and zero occupancy does not divide by zero', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 40);
    rep(svc, 's1', 'blankets', 10, 1, 'validator', 'val-1');
    rep(svc, 's1', 'power_status', 'down', 1, 'validator', 'val-1');
    rep(svc, 's1', 'volunteers_on_duty', 0, 1, 'validator', 'val-1');
    svc.evaluate();
    const r = rules(svc);
    expect(r).toContain('shortage:blankets:warning');
    expect(r).toContain('service_down:power_status:critical');
    expect(r).toContain('volunteer_gap:volunteers_on_duty:warning');
    const { svc: z } = make();
    fullyStocked(z, 's1', 0);
    expect(() => z.evaluate()).not.toThrow();
    expect(z.listFlags().some((f) => f.rule === 'shortage' && f.shelterId === 's1')).toBe(false);
  });

  it('flags stale and missing reports, and an implausible occupancy jump', () => {
    const { svc, clock } = make();
    rep(svc, 's3', 'occupancy', 10, 30);
    rep(svc, 's3', 'occupancy', 40, 5, 'volunteer', 'v1');
    svc.evaluate();
    expect(svc.listFlags().some((f) => f.rule === 'implausible_jump' && f.shelterId === 's3')).toBe(true);
    expect(svc.listFlags().some((f) => f.rule === 'no_report' && f.metric === 'water_litres' && f.shelterId === 's3')).toBe(true);
    clock.advance(8 * HOUR);
    svc.evaluate();
    expect(svc.listFlags().some((f) => f.rule === 'stale_report' && f.metric === 'occupancy' && f.shelterId === 's3' && f.active)).toBe(true);
  });

  it('stale occupancy suppresses derived shortage and over-capacity flags instead of guessing', () => {
    const { svc, clock } = make();
    fullyStocked(svc, 's1', 300);
    clock.advance(7 * HOUR);
    svc.evaluate();
    expect(svc.listFlags().some((f) => ['over_capacity', 'shortage'].includes(f.rule) && f.shelterId === 's1' && f.active)).toBe(false);
  });

  it('evaluate is idempotent, tracks conditions clearing, and flags stay advisory', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 120);
    const first = svc.evaluate();
    expect(first.raised.length).toBeGreaterThan(0);
    expect(svc.evaluate().raised).toEqual([]);
    rep(svc, 's1', 'occupancy', 60, 0, 'validator', 'val-1');
    svc.evaluate();
    const f = svc.listFlags().find((x) => x.rule === 'over_capacity' && x.shelterId === 's1');
    expect(f.active).toBe(false);
    expect(f.advisory).toBe(true);
    expect(f.clearedAt).toBeDefined();
  });
});

describe('field validation, disputes and human control', () => {
  function withShortage() {
    const ctx = make();
    fullyStocked(ctx.svc, 's1', 40);
    rep(ctx.svc, 's1', 'water_litres', 100, 1, 'volunteer', 'v1'); // low from a volunteer, manager says 5000: conflict
    ctx.svc.evaluate();
    return ctx;
  }

  it('opens a validation task for a conflict and only a coordinator or reviewer can assign it', () => {
    const { svc } = withShortage();
    const task = svc.listTasks().find((t) => t.metric === 'water_litres');
    expect(task).toBeDefined();
    expect(() => svc.assignTask(task.id, 'val-1', { role: 'volunteer', id: 'x' })).toThrow(/coordinator/);
    expect(() => svc.assignTask('nope', 'val-1', COORD)).toThrow(/No such task/);
    expect(() => svc.assignTask(task.id, 'bad id', COORD)).toThrow(/short id/);
    expect(svc.assignTask(task.id, 'val-1', COORD).state).toBe('assigned');
  });

  it('only the assigned validator can complete; the result is a top-tier report that re-evaluates the flag', () => {
    const { svc } = withShortage();
    const task = svc.listTasks().find((t) => t.metric === 'water_litres');
    expect(() => svc.completeTask(task.id, { value: 5000 }, { id: 'val-1' })).toThrow(/assigned first/);
    svc.assignTask(task.id, 'val-1', COORD);
    expect(() => svc.completeTask(task.id, { value: 5000 }, { id: 'val-2' })).toThrow(/assigned validator/);
    const done = svc.completeTask(task.id, { value: 5000, note: 'Counted on site.' }, { id: 'val-1' });
    expect(done.state).toBe('validated');
    expect(svc.reconcile('s1', 'water_litres')).toMatchObject({ value: 5000, status: 'confirmed' });
    expect(svc.listFlags().find((f) => f.rule === 'conflicting_reports' && f.metric === 'water_litres').active).toBe(false);
    expect(() => svc.completeTask(task.id, { value: 1 }, { id: 'val-1' })).toThrow(/assigned first/);
  });

  it('dismissing needs a reviewer and a reason; overdue tasks are listed, never auto-closed', () => {
    const { svc, clock } = withShortage();
    const task = svc.listTasks().find((t) => t.metric === 'water_litres');
    expect(() => svc.dismissTask(task.id, 'ok', COORD)).toThrow(/reviewer/);
    expect(() => svc.dismissTask(task.id, '', REVIEWER)).toThrow(/reason/);
    expect(svc.overdueTasks()).toEqual([]);
    clock.advance(121 * MIN);
    expect(svc.overdueTasks().length).toBeGreaterThan(0);
    expect(svc.listTasks().find((t) => t.id === task.id).state).toBe('open');
    expect(svc.dismissTask(task.id, 'Resolved by phone call with the shelter.', REVIEWER).state).toBe('dismissed');
  });

  it('disputes: only assigned managers or coordinators file; a different reviewer decides; upheld flags still need validation', () => {
    const { svc } = withShortage();
    const flag = svc.listFlags().find((f) => f.rule === 'conflicting_reports');
    expect(() => svc.fileDispute(flag.id, { reason: 'wrong' }, { id: 'mgr-2', role: 'shelter_manager' })).toThrow(/Not assigned/);
    expect(() => svc.fileDispute(flag.id, { reason: 'wrong' }, { id: 'v1', role: 'volunteer' })).toThrow(/Only the shelter/);
    expect(() => svc.fileDispute('nope', { reason: 'x' }, COORD)).toThrow(/No such flag/);
    expect(() => svc.fileDispute(flag.id, { reason: '' }, { id: 'mgr-1', role: 'shelter_manager' })).toThrow(/reason/);
    const d = svc.fileDispute(flag.id, { reason: 'The volunteer counted the wrong store room.' }, { id: 'mgr-1', role: 'shelter_manager' });
    expect(() => svc.decideDispute(d.id, { upheld: true }, COORD)).toThrow(/reviewer/);
    const same = svc.fileDispute(flag.id, { reason: 'Second dispute from a reviewer-coordinator.' }, { id: 'rev-1', role: 'coordinator' });
    expect(() => svc.decideDispute(same.id, { upheld: true }, REVIEWER)).toThrow(/their own/);
    const out = svc.decideDispute(d.id, { upheld: true, note: 'Plausible.' }, REVIEWER_B);
    expect(out.state).toBe('upheld');
    const after = svc.listFlags().find((f) => f.id === flag.id);
    expect(after.disputeUpheld).toBe(true);
    expect(after.active).toBe(true);
    expect(() => svc.decideDispute(d.id, { upheld: false }, REVIEWER_B)).toThrow(/open dispute/);
  });

  it('suggestions are advisory, same-zone, quantity-limited, and need human approval', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 40);
    fullyStocked(svc, 's2', 40);
    fullyStocked(svc, 's3', 40);
    rep(svc, 's1', 'food_meals', 100, 1, 'validator', 'val-1'); // short
    rep(svc, 's2', 'food_meals', 20000, 1, 'validator', 'val-1'); // surplus, same zone
    rep(svc, 's3', 'food_meals', 90000, 1, 'validator', 'val-1'); // surplus, other zone
    const s = svc.suggestRedistribution();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ metric: 'food_meals', from: 's2', to: 's1', advisory: true, needsHumanApproval: true });
    expect(s[0].quantity).toBeGreaterThan(0);
    expect(s[0].quantity).toBeLessThanOrEqual(40 * 3 * 2 - 100);
    expect(s[0].confidence).toBeLessThanOrEqual(1);
  });
});

describe('dashboard and public status', () => {
  it('builds a deterministic dashboard with zones, flags, feed state and a note on advisory use', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 120);
    fullyStocked(svc, 's2', 40);
    svc.evaluate();
    const a = svc.dashboard();
    expect(JSON.stringify(a)).toBe(JSON.stringify(svc.dashboard()));
    expect(a.zones.map((z) => z.zone)).toEqual(['z1', 'z2']);
    expect(a.zones[0]).toMatchObject({ shelters: 2, capacity: 200, occupancy: 160, criticalFlags: expect.any(Number) });
    expect(a.zones[1].unknownOccupancy).toBe(1);
    expect(a.note).toMatch(/advisory/);
    expect(a.shelters).toHaveLength(3);
    expect(Object.keys(METRICS).every((m) => a.shelters[0].metrics[m])).toBe(true);
    expect(JSON.stringify(a)).not.toMatch(/mgr-1|"v1"|rt-/);
  });

  it('public status gives a band, suppresses small counts, shows staleness and non-digital options', () => {
    const { svc, clock } = make();
    rep(svc, 's1', 'occupancy', 3);
    rep(svc, 's2', 'occupancy', 85);
    rep(svc, 's3', 'occupancy', 50);
    expect(svc.publicStatus('s1')).toMatchObject({ band: 'has_space', peopleSheltered: 'fewer than 5' });
    expect(svc.publicStatus('s2')).toMatchObject({ band: 'nearly_full', peopleSheltered: 85 });
    expect(svc.publicStatus('s3').band).toBe('full');
    clock.advance(7 * HOUR);
    const stale = svc.publicStatus('s2');
    expect(stale).toMatchObject({ band: 'unknown', peopleSheltered: null, mayBeOutOfDate: true });
    expect(stale.nonDigitalOptions.map((o) => o.channel)).toEqual(['phone', 'counter', 'in_person']);
    expect(stale.nonDigitalOptions[2].text).toMatch(/will not turn anyone away/);
    for (const c of stale.citations) expect(c).toMatchObject({ url: null, status: 'unverified-placeholder', lastVerified: '2026-12-08' });
    expect(svc.publicStatus('s1', 'x-pseudo').headline).toMatch(/^\[!!/);
    expect(svc.publicStatus('s1', 'fr').language).toBe('en');
    expect(JSON.stringify(svc.publicStatus('s1'))).not.toMatch(/mgr-|rt-/);
  });

  it('band boundaries: 79 percent has space, 80 nearly full, 100 full', () => {
    const { svc } = make();
    rep(svc, 's1', 'occupancy', 79);
    rep(svc, 's2', 'occupancy', 80);
    rep(svc, 's3', 'occupancy', 50);
    expect(svc.publicStatus('s1').band).toBe('has_space');
    expect(svc.publicStatus('s2').band).toBe('nearly_full');
    expect(svc.publicStatus('s3').band).toBe('full');
  });

  it('locale catalogues are complete and text is short ASCII', () => {
    expect(missingLocaleKeys(STATUS_MESSAGES.en)).toEqual([]);
    expect(missingLocaleKeys(STATUS_MESSAGES['x-pseudo'])).toEqual([]);
    expect(missingLocaleKeys({ full: ['a', 'b'] })).toHaveLength(3);
    for (const [h, n] of Object.values(STATUS_MESSAGES.en)) {
      expect(h.length).toBeLessThanOrEqual(40);
      expect(n.length).toBeLessThanOrEqual(120);
      expect(/^[\x20-\x7e]+$/.test(h + n)).toBe(true);
    }
  });
});

describe('offline, external feed failures and notifications', () => {
  it('ingests a batch, reports bad items by index, and is idempotent by opId', () => {
    const { svc } = make();
    const items = [
      { shelterId: 's1', metric: 'occupancy', value: 20, reportedAt: NOW - 3 * HOUR, source: { role: 'volunteer', id: 'v1' }, opId: 'b-1' },
      { shelterId: 's1', metric: 'occupancy', value: -4, reportedAt: NOW, source: { role: 'volunteer', id: 'v1' } },
      { shelterId: 's9', metric: 'occupancy', value: 4, reportedAt: NOW, source: { role: 'volunteer', id: 'v1' } },
      { shelterId: 's1', metric: 'occupancy', value: 20, reportedAt: NOW - 3 * HOUR, source: { role: 'volunteer', id: 'v1' }, opId: 'b-1' },
    ];
    const res = svc.ingestBatch(items);
    expect(res.map((r) => r.status)).toEqual(['applied', 'rejected', 'rejected', 'duplicate']);
    expect(res[1].code).toBe('invalid_value');
    expect(svc.getReports().filter((r) => r.channel === 'offline_batch')).toHaveLength(1);
    expect(() => svc.ingestBatch('x')).toThrow(/list/);
    expect(() => svc.ingestBatch(new Array(501).fill({}))).toThrow(/At most/);
  });

  it('an old offline report is kept with its original time and reconciled as stale if needed', () => {
    const { svc } = make();
    svc.ingestBatch([{ shelterId: 's1', metric: 'occupancy', value: 20, reportedAt: NOW - 10 * HOUR, source: { role: 'volunteer', id: 'v1' } }]);
    expect(svc.reconcile('s1', 'occupancy').status).toBe('stale');
  });

  it('a failing official feed degrades the dashboard but never breaks it; recovery clears the flag', async () => {
    let fail = true;
    const { svc } = make({ fetchOfficialFeed: async () => { if (fail) throw new Error('feed 503'); return [{ shelterId: 's1', metric: 'occupancy', value: 33, reportedAt: NOW - MIN }]; } });
    expect((await svc.syncOfficialFeed()).ok).toBe(false);
    expect(svc.dashboard().feed).toMatchObject({ degraded: true, lastError: 'feed 503' });
    expect(svc.dashboard().shelters).toHaveLength(3);
    fail = false;
    const ok = await svc.syncOfficialFeed();
    expect(ok).toMatchObject({ ok: true, applied: 1 });
    expect(svc.dashboard().feed.degraded).toBe(false);
    expect(svc.reconcile('s1', 'occupancy')).toMatchObject({ value: 33 });
    expect(svc.getReports().at(-1).source.tier).toBe('official_system');
  });

  it('without a configured feed the engine says so instead of failing', async () => {
    const { svc } = make();
    expect(await svc.syncOfficialFeed()).toMatchObject({ ok: false, error: 'no_feed_configured' });
  });

  it('notifications carry ids and severity only, retry after an outage and give up after 5 tries', async () => {
    let down = true;
    const sent = [];
    const { svc } = make({ notify: async (m) => { if (down) throw new Error('503'); sent.push(m); } });
    fullyStocked(svc, 's1', 120);
    svc.evaluate();
    expect((await svc.flushNotifications()).failed).toBeGreaterThan(0);
    down = false;
    expect((await svc.flushNotifications()).failed).toBe(0);
    expect(Object.keys(sent[0]).sort()).toEqual(['flagId', 'kind', 'severity', 'shelterId']);
    const { svc: s2 } = make();
    fullyStocked(s2, 's1', 120);
    s2.evaluate();
    for (let i = 0; i < 6; i += 1) await s2.flushNotifications();
    expect(s2.outboxSnapshot().every((n) => n.status === 'gave_up_use_phone_tree')).toBe(true);
  });
});

describe('audit and retention', () => {
  it('chains every action and detects tampering', () => {
    const { svc } = make();
    fullyStocked(svc, 's1', 120);
    svc.evaluate();
    expect(svc.verifyAudit()).toEqual({ ok: true, brokenAt: -1 });
    const forged = svc.getAudit();
    forged[2].shelterId = 'sX';
    expect(verifyAuditChain({ audit: forged })).toEqual({ ok: false, brokenAt: 2 });
    expect(verifyAuditChain({ audit: svc.getAudit().slice(1) }).ok).toBe(false);
  });

  it('purges reporter tokens and notes from old reports but keeps values and the chain valid', () => {
    const { svc, clock } = make({ config: { retentionDaysAfterClose: 10 } });
    rep(svc, 's1', 'occupancy', 20, 5, 'volunteer', 'v1', { note: 'counted at the gate' });
    expect(svc.purgeOldReports()).toBe(0);
    clock.advance(11 * DAY);
    expect(svc.purgeOldReports()).toBeGreaterThan(0);
    const r = svc.getReports().find((x) => x.metric === 'occupancy');
    expect(r.source.reporter).toBeNull();
    expect(r.note).toBe('');
    expect(r.value).toBe(20);
    expect(svc.verifyAudit().ok).toBe(true);
    expect(svc.purgeOldReports()).toBe(0);
  });
});
