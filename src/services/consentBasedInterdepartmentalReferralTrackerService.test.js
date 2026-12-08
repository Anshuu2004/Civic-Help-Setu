import { describe, it, expect, beforeEach } from 'vitest';
import {
  ConsentBasedInterdepartmentalReferralTrackerService,
  REFERRAL_STATUS
} from './consentBasedInterdepartmentalReferralTrackerService';

describe('ConsentBasedInterdepartmentalReferralTrackerService', () => {
  let service;

  beforeEach(() => {
    service = new ConsentBasedInterdepartmentalReferralTrackerService(48);
  });

  it('drafts referral, dispatches on citizen consent, and records receiving acknowledgement', () => {
    const draft = service.draftReferral({
      citizenHash: 'cit_hash_kavita',
      originDepartment: 'Revenue Dept (Tehsildar)',
      targetDepartment: 'Directorate of Social Security',
      caseSubject: 'Disability Pension Sanction',
      minimalFields: { certificateId: 'DIS_9988', disabilityPercentage: 60 }
    });

    expect(draft.status).toBe(REFERRAL_STATUS.PENDING_CITIZEN_CONSENT);

    // Citizen authorises
    const dispatched = service.authorizeAndDispatch(draft.referralId, 'cit_hash_kavita');
    expect(dispatched.status).toBe(REFERRAL_STATUS.DISPATCHED);
    expect(dispatched.acknowledgementDeadline).toBeDefined();

    // Receiving officer acknowledges
    const ack = service.acknowledgeReceipt(draft.referralId, 'officer_social_welfare_01', 'Case added to inspection queue.');
    expect(ack.status).toBe(REFERRAL_STATUS.ACKNOWLEDGED);
    expect(ack.receivingOfficerId).toBe('officer_social_welfare_01');
  });

  it('triggers recovery instructions when acknowledgement deadline expires', () => {
    const draft = service.draftReferral({
      citizenHash: 'user_1',
      originDepartment: 'Ward Office',
      targetDepartment: 'PWD Electrical Division',
      caseSubject: 'High Tension Wire Sagging'
    });

    const dispatched = service.authorizeAndDispatch(draft.referralId, 'user_1');
    // Simulate past deadline
    dispatched.acknowledgementDeadline = new Date(Date.now() - 1000).toISOString();

    const health = service.evaluateReferralHealth(draft.referralId);
    expect(health.status).toBe(REFERRAL_STATUS.FAILED_UNACKNOWLEDGED);
    expect(health.recoveryInstructions).toContain('Escalate via supervisory nodal helpline');
  });
});
