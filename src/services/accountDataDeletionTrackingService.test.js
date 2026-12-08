import { describe, it, expect, beforeEach } from 'vitest';
import {
  AccountDataDeletionTrackingService,
  DELETION_STATUS
} from './accountDataDeletionTrackingService';

describe('AccountDataDeletionTrackingService', () => {
  let service;

  beforeEach(() => {
    service = new AccountDataDeletionTrackingService({ coolingOffPeriodDays: 5 });
  });

  it('schedules an account deletion request with a cooling-off period', () => {
    const res = service.requestDeletion('user_99', 'No longer using the portal');
    expect(res.success).toBe(true);
    expect(res.requestId).toBeDefined();
    expect(res.status).toBe(DELETION_STATUS.COOLING_OFF);
    expect(res.purgeScheduledAt).toBeDefined();

    const record = service.getRequestStatus(res.requestId, 'user_99');
    expect(record.auditHistory.length).toBe(1);
  });

  it('blocks duplicate deletion requests while one is already pending', () => {
    service.requestDeletion('user_99');
    const duplicate = service.requestDeletion('user_99');
    expect(duplicate.success).toBe(false);
    expect(duplicate.code).toBe('ACTIVE_REQUEST_EXISTS');
  });

  it('allows the user to cancel deletion within cooling-off period', () => {
    const req = service.requestDeletion('user_101');
    const cancelRes = service.cancelDeletion(req.requestId, 'user_101');

    expect(cancelRes.success).toBe(true);
    expect(cancelRes.status).toBe(DELETION_STATUS.CANCELLED);

    const record = service.getRequestStatus(req.requestId, 'user_101');
    expect(record.cancelledAt).toBeDefined();
  });

  it('prevents another user from cancelling a deletion request', () => {
    const req = service.requestDeletion('user_legit');
    const attack = service.cancelDeletion(req.requestId, 'user_malicious');

    expect(attack.success).toBe(false);
    expect(attack.code).toBe('FORBIDDEN');
  });

  it('purges records when the scheduled cooling-off date is reached', () => {
    const req = service.requestDeletion('user_aging');
    const record = service.requests.get(req.requestId);

    // Fast-forward 6 days
    const futureDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000);
    const purgeResult = service.processScheduledPurges(futureDate);

    expect(purgeResult.processedCount).toBe(1);
    expect(record.status).toBe(DELETION_STATUS.PURGED);
    expect(record.purgedAt).toBeDefined();
  });
});
