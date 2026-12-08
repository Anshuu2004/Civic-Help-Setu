import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  DEFAULT_SCHEMA,
  RuleSimulatorError,
  analyzeConflicts,
  boundaryScenarios,
  collectThresholds,
  compareRuleSets,
  createRng,
  createRuleRegistry,
  evalCondition,
  evaluateCase,
  fnv1a64,
  generateScenarios,
  validateCases,
  validateRuleSet,
} from './ruleScenarioSimulatorService.js';

// All rules, thresholds, fees, queue names and cases here are SYNTHETIC test data. They are
// not real eligibility criteria, fees or routing of any authority.
const eq = (field, value) => ({ field, op: 'eq', value });
const lte = (field, value) => ({ field, op: 'lte', value });
const gt = (field, value) => ({ field, op: 'gt', value });

const baseRules = (incomeLimit = 20000) => ({
  id: 'synthetic-service-rules',
  version: '1.0.0',
  description: 'Synthetic example rules for tests',
  rules: [
    { id: 'E1', kind: 'eligibility', priority: 100, when: { all: [eq('service', 'water_connection'), lte('monthly_income', incomeLimit)] }, then: { decision: 'eligible' } },
    { id: 'E2', kind: 'eligibility', priority: 90, when: { all: [eq('is_senior', true), lte('monthly_income', 30000)] }, then: { decision: 'eligible' } },
    { id: 'E3', kind: 'eligibility', priority: 50, when: gt('monthly_income', incomeLimit), then: { decision: 'likely_ineligible' } },
    { id: 'F1', kind: 'fee', priority: 100, when: eq('service', 'water_connection'), then: { set: 100 } },
    { id: 'F2', kind: 'fee', priority: 100, when: eq('service', 'certificate'), then: { set: 50 } },
    { id: 'F3', kind: 'fee', priority: 10, when: eq('is_senior', true), then: { discountPercent: 50 } },
    { id: 'F4', kind: 'fee', priority: 5, when: eq('area_type', 'rural'), then: { add: 20 } },
    { id: 'R1', kind: 'routing', priority: 100, when: eq('service', 'water_connection'), then: { queue: 'water_desk' } },
    { id: 'R2', kind: 'routing', priority: 100, when: eq('service', 'road_repair'), then: { queue: 'roads_desk' } },
    { id: 'R3', kind: 'routing', priority: 1, when: { field: 'monthly_income', op: 'gte', value: 0 }, then: { queue: 'general' } },
  ],
});
const valid = (r) => {
  const v = validateRuleSet(r);
  expect(v.errors).toEqual([]);
  return v.value;
};
const syn = (over = {}) => ({ synthetic: true, age: 40, monthly_income: 15000, household_size: 3, service: 'water_connection', area_type: 'urban', is_senior: false, ...over });

const author = (id = 'au-1') => ({ id, role: 'author' });
const reviewer = (id = 'rv-1') => ({ id, role: 'reviewer' });
const approver = (id = 'ap-1') => ({ id, role: 'approver' });
const admin = (id = 'ad-1') => ({ id, role: 'admin' });
const viewer = (id = 'vw-1') => ({ id, role: 'viewer' });
const mk = () => createRuleRegistry({ baseRuleSet: baseRules(), now: () => Date.parse('2026-12-08T10:00:00Z') });

