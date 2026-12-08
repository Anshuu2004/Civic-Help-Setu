import { describe, it, expect, beforeEach } from 'vitest';
import {
  SessionTimeoutDraftRecoveryService,
  SESSION_STATE
} from './sessionTimeoutDraftRecoveryService';

describe('SessionTimeoutDraftRecoveryService', () => {
  let service;

  beforeEach(() => {
    service = new SessionTimeoutDraftRecoveryService({
      sessionTimeoutMs: 10 * 1000, // 10 seconds for testing
      warningWindowMs: 3 * 1000 // 3 seconds warning
    });
  });

  it('evaluates active, warning, and expired session states accurately', () => {
    const start = 10000;
    service.touchSession('sess_1', 'user_1');
    service.sessions.get('sess_1').lastActivityTime = start;
    service.sessions.get('sess_1').expiresAt = start + 10000;
    service.sessions.get('sess_1').warningAt = start + 7000;

    // Normal active state
    const activeCheck = service.evaluateSession('sess_1', start + 2000);
    expect(activeCheck.state).toBe(SESSION_STATE.ACTIVE);

    // Warning state (past 7000ms)
    const warnCheck = service.evaluateSession('sess_1', start + 8000);
    expect(warnCheck.state).toBe(SESSION_STATE.WARNING);
    expect(warnCheck.secondsRemaining).toBe(2);

    // Expired state (past 10000ms)
    const expCheck = service.evaluateSession('sess_1', start + 11000);
    expect(expCheck.state).toBe(SESSION_STATE.EXPIRED);
  });

  it('sanitizes password and Aadhaar fields when saving form drafts', () => {
    const rawData = {
      applicantName: 'Ramesh Sharma',
      selectedTehsil: 'North Zone',
      password: 'PlainSecretPassword',
      aadhaarNumber: '1234 5678 9012'
    };

    const saveRes = service.saveDraft('user_1', 'FORM-INCOME', rawData);
    expect(saveRes.success).toBe(true);

    const recovered = service.recoverDraft('user_1', 'FORM-INCOME');
    expect(recovered.success).toBe(true);
    expect(recovered.draft.formData.applicantName).toBe('Ramesh Sharma');
    expect(recovered.draft.formData.password).toBeUndefined();
    expect(recovered.draft.formData.aadhaarNumber).toBeUndefined();
  });

  it('increments version on subsequent draft saves', () => {
    service.saveDraft('user_2', 'FORM-VOTER', { step: 1 });
    const second = service.saveDraft('user_2', 'FORM-VOTER', { step: 2 });
    expect(second.version).toBe(2);
  });
});
