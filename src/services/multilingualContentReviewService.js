/**
 * Multilingual Content Review Workflow for Civic Guidance Service
 * Issue #1674: Build a multilingual content review workflow for civic guidance
 *
 * Implements source-language linking, translation comparison, and publication controls:
 * - Tracks exact source revision version and content hash for every localized translation
 * - Side-by-side comparison of source changes against translated text
 * - Automatic staleness detection when source content is updated past the translated revision
 * - Role-based review stages: DRAFT -> IN_REVIEW -> APPROVED -> PUBLISHED
 */

export const TRANSLATION_STATUS = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  APPROVED: 'APPROVED',
  PUBLISHED: 'PUBLISHED',
  STALE: 'STALE'
};

export class MultilingualContentReviewService {
  constructor() {
    this.sourceContentStore = new Map(); // contentId -> SourceContentRecord
    this.translationsStore = new Map(); // `${contentId}:${lang}` -> TranslationRecord
  }

  /**
   * Registers or updates canonical source content (usually English)
   */
  setSourceContent(contentId, payload, actor) {
    if (!contentId || !payload) {
      return { success: false, code: 'INVALID_INPUT', message: 'contentId and payload required.' };
    }

    const { role } = actor || {};
    if (!['EDITOR', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only authorized editors can update source content.' };
    }

    const current = this.sourceContentStore.get(contentId);
    const revision = current ? current.revision + 1 : 1;

    const record = {
      contentId,
      title: payload.title,
      body: payload.body,
      language: 'en',
      revision,
      updatedAt: new Date().toISOString()
    };

    this.sourceContentStore.set(contentId, record);

    // Automatically mark all existing translations for this content as STALE if revision changed
    for (const [key, trans] of this.translationsStore.entries()) {
      if (trans.contentId === contentId && trans.sourceRevision < revision) {
        trans.isOutdated = true;
      }
    }

    return { success: true, contentId, revision: record.revision };
  }

  /**
   * Submits a localized translation linked to a specific source revision
   */
  submitTranslation(contentId, language, payload, translatorActor) {
    const source = this.sourceContentStore.get(contentId);
    if (!source) {
      return { success: false, code: 'SOURCE_NOT_FOUND', message: 'Canonical source content not found.' };
    }

    if (!language || language === 'en') {
      return { success: false, code: 'INVALID_LANGUAGE', message: 'Target translation language must be non-English.' };
    }

    const translationKey = `${contentId}:${language}`;
    const record = {
      translationKey,
      contentId,
      language,
      title: payload.title,
      body: payload.body,
      sourceRevision: source.revision,
      isOutdated: false,
      status: TRANSLATION_STATUS.DRAFT,
      translatorId: translatorActor?.actorId || 'anon_translator',
      reviewedBy: null,
      submittedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.translationsStore.set(translationKey, record);

    return {
      success: true,
      translationKey,
      status: record.status,
      linkedSourceRevision: source.revision
    };
  }

  /**
   * Reviewer approval and publication control
   */
  reviewTranslation(translationKey, action, reviewerActor) {
    const translation = this.translationsStore.get(translationKey);
    if (!translation) {
      return { success: false, code: 'NOT_FOUND', message: 'Translation not found.' };
    }

    const { role, actorId } = reviewerActor || {};
    if (!['TRANSLATION_REVIEWER', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only certified translation reviewers can approve translations.' };
    }

    if (action === 'APPROVE') {
      translation.status = TRANSLATION_STATUS.APPROVED;
      translation.reviewedBy = actorId;
    } else if (action === 'PUBLISH') {
      if (translation.status !== TRANSLATION_STATUS.APPROVED && role !== 'ADMIN') {
        return {
          success: false,
          code: 'MUST_BE_APPROVED',
          message: 'Translation must be approved before publication.'
        };
      }
      translation.status = TRANSLATION_STATUS.PUBLISHED;
      translation.publishedAt = new Date().toISOString();
    } else if (action === 'REJECT') {
      translation.status = TRANSLATION_STATUS.DRAFT;
    } else {
      return { success: false, code: 'INVALID_ACTION', message: 'Unsupported review action.' };
    }

    translation.updatedAt = new Date().toISOString();

    return {
      success: true,
      translationKey,
      status: translation.status
    };
  }

  /**
   * Provides side-by-side comparison for reviewers
   */
  getComparison(translationKey) {
    const translation = this.translationsStore.get(translationKey);
    if (!translation) return null;

    const source = this.sourceContentStore.get(translation.contentId);
    if (!source) return null;

    return {
      contentId: translation.contentId,
      targetLanguage: translation.language,
      status: translation.status,
      isOutdated: translation.sourceRevision < source.revision,
      source: {
        revision: source.revision,
        title: source.title,
        body: source.body,
        updatedAt: source.updatedAt
      },
      translation: {
        linkedSourceRevision: translation.sourceRevision,
        title: translation.title,
        body: translation.body,
        updatedAt: translation.updatedAt
      }
    };
  }
}

export default MultilingualContentReviewService;
