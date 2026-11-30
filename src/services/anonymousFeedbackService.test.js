import { describe, it, expect, beforeEach } from 'vitest';
import {
  AnonymousFeedbackService,
  FEEDBACK_CATEGORIES,
  MODERATION_STATUS
} from './anonymousFeedbackService';

describe('AnonymousFeedbackService', () => {
  let service;

  beforeEach(() => {
    service = new AnonymousFeedbackService({
      rateLimitWindowMs: 1000,
      maxSubmissionsPerWindow: 2
    });
  });

  it('successfully records anonymous feedback without storing sensitive IP', () => {
    const result = service.submitFeedback(
      {
        category: FEEDBACK_CATEGORIES.SERVICE_ACCURACY,
        serviceCode: 'IN-DL-001',
        rating: 5,
        comment: 'The list of required documents for driving license renewal was completely accurate.'
      },
      { clientFingerprint: '192.168.1.1:Mozilla' }
    );

    expect(result.success).toBe(true);
    expect(result.feedbackId).toBeDefined();
    expect(result.moderationStatus).toBe(MODERATION_STATUS.PENDING_REVIEW);

    const record = service.feedbackStore.get(result.feedbackId);
    expect(record.clientHash).not.toContain('192.168.1.1');
    expect(record.clientHash).toMatch(/^client_/);
  });

  it('rejects submissions with bot honeypots filled', () => {
    const result = service.submitFeedback({
      category: FEEDBACK_CATEGORIES.SUGGESTION,
      comment: 'This is a genuine comment from a bot.',
      honeypotField: 'http://spam-site.com'
    });

    expect(result.success).toBe(false);
    expect(result.code).toBe('ABUSE_DETECTED');
  });

  it('enforces rate limits within the defined time window', () => {
    const ctx = { clientFingerprint: 'client-fingerprint-test' };
    const payload = {
      category: FEEDBACK_CATEGORIES.PORTAL_NAVIGATION,
      comment: 'Valid comment testing rate limiter window.'
    };

    const first = service.submitFeedback(payload, ctx);
    const second = service.submitFeedback(payload, ctx);
    const third = service.submitFeedback(payload, ctx);

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(third.success).toBe(false);
    expect(third.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('detects and blocks PII numbers like Aadhaar or phone numbers', () => {
    const aadhaarAttempt = service.submitFeedback({
      category: FEEDBACK_CATEGORIES.OFFICE_EXPERIENCE,
      comment: 'Officer asked for my Aadhaar number 2345 6789 0123 directly.'
    });

    expect(aadhaarAttempt.success).toBe(false);
    expect(aadhaarAttempt.code).toBe('PII_DETECTED');

    const phoneAttempt = service.submitFeedback({
      category: FEEDBACK_CATEGORIES.OFFICE_EXPERIENCE,
      comment: 'Please contact me back on 9876543210 regarding the portal error.'
    });

    expect(phoneAttempt.success).toBe(false);
    expect(phoneAttempt.code).toBe('PII_DETECTED');
  });

  it('flags spam keywords automatically for manual review', () => {
    const spamAttempt = service.submitFeedback({
      category: FEEDBACK_CATEGORIES.SUGGESTION,
      comment: 'Visit our portal for free crypto giveaway bonus immediately!'
    });

    expect(spamAttempt.success).toBe(true);
    expect(spamAttempt.moderationStatus).toBe(MODERATION_STATUS.FLAGGED_SPAM);
  });

  it('allows authorized admins to moderate feedback and prevents unauthorized users', () => {
    const res = service.submitFeedback({
      category: FEEDBACK_CATEGORIES.ACCESSIBILITY_ISSUE,
      comment: 'The ramp at the district portal center was blocked by parked two-wheelers.'
    });

    // Unauthorized attempt
    const unauth = service.moderateFeedback(res.feedbackId, MODERATION_STATUS.APPROVED, 'CITIZEN');
    expect(unauth.success).toBe(false);
    expect(unauth.code).toBe('UNAUTHORIZED');

    // Admin attempt
    const auth = service.moderateFeedback(res.feedbackId, MODERATION_STATUS.APPROVED, 'ADMIN');
    expect(auth.success).toBe(true);
    expect(auth.feedback.moderationStatus).toBe(MODERATION_STATUS.APPROVED);
  });
});
