import { describe, expect, it } from 'vitest';
import {
  ENGINE_VERSION,
  EligibilityPolicyError,
  LIMITS,
  createPolicyRegistry,
  detectConflicts,
  evaluate,
  requiredFields,
  sha256Hex,
  simulate,
  validateRuleSet,
  verifyAuditLog,
} from './versionedEligibilityPolicyService';

// Every rule set, service name, threshold and applicant below is SYNTHETIC and invented
// for these tests. None of it is a real scheme, law or eligibility limit.
const D = (s) => Date.parse(s);
const ASOF = D('2026-12-08');

const rs = (over = {}) => ({
  id: 'demo-rules',
  service: 'demo-service',
  version: 1,
  effectiveFrom: '2026-01-01',
  title: 'Demo service',
  evidenceLabels: { 'income-proof': 'Income certificate' },
  rule: {
    all: [
      { id: 'age', field: 'age', op: 'gte', value: 18, text: 'Applicant is 18 or older' },
      { id: 'income', field: 'income', op: 'lt', value: 100000, text: 'Yearly income is below the limit', evidence: 'income-proof' },
      { id: 'ward', field: 'ward', op: 'in', value: ['W1', 'W2'], text: 'Lives in a covered ward' },
    ],
  },
  ...over,
});
const valid = (over) => {
  const r = validateRuleSet(rs(over));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
};

const author = { id: 'auth-1', role: 'author' };
const approver = { id: 'appr-1', role: 'approver' };
const approver2 = { id: 'appr-2', role: 'approver' };
const officer = { id: 'off-1', role: 'officer' };
const officer2 = { id: 'off-2', role: 'officer' };

describe('sha256Hex', () => {
  it('matches published vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('validateRuleSet', () => {
  it('accepts a good rule set and reports the minimal field list', () => {
    const r = validateRuleSet(rs());
    expect(r.ok).toBe(true);
    expect(r.requiredFields).toEqual(['age', 'income', 'ward']);
    expect(r.value.effectiveFrom).toBe(D('2026-01-01'));
  });
  it('drops unknown keys', () => {
    const r = validateRuleSet({ ...rs(), secret: 'x', rule: { all: [{ id: 'a', field: 'age', op: 'gte', value: 1, text: 't', extra: 1 }] } });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.value)).not.toMatch(/secret|extra/);
  });
  const bad = [
    ['bad id', { id: 'a b' }, 'bad_id'],
    ['bad version', { version: 0 }, 'bad_version'],
    ['float version', { version: 1.5 }, 'bad_version'],
    ['bad date', { effectiveFrom: 'soon' }, 'bad_date'],
    ['end before start', { effectiveTo: '2025-01-01' }, 'not_after_from'],
    ['empty title', { title: ' ' }, 'bad_text'],
    ['control char title', { title: 'a\u0007b' }, 'bad_text'],
  ];
  it.each(bad)('rejects %s', (_n, patch, code) => {
    const r = validateRuleSet(rs(patch));
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code)).toContain(code);
  });
  const leaf = (o) => rs({ rule: { all: [{ id: 'x', field: 'age', op: 'gte', value: 1, text: 't', ...o }] } });
  it.each([
    [{ op: 'matches' }, 'bad_op'],
    [{ op: 'between', value: [5, 1] }, 'bad_value'],
    [{ op: 'between', value: [1] }, 'bad_value'],
    [{ op: 'in', value: [] }, 'bad_value'],
    [{ op: 'in', value: [{}] }, 'bad_value'],
    [{ op: 'lt', value: '5' }, 'bad_value'],
    [{ op: 'exists', value: 1 }, 'bad_value'],
    [{ field: '__proto__' }, 'bad_field'],
    [{ field: 'Age' }, 'bad_field'],
    [{ field: 'aadhaar' }, 'forbidden_field'],
    [{ field: 'fingerprint' }, 'forbidden_field'],
    [{ field: 'religion' }, 'sensitive_field_needs_legal_basis'],
    [{ evidence: 'a b' }, 'bad_evidence'],
    [{ text: '' }, 'bad_text'],
  ])('rejects leaf %j', (patch, code) => {
    const r = validateRuleSet(leaf(patch));
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code)).toContain(code);
  });
  it('allows a sensitive field only with a written legal basis', () => {
    expect(validateRuleSet(leaf({ field: 'category', op: 'eq', value: 'A', legalBasis: 'Synthetic example basis text' })).ok).toBe(true);
  });
  it('rejects duplicate leaf ids, ambiguous nodes, too deep and too large rule trees', () => {
    const dup = rs({ rule: { all: [{ id: 'x', field: 'a', op: 'exists', text: 't' }, { id: 'x', field: 'b', op: 'exists', text: 't' }] } });
    expect(validateRuleSet(dup).errors.map((e) => e.code)).toContain('duplicate_id');
    expect(validateRuleSet(rs({ rule: { all: [{ id: 'x', field: 'a', op: 'exists', text: 't' }], any: [] } })).errors.map((e) => e.code)).toContain('ambiguous_node');
    let deep = { id: 'leaf', field: 'a', op: 'exists', text: 't' };
    for (let i = 0; i < LIMITS.maxDepth + 1; i += 1) deep = { not: deep };
    expect(validateRuleSet(rs({ rule: deep })).errors.map((e) => e.code)).toContain('too_deep');
    const wide = { all: Array.from({ length: LIMITS.maxNodes + 5 }, (_, i) => ({ id: `n${i}`, field: 'a', op: 'exists', text: 't' })) };
    expect(validateRuleSet(rs({ rule: wide })).ok).toBe(false);
  });
  it('rejects non-objects', () => {
    for (const x of [null, 'x', 5, [], undefined]) expect(validateRuleSet(x).ok).toBe(false);
  });
});

