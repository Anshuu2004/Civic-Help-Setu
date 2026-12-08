import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  PROHIBITED_FLAGS,
  can,
  createBiometricGovernanceRegistry,
  findForbiddenPayload,
  validateProposal,
  verifyAuditChain,
} from './biometricGovernanceRegistryService.js';

// Every vendor, evidence reference, subject and purpose below is synthetic test data.
// "vendor_alpha" is a placeholder, not a real product.
const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);

const proposer = { id: 'proposer-1', role: 'proposer' };
const vendorA = { id: 'vendor-1', role: 'vendor_assessor' };
const privacy = { id: 'privacy-1', role: 'privacy_officer' };
const privacy2 = { id: 'privacy-2', role: 'privacy_officer' };
const security = { id: 'security-1', role: 'security_reviewer' };
const approver = { id: 'approver-1', role: 'approver' };
const approver2 = { id: 'approver-2', role: 'approver' };
const operator = { id: 'operator-1', role: 'operator' };
const auditor = { id: 'auditor-1', role: 'auditor' };

const SUBJ = 'subj_a1b2c3d4e5f6a7b8c9d0';
const SUBJ2 = 'subj_0f9e8d7c6b5a4f3e2d1c';

const goodDesign = () => ({
  title: 'Counter verification pilot (synthetic)',
  purpose: 'counter_identity_verification',
  modality: 'face',
  storageForm: 'on_device_template',
  deletionMethod: 'crypto_erase',
  retentionDays: 30,
  consentVersion: 'v1.0',
  alternativePath: 'document_check_at_counter',
  grievanceChannel: 'grievance_desk',
  manualFallback: 'staff_manual_verification',
  humanReviewOfNonMatch: true,
  accessRoles: ['counter_staff'],
  vendorRef: 'vendor_alpha',
  designFlags: { publicSearch: false, centralRawRepository: false, onChain: false, automatedDenial: false },
});

function setup(opts = {}) {
  const clock = { t: T0 };
  const reg = createBiometricGovernanceRegistry({ now: () => clock.t, ...opts });
  return { reg, clock };
}

function approved(reg, design = goodDesign()) {
  const created = reg.createProposal(proposer, design);
  const id = created.proposal.id;
  reg.submitProposal(proposer, id);
  reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'vendor_review_1' });
  reg.recordReview(privacy, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'privacy_review_1' });
  reg.recordReview(security, id, { kind: 'security', outcome: 'pass', evidenceRef: 'security_review_1' });
  const d = reg.decide(approver, id, { decision: 'approve', reason: 'reviews complete', validDays: 90 });
  expect(d.ok).toBe(true);
  return id;
}

const consentInput = (over = {}) => ({
  consentVersion: 'v1.0', purpose: 'counter_identity_verification', explanationShown: true, alternativeOffered: true, ...over,
});
const useReq = (id, over = {}) => ({
  proposalId: id, subjectRef: SUBJ, purpose: 'counter_identity_verification', mode: 'verify',
  accessRole: 'counter_staff', vendorHealthy: true, alternativeOffered: true, ...over,
});

