import { describe, it, expect, beforeEach } from 'vitest';
import { RevocableAssistedApplicationHandoffService, DELEGATION_SCOPES, DELEGATION_STATUS } from './revocableAssistedApplicationHandoffService';

describe('RevocableAssistedApplicationHandoffService', () => {
  let service;

  beforeEach(() => {
    service = new RevocableAssistedApplicationHandoffService();
  });

  it('allows authorized helper to access draft and records audit trail', () => {
    const delegation = service.createDelegation({
      citizenId: 'cit_elderly_ramesh',
      helperId: 'csc_operator_anil',
      applicationId: 'pension_app_441',
      scopes: [DELEGATION_SCOPES.VIEW_DRAFT, DELEGATION_SCOPES.EDIT_DRAFT],
      expiresInHours: 12
    });

    expect(delegation.status).toBe(DELEGATION_STATUS.ACTIVE);

    // Permitted access
    const allowed = service.assertAccess(delegation.delegationId, 'csc_operator_anil', DELEGATION_SCOPES.EDIT_DRAFT);
    expect(allowed).toBe(true);

    const logs = service.getAuditLogs(delegation.delegationId);
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.some(l => l.action === 'DRAFT_ACCESSED')).toBe(true);
  });

  it('rejects unpermitted scope requests', () => {
    const delegation = service.createDelegation({
      citizenId: 'cit_user',
      helperId: 'volunteer_priya',
      applicationId: 'app_100',
      scopes: [DELEGATION_SCOPES.VIEW_DRAFT]
    });

    expect(() => {
      service.assertAccess(delegation.delegationId, 'volunteer_priya', DELEGATION_SCOPES.UPLOAD_ATTACHMENT);
    }).toThrow(/Scope 'UPLOAD_ATTACHMENT' is not permitted/);
  });

  it('immediately blocks access upon citizen revocation', () => {
    const delegation = service.createDelegation({
      citizenId: 'cit_user',
      helperId: 'helper_bob',
      applicationId: 'app_200'
    });

    service.revokeDelegation(delegation.delegationId, 'cit_user', 'No longer need assistance');

    expect(() => {
      service.assertAccess(delegation.delegationId, 'helper_bob', DELEGATION_SCOPES.VIEW_DRAFT);
    }).toThrow(/Citizen has revoked this delegation/);
  });
});
