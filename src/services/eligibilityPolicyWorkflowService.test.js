import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildExplanationTree,
  canonicalAuditEntry,
  chainAuditEntry,
  cleanAnswers,
  createEligibilityPolicyWorkflow,
  findPersonalText,
  jurisdictionKeyOf,
  localisePolicy,
  normaliseScope,
  scopeCoversPolicy,
  scopeCoversState,
  statusForErrorCode,
  validatePolicyPackage,
} from './eligibilityPolicyWorkflowService.js';
import { createMemoryPolicyStore } from './eligibilityPolicyMemoryStore.js';
import { createPolicyRegistry, evaluate, validateRuleSet, verifyAuditLog } from './versionedEligibilityPolicyService.js';
import { ACTORS, KUSUM_OK, NOW, VISHWAKARMA_OK, clonePackage, publishAllOfficial, publishPackage, stateVariant } from '../../tests/helpers/eligibilityPolicyTestKit.js';

const { author, authorKa, approver, approverKa, officerKa, officerKa2, officerMh, citizen, citizen2 } = ACTORS;
const REASON = 'Checked against the cited guideline clauses.';

const rejects = async (promise, code) => {
  await expect(promise).rejects.toMatchObject({ code });
};

const validated = (service) => validatePolicyPackage(clonePackage(service)).value;

describe('policy package validation', () => {
  it('requires an official https citation for every condition of an official package', () => {
    const pkg = clonePackage('pm-vishwakarma');
    delete pkg.provenance.criteria['age-18-plus'];
    pkg.provenance.criteria['no-government-service'] = { ...pkg.provenance.criteria['no-government-service'], sourceUrl: 'https://example.com/scheme.pdf' };
    pkg.provenance.criteria['one-member-per-family'] = { ...pkg.provenance.criteria['one-member-per-family'], sourceUrl: 'http://pmvishwakarma.gov.in/x.pdf' };
    const v = validatePolicyPackage(pkg);
    expect(v.ok).toBe(false);
    expect(v.errors).toEqual(expect.arrayContaining([
      { path: 'provenance.criteria.age-18-plus', code: 'citation_required' },
      { path: 'provenance.criteria.no-government-service.sourceUrl', code: 'not_official_https_source' },
      { path: 'provenance.criteria.one-member-per-family.sourceUrl', code: 'not_official_https_source' },
    ]));
  });

  it('accepts a declared extra host only with a reason', () => {
    const pkg = clonePackage('sbm-urban-household-toilet');
    expect(validatePolicyPackage(pkg).ok).toBe(true);
    delete pkg.provenance.extraOfficialHosts;
    expect(validatePolicyPackage(pkg).errors.some((e) => e.code === 'not_official_https_source')).toBe(true);
  });

  it('checks questions against the rules, jurisdiction, translations and size', () => {
    const pkg = clonePackage('pm-kusum-component-b');
    delete pkg.provenance.questions.usesMicroIrrigation;
    pkg.provenance.questions.pumpPlan.options = [{ value: 'new_pump', label: 'New' }, { value: 'other', label: 'Other' }];
    pkg.provenance.questions.extraField = { kind: 'boolean', label: 'Unused' };
    pkg.provenance.jurisdiction = { level: 'state', states: [], districts: [], localBody: '' };
    pkg.provenance.translations.hi.criteria['no-such-criterion'] = 'x';
    pkg.provenance.translations.fr = { title: 'x' };
    const codes = validatePolicyPackage(pkg).errors.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(['question_required', 'value_not_in_options', 'unused_question', 'bad_jurisdiction', 'bad_translation', 'bad_language']));
    expect(validatePolicyPackage({ ruleSet: clonePackage('pm-vishwakarma').ruleSet, provenance: { notes: 'x'.repeat(70000) } }).errors[0].code).toBe('too_large');
    expect(validatePolicyPackage(null).ok).toBe(false);
  });

  it('lets a synthetic package skip citations but marks it synthetic', () => {
    const pkg = clonePackage('pm-kusum-component-b');
    pkg.provenance.kind = 'synthetic';
    pkg.provenance.criteria = {};
    pkg.provenance.notes = [];
    delete pkg.provenance.translations.hi.notes;
    const v = validatePolicyPackage(pkg);
    expect(v.ok).toBe(true);
    expect(v.value.provenance.verificationStatus).toBe('synthetic');
  });

  it('refuses fixtures with answers the questions do not allow', () => {
    const pkg = clonePackage('pm-vishwakarma');
    pkg.provenance.fixtures.push({ name: 'synthetic-bad', applicant: { age: 500 } });
    expect(validatePolicyPackage(pkg).errors).toContainEqual({ path: 'provenance.fixtures[5].applicant', code: 'bad_fixture_applicant' });
  });
});