describe('evaluate', () => {
  const set = valid();
  const person = { age: 30, income: 50000, ward: 'W1', evidence: ['income-proof'] };
  it('reports matched criteria, version and effective date', () => {
    const r = evaluate(set, person, { asOf: ASOF });
    expect(r.outcome).toBe('meets_criteria');
    expect(r.matched.map((m) => m.id)).toEqual(['age', 'income', 'ward']);
    expect(r.ruleVersion).toBe(1);
    expect(r.effectiveFrom).toBe('2026-01-01');
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.requiresHumanDecision).toBe(true);
    expect(r.explanation.at(-1).code).toBe('advisory');
  });
  it('a failed criterion gives "does not meet", never a denial', () => {
    const r = evaluate(set, { ...person, age: 17 }, { asOf: ASOF });
    expect(r.outcome).toBe('does_not_meet_criteria');
    expect(r.unmet.map((m) => m.id)).toEqual(['age']);
    expect(r.requiresHumanDecision).toBe(true);
    expect(r.appealPath).toMatch(/review/i);
    expect(r.explanation[0].text).toMatch(/not a denial/);
  });
  it('missing fields make the result "needs information", not "does not meet"', () => {
    const r = evaluate(set, { age: 30, evidence: [] }, { asOf: ASOF });
    expect(r.outcome).toBe('needs_information');
    expect(r.missingFields).toEqual(['income', 'ward']);
  });
  it('a failed criterion wins over unknown ones', () => {
    expect(evaluate(set, { age: 10 }, { asOf: ASOF }).outcome).toBe('does_not_meet_criteria');
  });
  it('lists missing evidence by label', () => {
    const r = evaluate(set, { age: 30, income: 5, ward: 'W2' }, { asOf: ASOF });
    expect(r.outcome).toBe('needs_information');
    expect(r.missingEvidence).toEqual(['income-proof']);
    expect(r.explanation.some((e) => /Income certificate/.test(e.text))).toBe(true);
  });
  it('handles exact boundaries', () => {
    expect(evaluate(set, { ...person, age: 18 }, { asOf: ASOF }).outcome).toBe('meets_criteria');
    expect(evaluate(set, { ...person, income: 99999.99 }, { asOf: ASOF }).outcome).toBe('meets_criteria');
    expect(evaluate(set, { ...person, income: 100000 }, { asOf: ASOF }).outcome).toBe('does_not_meet_criteria');
  });
  it('respects effective dates', () => {
    const limited = valid({ effectiveTo: '2026-06-01' });
    expect(evaluate(limited, person, { asOf: D('2025-12-31') }).outcome).toBe('not_in_effect');
    expect(evaluate(limited, person, { asOf: D('2026-01-01') }).outcome).toBe('meets_criteria');
    expect(evaluate(limited, person, { asOf: D('2026-06-01') }).outcome).toBe('not_in_effect');
  });
  it('requires asOf', () => {
    expect(() => evaluate(set, person, {})).toThrow(EligibilityPolicyError);
  });
  it('ML-extracted values are unknown until a person confirms them', () => {
    const ml = { ...person, age: { value: 10, source: 'ml_extracted', confidence: 0.99 } };
    const r = evaluate(set, ml, { asOf: ASOF });
    expect(r.outcome).toBe('needs_information');
    expect(r.needsConfirmation).toEqual(['age']);
    expect(r.unmet).toEqual([]);
    const confirmed = { ...person, age: { value: 10, source: 'ml_extracted', confirmed: true } };
    expect(evaluate(set, confirmed, { asOf: ASOF }).outcome).toBe('does_not_meet_criteria');
    const high = { ...person, age: { value: 40, source: 'ml_extracted', confidence: 1 } };
    expect(evaluate(set, high, { asOf: ASOF }).outcome).not.toBe('meets_criteria');
  });
  it('treats wrong types as a problem to fix, not as a failure', () => {
    const r = evaluate(set, { ...person, age: 'thirty' }, { asOf: ASOF });
    expect(r.outcome).toBe('needs_information');
    expect(r.invalidFields).toEqual(['age']);
    expect(evaluate(set, { ...person, age: NaN }, { asOf: ASOF }).invalidFields).toEqual(['age']);
    expect(evaluate(set, { ...person, ward: { x: 1 } }, { asOf: ASOF }).invalidFields).toEqual(['ward']);
  });
  it('ignores inherited keys and extra applicant fields', () => {
    const r = evaluate(set, Object.create({ age: 30 }), { asOf: ASOF });
    expect(r.missingFields).toContain('age');
    const extra = evaluate(set, { ...person, religion: 'x', aadhaar: '1' }, { asOf: ASOF });
    expect(JSON.stringify(extra)).not.toMatch(/religion|aadhaar/);
  });
  it('survives null and junk applicants', () => {
    for (const a of [null, undefined, 5, 'x', []]) expect(evaluate(set, a, { asOf: ASOF }).outcome).toBe('needs_information');
  });
  it('supports any, not, exists, notExists, neq, notIn, between, eq', () => {
    const s = valid({
      rule: {
        all: [
          { any: [{ id: 'a1', field: 'a', op: 'eq', value: 'x', text: 'a is x' }, { id: 'a2', field: 'b', op: 'between', value: [1, 3], text: 'b in range' }] },
          { not: { id: 'n1', field: 'c', op: 'exists', text: 'c present' } },
          { id: 'n2', field: 'd', op: 'neq', value: 'z', text: 'd not z' },
          { id: 'n3', field: 'e', op: 'notIn', value: [1, 2], text: 'e not listed' },
          { id: 'n4', field: 'f', op: 'notExists', text: 'f absent' },
        ],
      },
    });
    expect(evaluate(s, { a: 'x', d: 'q', e: 3 }, { asOf: ASOF }).outcome).toBe('meets_criteria');
    expect(evaluate(s, { a: 'y', b: 2, d: 'q', e: 3 }, { asOf: ASOF }).outcome).toBe('meets_criteria');
    expect(evaluate(s, { a: 'y', b: 9, d: 'q', e: 3 }, { asOf: ASOF }).outcome).toBe('does_not_meet_criteria');
    expect(evaluate(s, { a: 'x', c: 1, d: 'q', e: 3 }, { asOf: ASOF }).outcome).toBe('does_not_meet_criteria');
  });
  it('is deterministic and pure', () => {
    const copy = JSON.parse(JSON.stringify(person));
    expect(evaluate(set, person, { asOf: ASOF })).toEqual(evaluate(set, person, { asOf: ASOF }));
    expect(person).toEqual(copy);
  });
  it('accepts a replacement message catalog', () => {
    const r = evaluate(set, person, { asOf: ASOF, messages: { met: 'MET-X' } });
    expect(r.explanation.some((e) => e.text.startsWith('MET-X'))).toBe(true);
  });
  it('requiredFields supports data minimisation', () => {
    expect(requiredFields(set)).toEqual(['age', 'income', 'ward']);
  });
});