describe('proposal validation', () => {
  it('accepts a complete design', () => {
    const v = validateProposal(goodDesign());
    expect(v.ok).toBe(true);
    expect(v.value.designFlags.publicSearch).toBe(false);
  });

  it('refuses every prohibited design flag, including when missing', () => {
    for (const flag of Object.keys(PROHIBITED_FLAGS)) {
      const d = goodDesign();
      d.designFlags[flag] = true;
      expect(validateProposal(d).errors).toContain(`prohibited_design:${PROHIBITED_FLAGS[flag]}`);
      const d2 = goodDesign();
      delete d2.designFlags[flag];
      expect(validateProposal(d2).ok).toBe(false);
    }
    expect(validateProposal({ ...goodDesign(), designFlags: undefined }).ok).toBe(false);
  });

  it('requires purpose, modality, storage, deletion, retention bounds', () => {
    const cases = [
      [{ purpose: 'marketing' }, 'purpose_not_allowed'],
      [{ modality: 'dna' }, 'modality_invalid'],
      [{ storageForm: 'raw_image' }, 'storage_form_invalid'],
      [{ deletionMethod: 'delete_later' }, 'deletion_method_invalid'],
      [{ retentionDays: 0 }, 'retention_out_of_range'],
      [{ retentionDays: DEFAULT_CONFIG.maxRetentionDays + 1 }, 'retention_out_of_range'],
      [{ retentionDays: 3.5 }, 'retention_out_of_range'],
      [{ consentVersion: '1' }, 'consent_version_invalid'],
      [{ alternativePath: '' }, 'non_biometric_alternative_required'],
      [{ grievanceChannel: '' }, 'grievance_channel_required'],
      [{ manualFallback: '' }, 'manual_fallback_required'],
      [{ humanReviewOfNonMatch: false }, 'human_review_of_non_match_required'],
      [{ accessRoles: [] }, 'access_roles_invalid'],
      [{ vendorRef: '' }, 'vendor_ref_required'],
      [{ title: '' }, 'title_required'],
    ];
    for (const [over, code] of cases) {
      expect(validateProposal({ ...goodDesign(), ...over }).errors).toContain(code);
    }
  });

  it('treats non-object input as an empty proposal and never throws', () => {
    for (const bad of [null, undefined, 'x', 42, [], () => 1]) {
      const v = validateProposal(bad);
      expect(v.ok).toBe(false);
      expect(v.errors.length).toBeGreaterThan(3);
    }
  });

  it('rejects biometric-looking payload fields and blobs anywhere', () => {
    expect(validateProposal({ ...goodDesign(), faceTemplate: 'abc' }).errors[0]).toMatch(/^forbidden_payload/);
    expect(validateProposal({ ...goodDesign(), nested: { deep: { fingerprint: 1 } } }).ok).toBe(false);
    expect(validateProposal({ ...goodDesign(), note: 'A'.repeat(500) }).ok).toBe(false);
    expect(validateProposal({ ...goodDesign(), note: 'QUJD'.repeat(40) }).ok).toBe(false);
    expect(findForbiddenPayload({ a: [{ aadhaarNumber: '1' }] })).toBe('a[0].aadhaarNumber');
    expect(findForbiddenPayload({ ok: 'fine' })).toBeNull();
  });

  it('strips control and non-ascii characters from free text', () => {
    const v = validateProposal({ ...goodDesign(), title: 'Pilot\u0000‮ <b>x</b>' });
    expect(v.ok).toBe(true);
    expect(v.value.title).toBe('Pilot <b>x</b>');
  });

  it('is deterministic and does not mutate its input', () => {
    const d = goodDesign();
    const copy = JSON.stringify(d);
    const a = validateProposal(d);
    const b = validateProposal(d);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(d)).toBe(copy);
  });
});

describe('roles', () => {
  it('maps roles to permissions and rejects unknown actors', () => {
    expect(can(proposer, 'propose')).toBe(true);
    expect(can(proposer, 'decide')).toBe(false);
    expect(can({ id: 'x', role: 'admin' }, 'decide')).toBe(false);
    expect(can(null, 'propose')).toBe(false);
    expect(can({ role: 'proposer' }, 'propose')).toBe(false);
  });

  it('refuses actions without permission', () => {
    const { reg } = setup();
    expect(reg.createProposal(operator, goodDesign()).error).toBe('forbidden');
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    expect(reg.submitProposal(operator, id).error).toBe('forbidden');
    expect(reg.exportAudit(proposer).error).toBe('forbidden');
    expect(reg.engageKillSwitch(proposer, 'x').error).toBe('forbidden');
  });
});