describe('answers, explanation and translation helpers', () => {
  const pmv = validated('pm-vishwakarma');
  const kusum = validated('pm-kusum-component-b');

  it('keeps only the fields the rules read and treats "unknown" as missing', () => {
    const ok = cleanAnswers(pmv, { age: '40', trade: 'potter', selfEmployedUnorganised: 'yes', similarCreditLoan: 'unknown', familyMemberRegistered: 'no' }, ['ration_card']);
    expect(ok.ok).toBe(true);
    expect(ok.applicant).toEqual({ age: 40, trade: 'potter', selfEmployedUnorganised: true, familyMemberRegistered: false, evidence: ['ration_card'] });
    const bad = cleanAnswers(pmv, { age: 200, trade: 'astronaut', aadhaarNumber: '1234', income: 5 }, ['passport']);
    expect(bad.ok).toBe(false);
    expect(bad.errors).toEqual(expect.arrayContaining([
      { field: 'age', code: 'out_of_range' },
      { field: 'trade', code: 'invalid_choice' },
      { field: 'aadhaarNumber', code: 'personal_data' },
      { field: 'income', code: 'unknown_field' },
      { field: 'evidence', code: 'unknown_document' },
    ]));
  });

  it('keeps missing information as needs_information, never as a refusal', () => {
    const { applicant } = cleanAnswers(pmv, { age: 30 }, []);
    const result = evaluate(pmv.ruleSet, applicant, { asOf: NOW });
    expect(result.outcome).toBe('needs_information');
    expect(result.unmet).toEqual([]);
    expect(result.requiresHumanDecision).toBe(true);
  });

  it('marks the unused option of a met "one of these" group as not needed', () => {
    const { applicant } = cleanAnswers(kusum, KUSUM_OK, []);
    const result = evaluate(kusum.ruleSet, applicant, { asOf: NOW });
    expect(result.outcome).toBe('meets_criteria');
    const tree = buildExplanationTree(kusum.ruleSet, result);
    const options = tree.children[4];
    expect(options.type).toBe('any');
    expect(options.value).toBe(true);
    expect(options.children[0].notNeeded).toBe(true);
    expect(options.children[1].notNeeded).toBeUndefined();
    const unknown = evaluate(kusum.ruleSet, cleanAnswers(kusum, { ...KUSUM_OK, inDarkZone: 'unknown' }, []).applicant, { asOf: NOW });
    const t2 = buildExplanationTree(kusum.ruleSet, unknown);
    expect(t2.value).toBeNull();
    expect(JSON.stringify(t2)).toContain('"status":"missing"');
    expect(buildExplanationTree(kusum.ruleSet, { outcome: 'not_in_effect' })).toBeNull();
  });

  it('uses the policy translation and lists what falls back to English', () => {
    const hi = localisePolicy(pmv.ruleSet, pmv.provenance, 'hi');
    expect(hi.title).toBe('पीएम विश्वकर्मा: कौन पंजीकरण कर सकता है');
    expect(hi.questions.similarCreditLoan.options[0].label).toBe('ऐसा कोई ऋण नहीं');
    expect(hi.fallback).toEqual([]);
    const bn = localisePolicy(pmv.ruleSet, pmv.provenance, 'bn');
    expect(bn.title).toBe(pmv.ruleSet.title);
    expect(bn.fallback).toEqual(expect.arrayContaining(['title', 'criteria', 'questions']));
  });

  it('reads areas and spots personal data in free text', () => {
    expect(normaliseScope('karnataka')).toBe('Karnataka');
    expect(normaliseScope('*')).toBe('*');
    expect(normaliseScope('IN-KA')).toBe('');
    expect(jurisdictionKeyOf({ level: 'national', states: [], districts: [], localBody: '' })).toBe('national');
    expect(jurisdictionKeyOf({ level: 'state', states: ['Kerala'], districts: [], localBody: '' })).toBe('Kerala');
    expect(scopeCoversPolicy('Kerala', 'national')).toBe(false);
    expect(scopeCoversPolicy('*', 'national')).toBe(true);
    expect(scopeCoversPolicy('Kerala', 'Kerala')).toBe(true);
    expect(scopeCoversState('', 'Kerala')).toBe(false);
    expect(findPersonalText('call 9876543210 or a@b.in')).toEqual(['email', 'phone']);
    expect(findPersonalText('id 1234 5678 9012 and ABCDE1234F')).toEqual(['aadhaar_like', 'pan_like']);
    expect(findPersonalText('Trade not verified in ward 12')).toEqual([]);
    expect(statusForErrorCode('self_review')).toBe(403);
    expect(statusForErrorCode('whatever')).toBe(400);
  });

  it('chains audit entries in the engine format, also after a database reorders keys', () => {
    let head = null;
    const entries = [];
    for (const fields of [{ at: 1, type: 'a', actorId: 'x', actorRole: 'author', service: 's', ruleVersion: 1 }, { at: 2, type: 'b', zeta: 1, alpha: 'q' }]) {
      const e = chainAuditEntry(head, fields);
      entries.push(e);
      head = e;
    }
    expect(verifyAuditLog(entries).ok).toBe(true);
    const reordered = entries.map((e) => Object.fromEntries(Object.entries(e).sort(([x], [y]) => x.localeCompare(y))));
    expect(verifyAuditLog(reordered.map(canonicalAuditEntry)).ok).toBe(true);
    reordered[1].alpha = 'changed';
    expect(verifyAuditLog(reordered.map(canonicalAuditEntry))).toEqual({ ok: false, brokenAt: 1 });
  });
});

