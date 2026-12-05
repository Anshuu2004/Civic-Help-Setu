import { describe, it, expect } from 'vitest';
import { SWANATH_SCHEME, guideSwanath, portalFallback } from './issue2309AicteScholarshipSwanathService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = { route: 'orphan', level: 'degree', yearOfStudy: 1, instituteAicteApproved: true, regularMode: true, incomeWithinLimit: true, noOtherScholarship: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('SWANATH record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of SWANATH_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|aicte)\.gov\.in\//);
    for (const route of Object.values(SWANATH_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of SWANATH_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/(scholarships|aicte)\.gov\.in\//);
  });

  it('uses the May 2025 guideline, which is the current one, and marks the pages it did not read', () => {
    expect(SWANATH_SCHEME.guidelineVersion).toBe('May 2025');
    expect(SWANATH_SCHEME.guidelineIsCurrent).toBe(true);
    expect(SWANATH_SCHEME.sources.filter((s) => s.readOn === null)).toHaveLength(2);
  });
});

describe('guideSwanath', () => {
  it('finds no blocker for each of the four groups when the other conditions are met', () => {
    for (const route of ['orphan', 'parent-died-covid', 'shaheed-ward', 'parent-critical-illness-or-disability']) {
      const j = guideSwanath({ ...ELIGIBLE, route }, { now: OPEN_DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('is blocked for a student who is in none of the groups, over the income limit, in another course mode, or on another scholarship', () => {
    expect(status(guideSwanath({ ...ELIGIBLE, route: 'none' }, { now: OPEN_DAY }), 'eligible-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSwanath({ ...ELIGIBLE, incomeWithinLimit: false }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSwanath({ ...ELIGIBLE, regularMode: false }, { now: OPEN_DAY }), 'current-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSwanath({ ...ELIGIBLE, instituteAicteApproved: false }, { now: OPEN_DAY }), 'current-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideSwanath({ ...ELIGIBLE, noOtherScholarship: false }, { now: OPEN_DAY }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('keeps the course unknown until both the approval and the mode are answered, and an unrecognised group unknown', () => {
    expect(status(guideSwanath({ instituteAicteApproved: true }, { now: OPEN_DAY }), 'current-course')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideSwanath({ route: 'something else' }, { now: OPEN_DAY }), 'eligible-group')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(guideSwanath({}, { now: OPEN_DAY }).overall).toBe(OVERALL.INCOMPLETE);
  });

  it('lists the documents of each group from the guideline', () => {
    const ids = (route) => guideSwanath({ ...ELIGIBLE, route }, { now: OPEN_DAY }).documents.map((d) => d.id);
    expect(ids('orphan')).toEqual(['parents-death-or-tehsildar', 'bonafide', 'marksheets', 'category-certificate']);
    expect(ids('parent-died-covid')).toEqual(['covid-death-certificate', 'income-certificate', 'bonafide', 'marksheets', 'category-certificate']);
    expect(ids('shaheed-ward')).toEqual(['death-certificate', 'shaheed-certificate', 'bonafide', 'marksheets', 'income-certificate', 'category-certificate']);
  });

  it('does not invent documents for the group whose documents the guideline does not list', () => {
    const docs = guideSwanath({ ...ELIGIBLE, route: 'parent-critical-illness-or-disability' }, { now: OPEN_DAY }).documents;
    expect(docs).toHaveLength(1);
    expect(docs[0].label).toMatch(/lists no documents for this group/);
  });

  it('uses the renewal documents for a renewal', () => {
    const j = guideSwanath(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.documents.map((d) => d.id)).toEqual(['promotion-certificate', 'bonafide']);
  });

  it('counts the years left from the year of study', () => {
    const years = (level, yearOfStudy) => guideSwanath({ level, yearOfStudy }).award.maxYears;
    expect([1, 2, 3, 4].map((y) => years('degree', y))).toEqual([4, 3, 2, 1]);
    expect([1, 2, 3].map((y) => years('diploma', y))).toEqual([3, 2, 1]);
    expect(years('degree', 5)).toBeNull();
    expect(years('diploma', 4)).toBeNull();
    expect(years('degree', 0)).toBeNull();
    expect(guideSwanath({ level: 'degree', yearOfStudy: 'two' }).award.maxYears).toBeNull();
    expect(guideSwanath({}).award.amountPerYearRupees).toBe(50000);
  });

  it('tells the student the Aadhaar number is needed on the portal, but never asks for it', () => {
    const j = guideSwanath({ ...ELIGIBLE, aadhaarNumber: '123412341234' }, { now: OPEN_DAY });
    expect(j.warnings.join(' ')).toMatch(/Aadhaar number mandatory on the application/);
    expect(j.redactedFields).toEqual(['aadhaarNumber']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234/);
  });

  it('states the limit on awards and the grievance periods without promising a result', () => {
    const w = guideSwanath(ELIGIBLE, { now: OPEN_DAY }).warnings.join(' ');
    expect(w).toMatch(/2000 scholarships a year \(1000 degree, 1000 diploma\)/);
    expect(w).toMatch(/within one month/);
    expect(w).toMatch(/within six months/);
  });

  it('follows the cycle dates for the application, the correction window and the close', () => {
    expect(guideSwanath(ELIGIBLE, { now: new Date('2026-12-31T23:30:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guideSwanath(ELIGIBLE, { now: new Date('2027-01-10T12:00:00+05:30') }).cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(guideSwanath(ELIGIBLE, { now: new Date('2027-02-01T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('has a fallback for when the portal is down', () => {
    expect(portalFallback(SWANATH_SCHEME).officialPages).toHaveLength(4);
  });
});
