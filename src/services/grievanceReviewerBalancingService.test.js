import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BalancerError,
  DEFAULT_POLICY,
  buildSyntheticBacklog,
  can,
  createBalancerDesk,
  gini,
  hardBlockers,
  proposeAssignments,
  sha256Hex,
  validateCase,
  validatePolicy,
  validateReviewer,
} from './grievanceReviewerBalancingService';

// Everything here is synthetic. No real reviewer, citizen or case is described.
const rv = (id, over = {}) => ({ id, skills: ['water', 'roads'], jurisdictions: ['zone-a'], capacity: 20, load: 0, ...over });
const cs = (id, over = {}) => ({ id, category: 'water', severity: 2, jurisdiction: 'zone-a', requiredSkills: [], effort: 2, ageDays: 0, ...over });
const admin = { id: 'staff-admin', role: 'admin' };
const sup = { id: 'staff-sup', role: 'supervisor' };
const auditor = { id: 'staff-audit', role: 'auditor' };

describe('hash helper', () => {
  it('matches node:crypto', () => {
    for (const t of ['', 'abc', 'z'.repeat(70)]) expect(sha256Hex(t)).toBe(createHash('sha256').update(t).digest('hex'));
  });
});

describe('validation and data minimisation', () => {
  it('accepts minimal records', () => {
    expect(validateReviewer(rv('syn-r-1')).onLeave).toBe(false);
    expect(validateCase(cs('syn-c-1')).effort).toBe(2);
    expect(validateCase({ id: 'syn-c-2', category: 'water', severity: 3, jurisdiction: 'zone-a' }).effort).toBe(3);
  });
  it.each(['name', 'phone', 'email', 'address', 'gender', 'caste', 'religion', 'aadhaar', 'disability', 'complainantName', 'narrative', 'description', 'party'])('refuses %s', (f) => {
    expect(() => validateReviewer({ ...rv('syn-r-1'), [f]: 'x' })).toThrow(/data minimisation/);
    expect(() => validateCase({ ...cs('syn-c-1'), [f]: 'x' })).toThrow(/data minimisation/);
  });
  it('rejects unknown fields and bad values', () => {
    expect(() => validateReviewer({ ...rv('syn-r-1'), badge: 1 })).toThrow(/Unknown/);
    expect(() => validateReviewer(rv('x'))).toThrow(/id/);
    expect(() => validateReviewer(rv('syn-r-1', { capacity: 0 }))).toThrow(/capacity/);
    expect(() => validateReviewer(rv('syn-r-1', { jurisdictions: [] }))).toThrow(/jurisdiction/);
    expect(() => validateReviewer(rv('syn-r-1', { load: -1 }))).toThrow(/load/);
    expect(() => validateReviewer(rv('syn-r-1', { onLeave: 'yes' }))).toThrow(/onLeave/);
    expect(() => validateReviewer(rv('syn-r-1', { skills: ['<b>'] }))).toThrow(/skills/);
    expect(() => validateCase(cs('syn-c-1', { severity: 6 }))).toThrow(/severity/);
    expect(() => validateCase(cs('syn-c-1', { effort: 0 }))).toThrow(/effort/);
    expect(() => validateCase(cs('syn-c-1', { ageDays: -1 }))).toThrow(/ageDays/);
    expect(() => validateCase(null)).toThrow(BalancerError);
  });
  it('validates policy', () => {
    expect(validatePolicy(DEFAULT_POLICY)).toEqual([]);
    expect(validatePolicy({ ...DEFAULT_POLICY, weights: { load: 0.5, skillFit: 0.6 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, hardCapacityShare: 0.5 }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, effortModel: { enabled: true, weight: 0.9 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, hardCaseSeverity: 9 }).length).toBe(1);
    expect(validatePolicy(null)).toHaveLength(1);
  });
});

describe('hard constraints', () => {
  const policy = DEFAULT_POLICY;
  it('flags each blocker', () => {
    const c = cs('c1', { requiredSkills: ['permits'], conflictRefs: ['org-x'] });
    const r = validateReviewer(rv('r1', { onLeave: true, jurisdictions: ['zone-b'], conflictRefs: ['org-x'], load: 25 }));
    expect(hardBlockers(r, validateCase(c), 2, policy).sort()).toEqual(['capacity', 'conflict_of_interest', 'jurisdiction', 'on_leave', 'skills']);
    expect(hardBlockers(validateReviewer(rv('r2')), validateCase(cs('c2')), 2, policy)).toEqual([]);
  });
  it('capacity boundary: exactly the hard share is allowed, above is not', () => {
    const r = validateReviewer(rv('r1', { capacity: 20, load: 23 })); // 23 + 2 = 25 = 1.25 * 20
    expect(hardBlockers(r, validateCase(cs('c1')), 2, policy)).toEqual([]);
    expect(hardBlockers(r, validateCase(cs('c1')), 2.5, policy)).toEqual(['capacity']);
  });
  it('never assigns across jurisdiction, without skills, on leave or with a conflict', () => {
    const res = proposeAssignments(
      [cs('c1', { jurisdiction: 'zone-b' }), cs('c2', { requiredSkills: ['permits'] }), cs('c3', { conflictRefs: ['org-x'] })],
      [rv('r1', { onLeave: false, conflictRefs: ['org-x'] }), rv('r2', { onLeave: true, jurisdictions: ['zone-a', 'zone-b'], skills: ['permits'] })],
    );
    expect(res.assignments).toHaveLength(0);
    expect(res.unassigned.map((u) => u.caseId)).toEqual(['c1', 'c2', 'c3']);
    expect(res.unassigned.every((u) => u.action === 'supervisor_review' && u.reasons.length > 0)).toBe(true);
    expect(res.meta.blockerCounts.jurisdiction).toBeGreaterThan(0);
  });
  it('a case is never silently dropped', () => {
    const { reviewers, cases } = buildSyntheticBacklog(3, 6, 120);
    const res = proposeAssignments(cases, reviewers);
    expect(res.assignments.length + res.unassigned.length).toBe(120);
  });
});

describe('allocation behaviour', () => {
  it('prefers the less loaded eligible reviewer', () => {
    const res = proposeAssignments([cs('c1')], [rv('r1', { load: 15 }), rv('r2', { load: 2 })]);
    expect(res.assignments[0].reviewerId).toBe('r2');
    expect(res.assignments[0].explanation).toMatch(/eligible/);
  });
  it('splits equal work evenly and rotates ties through a stable hash', () => {
    const cases = Array.from({ length: 10 }, (_, i) => cs(`c${i + 10}`));
    const res = proposeAssignments(cases, [rv('r1'), rv('r2')]);
    const counts = { r1: 0, r2: 0 };
    res.assignments.forEach((a) => { counts[a.reviewerId] += 1; });
    expect(counts).toEqual({ r1: 5, r2: 5 });
    // The first tie is not always r1 for every case id.
    const firsts = new Set(Array.from({ length: 12 }, (_, i) => proposeAssignments([cs(`cx${i + 10}`)], [rv('r1'), rv('r2')]).assignments[0].reviewerId));
    expect(firsts.size).toBe(2);
  });
  it('is deterministic and independent of input order', () => {
    const { reviewers, cases } = buildSyntheticBacklog(7, 10, 60);
    const a = proposeAssignments(cases, reviewers);
    const b = proposeAssignments([...cases].reverse(), [...reviewers].reverse());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(proposeAssignments(cases, reviewers))).toBe(JSON.stringify(a));
  });
  it('handles urgent cases first when capacity is short', () => {
    const res = proposeAssignments([cs('low', { severity: 1, effort: 5 }), cs('urgent', { severity: 5, effort: 5 })], [rv('r1', { capacity: 4, load: 0 })]);
    // capacity 4 * 1.25 = 5: only one case fits; the urgent one must win
    expect(res.assignments.map((a) => a.caseId)).toEqual(['urgent']);
    expect(res.unassigned.map((u) => u.caseId)).toEqual(['low']);
  });
  it('respects the hard cap for every reviewer on a large backlog', () => {
    const { reviewers, cases } = buildSyntheticBacklog(11, 8, 400);
    const res = proposeAssignments(cases, reviewers);
    const cap = new Map(reviewers.map((r) => [r.id, r]));
    res.fairness.perReviewer.forEach((p) => expect(p.utilisation).toBeLessThanOrEqual(DEFAULT_POLICY.hardCapacityShare + 1e-9));
    res.assignments.forEach((a) => {
      const c = cases.find((x) => x.id === a.caseId);
      const r = cap.get(a.reviewerId);
      expect(r.jurisdictions).toContain(c.jurisdiction);
      c.requiredSkills.forEach((s) => expect(r.skills).toContain(s));
    });
  });
  it('rebalancing narrows the gap and never breaks a constraint', () => {
    const { reviewers, cases } = buildSyntheticBacklog(5, 10, 100);
    const without = proposeAssignments(cases, reviewers, { policy: { ...DEFAULT_POLICY, version: 'no-rebalance', maxRebalanceMoves: 0 } });
    const withRb = proposeAssignments(cases, reviewers);
    expect(withRb.fairness.gini).toBeLessThanOrEqual(without.fairness.gini + 1e-9);
    expect(without.meta.rebalanceMoves).toBe(0);
    expect(withRb.assignments.length).toBe(without.assignments.length);
  });
  it('a skewed starting load evens out', () => {
    const reviewers = [rv('r1', { load: 18 }), rv('r2', { load: 0 }), rv('r3', { load: 0 })];
    const res = proposeAssignments(Array.from({ length: 12 }, (_, i) => cs(`k${i + 10}`)), reviewers);
    const utils = res.fairness.perReviewer.map((p) => p.utilisation);
    expect(Math.max(...utils) - Math.min(...utils)).toBeLessThan(0.35);
  });
  it('excludes reviewers on leave from the fairness spread', () => {
    const res = proposeAssignments([cs('c1')], [rv('r1'), rv('r2', { onLeave: true })]);
    expect(res.fairness.perReviewer.map((p) => p.reviewerId)).toEqual(['r1']);
  });
  it('rejects duplicates and bad inputs', () => {
    expect(() => proposeAssignments([cs('c1'), cs('c1')], [rv('r1')])).toThrow(/Duplicate case/);
    expect(() => proposeAssignments([cs('c1')], [rv('r1'), rv('r1')])).toThrow(/Duplicate reviewer/);
    expect(() => proposeAssignments('x', [])).toThrow(/cases/);
    expect(() => proposeAssignments([], 'x')).toThrow(/reviewers/);
    expect(() => proposeAssignments([], [], { policy: { ...DEFAULT_POLICY, version: '' } })).toThrow(/Invalid policy/);
    expect(proposeAssignments([], []).fairness.gini).toBe(0);
  });
});