describe('the engine restore option used by the workflow', () => {
  it('rebuilds versions and decisions without new audit events, and refuses malformed state', () => {
    const { ruleSet } = clonePackage('sbm-urban-household-toilet');
    const registry = createPolicyRegistry({
      now: () => NOW,
      restore: {
        versions: [{ ruleSet, status: 'approved', publishedBy: 'act-a', approvedBy: 'act-b' }],
        decisions: [{ service: ruleSet.service, applicantRef: 'case-1', ruleVersion: 1, decision: 'denied', decidedBy: 'act-o', reason: 'Not in the survey list.', appeal: null, at: NOW }],
      },
    });
    expect(registry.activeAt(ruleSet.service, NOW).version).toBe(1);
    expect(registry.auditLog()).toEqual([]);
    expect(() => registry.resolveAppeal({ id: 'act-o2', role: 'officer' }, 'case-1', ruleSet.service, 'upheld', 'No appeal is open here.')).toThrow();
    const appealed = registry.appeal({ id: 'act-c', role: 'citizen', applicantRef: 'case-1' }, 'case-1', ruleSet.service, 'I was not surveyed.');
    expect(appealed.appeal.status).toBe('open');
    for (const restore of [
      { versions: [{ ruleSet: { ...ruleSet, rule: { all: [] } }, status: 'approved', publishedBy: 'act-a' }] },
      { versions: [{ ruleSet, status: 'published', publishedBy: 'act-a' }] },
      { versions: [{ ruleSet, status: 'draft', publishedBy: 'act-a' }, { ruleSet, status: 'draft', publishedBy: 'act-a' }] },
      { decisions: [{ service: ruleSet.service, applicantRef: 'case-1', decision: 'maybe', decidedBy: 'act-o', reason: 'x' }] },
      [],
    ]) {
      expect(() => createPolicyRegistry({ restore })).toThrow(expect.objectContaining({ code: 'bad_restore' }));
    }
  });
});

