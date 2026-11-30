import { describe, it, expect, beforeEach } from 'vitest';
import {
  AssistedApplicationHandoffService,
  ASSISTANT_PERMISSIONS,
  ASSISTANCE_SESSION_STATUS
} from './assistedApplicationHandoffService';

describe('AssistedApplicationHandoffService', () => {
  let service;

  beforeEach(() => {
    service = new AssistedApplicationHandoffService({ defaultDurationHours: 12 });
  });

  it('creates an assistance session and scrubs sensitive excluded fields upon access', () => {
    const res = service.createAssistedSession('citizen_owner', {
      helperAlias: 'Elder Brother',
      scope: ASSISTANT_PERMISSIONS.READ_ONLY,
      durationHours: 6,
      allowedFormIds: ['FORM-INCOME-UP']
    });

    expect(res.success).toBe(true);
    expect(res.handoffToken).toBeDefined();

    const rawData = {
      applicantName: 'Rameshwar',
      annualIncome: 120000,
      password: 'PrivateAccountPassword',
      aadhaarNumber: '1234 5678 9012'
    };

    const accessed = service.accessApplicationData(res.handoffToken, 'FORM-INCOME-UP', rawData, 'helper_1');
    expect(accessed.success).toBe(true);
    expect(accessed.formData.applicantName).toBe('Rameshwar');
    expect(accessed.formData.password).toBeUndefined();
    expect(accessed.formData.aadhaarNumber).toBeUndefined();
    expect(accessed.canSubmit).toBe(false);
  });

  it('prevents read-only assistant from mutating form drafts', () => {
    const res = service.createAssistedSession('citizen_owner', {
      scope: ASSISTANT_PERMISSIONS.READ_ONLY
    });

    const editAttempt = service.updateDraftAsHelper(res.handoffToken, 'FORM-1', { field: 'new' }, 'helper_1');
    expect(editAttempt.success).toBe(false);
    expect(editAttempt.code).toBe('PERMISSION_DENIED');
  });

  it('allows owner to immediately revoke session and blocks further access', () => {
    const res = service.createAssistedSession('citizen_owner');
    const revoke = service.revokeSession(res.handoffToken, 'citizen_owner');

    expect(revoke.success).toBe(true);
    expect(revoke.status).toBe(ASSISTANCE_SESSION_STATUS.REVOKED_BY_OWNER);

    const tryAccess = service.accessApplicationData(res.handoffToken, 'FORM-1', {});
    expect(tryAccess.success).toBe(false);
    expect(tryAccess.code).toBe('SESSION_INACTIVE');
  });

  it('prevents another user from revoking an owner’s assistance session', () => {
    const res = service.createAssistedSession('citizen_owner');
    const attackerAttempt = service.revokeSession(res.handoffToken, 'attacker_user');

    expect(attackerAttempt.success).toBe(false);
    expect(attackerAttempt.code).toBe('FORBIDDEN');
  });
});
