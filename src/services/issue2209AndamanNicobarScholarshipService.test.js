import { describe, expect, it } from 'vitest';
import {
  UT_JURISDICTION,
  ANDAMAN_NICOBAR_SCHEMES,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getAndamanNicobarSchemes,
  formatPrintableSchoolNotice,
} from './issue2209AndamanNicobarScholarshipService';

describe('issue2209AndamanNicobarScholarshipService', () => {
  it('separates centrally sponsored (NSP) and UT-administered Andaman & Nicobar schemes', () => {
    const central = getAndamanNicobarSchemes('centrally_sponsored');
    const ut = getAndamanNicobarSchemes('ut_administered');

    expect(central).toHaveLength(1);
    expect(central[0].officialPortalUrl).toBe('https://scholarships.gov.in');
    expect(central[0].jurisdiction).toBe(UT_JURISDICTION);

    expect(ut).toHaveLength(1);
    expect(ut[0].officialPortalUrl).toBe('https://edurec.andaman.gov.in');
    expect(ut[0].jurisdiction).toBe(UT_JURISDICTION);
  });

  it('includes source URL, academic year, administering department, and lastVerified for every scheme', () => {
    for (const scheme of ANDAMAN_NICOBAR_SCHEMES) {
      expect(scheme.officialPortalUrl).toMatch(/^https:\/\//);
      expect(scheme.utPortalUrl).toMatch(/^https:\/\//);
      expect(scheme.academicYear).toBeTruthy();
      expect(scheme.administeringDepartment).toBeTruthy();
      expect(scheme.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const schemes = getAndamanNicobarSchemes(null, new Date('2026-04-01T00:00:00Z'));
    expect(schemes).toHaveLength(2);
    expect(schemes[0].freshness.isStale).toBe(false);
    expect(schemes[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(schemes[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('formats a low-connectivity printable school notice and returns null for unknown IDs', () => {
    const notice = formatPrintableSchoolNotice('an-nsp-tribal-post-matric');
    expect(notice).toContain(UT_JURISDICTION);
    expect(notice).toContain('https://scholarships.gov.in');
    expect(notice).toContain(PRIVACY_NOTICE);

    expect(formatPrintableSchoolNotice('unknown-id')).toBeNull();
  });
});