describe('policy lifecycle over the memory store', () => {
  let store;
  let wf;
  let t;
  beforeEach(() => {
    t = NOW;
    store = createMemoryPolicyStore();
    wf = createEligibilityPolicyWorkflow({ store, now: () => (t += 1000) });
  });

  it('imports official packages as drafts that need review', async () => {
    await rejects(wf.importOfficialPackages(approver), 'forbidden');
    const narrow = await wf.importOfficialPackages(authorKa);
    expect(narrow.created).toEqual([]);
    expect(narrow.skipped.every((s) => s.reason === 'wrong_jurisdiction')).toBe(true);
    const { created } = await wf.importOfficialPackages(author);
    expect(created).toHaveLength(3);
    expect((await wf.importOfficialPackages(author)).skipped.every((s) => s.reason === 'exists')).toBe(true);
    const v = await wf.getVersion(officerKa.scope === '*' ? officerKa : approver, 'pm-vishwakarma', 1);
    expect(v).toMatchObject({ status: 'draft', published: false, authorRef: author.ref });
    expect(v.provenance.verificationStatus).toBe('needs_verification');
    expect((await wf.listPublished()).policies).toEqual([]);
  });

  it('needs a different approver, a source check, passing fixtures and a separate publish step', async () => {
    await wf.importOfficialPackages(author);
    await rejects(wf.reviewVersion(approver, 'pm-vishwakarma', 1, { decision: 'approve', reason: REASON, sourcesChecked: true }), 'bad_state');
    await wf.submitForReview(author, 'pm-vishwakarma', 1);
    await rejects(wf.reviewVersion(author, 'pm-vishwakarma', 1, { decision: 'approve', reason: REASON }), 'forbidden');
    const sameMan = { ...approver, ref: author.ref };
    await rejects(wf.reviewVersion(sameMan, 'pm-vishwakarma', 1, { decision: 'approve', reason: REASON, sourcesChecked: true }), 'self_review');
    await rejects(wf.reviewVersion(approver, 'pm-vishwakarma', 1, { decision: 'approve', reason: REASON }), 'sources_not_checked');
    await rejects(wf.reviewVersion(approver, 'pm-vishwakarma', 1, { decision: 'approve', reason: 'ok' }), 'bad_reason');
    const approved = await wf.reviewVersion(approver, 'pm-vishwakarma', 1, { decision: 'approve', reason: REASON, sourcesChecked: true });
    expect(approved).toMatchObject({ status: 'approved', published: false, approverRef: approver.ref });
    expect(approved.provenance).toMatchObject({ verificationStatus: 'verified', verifiedBy: approver.ref });
    expect((await wf.listPublished()).policies).toEqual([]);
    await rejects(wf.publishVersion(author, 'pm-vishwakarma', 1), 'forbidden');
    const published = await wf.publishVersion(approver, 'pm-vishwakarma', 1);
    expect(published.published).toBe(true);
    await rejects(wf.publishVersion(approver, 'pm-vishwakarma', 1), 'bad_state');
    const list = await wf.listPublished();
    expect(list.policies.map((p) => [p.service, p.version, p.verificationStatus])).toEqual([['pm-vishwakarma', 1, 'verified']]);
    expect(list.policies[0].titles.hi).toBeTruthy();
    const pub = await wf.getPublishedPolicy('pm-vishwakarma');
    expect(JSON.stringify(pub)).not.toContain(author.ref);
    expect(JSON.stringify(pub)).not.toContain(approver.ref);
    expect(pub.provenance.fixtures).toBeUndefined();
  });

  it('sends a draft back with a reason, lets the author edit it, and refuses stale edits', async () => {
    await wf.importOfficialPackages(author);
    await wf.submitForReview(author, 'pm-kusum-component-b', 1);
    const pkg = (await wf.getVersion(author, 'pm-kusum-component-b', 1)).package;
    await rejects(wf.updateDraft(author, 'pm-kusum-component-b', 1, { package: pkg }), 'bad_state');
    const back = await wf.reviewVersion(approver, 'pm-kusum-component-b', 1, { decision: 'request_changes', reason: 'Add the State agency note.' });
    expect(back.status).toBe('changes_requested');
    pkg.ruleSet.title = 'PM-KUSUM Component B: stand-alone solar pump (revised)';
    await rejects(wf.updateDraft(author, 'pm-kusum-component-b', 1, { package: pkg, expectedUpdatedAtMs: 1 }), 'stale');
    const edited = await wf.updateDraft(author, 'pm-kusum-component-b', 1, { package: pkg, expectedUpdatedAtMs: back.updatedAtMs });
    expect(edited).toMatchObject({ status: 'draft', version: 1 });
    expect(edited.ruleSet.title).toMatch(/revised/);
    const notes = await wf.listNotifications(author);
    expect(notes.notifications.map((n) => n.type)).toContain('changes_requested');
  });

  it('refuses to send a draft whose test cases fail', async () => {
    const pkg = clonePackage('sbm-urban-household-toilet');
    pkg.provenance.fixtures[0].expected = 'does_not_meet_criteria';
    const draft = await wf.createDraft(author, { package: pkg });
    await expect(wf.submitForReview(author, draft.service, draft.version)).rejects.toMatchObject({ code: 'fixtures_fail', details: [{ name: 'synthetic-insanitary-latrine', expected: 'does_not_meet_criteria', actual: 'meets_criteria' }] });
  });

  it('never publishes synthetic rules', async () => {
    const pkg = clonePackage('pm-kusum-component-b');
    pkg.provenance.kind = 'synthetic';
    const draft = await wf.createDraft(author, { package: pkg });
    await wf.submitForReview(author, draft.service, 1);
    await wf.reviewVersion(approver, draft.service, 1, { decision: 'approve', reason: REASON });
    await rejects(wf.publishVersion(approver, draft.service, 1), 'synthetic_not_publishable');
  });

  it('blocks approval on an engine conflict and audits the attempt', async () => {
    await publishAllOfficial(wf);
    const v2 = await wf.createDraft(author, { service: 'pm-vishwakarma', copyFrom: 1 });
    expect(v2).toMatchObject({ version: 2, basedOn: 1, status: 'draft' });
    await wf.submitForReview(author, 'pm-vishwakarma', 2);
    await rejects(wf.reviewVersion(approver, 'pm-vishwakarma', 2, { decision: 'approve', reason: REASON, sourcesChecked: true }), 'conflict');
    const { entries } = await wf.auditLog(approver, { limit: 500 });
    expect(entries.map((e) => e.type)).toContain('approve_blocked');
    expect((await wf.getVersion(approver, 'pm-vishwakarma', 2)).status).toBe('in_review');
  });

  it('applies the newest version from its date, withdraws, and rolls back as a new version', async () => {
    await publishAllOfficial(wf);
    const pkg = (await wf.getVersion(author, 'sbm-urban-household-toilet', 1)).package;
    pkg.ruleSet.effectiveFrom = '2026-12-20';
    pkg.ruleSet.title = 'SBM-Urban 2.0: household toilet support (from 20 Dec)';
    const v2 = await wf.createDraft(author, { package: pkg });
    await wf.submitForReview(author, v2.service, 2);
    await wf.reviewVersion(approver, v2.service, 2, { decision: 'approve', reason: REASON, sourcesChecked: true });
    await wf.publishVersion(approver, v2.service, 2);
    expect((await wf.getPublishedPolicy('sbm-urban-household-toilet')).version).toBe(1);
    t = Date.parse('2026-12-21T00:00:00Z');
    expect((await wf.getPublishedPolicy('sbm-urban-household-toilet')).version).toBe(2);

    const sim = await wf.simulateVersion(approver, 'sbm-urban-household-toilet', 2);
    expect(sim.simulation.mismatches).toEqual([]);
    expect(sim.citations).toEqual({ criteria: 2, cited: 2 });

    await rejects(wf.withdrawVersion(author, 'sbm-urban-household-toilet', 2, { reason: REASON }), 'forbidden');
    const w = await wf.withdrawVersion(approver, 'sbm-urban-household-toilet', 2, { reason: 'Wrong start date in this version.' });
    expect(w).toMatchObject({ status: 'withdrawn', published: false });
    expect((await wf.getPublishedPolicy('sbm-urban-household-toilet')).version).toBe(1);

    const rb = await wf.rollbackVersion(approver, 'sbm-urban-household-toilet', { toVersion: 2, effectiveFrom: '2026-12-22', reason: 'Restore version 2 after the date check.' });
    expect(rb).toMatchObject({ version: 3, status: 'approved', published: true, rollbackOf: 2 });
    const history = (await wf.listPolicies(approver)).services.find((s) => s.service === 'sbm-urban-household-toilet');
    expect(history.versions.map((v) => [v.version, v.status])).toEqual([[1, 'approved'], [2, 'withdrawn'], [3, 'approved']]);
    expect(history.versions[0].effectiveTo).toBe('2026-12-22');
    t = Date.parse('2026-12-23T00:00:00Z');
    expect((await wf.getPublishedPolicy('sbm-urban-household-toilet')).version).toBe(3);
  });

  it('limits staff to policies in their area', async () => {
    await rejects(wf.createDraft(authorKa, { package: clonePackage('pm-vishwakarma') }), 'wrong_jurisdiction');
    const draft = await wf.createDraft(authorKa, { package: stateVariant('Karnataka') });
    expect(draft.jurisdictionLabel).toBe('Karnataka');
    await wf.submitForReview(authorKa, draft.service, 1);
    await rejects(wf.reviewVersion({ ...approverKa, scope: 'Kerala' }, draft.service, 1, { decision: 'approve', reason: REASON, sourcesChecked: true }), 'wrong_jurisdiction');
    await wf.reviewVersion(approverKa, draft.service, 1, { decision: 'approve', reason: REASON, sourcesChecked: true });
    expect((await wf.listPolicies(approverKa)).services.map((s) => s.service)).toEqual(['demo-state-pump']);
    await rejects(wf.listPolicies(citizen), 'forbidden');
    await rejects(wf.listPolicies({ ...officerKa, scope: '' }), 'no_jurisdiction');
  });
});