describe('rule set validation', () => {
  it('accepts the synthetic rules and hashes them stably', () => {
    const a = valid(baseRules());
    expect(a.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(valid(baseRules()).hash).toBe(a.hash);
    expect(valid(baseRules(21000)).hash).not.toBe(a.hash);
  });

  it('rejects unknown fields, ops, protected fields, bad values and bad effects', () => {
    const bad = baseRules();
    bad.rules = [
      { id: 'X1', kind: 'eligibility', priority: 1, when: eq('religion', 'x'), then: { decision: 'eligible' } },
      { id: 'X2', kind: 'eligibility', priority: 1, when: { field: 'age', op: 'matches', value: 1 }, then: { decision: 'eligible' } },
      { id: 'X3', kind: 'eligibility', priority: 1, when: { field: 'age', op: 'gt', value: 'old' }, then: { decision: 'eligible' } },
      { id: 'X4', kind: 'eligibility', priority: 1, when: eq('age', 5), then: { decision: 'deny' } },
      { id: 'X5', kind: 'fee', priority: 1, when: eq('age', 5), then: { set: -5 } },
      { id: 'X6', kind: 'fee', priority: 1, when: eq('age', 5), then: { discountPercent: 150 } },
      { id: 'X7', kind: 'routing', priority: 1, when: eq('age', 5), then: { queue: 'bad queue' } },
      { id: 'X8', kind: 'other', priority: 1, when: eq('age', 5), then: {} },
      { id: 'X1', kind: 'routing', priority: -1, when: { field: 'service', op: 'eq', value: 'unknown_service' }, then: { queue: 'q' }, extra: 1 },
    ];
    const codes = validateRuleSet(bad).errors.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(['unknown_field', 'unknown_op', 'invalid_value', 'invalid_decision', 'invalid_amount', 'invalid_queue', 'invalid', 'duplicate', 'unknown_key']));
  });

  it('never allows an automatic denial decision', () => {
    const r = baseRules();
    r.rules[0].then = { decision: 'denied' };
    expect(validateRuleSet(r).errors.map((e) => e.code)).toContain('invalid_decision');
  });

  it('blocks protected fields for rules', () => {
    const schema = { ...DEFAULT_SCHEMA, fields: { ...DEFAULT_SCHEMA.fields, group_label: { type: 'enum', values: ['g1', 'g2'] } }, protectedFields: ['group_label'] };
    const r = baseRules();
    r.rules[0].when = eq('group_label', 'g1');
    expect(validateRuleSet(r, schema).errors).toContainEqual({ path: 'rules[0].when.field', code: 'protected_field' });
  });

  it('limits condition depth, node count and rule count, and rejects non-objects', () => {
    let deep = eq('age', 1);
    for (let i = 0; i < 8; i += 1) deep = { not: deep };
    const r = baseRules();
    r.rules[0].when = deep;
    expect(validateRuleSet(r).errors.map((e) => e.code)).toContain('too_deep');
    const wide = baseRules();
    wide.rules[0].when = { any: Array.from({ length: 60 }, (_, i) => eq('age', i)) };
    expect(validateRuleSet(wide).errors.map((e) => e.code)).toContain('too_many_nodes');
    expect(validateRuleSet({ ...baseRules(), rules: Array.from({ length: 201 }, () => baseRules().rules[0]) }).errors).toContainEqual({ path: 'rules', code: 'too_many' });
    for (const x of [null, 'x', [], 4]) expect(validateRuleSet(x).ok).toBe(false);
  });

  it('does not execute code: conditions are data only', () => {
    const r = baseRules();
    r.rules[0].when = { field: 'age', op: 'eq', value: '(() => { throw new Error("pwned") })()' };
    expect(validateRuleSet(r).ok).toBe(false);
    const r2 = baseRules();
    r2.rules[0].when = { __proto__: null, field: 'age', op: 'eq', value: 1, constructor: 'x' };
    expect(validateRuleSet(r2).ok).toBe(false);
  });
});

