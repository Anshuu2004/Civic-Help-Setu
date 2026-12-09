// Tests for the ward resource-allocation optimizer (#2769). All data is SYNTHETIC and seeded.
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_RULES,
  FACTOR_NAMES,
  SCHEMA_VERSION,
  OPTIMIZER_VERSION,
  validateRules,
  validateDemandRecord,
  validateCrewTypes,
  normalizeDemand,
  scoreCell,
  allocateUnits,
  buildPlan,
  explainCell,
  can,
  createAuditLog,
  applyOverride,
  approvePlan,
  submitCorrection,
  resolveCorrection,
  applyAcceptedCorrections,
  projectForRole,
  exportPlanCsv,
  planTableRows,
  buildPlanWithFallback,
  buildPlanFromSource,
  generateSyntheticDemand,
} from './wardResourceAllocationService.js';

const ASOF = '2026-12-08T00:00:00Z';
const demand = generateSyntheticDemand({ wards: 6 });
const crews = [{ id: 'san_crew', category: 'sanitation', ticketsPerCrewPerWeek: 12, available: 10 }];

function plan(extra = {}) {
  return buildPlan({ demand, crewTypes: crews, asOf: ASOF, ...extra });
}

describe('rules', () => {
  it('publishes weights that sum to 1 and covers every factor', () => {
    expect(FACTOR_NAMES).toHaveLength(6);
    expect(Object.values(DEFAULT_RULES.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(validateRules().ok).toBe(true);
  });
  it('rejects bad weights and limits', () => {
    expect(validateRules({ weights: { overdue: 0.9 } }).errors).toContain('weights_must_sum_to_1');
    expect(validateRules({ weights: { overdue: -1 } }).errors).toContain('invalid_weight:overdue');
    expect(validateRules({ weights: { mystery: 0 } }).errors).toContain('unknown_weight:mystery');
    expect(validateRules({ maxWardShare: 0 }).errors).toContain('invalid_max_ward_share');
    expect(validateRules({ maxWardShare: 1.5 }).errors).toContain('invalid_max_ward_share');
    expect(validateRules({ priorityFloor: 2 }).errors).toContain('invalid_priority_floor');
    expect(() => plan({ rules: { weights: { overdue: 0.9 } } })).toThrow(/invalid_rules/);
  });
  it('accepts a custom set of weights', () => {
    const w = { overdue: 1, severity: 0, sensitive_sites: 0, age: 0, forecast_pressure: 0, equity_gap: 0 };
    expect(validateRules({ weights: w }).ok).toBe(true);
  });
});

describe('demand validation', () => {
  const ok = demand[0];
  it('accepts a valid row', () => {
    expect(validateDemandRecord(ok).ok).toBe(true);
  });
  it('rejects personal and unknown fields', () => {
    const r = validateDemandRecord({ ...ok, complainantPhone: '1', householdId: 'h', extra: 1 });
    expect(r.errors).toContain('forbidden_personal_field:complainantPhone');
    expect(r.errors).toContain('forbidden_personal_field:householdId');
    expect(r.errors).toContain('unknown_field:extra');
  });
  it.each([
    [{ wardId: 'a b' }, 'invalid_ward_id'],
    [{ category: 'x' }, 'invalid_category'],
    [{ openTickets: -1 }, 'invalid_open_tickets'],
    [{ openTickets: 1.5 }, 'invalid_open_tickets'],
    [{ overdueTickets: 10000 }, 'overdue_exceeds_open'],
    [{ highSeverityTickets: 10000 }, 'severity_exceeds_open'],
    [{ medianAgeDays: 99999 }, 'invalid_median_age'],
    [{ sensitiveSiteCount: -2 }, 'invalid_sensitive_site_count'],
    [{ forecastNewTickets: 'many' }, 'invalid_forecast'],
    [{ prevCoverageRatio: 1.2 }, 'invalid_prev_coverage'],
    [{ prevCoverageRatio: NaN }, 'invalid_prev_coverage'],
    [{ sourceId: '' }, 'invalid_source_id'],
    [{ sourceTimestamp: 'soon' }, 'invalid_source_timestamp'],
  ])('rejects %j', (patch, reason) => {
    expect(validateDemandRecord({ ...ok, ...patch }).errors).toContain(reason);
  });
  it('rejects non objects', () => {
    expect(validateDemandRecord(null).ok).toBe(false);
    expect(validateDemandRecord([]).ok).toBe(false);
  });
  it('validates crew types', () => {
    expect(validateCrewTypes(crews).ok).toBe(true);
    expect(validateCrewTypes([]).ok).toBe(false);
    expect(validateCrewTypes([{ ...crews[0], ticketsPerCrewPerWeek: 0 }]).errors).toContain('crew_0:invalid_capacity');
    expect(validateCrewTypes([{ ...crews[0], available: -1 }]).errors).toContain('crew_0:invalid_available');
    expect(validateCrewTypes([crews[0], { ...crews[0], id: 'other' }]).errors).toContain('crew_1:category_already_served');
    expect(validateCrewTypes([crews[0], { ...crews[0], category: 'drainage' }]).errors).toContain('crew_1:duplicate_id');
    expect(validateCrewTypes([{ ...crews[0], requiresEquipment: { type: 'x', perCrew: 0 } }]).errors).toContain('crew_0:invalid_equipment_requirement');
    expect(validateCrewTypes([null]).errors).toContain('crew_0:not_object');
  });
  it('de-duplicates identical rows, rejects conflicts and guards size', () => {
    const out = normalizeDemand([ok, { ...ok }, { ...ok, openTickets: ok.openTickets + 1 }]);
    expect(out.accepted).toHaveLength(1);
    expect(out.duplicatesDropped).toBe(1);
    expect(out.rejected[0].reasons).toEqual(['conflicting_duplicate']);
    expect(() => normalizeDemand('x')).toThrow('records_must_be_array');
    expect(() => normalizeDemand([ok, ok, ok], { maxCells: 2 })).toThrow('too_many_records');
  });
});

describe('scoring is transparent', () => {
  const rec = { ...demand[0], openTickets: 100, overdueTickets: 50, highSeverityTickets: 20, medianAgeDays: 15, sensitiveSiteCount: 2, forecastNewTickets: 10, prevCoverageRatio: 0.5 };
  it('returns each factor value, weight and contribution that add up', () => {
    const s = scoreCell(rec);
    const byName = Object.fromEntries(s.factors.map((f) => [f.name, f]));
    expect(byName.overdue.value).toBe(0.5);
    expect(byName.severity.value).toBe(0.2);
    expect(byName.sensitive_sites.value).toBe(0.4);
    expect(byName.age.value).toBe(0.5);
    expect(byName.forecast_pressure.value).toBe(0.1);
    expect(byName.equity_gap.value).toBe(0.5);
    const sum = s.factors.reduce((a, f) => a + f.contribution, 0);
    expect(s.priority).toBeCloseTo(sum, 3);
  });
  it('clamps factors and applies the priority floor', () => {
    const calm = scoreCell({ ...rec, overdueTickets: 0, highSeverityTickets: 0, medianAgeDays: 0, sensitiveSiteCount: 0, forecastNewTickets: 0, prevCoverageRatio: 1 });
    expect(calm.priority).toBe(DEFAULT_RULES.priorityFloor);
    const hot = scoreCell({ ...rec, sensitiveSiteCount: 1000, medianAgeDays: 3000, forecastNewTickets: 100000 });
    expect(hot.factors.every((f) => f.value <= 1)).toBe(true);
  });
  it('handles zero open tickets without dividing by zero', () => {
    const z = scoreCell({ ...rec, openTickets: 0, overdueTickets: 0, highSeverityTickets: 0 });
    expect(Number.isFinite(z.priority)).toBe(true);
  });
  it('changes the ranking when weights change', () => {
    const a = { ...rec, overdueTickets: 90, sensitiveSiteCount: 0 };
    const b = { ...rec, overdueTickets: 0, sensitiveSiteCount: 5 };
    const wOverdue = { overdue: 1, severity: 0, sensitive_sites: 0, age: 0, forecast_pressure: 0, equity_gap: 0 };
    const wSite = { overdue: 0, severity: 0, sensitive_sites: 1, age: 0, forecast_pressure: 0, equity_gap: 0 };
    expect(scoreCell(a, { weights: wOverdue }).priority).toBeGreaterThan(scoreCell(b, { weights: wOverdue }).priority);
    expect(scoreCell(a, { weights: wSite }).priority).toBeLessThan(scoreCell(b, { weights: wSite }).priority);
  });
});

describe('optimizer', () => {
  // Exhaustive search over all integer allocations for tiny instances.
  function bruteForce(cells, available, cap) {
    let best = -1;
    const rec = (i, left, value) => {
      if (i === cells.length) {
        best = Math.max(best, value);
        return;
      }
      for (let n = 0; n <= Math.min(left, Math.ceil(cells[i].load / cap)); n += 1) {
        rec(i + 1, left - n, value + cells[i].priority * Math.min(cells[i].load, n * cap));
      }
    };
    rec(0, available, 0);
    return best;
  }
  const free = { equityFloor: false, maxWardShare: 1 };
  it('matches exhaustive search on random small instances (no floor, no cap)', () => {
    let seed = 11;
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let t = 0; t < 60; t += 1) {
      const cap = 1 + Math.floor(rnd() * 8);
      const cells = Array.from({ length: 2 + Math.floor(rnd() * 3) }, (_, i) => ({ key: `W${i}|sanitation`, wardId: `W${i}`, priority: 0.05 + rnd() * 0.9, load: Math.floor(rnd() * 30) }));
      const available = Math.floor(rnd() * 9);
      const alloc = allocateUnits(cells, available, cap, free);
      const value = cells.reduce((s, c) => s + c.priority * Math.min(c.load, alloc.get(c.key) * cap), 0);
      expect(value).toBeCloseTo(bruteForce(cells, available, cap), 9);
    }
  });
  it('never allocates more than available, more than useful, or to empty cells', () => {
    const cells = [
      { key: 'A|s', wardId: 'A', priority: 0.9, load: 5 },
      { key: 'B|s', wardId: 'B', priority: 0.5, load: 0 },
    ];
    const alloc = allocateUnits(cells, 10, 4, free);
    expect(alloc.get('A|s')).toBe(2);
    expect(alloc.get('B|s')).toBe(0);
  });
  it('respects the per-ward share cap', () => {
    const cells = [
      { key: 'A|s', wardId: 'A', priority: 0.9, load: 1000 },
      { key: 'B|s', wardId: 'B', priority: 0.1, load: 1000 },
    ];
    const alloc = allocateUnits(cells, 10, 5, { equityFloor: false, maxWardShare: 0.6 });
    expect(alloc.get('A|s')).toBe(6);
    expect(alloc.get('B|s')).toBe(4);
  });
  it('gives each cell with demand one crew first when the equity floor is on', () => {
    const cells = [
      { key: 'A|s', wardId: 'A', priority: 0.9, load: 1000 },
      { key: 'B|s', wardId: 'B', priority: 0.06, load: 10 },
      { key: 'C|s', wardId: 'C', priority: 0.06, load: 10 },
    ];
    const on = allocateUnits(cells, 5, 5, { equityFloor: true, maxWardShare: 1 });
    expect(on.get('B|s')).toBeGreaterThanOrEqual(1);
    expect(on.get('C|s')).toBeGreaterThanOrEqual(1);
    const off = allocateUnits(cells, 5, 5, { equityFloor: false, maxWardShare: 1 });
    expect(off.get('B|s')).toBe(0);
  });
  it('handles zero crews and empty cells', () => {
    expect(allocateUnits([], 5, 3, free).size).toBe(0);
    const alloc = allocateUnits([{ key: 'A|s', wardId: 'A', priority: 1, load: 9 }], 0, 3, free);
    expect(alloc.get('A|s')).toBe(0);
  });
  it('breaks ties by key so the result is stable under input order', () => {
    const cells = [
      { key: 'B|s', wardId: 'B', priority: 0.5, load: 10 },
      { key: 'A|s', wardId: 'A', priority: 0.5, load: 10 },
    ];
    const a = allocateUnits(cells, 1, 10, free);
    const b = allocateUnits([...cells].reverse(), 1, 10, free);
    expect(a.get('A|s')).toBe(1);
    expect(b.get('A|s')).toBe(1);
  });
});

describe('plan', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(plan())).toBe(JSON.stringify(plan()));
  });
  it('uses every crew it can and never more than available', () => {
    const p = plan();
    const total = p.assignments.reduce((s, a) => s + a.units, 0);
    expect(total).toBeLessThanOrEqual(10);
    expect(p.crewSummary[0].allocated).toBe(total);
    expect(p.crewSummary[0].idle).toBe(10 - total);
  });
  it('is advisory, versioned, published and explained', () => {
    const p = plan();
    expect(p.requiresHumanApproval).toBe(true);
    expect(p.status).toBe('proposed');
    expect(p.versions).toEqual({ schema: SCHEMA_VERSION, optimizer: OPTIMIZER_VERSION, rules: DEFAULT_RULES.version });
    expect(p.rulesPublished.weights.overdue).toBe(0.25);
    expect(p.assumptions.some((a) => /policy assumptions/.test(a))).toBe(true);
    expect(p.assignments[0].explanation).toMatch(/Priority/);
    expect(p.assignments[0].factors).toHaveLength(6);
    expect(p.provenance.sources).toEqual(['synthetic-fixture']);
    expect(planTableRows(p)).toHaveLength(p.assignments.length);
  });
  it('ranks a clearly worse-off ward above a calm one', () => {
    const rows = [
      { ...demand[0], wardId: 'HOT', openTickets: 60, overdueTickets: 50, highSeverityTickets: 30, medianAgeDays: 30, sensitiveSiteCount: 5, forecastNewTickets: 20, prevCoverageRatio: 0.1 },
      { ...demand[1], wardId: 'CALM', openTickets: 60, overdueTickets: 0, highSeverityTickets: 0, medianAgeDays: 1, sensitiveSiteCount: 0, forecastNewTickets: 0, prevCoverageRatio: 1 },
    ];
    const p = buildPlan({ demand: rows, crewTypes: [{ ...crews[0], available: 3 }], asOf: ASOF, rules: { equityFloor: false, maxWardShare: 1 } });
    const by = Object.fromEntries(p.assignments.map((a) => [a.wardId, a.units]));
    expect(by.HOT).toBeGreaterThan(by.CALM);
  });
  it('beats or ties the baselines on its own objective without the equity floor', () => {
    const p = plan({ rules: { equityFloor: false, maxWardShare: 1 } });
    const e = p.evaluation.byCrewType.san_crew;
    expect(e.optimizer.value).toBeGreaterThanOrEqual(e.equalSplit.value - 1e-9);
    expect(e.optimizer.value).toBeGreaterThanOrEqual(e.proportionalToLoad.value - 1e-9);
    expect(e.note).toMatch(/not a measured outcome/);
  });
  it('reports sensitivity ranges that contain the recommended units', () => {
    const p = plan();
    expect(p.sensitivity.runs).toBe(20);
    for (const c of p.sensitivity.cells) {
      const a = p.assignments.find((x) => x.wardId === c.wardId && x.crewType === c.crewType);
      expect(c.minUnits).toBeLessThanOrEqual(a.units);
      expect(c.maxUnits).toBeGreaterThanOrEqual(a.units);
    }
    expect(p.sensitivity.stableShare).toBeGreaterThanOrEqual(0);
    expect(p.sensitivity.stableShare).toBeLessThanOrEqual(1);
  });
  it('reports idle crews instead of inventing demand', () => {
    const p = plan({ crewTypes: [{ ...crews[0], available: 500 }], rules: { maxWardShare: 1 } });
    expect(p.crewSummary[0].idle).toBeGreaterThan(0);
    expect(p.crewSummary[0].idleReason).toMatch(/no remaining demand/);
  });
  it('limits crews by equipment and shares equipment across crew types', () => {
    const rows = [...demand.slice(0, 3), ...generateSyntheticDemand({ wards: 3, category: 'drainage', seed: 9 })];
    const crewTypes = [
      { id: 'a_drain', category: 'drainage', ticketsPerCrewPerWeek: 6, available: 8, requiresEquipment: { type: 'desilter', perCrew: 1 } },
      { id: 'b_san', category: 'sanitation', ticketsPerCrewPerWeek: 6, available: 8, requiresEquipment: { type: 'desilter', perCrew: 1 } },
    ];
    const p = buildPlan({ demand: rows, crewTypes, equipment: { desilter: 5 }, asOf: ASOF, rules: { maxWardShare: 1 } });
    const total = p.crewSummary.reduce((s, c) => s + c.allocated, 0);
    expect(total).toBeLessThanOrEqual(5);
    expect(p.crewSummary.find((c) => c.crewType === 'b_san').equipmentBlockedBy).toBe('desilter');
  });
  it('rejects bad equipment and crew input', () => {
    expect(() => plan({ equipment: { 'bad type': 1 } })).toThrow(/invalid_equipment/);
    expect(() => plan({ equipment: { drill: -1 } })).toThrow(/invalid_equipment/);
    expect(() => plan({ crewTypes: [] })).toThrow(/invalid_crew_types/);
  });
  it('applies a ward filter', () => {
    const p = plan({ wardIds: ['W1', 'W2'] });
    expect(new Set(p.assignments.map((a) => a.wardId))).toEqual(new Set(['W1', 'W2']));
  });
  it('flags demand without a crew type and cells left without crews', () => {
    const none = plan({ crewTypes: [{ id: 'drain', category: 'drainage', ticketsPerCrewPerWeek: 5, available: 3 }] });
    expect(none.unallocated).toEqual([{ crewType: 'drain', reason: 'no_demand_for_category' }]);
    const scarce = plan({ crewTypes: [{ ...crews[0], available: 2 }], rules: { equityFloor: true } });
    expect(scarce.fairness.cellsWithDemandButNoCrew.length).toBeGreaterThan(0);
    expect(scarce.fairness.wardsWithAnyUnservedDemand.length).toBeGreaterThan(0);
  });
  it('reports freshness and lowers confidence for stale or rejected input', () => {
    const fresh = plan();
    const stale = plan({ asOf: '2027-03-01T00:00:00Z' });
    expect(fresh.dataQuality.freshness.status).toBe('fresh');
    expect(stale.dataQuality.freshness.status).toBe('stale');
    expect(stale.confidence.factors.find((f) => f.name === 'inputs_fresh').met).toBe(false);
    expect(plan({ asOf: undefined }).dataQuality.freshness.status).toBe('unknown');
    const dirty = plan({ demand: [...demand, { ...demand[0], phone: '1' }] });
    expect(dirty.dataQuality.rowsRejected).toBe(1);
    expect(JSON.stringify(dirty)).not.toMatch(/"phone"/);
  });
  it('explains a cell in plain language', () => {
    const p = plan();
    expect(p.summary).toMatch(/advisory, needs approval/);
    const cell = { wardId: 'W1', category: 'sanitation', load: 10, priority: 0.4, factors: scoreCell(demand[0]).factors };
    expect(explainCell(cell, 2, crews[0])).toMatch(/2 san_crew crew/);
  });
});