describe('citizen requests, human decisions, correction and appeal', () => {
  let store;
  let wf;
  let t;
  beforeEach(async () => {
    t = NOW;
    store = createMemoryPolicyStore();
    wf = createEligibilityPolicyWorkflow({ store, now: () => (t += 1000) });
    await publishAllOfficial(wf);
  });

  it('gives anonymous advice without storing anything', async () => {
    const before = (await wf.auditLog(approver, { limit: 500 })).entries.length;
    const res = await wf.check({ service: 'pm-kusum-component-b', answers: KUSUM_OK, language: 'hi', state: 'Punjab' });
    expect(res).toMatchObject({ stored: false, appliesToState: true });
    expect(res.evaluation.outcome).toBe('meets_criteria');
    expect(res.evaluation.explanation[0].text).toMatch(/शर्तें/);
    expect(res.evaluation.requiresHumanDecision).toBe(true);
    expect((await wf.auditLog(approver, { limit: 500 })).entries.length).toBe(before);
    expect(await store.listCases({})).toEqual([]);
    await rejects(wf.check({ service: 'pm-kusum-component-b', answers: { ...KUSUM_OK, phone: '9876543210' } }), 'personal_data_rejected');
    await rejects(wf.check({ service: 'no-such-service', answers: {} }), 'no_policy');
  });

  it('stores a request with only the rule fields, and runs the whole human flow', async () => {
    const { case: c, duplicate } = await wf.createCase(citizen, { service: 'pm-vishwakarma', state: 'Karnataka', answers: { ...VISHWAKARMA_OK, familyMemberRegistered: 'unknown' }, evidence: ['ration_card'], requestId: 'req-000001' });
    expect(duplicate).toBe(false);
    expect(c).toMatchObject({ status: 'awaiting_decision', latest: { outcome: 'needs_information', missingFields: ['familyMemberRegistered'], missingDocuments: ['aadhaar_card', 'mobile_number', 'bank_details'] } });
    expect(c.latest.answers).toEqual({ age: 34, trade: 'carpenter', selfEmployedUnorganised: true, similarCreditLoan: 'none', governmentServiceInFamily: false });
    expect(c.tree.value).toBeNull();
    expect((await wf.createCase(citizen, { service: 'pm-vishwakarma', state: 'Karnataka', answers: VISHWAKARMA_OK, requestId: 'req-000001' })).duplicate).toBe(true);

    await rejects(wf.getCase(citizen2, c.caseId), 'not_owner');
    await rejects(wf.recordDecision(officerMh, c.caseId, { decision: 'approved', reason: REASON }), 'wrong_jurisdiction');
    await rejects(wf.recordDecision({ ...officerKa, ref: citizen.ref }, c.caseId, { decision: 'approved', reason: REASON }), 'self_decision');
    const officerQueue = await wf.listCases(officerKa);
    expect(officerQueue.cases.map((x) => x.caseId)).toEqual([c.caseId]);
    expect(officerQueue.cases[0].citizenRef).toBe(citizen.ref);
    expect((await wf.listNotifications(officerKa)).notifications.map((n) => n.type)).toContain('case_created');
    expect((await wf.listNotifications(officerMh)).notifications).toEqual([]);

    const moreInfo = await wf.recordDecision(officerKa, c.caseId, { decision: 'more_information', reason: 'Please answer the family question.' });
    expect(moreInfo.status).toBe('more_information');
    const corrected = await wf.correctCase(citizen, c.caseId, { answers: VISHWAKARMA_OK, evidence: ['ration_card', 'aadhaar_card'], note: 'Answered the family question.' });
    expect(corrected.evaluations.map((e) => [e.reason, e.outcome])).toEqual([['initial', 'needs_information'], ['correction', 'meets_criteria']]);
    expect(corrected.status).toBe('awaiting_decision');

    // The officer may disagree with the advice: the engine never decides.
    const decided = await wf.recordDecision(officerKa, c.caseId, { decision: 'denied', reason: 'Local body could not confirm the trade.' });
    expect(decided.decision).toMatchObject({ decision: 'denied', adviceOutcome: 'meets_criteria', ruleVersion: 1, decidedBy: officerKa.ref });
    await rejects(wf.correctCase(citizen, c.caseId, { answers: VISHWAKARMA_OK }), 'bad_state');
    const mine = await wf.getCase(citizen, c.caseId);
    expect(mine.decision.decidedBy).toBeUndefined();
    expect((await wf.listNotifications(citizen)).notifications.map((n) => n.type)).toEqual(expect.arrayContaining(['decision_recorded', 'more_information_requested']));

    await rejects(wf.appealCase(citizen, c.caseId, { reason: 'Call me on 9876543210' }), 'personal_data_rejected');
    const appealed = await wf.appealCase(citizen, c.caseId, { reason: 'I have worked as a carpenter for ten years.' });
    expect(appealed).toMatchObject({ status: 'appealed', appeal: { status: 'open' } });
    await rejects(wf.appealCase(citizen, c.caseId, { reason: 'Second appeal attempt.' }), 'bad_state');
    await rejects(wf.deleteCase(citizen, c.caseId), 'bad_state');
    await rejects(wf.resolveAppeal(officerKa, c.caseId, { outcome: 'upheld', reason: 'I stand by my decision.' }), 'forbidden');
    const resolved = await wf.resolveAppeal(officerKa2, c.caseId, { outcome: 'overturned', reason: 'Ward office confirmed the trade.' });
    expect(resolved).toMatchObject({ status: 'appeal_resolved', appeal: { status: 'overturned', resolvedBy: officerKa2.ref } });

    const audit = await wf.auditLog(approver, { limit: 500 });
    expect(audit.verification.ok).toBe(true);
    const types = audit.entries.map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['case_created', 'evaluated', 'decision_recorded', 'case_corrected', 'appeal_opened', 'appeal_overturned', 'denied']));
    const text = JSON.stringify(audit.entries);
    expect(text).not.toMatch(/carpenter|ten years|"age"/);
  });

  it('checks the area of a State-level policy', async () => {
    await publishPackage(wf, stateVariant('Karnataka'), { author: authorKa, approver: approverKa });
    await rejects(wf.createCase(citizen, { service: 'demo-state-pump', state: 'Kerala', answers: KUSUM_OK }), 'policy_not_for_area');
    expect((await wf.check({ service: 'demo-state-pump', answers: KUSUM_OK, state: 'Kerala' })).appliesToState).toBe(false);
    const ok = await wf.createCase(citizen, { service: 'demo-state-pump', state: 'Karnataka', answers: KUSUM_OK });
    expect(ok.case.latest.outcome).toBe('meets_criteria');
    await rejects(wf.createCase(citizen, { service: 'demo-state-pump', state: 'Atlantis', answers: KUSUM_OK }), 'invalid_input');
  });

  it('deletes an undecided request and minimises a decided one', async () => {
    const a = (await wf.createCase(citizen, { service: 'sbm-urban-household-toilet', state: 'Karnataka', answers: { householdSituation: 'insanitary_latrine', receivedToiletFundsBefore: false } })).case;
    expect(await wf.deleteCase(citizen, a.caseId)).toEqual({ deleted: true, minimised: false });
    await rejects(wf.getCase(citizen, a.caseId), 'not_found');
    const b = (await wf.createCase(citizen, { service: 'sbm-urban-household-toilet', state: 'Karnataka', answers: { householdSituation: 'insanitary_latrine', receivedToiletFundsBefore: false } })).case;
    await wf.recordDecision(officerKa, b.caseId, { decision: 'approved', reason: 'Ward survey lists the household.' });
    const res = await wf.deleteCase(citizen, b.caseId);
    expect(res).toMatchObject({ deleted: false, minimised: true });
    const left = await wf.getCase(citizen, b.caseId);
    expect(left.minimised).toBe(true);
    expect(left.latest).toBeNull();
    expect(JSON.stringify(left.evaluations)).not.toContain('insanitary_latrine');
    expect(left.decision.decision).toBe('approved');
  });

  it('hides and then deletes requests and notifications after their retention date', async () => {
    const c = (await wf.createCase(citizen, { service: 'pm-kusum-component-b', state: 'Karnataka', answers: KUSUM_OK })).case;
    expect(c.expiresAtMs - c.createdAtMs).toBe(90 * 86400000);
    t = c.expiresAtMs + 1;
    await rejects(wf.getCase(citizen, c.caseId), 'not_found');
    expect((await wf.listMyCases(citizen)).cases).toEqual([]);
    await rejects(wf.runRetention(officerKa), 'forbidden');
    const run = await wf.runRetention(approver);
    expect(run.deletedCases).toBe(1);
    expect(run.deletedNotifications).toBeGreaterThan(0);
    expect(await store.getCase(c.caseId)).toBeNull();
    expect((await wf.auditLog(approver)).entries.at(-1)).toMatchObject({ type: 'retention_run', deletedCases: 1 });
  });

  it('marks a notification read only for someone who can see it', async () => {
    await wf.createCase(citizen, { service: 'pm-kusum-component-b', state: 'Karnataka', answers: KUSUM_OK });
    const [n] = (await wf.listNotifications(officerKa)).notifications;
    await rejects(wf.markNotificationRead(citizen, n.id), 'not_found');
    await rejects(wf.markNotificationRead(officerMh, n.id), 'not_found');
    expect(await wf.markNotificationRead(officerKa, n.id)).toEqual({ id: n.id, read: true });
    expect((await wf.listNotifications(officerKa)).notifications[0].read).toBe(true);
  });

  it('does not change the engine output: the stored evaluation matches a direct engine call', async () => {
    const res = await wf.createCase(citizen, { service: 'pm-kusum-component-b', state: 'Punjab', answers: { ...KUSUM_OK, pumpPlan: 'new_pump', inDarkZone: true } });
    const direct = evaluate(validateRuleSet(clonePackage('pm-kusum-component-b').ruleSet).value, { ...KUSUM_OK, pumpPlan: 'new_pump', inDarkZone: true }, { asOf: NOW });
    expect(res.case.latest.outcome).toBe(direct.outcome);
    expect(res.case.latest.unmet).toEqual(direct.unmet.map((u) => u.id));
  });
});