describe('evaluation, trace and fallbacks', () => {
  const rs = valid(baseRules());

  it('evaluates conditions', () => {
    expect(evalCondition({ field: 'age', op: 'between', value: [10, 20] }, { age: 20 })).toBe(true);
    expect(evalCondition({ field: 'age', op: 'between', value: [10, 20] }, { age: 21 })).toBe(false);
    expect(evalCondition({ not: eq('age', 5) }, { age: 6 })).toBe(true);
    expect(evalCondition({ field: 'age', op: 'exists' }, {})).toBe(false);
    expect(evalCondition({ field: 'service', op: 'nin', value: ['certificate'] }, { service: 'road_repair' })).toBe(true);
    expect(evalCondition({ field: 'age', op: 'gt', value: 1 }, {})).toBe(false);
  });

  it('applies first match for eligibility and routing, and explains with a trace', () => {
    const r = evaluateCase(rs, syn());
    expect(r.eligibility).toMatchObject({ decision: 'eligible', ruleId: 'E1' });
    expect(r.routing).toMatchObject({ queue: 'water_desk', ruleId: 'R1' });
    expect(r.trace.find((t) => t.rule === 'E1').matched).toBe(true);
    expect(r.advisory).toBe(true);
    expect(r.humanReviewRequired).toBe(false);
  });

  it('computes fees: base set, additive and percent adjustments, rounding and cap', () => {
    expect(evaluateCase(rs, syn({ is_senior: true, area_type: 'rural' })).fee.amount).toBe(70); // 100 -> -50% -> +20
    expect(evaluateCase(rs, syn({ service: 'certificate' })).fee.amount).toBe(50);
    const capped = valid({ ...baseRules(), rules: [{ id: 'F1', kind: 'fee', priority: 1, when: eq('service', 'water_connection'), then: { set: 999999 } }] });
    expect(evaluateCase(capped, syn()).fee.amount).toBe(DEFAULT_CONFIG.maxFee);
    const neg = valid({ ...baseRules(), rules: [{ id: 'F1', kind: 'fee', priority: 2, when: eq('service', 'water_connection'), then: { set: 10 } }, { id: 'F2', kind: 'fee', priority: 1, when: eq('service', 'water_connection'), then: { discountPercent: 100 } }] });
    expect(evaluateCase(neg, syn()).fee.amount).toBe(0);
  });

  it('falls back safely: no match means human review, never denial', () => {
    const r = evaluateCase(rs, syn({ service: 'road_repair', monthly_income: 15000 }));
    expect(r.eligibility).toMatchObject({ decision: 'needs_review', ruleId: null });
    expect(r.fee.amount).toBeNull();
    expect(r.humanReviewRequired).toBe(true);
    expect(r.routing.queue).toBe('roads_desk');
    expect(evaluateCase({ ...rs, rules: [] }, syn()).routing.queue).toBe('manual_triage');
  });

  it('flags likely_ineligible for human review and marks borderline cases', () => {
    const r = evaluateCase(rs, syn({ service: 'certificate', monthly_income: 25000 }));
    expect(r.eligibility.decision).toBe('likely_ineligible');
    expect(r.humanReviewRequired).toBe(true);
    const near = evaluateCase(rs, syn({ monthly_income: 20100 }));
    expect(near.borderline.map((b) => b.field)).toContain('monthly_income');
    expect(evaluateCase(rs, syn({ monthly_income: 5000 })).borderline).toEqual([]);
  });

  it('is deterministic', () => {
    expect(evaluateCase(rs, syn())).toEqual(evaluateCase(rs, syn()));
  });

  it('reports a conflict observed at equal priority', () => {
    const tie = valid({ ...baseRules(), rules: [{ id: 'A', kind: 'routing', priority: 5, when: eq('service', 'water_connection'), then: { queue: 'qa' } }, { id: 'B', kind: 'routing', priority: 5, when: lte('monthly_income', 100000), then: { queue: 'qb' } }] });
    expect(evaluateCase(tie, syn()).observedConflicts).toEqual([{ kind: 'routing', rules: ['A', 'B'] }]);
  });
});

