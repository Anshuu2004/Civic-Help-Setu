import { describe, expect, it } from 'vitest';
import {
  WB_JURISDICTION,
  WB_SCHOLARSHIP_SCHEMES,
  SCHEME_COMPARISON,
  BILINGUAL_SUMMARIES,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getWbScholarshipSchemes,
} from './issue2181WbSvmcmAikyashreeService';

describe('issue2181WbSvmcmAikyashreeService', () => {
  it('maintains separate scheme records for SVMCM and Aikyashree', () => {
    const svmcm = getWbScholarshipSchemes('svmcm');
    const aikyashree = getWbScholarshipSchemes('aikyashree');

    expect(svmcm).toHaveLength(1);
    expect(svmcm[0].officialPortalUrl).toBe('https://svmcm.wbhed.gov.in');
    expect(svmcm[0].jurisdiction).toBe(WB_JURISDICTION);

    expect(aikyashree).toHaveLength(1);
    expect(aikyashree[0].officialPortalUrl).toBe('https://wbmdfcscholarship.in');
    expect(aikyashree[0].jurisdiction).toBe(WB_JURISDICTION);
  });

  it('includes source URL, academic year, administering department, and lastVerified for every scheme', () => {
    for (const scheme of WB_SCHOLARSHIP_SCHEMES) {
      expect(scheme.officialPortalUrl).toMatch(/^https:\/\//);
      expect(scheme.academicYear).toBeTruthy();
      expect(scheme.administeringDepartment).toBeTruthy();
      expect(scheme.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getWbScholarshipSchemes(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(2);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('provides scheme comparison and Bengali/English summaries', () => {
    expect(SCHEME_COMPARISON.length).toBeGreaterThanOrEqual(3);
    expect(BILINGUAL_SUMMARIES.length).toBeGreaterThanOrEqual(1);
    expect(BILINGUAL_SUMMARIES[0].titleBn).toBeTruthy();
    expect(BILINGUAL_SUMMARIES[0].bodyBn).toBeTruthy();
  });
});
