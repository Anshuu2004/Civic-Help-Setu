import { describe, it, expect } from 'vitest';
import {
  createAssistiveReferralNavigator,
  validateRegistry,
  pathwayVerification,
  findForbiddenPayload,
  verifyAuditChain,
  can,
  DEFAULT_LABELS,
} from './assistiveReferralNavigatorService.js';

// All fixtures are synthetic. Agencies, facilities, URLs and citations are made up for tests
// and say nothing about any real office, scheme or rule.
const T0 = Date.UTC(2026, 11, 8, 6, 0, 0);
const ben = (n) => `ben_${String(n).padStart(16, '0')}`;
const editor = { id: 'ed_a', role: 'registry_editor' };
const approver = { id: 'app_a', role: 'approver' };
const approver2 = { id: 'app_b', role: 'approver' };
const reviewer = { id: 'rev_a', role: 'reviewer' };
const reviewer2 = { id: 'rev_b', role: 'reviewer' };
const agent = { id: 'agt_a', role: 'counter_agent' };
const coordinator = { id: 'fac_a', role: 'facility_coordinator' };
const operator = { id: 'op_a', role: 'operator' };
const privacy = { id: 'priv_a', role: 'privacy_officer' };
const auditor = { id: 'aud_a', role: 'auditor' };

const source = (date = '2026-11-20') => ({
  url: 'https://example.org/synthetic-notice', citation: 'Synthetic test notice 1', locator: 'section 2', lastVerified: date,
});
const REGISTRY = {
  pathways: [
    {
      id: 'pw_cert', serviceNeed: 'disability_certificate', jurisdiction: 'IN-XX', title: 'Synthetic certificate pathway', agency: 'Synthetic Welfare Office',
      steps: [{ label: 'Fill the form', nonDigitalAlternative: 'Staff fill it with you at the counter' }, { label: 'Attend the board', nonDigitalAlternative: 'Ask for a home visit slot' }],
      requirements: [{ id: 'req_form', label: 'Application form' }, { id: 'req_photo_id', label: 'Proof of identity' }],
      sources: [source()],
    },
    {
      id: 'pw_device', serviceNeed: 'assistive_device', jurisdiction: 'IN', title: 'Synthetic device pathway', agency: 'Synthetic Device Agency',
      steps: [{ label: 'Request assessment', nonDigitalAlternative: 'Call the helpline' }], requirements: [{ id: 'req_cert', label: 'Certificate reference' }],
      sources: [source('2026-01-01')],
    },
    {
      id: 'pw_device2', serviceNeed: 'assistive_device', jurisdiction: 'IN-XX', title: 'Synthetic local device pathway', agency: 'Synthetic District Office',
      steps: [{ label: 'Visit the camp', nonDigitalAlternative: 'Staff visit you' }], requirements: [], sources: [],
    },
  ],
  facilities: [
    {
      id: 'fac_1', name: 'Synthetic Centre One', jurisdiction: 'IN-XX', pathways: ['pw_cert', 'pw_device2'], counterAssisted: true, homeVisit: true,
      accessibility: {
        stepFree: { value: true, verifiedAt: '2026-10-01', citation: 'Synthetic audit A' },
        hearingLoop: { value: true, verifiedAt: '2024-01-01', citation: 'Synthetic audit A' },
      },
    },
    {
      id: 'fac_2', name: 'Synthetic Centre Two', jurisdiction: 'IN-XX', pathways: ['pw_cert'], counterAssisted: false, homeVisit: false,
      accessibility: { stepFree: { value: false, verifiedAt: '2026-10-01', citation: 'Synthetic audit B' } },
    },
  ],
};

function setup(opts = {}) {
  const clock = { t: T0 };
  const nav = createAssistiveReferralNavigator({ now: () => clock.t, ...opts });
  nav.proposeRegistry(editor, REGISTRY);
  nav.publishRegistry(approver);
  return { nav, clock };
}
const consent = { version: 'v1', given: true };
const mk = (n, extra = {}) => ({ beneficiaryRef: ben(n), pathwayId: 'pw_cert', channel: 'online', consent, ...extra });