describe('effort model', () => {
  const policy = { ...DEFAULT_POLICY, version: 'with-model', effortModel: { enabled: true, weight: 0.5 } };
  it('blends a valid estimate, sees only category and severity, falls back on error', () => {
    let seen;
    const model = { predict: (x) => { seen = Object.keys(x).sort(); return 10; } };
    const res = proposeAssignments([cs('c1', { effort: 2 })], [rv('r1')], { policy, effortModel: model });
    expect(res.assignments[0].effort).toBe(6);
    expect(seen).toEqual(['category', 'severity']);
    for (const predict of [() => { throw new Error('x'); }, () => NaN, () => 99]) {
      const r = proposeAssignments([cs('c1', { effort: 2 })], [rv('r1')], { policy, effortModel: { predict } });
      expect(r.assignments[0].effort).toBe(2);
      expect(r.meta.modelFailures).toBe(1);
    }
    expect(proposeAssignments([cs('c1', { effort: 2 })], [rv('r1')], { effortModel: model }).assignments[0].effort).toBe(2);
  });
});

describe('fairness metrics', () => {
  it('gini basics', () => {
    expect(gini([1, 1, 1, 1])).toBeCloseTo(0, 10);
    expect(gini([0, 0, 0, 10])).toBeCloseTo(0.75, 10);
    expect(gini([])).toBe(0);
    expect(gini([0, 0])).toBe(0);
  });
  it('flags a reviewer who receives mostly hard cases', () => {
    const reviewers = [rv('r1', { skills: ['water', 'special'] }), rv('r2'), rv('r3')];
    const cases = [
      ...Array.from({ length: 4 }, (_, i) => cs(`h${i + 10}`, { severity: 5, requiredSkills: ['special'], effort: 1 })),
      ...Array.from({ length: 8 }, (_, i) => cs(`e${i + 10}`, { severity: 1, effort: 1 })),
    ];
    const res = proposeAssignments(cases, reviewers);
    expect(res.fairness.hardCaseSkewReviewers).toContain('r1');
    expect(res.fairness.flagForReview).toBe(true);
  });
  it('allocation cannot depend on a group label because none is accepted', () => {
    const { reviewers, cases } = buildSyntheticBacklog(21, 8, 50);
    expect(() => proposeAssignments(cases, reviewers.map((r) => ({ ...r, gender: 'x' })))).toThrow(/data minimisation/);
    expect(() => proposeAssignments(cases.map((c) => ({ ...c, caste: 'x' })), reviewers)).toThrow(/data minimisation/);
    const a = proposeAssignments(cases, reviewers);
    const group = (id) => (Number(id.slice(-3)) % 2 ? 'g1' : 'g2');
    const mean = (g) => {
      const rows = a.fairness.perReviewer.filter((p) => group(p.reviewerId) === g);
      return rows.reduce((s, p) => s + p.utilisation, 0) / Math.max(1, rows.length);
    };
    // Evaluator-side check: group utilisation should be close; this is a report, not an input.
    expect(Math.abs(mean('g1') - mean('g2'))).toBeLessThan(0.2);
  });
  it('output carries ids and counts only', () => {
    const res = proposeAssignments([cs('c1')], [rv('r1')]);
    expect(Object.keys(res.assignments[0]).sort()).toEqual(['caseId', 'effort', 'eligibleReviewers', 'explanation', 'rebalancedFrom', 'rejectedBy', 'reviewerId', 'utilisationAfterAssignment']);
  });
});

