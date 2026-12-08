import { describe, it, expect } from 'vitest';
import {
  MODERATION_STATUS,
  enqueueFeedbackForModeration,
  resolveModerationItem,
} from './civicFeedbackModerationQueueService';

describe('Civic Service Feedback Evidence Moderation Queue (#1887)', () => {
  it('flags feedback containing 10-digit phone numbers as HIGH priority', () => {
    const item = enqueueFeedbackForModeration({
      serviceId: 'svc-ration',
      comment: 'Call me at 9876543210 for details.',
    });
    expect(item.flaggedForPii).toBe(true);
    expect(item.priority).toBe('HIGH');
    expect(item.status).toBe(MODERATION_STATUS.QUEUED);
  });

  it('resolves moderation items to APPROVED or REJECTED', () => {
    const item = enqueueFeedbackForModeration({
      serviceId: 'svc-ration',
      comment: 'Counter 2 was very helpful.',
    });
    const approved = resolveModerationItem(item, MODERATION_STATUS.APPROVED, 'mod-1');
    expect(approved.status).toBe(MODERATION_STATUS.APPROVED);
    expect(approved.moderatorId).toBe('mod-1');
  });
});