describe('simulation', () => {
  const v1 = valid();
  const v2 = valid({ version: 2, rule: { all: [{ id: 'age', field: 'age', op: 'gte', value: 21, text: 'Applicant is 21 or older' }] } });
  const fixtures = [
    { name: 'adult-19', applicant: { age: 19, income: 1, ward: 'W1', evidence: ['income-proof'] }, expected: 'meets_criteria' },
    { name: 'adult-25', applicant: { age: 25, income: 1, ward: 'W1', evidence: ['income-proof'] }, expected: 'meets_criteria' },
    { name: 'minor', applicant: { age: 5 }, expected: 'meets_criteria' },
    { name: 'empty', applicant: {} },
  ];
  it('counts outcomes, flags expectation mismatches and shows version differences', () => {
    const r = simulate(v2, fixtures, { asOf: ASOF, compareWith: v1 });
    expect(r.counts.meets_criteria).toBe(1);
    expect(r.mismatches.map((m) => m.name)).toEqual(['adult-19', 'minor']);
    expect(r.changed.map((c) => c.name)).toContain('adult-19');
    expect(r.changed.find((c) => c.name === 'adult-19')).toEqual({ name: 'adult-19', from: 'meets_criteria', to: 'does_not_meet_criteria' });
  });
  it('limits fixtures', () => {
    expect(() => simulate(v1, 'no', { asOf: ASOF })).toThrow(EligibilityPolicyError);
    expect(() => simulate(v1, new Array(LIMITS.maxFixtures + 1).fill({}), { asOf: ASOF })).toThrow(/at most/);
  });
});