describe('roles, overrides, approval', () => {
  const crewTypes = crews;
  const p0 = plan({ rules: { maxWardShare: 1 } });
  const cell = p0.assignments.find((a) => a.units > 0);
  it('maps roles to permissions', () => {
    expect(can('planner', 'override')).toBe(true);
    expect(can('approver', 'override')).toBe(false);
    expect(can('public', 'export')).toBe(false);
    expect(can('__proto__', 'view_public')).toBe(false);
  });
  it('records an override and keeps totals within available crews', () => {
    const log = createAuditLog();
    const target = p0.assignments.find((a) => a.units > 0);
    const next = applyOverride(p0, { actorRole: 'planner', actorId: 'p1', wardId: target.wardId, category: target.category, units: target.units - 1, reason: 'Crew on leave in this ward', at: ASOF }, crewTypes, log);
    const changed = next.assignments.find((a) => a.wardId === target.wardId);
    expect(changed.overridden).toBe(true);
    expect(changed.recommendedUnits).toBe(target.units);
    expect(next.overrides[0].reason).toMatch(/leave/);
    expect(p0.overrides).toHaveLength(0);
    expect(next.crewSummary[0].allocated).toBe(p0.crewSummary[0].allocated - 1);
    expect(log.verify()).toBe(true);
    expect(planTableRows(next).some((r) => /manually set/.test(r.note))).toBe(true);
  });
  it('blocks bad overrides', () => {
    const req = { actorRole: 'planner', actorId: 'p1', wardId: cell.wardId, category: cell.category, units: 1, reason: 'a long enough reason', at: ASOF };
    expect(() => applyOverride(p0, { ...req, actorRole: 'public' }, crewTypes)).toThrow('forbidden');
    expect(() => applyOverride(p0, { ...req, actorRole: 'approver' }, crewTypes)).toThrow('forbidden');
    expect(() => applyOverride(p0, { ...req, reason: 'short' }, crewTypes)).toThrow('reason_required');
    expect(() => applyOverride(p0, { ...req, units: -1 }, crewTypes)).toThrow('invalid_units');
    expect(() => applyOverride(p0, { ...req, units: 1.5 }, crewTypes)).toThrow('invalid_units');
    expect(() => applyOverride(p0, { ...req, wardId: 'NOPE' }, crewTypes)).toThrow('cell_not_in_plan');
    expect(() => applyOverride(p0, { ...req, units: 99 }, crewTypes)).toThrow('exceeds_available_crews');
    expect(() => applyOverride(p0, req, [])).toThrow('unknown_crew_type');
    expect(() => applyOverride(p0, undefined, crewTypes)).toThrow('forbidden');
  });
  it('requires a different person to approve and blocks later edits', () => {
    const log = createAuditLog();
    const target = p0.assignments.find((a) => a.units > 0);
    const over = applyOverride(p0, { actorRole: 'planner', actorId: 'p1', wardId: target.wardId, category: target.category, units: target.units, reason: 'Confirmed after site visit', at: ASOF }, crewTypes, log);
    expect(() => approvePlan(over, { actorRole: 'approver', actorId: 'p1', at: ASOF, note: 'looks fine' })).toThrow('self_approval_not_allowed');
    expect(() => approvePlan(over, { actorRole: 'approver', actorId: 'x', proposedBy: 'x', at: ASOF, note: 'looks fine' })).toThrow('self_approval_not_allowed');
    expect(() => approvePlan(over, { actorRole: 'planner', actorId: 'a', at: ASOF, note: 'looks fine' })).toThrow('forbidden');
    expect(() => approvePlan(over, { actorRole: 'approver', actorId: 'a', at: ASOF, note: '' })).toThrow('note_required');
    const done = approvePlan(over, { actorRole: 'approver', actorId: 'a1', proposedBy: 'p1', at: ASOF, note: 'Approved for the week' }, log);
    expect(done.status).toBe('approved');
    expect(done.approval.by).toBe('a1');
    expect(() => approvePlan(done, { actorRole: 'approver', actorId: 'a2', at: ASOF, note: 'again ok' })).toThrow('plan_already_approved');
    expect(() => applyOverride(done, { actorRole: 'planner', actorId: 'p1', wardId: target.wardId, category: target.category, units: 1, reason: 'late change here', at: ASOF }, crewTypes)).toThrow('plan_already_approved');
    expect(log.entries().map((e) => e.type)).toEqual(['allocation_override', 'plan_approved']);
    expect(log.verify()).toBe(true);
  });
});

