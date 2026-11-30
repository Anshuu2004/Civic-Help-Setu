import { describe, it, expect, beforeEach } from 'vitest';
import { MultilingualCivicGuidanceReviewWorkflowService, REVIEW_STATUS } from './multilingualCivicGuidanceReviewWorkflowService';

describe('MultilingualCivicGuidanceReviewWorkflowService', () => {
  let service;

  beforeEach(() => {
    service = new MultilingualCivicGuidanceReviewWorkflowService();
  });

  it('submits, reviews with correction, and publishes regional translation', () => {
    const item = service.submitTranslationForReview({
      sourceContentId: 'scheme-pmkisan-eligibility',
      targetLanguage: 'hi',
      originalText: 'All landholding farmer families are eligible.',
      translatedText: 'सभी भूमिधारक किसान परिवार पात्र हैं।',
      translatorId: 'model-indic-v1'
    });

    expect(item.status).toBe(REVIEW_STATUS.PENDING_REVIEW);

    // Reviewer approves with minor polish
    const polished = 'सभी भूमिधारक किसान परिवार इस योजना के पात्र हैं।';
    const approved = service.reviewTranslation(item.reviewId, {
      reviewerId: 'linguist_amit',
      decision: 'APPROVE',
      reviewNotes: 'Verified against ministry gazette terminology.',
      suggestedCorrection: polished
    });

    expect(approved.status).toBe(REVIEW_STATUS.APPROVED);
    expect(approved.translatedText).toBe(polished);

    // Publish
    const published = service.publishTranslation(item.reviewId, 'admin_raj');
    expect(published.status).toBe(REVIEW_STATUS.PUBLISHED);
    expect(published.publishedBy).toBe('admin_raj');
  });

  it('prevents publishing unapproved translations', () => {
    const item = service.submitTranslationForReview({
      sourceContentId: 'scheme-ration-card',
      targetLanguage: 'ta',
      originalText: 'Submit address proof and family photograph.',
      translatedText: 'முகவரி சான்று மற்றும் குடும்பப் புகைப்படத்தைச் சமர்ப்பிக்கவும்.'
    });

    expect(() => {
      service.publishTranslation(item.reviewId, 'admin_raj');
    }).toThrow(/Cannot publish item in 'PENDING_REVIEW' state/);
  });

  it('rejects unsupported language codes', () => {
    expect(() => {
      service.submitTranslationForReview({
        sourceContentId: 'doc-guidelines',
        targetLanguage: 'zz',
        originalText: 'Guidelines',
        translatedText: 'Unknown'
      });
    }).toThrow(/Unsupported target language 'zz'/);
  });
});
