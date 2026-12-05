import { describe, it, expect } from 'vitest';
import { CSSS_SCHEME, guideCsss, portalFallback, printableChecklist } from './issue2315PmUspCsssScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  route: 'fresh', level: 'graduate', courseType: 'general', yearOfStudy: 1,
  aboveEightiethPercentile: true, tookNoDropAfterClass12: true, regularDegreeCourse: true, instituteRecognised: true,
  incomeWithinLimit: true, noOtherScholarship: true,
};
const RENEWAL = { ...FRESH, route: 'renewal', yearOfStudy: 2, marks50AndAttendance75: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;

describe('CSSS record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of CSSS_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(CSSS_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of CSSS_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/scholarships\.gov\.in\//);
    expect(CSSS_SCHEME.award({}).source).toMatch(/https:\/\/scholarships\.gov\.in\//);
  });

  it('names the guideline, the owner and the date it was read, and marks every source as read', () => {
    expect(CSSS_SCHEME.guidelineVersion).toMatch(/2022-23 onwards/);
    expect(CSSS_SCHEME.guidelineIsCurrent).toBe(true);
    expect(CSSS_SCHEME.administeredBy).toMatch(/Department of Higher Education, Ministry of Education/);
    expect(CSSS_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
    expect(CSSS_SCHEME.lastVerifiedOn).toBe('2026-12-05');
    expect(CSSS_SCHEME.history).toEqual([]);
  });

  it('is frozen, so a rule cannot be changed by accident', () => {
    expect(Object.isFrozen(CSSS_SCHEME)).toBe(true);
    expect(Object.isFrozen(CSSS_SCHEME.cycle)).toBe(true);
    expect(() => { CSSS_SCHEME.cycle.opensOn = '2000-01-01'; }).toThrow();
  });
});