describe('correction workflow', () => {
  const req = { actorRole: 'ward_officer', actorId: 'wo1', wardId: 'W1', category: 'sanitation', field: 'openTickets', proposedValue: 77, reason: 'Backlog count missed a depot batch', at: ASOF };
  it('opens, resolves and applies accepted corrections only', () => {
    const log = createAuditLog();
    const c = submitCorrection(req, log);
    expect(c.status).toBe('open');
    expect(applyAcceptedCorrections(demand, [c])[0].openTickets).toBe(demand[0].openTickets);
    const ok = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad', accept: true, note: 'Verified at depot', at: ASOF }, log);
    const fixed = applyAcceptedCorrections(demand, [ok]);
    expect(fixed[0].openTickets).toBe(77);
    expect(fixed[0].overdueTickets).toBeLessThanOrEqual(77);
    expect(demand[0].openTickets).not.toBe(77);
    const no = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad', accept: false, note: 'no evidence', at: ASOF });
    expect(applyAcceptedCorrections(demand, [no])[0].openTickets).toBe(demand[0].openTickets);
    expect(log.verify()).toBe(true);
  });
  it('enforces roles, field whitelist and separation of duties', () => {
    const c = submitCorrection(req);
    expect(() => submitCorrection({ ...req, actorRole: 'public' })).toThrow('forbidden');
    expect(() => submitCorrection({ ...req, field: 'sourceId' })).toThrow('invalid_field');
    expect(() => submitCorrection({ ...req, wardId: '../x' })).toThrow('invalid_target');
    expect(() => submitCorrection({ ...req, proposedValue: -1 })).toThrow('invalid_value');
    expect(() => submitCorrection({ ...req, reason: 'no' })).toThrow('reason_required');
    expect(() => resolveCorrection(c, { actorRole: 'planner', actorId: 'p', accept: true, note: 'okay fine' })).toThrow('forbidden');
    expect(() => resolveCorrection(c, { actorRole: 'admin', actorId: 'wo1', accept: true, note: 'okay fine' })).toThrow('self_review_not_allowed');
    const done = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad', accept: true, note: 'okay fine' });
    expect(() => resolveCorrection(done, { actorRole: 'admin', actorId: 'ad', accept: true, note: 'okay fine' })).toThrow('already_resolved');
  });
});