describe('review and approval chain', () => {
  it('needs all three reviews before approval', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    reg.submitProposal(proposer, id);
    reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'ev_1' });
    const r = reg.decide(approver, id, { decision: 'approve', reason: 'ok', validDays: 30 });
    expect(r.error).toBe('reviews_incomplete');
    expect(r.detail).toEqual(['privacy', 'security']);
  });

  it('a failed review blocks approval until redone by someone else', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    reg.submitProposal(proposer, id);
    reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'ev_1' });
    reg.recordReview(privacy, id, { kind: 'privacy', outcome: 'fail', evidenceRef: 'ev_2' });
    reg.recordReview(security, id, { kind: 'security', outcome: 'pass', evidenceRef: 'ev_3' });
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'ok' }).error).toBe('reviews_incomplete');
    expect(reg.recordReview(privacy, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'ev_4' }).error).toBe('reviewer_already_used');
    expect(reg.recordReview(privacy2, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'ev_4' }).ok).toBe(true);
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'ok' }).ok).toBe(true);
  });

  it('separates duties: proposer and reviewers cannot approve, one person cannot review twice', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    reg.submitProposal(proposer, id);
    const self = { id: 'proposer-1', role: 'privacy_officer' };
    expect(reg.recordReview(self, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'ev_1' }).error).toBe('conflict_of_interest');
    reg.recordReview(privacy, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'ev_1' });
    const sameAsReviewer = { id: 'privacy-1', role: 'approver' };
    reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'ev_2' });
    reg.recordReview(security, id, { kind: 'security', outcome: 'pass', evidenceRef: 'ev_3' });
    expect(reg.decide(sameAsReviewer, id, { decision: 'approve', reason: 'ok' }).error).toBe('conflict_of_interest');
    expect(reg.decide({ id: 'proposer-1', role: 'approver' }, id, { decision: 'approve', reason: 'ok' }).error).toBe('conflict_of_interest');
  });

  it('checks reviewer role per kind and requires evidence', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    reg.submitProposal(proposer, id);
    expect(reg.recordReview(security, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'ev_1' }).error).toBe('forbidden');
    expect(reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass' }).error).toBe('evidence_ref_required');
    expect(reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'maybe', evidenceRef: 'ev_1' }).error).toBe('outcome_invalid');
    expect(reg.recordReview(vendorA, id, { kind: 'legal', outcome: 'pass', evidenceRef: 'ev_1' }).error).toBe('review_kind_invalid');
  });

  it('needs a reason, bounded validity and the right state', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'x' }).error).toBe('bad_state');
    reg.submitProposal(proposer, id);
    expect(reg.submitProposal(proposer, id).error).toBe('bad_state');
    expect(reg.decide(approver, id, { decision: 'reject' }).error).toBe('reason_required');
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'x', validDays: 99999 }).error).toBe('reviews_incomplete');
    const id2 = approved(reg);
    expect(reg.getProposal(id2).state).toBe('approved');
    const r = reg.decide(approver, id2, { decision: 'reject', reason: 'late' });
    expect(r.error).toBe('bad_state');
  });

  it('rejects out-of-range validity and a wrong decision word', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    reg.submitProposal(proposer, id);
    reg.recordReview(vendorA, id, { kind: 'vendor', outcome: 'pass', evidenceRef: 'e1' });
    reg.recordReview(privacy, id, { kind: 'privacy', outcome: 'pass', evidenceRef: 'e2' });
    reg.recordReview(security, id, { kind: 'security', outcome: 'pass', evidenceRef: 'e3' });
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'ok', validDays: 0 }).error).toBe('validity_out_of_range');
    expect(reg.decide(approver, id, { decision: 'approve', reason: 'ok', validDays: 366 }).error).toBe('validity_out_of_range');
    expect(reg.decide(approver, id, { decision: 'yes', reason: 'ok' }).error).toBe('decision_invalid');
  });

  it('only the proposer can submit', () => {
    const { reg } = setup();
    const id = reg.createProposal(proposer, goodDesign()).proposal.id;
    expect(reg.submitProposal({ id: 'other', role: 'proposer' }, id).error).toBe('not_proposer');
    expect(reg.submitProposal(proposer, 'nope').error).toBe('not_found');
  });

  it('invalid proposals are not stored and are audited by code only', () => {
    const { reg } = setup();
    const r = reg.createProposal(proposer, { ...goodDesign(), vendorRef: '' });
    expect(r.error).toBe('invalid_proposal');
    const a = reg.exportAudit(auditor);
    expect(a.events.at(-1).type).toBe('proposal_rejected_by_validation');
    expect(JSON.stringify(a.events.at(-1).data)).toBe('{"errors":["vendor_ref_required"]}');
  });

  it('suspend, resume and retire need a reason and the right state', () => {
    const { reg } = setup();
    const id = approved(reg);
    expect(reg.suspendProposal(proposer, id, 'x').error).toBe('forbidden');
    expect(reg.suspendProposal(approver, id, '').error).toBe('reason_required');
    expect(reg.suspendProposal(approver, id, 'complaint review').ok).toBe(true);
    expect(reg.authorizeUse(operator, useReq(id)).reasons).toContain('proposal_suspended');
    expect(reg.resumeProposal(approver2, id, 'cleared').ok).toBe(true);
    expect(reg.retireProposal(approver, id, 'pilot ended').ok).toBe(true);
    expect(reg.resumeProposal(approver, id, 'again').error).toBe('bad_state');
  });
});

