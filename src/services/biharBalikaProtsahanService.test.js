import { describe, it, expect } from 'vitest';
import {
  BIHAR_PROTSAHAN_CYCLES,
  BIHAR_PROTSAHAN_PROVENANCE,
  SEPARATE_BIHAR_SUPPORT_CATEGORIES,
  buildPrintableHindiChecklist,
  evaluateCycleFreshness,
  hasProhibitedStudentPii
} from './biharBalikaProtsahanService.js';

describe('biharBalikaProtsahanService (#2222)', () => {
  it('keeps provenance, active vs historical cycles, and scheme separation distinct', () => {
    expect(BIHAR_PROTSAHAN_PROVENANCE.officialSourceUrl).toBe('https://medhasoft.bihar.gov.in');
    expect(BIHAR_PROTSAHAN_PROVENANCE.administeringDepartment).toContain('Education Department');
    expect(BIHAR_PROTSAHAN_CYCLES[0].status).toBe('active');
    expect(BIHAR_PROTSAHAN_CYCLES[1].status).toBe('historical');

    expect(SEPARATE_BIHAR_SUPPORT_CATEGORIES.map((c) => c.id)).toEqual([
      'incentives',
      'scholarships',
      'fee_concessions',
      'coaching_programmes',
      'maintenance_assistance'
    ]);
  });

  it('evaluates source freshness, expired cycles, PII blocking, and Hindi printable checklist', () => {
    expect(
      evaluateCycleFreshness(BIHAR_PROTSAHAN_CYCLES[0], { now: '2026-12-06' })
    ).toEqual({ fresh: true, status: 'fresh', ageDays: 0 });

    expect(
      evaluateCycleFreshness(BIHAR_PROTSAHAN_CYCLES[1], { now: '2026-12-06' }).status
    ).toBe('expired_cycle');

    expect(evaluateCycleFreshness(null).status).toBe('missing_date');
    expect(hasProhibitedStudentPii('Aadhaar 1234 5678 9012')).toBe(true);
    expect(hasProhibitedStudentPii('OTP 112233')).toBe(true);
    expect(hasProhibitedStudentPii('MedhaSoft status check')).toBe(false);

    const hiChecklist = buildPrintableHindiChecklist('hi');
    expect(hiChecklist.title).toContain('प्रोत्साहन');
    expect(hiChecklist.items.length).toBeGreaterThanOrEqual(3);
  });
});
