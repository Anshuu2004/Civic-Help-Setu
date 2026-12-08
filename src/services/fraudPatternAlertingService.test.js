import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  FraudAlertError,
  alertRateByGroup,
  buildSyntheticTransactions,
  can,
  createAlertDesk,
  detectPatterns,
  mad,
  median,
  robustZ,
  sha256Hex,
  validatePolicy,
  validateTransaction,
} from './fraudPatternAlertingService';

// All transactions are synthetic and invented. Nothing describes a real person or office.
const DATA = buildSyntheticTransactions(11, 600);
const POLICY = { ...DEFAULT_POLICY, version: 'fraud-test', nearLimit: { ...DEFAULT_POLICY.nearLimit, limits: DATA.limits } };
const analyst = { id: 'staff-analyst', role: 'analyst' };
const inv1 = { id: 'staff-inv-1', role: 'investigator' };
const sup1 = { id: 'staff-sup-1', role: 'supervisor' };
const sup2 = { id: 'staff-sup-2', role: 'supervisor' };
const admin = { id: 'staff-admin', role: 'admin' };
const auditor = { id: 'staff-audit', role: 'auditor' };
const subject = { id: 'subject-x', role: 'subject' };

const txn = (id, over = {}) => ({ id, service: 'syn-permit', operatorRef: 'ref_op0001', subjectRef: 'ref_sb000001', amount: 100, at: 0, ...over });

function desk() {
  let t = Date.parse('2026-12-08T09:00:00Z');
  const d = createAlertDesk({ now: () => t });
  d.tick = (ms) => { t += ms; };
  d.registerPolicy(admin, POLICY, 'use the synthetic limits for tests');
  d.activatePolicy(admin, 'fraud-test', 'activate the test policy');
  return d;
}

describe('hash helper and robust statistics', () => {
  it('sha256 matches node:crypto', () => {
    for (const t of ['', 'abc', 'q'.repeat(130)]) expect(sha256Hex(t)).toBe(createHash('sha256').update(t).digest('hex'));
  });
  it('median, mad and modified z', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(Number.isNaN(median([]))).toBe(true);
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
    expect(robustZ(100, 3, 1)).toBeCloseTo(0.6745 * 97, 6);
    expect(Number.isFinite(robustZ(5, 5, 0))).toBe(true);
  });
  it('robust statistics are not fooled by one huge value', () => {
    const base = Array.from({ length: 50 }, (_, i) => 100 + (i % 5));
    const med = median([...base, 1e6]);
    expect(med).toBeLessThan(105);
    expect(mad([...base, 1e6])).toBeLessThan(5);
  });
});

