import { describe, it, expect } from 'vitest';
import { POST_MATRIC_DISABILITY_SCHEME, guidePostMatricDisability, portalFallback } from './issue2323PostMatricDisabilityScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const IN_CYCLE = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  benchmarkDisability: true, hasUniqueDisabilityId: true, indianNational: true, level: 'bachelor', institutionRecognised: true,
  notSameStageAgain: true, notExcludedTrainingCourse: true, incomeWithinLimit: true, noOtherScholarship: true, notRepeatingClass: true, withinTwoChildLimit: true,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in\//;

describe('post-matric record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of POST_MATRIC_DISABILITY_SCHEME.criteria) expect(c.source).toMatch(OFFICIAL);
    for (const route of Object.values(POST_MATRIC_DISABILITY_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(OFFICIAL);
    for (const s of POST_MATRIC_DISABILITY_SCHEME.sources) expect(s.url).toMatch(OFFICIAL);
    expect(POST_MATRIC_DISABILITY_SCHEME.award({}).source).toMatch(OFFICIAL);
  });

  it('names the guideline and its amendment, is frozen, and has a verification date', () => {
    expect(POST_MATRIC_DISABILITY_SCHEME.guidelineVersion).toBe('25 September 2024, amended 4 September 2025');
    expect(POST_MATRIC_DISABILITY_SCHEME.guidelineIsCurrent).toBe(true);
    expect(POST_MATRIC_DISABILITY_SCHEME.lastVerifiedOn).toBe('2026-12-05');
    expect(Object.isFrozen(POST_MATRIC_DISABILITY_SCHEME)).toBe(true);
    expect(POST_MATRIC_DISABILITY_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
  });
});