describe('registry validation', () => {
  it('accepts a sourced registry', () => {
    const v = validateRegistry(REGISTRY, T0);
    expect(v.ok).toBe(true);
    expect(v.value.pathways).toHaveLength(3);
    expect(v.warnings).toContain('pathway_unsourced:pw_device2');
  });

  it('rejects bad sources, ids, needs and facility links', () => {
    const bad = JSON.parse(JSON.stringify(REGISTRY));
    bad.pathways[0].sources[0].url = 'http://example.org/x';
    bad.pathways[1].sources[0].lastVerified = '2027-01-01';
    bad.pathways[1].serviceNeed = 'diagnosis';
    bad.pathways[2].id = 'pw_cert';
    bad.facilities[0].pathways = ['nope'];
    bad.facilities[1].accessibility.stepFree.value = 'yes';
    bad.facilities[1].accessibility.lift = { value: true, verifiedAt: '2026-10-01', citation: 'x' };
    const v = validateRegistry(bad, T0);
    expect(v.ok).toBe(false);
    expect(v.errors).toEqual(expect.arrayContaining([
      'source_invalid:pw_cert', 'source_invalid:pw_device', 'pathway_need_invalid:pw_device', 'duplicate_id:pw_cert',
      'facility_unknown_pathway:fac_1', 'facility_fact_invalid:fac_2', 'facility_feature_unknown:fac_2',
    ]));
    expect(validateRegistry({}, T0).errors).toContain('no_pathways');
    expect(validateRegistry(null, T0).ok).toBe(false);
    expect(validateRegistry(JSON.parse('{"__proto__":{"a":1},"pathways":[]}'), T0).errors).toContain('forbidden_key');
  });

  it('verification needs a fresh source, with the boundary at the configured age', () => {
    const p = { sources: [source('2026-06-11')] }; // 180 days before 2026-12-08
    expect(pathwayVerification(p, T0).verified).toBe(true);
    expect(pathwayVerification({ sources: [source('2026-06-10')] }, T0)).toMatchObject({ verified: false, reason: 'source_stale' });
    expect(pathwayVerification({ sources: [] }, T0)).toMatchObject({ verified: false, reason: 'no_source' });
  });

  it('needs two different people to publish, and roles are checked', () => {
    const clock = { t: T0 };
    const nav = createAssistiveReferralNavigator({ now: () => clock.t });
    expect(nav.proposeRegistry(reviewer, REGISTRY).error).toBe('forbidden');
    expect(nav.proposeRegistry(editor, { pathways: [] })).toMatchObject({ ok: false, error: 'invalid_registry' });
    expect(nav.publishRegistry(approver).error).toBe('no_proposal');
    nav.proposeRegistry({ id: 'app_a', role: 'registry_editor' }, REGISTRY);
    expect(nav.publishRegistry(approver).error).toBe('same_person');
    expect(nav.publishRegistry(approver2)).toMatchObject({ ok: true, version: 1 });
  });
});