describe('conflict detection', () => {
  const codes = (list) => list.map((c) => c.code);
  it('finds an empty numeric range and contradictory equalities', () => {
    const a = valid({ rule: { all: [{ id: 'g', field: 'age', op: 'gt', value: 60, text: 't' }, { id: 'l', field: 'age', op: 'lt', value: 30, text: 't' }] } });
    expect(codes(detectConflicts([a]))).toContain('empty_range');
    const b = valid({ rule: { all: [{ id: 'e1', field: 'w', op: 'eq', value: 'a', text: 't' }, { id: 'e2', field: 'w', op: 'eq', value: 'b', text: 't' }] } });
    expect(codes(detectConflicts([b]))).toContain('contradictory_equality');
  });
  it('treats equal exclusive bounds as empty but equal inclusive bounds as fine', () => {
    const mk = (o1, o2) => valid({ rule: { all: [{ id: 'g', field: 'age', op: o1, value: 5, text: 't' }, { id: 'l', field: 'age', op: o2, value: 5, text: 't' }] } });
    expect(codes(detectConflicts([mk('gte', 'lte')]))).not.toContain('empty_range');
    expect(codes(detectConflicts([mk('gt', 'lte')]))).toContain('empty_range');
  });
  it('does not flag alternatives inside any', () => {
    const s = valid({ rule: { any: [{ id: 'e1', field: 'w', op: 'eq', value: 'a', text: 't' }, { id: 'e2', field: 'w', op: 'eq', value: 'b', text: 't' }] } });
    expect(detectConflicts([s])).toEqual([]);
  });
  it('finds ambiguous dates, duplicate versions and overlaps across versions', () => {
    const a = valid();
    const same = valid({ version: 2 });
    expect(codes(detectConflicts([a, same]))).toContain('ambiguous_effective_date');
    expect(codes(detectConflicts([a, a]))).toContain('duplicate_version');
    const later = valid({ version: 2, effectiveFrom: '2026-06-01' });
    const found = detectConflicts([a, later]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: 'warning', code: 'overlapping_effective_periods' });
    const closed = valid({ effectiveTo: '2026-06-01' });
    expect(detectConflicts([closed, later])).toEqual([]);
  });
  it('finds applicants who meet two services declared mutually exclusive', () => {
    const a = valid({ service: 'svc-a' });
    const b = valid({ service: 'svc-b', id: 'other-rules' });
    const fixtures = [{ name: 'both', applicant: { age: 30, income: 1, ward: 'W1', evidence: ['income-proof'] } }, { name: 'none', applicant: {} }];
    const found = detectConflicts([a, b], { mutuallyExclusive: [['svc-a', 'svc-b']], fixtures, asOf: ASOF });
    expect(found).toEqual([{ severity: 'error', code: 'mutually_exclusive_both_met', services: ['svc-a', 'svc-b'], fixtures: ['both'] }]);
  });
});