describe('guidePostMatricDisability', () => {
  it('finds no blocker at every post-matric level when the other conditions are met, and never guarantees', () => {
    for (const level of ['class-11-12', 'diploma-or-certificate', 'bachelor', 'master']) {
      const j = guidePostMatricDisability({ ...ELIGIBLE, level }, { now: IN_CYCLE });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('blocks pre-matric and doctoral study, and keeps an unrecognised level unknown', () => {
    expect(status(guidePostMatricDisability({ ...ELIGIBLE, level: 'pre-matric' }, { now: IN_CYCLE }), 'study-level')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePostMatricDisability({ ...ELIGIBLE, level: 'doctoral' }, { now: IN_CYCLE }), 'study-level')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePostMatricDisability({ ...ELIGIBLE, level: 'something else' }, { now: IN_CYCLE }), 'study-level')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePostMatricDisability({}, { now: IN_CYCLE }), 'study-level')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('blocks each condition that is answered no', () => {
    const cases = [
      ['benchmarkDisability', 'benchmark-disability'],
      ['hasUniqueDisabilityId', 'unique-disability-id'],
      ['indianNational', 'indian-national'],
      ['institutionRecognised', 'recognised-institution'],
      ['notSameStageAgain', 'not-same-stage-again'],
      ['notExcludedTrainingCourse', 'not-excluded-training'],
      ['incomeWithinLimit', 'family-income'],
      ['noOtherScholarship', 'no-other-scholarship'],
      ['notRepeatingClass', 'not-repeating-class'],
      ['withinTwoChildLimit', 'two-child-limit'],
    ];
    for (const [key, id] of cases) {
      const j = guidePostMatricDisability({ ...ELIGIBLE, [key]: false }, { now: IN_CYCLE });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
      expect(j.criteria.find((c) => c.id === id).note).toBeTruthy();
    }
  });

  it('keeps unanswered or non-boolean answers unknown and never turns a missing answer into a yes', () => {
    const j = guidePostMatricDisability({}, { now: IN_CYCLE });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guidePostMatricDisability({ incomeWithinLimit: 'yes' }, { now: IN_CYCLE }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePostMatricDisability({ incomeWithinLimit: null }, { now: IN_CYCLE }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('keeps no sensitive detail and asks only a yes or no about the disability threshold', () => {
    const j = guidePostMatricDisability({ ...ELIGIBLE, disabilityType: 'visual', udidNumber: 'UD123', aadhaarNumber: '123412341234', bankAccountNumber: '9999', caste: 'x', mobile: '9876543210' }, { now: IN_CYCLE });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccountNumber', 'caste', 'disabilityType', 'mobile', 'udidNumber'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|UD123|9999|9876543210/);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
  });

  it('lists the documents for a fresh application by amount, and the renewal documents for a renewal', () => {
    const fresh = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE });
    expect(fresh.mode).toBe('fresh');
    expect(fresh.documents.map((d) => d.id)).toEqual(['photograph', 'disability-certificate', 'income-certificate', 'previous-marksheet', 'fee-receipt', 'aadhaar', 'bank-proof']);
    const small = guidePostMatricDisability({ ...ELIGIBLE, route: 'below-50000' }, { now: IN_CYCLE });
    expect(small.documents.map((d) => d.id)).toEqual(['disability-certificate', 'income-certificate', 'previous-marksheet', 'fee-receipt', 'aadhaar']);
    expect(small.documents.every((d) => /given to the institution/.test(d.label))).toBe(true);
    const renewal = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.mode).toBe('renewal');
    expect(renewal.documents.map((d) => d.id)).toEqual(['previous-marksheet', 'fee-receipt']);
  });

  it('says form 16 is not an income certificate and who issues it', () => {
    const doc = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE }).documents.find((d) => d.id === 'income-certificate');
    expect(doc.label).toMatch(/Form 16 is not accepted/);
    expect(doc.issuedBy).toMatch(/Revenue authority/);
  });

  it('marks the documents the student already has', () => {
    const j = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE, haveDocuments: ['photograph', 'aadhaar'] });
    expect(j.documents.filter((d) => d.ready).map((d) => d.id)).toEqual(['photograph', 'aadhaar']);
  });

  it('warns about a renewal reported without an earlier award and about a duplicate profile', () => {
    const j = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: false, profileCount: 2 } });
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
    expect(j.warnings.join(' ')).toMatch(/More than one profile/);
  });

  it('gives each benefit component separately, with the rates from the guideline', () => {
    const a = guidePostMatricDisability({ accommodation: 'hostel' }).award;
    expect(a.maintenancePerMonthRupees).toBe(1200);
    expect(guidePostMatricDisability({ accommodation: 'day-scholar' }).award.maintenancePerMonthRupees).toBe(650);
    expect(guidePostMatricDisability({}).award.maintenancePerMonthRupees).toBeNull();
    expect(a.admissionAndTuitionFeeUpToPerYearRupees).toBe(140000);
    expect(a.otherCompulsoryFeeUpToPerYearRupees).toBe(10000);
    expect(a.disabilityAllowancePerYearRupees).toEqual({ visualImpairmentOrIntellectualDisability: 4000, otherDisabilities: 2000 });
    expect(a.bookAllowancePerYearRupees).toBe(1500);
    expect(a.maxYears).toBeNull();
  });

  it('states the slots, the merit rule, renewal conditions and the penalty for false information without promising a result', () => {
    const w = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE }).warnings.join(' ');
    expect(w).toMatch(/17,000 slots/);
    expect(w).toMatch(/50% of them are kept for girls/);
    expect(w).toMatch(/older candidate/);
    expect(w).toMatch(/second or later failure/);
    expect(w).toMatch(/blacklisted/);
    expect(w).toMatch(/Never pay an agent/);
    expect(w).toMatch(/State Nodal Officer/);
    expect(w).not.toMatch(/15%/);
  });

  it('is open on 2026-12-05 and follows the 2026-27 cycle on each boundary day, in India time', () => {
    const phase = (iso) => guidePostMatricDisability(ELIGIBLE, { now: new Date(iso) }).cycle;
    expect(phase('2026-12-05T10:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-07-24T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-07-25T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2027-01-01T00:00:00+05:30').windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(phase('2027-01-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-16T00:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2027-01-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
  });

  it('shows the cycle as closed after the last date and never as open', () => {
    const j = guidePostMatricDisability(ELIGIBLE, { now: new Date('2027-02-01T00:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(j.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
    expect(j.nextSteps.join(' ')).toMatch(/This cycle is closed/);
  });

  it('warns when the record has not been checked for more than 180 days', () => {
    const j = guidePostMatricDisability(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/days ago/);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(POST_MATRIC_DISABILITY_SCHEME);
    expect(f.officialPages).toHaveLength(6);
    for (const url of f.officialPages) expect(url).toMatch(OFFICIAL);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision maker, and never the wrong one', () => {
    const fresh = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE });
    const renewal = guidePostMatricDisability(ELIGIBLE, { now: IN_CYCLE, application: { isRenewal: true, hasPriorAward: true } });
    const text = [fresh.disclaimer, ...fresh.nextSteps, renewal.disclaimer, ...renewal.nextSteps].join(' ');
    expect(text).toMatch(/Apply on the National Scholarship Portal\. Your institution then verifies/);
    expect(fresh.disclaimer).toMatch(/Only the Department of Empowerment of Persons with Disabilities, through the National Scholarship Portal can decide/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).not.toMatch(/promotion certificate and the bonafide/);
  });
});