describe('navigate', () => {
  it('ranks deterministically with reasons, confidence, sources and facilities', () => {
    const { nav } = setup();
    const r = nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'IN-XX', accessNeeds: ['mobility'] });
    expect(r).toMatchObject({ ok: true, advisory: true, decidesEligibility: false });
    expect(r.pathways.map((p) => p.pathwayId)).toEqual(['pw_device2', 'pw_device']);
    const local = r.pathways.find((p) => p.pathwayId === 'pw_device2');
    const national = r.pathways.find((p) => p.pathwayId === 'pw_device');
    expect(local.confidence).toBe(0.8);
    expect(national.confidence).toBe(0.65);
    expect(local.reasons).toEqual(['service_need_matches', 'jurisdiction_exact', 'source_no_source']);
    expect(local.notice).toMatch(/counter/);
    expect(national.verification.reason).toBe('source_stale');
    expect(JSON.stringify(nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'IN-XX' }))).toBe(
      JSON.stringify(nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'IN-XX' })),
    );
  });

  it('shows verified, unknown and stale accessibility facts without hiding anyone', () => {
    const { nav } = setup();
    const r = nav.navigate({ serviceNeed: 'disability_certificate', jurisdiction: 'IN-XX', accessNeeds: ['mobility', 'hearing'] });
    const p = r.pathways[0];
    expect(p.verification.verified).toBe(true);
    expect(p.facilities.map((f) => f.id)).toEqual(['fac_1', 'fac_2']);
    const f1 = p.facilities[0];
    expect(f1.features.find((x) => x.feature === 'stepFree').status).toBe('verified');
    expect(f1.features.find((x) => x.feature === 'accessibleToilet').status).toBe('unknown');
    expect(f1.features.find((x) => x.feature === 'hearingLoop').status).toBe('stale');
    expect(p.facilities[1].features.find((x) => x.feature === 'stepFree').status).toBe('not_available');
    expect(p.sources[0]).toMatchObject({ citation: 'Synthetic test notice 1', lastVerified: '2026-11-20' });
    expect(r.nonDigitalRoute).toMatch(/counter/);
  });

  it('an unknown need returns a note, never a refusal', () => {
    const { nav } = setup();
    const r = nav.navigate({ serviceNeed: 'counselling', jurisdiction: 'IN-XX' });
    expect(r).toMatchObject({ ok: true, pathways: [] });
    expect(r.note).toMatch(/not a refusal/);
  });

  it('rejects diagnosis, image and identifier input', () => {
    const { nav } = setup();
    for (const extra of [{ diagnosis: 'x' }, { photo: 'x' }, { medicalReport: 'x' }, { disabilityPercent: 40 }, { phone: '1' }, { nested: { scanImage: 'x' } }]) {
      expect(nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'IN', ...extra })).toMatchObject({ ok: false, error: 'forbidden_payload' });
    }
    expect(nav.navigate({ serviceNeed: 'x', jurisdiction: 'IN' }).error).toBe('invalid_service_need');
    expect(nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'in' }).error).toBe('invalid_jurisdiction');
    expect(nav.navigate({ serviceNeed: 'assistive_device', jurisdiction: 'IN', accessNeeds: ['blind'] }).error).toBe('invalid_access_need');
    expect(nav.navigate(null).error).toBe('invalid_request');
    expect(findForbiddenPayload(JSON.parse('{"__proto__":{"a":1}}'))).toBe('__proto__');
    expect(findForbiddenPayload({ a: 'x'.repeat(700) })).toBe('a');
  });
});

describe('case creation and duplicates', () => {
  it('requires consent, a known pathway, an opaque reference and staff for assisted channels', () => {
    const { nav } = setup();
    expect(nav.createCase(null, mk(1, { consent: undefined })).error).toBe('consent_required');
    expect(nav.createCase(null, mk(1, { consent: { version: 'v1', given: false } })).error).toBe('consent_required');
    expect(nav.createCase(null, mk(1, { pathwayId: 'nope' })).error).toBe('unknown_pathway');
    expect(nav.createCase(null, mk(1, { beneficiaryRef: 'Asha Devi' })).error).toBe('invalid_beneficiary_ref');
    expect(nav.createCase(null, mk(1, { channel: 'counter_assisted' })).error).toBe('channel_requires_staff');
    expect(nav.createCase(reviewer, mk(1, { channel: 'counter_assisted' })).error).toBe('forbidden');
    expect(nav.createCase(null, mk(1, { channel: 'fax' })).error).toBe('invalid_channel');
    expect(nav.createCase(null, mk(1, { evidence: [{ requirementId: 'req_form', provenance: 'guess' }] })).error).toBe('invalid_provenance');
    expect(nav.createCase(null, mk(1, { fullName: 'x' })).error).toBe('forbidden_payload');
    expect(nav.createCase(agent, mk(1, { channel: 'counter_assisted' })).ok).toBe(true);
  });

  it('is idempotent on clientRequestId and flags duplicates without blocking', () => {
    const { nav } = setup();
    const a = nav.createCase(null, mk(1, { clientRequestId: 'cr_1' }));
    const again = nav.createCase(null, mk(1, { clientRequestId: 'cr_1' }));
    expect(again).toMatchObject({ duplicate: true, caseRef: a.caseRef });
    const dup = nav.createCase(null, mk(1));
    expect(dup).toMatchObject({ ok: true, possibleDuplicateOf: a.caseRef, duplicateKind: 'same_pathway_open' });
    const other = nav.createCase(null, mk(1, { pathwayId: 'pw_device2' }));
    expect(other.ok).toBe(true);
    const near = nav.createCase(null, mk(2, { pathwayId: 'pw_device' }));
    const near2 = nav.createCase(null, mk(2, { pathwayId: 'pw_device2' }));
    expect(near.possibleDuplicateOf).toBeNull();
    expect(near2).toMatchObject({ possibleDuplicateOf: near.caseRef, duplicateKind: 'same_need_other_pathway' });
    expect(nav.createCase(null, mk(3, { clientRequestId: 'bad id' })).error).toBe('invalid_client_request_id');
  });

  it('respects the case capacity', () => {
    const { nav } = setup({ config: { maxCases: 1 } });
    nav.createCase(null, mk(1));
    expect(nav.createCase(null, mk(2)).error).toBe('capacity');
  });
});

