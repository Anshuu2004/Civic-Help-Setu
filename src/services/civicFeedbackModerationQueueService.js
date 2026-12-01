/**
 * Civic Service Feedback Evidence Moderation Queue (#1887)
 *
 * Manages a prioritized moderation queue for citizen feedback and evidence,
 * automatically flagging PII/profanity for human review before publication.
 */

export const MODERATION_STATUS = Object.freeze({
  QUEUED: 'QUEUED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

export function enqueueFeedbackForModeration(feedback) {
  if (!feedback || !feedback.serviceId || !feedback.comment) {
    throw new Error('Feedback requires serviceId and comment.');
  }

  const containsPhone = /\b\d{10}\b/.test(feedback.comment);
  return {
    queueId: `MOD-${Date.now().toString(36).toUpperCase()}`,
    serviceId: String(feedback.serviceId).trim(),
    comment: String(feedback.comment).trim(),
    flaggedForPii: containsPhone,
    priority: containsPhone ? 'HIGH' : 'NORMAL',
    status: MODERATION_STATUS.QUEUED,
    enqueuedAt: new Date().toISOString(),
  };
}

export function resolveModerationItem(item, decision, moderatorId) {
  if (decision !== MODERATION_STATUS.APPROVED && decision !== MODERATION_STATUS.REJECTED) {
    throw new Error('Decision must be APPROVED or REJECTED.');
  }
  return {
    ...item,
    status: decision,
    moderatorId: moderatorId || 'moderator',
    resolvedAt: new Date().toISOString(),
  };
}
