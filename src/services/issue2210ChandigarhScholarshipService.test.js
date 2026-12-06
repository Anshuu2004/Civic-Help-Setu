import { describe, expect, it } from 'vitest';
import {
  BENEFIT_TYPES,
  CHANDIGARH_SCHOLARSHIP_ROUTES,
  DOCUMENT_CHECKLIST,
  BILINGUAL_FAQS,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getChandigarhScholarshipRoutes,
} from './issue2210ChandigarhScholarshipService';

describe('issue2210ChandigarhScholarshipService', () => {
  it('separates centrally sponsored and UT-administered Chandigarh scholarship routes', () => {
    const central = getChandigarhScholarshipRoutes(BENEFIT_TYPES.CENTRALLY_SPONSORED);
    const ut = getChandigarhScholarshipRoutes(BENEFIT_TYPES.UT_ADMINISTERED);

    expect(central).toHaveLength(1);
    expect(central[0].officialPortalUrl).toBe('https://scholarships.gov.in');

    expect(ut).toHaveLength(1);
    expect(ut[0].officialPortalUrl).toBe('https://dhe.chd.gov.in');
  });

  it('includes source URL, academic year, administering department, and lastVerified for every route', () => {
    for (const route of CHANDIGARH_SCHOLARSHIP_ROUTES) {
      expect(route.officialPortalUrl).toMatch(/^https:\/\//);
      expect(route.grievanceUrl).toMatch(/^https:\/\//);
      expect(route.academicYear).toBeTruthy();
      expect(route.administeringDepartment).toBeTruthy();
      expect(route.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const freshRoutes = getChandigarhScholarshipRoutes(null, new Date('2026-04-01T00:00:00Z'));
    expect(freshRoutes).toHaveLength(2);
    expect(freshRoutes[0].freshness.isStale).toBe(false);
    expect(freshRoutes[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(freshRoutes[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('bad-date', new Date()).status).toBe('invalid-date');
  });

  it('provides document checklist and bilingual Hindi/English FAQs', () => {
    expect(DOCUMENT_CHECKLIST.length).toBeGreaterThanOrEqual(5);
    expect(BILINGUAL_FAQS.length).toBeGreaterThanOrEqual(2);
    for (const faq of BILINGUAL_FAQS) {
      expect(faq.questionEn).toBeTruthy();
      expect(faq.questionHi).toBeTruthy();
      expect(faq.answerEn).toBeTruthy();
      expect(faq.answerHi).toBeTruthy();
    }
  });
});
