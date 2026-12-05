import { describe, it, expect } from 'vitest';
import { PRE_MATRIC_DISABILITY_SCHEME, guidePreMatricDisability, guideSchoolToCollege, portalFallback } from './issue2304PreMatricDisabilityScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const IN_CYCLE = new Date('2026-09-01T10:00:00+05:30');
const ELIGIBLE = {
  benchmarkDisability: true, hasUniqueDisabilityId: true, indianNational: true, currentClass: 9, regularFullTime: true, schoolRecognised: true,
  incomeWithinLimit: true, noOtherScholarship: true, notRepeatingClass: true, withinTwoChildLimit: true,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in\//;

describe('pre-matric record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of PRE_MATRIC_DISABILITY_SCHEME.criteria) expect(c.source).toMatch(OFFICIAL);
    for (const route of Object.values(PRE_MATRIC_DISABILITY_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(OFFICIAL);
    for (const s of PRE_MATRIC_DISABILITY_SCHEME.sources) expect(s.url).toMatch(OFFICIAL);
    expect(PRE_MATRIC_DISABILITY_SCHEME.transition.source).toMatch(OFFICIAL);
    expect(PRE_MATRIC_DISABILITY_SCHEME.award({}).source).toMatch(OFFICIAL);
  });

  it('names the guideline and its amendment, is frozen, and has a verification date', () => {
    expect(PRE_MATRIC_DISABILITY_SCHEME.guidelineVersion).toBe('25 September 2024, amended 4 September 2025');
    expect(PRE_MATRIC_DISABILITY_SCHEME.guidelineIsCurrent).toBe(true);
    expect(PRE_MATRIC_DISABILITY_SCHEME.lastVerifiedOn).toBe('2026-12-05');
    expect(Object.isFrozen(PRE_MATRIC_DISABILITY_SCHEME)).toBe(true);
    expect(PRE_MATRIC_DISABILITY_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
  });
});

describe('guidePreMatricDisability', () => {
  it('finds no blocker for a class IX and a class X student who meet every condition, and never guarantees', () => {
    for (const currentClass of [9, 10]) {
      const j = guidePreMatricDisability({ ...ELIGIBLE, currentClass }, { now: IN_CYCLE });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('blocks a student outside classes IX and X, using the class as a whole number', () => {
    expect(status(guidePreMatricDisability({ ...ELIGIBLE, currentClass: 8 }, { now: IN_CYCLE }), 'class-ix-or-x')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePreMatricDisability({ ...ELIGIBLE, currentClass: 11 }, { now: IN_CYCLE }), 'class-ix-or-x')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePreMatricDisability({ ...ELIGIBLE, currentClass: '9' }, { now: IN_CYCLE }), 'class-ix-or-x')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('blocks each condition that is answered no', () => {
    const cases = [
      ['benchmarkDisability', 'benchmark-disability'],
      ['hasUniqueDisabilityId', 'unique-disability-id'],
      ['indianNational', 'indian-national'],
      ['incomeWithinLimit', 'family-income'],
      ['noOtherScholarship', 'no-other-scholarship'],
      ['notRepeatingClass', 'not-repeating-class'],
      ['withinTwoChildLimit', 'two-child-limit'],
    ];
    for (const [key, id] of cases) {
      const j = guidePreMatricDisability({ ...ELIGIBLE, [key]: false }, { now: IN_CYCLE });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('blocks a school that is not recognised or a student who is not full time or regular', () => {
    expect(status(guidePreMatricDisability({ ...ELIGIBLE, schoolRecognised: false }, { now: IN_CYCLE }), 'regular-full-time-recognised-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePreMatricDisability({ ...ELIGIBLE, regularFullTime: false }, { now: IN_CYCLE }), 'regular-full-time-recognised-school')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('keeps unanswered conditions unknown and never turns a missing answer into a yes', () => {
    const j = guidePreMatricDisability({}, { now: IN_CYCLE });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guidePreMatricDisability({ regularFullTime: true }, { now: IN_CYCLE }), 'regular-full-time-recognised-school')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePreMatricDisability({ benchmarkDisability: 'yes' }, { now: IN_CYCLE }), 'benchmark-disability')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('asks only a yes or no about the disability threshold and keeps no sensitive detail', () => {
    const j = guidePreMatricDisability({ ...ELIGIBLE, disabilityType: 'visual', udidNumber: 'UD123', aadhaarNumber: '123412341234', bankAccount: '9999', caste: 'x' }, { now: IN_CYCLE });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount', 'caste', 'disabilityType', 'udidNumber'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|UD123|9999/);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
  });

  it('lists the documents for a fresh application and different ones for a renewal', () => {
    const fresh = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE });
    expect(fresh.mode).toBe('fresh');
    expect(fresh.documents.map((d) => d.id)).toEqual(['disability-certificate', 'income-certificate', 'previous-marksheet', 'aadhaar', 'fee-receipt']);
    expect(fresh.documents.find((d) => d.id === 'income-certificate').label).toMatch(/Form 16 is not accepted/);
    const renewal = guidePreMatricDisability({ ...ELIGIBLE, currentClass: 10 }, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.mode).toBe('renewal');
    expect(renewal.documents.map((d) => d.id)).toEqual(['previous-marksheet']);
  });

  it('marks the documents the student already has', () => {
    const j = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE, haveDocuments: ['income-certificate'] });
    expect(j.documents.find((d) => d.id === 'income-certificate').ready).toBe(true);
    expect(j.documents.find((d) => d.id === 'previous-marksheet').ready).toBe(false);
  });

  it('warns about a renewal reported without an earlier award and about a duplicate profile', () => {
    const j = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: false, profileCount: 2 } });
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
    expect(j.warnings.join(' ')).toMatch(/More than one profile/);
  });

  it('gives the rates from the guideline and the years left by class', () => {
    const hostel = guidePreMatricDisability({ currentClass: 9, accommodation: 'hostel' }).award;
    expect(hostel.maintenancePerMonthRupees).toBe(800);
    expect(guidePreMatricDisability({ accommodation: 'day-scholar' }).award.maintenancePerMonthRupees).toBe(500);
    expect(guidePreMatricDisability({}).award.maintenancePerMonthRupees).toBeNull();
    expect(hostel.disabilityAllowancePerYearRupees).toEqual({ visualImpairmentOrIntellectualDisability: 4000, otherDisabilities: 2000 });
    expect(hostel.bookAllowancePerYearRupees).toBe(1000);
    expect(hostel.tuitionFee).toBeNull();
    expect([9, 10, 8, 11].map((c) => guidePreMatricDisability({ currentClass: c }).award.yearsLeft)).toEqual([2, 1, null, null]);
  });

  it('states the slots, the merit rule, the UDID and Aadhaar requirement and the penalty for false information', () => {
    const w = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE }).warnings.join(' ');
    expect(w).toMatch(/25,000 slots/);
    expect(w).toMatch(/50% of them are kept for girls/);
    expect(w).toMatch(/older candidate/);
    expect(w).toMatch(/UDID card and the Aadhaar card/);
    expect(w).toMatch(/blacklisted/);
    expect(w).toMatch(/Never pay an agent/);
    expect(w).toMatch(/Rs\. 50,000/);
  });

  it('follows the 2026-27 cycle on each boundary day, in India time', () => {
    const phase = (iso) => guidePreMatricDisability(ELIGIBLE, { now: new Date(iso) }).cycle;
    expect(phase('2026-07-24T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-07-25T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-10-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-11-01T00:00:00+05:30').windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(phase('2026-11-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2026-11-16T00:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2026-11-30T23:59:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
  });

  it('shows the cycle as closed after the last date and never as open', () => {
    const j = guidePreMatricDisability(ELIGIBLE, { now: new Date('2026-12-05T10:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(j.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
    expect(j.nextSteps.join(' ')).toMatch(/This cycle is closed/);
  });

  it('warns when the record has not been checked for more than 180 days', () => {
    const j = guidePreMatricDisability(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/days ago/);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(PRE_MATRIC_DISABILITY_SCHEME);
    expect(f.officialPages).toHaveLength(6);
    for (const url of f.officialPages) expect(url).toMatch(OFFICIAL);
  });
});

describe('guideSchoolToCollege', () => {
  const during = new Date('2026-12-05T10:00:00+05:30');

  it('shows the post-matric step to a class X student, with the window open today and nothing promised', () => {
    const t = guideSchoolToCollege({ currentClass: 10 }, { now: during });
    expect(t.applies).toBe(true);
    expect(t.guarantee).toBe(false);
    expect(t.carriesOver).toBeNull();
    expect(t.carriesOverNote).toMatch(/does not say/);
    expect(t.nextCycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(t.nextCycle.nextDate).toBe('2026-12-31');
    expect(t.differences.join(' ')).toMatch(/17,000/);
    expect(t.differences.join(' ')).toMatch(/Rs\. 1\.40 lakh/);
  });

  it('shows the post-matric window as closed once it has passed', () => {
    expect(guideSchoolToCollege({ currentClass: 10 }, { now: new Date('2027-02-01T10:00:00+05:30') }).nextCycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('does not apply to class IX or to anyone outside school classes IX and X', () => {
    const nine = guideSchoolToCollege({ currentClass: 9 }, { now: during });
    expect(nine.applies).toBe(false);
    expect(nine.nextCycle).toBeNull();
    expect(nine.nextSteps[0]).toMatch(/two years/);
    expect(guideSchoolToCollege({ currentClass: 12 }, { now: during }).applies).toBe(false);
    expect(guideSchoolToCollege({}, { now: during }).applies).toBe(false);
    expect(guideSchoolToCollege(undefined, { now: during }).currentClass).toBeNull();
  });
});

describe('journey wording', () => {
  it('names the right portal and decision maker, and never the wrong one', () => {
    const fresh = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE });
    const renewal = guidePreMatricDisability(ELIGIBLE, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: true } });
    const text = [fresh.disclaimer, ...fresh.nextSteps, renewal.disclaimer, ...renewal.nextSteps].join(' ');
    expect(text).toMatch(/Apply on the National Scholarship Portal\. Your school then verifies/);
    expect(fresh.disclaimer).toMatch(/Only the Department of Empowerment of Persons with Disabilities, through the National Scholarship Portal can decide/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).not.toMatch(/promotion certificate and the bonafide/);
  });
});
