import { describe, expect, it } from 'vitest';
import {
  PUNJAB_JURISDICTION,
  PUNJAB_SCHEME_PATHWAYS,
  BILINGUAL_AWARENESS,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getPunjabScholarshipPathways,
  formatPrintableCollegeChecklist,
} from './issue2202PunjabAshirwadAmbedkarService';

describe('issue2202PunjabAshirwadAmbedkarService', () => {
  it('keeps Ashirwad and Dr Ambedkar scholarship pathways distinct', () => {
    const ashirwad = getPunjabScholarshipPathways('ashirwad');
    const ambedkar = getPunjabScholarshipPathways('dr_ambedkar');

    expect(ashirwad).toHaveLength(1);
    expect(ashirwad[0].officialPortalUrl).toBe('https://ashirwad.punjab.gov.in');
    expect(ashirwad[0].fundingType).toBe('state_sponsored');

    expect(ambedkar).toHaveLength(1);
    expect(ambedkar[0].officialPortalUrl).toBe('https://scholarships.punjab.gov.in');
    expect(ambedkar[0].fundingType).toBe('centrally_sponsored_and_state_share');
  });

  it('includes source URL, academic year, administering department, and lastVerified for every pathway', () => {
    for (const pathway of PUNJAB_SCHEME_PATHWAYS) {
      expect(pathway.officialPortalUrl).toMatch(/^https:\/\//);
      expect(pathway.grievanceUrl).toMatch(/^https:\/\//);
      expect(pathway.academicYear).toBeTruthy();
      expect(pathway.administeringDepartment).toBeTruthy();
      expect(pathway.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getPunjabScholarshipPathways(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(2);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('bad-date', new Date()).status).toBe('invalid-date');
  });

  it('provides Punjabi/English awareness content and printable college checklist', () => {
    expect(BILINGUAL_AWARENESS.length).toBeGreaterThanOrEqual(2);
    for (const item of BILINGUAL_AWARENESS) {
      expect(item.titleEn).toBeTruthy();
      expect(item.titlePa).toBeTruthy();
      expect(item.bodyEn).toBeTruthy();
      expect(item.bodyPa).toBeTruthy();
    }

    const checklist = formatPrintableCollegeChecklist('dr_ambedkar');
    expect(checklist).toContain(PUNJAB_JURISDICTION);
    expect(checklist).toContain('https://scholarships.punjab.gov.in');
    expect(checklist).toContain(PRIVACY_NOTICE);
    expect(formatPrintableCollegeChecklist('unknown')).toBeNull();
  });
});