describe('static conflict analysis', () => {
  const rulesOf = (...rules) => valid({ ...baseRules(), rules });
  const r = (id, priority, when, then, kind = 'eligibility') => ({ id, kind, priority, when, then });

  it('finds ambiguous same-priority overlaps with different effects', () => {
    const f = analyzeConflicts(rulesOf(r('A', 10, lte('monthly_income', 100), { decision: 'eligible' }), r('B', 10, lte('monthly_income', 50), { decision: 'likely_ineligible' })));
    expect(f.find((x) => x.code === 'ambiguous_priority')).toMatchObject({ severity: 'error', rules: ['A', 'B'] });
  });

  it('ignores same priority overlap with the same effect, and disjoint ranges', () => {
    expect(analyzeConflicts(rulesOf(r('A', 10, lte('monthly_income', 100), { decision: 'eligible' }), r('B', 10, lte('monthly_income', 50), { decision: 'eligible' })))).toEqual([]);
    expect(analyzeConflicts(rulesOf(r('A', 10, lte('monthly_income', 100), { decision: 'eligible' }), r('B', 10, gt('monthly_income', 100), { decision: 'likely_ineligible' })))).toEqual([]);
    expect(analyzeConflicts(rulesOf(r('A', 10, eq('service', 'certificate'), { decision: 'eligible' }), r('B', 10, eq('service', 'road_repair'), { decision: 'likely_ineligible' })))).toEqual([]);
  });

  it('finds unreachable rules and priority-resolved overlaps', () => {
    const f = analyzeConflicts(rulesOf(r('Wide', 20, lte('monthly_income', 100), { decision: 'eligible' }), r('Narrow', 10, lte('monthly_income', 50), { decision: 'likely_ineligible' })));
    expect(f).toContainEqual({ code: 'unreachable', severity: 'warning', kind: 'eligibility', rules: ['Narrow'], shadowedBy: 'Wide' });
    const g = analyzeConflicts(rulesOf(r('Hi', 20, lte('monthly_income', 50), { decision: 'eligible' }), r('Lo', 10, lte('monthly_income', 100), { decision: 'likely_ineligible' })));
    expect(g.map((x) => x.code)).toEqual(['overlap_resolved_by_priority']);
  });

  it('treats additive fee rules as intended stacking, but flags two base fees', () => {
    expect(analyzeConflicts(valid(baseRules())).filter((x) => x.severity === 'error')).toEqual([]);
    const two = rulesOf(r('S1', 10, eq('service', 'certificate'), { set: 10 }, 'fee'), r('S2', 10, lte('monthly_income', 100), { set: 20 }, 'fee'));
    expect(analyzeConflicts(two).map((x) => x.code)).toContain('ambiguous_priority');
  });

  it('marks rules with any/not/neq as dynamic-only', () => {
    const f = analyzeConflicts(rulesOf(r('A', 10, { any: [eq('age', 1), eq('age', 2)] }, { decision: 'eligible' })));
    expect(f).toEqual([{ code: 'not_statically_analysable', severity: 'info', kind: 'eligibility', rules: ['A'] }]);
  });

  it('handles strict inequality edges without false overlap', () => {
    const f = analyzeConflicts(rulesOf(r('A', 10, lte('monthly_income', 100), { decision: 'eligible' }), r('B', 10, gt('monthly_income', 100), { decision: 'likely_ineligible' })));
    expect(f).toEqual([]);
  });
});

describe('scenarios', () => {
  it('seeded generation is reproducible and stays inside the schema', () => {
    const a = generateScenarios(DEFAULT_SCHEMA, 42, 100);
    expect(generateScenarios(DEFAULT_SCHEMA, 42, 100)).toEqual(a);
    expect(generateScenarios(DEFAULT_SCHEMA, 43, 100)).not.toEqual(a);
    expect(validateCases(a).ok).toBe(true);
    expect(createRng(7)()).toBe(createRng(7)());
  });

  it('adds boundary cases just below, at and above each threshold', () => {
    const rs = valid(baseRules());
    const incomes = boundaryScenarios([rs], DEFAULT_SCHEMA).map((c) => c.monthly_income);
    for (const v of [19999, 20000, 20001, 29999, 30000, 30001]) expect(incomes).toContain(v);
    expect(collectThresholds(rs.rules[0].when).monthly_income.has(20000)).toBe(true);
  });

  it('rejects cases that are not marked synthetic or carry unknown or out-of-range data', () => {
    const codes = (c) => validateCases([c]).errors.map((e) => e.code);
    expect(codes({ ...syn(), synthetic: undefined })).toContain('not_marked_synthetic');
    expect(codes({ ...syn(), full_name: 'Someone' })).toContain('unknown_field');
    expect(codes({ ...syn(), phone: '9876543210' })).toContain('unknown_field');
    expect(codes(syn({ age: 500 }))).toContain('out_of_range');
    expect(codes(syn({ service: 'x' }))).toContain('invalid_value');
    expect(validateCases([]).ok).toBe(false);
    expect(validateCases(Array.from({ length: 20001 }, () => syn())).errors[0].code).toBe('too_many');
  });
});