describe('workflow, readiness and review', () => {
  function submitted(extra = {}) {
    const { nav, clock } = setup();
    const c = nav.createCase(null, mk(1, extra));
    nav.submitCase(c.caseRef, ben(1));
    return { nav, clock, ref: c.caseRef };
  }

  it('only the owner can submit, and states follow the workflow', () => {
    const { nav } = setup();
    const c = nav.createCase(null, mk(1));
    expect(nav.submitCase(c.caseRef, ben(2)).error).toBe('case_not_found');
    expect(nav.claimReview(reviewer, c.caseRef).error).toBe('transition_not_allowed');
    expect(nav.submitCase(c.caseRef, ben(1)).case.state).toBe('submitted');
    expect(nav.submitCase(c.caseRef, ben(1)).error).toBe('transition_not_allowed');
  });

  it('readiness informs the reviewer and never refuses', () => {
    const { nav, ref } = submitted({ evidence: [{ requirementId: 'req_form', provenance: 'citizen_presented' }] });
    const c = nav.claimReview(reviewer, ref).case;
    expect(c.readiness).toMatchObject({ outcome: 'missing_items', confidence: 0.5, decidesEligibility: false });
    expect(c.readiness.items.map((i) => i.status)).toEqual(['present', 'missing']);
    const added = nav.addEvidence(ref, ben(1), [{ requirementId: 'req_photo_id', provenance: 'counter_sighted' }]);
    expect(added.error).toBe('case_not_editable');
  });

  it('evidence provenance is kept as metadata only', () => {
    const { nav } = setup();
    const c = nav.createCase(null, mk(1, { evidence: [{ requirementId: 'req_form', provenance: 'counter_sighted' }] }));
    expect(c.case.evidence[0]).toMatchObject({ requirementId: 'req_form', provenance: 'counter_sighted' });
    nav.addEvidence(c.caseRef, ben(1), [{ requirementId: 'req_photo_id', provenance: 'agency_record' }, { requirementId: 'req_form', provenance: 'agency_record' }]);
    nav.submitCase(c.caseRef, ben(1));
    const r = nav.claimReview(reviewer, c.caseRef).case;
    expect(r.readiness).toMatchObject({ outcome: 'ready_for_review', confidence: 1 });
    expect(r.readiness.items[0].status).toBe('sighted_at_counter');
    expect(r.evidence).toHaveLength(2);
  });

  it('correction loop with the assigned reviewer, then resubmit', () => {
    const { nav, ref } = submitted();
    nav.claimReview(reviewer, ref);
    expect(nav.requestCorrection(reviewer2, ref, 'missing_item', 'x').error).toBe('not_assigned_reviewer');
    expect(nav.requestCorrection(reviewer, ref, 'bad', 'x').error).toBe('invalid_reason');
    expect(nav.requestCorrection(reviewer, ref, 'missing_item', ' ').error).toBe('note_required');
    expect(nav.requestCorrection(reviewer, ref, 'missing_item', 'Please add the identity proof reference.').case.state).toBe('needs_correction');
    expect(nav.getStatus(ref, ben(1)).nextStep).toMatch(/identity proof/);
    nav.addEvidence(ref, ben(1), [{ requirementId: 'req_photo_id', provenance: 'citizen_presented' }]);
    expect(nav.resubmitCase(ref, ben(1)).case.state).toBe('submitted');
    expect(nav.resubmitCase(ref, ben(1)).error).toBe('transition_not_allowed');
  });

  it('routes only to a facility that serves the pathway, then a coordinator completes', () => {
    const { nav, ref } = submitted();
    nav.claimReview(reviewer, ref);
    expect(nav.routeCase(reviewer, ref, 'nope').error).toBe('facility_does_not_serve_pathway');
    expect(nav.routeCase(reviewer2, ref, 'fac_1').error).toBe('not_assigned_reviewer');
    expect(nav.routeCase(reviewer, ref, 'fac_1').case.state).toBe('routed');
    expect(nav.completeCase(reviewer, ref).error).toBe('forbidden');
    expect(nav.completeCase(coordinator, ref).case.state).toBe('completed');
    expect(nav.getStatus(ref, ben(1)).facility).toEqual({ name: 'Synthetic Centre One' });
  });

  it('a person can withdraw until the case is finished', () => {
    const { nav, ref } = submitted();
    expect(nav.withdrawCase(ref, ben(2)).error).toBe('case_not_found');
    expect(nav.withdrawCase(ref, ben(1)).case.state).toBe('withdrawn');
    expect(nav.withdrawCase(ref, ben(1)).error).toBe('transition_not_allowed');
  });

  it('supports a custom workflow', () => {
    const wf = { draft: ['submitted'], submitted: ['completed'], completed: [] };
    const { nav } = setup({ config: { workflow: wf } });
    const c = nav.createCase(null, mk(1));
    nav.submitCase(c.caseRef, ben(1));
    expect(nav.claimReview(reviewer, c.caseRef).error).toBe('transition_not_allowed');
  });
});

