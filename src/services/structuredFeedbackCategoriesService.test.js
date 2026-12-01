import { describe, it, expect, beforeEach } from 'vitest';
import {
  submitStructuredFeedback,
  moderateStructuredFeedback,
  getStructuredFeedbackSummary,
  getStructuredFeedbackAuditLog,
  migrateLegacyFeedbackRecord,
  clearStructuredFeedbackForTesting,
} from './structuredFeedbackCategoriesService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-dl-1',
    name: 'Driving Licence Renewal',
    officialUrl: 'https://parivahan.gov.in',
    lastVerified: '2026-10-01',
  },
];

describe('structuredFeedbackCategoriesService', () => {
  beforeEach(() => {
    clearStructuredFeedbackForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('submits categorized feedback separated from official claims and supports role-gated moderation', () => {
    const entry = submitStructuredFeedback({
      serviceId: 'svc-dl-1',
      categoryId: 'incorrect_fee_or_timeline',
      summary: 'Portal displays updated smart card fee of INR 200.',
      observedUrl: 'https://parivahan.gov.in/fee',
      services: SAMPLE_SERVICES,
    });

    expect(entry.isOfficialClaim).toBe(false);
    expect(entry.provenance).toBe('user_feedback');
    expect(entry.officialUrl).toBe('https://parivahan.gov.in/');
    expect(entry.lastVerified).toBe('2026-10-01');

    const moderated = moderateStructuredFeedback({
      feedbackId: entry.feedbackId,
      status: 'reviewed',
      moderatorNote: 'Queued for fee schedule verification.',
      actor: { role: 'moderator' },
    });
    expect(moderated.status).toBe('reviewed');

    const summary = getStructuredFeedbackSummary({ categoryId: 'incorrect_fee_or_timeline' });
    expect(summary.total).toBe(1);
    expect(summary.byCategory.incorrect_fee_or_timeline).toBe(1);

    const log = getStructuredFeedbackAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(1);
  });

  it('migrates legacy records and rejects invalid categories, PII, unsafe URLs, and unauthorized moderators', () => {
    const migrated = migrateLegacyFeedbackRecord({ id: 'old-1', comment: 'Broken link' });
    expect(migrated.categoryId).toBe('missing_document_guidance');
    expect(migrated.isOfficialClaim).toBe(false);

    expect(() =>
      submitStructuredFeedback({
        serviceId: 'svc-dl-1',
        categoryId: 'unknown_cat',
        summary: 'Valid summary text',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/Invalid feedback category/i);

    expect(() =>
      submitStructuredFeedback({
        serviceId: 'svc-dl-1',
        categoryId: 'outdated_official_link',
        summary: 'Email citizen@example.com for help',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);

    expect(() =>
      submitStructuredFeedback({
        serviceId: 'svc-dl-1',
        categoryId: 'outdated_official_link',
        summary: 'Unsafe URL test',
        observedUrl: 'javascript:alert(1)',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/HTTP\/HTTPS/i);

    const entry = submitStructuredFeedback({
      serviceId: 'svc-dl-1',
      categoryId: 'positive_verification',
      summary: 'Steps worked smoothly.',
      services: SAMPLE_SERVICES,
    });

    expect(() =>
      moderateStructuredFeedback({
        feedbackId: entry.feedbackId,
        status: 'resolved',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);
  });
});
