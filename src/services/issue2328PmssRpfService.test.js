import { describe, it, expect } from 'vitest';
import { PMSS_RPF_SCHEME, PMSS_RPF_ROUTES, guidePmssRpf, portalFallback, printableChecklist } from './issue2328PmssRpfService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const DAY = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  route: 'serving-personnel', professionalCourseOnList: true, regularMode: true, studyingInIndia: true, instituteHasAisheCode: true,
  meqAtLeast60: true, admittedThisYear: true, withinTwoWardsPerFamily: true, notAvailedPmssBefore: true,
};
const RENEWAL_APP = { isRenewal: true, hasPriorAward: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('PMSS RPF record', () => {
  it('points every rule, document and source at an official https scholarships.gov.in page', () => {
    for (const c of PMSS_RPF_SCHEME.criteria) expect(c.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(PMSS_RPF_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const s of PMSS_RPF_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    expect(PMSS_RPF_SCHEME.award({}).source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
  });

  it('marks the guideline as the 2022-23 one, not confirmed current, and says so in every guide', () => {
    expect(PMSS_RPF_SCHEME.guidelineIsCurrent).toBe(false);
    expect(PMSS_RPF_SCHEME.guidelineVersion).toMatch(/2022-23/);
    expect(guidePmssRpf(FRESH, { now: DAY }).warnings.join(' ')).toMatch(/rules here come from the Detailed guidelines for 2022-23/);
    expect(Object.isFrozen(PMSS_RPF_SCHEME)).toBe(true);
    expect(Object.keys(PMSS_RPF_ROUTES)).toHaveLength(4);
  });
});

describe('guidePmssRpf conditions', () => {
  it('finds no blocker for each of the four categories when the other conditions are met', () => {
    for (const route of Object.keys(PMSS_RPF_ROUTES)) {
      const j = guidePmssRpf({ ...FRESH, route }, { now: DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
      expect(j.mode).toBe('fresh');
    }
  });

  it('is blocked for each condition that is not met', () => {
    const blocked = (patch, id) => expect(status(guidePmssRpf({ ...FRESH, ...patch }, { now: DAY }), id)).toBe(CRITERION_STATUS.NOT_MET);
    blocked({ route: 'none' }, 'eligible-group');
    blocked({ professionalCourseOnList: false }, 'course');
    blocked({ regularMode: false }, 'course');
    blocked({ studyingInIndia: false }, 'course');
    blocked({ instituteHasAisheCode: false }, 'institute-aishe');
    blocked({ meqAtLeast60: false }, 'marks');
    blocked({ admittedThisYear: false }, 'fresh-admission-year');
    blocked({ withinTwoWardsPerFamily: false }, 'two-wards-only');
    blocked({ notAvailedPmssBefore: false }, 'not-availed-before');
    expect(guidePmssRpf({ ...FRESH, instituteHasAisheCode: false }, { now: DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps unanswered conditions unknown', () => {
    const j = guidePmssRpf({}, { now: DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(status(guidePmssRpf({ route: 'toString' }, { now: DAY }), 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssRpf({ regularMode: true }, { now: DAY }), 'course')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not apply the 60% or admission-year rule to a renewal, but needs the class to have been passed', () => {
    const renewal = { ...FRESH, meqAtLeast60: undefined, admittedThisYear: undefined, passedClassSameYear: true };
    const j = guidePmssRpf(renewal, { now: DAY, application: RENEWAL_APP });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(status(guidePmssRpf({ ...renewal, passedClassSameYear: false }, { now: DAY, application: RENEWAL_APP }), 'passed-class')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmssRpf({ ...renewal, passedClassSameYear: undefined }, { now: DAY, application: RENEWAL_APP }), 'passed-class')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssRpf(FRESH, { now: DAY }), 'passed-class')).toBe(CRITERION_STATUS.MET);
  });

  it('names the entry qualification for each course family when the 60% is not met', () => {
    const note = guidePmssRpf({ ...FRESH, meqAtLeast60: false }, { now: DAY }).criteria.find((c) => c.id === 'marks').note;
    expect(note).toMatch(/12th standard for MBBS/);
    expect(note).toMatch(/graduation for MBA, B\.Ed and MCA/);
  });
});

describe('guidePmssRpf documents', () => {
  const ids = (route, extra = {}) => guidePmssRpf({ ...FRESH, route }, { now: DAY, ...extra }).documents.map((d) => d.id);

  it('asks for the PPO or discharge papers for categories I to III and the service certificate for IV', () => {
    for (const route of ['died-in-encounter-or-election', 'died-in-service', 'retired-personnel']) expect(ids(route)).toEqual(['ppo-discharge', 'meq-marksheet']);
    expect(ids('serving-personnel')).toEqual(['service-certificate', 'meq-marksheet']);
  });

  it('uses the renewal list for a renewal and marks what the student has', () => {
    expect(ids('retired-personnel', { application: RENEWAL_APP })).toEqual(['latest-service-certificate', 'previous-class-marksheet', 'institute-result-certificate']);
    expect(guidePmssRpf(FRESH, { now: DAY, haveDocuments: ['meq-marksheet'] }).documents.find((d) => d.id === 'meq-marksheet').ready).toBe(true);
  });

  it('gives no documents for an unknown group', () => {
    expect(guidePmssRpf({}, { now: DAY }).documents).toEqual([]);
  });
});

describe('guidePmssRpf award', () => {
  it('gives only the monthly rate the guideline states', () => {
    expect(guidePmssRpf({ gender: 'boy' }).award).toMatchObject({ amountPerMonthRupees: 2500, amountPerYearRupees: null });
    expect(guidePmssRpf({ gender: 'girl' }).award).toMatchObject({ amountPerMonthRupees: 3000, amountPerYearRupees: null });
    expect(guidePmssRpf({}).award.amountPerMonthRupees).toBeNull();
    expect(guidePmssRpf({}).award.maxYears).toBeNull();
  });
});

describe('guidePmssRpf cycle', () => {
  it('follows the portal dates', () => {
    expect(guidePmssRpf(FRESH, { now: new Date('2026-05-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guidePmssRpf(FRESH, { now: DAY }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssRpf(FRESH, { now: new Date('2026-12-31T23:30:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssRpf(FRESH, { now: new Date('2027-01-02T12:00:00+05:30') }).cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(guidePmssRpf(FRESH, { now: new Date('2027-01-16T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(guidePmssRpf(FRESH, { now: new Date('2027-02-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });
});

describe('guidePmssRpf privacy and warnings', () => {
  it('removes service identifiers, Aadhaar, bank and contact answers and never echoes them', () => {
    const j = guidePmssRpf({ ...FRESH, aadhaarNumber: '123412341234', bankAccountNumber: '55667788', mobileNumber: '9999999999' }, { now: DAY });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccountNumber', 'mobileNumber']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|55667788|9999999999/);
  });

  it('states the quota, the tentative old schedule, the Aadhaar inconsistency and the lack of a guarantee', () => {
    const w = guidePmssRpf(FRESH, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/150 scholarships for an academic session, half \(75\) reserved for girls/);
    expect(w).toMatch(/tentative and gives 2021 dates/);
    expect(w).toMatch(/not consistent about Aadhaar/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/never pay an agent/);
  });

  it('flags a renewal reported with no earlier award', () => {
    expect(guidePmssRpf(FRESH, { now: DAY, application: { isRenewal: true, hasPriorAward: false } }).warnings.join(' ')).toMatch(/renewal but no earlier award/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    expect(printableChecklist(guidePmssRpf(FRESH, { now: DAY }))).toMatch(/Annexure II/);
    expect(portalFallback(PMSS_RPF_SCHEME).officialPages).toHaveLength(3);
  });
});

describe('guidePmssRpf wording', () => {
  it('names the Security Directorate and the right portal steps, and not AICTE', () => {
    const fresh = guidePmssRpf(FRESH, { now: DAY });
    const renewal = guidePmssRpf(FRESH, { now: DAY, application: RENEWAL_APP });
    expect(fresh.disclaimer).toMatch(/Only the Security Directorate, Railway Board, Ministry of Railways/);
    expect(fresh.nextSteps.join(' ')).toMatch(/Zonal Railway or RPSF/);
    expect(renewal.nextSteps.join(' ')).toMatch(/certificate from the college/);
    expect(JSON.stringify([fresh.disclaimer, fresh.nextSteps, renewal.nextSteps])).not.toMatch(/AICTE/);
  });
});