describe('consent registry', () => {
  it('records consent only for an active proposal with the right version and safeguards', () => {
    const { reg } = setup();
    const draft = reg.createProposal(proposer, goodDesign()).proposal.id;
    expect(reg.recordConsent(draft, SUBJ, consentInput()).error).toBe('proposal_not_active');
    const id = approved(reg);
    expect(reg.recordConsent(id, SUBJ, consentInput({ consentVersion: 'v0.9' })).error).toBe('consent_version_mismatch');
    expect(reg.recordConsent(id, SUBJ, consentInput({ purpose: 'duplicate_enrolment_check' })).error).toBe('purpose_mismatch');
    expect(reg.recordConsent(id, SUBJ, consentInput({ explanationShown: false })).error).toBe('explanation_not_shown');
    expect(reg.recordConsent(id, SUBJ, consentInput({ alternativeOffered: false })).error).toBe('alternative_not_offered');
    expect(reg.recordConsent(id, SUBJ, consentInput({ channel: 'robot' })).error).toBe('channel_invalid');
    const ok = reg.recordConsent(id, SUBJ, consentInput({ channel: 'counter_assisted' }));
    expect(ok.ok).toBe(true);
    expect(ok.consent.retainUntil).toBe(new Date(T0 + 30 * DAY).toISOString());
    expect(ok.consent.subjectRef).toBeUndefined();
  });

  it('only accepts opaque subject references, not identifiers', () => {
    const { reg } = setup();
    const id = approved(reg);
    for (const bad of ['123456789012', 'a@b.com', '+919999999999', 'Asha Devi', '', null, undefined, 42, 'subj_short', 'subj_' + 'a'.repeat(80)]) {
      expect(reg.recordConsent(id, bad, consentInput()).error).toBe('subject_ref_invalid');
      expect(reg.withdrawConsent(id, bad).error).toBe('subject_ref_invalid');
      expect(reg.requestDeletion(id, bad).error).toBe('subject_ref_invalid');
      expect(reg.fileGrievance(id, bad, { kind: 'other' }).error).toBe('subject_ref_invalid');
    }
  });

  it('is idempotent for the same key and keeps history on re-consent', () => {
    const { reg } = setup();
    const id = approved(reg);
    const a = reg.recordConsent(id, SUBJ, consentInput(), 'k1');
    const b = reg.recordConsent(id, SUBJ, consentInput(), 'k1');
    expect(b.replayed).toBe(true);
    expect(b.consent.id).toBe(a.consent.id);
    expect(reg.recordConsent(id, SUBJ, consentInput(), 'bad key!').error).toBe('idempotency_key_invalid');
    const c = reg.recordConsent(id, SUBJ, consentInput(), 'k2');
    expect(c.consent.history).toHaveLength(1);
  });

  it('withdrawal schedules deletion within the deadline, is idempotent, and blocks use', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    expect(reg.authorizeUse(operator, useReq(id)).allowed).toBe(true);
    const w = reg.withdrawConsent(id, SUBJ);
    expect(w.ok).toBe(true);
    expect(w.deletion.dueAt).toBe(new Date(T0 + 7 * DAY).toISOString());
    const again = reg.withdrawConsent(id, SUBJ);
    expect(again.alreadyWithdrawn).toBe(true);
    expect(reg.listOpenDeletions()).toHaveLength(1);
    const use = reg.authorizeUse(operator, useReq(id));
    expect(use.allowed).toBe(false);
    expect(use.reasons).toContain('consent_withdrawn');
    expect(reg.withdrawConsent(id, SUBJ2).error).toBe('consent_not_found');
  });

  it('deletion requests do not duplicate, and completion needs evidence and is idempotent', () => {
    const { reg, clock } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    const a = reg.requestDeletion(id, SUBJ);
    const b = reg.requestDeletion(id, SUBJ);
    expect(b.alreadyScheduled).toBe(true);
    expect(b.deletion.id).toBe(a.deletion.id);
    expect(reg.completeDeletion(proposer, a.deletion.id, 'ev').error).toBe('forbidden');
    expect(reg.completeDeletion(operator, a.deletion.id, '').error).toBe('evidence_ref_required');
    clock.t += 9 * DAY;
    const done = reg.completeDeletion(operator, a.deletion.id, 'erase_cert_1');
    expect(done.deletion.late).toBe(true);
    expect(reg.completeDeletion(operator, a.deletion.id, 'other').alreadyCompleted).toBe(true);
    expect(reg.getDeletion(a.deletion.id).evidenceRef).toBe('erase_cert_1');
    expect(reg.listOpenDeletions()).toHaveLength(0);
    expect(reg.completeDeletion(operator, 'missing', 'ev').error).toBe('not_found');
  });

  it('retention sweep schedules deletion once after retainUntil and reports overdue ones', () => {
    const { reg, clock } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    clock.t += 29 * DAY;
    expect(reg.sweepRetention(operator).scheduled).toBe(0);
    clock.t += 2 * DAY;
    const s = reg.sweepRetention(operator);
    expect(s.scheduled).toBe(1);
    expect(reg.sweepRetention(operator).scheduled).toBe(0);
    clock.t += 8 * DAY;
    expect(reg.sweepRetention(operator).overdue).toHaveLength(1);
    expect(reg.sweepRetention(proposer).error).toBe('forbidden');
  });
});