describe('guideCsss eligibility', () => {
  it('finds no blocker for a fresh applicant who meets every condition, and never guarantees an award', () => {
    const j = guideCsss(FRESH, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.mode).toBe('fresh');
  });

  it('is blocked on each unmet fresh condition', () => {
    expect(status(guideCsss({ ...FRESH, aboveEightiethPercentile: false }, { now: OPEN_DAY }), 'class-12-percentile')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...FRESH, tookNoDropAfterClass12: false }, { now: OPEN_DAY }), 'no-drop-after-12')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...FRESH, regularDegreeCourse: false }, { now: OPEN_DAY }), 'regular-degree')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...FRESH, instituteRecognised: false }, { now: OPEN_DAY }), 'recognised-institute')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...FRESH, incomeWithinLimit: false }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...FRESH, noOtherScholarship: false }, { now: OPEN_DAY }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guideCsss({ ...FRESH, incomeWithinLimit: false }, { now: OPEN_DAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('keeps an unanswered condition unknown and does not treat a non-boolean as an answer', () => {
    expect(guideCsss({}, { now: OPEN_DAY }).overall).toBe(OVERALL.INCOMPLETE);
    expect(status(guideCsss({ ...FRESH, incomeWithinLimit: 'yes' }, { now: OPEN_DAY }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideCsss({ ...FRESH, instituteRecognised: undefined }, { now: OPEN_DAY }), 'recognised-institute')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not apply the fresh-only rules to a renewal, and asks for marks and attendance instead', () => {
    const j = guideCsss({ route: 'renewal', regularDegreeCourse: true, instituteRecognised: true, noOtherScholarship: true, marks50AndAttendance75: true }, { now: OPEN_DAY });
    expect(status(j, 'class-12-percentile')).toBe(CRITERION_STATUS.MET);
    expect(status(j, 'no-drop-after-12')).toBe(CRITERION_STATUS.MET);
    expect(status(j, 'family-income')).toBe(CRITERION_STATUS.MET);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(status(guideCsss({ ...RENEWAL, marks50AndAttendance75: false }, { now: OPEN_DAY }), 'renewal-marks-attendance')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsss({ ...RENEWAL, marks50AndAttendance75: undefined }, { now: OPEN_DAY }), 'renewal-marks-attendance')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not ask a fresh applicant for renewal marks and attendance, and keeps it unknown when the kind is not given', () => {
    expect(status(guideCsss(FRESH, { now: OPEN_DAY }), 'renewal-marks-attendance')).toBe(CRITERION_STATUS.MET);
    expect(status(guideCsss({ ...FRESH, route: undefined }, { now: OPEN_DAY }), 'renewal-marks-attendance')).toBe(CRITERION_STATUS.UNKNOWN);
  });
});

describe('guideCsss documents and award', () => {
  it('lists the fresh documents and the renewal document from the FAQ', () => {
    expect(guideCsss(FRESH, { now: OPEN_DAY }).documents.map((d) => d.id)).toEqual(['class-12-marksheet', 'income-certificate', 'reserved-category-certificate', 'disability-certificate']);
    const j = guideCsss(RENEWAL, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.documents.map((d) => d.id)).toEqual(['previous-year-marksheet']);
  });

  it('marks the documents the student already has as ready', () => {
    const j = guideCsss(FRESH, { now: OPEN_DAY, haveDocuments: ['class-12-marksheet'] });
    expect(j.documents.find((d) => d.id === 'class-12-marksheet').ready).toBe(true);
    expect(j.documents.find((d) => d.id === 'income-certificate').ready).toBe(false);
  });

  it('gives the rate for the level, course type and year, and null where the guideline gives none', () => {
    const rate = (profile) => guideCsss(profile).award.amountPerYearRupees;
    expect([1, 2, 3].map((y) => rate({ level: 'graduate', courseType: 'general', yearOfStudy: y }))).toEqual([12000, 12000, 12000]);
    expect(rate({ level: 'graduate', courseType: 'btech', yearOfStudy: 4 })).toBe(20000);
    expect(rate({ level: 'graduate', courseType: 'btech', yearOfStudy: 5 })).toBeNull();
    expect(rate({ level: 'graduate', courseType: 'five-year', yearOfStudy: 4 })).toBe(20000);
    expect(rate({ level: 'graduate', courseType: 'five-year', yearOfStudy: 5 })).toBe(20000);
    expect(rate({ level: 'graduate', courseType: 'general', yearOfStudy: 4 })).toBeNull();
    expect(rate({ level: 'postgraduate', yearOfStudy: 1 })).toBe(20000);
    expect(rate({ level: 'graduate', yearOfStudy: 'one' })).toBeNull();
    expect(rate({ level: 'graduate', yearOfStudy: 0 })).toBeNull();
    expect(rate({})).toBeNull();
    expect(guideCsss({}).award.maxYears).toBe(5);
  });
});

describe('guideCsss cycle', () => {
  it('uses the dates listed for 2026-27 and never an assumed one', () => {
    expect(CSSS_SCHEME.cycle).toMatchObject({ opensOn: '2026-06-02', studentApplicationUntil: '2026-12-31', defectCorrectionUntil: '2027-01-15', instituteVerificationUntil: '2027-01-15', officerVerificationUntil: '2027-01-31' });
  });

  it('follows the phase boundaries in India time', () => {
    const phase = (iso) => guideCsss(FRESH, { now: new Date(iso) }).cycle.phase;
    expect(phase('2026-06-01T23:59:00+05:30')).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-06-02T00:00:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-31T23:30:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2027-01-01T00:00:00+05:30')).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-15T23:59:00+05:30')).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-16T00:00:00+05:30')).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2027-01-31T23:59:00+05:30')).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2027-02-01T00:00:00+05:30')).toBe(CYCLE_PHASES.CLOSED);
  });

  it('shows the days left on the application close and the windows open in the correction period', () => {
    const j = guideCsss(FRESH, { now: OPEN_DAY });
    expect(j.cycle.nextDate).toBe('2026-12-31');
    expect(j.cycle.daysLeft).toBe(26);
    expect(guideCsss(FRESH, { now: new Date('2027-01-10T12:00:00+05:30') }).cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
  });

  it('never shows a closed cycle as open', () => {
    const j = guideCsss(FRESH, { now: new Date('2027-03-01T10:00:00+05:30') });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(j.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
    expect(j.nextSteps.join(' ')).toMatch(/closed/);
  });

  it('shows a cycle with no dates as not announced', () => {
    const next = applyReviewedChange(CSSS_SCHEME, { cycle: { label: 'Academic Year 2027-28', opensOn: null, studentApplicationUntil: null, defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null } }, { author: 'a', reviewer: 'b', reason: 'new year, no dates yet', verifiedOn: '2027-04-01', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' });
    expect(next.version).toBe(2);
    expect(next.history).toHaveLength(1);
    expect(next.history[0].before.cycle.opensOn).toBe('2026-06-02');
  });
});

describe('guideCsss privacy, warnings and support', () => {
  it('tells the student the Aadhaar number is needed on the portal, but never asks for it or keeps it', () => {
    const j = guideCsss({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', caste: 'x' }, { now: OPEN_DAY });
    expect(j.warnings.join(' ')).toMatch(/requires an Aadhaar number/);
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'caste']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655/);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
  });

  it('states the limit on awards and the invalid-application rule without promising a result', () => {
    const w = guideCsss(FRESH, { now: OPEN_DAY }).warnings.join(' ');
    expect(w).toMatch(/82,000 fresh scholarships a year/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/not verified by both the institute and the State nodal agency/);
    expect(w).toMatch(/not more than 5 years/);
  });

  it('warns when the record is stale', () => {
    expect(sourceFreshness(CSSS_SCHEME, new Date('2027-07-01T10:00:00+05:30')).fresh).toBe(false);
    expect(guideCsss(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') }).warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    const text = printableChecklist(guideCsss(FRESH, { now: OPEN_DAY }));
    expect(text).toMatch(/PM-USP Central Sector Scheme/);
    expect(text).toMatch(/Documents/);
    expect(portalFallback(CSSS_SCHEME).officialPages).toHaveLength(3);
  });

  it('rejects a profile that is not an object', () => {
    expect(() => guideCsss(['x'])).toThrow(TypeError);
  });
});

describe('scheme wording', () => {
  const text = (options) => {
    const j = guideCsss(FRESH, options);
    return [j.disclaimer, ...j.nextSteps].join(' ');
  };

  it('names this scheme\'s own portal and decision maker, not the AICTE or default wording', () => {
    const open = text({ now: new Date('2026-12-05T10:00:00+05:30') });
    const renewal = text({ now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: true, hasPriorAward: true } });
    for (const t of [open, renewal]) {
      expect(t).not.toMatch(/AICTE|promotion certificate/);
      expect(t).toMatch(/National Scholarship Portal/);
    }
    expect(open).toMatch(/Only the Department of Higher Education, Ministry of Education can decide/);
    expect(renewal).toMatch(/previous year mark sheet/);
  });
});
