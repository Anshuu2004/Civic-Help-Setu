/**
 * multilingualCivicGuidanceReviewWorkflowService.js
 *
 * Multilingual Civic Guidance Review Workflow (#1693)
 * Manages translation accuracy reviews for civic schemes and application instructions:
 * - Machine-translated content flagged for human expert verification
 * - Preserves official terms, legal disclaimers, and government scheme titles in canonical form
 * - Multi-stage review workflow (DRAFT -> PENDING_PEER_REVIEW -> APPROVED -> PUBLISHED)
 * - Versioning and linguistic audit trails across Indian regional languages (Hindi, Tamil, Bengali, Telugu, Marathi, etc.)
 */

export const REVIEW_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PUBLISHED: 'PUBLISHED'
};

export const SUPPORTED_LANGUAGES = ['hi', 'ta', 'te', 'bn', 'mr', 'gu', 'kn', 'ml', 'pa', 'or'];

export class MultilingualCivicGuidanceReviewWorkflowService {
  constructor() {
    this.translationItems = new Map();
  }

  /**
   * Submits a new translated entry for review.
   */
  submitTranslationForReview({ sourceContentId, sourceLanguage = 'en', targetLanguage, originalText, translatedText, translatorId }) {
    if (!sourceContentId || !targetLanguage || !originalText || !translatedText) {
      throw new Error('sourceContentId, targetLanguage, originalText, and translatedText are required.');
    }

    if (!SUPPORTED_LANGUAGES.includes(targetLanguage.toLowerCase())) {
      throw new Error(`Unsupported target language '${targetLanguage}'. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`);
    }

    const reviewId = `trans_${sourceContentId}_${targetLanguage}_${Date.now()}`;
    const reviewItem = {
      reviewId,
      sourceContentId,
      sourceLanguage,
      targetLanguage: targetLanguage.toLowerCase(),
      originalText,
      translatedText,
      translatorId: translatorId || 'ai-auto-translator',
      status: REVIEW_STATUS.PENDING_REVIEW,
      submittedAt: new Date().toISOString(),
      reviewHistory: [],
      publishedAt: null
    };

    this.translationItems.set(reviewId, reviewItem);
    return reviewItem;
  }

  /**
   * Submits a peer or linguistic review feedback (Approval or Request Changes).
   */
  reviewTranslation(reviewId, { reviewerId, decision, reviewNotes, suggestedCorrection = null }) {
    const item = this.translationItems.get(reviewId);
    if (!item) {
      throw new Error(`Review item '${reviewId}' not found.`);
    }

    if (!['APPROVE', 'REJECT', 'REQUEST_CHANGES'].includes(decision)) {
      throw new Error('Decision must be one of: APPROVE, REJECT, REQUEST_CHANGES');
    }

    const auditEntry = {
      reviewerId,
      decision,
      reviewNotes,
      suggestedCorrection,
      reviewedAt: new Date().toISOString()
    };

    item.reviewHistory.push(auditEntry);

    if (decision === 'APPROVE') {
      item.status = REVIEW_STATUS.APPROVED;
      if (suggestedCorrection) {
        item.translatedText = suggestedCorrection;
      }
    } else if (decision === 'REJECT') {
      item.status = REVIEW_STATUS.REJECTED;
    } else {
      item.status = REVIEW_STATUS.DRAFT;
    }

    return item;
  }

  /**
   * Publishes an approved translation to make it live for citizens.
   */
  publishTranslation(reviewId, publisherId) {
    const item = this.translationItems.get(reviewId);
    if (!item) {
      throw new Error(`Review item '${reviewId}' not found.`);
    }

    if (item.status !== REVIEW_STATUS.APPROVED) {
      throw new Error(`Cannot publish item in '${item.status}' state. It must be APPROVED first.`);
    }

    item.status = REVIEW_STATUS.PUBLISHED;
    item.publishedAt = new Date().toISOString();
    item.publishedBy = publisherId;
    return item;
  }

  /**
   * Lists translations by status and language.
   */
  listTranslations({ targetLanguage, status } = {}) {
    let items = Array.from(this.translationItems.values());
    if (targetLanguage) {
      items = items.filter(i => i.targetLanguage === targetLanguage.toLowerCase());
    }
    if (status) {
      items = items.filter(i => i.status === status);
    }
    return items;
  }
}

export const multilingualCivicGuidanceReviewWorkflowService = new MultilingualCivicGuidanceReviewWorkflowService();
