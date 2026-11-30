import { describe, it, expect, beforeEach } from 'vitest';
import {
  MultilingualContentReviewService,
  TRANSLATION_STATUS
} from './multilingualContentReviewService';

describe('MultilingualContentReviewService', () => {
  let service;

  beforeEach(() => {
    service = new MultilingualContentReviewService();
  });

  const editor = { actorId: 'ed_1', role: 'EDITOR' };
  const reviewer = { actorId: 'rev_1', role: 'TRANSLATION_REVIEWER' };

  it('links translations to canonical source revisions and provides side-by-side comparison', () => {
    // 1. Editor creates canonical source (rev 1)
    service.setSourceContent(
      'GUIDE-RATION',
      {
        title: 'How to add family members to Ration Card',
        body: 'Submit Form D along with birth certificate or marriage certificate.'
      },
      editor
    );

    // 2. Translator submits Hindi translation
    const transRes = service.submitTranslation(
      'GUIDE-RATION',
      'hi',
      {
        title: 'राशन कार्ड में परिवार के सदस्यों को कैसे जोड़ें',
        body: 'जन्म प्रमाण पत्र या विवाह प्रमाण पत्र के साथ फॉर्म डी जमा करें।'
      },
      { actorId: 'trans_hi' }
    );

    expect(transRes.success).toBe(true);
    expect(transRes.linkedSourceRevision).toBe(1);

    // 3. Side by side inspection
    const comparison = service.getComparison(transRes.translationKey);
    expect(comparison.isOutdated).toBe(false);
    expect(comparison.source.title).toContain('Ration Card');
    expect(comparison.translation.title).toContain('राशन कार्ड');
  });

  it('automatically flags translations as outdated when canonical source is updated', () => {
    service.setSourceContent('GUIDE-VOTER', { title: 'Voter Registration', body: 'Fill Form 6.' }, editor);
    const trans = service.submitTranslation('GUIDE-VOTER', 'ta', { title: 'வாக்காளர் பதிவு', body: 'படிவம் 6 நிரப்பவும்.' });

    expect(service.getComparison(trans.translationKey).isOutdated).toBe(false);

    // Source updated to Revision 2
    service.setSourceContent('GUIDE-VOTER', { title: 'Voter Registration 2026', body: 'Fill Form 6 online or via BLO.' }, editor);

    const compAfter = service.getComparison(trans.translationKey);
    expect(compAfter.isOutdated).toBe(true);
    expect(compAfter.source.revision).toBe(2);
    expect(compAfter.translation.linkedSourceRevision).toBe(1);
  });

  it('enforces multi-stage publication review gate', () => {
    service.setSourceContent('GUIDE-PENSION', { title: 'Pension Rules', body: 'Rules here' }, editor);
    const trans = service.submitTranslation('GUIDE-PENSION', 'bn', { title: 'পেনশন নিয়ম', body: 'নিয়মাবলী' });

    // Attempting to publish without approval
    const prematurePub = service.reviewTranslation(trans.translationKey, 'PUBLISH', reviewer);
    expect(prematurePub.success).toBe(false);
    expect(prematurePub.code).toBe('MUST_BE_APPROVED');

    // Approve first
    service.reviewTranslation(trans.translationKey, 'APPROVE', reviewer);
    const published = service.reviewTranslation(trans.translationKey, 'PUBLISH', reviewer);
    expect(published.success).toBe(true);
    expect(published.status).toBe(TRANSLATION_STATUS.PUBLISHED);
  });
});