describe('views, export and privacy', () => {
  const p = plan();
  it('shows the public only totals per ward plus the published rules', () => {
    const v = projectForRole(p, 'public');
    expect(v.assignments).toBeUndefined();
    expect(v.overrides).toBeUndefined();
    expect(Object.keys(v.crewUnitsByWard).length).toBe(6);
    expect(v.rulesPublished.weights.overdue).toBe(0.25);
    expect(() => projectForRole(p, 'hacker')).toThrow('forbidden');
  });
  it('scopes ward officers to their wards', () => {
    const v = projectForRole(p, 'ward_officer', ['W2']);
    expect(v.assignments.every((a) => a.wardId === 'W2')).toBe(true);
    expect(v.sensitivity).toBeUndefined();
    expect(projectForRole(p, 'planner')).toBe(p);
  });
  it('exports CSV only with permission and neutralises formulas', () => {
    expect(() => exportPlanCsv(p, 'public')).toThrow('forbidden');
    expect(() => exportPlanCsv(p, 'ward_officer')).toThrow('forbidden');
    const csv = exportPlanCsv(p, 'planner').trim().split('\n');
    expect(csv).toHaveLength(1 + p.assignments.length);
    const evil = { ...p, assignments: [{ ...p.assignments[0], wardId: '=HYPERLINK("x")' }] };
    expect(exportPlanCsv(evil, 'admin')).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
  });
  it('carries no personal fields in the plan', () => {
    expect(JSON.stringify(p)).not.toMatch(/household|phone|aadhaar|email|complainant/i);
  });
});

