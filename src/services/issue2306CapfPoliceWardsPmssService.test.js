import { describe, it, expect } from 'vitest';
import { PMSS_CAPF_POLICE_SCHEME, PMSS_ROUTES, guidePmssCapfPolice, portalFallback, printableChecklist } from './issue2306CapfPoliceWardsPmssService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const DAY = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  route: 'retired-pbor', firstProfessionalDegree: true, regularMode: true, studyingInIndia: true, instituteApproved: true, meqAtLeast60: true,
  firstYearOrLateralEntry: true, withinTwoChildrenPerFamily: true, notAvailedPmssBefore: true, noOtherMeritScholarship: true,
};
const RENEWAL_APP = { isRenewal: true, hasPriorAward: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('PMSS CAPF/AR/State Police record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of PMSS_CAPF_POLICE_SCHEME.criteria) expect(c.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(PMSS_CAPF_POLICE_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const s of PMSS_CAPF_POLICE_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/([a-z]+\.)?(scholarships|warb-mha)\.gov\.in/);
    expect(PMSS_CAPF_POLICE_SCHEME.award({}).source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
  });

  it('uses the 2026-27 guideline, which is current, and marks the page it could not open', () => {
    expect(PMSS_CAPF_POLICE_SCHEME.guidelineVersion).toMatch(/2026-27/);
    expect(PMSS_CAPF_POLICE_SCHEME.guidelineIsCurrent).toBe(true);
    expect(PMSS_CAPF_POLICE_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual(['https://www.warb-mha.gov.in']);
    expect(Object.isFrozen(PMSS_CAPF_POLICE_SCHEME)).toBe(true);
  });

  it('names the eight groups of the guideline', () => {
    expect(Object.keys(PMSS_ROUTES)).toHaveLength(8);
    expect(Object.values(PMSS_ROUTES).slice(0, 7)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  });
});

describe('guidePmssCapfPolice conditions', () => {
  it('finds no blocker for every group when the other conditions are met', () => {
    for (const route of Object.keys(PMSS_ROUTES)) {
      const j = guidePmssCapfPolice({ ...FRESH, route }, { now: DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
      expect(j.mode).toBe('fresh');
    }
  });

  it('is blocked for each condition that is not met', () => {
    const blocked = (patch, id) => expect(status(guidePmssCapfPolice({ ...FRESH, ...patch }, { now: DAY }), id)).toBe(CRITERION_STATUS.NOT_MET);
    blocked({ route: 'none' }, 'eligible-group');
    blocked({ firstProfessionalDegree: false }, 'course');
    blocked({ regularMode: false }, 'course');
    blocked({ studyingInIndia: false }, 'course');
    blocked({ instituteApproved: false }, 'institute-approved');
    blocked({ meqAtLeast60: false }, 'marks');
    blocked({ firstYearOrLateralEntry: false }, 'year-of-entry');
    blocked({ withinTwoChildrenPerFamily: false }, 'two-wards-only');
    blocked({ notAvailedPmssBefore: false }, 'not-availed-before');
    blocked({ noOtherMeritScholarship: false }, 'one-merit-scholarship');
    expect(guidePmssCapfPolice({ ...FRESH, meqAtLeast60: false }, { now: DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps everything unknown for an empty profile, and the course unknown until all three parts are answered', () => {
    const j = guidePmssCapfPolice({}, { now: DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guidePmssCapfPolice({ firstProfessionalDegree: true, regularMode: true }, { now: DAY }), 'course')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssCapfPolice({ route: 'police' }, { now: DAY }), 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssCapfPolice({ route: 'toString' }, { now: DAY }), 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('applies the 60% rule to fresh applications and the 50% rule to renewals', () => {
    const renewal = { ...FRESH, meqAtLeast60: false, passedYearWith50: true };
    const j = guidePmssCapfPolice(renewal, { now: DAY, application: RENEWAL_APP });
    expect(j.mode).toBe('renewal');
    expect(status(j, 'marks')).toBe(CRITERION_STATUS.MET);
    expect(status(j, 'year-of-entry')).toBe(CRITERION_STATUS.MET);
    expect(status(guidePmssCapfPolice({ ...renewal, passedYearWith50: false }, { now: DAY, application: RENEWAL_APP }), 'marks')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmssCapfPolice({ ...FRESH, passedYearWith50: true, meqAtLeast60: undefined }, { now: DAY }), 'marks')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmssCapfPolice({ ...FRESH, applicationType: 'renewal', passedYearWith50: false }, { now: DAY }), 'marks')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('cannot judge marks or year of entry until the application type is known', () => {
    const { meqAtLeast60, firstYearOrLateralEntry, ...rest } = FRESH;
    const j = guidePmssCapfPolice(rest, { now: DAY });
    expect(status(j, 'marks')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(j, 'year-of-entry')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(meqAtLeast60 && firstYearOrLateralEntry).toBe(true);
  });
});

describe('guidePmssCapfPolice documents', () => {
  const ids = (route, extra = {}) => guidePmssCapfPolice({ ...FRESH, route }, { now: DAY, ...extra }).documents.map((d) => d.id);

  it('lists the documents of each category from the guideline', () => {
    expect(ids('killed-in-action')).toEqual(['ppo-discharge', 'death-certificate', 'meq-marksheet', 'bonafide']);
    expect(ids('disabled-in-action')).toEqual(['ppo-discharge', 'disability-certificate', 'meq-marksheet', 'bonafide']);
    expect(ids('died-attributable')).toEqual(['ppo-discharge', 'death-certificate', 'meq-marksheet', 'bonafide']);
    expect(ids('disabled-in-service')).toEqual(['ppo-discharge', 'disability-certificate', 'meq-marksheet', 'bonafide']);
    expect(ids('gallantry')).toEqual(['ppo-discharge', 'gallantry-certificate', 'meq-marksheet', 'bonafide']);
    expect(ids('retired-pbor')).toEqual(['ppo-discharge', 'meq-marksheet', 'bonafide']);
    expect(ids('serving-pbor')).toEqual(['service-certificate', 'meq-marksheet', 'bonafide']);
  });

  it('asks State/UT Police wards for the State Government certificate', () => {
    expect(ids('state-police-martyred')).toEqual(['state-martyrdom-certificate', 'meq-marksheet', 'bonafide']);
    expect(guidePmssCapfPolice({ ...FRESH, route: 'state-police-martyred' }, { now: DAY }).documents[0].label).toMatch(/mandatory/);
  });

  it('uses the renewal documents for a renewal', () => {
    expect(ids('retired-pbor', { application: RENEWAL_APP })).toEqual(['previous-year-marksheet', 'bonafide', 'service-certificate']);
    expect(guidePmssCapfPolice(FRESH, { now: DAY, application: RENEWAL_APP, haveDocuments: ['bonafide'] }).documents.find((d) => d.id === 'bonafide').ready).toBe(true);
  });

  it('gives no documents for an unknown group', () => {
    expect(guidePmssCapfPolice({}, { now: DAY }).documents).toEqual([]);
  });
});

describe('guidePmssCapfPolice award', () => {
  it('gives the monthly and yearly amount by the rate the student reports', () => {
    expect(guidePmssCapfPolice({ gender: 'girl' }).award).toMatchObject({ amountPerMonthRupees: 3000, amountPerYearRupees: 36000 });
    expect(guidePmssCapfPolice({ gender: 'boy' }).award).toMatchObject({ amountPerMonthRupees: 2500, amountPerYearRupees: 30000 });
  });

  it('leaves the amount unknown when no rate is given and promises no number of years', () => {
    const a = guidePmssCapfPolice({}).award;
    expect(a.amountPerMonthRupees).toBeNull();
    expect(a.amountPerYearRupees).toBeNull();
    expect(a.maxYears).toBeNull();
    expect(a.note).toMatch(/up to five years/);
  });
});

describe('guidePmssCapfPolice cycle', () => {
  it('follows the portal dates', () => {
    expect(guidePmssCapfPolice(FRESH, { now: new Date('2026-05-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guidePmssCapfPolice(FRESH, { now: DAY }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssCapfPolice(FRESH, { now: new Date('2026-12-31T23:30:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePmssCapfPolice(FRESH, { now: new Date('2027-01-01T00:00:00+05:30') }).cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(guidePmssCapfPolice(FRESH, { now: new Date('2027-01-31T23:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(guidePmssCapfPolice(FRESH, { now: new Date('2027-02-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('says where the guideline and the portal differ on the last date', () => {
    const w = guidePmssCapfPolice(FRESH, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/31\.10\.2026/);
    expect(w).toMatch(/31-12-2026/);
  });
});

describe('guidePmssCapfPolice privacy and warnings', () => {
  it('removes service identifiers, Aadhaar, bank and contact answers', () => {
    const j = guidePmssCapfPolice({ ...FRESH, aadhaarNumber: '123412341234', bankAccountNumber: '55667788', mobile: '9999999999', parentName: 'X' }, { now: DAY });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccountNumber', 'mobile', 'parentName']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|55667788|9999999999/);
  });

  it('states the quotas, the order of selection and the lack of a guarantee', () => {
    const w = guidePmssCapfPolice(FRESH, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/2000 new scholarships a year \(1000 boys, 1000 girls\) plus 500/);
    expect(w).toMatch(/cannot be swapped/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/five years/);
    expect(w).toMatch(/never pay an agent/);
  });

  it('flags a renewal reported with no earlier award and a duplicate profile', () => {
    const j = guidePmssCapfPolice(FRESH, { now: DAY, application: { isRenewal: true, hasPriorAward: false, profileCount: 2 } });
    expect(j.warnings.join(' ')).toMatch(/renewal but no earlier award/);
    expect(j.warnings.join(' ')).toMatch(/More than one profile/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    expect(printableChecklist(guidePmssCapfPolice(FRESH, { now: DAY }))).toMatch(/PPO or discharge/);
    expect(portalFallback(PMSS_CAPF_POLICE_SCHEME).officialPages).toHaveLength(4);
  });
});

describe('guidePmssCapfPolice wording', () => {
  it('names WARB and the right portal steps, and not AICTE', () => {
    const fresh = guidePmssCapfPolice(FRESH, { now: DAY });
    const renewal = guidePmssCapfPolice(FRESH, { now: DAY, application: RENEWAL_APP });
    expect(fresh.disclaimer).toMatch(/Only the Welfare and Rehabilitation Board, Ministry of Home Affairs/);
    expect(fresh.nextSteps.join(' ')).toMatch(/force or State nodal officer/);
    expect(renewal.nextSteps.join(' ')).toMatch(/attested mark sheet of the previous year/);
    expect(JSON.stringify([fresh.disclaimer, fresh.nextSteps, renewal.nextSteps])).not.toMatch(/AICTE/);
  });
});