describe('no pathway, appeal and corrections by the person', () => {
  function closed() {
    const { nav, clock } = setup();
    const c = nav.createCase(null, mk(1));
    nav.submitCase(c.caseRef, ben(1));
    nav.claimReview(reviewer, c.caseRef);
    const r = nav.closeNoPathway(reviewer, c.caseRef, 'No matching service found in the registry.');
    return { nav, clock, ref: c.caseRef, r };
  }

  it('closing offers an appeal and the counter route', () => {
    const { r, nav, ref } = closed();
    expect(r).toMatchObject({ ok: true, appealAvailable: true });
    expect(r.alternatives).toContain('counter_assisted');
    expect(nav.getStatus(ref, ben(1)).appealAvailable).toBe(true);
    const { nav: n2, ref: r2 } = closed();
    expect(n2.closeNoPathway(reviewer, r2, 'again').error).toBe('transition_not_allowed');
  });

  it('one appeal, no personal data, decided by a different person', () => {
    const { nav, ref } = closed();
    expect(nav.fileAppeal(ref, ben(2), 'x').error).toBe('case_not_found');
    expect(nav.fileAppeal(ref, ben(1), '').error).toBe('statement_required');
    expect(nav.fileAppeal(ref, ben(1), 'call 98765 43210').error).toBe('personal_data_in_text');
    expect(nav.fileAppeal(ref, ben(1), 'mail a@b.example').error).toBe('personal_data_in_text');
    const f = nav.fileAppeal(ref, ben(1), 'A device service in my district should apply.');
    expect(f.ok).toBe(true);
    expect(nav.fileAppeal(ref, ben(1), 'again').error).toBe('appeal_already_filed');
    expect(nav.decideAppeal({ id: 'rev_a', role: 'approver' }, ref, 'upheld', 'ok').error).toBe('same_person');
    expect(nav.decideAppeal(reviewer2, ref, 'upheld', 'ok').error).toBe('forbidden');
    expect(nav.decideAppeal(approver, ref, 'maybe', 'ok').error).toBe('invalid_outcome');
    expect(nav.decideAppeal(approver, ref, 'overturned', '').error).toBe('note_required');
    const d = nav.decideAppeal(approver, ref, 'overturned', 'A matching service exists.');
    expect(d.case.state).toBe('under_review');
    expect(nav.decideAppeal(approver, ref, 'upheld', 'x').error).toBe('appeal_already_decided');
    expect(nav.listQueue(reviewer2).cases.map((c) => c.id)).toContain(ref);
  });

  it('appeal is not available on an open case', () => {
    const { nav } = setup();
    const c = nav.createCase(null, mk(1));
    expect(nav.fileAppeal(c.caseRef, ben(1), 'x').error).toBe('appeal_not_applicable');
  });

  it('a person can ask for a correction and a reviewer answers it', () => {
    const { nav } = setup();
    const c = nav.createCase(null, mk(1));
    nav.submitCase(c.caseRef, ben(1));
    expect(nav.requestOwnCorrection(c.caseRef, ben(2), 'x').error).toBe('case_not_found');
    expect(nav.requestOwnCorrection(c.caseRef, ben(1), '').error).toBe('note_required');
    expect(nav.requestOwnCorrection(c.caseRef, ben(1), 'my number is 98765 43210').error).toBe('personal_data_in_text');
    expect(nav.requestOwnCorrection(c.caseRef, ben(1), 'The pathway chosen is wrong.').ok).toBe(true);
    expect(nav.listQueue(reviewer).cases[0].id).toBe(c.caseRef);
    expect(nav.answerCorrection(reviewer, c.caseRef, 5, true, 'x').error).toBe('correction_not_found');
    expect(nav.answerCorrection(reviewer, c.caseRef, 0, true, 'Changed.').ok).toBe(true);
    expect(nav.answerCorrection(reviewer, c.caseRef, 0, true, 'Again.').error).toBe('correction_already_answered');
  });
});