describe('fallback and integration failures', () => {
  it('uses the optimizer normally', () => {
    const r = buildPlanWithFallback({ demand, crewTypes: crews, asOf: ASOF });
    expect(r.degraded).toBe(false);
  });
  it('falls back to a proportional rule when the rules are invalid', () => {
    const r = buildPlanWithFallback({ demand, crewTypes: crews, rules: { weights: { overdue: 0.9 } } });
    expect(r.degraded).toBe(true);
    expect(r.reason).toMatch(/invalid_rules/);
    expect(r.plan.method).toBe('rule_proportional_fallback');
    expect(r.plan.requiresHumanApproval).toBe(true);
    expect(r.plan.assignments.reduce((s, a) => s + a.units, 0)).toBeLessThanOrEqual(10);
  });
  it('gives a manual fallback when nothing can be computed', () => {
    const r = buildPlanWithFallback({ demand: [], crewTypes: crews });
    expect(r.degraded).toBe(true);
    expect(r.plan).toBeNull();
    expect(r.manualFallback).toMatch(/last week roster/);
    expect(buildPlanWithFallback({ demand, crewTypes: [] }).plan).toBeNull();
  });
  it('retries the source and reports failure honestly', async () => {
    let calls = 0;
    const ok = await buildPlanFromSource({ crewTypes: crews, asOf: ASOF, fetchDemand: async () => { calls += 1; if (calls < 3) throw new Error('503'); return demand; } });
    expect(ok.attempts).toBe(3);
    expect(ok.degraded).toBe(false);
    const bad = await buildPlanFromSource({ crewTypes: crews, retries: 1, fetchDemand: async () => { throw new Error('down'); } });
    expect(bad.degraded).toBe(true);
    expect(bad.reason).toBe('source_unavailable:down');
    expect(bad.plan).toBeNull();
  });
});

describe('audit log and fixtures', () => {
  it('chains entries and exposes only copies', () => {
    const log = createAuditLog();
    log.append('a', 'admin', 'x', 't1');
    log.append('b', 'admin', 'x', 't2');
    expect(log.verify()).toBe(true);
    const copy = log.entries();
    copy[0].details = { forged: true };
    expect(log.entries()[0].details).toEqual({});
    expect(log.verify()).toBe(true);
  });
  it('generates seeded synthetic data only', () => {
    expect(generateSyntheticDemand({ wards: 3 })).toEqual(generateSyntheticDemand({ wards: 3 }));
    expect(generateSyntheticDemand({ wards: 3, seed: 1 })).not.toEqual(generateSyntheticDemand({ wards: 3, seed: 2 }));
    expect(generateSyntheticDemand({ wards: 4 }).every((r) => r.sourceId === 'synthetic-fixture' && validateDemandRecord(r).ok)).toBe(true);
  });
});