describe('use authorisation (default deny)', () => {
  it('allows only when every condition holds', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    const r = reg.authorizeUse(operator, useReq(id));
    expect(r).toMatchObject({ ok: true, allowed: true, reasons: [] });
  });

  it('denies with every applicable reason and never denies the service itself', () => {
    const { reg } = setup();
    const r = reg.authorizeUse(operator, { proposalId: 'none', mode: 'x', subjectRef: 'bad' });
    expect(r.allowed).toBe(false);
    expect(r.reasons).toEqual(['alternative_not_offered', 'mode_invalid', 'proposal_unknown', 'subject_ref_invalid']);
    expect(r.service).toBe('not_denied');
    expect(r.manualFallback).toBe('manual_counter_verification');
    expect(reg.authorizeUse(operator).allowed).toBe(false);
    expect(reg.authorizeUse(proposer, useReq('x')).error).toBe('forbidden');
  });

  it('denies a draft, wrong purpose, wrong role, no consent, missing alternative', () => {
    const { reg } = setup();
    const draft = reg.createProposal(proposer, goodDesign()).proposal.id;
    expect(reg.authorizeUse(operator, useReq(draft)).reasons).toContain('proposal_draft');
    const id = approved(reg);
    const r = reg.authorizeUse(operator, useReq(id, { purpose: 'duplicate_enrolment_check', accessRole: 'intern', alternativeOffered: false }));
    expect(r.reasons).toEqual(['alternative_not_offered', 'no_consent', 'purpose_mismatch', 'role_not_permitted']);
    expect(r.alternativePath).toBe('document_check_at_counter');
    expect(r.manualFallback).toBe('staff_manual_verification');
  });

  it('fails closed when the approval or retention window ends', () => {
    const { reg, clock } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    clock.t += 31 * DAY;
    expect(reg.authorizeUse(operator, useReq(id)).reasons).toEqual(['retention_expired']);
    clock.t += 60 * DAY;
    expect(reg.authorizeUse(operator, useReq(id)).reasons).toContain('approval_expired');
    expect(reg.recordConsent(id, SUBJ2, consentInput()).error).toBe('proposal_not_active');
  });

  it('degraded vendor leads to the manual fallback, not a denial of service', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    const r = reg.authorizeUse(operator, useReq(id, { vendorHealthy: false }));
    expect(r.allowed).toBe(false);
    expect(r.reasons).toEqual(['vendor_unavailable']);
    expect(r.manualFallback).toBe('staff_manual_verification');
    expect(r.service).toBe('not_denied');
  });

  it('kill switch blocks all use, needs a reason, and release is for approvers', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    expect(reg.engageKillSwitch(operator, '').error).toBe('reason_required');
    expect(reg.engageKillSwitch(operator, 'vendor incident').ok).toBe(true);
    expect(reg.authorizeUse(operator, useReq(id)).reasons).toEqual(['kill_switch_active']);
    expect(reg.releaseKillSwitch(operator, 'done').error).toBe('forbidden');
    expect(reg.releaseKillSwitch(approver, '').error).toBe('reason_required');
    expect(reg.releaseKillSwitch(approver, 'incident closed').ok).toBe(true);
    expect(reg.releaseKillSwitch(approver, 'again').error).toBe('not_engaged');
    expect(reg.authorizeUse(operator, useReq(id)).allowed).toBe(true);
  });

  it('a stale consent version after a policy change is refused', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    // Simulate a new consent version being published for the proposal.
    reg.getProposal(id); // read path stays side-effect free
    const p2 = approved(reg, { ...goodDesign(), consentVersion: 'v2.0' });
    expect(reg.authorizeUse(operator, useReq(p2)).reasons).toContain('no_consent');
    expect(reg.recordConsent(p2, SUBJ, consentInput({ consentVersion: 'v1.0' })).error).toBe('consent_version_mismatch');
  });
});

