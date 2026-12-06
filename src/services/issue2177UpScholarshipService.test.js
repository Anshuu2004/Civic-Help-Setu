import { describe, expect, it } from 'vitest';
import {
  UP_JURISDICTION,
  UP_SCHOLARSHIP_ROUTES,
  STEP_BY_STEP_CHECKLIST,
  COMMON_REJECTION_REASONS,
  BILINGUAL_EXPLAINER,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getUpScholarshipRoutes,
  formatSchoolNoticeSummary,
} from './issue2177UpScholarshipService';

describe('issue2177UpScholarshipService', () => {
  it('separates Pre-Matric, Post-Matric Intermediate, and Post-Matric Other Than Intermediate routes', () => {
    const pre = getUpScholarshipRoutes('pre_matric');
    const inter = getUpScholarshipRoutes('post_matric_inter');
    const other = getUpScholarshipRoutes('post_matric_other');

    expect(pre).toHaveLength(1);
    expect(inter).toHaveLength(1);
    expect(other).toHaveLength(1);
    expect(pre[0].jurisdiction).toBe(UP_JURISDICTION);
  });

  it('includes source URL, grievance URL, academic year, administering department, and lastVerified', () => {
    for (const route of UP_SCHOLARSHIP_ROUTES) {
      expect(route.officialPortalUrl).toBe('https://scholarship.up.gov.in');
      expect(route.grievanceUrl).toBe('https://jansunwai.up.nic.in');
      expect(route.academicYear).toBeTruthy();
      expect(route.administeringDepartment).toBeTruthy();
      expect(route.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getUpScholarshipRoutes(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(3);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('provides checklist, rejection reasons, Hindi/English explainer, and school notice summary', () => {
    expect(STEP_BY_STEP_CHECKLIST.length).toBeGreaterThanOrEqual(4);
    expect(COMMON_REJECTION_REASONS.length).toBeGreaterThanOrEqual(3);
    expect(BILINGUAL_EXPLAINER[0].titleHi).toBeTruthy();
    expect(BILINGUAL_EXPLAINER[0].bodyHi).toBeTruthy();

    const summary = formatSchoolNoticeSummary('pre_matric');
    expect(summary).toContain(UP_JURISDICTION);
    expect(summary).toContain('https://scholarship.up.gov.in');
    expect(formatSchoolNoticeSummary('unknown')).toBeNull();
  });
});
