import { describe, it, expect } from 'vitest';
import { SGC_SCHEME, guideSingleGirlChild, portalFallback } from './issue2318UgcSingleGirlChildScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange } from './aicteScholarshipJourneyCore.js';

const NOW = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  stage: 'applying', route: 'new-applicant', singleGirlChild: true, firstPgDegree: true, admittedFirstYearRegularFullTime: true,
  ageBelow30AtAdmission: true, pgProgrammeSpecifiedByUgc: true, institutionEligible: true, yearOfStudy: 1,
};
const CONTINUING = {
  stage: 'continuing', route: 'new-applicant', yearOfStudy: 2, institutionEligible: true, completedFirstYearAndPromoted: true,
  sameCourseAndInstitution: true, attendanceAndConductOk: true, renewalAppliedOnNsp: true,
};
const status = (j, id) => j.criteria.find((c) => c.id === id)?.status;

describe('single girl child record', () => {
  it('points every rule, document and source at an official https page, and only the UGC note is not on gov.in', () => {
    for (const c of SGC_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|www\.ugc)\.gov\.in\//);
    for (const route of Object.values(SGC_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    const outside = SGC_SCHEME.sources.filter((s) => !/^https:\/\/(scholarships|www\.ugc)\.gov\.in\//.test(s.url));
    expect(outside.map((s) => s.url)).toEqual(['https://saksham.ugc.ac.in/content/downloads/women-oriented%20scholarship%20-fellowship%20schemes.pdf']);
    for (const s of SGC_SCHEME.sources) expect(s.readOn).toBe('2026-12-05');
  });

  it('records that the scheme was merged into NSPG and is not listed on its own, instead of describing it as running', () => {
    expect(SGC_SCHEME.status).toBe('merged');
    expect(SGC_SCHEME.statusNote).toMatch(/merges four UGC schemes/);
    expect(SGC_SCHEME.statusNote).toMatch(/only the previous cases are being processed/);
    expect(SGC_SCHEME.statusNote).toMatch(/not the single girl child scheme/);
    expect(SGC_SCHEME.name).toMatch(/now part of the National Scholarship for Post Graduate Studies/);
    const j = guideSingleGirlChild(FRESH, { now: NOW });
    expect(j.status).toBe('merged');
    expect(j.legacyRules.length).toBe(3);
    expect(j.disclaimer).toMatch(/University Grants Commission/);
    expect(j.disclaimer).not.toMatch(/AICTE/);
  });

  it('separates the old figures from the current ones', () => {
    expect(SGC_SCHEME.legacyRules.map((r) => r.label).join(' ')).toMatch(/Rs\. 36,200/);
    expect(SGC_SCHEME.criteria.map((c) => c.label).join(' ')).not.toMatch(/36,200/);
  });
});

describe('a new applicant', () => {
  it('finds no blocker when every condition is met, and never promises an award', () => {
    const j = guideSingleGirlChild(FRESH, { now: NOW });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.mode).toBe('fresh');
    expect(j.criteria.map((c) => c.id)).not.toContain('renewal-applied');
  });

  it('is blocked when a condition is not met', () => {
    const cases = [
      ['single-girl-child', { singleGirlChild: false }],
      ['first-pg-degree', { firstPgDegree: false }],
      ['first-year-regular-full-time', { admittedFirstYearRegularFullTime: false }],
      ['age-below-30', { ageBelow30AtAdmission: false }],
      ['recognised-pg-programme', { pgProgrammeSpecifiedByUgc: false }],
      ['eligible-institution', { institutionEligible: false }],
    ];
    for (const [id, change] of cases) {
      const j = guideSingleGirlChild({ ...FRESH, ...change }, { now: NOW });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('points a student who is not a single girl child to NSPG instead of ending the guide with a bare refusal', () => {
    const note = guideSingleGirlChild({ ...FRESH, singleGirlChild: false }, { now: NOW }).criteria.find((c) => c.id === 'single-girl-child').note;
    expect(note).toMatch(/open to other students too/);
  });

  it('explains the age borderline, since the old and the current wording differ', () => {
    const note = guideSingleGirlChild({ ...FRESH, ageBelow30AtAdmission: false }, { now: NOW }).criteria.find((c) => c.id === 'age-below-30').note;
    expect(note).toMatch(/up to 30 years/);
    expect(note).toMatch(/exactly 30/);
  });

  it('keeps unanswered conditions unknown instead of guessing', () => {
    const j = guideSingleGirlChild({ stage: 'applying' }, { now: NOW });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(guideSingleGirlChild({}, { now: NOW }).criteria).toHaveLength(SGC_SCHEME.criteria.length);
  });

  it('lists the documents for a new applicant and says the portal takes no uploads from students', () => {
    const j = guideSingleGirlChild(FRESH, { now: NOW });
    expect(j.documents.map((d) => d.id)).toEqual(['sgc-affidavit', 'ug-qualification-and-marks', 'admission-proof', 'category-certificate']);
    expect(j.documents[0].label).toMatch(/Rs\. 50 stamp paper/);
    expect(j.documents[0].label).toMatch(/students upload nothing on the portal/);
    expect(j.warnings.join(' ')).toMatch(/Students do not upload certificates on the portal/);
  });

  it('gives an earlier awardee no invented documents', () => {
    const docs = guideSingleGirlChild({ ...FRESH, route: 'earlier-awardee' }, { now: NOW }).documents;
    expect(docs.map((d) => d.id)).toEqual(['unlisted-legacy']);
    expect(docs[0].issuedBy).toBeNull();
  });
});

describe('renewal and continuation', () => {
  it('asks only the continuation conditions and finds no blocker when they are met', () => {
    const j = guideSingleGirlChild(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.criteria.map((c) => c.id)).not.toContain('single-girl-child');
  });

  it('blocks continuation without promotion, after a change of course or institution, without attendance, or without the renewal application', () => {
    const cases = [
      ['promoted-after-first-year', { completedFirstYearAndPromoted: false }],
      ['same-course-and-institution', { sameCourseAndInstitution: false }],
      ['attendance-and-conduct', { attendanceAndConductOk: false }],
      ['renewal-applied', { renewalAppliedOnNsp: false }],
    ];
    for (const [id, change] of cases) expect(status(guideSingleGirlChild({ ...CONTINUING, ...change }, { now: NOW }), id)).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('uses the renewal document, which is the institute\'s, and the renewal wording', () => {
    const j = guideSingleGirlChild(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.documents.map((d) => d.id)).toEqual(['institute-renewal-certificate']);
    expect(j.documents[0].label).toMatch(/No student document is listed for renewal/);
    expect(j.nextSteps.join(' ')).toMatch(/Apply for Renewal on the National Scholarship Portal/);
  });

  it('warns when a renewal is reported for a student who holds no earlier award', () => {
    const j = guideSingleGirlChild(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/only for a student who already holds the scholarship/);
  });
});

describe('award', () => {
  it('gives the NSPG amount for a new applicant and the old rate only for an earlier awardee', () => {
    expect(guideSingleGirlChild({ route: 'new-applicant' }).award.amountPerYearRupees).toBe(150000);
    expect(guideSingleGirlChild({}).award.amountPerYearRupees).toBe(150000);
    const old = guideSingleGirlChild({ route: 'earlier-awardee' }).award;
    expect(old.amountPerYearRupees).toBe(36200);
    expect(old.note).toMatch(/Check the rate in your award letter/);
  });

  it('counts the years left of the two-year tenure', () => {
    expect([1, 2].map((y) => guideSingleGirlChild({ yearOfStudy: y }).award.maxYears)).toEqual([2, 1]);
    expect(guideSingleGirlChild({ yearOfStudy: 3 }).award.maxYears).toBeNull();
    expect(guideSingleGirlChild({ yearOfStudy: 0 }).award.maxYears).toBeNull();
    expect(guideSingleGirlChild({ yearOfStudy: 'one' }).award.maxYears).toBeNull();
  });
});

describe('cycle (the NSPG cycle, read from the portal listing)', () => {
  const phase = (iso) => guideSingleGirlChild(FRESH, { now: new Date(iso) }).cycle;

  it('is not yet open before 16 September 2026', () => {
    expect(phase('2026-09-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
  });

  it('accepts student applications until the end of 31 December 2026', () => {
    expect(phase('2026-09-16T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-05T10:00:00+05:30')).toMatchObject({ phase: CYCLE_PHASES.STUDENT_APPLICATION_OPEN, daysLeft: 26 });
    expect(phase('2026-12-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('moves to correction and verification, then closes after 31 January 2027', () => {
    expect(phase('2027-01-01T00:01:00+05:30').phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-16T10:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(phase('2027-01-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    const closed = phase('2027-02-01T00:01:00+05:30');
    expect(closed.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
  });

  it('says the dates are those of the merged scheme', () => {
    expect(guideSingleGirlChild(FRESH, { now: NOW }).scheme.cycleLabel).toMatch(/National Scholarship for Post Graduate Studies/);
  });
});

describe('privacy, warnings and maintenance', () => {
  it('removes identifiers, bank, category and contact details and does not keep them', () => {
    const j = guideSingleGirlChild({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', casteCategory: 'x', fatherName: 'y', phoneNumber: '9999999999' }, { now: NOW });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'casteCategory', 'fatherName', 'phoneNumber']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655|9999999999/);
  });

  it('states that selection is not guaranteed, that there is no income condition, and the one-scholarship rule', () => {
    const w = guideSingleGirlChild(FRESH, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/filled first by single, twin and fraternal girl children/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/no income condition/);
    expect(w).toMatch(/only one scholarship at a time/);
    expect(w).toMatch(/names no separate grievance route/);
    expect(w).toMatch(/was not opened/);
  });

  it('warns once the record is older than 180 days', () => {
    const j = guideSingleGirlChild(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('applies a reviewed change with a second reviewer, an official source and a real date', () => {
    const patch = { guidelineIsCurrent: false, guidelineVersion: 'a newer guideline is out' };
    const meta = { author: 'a', reviewer: 'b', reason: 'UGC issued a new guideline', verifiedOn: '2027-01-10', sourceUrl: 'https://www.ugc.gov.in/Scholarships/stu_Scholarship6' };
    expect(() => applyReviewedChange(SGC_SCHEME, patch, { ...meta, reviewer: 'a' })).toThrow(/different person/);
    expect(() => applyReviewedChange(SGC_SCHEME, patch, { ...meta, verifiedOn: '2027-02-30' })).toThrow(/real YYYY-MM-DD/);
    expect(() => applyReviewedChange(SGC_SCHEME, { name: 'x' }, meta)).toThrow(/cannot be changed/);
    const next = applyReviewedChange(SGC_SCHEME, patch, meta);
    expect(next.version).toBe(2);
    expect(next.guidelineIsCurrent).toBe(false);
    expect(next.history[0].before.guidelineIsCurrent).toBe(true);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(SGC_SCHEME);
    expect(f.officialPages).toHaveLength(7);
    expect(f.officialPages.slice(0, 6).every((u) => /^https:\/\/(scholarships|www\.ugc)\.gov\.in\//.test(u))).toBe(true);
  });
});

describe('journey wording', () => {
  it('names the National Scholarship Portal and the University Grants Commission, and never AICTE', () => {
    const open = guideSingleGirlChild(FRESH, { now: NOW });
    const renew = guideSingleGirlChild(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    for (const j of [open, renew]) {
      const text = `${j.disclaimer} ${j.nextSteps.join(' ')}`;
      expect(text).not.toMatch(/AICTE/);
    }
    expect(open.disclaimer).toMatch(/Only the National Scholarship Portal and the University Grants Commission can decide/);
    expect(open.nextSteps.join(' ')).toMatch(/Apply on the National Scholarship Portal/);
    expect(renew.nextSteps.join(' ')).toMatch(/Apply for Renewal on the National Scholarship Portal. Your institute verifies it/);
  });
});
