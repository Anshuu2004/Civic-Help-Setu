import { describe, it, expect } from 'vitest';
import { NMMSS_SCHEME, guideNmmss, portalFallback } from './issue2316NmmssScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, transitionApplication } from './aicteScholarshipJourneyCore.js';

const NOW = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  stage: 'applying', currentClass: 9, selectedInStateTest: true, classVIIMarksMet: true, classVIIIMarksMet: true, promotedToClassIX: true,
  incomeWithinLimit: true, schoolType: 'government', diplomaOrCertificateCourse: false, noOtherCentralScholarship: true,
};
const CONTINUING = {
  stage: 'continuing', currentClass: 11, incomeWithinLimit: true, schoolType: 'government-aided', diplomaOrCertificateCourse: false,
  noOtherCentralScholarship: true, promotedInFirstAttempt: true, classXMarksMet: true, noGapInStudies: true,
};
const status = (j, id) => j.criteria.find((c) => c.id === id)?.status;

describe('NMMSS record', () => {
  it('points every rule, document and source at an official https scholarships.gov.in page', () => {
    for (const c of NMMSS_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(NMMSS_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of NMMSS_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/scholarships\.gov\.in\//);
  });

  it('is the March 2022 guideline, read in full, and says what it could not date', () => {
    expect(NMMSS_SCHEME.guidelineVersion).toMatch(/March 2022/);
    expect(NMMSS_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
    expect(NMMSS_SCHEME.administeredBy).toMatch(/Department of School Education and Literacy/);
  });

  it('is frozen, so a rule cannot be changed by accident', () => {
    expect(Object.isFrozen(NMMSS_SCHEME)).toBe(true);
    expect(Object.isFrozen(NMMSS_SCHEME.cycle)).toBe(true);
  });
});

describe('fresh award at class IX', () => {
  it('finds no blocker when every condition is met, and never promises an award', () => {
    const j = guideNmmss(FRESH, { now: NOW });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.mode).toBe('fresh');
    expect(j.criteria.map((c) => c.id)).not.toContain('class-x-marks');
    expect(j.disclaimer).toMatch(/the State or UT and the Ministry of Education/);
    expect(j.disclaimer).not.toMatch(/AICTE/);
  });

  it('is blocked when a condition is not met', () => {
    const cases = [
      ['selected-in-state-test', { selectedInStateTest: false }],
      ['class-vii-marks', { classVIIMarksMet: false }],
      ['class-viii-marks', { classVIIIMarksMet: false }],
      ['clear-promotion-viii-ix', { promotedToClassIX: false }],
      ['family-income', { incomeWithinLimit: false }],
      ['no-other-scholarship', { noOtherCentralScholarship: false }],
      ['diploma-or-certificate', { diplomaOrCertificateCourse: true }],
    ];
    for (const [id, change] of cases) {
      const j = guideNmmss({ ...FRESH, ...change }, { now: NOW });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('excludes Kendriya Vidyalayas, Jawahar Navodaya Vidyalayas, residential and private schools, and accepts the three allowed types', () => {
    for (const schoolType of ['kendriya-vidyalaya', 'jawahar-navodaya', 'residential', 'private']) {
      expect(status(guideNmmss({ ...FRESH, schoolType }, { now: NOW }), 'school-type')).toBe(CRITERION_STATUS.NOT_MET);
    }
    for (const schoolType of ['government', 'government-aided', 'local-body']) {
      expect(status(guideNmmss({ ...FRESH, schoolType }, { now: NOW }), 'school-type')).toBe(CRITERION_STATUS.MET);
    }
    expect(status(guideNmmss({ ...FRESH, schoolType: 'somewhere' }, { now: NOW }), 'school-type')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('allows classes IX to XII only', () => {
    for (const currentClass of [8, 13, 0]) expect(status(guideNmmss({ ...FRESH, currentClass }, { now: NOW }), 'class-range')).toBe(CRITERION_STATUS.NOT_MET);
    for (const currentClass of [9, 10, 11, 12]) expect(status(guideNmmss({ ...FRESH, currentClass }, { now: NOW }), 'class-range')).toBe(CRITERION_STATUS.MET);
    expect(status(guideNmmss({ ...FRESH, currentClass: 'nine' }, { now: NOW }), 'class-range')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('keeps unanswered conditions unknown instead of guessing', () => {
    const j = guideNmmss({ stage: 'applying' }, { now: NOW });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(guideNmmss({}, { now: NOW }).criteria.length).toBe(NMMSS_SCHEME.criteria.length);
  });

  it('lists the documents the FAQ names for an application', () => {
    expect(guideNmmss(FRESH, { now: NOW }).documents.map((d) => d.id)).toEqual(['income-certificate', 'caste-certificate']);
  });
});

describe('renewal and continuation', () => {
  it('asks only the continuation conditions and finds no blocker when they are met', () => {
    const j = guideNmmss(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    const ids = j.criteria.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['promoted-first-attempt', 'class-x-marks', 'no-gap-in-studies']));
    expect(ids).not.toContain('selected-in-state-test');
  });

  it('blocks continuation without clear promotion in the first attempt, without 60% in class X, or after a gap', () => {
    expect(status(guideNmmss({ ...CONTINUING, promotedInFirstAttempt: false }, { now: NOW }), 'promoted-first-attempt')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideNmmss({ ...CONTINUING, classXMarksMet: false }, { now: NOW }), 'class-x-marks')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideNmmss({ ...CONTINUING, noGapInStudies: false }, { now: NOW }), 'no-gap-in-studies')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('asks for the class X marks only from class XI, and for promotion only from class X', () => {
    const base = { ...CONTINUING, classXMarksMet: undefined, promotedInFirstAttempt: undefined };
    expect(status(guideNmmss({ ...base, currentClass: 10 }, { now: NOW }), 'class-x-marks')).toBe(CRITERION_STATUS.MET);
    expect(status(guideNmmss({ ...base, currentClass: 10 }, { now: NOW }), 'promoted-first-attempt')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideNmmss({ ...base, currentClass: 9 }, { now: NOW }), 'promoted-first-attempt')).toBe(CRITERION_STATUS.MET);
    expect(status(guideNmmss({ ...base, currentClass: 11 }, { now: NOW }), 'class-x-marks')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideNmmss({ ...base, currentClass: 12 }, { now: NOW }), 'class-x-marks')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('uses the renewal documents and the school wording for a renewal', () => {
    const j = guideNmmss(CONTINUING, { now: new Date('2026-06-10T10:00:00+05:30'), application: { isRenewal: true, hasPriorAward: true } });
    expect(j.documents.map((d) => d.id)).toEqual(['school-no-exam-certificate', 'unlisted-renewal']);
    expect(j.nextSteps.join(' ')).toMatch(/Your school and the State or UT verify the renewal/);
    expect(j.nextSteps.join(' ')).not.toMatch(/institute/i);
  });

  it('warns when a renewal is reported for a student who holds no earlier award', () => {
    const j = guideNmmss(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/only for a student who already holds the scholarship/);
  });

  it('records the stages a student reports, in order, and refuses a jump', () => {
    let app = transitionApplication({}, 'open');
    app = transitionApplication(app, 'institute_verification_pending');
    expect(app.trail).toHaveLength(2);
    expect(() => transitionApplication({}, 'sanctioned')).toThrow(RangeError);
  });
});

describe('award', () => {
  it('states the single yearly amount and the years left from the class', () => {
    const years = (currentClass) => guideNmmss({ currentClass }).award.maxYears;
    expect([9, 10, 11, 12].map(years)).toEqual([4, 3, 2, 1]);
    expect(years(8)).toBeNull();
    expect(years(13)).toBeNull();
    expect(years('ten')).toBeNull();
    const a = guideNmmss({}).award;
    expect(a.amountPerYearRupees).toBe(12000);
    expect(a.amountPerMonthRupees).toBe(1000);
    expect(a.note).toMatch(/No separate tuition, hostel or book component/);
  });
});

describe('cycle', () => {
  const phase = (iso) => guideNmmss(FRESH, { now: new Date(iso) }).cycle;

  it('is not yet open before 1 June 2026', () => {
    expect(phase('2026-05-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
  });

  it('accepts student applications until the end of 15 November 2026 and not after', () => {
    expect(phase('2026-06-01T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-11-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-11-16T00:01:00+05:30').phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
  });

  it('is on the nodal officer step on 2026-12-05 and closed after 15 December 2026', () => {
    expect(phase('2026-12-05T10:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2026-12-05T10:00:00+05:30').windows).toEqual({ student: false, defect: false, institute: false, officer: true });
    expect(phase('2026-12-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2026-12-16T00:01:00+05:30').phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('never shows an expired cycle as open', () => {
    const j = guideNmmss(FRESH, { now: new Date('2027-03-01T10:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(j.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
    expect(j.nextSteps.join(' ')).toMatch(/closed/);
  });
});

describe('privacy, warnings and maintenance', () => {
  it('removes identifiers, bank, caste and contact details and does not keep them', () => {
    const j = guideNmmss({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', casteCertificate: 'x', emailAddress: 'a@b.in', phoneNumber: '9999999999' }, { now: NOW });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'casteCertificate', 'emailAddress', 'phoneNumber']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655|9999999999|a@b\.in/);
  });

  it('says what the guideline does not say and what the quota means', () => {
    const w = guideNmmss(FRESH, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/fixed quota/);
    expect(w).toMatch(/cannot be revived/);
    expect(w).toMatch(/approved for 2021-22 to 2025-26/);
    expect(w).toMatch(/names no grievance route/);
  });

  it('warns when the record has not been checked for more than 180 days', () => {
    const j = guideNmmss(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('accepts a reviewed change only with a second reviewer and an official source, and keeps the old values', () => {
    const patch = { cycle: { ...NMMSS_SCHEME.cycle, officerVerificationUntil: '2026-12-31' } };
    const meta = { author: 'a', reviewer: 'b', reason: 'portal extended the date', verifiedOn: '2026-12-10', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' };
    expect(() => applyReviewedChange(NMMSS_SCHEME, patch, { ...meta, reviewer: 'a' })).toThrow(/different person/);
    expect(() => applyReviewedChange(NMMSS_SCHEME, patch, { ...meta, sourceUrl: 'https://example.com' })).toThrow(/official source/);
    const next = applyReviewedChange(NMMSS_SCHEME, patch, meta);
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle.officerVerificationUntil).toBe('2026-12-15');
    expect(NMMSS_SCHEME.cycle.officerVerificationUntil).toBe('2026-12-15');
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(NMMSS_SCHEME);
    expect(f.officialPages).toHaveLength(3);
    expect(f.officialPages.every((u) => u.startsWith('https://scholarships.gov.in/'))).toBe(true);
  });
});

describe('journey wording', () => {
  it('names the National Scholarship Portal, the State or UT and the Ministry, speaks of the school, and never mentions AICTE', () => {
    const open = guideNmmss(FRESH, { now: new Date('2026-08-01T10:00:00+05:30') });
    const renew = guideNmmss(CONTINUING, { now: new Date('2026-08-01T10:00:00+05:30'), application: { isRenewal: true, hasPriorAward: true } });
    for (const j of [open, renew]) {
      const text = `${j.disclaimer} ${j.nextSteps.join(' ')}`;
      expect(text).not.toMatch(/AICTE/);
      expect(text).toMatch(/the National Scholarship Portal, the State or UT and the Ministry of Education/);
    }
    expect(open.nextSteps.join(' ')).toMatch(/ask your school to verify the application/);
    expect(renew.nextSteps.join(' ')).toMatch(/Your school and the State or UT verify the renewal/);
  });
});