describe('offline, counter and degraded operation', () => {
  const item = (n, extra = {}) => ({ clientRequestId: `off_${n}`, capturedAt: T0 - 3600000, case: { beneficiaryRef: ben(n), pathwayId: 'pw_cert', consent }, ...extra });

  it('accepts an offline batch idempotently with the captured time and a stale flag', () => {
    const { nav } = setup();
    const batch = [item(1), item(2, { capturedAt: T0 - 40 * 86400000 }), item(1), { clientRequestId: 'x', capturedAt: T0 + 10 * 60000, case: {} }, { capturedAt: T0 }];
    const r = nav.syncOfflineBatch(agent, batch);
    expect(r.results[0]).toMatchObject({ ok: true, duplicate: false });
    expect(r.results[1].stale).toBe(true);
    expect(r.results[2]).toMatchObject({ ok: true, duplicate: true, caseRef: r.results[0].caseRef });
    expect(r.results[3]).toMatchObject({ ok: false, error: 'captured_in_future' });
    expect(r.results[4]).toMatchObject({ ok: false, error: 'client_request_id_required' });
    expect(nav.syncOfflineBatch(agent, [item(1)]).results[0].duplicate).toBe(true);
    expect(nav.getStatus(r.results[0].caseRef, ben(1)).state).toBe('submitted');
  });

  it('checks batch size, emptiness and roles', () => {
    const { nav } = setup({ config: { maxOfflineBatch: 2 } });
    expect(nav.syncOfflineBatch(agent, []).error).toBe('empty_batch');
    expect(nav.syncOfflineBatch(agent, [item(1), item(2), item(3)]).error).toBe('batch_too_large');
    expect(nav.syncOfflineBatch(reviewer, [item(1)]).error).toBe('forbidden');
    expect(nav.syncOfflineBatch(agent, 'x').error).toBe('empty_batch');
  });

  it('still accepts cases when a linked system is down and says so', () => {
    const { nav } = setup();
    expect(nav.setExternalStatus(reviewer, 'sys_a', 'down').error).toBe('forbidden');
    expect(nav.setExternalStatus(operator, 'bad id', 'down').error).toBe('invalid_status');
    nav.setExternalStatus(operator, 'sys_a', 'down');
    const c = nav.createCase(null, mk(1));
    const s = nav.submitCase(c.caseRef, ben(1));
    expect(s).toMatchObject({ ok: true, degraded: true });
    expect(s.message).toMatch(/by hand/);
    expect(nav.getStatus(c.caseRef, ben(1)).degraded).toBe(true);
    nav.setExternalStatus(operator, 'sys_a', 'up');
    expect(nav.snapshot().external).toEqual({ sys_a: 'up' });
  });
});

describe('multilingual status tracking', () => {
  const labels = { xx: { ...DEFAULT_LABELS.en, submitted: 'XX-SYNTHETIC received', help: 'XX-SYNTHETIC help' } };

  it('uses a supplied table, falls back to English and cites sources', () => {
    const { nav } = setup({ labels });
    const c = nav.createCase(null, mk(1));
    nav.submitCase(c.caseRef, ben(1));
    const xx = nav.getStatus(c.caseRef, ben(1), 'xx');
    expect(xx).toMatchObject({ label: 'XX-SYNTHETIC received', language: 'xx', fallbackUsed: false, help: 'XX-SYNTHETIC help' });
    const other = nav.getStatus(c.caseRef, ben(1), 'yy');
    expect(other).toMatchObject({ language: 'en', fallbackUsed: true });
    expect(nav.getStatus(c.caseRef, ben(1), '../../x').language).toBe('en');
    expect(xx.sources[0]).toMatchObject({ citation: 'Synthetic test notice 1' });
    expect(xx.shortText.length).toBeLessThanOrEqual(160);
    expect(xx.help).toBeTruthy();
    expect(nav.getStatus(c.caseRef, ben(2)).error).toBe('case_not_found');
    expect(JSON.stringify(xx)).not.toContain('ben_');
  });

  it('every default state has an English label and the help text points to a counter', () => {
    for (const s of ['draft', 'submitted', 'under_review', 'needs_correction', 'routed', 'completed', 'closed_no_pathway', 'withdrawn']) {
      expect(DEFAULT_LABELS.en[s]).toBeTruthy();
    }
    expect(DEFAULT_LABELS.en.help).toMatch(/counter/);
  });
});

