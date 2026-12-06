import { describe, it, expect } from 'vitest';
import {
  KANYASHREE_TIERS,
  SEPARATE_SUPPORT_CATEGORIES,
  buildPrintableKanyashreeChecklist,
  evaluateSourceFreshness,
  hasProhibitedStudentPii
} from './wbKanyashreePathwaysService.js';

describe('wbKanyashreePathwaysService (#2225)', () => {
  it('keeps K1, K2, and K3 rules distinct with official source URLs, departments, academic year, and last-verified dates', () => {
    expect(KANYASHREE_TIERS).toHaveLength(3);
    const [k1, k2, k3] = KANYASHREE_TIERS;
    expect(k1.code).toBe('K1');
    expect(k2.code).toBe('K2');
    expect(k3.code).toBe('K3');
    expect(k1.officialSourceUrl).toBe('https://www.wbkanyashree.gov.in');
    expect(k3.officialSourceUrl).toBe('https://svmcm.wbhed.gov.in');
    expect(k1.academicYear).toBe('2026-27');
    expect(k3.administeringDepartment).toContain('Higher Education');

    // Separates scholarships, incentives, fee concessions, coaching, and maintenance assistance
    expect(SEPARATE_SUPPORT_CATEGORIES.map((c) => c.id)).toEqual([
      'scholarships',
      'incentives',
      'fee_concessions',
      'coaching_programmes',
      'maintenance_assistance'
    ]);
  });

  it('evaluates source freshness, expired academic cycles, PII blocking, and printable checklists', () => {
    expect(
      evaluateSourceFreshness({ lastVerified: '2026-12-01', academicYear: '2026-27' }, { now: '2026-12-06' })
    ).toEqual({ fresh: true, status: 'fresh', ageDays: 5 });

    expect(
      evaluateSourceFreshness({ lastVerified: '2025-01-01', academicYear: '2024-25' }, { now: '2026-12-06' }).status
    ).toBe('expired_cycle');

    expect(evaluateSourceFreshness(null).status).toBe('missing_date');

    expect(hasProhibitedStudentPii('Aadhaar 1234 5678 9012')).toBe(true);
    expect(hasProhibitedStudentPii('OTP 998877')).toBe(true);
    expect(hasProhibitedStudentPii('General study stage question')).toBe(false);

    const checklist = buildPrintableKanyashreeChecklist('k2');
    expect(checklist.title).toContain('K2');
    expect(checklist.items.length).toBeGreaterThanOrEqual(3);
  });
});