describe('validation and data minimisation', () => {
  it('accepts a transaction and defaults optional fields', () => {
    expect(validateTransaction({ id: 'syn-1', service: 'syn-permit', subjectRef: 'ref_abc123', amount: 5, at: 1 }).operatorRef).toBeNull();
  });
  it.each(['name', 'phone', 'email', 'address', 'aadhaar', 'bank', 'account', 'card', 'ip', 'device', 'location', 'gender', 'caste'])('refuses %s', (f) => {
    expect(() => validateTransaction({ ...txn('syn-1'), [f]: 'x' })).toThrow(/data minimisation/);
  });
  it('rejects unknown fields, raw identifiers and bad numbers', () => {
    expect(() => validateTransaction({ ...txn('syn-1'), note: 'x' })).toThrow(/Unknown/);
    expect(() => validateTransaction(txn('syn-1', { subjectRef: '9876543210' }))).toThrow(/pseudonymous/);
    expect(() => validateTransaction(txn('syn-1', { subjectRef: 'ref_ab' }))).toThrow(/pseudonymous/);
    expect(() => validateTransaction(txn('syn-1', { operatorRef: 'jane' }))).toThrow(/pseudonymous/);
    expect(() => validateTransaction(txn('syn-1', { amount: -1 }))).toThrow(/amount/);
    expect(() => validateTransaction(txn('syn-1', { amount: NaN }))).toThrow(/amount/);
    expect(() => validateTransaction(txn('syn-1', { at: 'now' }))).toThrow(/at/);
    expect(() => validateTransaction(txn('x'))).toThrow(/id/);
    expect(() => validateTransaction(txn('syn-1', { service: 'Bad Svc' }))).toThrow(/service/);
    expect(() => validateTransaction(null)).toThrow(FraudAlertError);
  });
  it('validates policy', () => {
    expect(validatePolicy(DEFAULT_POLICY)).toEqual([]);
    expect(validatePolicy({ ...DEFAULT_POLICY, minHistory: 3 }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, amount: { enabled: true, robustZ: 0.5 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, nearLimit: { ...DEFAULT_POLICY.nearLimit, limits: { a: -1 } } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, ml: { enabled: true, weight: 0.9 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, retentionDays: 0 }).length).toBe(1);
    expect(validatePolicy(null)).toHaveLength(1);
  });
  it('detectPatterns rejects duplicates, oversize and bad policy', () => {
    expect(() => detectPatterns([txn('syn-1'), txn('syn-1')])).toThrow(/Duplicate/);
    expect(() => detectPatterns('x')).toThrow(/list/);
    expect(() => detectPatterns([], { policy: { ...DEFAULT_POLICY, version: '' } })).toThrow(/Invalid policy/);
  });
});

describe('detectors on seeded synthetic data with injected patterns', () => {
  const res = detectPatterns(DATA.txns, { policy: POLICY });
  const idsOf = (d) => new Set(res.alerts.filter((a) => a.detector === d).flatMap((a) => a.transactionIds));

  it('finds each injected pattern', () => {
    expect(idsOf('amount').has('syn-inj-amount')).toBe(true);
    DATA.injected.velocity.forEach((id) => expect(idsOf('velocity').has(id)).toBe(true));
    DATA.injected.duplicate.forEach((id) => expect(idsOf('duplicate').has(id)).toBe(true));
    const near = idsOf('nearLimit');
    expect(DATA.injected.nearLimit.filter((id) => near.has(id)).length).toBe(30);
  });
  it('raises few alerts on ordinary traffic (false-positive control)', () => {
    const ordinary = DATA.txns.filter((t) => !t.id.startsWith('syn-inj'));
    const clean = detectPatterns(ordinary, { policy: POLICY });
    expect(clean.alerts.length).toBeLessThanOrEqual(3);
    expect(clean.meta.transactions).toBe(ordinary.length);
  });
  it('every alert is a confidential lead with evidence, benign explanations and a note', () => {
    res.alerts.forEach((a) => {
      expect(a.status).toBe('lead');
      expect(a.confidential).toBe(true);
      expect(a.benignExplanations.length).toBeGreaterThan(0);
      expect(a.note).toMatch(/not a finding/);
      expect(a.score).toBeGreaterThanOrEqual(0);
      expect(a.score).toBeLessThanOrEqual(1);
      expect(['low', 'medium', 'high']).toContain(a.severity);
      expect(a.id).toMatch(/^alr_[0-9a-f]{12}$/);
    });
    expect(res.alerts.every((a) => !('action' in a))).toBe(true);
  });
  it('is deterministic and independent of input order', () => {
    const rev = detectPatterns([...DATA.txns].reverse(), { policy: POLICY });
    expect(JSON.stringify(rev)).toBe(JSON.stringify(res));
  });
  it('small services are not judged on amount (minHistory)', () => {
    const few = Array.from({ length: 10 }, (_, i) => txn(`syn-f${i}`, { subjectRef: `ref_sb${100000 + i}`, amount: i === 9 ? 1e6 : 100 + i }));
    expect(detectPatterns(few, { policy: POLICY }).alerts.filter((a) => a.detector === 'amount')).toHaveLength(0);
  });
  it('a flat series still flags a different value without dividing by zero', () => {
    const flat = Array.from({ length: 40 }, (_, i) => txn(`syn-g${i}`, { subjectRef: `ref_sb${200000 + i}`, amount: 100, at: i * 1000 }));
    flat.push(txn('syn-odd', { subjectRef: 'ref_sb299999', amount: 150, at: 99999 }));
    const a = detectPatterns(flat, { policy: POLICY }).alerts.filter((x) => x.detector === 'amount');
    expect(a).toHaveLength(1);
    expect(a[0].transactionIds).toEqual(['syn-odd']);
  });
  it('duplicate boundary: two repeats are fine, three inside the window alert, spread beyond the window do not', () => {
    const mk = (n, gap) => Array.from({ length: n }, (_, i) => txn(`syn-d${n}-${gap}-${i}`, { amount: 55, at: i * gap }));
    expect(detectPatterns(mk(2, 1000), { policy: POLICY }).alerts.filter((a) => a.detector === 'duplicate')).toHaveLength(0);
    expect(detectPatterns(mk(3, 1000), { policy: POLICY }).alerts.filter((a) => a.detector === 'duplicate')).toHaveLength(1);
    expect(detectPatterns(mk(3, 25 * 3600 * 1000), { policy: POLICY }).alerts.filter((a) => a.detector === 'duplicate')).toHaveLength(0);
  });
  it('near-limit needs enough volume and a configured limit', () => {
    const near = Array.from({ length: 8 }, (_, i) => txn(`syn-n${i}`, { subjectRef: `ref_sb${300000 + i}`, amount: 498, at: i * 1000 }));
    expect(detectPatterns(near, { policy: POLICY }).alerts.filter((a) => a.detector === 'nearLimit')).toHaveLength(0);
    const noLimit = detectPatterns(DATA.txns, { policy: DEFAULT_POLICY });
    expect(noLimit.alerts.filter((a) => a.detector === 'nearLimit')).toHaveLength(0);
  });
  it('detectors can be disabled', () => {
    const off = detectPatterns(DATA.txns, { policy: { ...POLICY, version: 'off', amount: { enabled: false, robustZ: 3.5 }, velocity: { enabled: false, robustZ: 4, minCount: 5 }, duplicate: { enabled: false, minRepeats: 3 }, nearLimit: { ...POLICY.nearLimit, enabled: false } } });
    expect(off.alerts).toHaveLength(0);
  });
  it('the alert budget caps the list and counts the rest', () => {
    const capped = detectPatterns(DATA.txns, { policy: { ...POLICY, version: 'cap', maxAlertsPerRun: 2 } });
    expect(capped.alerts).toHaveLength(2);
    expect(capped.meta.suppressedByBudget).toBe(res.meta.raised - 2);
    expect(capped.alerts[0].score).toBeGreaterThanOrEqual(capped.alerts[1].score);
  });
  it('a model can only re-rank existing alerts and falls back on error', () => {
    const policy = { ...POLICY, version: 'ml', ml: { enabled: true, weight: 0.3 } };
    let seen;
    const ok = detectPatterns(DATA.txns, { policy, model: { score: (x) => { seen = Object.keys(x).sort(); return 1; } } });
    expect(ok.alerts.length).toBe(res.alerts.length);
    expect(seen).toEqual(['detector', 'ruleScore']);
    expect(ok.alerts.every((a) => a.mlScore === 1)).toBe(true);
    const bad = detectPatterns(DATA.txns, { policy, model: { score: () => NaN } });
    expect(bad.meta.modelFailures).toBe(bad.alerts.length === 0 ? 0 : res.meta.raised);
    expect(bad.alerts.map((a) => a.id).sort()).toEqual(res.alerts.map((a) => a.id).sort());
    const none = detectPatterns([], { policy, model: { score: () => 1 } });
    expect(none.alerts).toHaveLength(0);
  });
});

describe('fairness evaluation', () => {
  it('alert rate by group is an evaluator report; the detectors never see a group', () => {
    const res = detectPatterns(DATA.txns, { policy: POLICY });
    const group = (ref) => (Number(ref.replace(/\D/g, '')) % 2 ? 'g1' : 'g2');
    const r = alertRateByGroup(DATA.txns, res.alerts, group);
    expect(r.rows.map((x) => x.group)).toEqual(['g1', 'g2']);
    expect(typeof r.flagForReview).toBe('boolean');
    const skew = alertRateByGroup([txn('a1', { subjectRef: 'ref_sb000001' }), txn('a2', { subjectRef: 'ref_sb000002' })], [{ transactionIds: ['a1'] }], (ref) => ref.slice(-1));
    expect(skew.ratio).toBe(0);
    expect(skew.flagForReview).toBe(true);
    expect(alertRateByGroup([], [], () => 'g').ratio).toBe(1);
    expect(() => detectPatterns(DATA.txns.map((t) => ({ ...t, gender: 'x' })), { policy: POLICY })).toThrow(/data minimisation/);
  });
});

describe('desk: confidential leads and human investigation', () => {
  function withLeads() {
    const d = desk();
    const summary = d.run(analyst, DATA.txns);
    expect(summary.newLeads).toBeGreaterThan(0);
    const leads = d.listLeads(inv1);
    return { d, leads };
  }

  it('analysts get counts only; leads are visible to investigators and supervisors, and viewing is logged', () => {
    const d = desk();
    const summary = d.run(analyst, DATA.txns);
    expect(JSON.stringify(summary)).not.toMatch(/ref_|syn-inj/);
    expect(() => d.listLeads(analyst)).toThrow(/not allowed/);
    expect(() => d.listLeads(auditor)).toThrow(/not allowed/);
    expect(() => d.listLeads(subject)).toThrow(/not allowed/);
    const rows = d.listLeads(inv1);
    d.viewLead(sup1, rows[0].id);
    const actions = d.exportAudit(auditor).map((e) => e.action);
    expect(actions).toContain('lead.list');
    expect(actions).toContain('lead.view');
    expect(() => d.viewLead(inv1, 'alr_missing')).toThrow(/Unknown/);
  });
  it('audit rows never contain subject or operator references', () => {
    const { d, leads } = withLeads();
    d.triage(inv1, leads[0].id, 'investigate', 'checking the evidence trail');
    expect(JSON.stringify(d.exportAudit(auditor))).not.toMatch(/ref_(sb|op)/);
  });
  it('re-running detection does not duplicate leads', () => {
    const { d } = withLeads();
    const n = d.leadCount();
    expect(d.run(analyst, DATA.txns).newLeads).toBe(0);
    expect(d.leadCount()).toBe(n);
  });
  it('full path: triage, finding, a different second reviewer, referral to a human authority', () => {
    const { d, leads } = withLeads();
    const id = leads[0].id;
    expect(() => d.triage(inv1, id, 'investigate', 'short')).toThrow(/reason/);
    expect(() => d.triage(inv1, id, 'maybe', 'a valid reason is here')).toThrow(/Decision/);
    expect(() => d.recordFinding(inv1, id, 'substantiated', 'finding before triage')).toThrow(/not under investigation/);
    d.triage(inv1, id, 'investigate', 'pattern needs a closer look');
    expect(() => d.triage(inv1, id, 'dismiss', 'second triage attempt')).toThrow(/not awaiting/);
    expect(() => d.recordFinding(inv1, id, 'guilty', 'not an allowed finding')).toThrow(/Unknown finding/);
    d.recordFinding(inv1, id, 'substantiated', 'records match the pattern and no benign cause found');
    expect(d.viewLead(sup1, id).status).toBe('pending_second_review');
    expect(() => d.secondReview({ id: inv1.id, role: 'supervisor' }, id, 'confirm', 'same person confirming')).toThrow(/different person/);
    expect(() => d.secondReview(sup1, id, 'maybe', 'a valid reason is here')).toThrow(/Decision/);
    d.secondReview(sup1, id, 'confirm', 'evidence reviewed independently');
    const done = d.viewLead(sup1, id);
    expect(done.status).toBe('referred');
    expect(done.referral).toMatchObject({ to: 'human_authority', automated: false });
  });
  it('unfounded and inconclusive findings close the lead; a rejected review closes it too', () => {
    const { d, leads } = withLeads();
    d.triage(inv1, leads[0].id, 'investigate', 'looking at the first lead');
    d.recordFinding(inv1, leads[0].id, 'unfounded', 'benign explanation confirmed');
    expect(d.viewLead(inv1, leads[0].id).status).toBe('closed_unfounded');
    d.triage(inv1, leads[1].id, 'investigate', 'looking at the second lead');
    d.recordFinding(inv1, leads[1].id, 'inconclusive', 'not enough data to say either way');
    expect(d.viewLead(inv1, leads[1].id).status).toBe('closed_inconclusive');
    d.triage(inv1, leads[2].id, 'investigate', 'looking at the third lead');
    d.recordFinding(inv1, leads[2].id, 'substantiated', 'initial view says it matches');
    d.secondReview(sup1, leads[2].id, 'reject', 'second look finds a benign cause');
    expect(d.viewLead(inv1, leads[2].id).status).toBe('closed_unfounded');
    d.triage(inv1, leads[3].id, 'dismiss', 'known batch import that day');
    expect(d.viewLead(inv1, leads[3].id).status).toBe('dismissed');
  });
  it('automated action is refused and recorded', () => {
    const { d, leads } = withLeads();
    expect(() => d.requestAutomatedAction(inv1, leads[0].id, 'deny_service')).toThrow(/not supported/);
    try { d.requestAutomatedAction(inv1, leads[0].id, 'deny_service'); } catch (e) { expect(e.code).toBe('enforcement_blocked'); }
    expect(d.exportAudit(auditor).filter((e) => e.action === 'automation.refused')).toHaveLength(2);
    expect(() => d.requestAutomatedAction(null, 'x', 'y')).toThrow(/actor/);
    expect(Object.keys(d).some((k) => /deny|block|penal|enforce(?!ment)|accuse|suspend/i.test(k))).toBe(false);
  });
  it('appeals: only after a referral and notification, decided by someone who did not decide the finding', () => {
    const { d, leads } = withLeads();
    const id = leads[0].id;
    expect(() => d.fileAppeal(subject, id, 'I did nothing wrong here')).toThrow(/notified/);
    d.triage(inv1, id, 'investigate', 'checking the evidence trail');
    d.recordFinding(inv1, id, 'substantiated', 'records match the pattern fully');
    d.secondReview(sup1, id, 'confirm', 'evidence reviewed independently');
    expect(() => d.recordNotification(inv1, id)).toThrow(/not allowed/);
    d.recordNotification(sup1, id);
    expect(() => d.fileAppeal(subject, id, 'short')).toThrow(/Appeal text/);
    expect(() => d.fileAppeal(inv1, id, 'investigators cannot appeal')).toThrow(/not allowed/);
    d.fileAppeal(subject, id, 'I can explain these transactions');
    expect(() => d.resolveAppeal(sup1, id, 'upheld', 'confirmer deciding own case')).toThrow(/did not decide/);
    expect(() => d.resolveAppeal(sup2, id, 'maybe', 'a valid reason is here')).toThrow(/Outcome/);
    d.resolveAppeal(sup2, id, 'upheld', 'explanation matches the records');
    expect(d.viewLead(sup2, id).status).toBe('closed_overturned');
    expect(() => d.resolveAppeal(sup2, id, 'upheld', 'second resolution attempt')).toThrow(/No open appeal/);
  });
  it('retention purges old unconfirmed leads but keeps referred ones', () => {
    const { d, leads } = withLeads();
    const keep = leads[0].id;
    d.triage(inv1, keep, 'investigate', 'checking the evidence trail');
    d.recordFinding(inv1, keep, 'substantiated', 'records match the pattern fully');
    d.secondReview(sup1, keep, 'confirm', 'evidence reviewed independently');
    const total = d.leadCount();
    expect(() => d.purgeExpired(inv1)).toThrow(/not allowed/);
    expect(d.purgeExpired(admin)).toBe(0);
    d.tick(181 * 86400000);
    expect(d.purgeExpired(admin)).toBe(total - 1);
    expect(d.leadCount()).toBe(1);
    expect(d.viewLead(sup1, keep).status).toBe('referred');
  });
  it('precision report flags a detector whose leads are mostly dismissed', () => {
    const d = desk();
    const many = Array.from({ length: 60 }, (_, i) => txn(`syn-m${i}`, { subjectRef: `ref_sb${400000 + i}`, amount: 100, at: i * 1000 }));
    many.push(...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => txn(`syn-big${i}`, { subjectRef: `ref_sb${500000 + i}`, amount: 5000 + i, at: 70000 + i })));
    d.run(analyst, many);
    const leads = d.listLeads(inv1).filter((l) => l.detector === 'amount');
    expect(leads.length).toBeGreaterThanOrEqual(10);
    leads.forEach((l) => d.triage(inv1, l.id, 'dismiss', 'bulk fee correction that day'));
    const report = d.precisionReport(admin);
    expect(report.find((r) => r.detector === 'amount').flagThresholdReview).toBe(true);
    expect(() => d.precisionReport(inv1)).toThrow(/not allowed/);
  });
  it('policy versions are immutable, role-gated, reasoned and reversible', () => {
    const d = desk();
    const p2 = { ...POLICY, version: 'fraud-test-2', amount: { enabled: true, robustZ: 6 } };
    expect(() => d.registerPolicy(analyst, p2, 'analysts cannot register')).toThrow(/not allowed/);
    expect(() => d.registerPolicy(admin, p2, 'short')).toThrow(/reason/);
    d.registerPolicy(admin, p2, 'raise amount threshold to cut noise');
    expect(() => d.registerPolicy(admin, p2, 'same version again here')).toThrow(/immutable/);
    expect(() => d.registerPolicy(admin, { ...p2, version: 'bad', minHistory: 1 }, 'invalid policy attempt')).toThrow(/Invalid policy/);
    d.activatePolicy(admin, 'fraud-test-2', 'trial the higher threshold');
    expect(d.run(analyst, DATA.txns).policyVersion).toBe('fraud-test-2');
    expect(d.rollbackPolicy(admin, 'trial missed a known pattern')).toBe('fraud-test');
    expect(() => d.activatePolicy(admin, 'nope', 'unknown version here')).toThrow(/Unknown/);
    expect(can('analyst', 'lead:view')).toBe(false);
    expect(can('x', 'detect:run')).toBe(false);
  });
  it('audit chain detects tampering; aggregate export suppresses small cells', () => {
    const { d } = withLeads();
    const rows = d.exportAudit(auditor);
    expect(d.verifyAuditChain(rows).ok).toBe(true);
    const edited = rows.map((r) => ({ ...r }));
    edited[2].detail = { ...edited[2].detail, newLeads: 0 };
    expect(d.verifyAuditChain(edited).ok).toBe(false);
    expect(d.verifyAuditChain([rows[0], rows[2]]).ok).toBe(false);
    const agg = d.exportAggregate(auditor, 5);
    expect(agg.find((r) => r.action === 'detect.run').suppressed).toBe(true);
    expect(() => d.exportAggregate(auditor, 1)).toThrow(/k/);
    expect(() => d.exportAudit(inv1)).toThrow(/not allowed/);
  });
});

describe('performance sanity', () => {
  it('scans 50k synthetic transactions in a few seconds', () => {
    const big = buildSyntheticTransactions(3, 50000);
    const t0 = Date.now();
    const res = detectPatterns(big.txns, { policy: { ...POLICY, version: 'perf' } });
    expect(Date.now() - t0).toBeLessThan(10000);
    expect(res.meta.transactions).toBe(50000 + 46);
  });
  it('synthetic fixtures are seeded and labelled', () => {
    expect(buildSyntheticTransactions(5, 20)).toEqual(buildSyntheticTransactions(5, 20));
    expect(DATA.txns.every((t) => t.id.startsWith('syn-') && t.subjectRef.startsWith('ref_'))).toBe(true);
  });
});