describe('impact comparison', () => {
  const cur = valid(baseRules(20000));
  const next = valid({ ...baseRules(25000), version: '1.1.0' });
  const cases = [...generateScenarios(DEFAULT_SCHEMA, 5, 600), ...boundaryScenarios([cur, next], DEFAULT_SCHEMA)];

  it('reports flips, fee effect, and carries reproducibility hashes', () => {
    const rep = compareRuleSets(cur, next, cases);
    expect(rep.advisory).toBe(true);
    expect(rep.changed.eligibility).toBeGreaterThan(0);
    expect(Object.keys(rep.eligibilityFlips).every((k) => k.includes('->'))).toBe(true);
    expect(rep.currentHash).toBe(cur.hash);
    expect(rep.proposedHash).toBe(next.hash);
    expect(rep.casesHash).toBe(compareRuleSets(cur, next, cases).casesHash);
    expect(rep.examples.length).toBeLessThanOrEqual(10);
  });

  it('is reproducible: same inputs, same report', () => {
    expect(compareRuleSets(cur, next, cases)).toEqual(compareRuleSets(cur, next, cases));
  });

  it('reports no change for identical rule sets', () => {
    const rep = compareRuleSets(cur, cur, cases);
    expect(rep.changed).toEqual({ eligibility: 0, routing: 0, fee: 0 });
    expect(rep.eligibilityFlips).toEqual({});
  });

  it('measures a fee change', () => {
    const pricier = valid({ ...baseRules(), version: '1.1.0', rules: baseRules().rules.map((x) => (x.id === 'F1' ? { ...x, then: { set: 120 } } : x)) });
    const rep = compareRuleSets(cur, pricier, cases);
    expect(rep.fee.meanDelta).toBeGreaterThan(0);
    expect(rep.changed.fee).toBeGreaterThan(0);
  });

  it('suppresses small groups and warns when a group falls behind', () => {
    const tiny = [...Array.from({ length: 50 }, () => syn({ area_type: 'urban' })), ...Array.from({ length: 3 }, () => syn({ area_type: 'rural' }))];
    const rep = compareRuleSets(cur, cur, tiny);
    expect(rep.groups.after.area_type.rows.find((x) => x.group === 'rural')).toEqual({ group: 'rural', suppressed: true });

    const skew = valid({ ...baseRules(), version: '1.1.0', rules: baseRules().rules.map((x) => (x.id === 'E1' ? { ...x, when: { all: [eq('service', 'water_connection'), lte('monthly_income', 20000), eq('area_type', 'urban')] } } : x)) });
    const many = [...Array.from({ length: 40 }, () => syn({ area_type: 'urban', is_senior: false })), ...Array.from({ length: 40 }, () => syn({ area_type: 'rural', is_senior: false }))];
    const r2 = compareRuleSets(cur, skew, many);
    expect(r2.groups.newlyFlagged).toContainEqual({ field: 'area_type', group: 'rural' });
  });

  it('refuses real-looking cases', () => {
    expect(() => compareRuleSets(cur, next, [{ ...syn(), email: 'a@b.invalid' }])).toThrowError(RuleSimulatorError);
  });

  it('handles 20,000 cases within a time budget', () => {
    const big = generateScenarios(DEFAULT_SCHEMA, 9, 20000);
    const t0 = Date.now();
    compareRuleSets(cur, next, big);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('activation workflow', () => {
  const draft1 = () => ({ ...baseRules(25000), version: '1.1.0' });
  const ready = (reg, id, opts = {}) => {
    reg.simulate(author('au-1'), id, { seed: 3, count: 400 });
    reg.review(reviewer('rv-1'), id, 'approve', 'Looks right', opts);
    reg.review(approver('ap-1'), id, 'approve', 'Approved for activation', opts);
  };

  it('needs a simulation, two approvals, and a different activator than the author', () => {
    const reg = mk();
    const { id } = reg.submitDraft(author('au-1'), draft1());
    expect(reg.readiness(id).blockers).toContain('not_simulated');
    expect(() => reg.review(reviewer(), id, 'approve', 'x')).toThrowError(/simulation/);
    reg.simulate(author('au-1'), id, { seed: 3, count: 400 });
    expect(reg.readiness(id).blockers).toEqual(['needs_reviewer_approval', 'needs_approver_approval']);
    expect(() => reg.review(admin('au-1'), id, 'approve', 'self')).toThrowError(/own rule set/); // same person, any role
  });

  it('blocks author self review', () => {
    const reg = mk();
    const { id } = reg.submitDraft(reviewer('same'), draft1());
    reg.simulate(reviewer('same'), id, { seed: 3, count: 400 });
    expect(() => reg.review(reviewer('same'), id, 'approve', 'self')).toThrowError(/own rule set/);
  });

  it('activates after gates pass, records versions and supports rollback', () => {
    const reg = mk();
    const { id } = reg.submitDraft(author('au-1'), draft1());
    ready(reg, id);
    expect(() => reg.activate(author('au-1'), id)).toThrowError(/may not activate/);
    expect(() => reg.activate(approver('ap-1'), id)).not.toThrow();
    expect(reg.activeRuleSet().version).toBe('1.1.0');
    expect(reg.versions(viewer()).map((v) => v.version)).toEqual(['1.0.0', '1.1.0']);
    expect(() => reg.rollback(approver(), '')).toThrowError(/reason/);
    expect(reg.rollback(approver(), 'Unexpected impact on a group')).toEqual({ from: '1.1.0', to: '1.0.0' });
    expect(reg.activeRuleSet().version).toBe('1.0.0');
    expect(() => reg.rollback(approver(), 'again')).toThrowError(/No earlier version/);
  });

  it('blocks activation on a static conflict, an observed conflict, too few scenarios and a rejection', () => {
    const reg = mk();
    const bad = draft1();
    bad.rules.push({ id: 'E9', kind: 'eligibility', priority: 100, when: lte('monthly_income', 100000), then: { decision: 'likely_ineligible' } });
    const { id } = reg.submitDraft(author(), bad);
    expect(reg.readiness(id).blockers).toContain('static_conflict');
    reg.simulate(author(), id, { seed: 1, count: 400 });
    expect(reg.readiness(id).blockers).toEqual(expect.arrayContaining(['static_conflict', 'observed_conflict']));

    const few = mk();
    const d2 = few.submitDraft(author(), draft1());
    few.simulate(author(), d2.id, { cases: [syn()], seed: 1 });
    expect(few.readiness(d2.id).blockers).toContain('too_few_scenarios');

    const rej = mk();
    const d3 = rej.submitDraft(author(), draft1());
    ready(rej, d3.id);
    const d4 = rej.submitDraft(author(), { ...draft1(), version: '1.2.0' });
    rej.simulate(author(), d4.id, { seed: 3, count: 400 });
    rej.review(reviewer('rv-9'), d4.id, 'reject', 'Impact too large');
    expect(rej.readiness(d4.id).blockers).toContain('rejected');
    expect(() => rej.activate(approver(), d4.id)).toThrowError(/gates have not passed/i);
  });

  it('needs an explicit acknowledgement when a group is newly flagged', () => {
    const reg = mk();
    const skew = draft1();
    skew.rules = skew.rules.filter((x) => x.id !== 'E2').map((x) => (x.id === 'E1' ? { ...x, when: { all: [eq('service', 'water_connection'), lte('monthly_income', 20000), eq('area_type', 'urban')] } } : x));
    const { id } = reg.submitDraft(author('au-1'), skew);
    reg.simulate(author('au-1'), id, { seed: 3, count: 600 });
    reg.review(reviewer('rv-1'), id, 'approve', 'ok');
    reg.review(approver('ap-1'), id, 'approve', 'ok');
    expect(reg.readiness(id).blockers).toContain('disparity_not_acknowledged');
    const reg2 = mk();
    const d = reg2.submitDraft(author('au-1'), skew);
    ready(reg2, d.id, { acknowledgeDisparity: true });
    expect(reg2.readiness(d.id).ready).toBe(true);
  });

  it('re-simulating clears earlier reviews', () => {
    const reg = mk();
    const { id } = reg.submitDraft(author('au-1'), draft1());
    ready(reg, id);
    expect(reg.readiness(id).ready).toBe(true);
    reg.simulate(author('au-1'), id, { seed: 4, count: 400 });
    expect(reg.readiness(id).ready).toBe(false);
  });

  it('enforces immutable versions, roles and valid actors', () => {
    const reg = mk();
    expect(() => reg.submitDraft(author(), baseRules())).toThrowError(/immutable/);
    expect(() => reg.submitDraft(viewer(), draft1())).toThrowError(/may not draft/);
    expect(() => reg.submitDraft({ id: '', role: 'author' }, draft1())).toThrowError(/valid actor/);
    expect(() => reg.exportAudit(reviewer())).toThrowError(/may not exportAudit/);
    expect(() => reg.simulate(author(), 'RS-9999')).toThrowError(/not found/);
    expect(() => createRuleRegistry({ baseRuleSet: { id: 'x' } })).toThrowError(RuleSimulatorError);
  });

  it('explains a case under the active rules and rejects non-synthetic input', () => {
    const reg = mk();
    expect(reg.explain(viewer(), syn()).eligibility.ruleId).toBe('E1');
    expect(() => reg.explain(viewer(), { ...syn(), synthetic: false })).toThrowError(/rejected/);
  });
});

describe('audit and privacy', () => {
  const run = () => {
    const reg = mk();
    const { id } = reg.submitDraft(author('raw-author-id-5'), { ...baseRules(25000), version: '1.1.0' });
    reg.simulate(author('raw-author-id-5'), id, { seed: 3, count: 400 });
    reg.review(reviewer('raw-rev-id-6'), id, 'reject', 'private reviewer remark');
    return reg;
  };

  it('chains actions, is deterministic, and detects edits and deletions', () => {
    const a = run();
    expect(a.verifyAudit()).toMatchObject({ ok: true });
    expect(a.verifyAudit().head).toBe(run().verifyAudit().head);
    a._auditForTest()[1].data.cases = 1;
    expect(a.verifyAudit().ok).toBe(false);
    const b = run();
    b._auditForTest().splice(0, 1);
    expect(b.verifyAudit().ok).toBe(false);
  });

  it('exports pseudonyms only, with no raw ids or review text', () => {
    const exp = JSON.stringify(run().exportAudit(admin()));
    expect(exp).not.toMatch(/raw-author-id-5|raw-rev-id-6|private reviewer remark/);
    expect(exp).toMatch(/u_[0-9a-f]{12}/);
    expect(exp).toContain('rule-simulator-audit/1');
  });

  it('fnv helper is stable', () => {
    expect(fnv1a64('abc')).toBe('e71fa2190541574b');
  });
});
