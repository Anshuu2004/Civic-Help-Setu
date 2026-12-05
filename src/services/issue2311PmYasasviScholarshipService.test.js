import { describe, it, expect } from 'vitest';
import {
  TOP_CLASS_SCHOOL_SCHEME, TOP_CLASS_COLLEGE_SCHEME, PRE_MATRIC_SCHEME, PM_YASASVI_UMBRELLA, PM_YASASVI_RECORDS,
  guidePmYasasvi, portalFallbackFor,
} from './issue2311PmYasasviScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const SCHOOL_OK = { inCoveredGroup: true, incomeWithinLimit: true, currentClass: 9, schoolSelected: true, noOtherSchemeForSamePurpose: true };
const COLLEGE_OK = { inCoveredGroup: true, incomeWithinLimit: true, instituteNotified: true, fullTimeCourse: true, withinSiblingLimit: true, applyingAs: 'fresh', yearOfStudy: 1 };
const PRE_OK = { inCoveredGroup: true, incomeWithinLimit: true, currentClass: 10, governmentSchool: true, domiciledInAwardingState: true, attendanceAtLeast75: true, noOtherScholarship: true };
const status = (j, id) => j.criteria.find((c) => c.id === id).status;
const run = (component, profile, opts = {}) => guidePmYasasvi(component, profile, { now: TODAY, ...opts });

describe('PM-YASASVI records', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const r of Object.values(PM_YASASVI_RECORDS)) {
      for (const c of r.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|www\.pib)\.gov\.in\//);
      for (const route of Object.values(r.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
      for (const s of r.sources) expect(s.url).toMatch(/^https:\/\/(scholarships|www\.pib)\.gov\.in\//);
      expect(r.lastVerifiedOn).toBe('2026-12-05');
      expect(Object.isFrozen(r)).toBe(true);
    }
  });

  it('shows the umbrella status and lists the pages that could not be read', () => {
    expect(PM_YASASVI_UMBRELLA.components.map((c) => c.key)).toEqual(['pre-matric', 'post-matric', 'top-class-school', 'top-class-college']);
    expect(PM_YASASVI_UMBRELLA.components.find((c) => c.key === 'post-matric').guidelineRead).toBe(false);
    expect(PM_YASASVI_UMBRELLA.notRead.every((s) => s.readOn === null)).toBe(true);
    expect(PM_YASASVI_UMBRELLA.status).toMatch(/22 July 2026/);
    expect(PM_YASASVI_UMBRELLA.status).toMatch(/no extension notice was read/);
  });

  it('marks the pre-matric guideline as not the current one and gives it no cycle', () => {
    expect(PRE_MATRIC_SCHEME.guidelineIsCurrent).toBe(false);
    expect(PRE_MATRIC_SCHEME.cycle).toBeNull();
    expect(PRE_MATRIC_SCHEME.supersedes[0].note).toMatch(/Subsumed under PM-YASASVI from 2021-22/);
  });
});

describe('guidePmYasasvi: choosing a component', () => {
  it('has no guide for Post-Matric and says why, without rules or dates', () => {
    const j = guidePmYasasvi('post-matric', SCHOOL_OK, { now: TODAY });
    expect(j.available).toBe(false);
    expect(j.reason).toMatch(/guideline was not read/);
    expect(j.criteria).toBeUndefined();
    expect(j.cycle).toBeUndefined();
  });

  it('rejects an unknown component', () => {
    expect(() => guidePmYasasvi('hostel', {}, {})).toThrow(RangeError);
    expect(() => portalFallbackFor('hostel')).toThrow(RangeError);
  });
});

