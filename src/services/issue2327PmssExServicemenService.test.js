import { describe, it, expect } from 'vitest';
import { PMSS_EX_SERVICEMEN_SCHEME, PMSS_ESM_ROUTES, guidePmssExServicemen, portalFallback, printableChecklist } from './issue2327PmssExServicemenService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const DAY = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  route: 'pbor-ex-servicemen', firstProfessionalDegree: true, regularMode: true, studyingInIndia: true, meqAtLeast60: true,
  firstYearOrLateralEntry: true, withinTwoWardsPerEsm: true, notAvailedPmssBefore: true,
};
const RENEWAL_PROFILE = { ...FRESH, meqAtLeast60: undefined, firstYearOrLateralEntry: undefined, renewalMarksAndFirstAttempt: true, renewalWithinOneYearOfResult: true };
const RENEWAL_APP = { isRenewal: true, hasPriorAward: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('PMSS ex-servicemen record', () => {
  it('points every rule, document and source at an official https ksb.gov.in page', () => {
    for (const c of PMSS_EX_SERVICEMEN_SCHEME.criteria) expect(c.source).toMatch(/^https:\/\/ksb\.gov\.in\//);
    for (const route of Object.values(PMSS_EX_SERVICEMEN_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/^https:\/\/ksb\.gov\.in\//);
    for (const s of PMSS_EX_SERVICEMEN_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/(online\.)?ksb\.gov\.in/);
    expect(PMSS_EX_SERVICEMEN_SCHEME.award({}).source).toMatch(/^https:\/\/ksb\.gov\.in\//);
  });

  it('records the Kendriya Sainik Board portal and marks the page it could not open', () => {
    expect(PMSS_EX_SERVICEMEN_SCHEME.portal).toMatch(/Kendriya Sainik Board portal/);
    expect(PMSS_EX_SERVICEMEN_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual(['https://online.ksb.gov.in']);
    expect(Object.isFrozen(PMSS_EX_SERVICEMEN_SCHEME)).toBe(true);
    expect(Object.keys(PMSS_ESM_ROUTES)).toHaveLength(6);
  });

  it('has only the one date the KSB published', () => {
    const c = PMSS_EX_SERVICEMEN_SCHEME.cycle;
    expect(c.studentApplicationUntil).toBe('2026-12-31');
    expect([c.defectCorrectionUntil, c.instituteVerificationUntil, c.officerVerificationUntil]).toEqual([null, null, null]);
  });
});

describe('guidePmssExServicemen conditions', () => {
  it('finds no blocker for each category when the other conditions are met', () => {
    for (const route of Object.keys(PMSS_ESM_ROUTES)) {
      const j = guidePmssExServicemen({ ...FRESH, route }, { now: DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
      expect(j.mode).toBe('fresh');
    }
  });

  it('is blocked for each condition that is not met', () => {
    const blocked = (patch, id) => expect(status(guidePmssExServicemen({ ...FRESH, ...patch }, { now: DAY }), id)).toBe(CRITERION_STATUS.NOT_MET);
    blocked({ route: 'none' }, 'eligible-group');
    blocked({ firstProfessionalDegree: false }, 'course');
    blocked({ regularMode: false }, 'course');
    blocked({ studyingInIndia: false }, 'course');
    blocked({ meqAtLeast60: false }, 'marks');
    blocked({ firstYearOrLateralEntry: false }, 'year-of-entry');
    blocked({ withinTwoWardsPerEsm: false }, 'two-wards-only');
    blocked({ notAvailedPmssBefore: false }, 'not-availed-before');
    expect(guidePmssExServicemen({ ...FRESH, meqAtLeast60: false }, { now: DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps unanswered conditions unknown', () => {
    const j = guidePmssExServicemen({}, { now: DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(status(j, 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssExServicemen({ route: 'toString' }, { now: DAY }), 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssExServicemen({ firstProfessionalDegree: true }, { now: DAY }), 'course')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('applies the 60% and first-year rules to a fresh application only', () => {
    const j = guidePmssExServicemen(RENEWAL_PROFILE, { now: DAY, application: RENEWAL_APP });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(status(j, 'year-of-entry')).toBe(CRITERION_STATUS.MET);
  });

  it('applies the 50% and first-attempt rule and the one-year window to a renewal', () => {
    const j = (patch) => guidePmssExServicemen({ ...RENEWAL_PROFILE, ...patch }, { now: DAY, application: RENEWAL_APP });
    expect(status(j({ renewalMarksAndFirstAttempt: false }), 'marks')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(j({ renewalWithinOneYearOfResult: false }), 'renewal-window')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(j({ renewalWithinOneYearOfResult: undefined }), 'renewal-window')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssExServicemen(FRESH, { now: DAY }), 'renewal-window')).toBe(CRITERION_STATUS.MET);
  });
});

describe('guidePmssExServicemen documents', () => {
  const ids = (route, extra = {}) => guidePmssExServicemen({ ...FRESH, route }, { now: DAY, ...extra }).documents.map((d) => d.id);
  const COMMON = ['esm-certificate', 'bonafide', 'bank-linking-certificate', 'matriculation-certificate', 'meq-marksheet', 'bank-passbook-page', 'student-aadhaar-card'];

  it('lists the supporting proof of each category first, then the common documents', () => {
    expect(ids('killed-in-action')).toEqual(['service-order-and-ppo', ...COMMON]);
    expect(ids('disabled-in-action')).toEqual(['service-order-and-ppo', ...COMMON]);
    expect(ids('died-in-service')).toEqual(['service-order-and-ppo', ...COMMON]);
    expect(ids('disabled-in-service')).toEqual(['service-order-and-ppo', ...COMMON]);
    expect(ids('gallantry')).toEqual(['award-certificate-and-gazette', ...COMMON]);
    expect(ids('pbor-ex-servicemen')).toEqual(['ppo-or-esm-card', ...COMMON]);
  });

  it('uses the renewal list for a renewal, with the university certificate marked as not for everyone', () => {
    const j = guidePmssExServicemen(FRESH, { now: DAY, application: RENEWAL_APP });
    expect(j.documents.map((d) => d.id)).toEqual(['renewal-bonafide', 'renewal-undertaking', 'renewal-bank-linking', 'renewal-marksheets', 'renewal-university-certificate', 'renewal-bank-page', 'renewal-aadhaar-card']);
    expect(j.documents.find((d) => d.id === 'renewal-university-certificate').label).toMatch(/only for students/);
  });

  it('gives no documents for an unknown group and marks the ones the student has', () => {
    expect(guidePmssExServicemen({}, { now: DAY }).documents).toEqual([]);
    expect(guidePmssExServicemen(FRESH, { now: DAY, haveDocuments: ['bonafide'] }).documents.find((d) => d.id === 'bonafide').ready).toBe(true);
  });
});

describe('guidePmssExServicemen award', () => {
  it('gives only the monthly rate, which the KSB page states, and no yearly figure', () => {
    expect(guidePmssExServicemen({ gender: 'boy' }).award).toMatchObject({ amountPerMonthRupees: 2500, amountPerYearRupees: null });
    expect(guidePmssExServicemen({ gender: 'girl' }).award).toMatchObject({ amountPerMonthRupees: 3000, amountPerYearRupees: null });
    expect(guidePmssExServicemen({}).award.amountPerMonthRupees).toBeNull();
    expect(guidePmssExServicemen({}).award.note).toMatch(/separate from the education grant/);
  });
});

describe('guidePmssExServicemen cycle', () => {
  it('is open from the notice date to 31 Dec 2026 and then closed, because no later steps are dated', () => {
    expect(guidePmssExServicemen(FRESH, { now: new Date('2026-07-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guidePmssExServicemen(FRESH, { now: new Date('2026-08-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssExServicemen(FRESH, { now: DAY }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssExServicemen(FRESH, { now: new Date('2026-12-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const after = guidePmssExServicemen(FRESH, { now: new Date('2027-01-01T00:00:00+05:30') });
    expect(after.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(after.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
  });

  it('explains that the dates are the KSB\'s own and that the 2018 FAQ period is out of date', () => {
    const w = guidePmssExServicemen(FRESH, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/applied for on the KSB portal/);
    expect(w).toMatch(/31 Dec 2026/);
    expect(w).toMatch(/15 Aug to 15 Nov/);
    expect(w).toMatch(/within 10 days/);
  });
});

describe('guidePmssExServicemen privacy and warnings', () => {
  it('removes service identifiers, Aadhaar, bank and contact answers and never echoes them', () => {
    const j = guidePmssExServicemen({ ...FRESH, aadhaarNumber: '123412341234', bankAccountNumber: '55667788', email: 'a@b.in' }, { now: DAY });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccountNumber', 'email']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|55667788|a@b\.in/);
  });

  it('states the quota, that no award is guaranteed and the Aadhaar and bank requirement', () => {
    const w = guidePmssExServicemen(FRESH, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/5500 scholarships a year \(2750 for boys and 2750 for girls\)/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/never asks for any of them/);
    expect(w).toMatch(/never pay an agent/);
  });

  it('warns when the record is older than 180 days', () => {
    const j = guidePmssExServicemen(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    expect(printableChecklist(guidePmssExServicemen(FRESH, { now: DAY }))).toMatch(/Annexure-1/);
    expect(portalFallback(PMSS_EX_SERVICEMEN_SCHEME).officialPages).toHaveLength(15);
  });
});

describe('guidePmssExServicemen wording', () => {
  it('names the Kendriya Sainik Board and its portal, and mentions neither the National Scholarship Portal nor AICTE anywhere in the journey', () => {
    const fresh = guidePmssExServicemen(FRESH, { now: DAY });
    const renewal = guidePmssExServicemen(FRESH, { now: DAY, application: RENEWAL_APP });
    expect(fresh.disclaimer).toMatch(/Only the Kendriya Sainik Board, Department of Ex-Servicemen Welfare can decide/);
    expect(fresh.nextSteps.join(' ')).toMatch(/Kendriya Sainik Board portal \(online\.ksb\.gov\.in\)/);
    expect(renewal.nextSteps.join(' ')).toMatch(/within one year of the result/);
    expect(JSON.stringify([fresh, renewal])).not.toMatch(/National Scholarship Portal|AICTE/);
  });
});