describe('desk: policy versions, roles, decisions, requests, audit', () => {
  const makeDesk = () => { let t = 0; return createBalancerDesk({ now: () => (t += 1000) }); };
  const backlog = buildSyntheticBacklog(2, 6, 30);

  it('versions policy with rollback and reasons; enforces roles', () => {
    const d = makeDesk();
    const p2 = { ...DEFAULT_POLICY, version: 'balance-2', hardCapacityShare: 1.1 };
    expect(() => d.registerPolicy(sup, p2, 'supervisor is not an admin')).toThrow(/not allowed/);
    expect(() => d.registerPolicy(admin, p2, 'short')).toThrow(/reason/);
    d.registerPolicy(admin, p2, 'tighten the hard capacity');
    expect(() => d.registerPolicy(admin, p2, 'same version again here')).toThrow(/immutable/);
    expect(() => d.registerPolicy(admin, { ...p2, version: 'balance-3', weights: { load: 1, skillFit: 1 } }, 'invalid weights here')).toThrow(/Invalid policy/);
    d.activatePolicy(admin, 'balance-2', 'trial tighter capacity');
    expect(d.propose(sup, backlog.cases, backlog.reviewers).policyVersion).toBe('balance-2');
    expect(d.rollbackPolicy(admin, 'trial caused more unassigned')).toBe('balance-1');
    expect(d.propose(sup, backlog.cases, backlog.reviewers).policyVersion).toBe('balance-1');
    expect(() => d.rollbackPolicy(admin, 'nothing left to undo')).toThrow(/Nothing/);
    expect(() => d.activatePolicy(admin, 'nope', 'unknown version here')).toThrow(/Unknown/);
    expect(can('citizen', 'plan:run')).toBe(false);
    expect(() => d.propose({ id: 'x', role: 'citizen' }, [], [])).toThrow(/not allowed/);
  });
  it('supervisor accepts or overrides; overrides need a reason and cannot break hard constraints', () => {
    const d = makeDesk();
    const cases = [cs('c1')];
    const reviewers = [rv('r1'), rv('r2', { load: 10 }), rv('r3', { load: 5, conflictRefs: ['org-x'] })];
    const plan = d.propose(sup, cases, reviewers);
    expect(plan.assignments[0].reviewerId).toBe('r1');
    expect(d.decide(sup, plan, cases[0], reviewers[0], 'r1').override).toBe(false);
    expect(() => d.decide(sup, plan, cases[0], reviewers[1], 'r2', 'short')).toThrow(/reason/);
    expect(d.decide(sup, plan, cases[0], reviewers[1], 'r2', 'r2 has the local history on this').override).toBe(true);
    const conflicted = cs('c1', { conflictRefs: ['org-x'] });
    expect(() => d.decide(sup, plan, conflicted, reviewers[2], 'r3', 'trying to override a conflict')).toThrow(/cannot be overridden/);
    expect(() => d.decide(sup, plan, cases[0], reviewers[0], 'r2', 'record mismatch attempt')).toThrow(/match/);
    const actions = d.exportAudit(auditor).map((e) => e.action);
    expect(actions).toContain('assign.accept');
    expect(actions).toContain('assign.override');
  });
  it('citizens can request a different reviewer; staff resolve with a reason; no free text is kept', () => {
    const d = makeDesk();
    const id = d.requestReassignment({ id: 'citizen-9', role: 'citizen' }, { caseId: 'syn-c-0001', kind: 'conflict_of_interest' });
    expect(() => d.requestReassignment({ id: 'c', role: 'citizen' }, { caseId: 'syn-c-0001', kind: 'spite' })).toThrow(/kind/);
    expect(() => d.requestReassignment({ id: 'c', role: 'citizen' }, { caseId: '../x', kind: 'delay' })).toThrow(/case id/);
    expect(() => d.requestReassignment(sup, { caseId: 'syn-c-0001', kind: 'delay' })).toThrow(/not allowed/);
    expect(() => d.resolveRequest(sup, id, 'maybe', 'a valid reason is here')).toThrow(/Outcome/);
    d.resolveRequest(sup, id, 'granted', 'reviewer shares a declared tie');
    expect(() => d.resolveRequest(sup, id, 'granted', 'second attempt reason')).toThrow(/not open/);
    expect(JSON.stringify(d.exportAudit(auditor))).not.toContain('citizen-9');
  });
  it('reviewers can report overload with a reason', () => {
    const d = makeDesk();
    d.reportOverload({ id: 'syn-r-001', role: 'reviewer' }, 'three complex cases arrived this week');
    expect(d.overloadReports()).toBe(1);
    expect(() => d.reportOverload({ id: 'syn-r-001', role: 'reviewer' }, 'short')).toThrow(/reason/);
    expect(() => d.reportOverload(sup, 'supervisors use another path')).toThrow(/not allowed/);
  });
  it('audit chain detects tampering; aggregate export suppresses small cells', () => {
    const d = makeDesk();
    for (let i = 0; i < 6; i += 1) d.propose(sup, backlog.cases, backlog.reviewers);
    d.registerPolicy(admin, { ...DEFAULT_POLICY, version: 'balance-9' }, 'single registration');
    const rows = d.exportAudit(auditor);
    expect(d.verifyAuditChain(rows).ok).toBe(true);
    const edited = rows.map((r) => ({ ...r }));
    edited[1].detail = { ...edited[1].detail, unassigned: 0, assigned: 999 };
    expect(d.verifyAuditChain(edited)).toEqual({ ok: false, brokenAt: 2 });
    expect(d.verifyAuditChain([rows[0], rows[2]]).ok).toBe(false);
    const agg = d.exportAggregate(auditor, 5);
    expect(agg.find((r) => r.action === 'plan.run').count).toBe(6);
    expect(agg.find((r) => r.action === 'policy.register').count).toBeNull();
    expect(() => d.exportAggregate(auditor, 1)).toThrow(/k/);
    expect(() => d.exportAudit(sup)).toThrow(/not allowed/);
  });
});

describe('performance sanity', () => {
  it('allocates 2000 cases over 200 reviewers in a few seconds', () => {
    const { reviewers, cases } = buildSyntheticBacklog(9, 200, 2000);
    const t0 = Date.now();
    const res = proposeAssignments(cases, reviewers);
    expect(Date.now() - t0).toBeLessThan(15000);
    expect(res.assignments.length + res.unassigned.length).toBe(2000);
  });
  it('synthetic fixtures are seeded and labelled', () => {
    const a = buildSyntheticBacklog(4, 3, 3);
    expect(buildSyntheticBacklog(4, 3, 3)).toEqual(a);
    expect(a.reviewers.every((r) => r.id.startsWith('syn-r-'))).toBe(true);
    expect(a.cases.every((c) => c.id.startsWith('syn-c-'))).toBe(true);
  });
});
