import { describe, it, expect } from 'vitest';
import { LABOUR_WELFARE_SCHEME, LABOUR_AMOUNTS, guideLabourWelfare, portalFallback, printableChecklist } from './issue2305LabourWelfareScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  route: 'beedi', matricStage: 'post-matric', level: 'degree', parentSixMonthsService: true, incomeWithinLimit: true,
  passedFirstAttemptOrPromoted: true, instituteRecognisedGovtOrAided: true, regularMode: true, notRepeatingClass: true, notSameStageOrNewField: true,
};
const RENEWAL_APP = { isRenewal: true, hasPriorAward: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('Labour welfare record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of LABOUR_WELFARE_SCHEME.criteria) expect(c.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(LABOUR_WELFARE_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    for (const s of LABOUR_WELFARE_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    expect(LABOUR_WELFARE_SCHEME.award({ level: 'degree' }).source).toMatch(/^https:\/\/scholarships\.gov\.in\//);
  });

  it('is frozen and every source was read today', () => {
    expect(Object.isFrozen(LABOUR_WELFARE_SCHEME)).toBe(true);
    expect(LABOUR_WELFARE_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
    expect(LABOUR_WELFARE_SCHEME.guidelineIsCurrent).toBe(true);
  });
});

describe('guideLabourWelfare conditions', () => {
  it('finds no blocker for each of the five worker groups when the other conditions are met', () => {
    for (const route of ['beedi', 'cine', 'iomc', 'lsdm', 'mica']) {
      const j = guideLabourWelfare({ ...ELIGIBLE, route }, { now: DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('is blocked for each condition that is not met', () => {
    expect(status(guideLabourWelfare({ ...ELIGIBLE, route: 'none' }, { now: DAY }), 'worker-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, parentSixMonthsService: false }, { now: DAY }), 'six-months-service')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, incomeWithinLimit: false }, { now: DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, passedFirstAttemptOrPromoted: false }, { now: DAY }), 'qualifying-exam')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, regularMode: false }, { now: DAY }), 'regular-recognised-institute')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, instituteRecognisedGovtOrAided: false }, { now: DAY }), 'regular-recognised-institute')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, notRepeatingClass: false }, { now: DAY }), 'not-repeating-class')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideLabourWelfare({ ...ELIGIBLE, notSameStageOrNewField: false }, { now: DAY }), 'new-stage-or-field')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guideLabourWelfare({ ...ELIGIBLE, incomeWithinLimit: false }, { now: DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps answers unknown until they are given, and the institute unknown until both parts are answered', () => {
    const empty = guideLabourWelfare({}, { now: DAY });
    expect(empty.overall).toBe(OVERALL.INCOMPLETE);
    expect(empty.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guideLabourWelfare({ instituteRecognisedGovtOrAided: true }, { now: DAY }), 'regular-recognised-institute')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(guideLabourWelfare({ route: 'toString' }, { now: DAY }).documents).toHaveLength(2);
    expect(status(guideLabourWelfare({ route: 'carpenter' }, { now: DAY }), 'worker-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideLabourWelfare({ incomeWithinLimit: 'maybe' }, { now: DAY }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('quotes the income ceiling from the guideline, not the older FAQ', () => {
    const c = LABOUR_WELFARE_SCHEME.criteria.find((x) => x.id === 'family-income');
    expect(c.label).toMatch(/Rs\. 21,000 a month \(Rs\. 2,52,000 a year\)/);
    expect(c.whenNotMet).toMatch(/older FAQ lists lower ceilings/);
  });
});

describe('guideLabourWelfare documents', () => {
  it('lists the two documents the guideline names for a fresh application', () => {
    const j = guideLabourWelfare(ELIGIBLE, { now: DAY });
    expect(j.documents.map((d) => d.id)).toEqual(['worker-identity-card', 'income-certificate']);
    expect(j.documents.every((d) => d.ready === false)).toBe(true);
    const ready = guideLabourWelfare(ELIGIBLE, { now: DAY, haveDocuments: ['income-certificate'] });
    expect(ready.documents.find((d) => d.id === 'income-certificate').ready).toBe(true);
  });

  it('does not invent renewal documents', () => {
    const j = guideLabourWelfare(ELIGIBLE, { now: DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.documents).toHaveLength(1);
    expect(j.documents[0].label).toMatch(/lists no separate renewal documents/);
  });

  it('warns about a renewal reported without an earlier award', () => {
    const j = guideLabourWelfare(ELIGIBLE, { now: DAY, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/renewal but no earlier award/);
  });
});

describe('guideLabourWelfare award', () => {
  it('gives the yearly amount for every level in the guideline table', () => {
    const rows = { 'class-1-4': 1000, 'class-5-8': 1500, 'class-9': 2000, 'class-10': 2000, 'class-11-12': 3000, iti: 6000, polytechnic: 6000, degree: 6000, professional: 25000 };
    expect(LABOUR_AMOUNTS).toEqual(rows);
    for (const [level, amount] of Object.entries(rows)) expect(guideLabourWelfare({ level }).award.amountPerYearRupees).toBe(amount);
  });

  it('leaves the amount unknown for a level that is not in the table and says who classes professional courses', () => {
    expect(guideLabourWelfare({ level: 'phd' }).award.amountPerYearRupees).toBeNull();
    expect(guideLabourWelfare({}).award.amountPerYearRupees).toBeNull();
    expect(guideLabourWelfare({ level: 'toString' }).award.amountPerYearRupees).toBeNull();
    expect(guideLabourWelfare({ level: 'professional' }).award.note).toMatch(/DGLW alone decides/);
  });
});

describe('guideLabourWelfare cycle', () => {
  it('uses the post-matric dates for post-matric', () => {
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2026-05-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2026-06-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2026-12-31T23:30:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2027-01-01T00:00:00+05:30') }).cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2027-01-16T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(guideLabourWelfare(ELIGIBLE, { now: new Date('2027-02-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('uses the earlier pre-matric dates for pre-matric, so the student window is already closed on 2026-12-05', () => {
    const pre = { ...ELIGIBLE, matricStage: 'pre-matric', level: 'class-9' };
    expect(guideLabourWelfare(pre, { now: new Date('2026-10-31T23:30:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const nov = guideLabourWelfare(pre, { now: new Date('2026-11-15T12:00:00+05:30') });
    expect(nov.cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    const today = guideLabourWelfare(pre, { now: DAY });
    expect(today.cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(today.cycle.windows.student).toBe(false);
    expect(guideLabourWelfare(pre, { now: new Date('2026-12-16T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(today.scheme.cycleLabel).toMatch(/Pre-matric/);
  });

  it('shows no dates when pre-matric or post-matric is not chosen, and says why', () => {
    const j = guideLabourWelfare({ ...ELIGIBLE, matricStage: undefined }, { now: DAY });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(j.warnings.join(' ')).toMatch(/pre-matric or post-matric was not chosen/);
    expect(guideLabourWelfare({ ...ELIGIBLE, matricStage: 'other' }, { now: DAY }).cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
  });
});

describe('guideLabourWelfare privacy and warnings', () => {
  it('removes Aadhaar, bank, caste and contact answers and never echoes them', () => {
    const j = guideLabourWelfare({ ...ELIGIBLE, aadhaarNumber: '123412341234', bankAccount: '99887766', caste: 'x', mobile: '9999999999', workerIdCard: 'B-1' }, { now: DAY });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'caste', 'mobile', 'workerIdCard']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|99887766|9999999999/);
    expect(j.warnings.join(' ')).toMatch(/never asks for any of these/);
  });

  it('states the cancellation grounds and that payment is not guaranteed', () => {
    const w = guideLabourWelfare(ELIGIBLE, { now: DAY }).warnings.join(' ');
    expect(w).toMatch(/prior approval of the Welfare Commissioner/);
    expect(w).toMatch(/budget availability/);
    expect(w).toMatch(/never pay an agent/);
    expect(w).toMatch(/Cabinet Secretariat O\.M\. dated 12\.11\.2025/);
  });

  it('warns when the record is older than 180 days', () => {
    const j = guideLabourWelfare(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback when the portal is down', () => {
    const text = printableChecklist(guideLabourWelfare(ELIGIBLE, { now: DAY }));
    expect(text).toMatch(/Documents/);
    expect(text).toMatch(/https:\/\/scholarships\.gov\.in\/All-Scholarships/);
    expect(portalFallback(LABOUR_WELFARE_SCHEME).officialPages).toHaveLength(3);
  });
});

describe('guideLabourWelfare wording', () => {
  it('names the Ministry of Labour and the right portal steps, and not AICTE', () => {
    const fresh = guideLabourWelfare(ELIGIBLE, { now: DAY });
    const renewal = guideLabourWelfare(ELIGIBLE, { now: DAY, application: RENEWAL_APP });
    expect(fresh.disclaimer).toMatch(/Only the Ministry of Labour and Employment \(Directorate General of Labour Welfare\) through the National Scholarship Portal can decide/);
    expect(fresh.nextSteps.join(' ')).toMatch(/pre-matric or post-matric/);
    expect(renewal.nextSteps.join(' ')).toMatch(/Link Renewal Application/);
    expect(JSON.stringify([fresh.disclaimer, fresh.nextSteps, renewal.nextSteps])).not.toMatch(/AICTE/);
  });
});
