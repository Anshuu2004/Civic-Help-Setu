import { describe, it, expect } from 'vitest';
import { PRAGATI_SCHEME, guidePragati, portalFallback, printableChecklist } from './issue2307AicteScholarshipPragatiService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, guideJourney } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = { isGirl: true, level: 'degree', entry: 'first-year', instituteAicteApproved: true, incomeWithinLimit: true, girlsFromFamilyApplying: 1, gapAtMostTwoYears: true, noOtherAssistance: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('PRAGATI record', () => {
  it('points every rule and every document at an official source, and every source at an https gov.in page', () => {
    for (const c of PRAGATI_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|aicte)\.gov\.in\//);
    for (const route of Object.values(PRAGATI_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of PRAGATI_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/(scholarships|aicte)\.gov\.in\//);
  });

  it('says the guideline it was read from is the 2020-21 one, and marks a page it could not read', () => {
    expect(PRAGATI_SCHEME.guidelineIsCurrent).toBe(false);
    expect(PRAGATI_SCHEME.sources.find((s) => s.url.includes('aicte.gov.in')).readOn).toBeNull();
  });

  it('lists the cycle dates in order', () => {
    const c = PRAGATI_SCHEME.cycle;
    expect([c.opensOn, c.studentApplicationUntil, c.defectCorrectionUntil, c.officerVerificationUntil]).toEqual(['2026-06-01', '2026-12-31', '2027-01-15', '2027-01-31']);
  });
});

describe('guidePragati', () => {
  it('finds no blocker for a girl who meets every listed condition, and still promises nothing', () => {
    const j = guidePragati(ELIGIBLE, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(j.warnings.join(' ')).toMatch(/does not guarantee an award/);
  });

  it('is blocked for a boy, for a third girl from one family, and for an income above the limit', () => {
    expect(status(guidePragati({ ...ELIGIBLE, isGirl: false }, { now: OPEN_DAY }), 'girl-candidate')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePragati({ ...ELIGIBLE, girlsFromFamilyApplying: 3 }, { now: OPEN_DAY }), 'two-girls-per-family')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guidePragati({ ...ELIGIBLE, girlsFromFamilyApplying: 2 }, { now: OPEN_DAY }).overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    const rich = guidePragati({ ...ELIGIBLE, incomeWithinLimit: false }, { now: OPEN_DAY });
    expect(rich.overall).toBe(OVERALL.BLOCKED);
    expect(rich.criteria.find((c) => c.id === 'family-income').note).toMatch(/Rs\. 8 lakh/);
  });

  it('is blocked for an admission that is neither first year nor lateral entry, a long gap and other assistance', () => {
    expect(status(guidePragati({ ...ELIGIBLE, entry: 'other' }, { now: OPEN_DAY }), 'admission-year')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePragati({ ...ELIGIBLE, gapAtMostTwoYears: false }, { now: OPEN_DAY }), 'study-gap')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePragati({ ...ELIGIBLE, noOtherAssistance: false }, { now: OPEN_DAY }), 'no-other-assistance')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('keeps anything unanswered unknown instead of guessing, including a zero or fractional family count', () => {
    const j = guidePragati({}, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guidePragati({ girlsFromFamilyApplying: 0 }, { now: OPEN_DAY }), 'two-girls-per-family')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePragati({ girlsFromFamilyApplying: 1.5 }, { now: OPEN_DAY }), 'two-girls-per-family')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('gives the number of years by level and entry', () => {
    expect(guidePragati({ level: 'degree', entry: 'first-year' }).award.maxYears).toBe(4);
    expect(guidePragati({ level: 'degree', entry: 'lateral' }).award.maxYears).toBe(3);
    expect(guidePragati({ level: 'diploma', entry: 'first-year' }).award.maxYears).toBe(3);
    expect(guidePragati({ level: 'diploma', entry: 'lateral' }).award.maxYears).toBe(2);
    expect(guidePragati({ level: 'diploma', entry: 'other' }).award.maxYears).toBeNull();
    expect(guidePragati({}).award.maxYears).toBeNull();
    expect(guidePragati({}).award.amountPerYearRupees).toBe(50000);
  });

  it('tells a fresh application from a renewal, with the documents for each', () => {
    const fresh = guidePragati(ELIGIBLE, { now: OPEN_DAY });
    expect(fresh.documents.map((d) => d.id)).toEqual(['income-certificate', 'qualifying-marksheet']);
    const renewal = guidePragati(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.mode).toBe('renewal');
    expect(renewal.documents.map((d) => d.id)).toEqual(['promotion-proof', 'head-letter']);
  });

  it('warns that the rules come from the July 2020 guideline', () => {
    expect(guidePragati(ELIGIBLE, { now: OPEN_DAY }).warnings.join(' ')).toMatch(/July 2020 \(academic year 2020-21\) guideline/);
  });

  it('follows the cycle: before it opens, on the last day, after it, and after everything closed', () => {
    expect(guidePragati(ELIGIBLE, { now: new Date('2026-05-31T12:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(guidePragati(ELIGIBLE, { now: new Date('2026-12-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guidePragati(ELIGIBLE, { now: new Date('2027-01-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(guidePragati(ELIGIBLE, { now: new Date('2027-02-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('treats an academic-year change as a reviewed change that keeps the old cycle in the history', () => {
    const next = applyReviewedChange(PRAGATI_SCHEME, { cycle: { ...PRAGATI_SCHEME.cycle, label: 'Academic Year 2027-28', opensOn: null, studentApplicationUntil: null, defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null } }, {
      author: 'author', reviewer: 'reviewer', reason: 'New year, dates not published yet', verifiedOn: '2027-06-01', sourceUrl: 'https://scholarships.gov.in/All-Scholarships',
    });
    expect(guidePragati(ELIGIBLE, { now: new Date('2027-06-02T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    const j = guideJourney(next, ELIGIBLE, { now: new Date('2027-06-02T00:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(next.history[0].before.cycle.label).toMatch(/2026-27/);
  });

  it('drops sensitive answers and never uses them', () => {
    const j = guidePragati({ ...ELIGIBLE, aadhaarNumber: '123412341234', bankAccount: '99', casteCertificate: 'x' }, { now: OPEN_DAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount', 'casteCertificate']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234/);
  });

  it('has a printable checklist and a fallback for when the portal is down', () => {
    expect(printableChecklist(guidePragati(ELIGIBLE, { now: OPEN_DAY }))).toMatch(/AICTE PRAGATI scholarship scheme for girl students/);
    expect(portalFallback(PRAGATI_SCHEME).officialPages).toContain('https://scholarships.gov.in/All-Scholarships');
  });

  it('flags a profile registered twice', () => {
    expect(guidePragati(ELIGIBLE, { now: OPEN_DAY, application: { profileCount: 2 } }).warnings.join(' ')).toMatch(/More than one profile/);
  });
});