describe('match outcomes are advisory', () => {
  it('no match or error always goes to a person and never to a denial', () => {
    const { reg } = setup();
    const id = approved(reg);
    expect(reg.recordMatchOutcome(operator, id, 'match')).toMatchObject({ next: 'staff_may_continue', advisory: true });
    for (const r of ['no_match', 'error']) {
      const out = reg.recordMatchOutcome(operator, id, r);
      expect(out.next).toBe('human_review_and_manual_fallback');
      expect(out.denial).toBe(false);
      expect(out.manualFallback).toBe('staff_manual_verification');
      expect(out.alternativePath).toBe('document_check_at_counter');
    }
    expect(reg.recordMatchOutcome(operator, id, 'denied').error).toBe('result_invalid');
    expect(reg.recordMatchOutcome(operator, 'none', 'match').error).toBe('not_found');
    expect(reg.recordMatchOutcome(proposer, id, 'match').error).toBe('forbidden');
    const stats = reg.outcomeStats(id);
    expect(stats).toMatchObject({ total: 3, match: 1, noMatch: 1, error: 1 });
    expect(stats.humanReviewRate).toBeCloseTo(2 / 3);
    expect(reg.outcomeStats('none').humanReviewRate).toBe(0);
  });
});

describe('grievance and appeal', () => {
  it('files, resolves, appeals once and needs a different person on appeal', () => {
    const { reg, clock } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    expect(reg.fileGrievance(id, SUBJ, { kind: 'bogus' }).error).toBe('kind_invalid');
    expect(reg.fileGrievance('none', SUBJ, { kind: 'other' }).error).toBe('not_found');
    const g = reg.fileGrievance(id, SUBJ, { kind: 'wrongly_rejected' }, 'g1');
    expect(g.grievance.dueAt).toBe(new Date(T0 + 15 * DAY).toISOString());
    expect(g.grievance.handlerId).toBeUndefined();
    expect(reg.fileGrievance(id, SUBJ, { kind: 'wrongly_rejected' }, 'g1').replayed).toBe(true);
    expect(reg.appealGrievance(g.grievance.id, SUBJ).error).toBe('bad_state');
    expect(reg.resolveGrievance(operator, g.grievance.id, { outcome: 'upheld', explanation: 'x' }).error).toBe('forbidden');
    expect(reg.resolveGrievance(privacy, g.grievance.id, { outcome: 'maybe', explanation: 'x' }).error).toBe('outcome_invalid');
    expect(reg.resolveGrievance(privacy, g.grievance.id, { outcome: 'rejected' }).error).toBe('explanation_required');
    expect(reg.resolveGrievance(privacy, g.grievance.id, { outcome: 'rejected', explanation: 'no fault found' }).grievance.state).toBe('resolved');
    expect(reg.appealGrievance(g.grievance.id, SUBJ2).error).toBe('not_found');
    clock.t += DAY;
    const ap = reg.appealGrievance(g.grievance.id, SUBJ);
    expect(ap.grievance.appeal.dueAt).toBe(new Date(T0 + DAY + 30 * DAY).toISOString());
    expect(reg.resolveGrievance(privacy, g.grievance.id, { outcome: 'upheld', explanation: 'again' }).error).toBe('appeal_needs_second_person');
    const fin = reg.resolveGrievance(approver, g.grievance.id, { outcome: 'upheld', explanation: 'correct the record' });
    expect(fin.grievance.state).toBe('closed');
    expect(reg.appealGrievance(g.grievance.id, SUBJ).error).toBe('bad_state');
    expect(reg.resolveGrievance(approver, g.grievance.id, { outcome: 'upheld', explanation: 'x' }).error).toBe('bad_state');
  });
});