describe('privacy, retention and audit', () => {
  it('staff views and audit show only a short hash of the beneficiary', () => {
    const { nav } = setup();
    const c = nav.createCase(agent, mk(1, { channel: 'counter_assisted' }));
    nav.submitCase(c.caseRef, agent);
    const q = nav.listQueue(reviewer);
    expect(JSON.stringify(q)).not.toContain('ben_0');
    expect(q.cases[0].beneficiary).toMatch(/^[a-f0-9]{12}$/);
    const a = nav.exportAudit(auditor);
    expect(JSON.stringify(a.events)).not.toContain('ben_0');
    expect(a.chain.ok).toBe(true);
    expect(nav.exportAudit(reviewer).error).toBe('forbidden');
    const t = a.events.map((e) => ({ ...e }));
    t[1] = { ...t[1], type: 'case_state' };
    expect(verifyAuditChain(t)).toMatchObject({ ok: false, brokenAt: 2 });
  });

  it('notifications carry no personal reference', () => {
    const { nav } = setup();
    const c = nav.createCase(null, mk(1));
    nav.submitCase(c.caseRef, ben(1));
    const out = nav.snapshot().notifications;
    expect(out[0]).toMatchObject({ kind: 'status_changed', to: 'submitted' });
    expect(JSON.stringify(out)).not.toContain('ben_');
  });

  it('sweeps finished cases after retention and keeps open or appealing ones', () => {
    const { nav, clock } = setup();
    const a = nav.createCase(null, mk(1));
    nav.submitCase(a.caseRef, ben(1));
    nav.withdrawCase(a.caseRef, ben(1));
    const b = nav.createCase(null, mk(2));
    nav.submitCase(b.caseRef, ben(2));
    nav.claimReview(reviewer, b.caseRef);
    nav.closeNoPathway(reviewer, b.caseRef, 'none');
    nav.fileAppeal(b.caseRef, ben(2), 'please look again');
    const c = nav.createCase(null, mk(3));
    nav.submitCase(c.caseRef, ben(3));
    clock.t += 200 * 86400000;
    expect(nav.sweep(reviewer).error).toBe('forbidden');
    expect(nav.sweep(operator)).toMatchObject({ ok: true, removed: 1 });
    expect(nav.snapshot().cases).toBe(2);
  });

  it('erases everything for a beneficiary reference', () => {
    const { nav } = setup();
    nav.createCase(null, mk(1, { clientRequestId: 'cr_9' }));
    nav.createCase(null, mk(2));
    expect(nav.eraseBeneficiary(operator, ben(1)).error).toBe('forbidden');
    expect(nav.eraseBeneficiary(privacy, 'x').error).toBe('invalid_beneficiary_ref');
    expect(nav.eraseBeneficiary(privacy, ben(1))).toMatchObject({ ok: true, removed: 1 });
    expect(nav.snapshot().cases).toBe(1);
    expect(nav.createCase(null, mk(1, { clientRequestId: 'cr_9' })).duplicate).toBe(false);
  });

  it('checks roles strictly and keeps results deterministic', () => {
    expect(can(null, 'review')).toBe(false);
    expect(can({ id: 'a b', role: 'reviewer' }, 'review')).toBe(false);
    expect(can(reviewer, 'review')).toBe(true);
    const run = () => {
      const { nav } = setup();
      const c = nav.createCase(null, mk(1));
      nav.submitCase(c.caseRef, ben(1));
      return JSON.stringify([nav.navigate({ serviceNeed: 'disability_certificate', jurisdiction: 'IN-XX', accessNeeds: ['mobility'] }), nav.exportAudit(auditor).events, nav.getStatus(c.caseRef, ben(1))]);
    };
    expect(run()).toBe(run());
  });
});