describe('policy registry', () => {
  function setup() {
    let t = ASOF;
    const reg = createPolicyRegistry({ now: () => (t += 1000) });
    reg.publish(author, rs());
    reg.approve(approver, 'demo-service', 1, 'Reviewed against the synthetic source');
    return reg;
  }
  it('a draft has no effect until a different person approves it', () => {
    const reg = createPolicyRegistry();
    reg.publish(author, rs());
    expect(reg.activeAt('demo-service', ASOF)).toBeNull();
    expect(() => reg.approve({ id: 'auth-1', role: 'approver' }, 'demo-service', 1, 'self approve')).toThrow(/author cannot approve/);
    reg.approve(approver, 'demo-service', 1, 'Looks right to me');
    expect(reg.activeAt('demo-service', ASOF).version).toBe(1);
    expect(() => reg.approve(approver, 'demo-service', 1, 'again again')).toThrow(/approved/);
  });
  it('enforces roles and logs denials', () => {
    const reg = createPolicyRegistry();
    expect(() => reg.publish(approver, rs())).toThrow(/not allowed/);
    expect(() => reg.publish(null, rs())).toThrow(/not allowed/);
    expect(() => reg.publish({ id: 'x', role: 'root' }, rs())).toThrow(/not allowed/);
    expect(reg.auditLog().filter((e) => e.type === 'denied')).toHaveLength(3);
  });
  it('rejects invalid and duplicate versions', () => {
    const reg = setup();
    expect(() => reg.publish(author, { ...rs(), version: 'x' })).toThrow(/validation/);
    expect(() => reg.publish(author, rs())).toThrow(/immutable/);
  });
  it('blocks approval when conflicts of severity error exist', () => {
    const reg = setup();
    reg.publish(author, rs({ version: 2 }));
    let err;
    try {
      reg.approve(approver, 'demo-service', 2, 'same start date');
    } catch (e) {
      err = e;
    }
    expect(err.code).toBe('conflict');
    expect(err.conflicts[0].code).toBe('ambiguous_effective_date');
    expect(reg.get('demo-service', 2).status).toBe('draft');
  });
  it('selects the version in effect on the date asked', () => {
    const reg = setup();
    reg.publish(author, rs({ version: 2, effectiveFrom: '2026-07-01', rule: { all: [{ id: 'age', field: 'age', op: 'gte', value: 21, text: 'Applicant is 21 or older' }] } }));
    reg.approve(approver, 'demo-service', 2, 'New limit from July');
    expect(reg.activeAt('demo-service', D('2026-03-01')).version).toBe(1);
    expect(reg.activeAt('demo-service', D('2026-12-01')).version).toBe(2);
    expect(reg.activeAt('demo-service', D('2025-01-01'))).toBeNull();
    expect(reg.activeAt('unknown', ASOF)).toBeNull();
  });
  it('rolls back by publishing a new version that copies an older one', () => {
    const reg = setup();
    reg.publish(author, rs({ version: 2, effectiveFrom: '2026-07-01', rule: { all: [{ id: 'age', field: 'age', op: 'gte', value: 21, text: 'Applicant is 21 or older' }] } }));
    reg.approve(approver, 'demo-service', 2, 'New limit from July');
    const r = reg.rollback(approver2, 'demo-service', 1, '2026-12-01', 'Version 2 was wrong');
    expect(r).toMatchObject({ version: 3, rollbackOf: 1 });
    expect(reg.activeAt('demo-service', D('2026-12-05')).rule.all[0].value).toBe(18);
    expect(reg.activeAt('demo-service', D('2026-09-01')).version).toBe(2);
    expect(reg.history('demo-service').map((h) => h.version)).toEqual([1, 2, 3]);
    expect(() => reg.rollback(author, 'demo-service', 1, '2026-12-01', 'not allowed')).toThrow(/not allowed/);
    expect(() => reg.rollback(approver, 'demo-service', 9, '2026-12-01', 'no such version')).toThrow(/required/);
    expect(() => reg.rollback(approver, 'demo-service', 1, '2026-12-01', '')).toThrow(/reason/);
  });
  it('withdrawn versions stop applying', () => {
    const reg = setup();
    reg.withdraw(approver, 'demo-service', 1, 'Found an error');
    expect(reg.activeAt('demo-service', ASOF)).toBeNull();
    expect(() => reg.withdraw(approver, 'demo-service', 1, 'twice over')).toThrow(/already/);
  });
  it('evaluateFor logs outcome and ids only, never applicant values', () => {
    const reg = setup();
    const r = reg.evaluateFor('demo-service', 'applicant-9', { age: 31337, income: 5, ward: 'W1', evidence: ['income-proof'] }, ASOF);
    expect(r.outcome).toBe('meets_criteria');
    const log = JSON.stringify(reg.auditLog());
    expect(log).not.toMatch(/31337/);
    expect(log).toMatch(/applicant-9/);
    expect(reg.evaluateFor('nope', 'a1', {}, ASOF).outcome).toBe('no_policy');
  });
  it('records a human decision, appeal and a different officer resolving it', () => {
    const reg = setup();
    reg.recordDecision(officer, 'app-1', 'demo-service', 1, 'denied', 'Income proof was missing');
    expect(() => reg.recordDecision(officer, 'app-1', 'demo-service', 1, 'maybe', 'unknown value')).toThrow(/decision must be/);
    const owner = { id: 'cit-1', role: 'citizen', applicantRef: 'app-1' };
    expect(() => reg.appeal({ ...owner, applicantRef: 'app-2' }, 'app-1', 'demo-service', 'not my case')).toThrow(/only the applicant/);
    reg.appeal(owner, 'app-1', 'demo-service', 'I have the certificate');
    expect(() => reg.appeal(owner, 'app-1', 'demo-service', 'again please')).toThrow(/already open/);
    expect(() => reg.resolveAppeal(officer, 'app-1', 'demo-service', 'overturned', 'same officer')).toThrow(/different officer/);
    const d = reg.resolveAppeal(officer2, 'app-1', 'demo-service', 'overturned', 'Certificate was valid');
    expect(d.appeal.status).toBe('overturned');
    expect(() => reg.resolveAppeal(officer2, 'app-1', 'demo-service', 'upheld', 'closed already')).toThrow(/no open appeal/);
    expect(() => reg.appeal(owner, 'zzz', 'demo-service', 'nothing here')).toThrow(/no decision/);
  });
  it('audit log is hash chained and tamper evident', () => {
    const reg = setup();
    reg.evaluateFor('demo-service', 'a1', {}, ASOF);
    const log = reg.auditLog();
    expect(log.map((e) => e.type)).toEqual(['published', 'approved', 'evaluated']);
    expect(verifyAuditLog(log).ok).toBe(true);
    const bad = log.map((e) => ({ ...e }));
    bad[0].actorId = 'mallory';
    expect(verifyAuditLog(bad)).toEqual({ ok: false, brokenAt: 0 });
    expect(verifyAuditLog([log[0], log[2]]).ok).toBe(false);
  });
  it('returns copies so callers cannot edit history', () => {
    const reg = setup();
    reg.activeAt('demo-service', ASOF).rule.all[0].value = 1;
    expect(reg.activeAt('demo-service', ASOF).rule.all[0].value).toBe(18);
  });
});