describe('explanation text', () => {
  it('is plain, mentions the alternative and appeal, and holds no personal data', () => {
    const { reg } = setup();
    const id = approved(reg);
    const e = reg.explanation(id);
    const text = e.lines.join(' ');
    expect(e.version).toBe('v1.0');
    expect(text).toContain('You can say no');
    expect(text).toContain('document check at counter');
    expect(text).toContain('appeal');
    expect(text).toContain('never the raw image');
    expect(/[^\x20-\x7E]/.test(text)).toBe(false);
    expect(reg.explanation('none').error).toBe('not_found');
  });
});

describe('audit and privacy', () => {
  it('keeps a verifiable hash chain and detects tampering', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput());
    reg.authorizeUse(operator, useReq(id));
    const a = reg.exportAudit(auditor);
    expect(a.chain.ok).toBe(true);
    expect(a.events.length).toBeGreaterThanOrEqual(8);
    const tampered = a.events.map((e) => ({ ...e }));
    tampered[2].data = { forged: true };
    expect(verifyAuditChain(tampered).ok).toBe(false);
    expect(verifyAuditChain(tampered).brokenAt).toBe(3);
    const reordered = [a.events[1], a.events[0], ...a.events.slice(2)];
    expect(verifyAuditChain(reordered).ok).toBe(false);
  });

  it('never stores the subject reference or actor ids in audit, views or snapshot', () => {
    const { reg } = setup();
    const id = approved(reg);
    reg.recordConsent(id, SUBJ, consentInput(), 'k1');
    reg.authorizeUse(operator, useReq(id));
    reg.fileGrievance(id, SUBJ, { kind: 'other' });
    reg.withdrawConsent(id, SUBJ);
    const snap = reg.snapshotForTest();
    expect(snap).not.toContain(SUBJ);
    const audit = JSON.stringify(reg.exportAudit(auditor).events);
    expect(audit).not.toContain(SUBJ);
    for (const a of [proposer, approver, operator, privacy]) expect(audit).not.toContain(a.id);
  });

  it('the same sequence on the same clock gives the same audit chain', () => {
    const run = () => {
      const { reg } = setup();
      const id = approved(reg);
      reg.recordConsent(id, SUBJ, consentInput());
      return reg.exportAudit(auditor).events.map((e) => e.hash);
    };
    expect(run()).toEqual(run());
  });

  it('refuses new records when the registry is full', () => {
    const { reg } = setup({ config: { maxRecords: 2 } });
    expect(reg.createProposal(proposer, goodDesign()).ok).toBe(true);
    expect(reg.createProposal(proposer, goodDesign()).ok).toBe(true);
    expect(reg.createProposal(proposer, goodDesign()).error).toBe('registry_full');
  });

  it('prototype-pollution style keys in input do not reach state', () => {
    const { reg } = setup();
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "title": "x"}');
    reg.createProposal(proposer, { ...goodDesign(), ...evil });
    expect({}.polluted).toBeUndefined();
    expect(reg.getProposal('__proto__')).toBeNull();
    expect(reg.getProposal('constructor')).toBeNull();
  });
});