describe('Top Class School', () => {
  it('finds no blocker when every condition is met, and never guarantees', () => {
    const j = run('top-class-school', SCHOOL_OK);
    expect(j.available).toBe(true);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
  });

  it('blocks on each condition that is not met', () => {
    expect(status(run('top-class-school', { ...SCHOOL_OK, inCoveredGroup: false }), 'covered-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-school', { ...SCHOOL_OK, incomeWithinLimit: false }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-school', { ...SCHOOL_OK, schoolSelected: false }), 'top-class-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-school', { ...SCHOOL_OK, noOtherSchemeForSamePurpose: false }), 'no-other-scheme-same-purpose')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('covers Class 9 to 12 and nothing outside it', () => {
    for (const c of [9, 10, 11, 12]) expect(status(run('top-class-school', { currentClass: c }), 'class-9-to-12')).toBe(CRITERION_STATUS.MET);
    for (const c of [8, 13, 0, -9]) expect(status(run('top-class-school', { currentClass: c }), 'class-9-to-12')).toBe(CRITERION_STATUS.NOT_MET);
    for (const c of [undefined, '9', 9.5, null]) expect(status(run('top-class-school', { currentClass: c }), 'class-9-to-12')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('keeps unanswered questions unknown', () => {
    const j = run('top-class-school', {});
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(j.criteria.find((c) => c.id === 'top-class-school').note).toMatch(/list of selected schools was not found/);
  });

  it('gives the ceilings by class and the years left, not a fixed amount', () => {
    const at = (c) => run('top-class-school', { currentClass: c }).award;
    expect(at(9).components[0].ceilingRupeesPerYear).toBe(75000);
    expect(at(10).components[0].ceilingRupeesPerYear).toBe(75000);
    expect(at(11).components[0].ceilingRupeesPerYear).toBe(125000);
    expect(at(12).components[0].ceilingRupeesPerYear).toBe(125000);
    expect([9, 10, 11, 12].map((c) => at(c).maxYears)).toEqual([4, 3, 2, 1]);
    expect(at(8).components[0].ceilingRupeesPerYear).toBeNull();
    expect(at(8).maxYears).toBeNull();
    expect(at(undefined).amountPerYearRupees).toBeNull();
    expect(at(9).components[0].ceilingClass11And12).toBe(125000);
  });

  it('lists the marks as the only document and does not invent renewal documents', () => {
    expect(run('top-class-school', SCHOOL_OK).documents.map((d) => d.id)).toEqual(['previous-class-marks', 'unlisted']);
    const renewal = run('top-class-school', SCHOOL_OK, { application: { isRenewal: true, hasPriorAward: true } }).documents;
    expect(renewal).toHaveLength(1);
    expect(renewal[0].label).toMatch(/says nothing about renewal/);
  });

  it('follows the portal dates: student applications closed on 2026-11-30, correction open on 2026-12-05', () => {
    const at = (d) => run('top-class-school', SCHOOL_OK, { now: new Date(d) }).cycle;
    expect(at('2026-10-21T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(at('2026-10-22T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(at('2026-11-30T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const today = at('2026-12-05T10:00:00+05:30');
    expect(today.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(today.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(at('2026-12-16T10:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(at('2027-01-01T00:00:00+05:30').phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('tells a student that new applications are closed today and lists the steps still open', () => {
    const j = run('top-class-school', SCHOOL_OK);
    expect(j.nextSteps.join(' ')).toMatch(/New student applications are closed/);
  });
});

describe('Top Class College', () => {
  it('finds no blocker for a fresh student who meets every condition', () => {
    const j = run('top-class-college', COLLEGE_OK);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.mode).toBe('fresh');
  });

  it('blocks on income, institution, course mode and siblings', () => {
    expect(status(run('top-class-college', { ...COLLEGE_OK, incomeWithinLimit: false }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-college', { ...COLLEGE_OK, instituteNotified: false }), 'notified-institution-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-college', { ...COLLEGE_OK, fullTimeCourse: false }), 'notified-institution-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-college', { ...COLLEGE_OK, withinSiblingLimit: false }), 'siblings-limit')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-college', { inCoveredGroup: false }), 'covered-group')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('terminates a renewal when the student was not promoted, and keeps it unknown until answered', () => {
    expect(status(run('top-class-college', { applyingAs: 'renewal', promoted: false }), 'promoted')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('top-class-college', { applyingAs: 'renewal', promoted: true }), 'promoted')).toBe(CRITERION_STATUS.MET);
    expect(status(run('top-class-college', { applyingAs: 'renewal' }), 'promoted')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run('top-class-college', {}), 'promoted')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('separates the benefit components with the amounts from the guideline', () => {
    const a = run('top-class-college', COLLEGE_OK).award;
    const by = (re) => a.components.find((c) => re.test(c.name));
    expect(by(/tuition fee and non-refundable/i).ceilingRupeesPerYear).toBe(200000);
    expect(by(/flying clubs/i).ceilingRupeesPerYear).toBe(372000);
    expect(by(/living/i).amountRupeesPerMonth).toBe(3000);
    expect(by(/books/i).amountRupeesPerYear).toBe(5000);
    expect(by(/laptop/i).amountRupees).toBe(45000);
    expect(a.maxYears).toBeNull();
  });

  it('lists the fresh documents, and for a renewal says the guideline lists none', () => {
    expect(run('top-class-college', COLLEGE_OK).documents.map((d) => d.id)).toEqual(['income-certificate', 'caste-certificate', 'admission-details', 'sibling-affidavit']);
    const renewal = run('top-class-college', COLLEGE_OK, { application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.mode).toBe('renewal');
    expect(renewal.documents).toHaveLength(1);
    expect(renewal.documents[0].label).toMatch(/apply every year/);
  });

  it('is open until 2026-12-31 and closed after 2027-01-31', () => {
    expect(run('top-class-college', COLLEGE_OK).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(run('top-class-college', COLLEGE_OK, { now: new Date('2026-12-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(run('top-class-college', COLLEGE_OK, { now: new Date('2027-01-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(run('top-class-college', COLLEGE_OK, { now: new Date('2027-02-01T00:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('warns about slots, OBC preference and the 30% girls\' slots', () => {
    const w = run('top-class-college', COLLEGE_OK).warnings.join(' ');
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/OBC students are preferred/);
    expect(w).toMatch(/Thirty percent/);
  });
});

describe('Pre-Matric (state-run)', () => {
  it('finds no blocker for a Class 10 student in a Government school who meets every condition', () => {
    const j = run('pre-matric', PRE_OK);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
  });

  it('is limited to Classes 9 and 10 in Government schools', () => {
    expect(status(run('pre-matric', { currentClass: 8, governmentSchool: true }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { currentClass: 11, governmentSchool: true }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { currentClass: 9, governmentSchool: false }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { governmentSchool: false }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { currentClass: 9 }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run('pre-matric', { governmentSchool: true }), 'class-9-or-10-government-school')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('blocks on income, domicile, attendance and another scholarship', () => {
    expect(status(run('pre-matric', { ...PRE_OK, incomeWithinLimit: false }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { ...PRE_OK, domiciledInAwardingState: false }), 'domicile')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { ...PRE_OK, attendanceAtLeast75: false }), 'attendance-75')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run('pre-matric', { ...PRE_OK, noOtherScholarship: false }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('shows the cycle as not announced and warns that the guideline period has ended', () => {
    const j = run('pre-matric', PRE_OK);
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(j.cycle.nextDate).toBeNull();
    expect(j.warnings.join(' ')).toMatch(/2021-22 to 2025-26/);
    expect(j.warnings.join(' ')).toMatch(/not a notice of this year/);
    expect(j.nextSteps.join(' ')).toMatch(/No application dates are published/);
  });

  it('gives the Rs. 4,000 academic allowance and the one-year-per-class rule', () => {
    const a = run('pre-matric', PRE_OK).award;
    expect(a.amountPerYearRupees).toBe(4000);
    expect(a.note).toMatch(/repeats a class gets none/);
  });

  it('does not invent documents and describes automatic renewal', () => {
    expect(run('pre-matric', PRE_OK).documents[0].label).toMatch(/does not list documents/);
    const r = run('pre-matric', PRE_OK, { application: { isRenewal: true, hasPriorAward: true } }).documents;
    expect(r[0].label).toMatch(/automatic/);
  });
});

describe('privacy, freshness and fallback', () => {
  it('removes identifiers and sensitive answers for every component and never repeats them', () => {
    for (const [component, ok] of [['top-class-school', SCHOOL_OK], ['top-class-college', COLLEGE_OK], ['pre-matric', PRE_OK]]) {
      const j = run(component, { ...ok, aadhaarNumber: '123412341234', caste: 'x', bankAccount: '99887766', mobile: '9999999999', religion: 'y' });
      expect(j.redactedFields).toEqual(['aadhaarNumber', 'caste', 'bankAccount', 'mobile', 'religion']);
      expect(JSON.stringify(j)).not.toMatch(/123412341234|99887766|9999999999/);
    }
  });

  it('warns when the record is stale', () => {
    const j = guidePmYasasvi('top-class-college', COLLEGE_OK, { now: new Date('2027-09-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('warns that the pre-matric rules come from an older guideline period', () => {
    expect(run('pre-matric', PRE_OK).warnings.join(' ')).toMatch(/Check the current guideline on the scheme page/);
  });

  it('has a fallback for each component when the portal is down', () => {
    expect(portalFallbackFor('top-class-school').officialPages.length).toBe(TOP_CLASS_SCHOOL_SCHEME.sources.length);
    expect(portalFallbackFor('top-class-college').officialPages.length).toBe(TOP_CLASS_COLLEGE_SCHEME.sources.length);
    expect(portalFallbackFor('pre-matric').steps.join(' ')).toMatch(/Do not pay an agent/);
  });
});

describe('journey wording', () => {
  it('names the right portal and authority for each component, never AICTE', () => {
    const text = (component, profile, opts) => { const j = run(component, profile, opts); return [j.disclaimer, ...j.nextSteps].join(' '); };
    for (const c of ['top-class-school', 'top-class-college', 'pre-matric']) expect(text(c, {})).not.toMatch(/AICTE/);
    expect(text('top-class-school', {}, { now: new Date('2026-11-01T10:00:00+05:30') })).toMatch(/school nodal officer verifies the application and the State Government confirms it/);
    expect(text('top-class-college', {}, { now: new Date('2026-12-01T10:00:00+05:30') })).toMatch(/National Scholarship Portal/);
    expect(run('top-class-college', {}).disclaimer).toMatch(/Only the Ministry of Social Justice and Empowerment/);
    const pre = run('pre-matric', {});
    expect(pre.disclaimer).toMatch(/Only the State or Union Territory government that awards the scholarship/);
    expect(pre.disclaimer).not.toMatch(/National Scholarship Portal/);
  });

  it('gives the renewal sentence of each guideline', () => {
    const steps = (c, now) => run(c, {}, { now: new Date(now), application: { isRenewal: true, hasPriorAward: true } }).nextSteps.join(' ');
    expect(steps('top-class-college', '2026-12-01T10:00:00+05:30')).toMatch(/application every year/);
    expect(steps('top-class-school', '2026-11-01T10:00:00+05:30')).toMatch(/says nothing about renewal/);
  });
});
