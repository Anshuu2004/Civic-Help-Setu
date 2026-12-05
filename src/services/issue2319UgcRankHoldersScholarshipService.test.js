import { describe, it, expect } from 'vitest';
import { URH_SCHEME, guideRankHolders, portalFallback } from './issue2319UgcRankHoldersScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange } from './aicteScholarshipJourneyCore.js';

const NOW = new Date('2026-12-05T10:00:00+05:30');
const OFFICIAL = /^https:\/\/(scholarships|www\.ugc)\.gov\.in\//;
const FRESH = {
  stage: 'applying', route: 'new-applicant', ugFromRecognisedInstitution: true, firstPgDegree: true, admittedFirstYearRegularFullTime: true,
  ageBelow30AtAdmission: true, pgProgrammeSpecifiedByUgc: true, institutionEligible: true, yearOfStudy: 1,
};
const CONTINUING = {
  stage: 'continuing', route: 'new-applicant', yearOfStudy: 2, institutionEligible: true, completedFirstYearAndPromoted: true,
  sameCourseAndInstitution: true, attendanceAndConductOk: true, renewalAppliedOnNsp: true,
};
const status = (j, id) => j.criteria.find((c) => c.id === id)?.status;

describe('rank holders record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of URH_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|www\.ugc)\.gov\.in\//);
    for (const route of Object.values(URH_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/(scholarships|www\.ugc)\.gov\.in\//);
    for (const r of URH_SCHEME.legacyRules) expect(r.source).toMatch(/https:\/\/(scholarships|www\.ugc)\.gov\.in\//);
    for (const s of URH_SCHEME.sources) {
      expect(s.url).toMatch(OFFICIAL);
      expect(s.readOn).toBe('2026-12-05');
    }
  });

  it('records that the scheme was merged into NSPG and is not listed on its own, instead of describing it as running', () => {
    expect(URH_SCHEME.status).toBe('merged');
    expect(URH_SCHEME.statusNote).toMatch(/merges four UGC schemes/);
    expect(URH_SCHEME.statusNote).toMatch(/has no rank condition/);
    const j = guideRankHolders(FRESH, { now: NOW });
    expect(j.status).toBe('merged');
    expect(j.legacyRules).toHaveLength(4);
    expect(j.disclaimer).toMatch(/University Grants Commission/);
    expect(j.disclaimer).not.toMatch(/AICTE/);
  });

  it('keeps the old rank rules out of the current conditions', () => {
    const current = URH_SCHEME.criteria.map((c) => c.label).join(' ');
    expect(current).not.toMatch(/first and second rank|100 students|25 students|60% marks at undergraduate/i);
    const legacy = URH_SCHEME.legacyRules.map((r) => r.label).join(' ');
    expect(legacy).toMatch(/first and second rank holders/);
    expect(legacy).toMatch(/at least 100 students/);
    expect(legacy).toMatch(/at least 25 appeared/);
    expect(legacy).toMatch(/Rs\. 2,000 a month/);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(URH_SCHEME)).toBe(true);
    expect(Object.isFrozen(URH_SCHEME.legacyRules)).toBe(true);
  });
});

describe('a new applicant', () => {
  it('finds no blocker when every condition is met, and never promises an award', () => {
    const j = guideRankHolders(FRESH, { now: NOW });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.mode).toBe('fresh');
    expect(j.criteria.map((c) => c.id)).not.toContain('first-year-marks-60-old-scheme');
  });

  it('does not ask for a rank, a rank certificate or the marks', () => {
    const j = guideRankHolders(FRESH, { now: NOW });
    expect(j.criteria.map((c) => c.id).join(' ')).not.toMatch(/rank/);
    expect(j.documents.map((d) => d.id).join(' ')).not.toMatch(/rank/);
  });

  it('is blocked when a condition is not met', () => {
    const cases = [
      ['recognised-ug-degree', { ugFromRecognisedInstitution: false }],
      ['first-pg-degree', { firstPgDegree: false }],
      ['first-year-regular-full-time', { admittedFirstYearRegularFullTime: false }],
      ['age-below-30', { ageBelow30AtAdmission: false }],
      ['recognised-pg-programme', { pgProgrammeSpecifiedByUgc: false }],
      ['eligible-institution', { institutionEligible: false }],
    ];
    for (const [id, change] of cases) {
      const j = guideRankHolders({ ...FRESH, ...change }, { now: NOW });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('explains the age borderline and the institution borderline', () => {
    const note = (id, change) => guideRankHolders({ ...FRESH, ...change }, { now: NOW }).criteria.find((c) => c.id === id).note;
    expect(note('age-below-30', { ageBelow30AtAdmission: false })).toMatch(/exactly 30/);
    expect(note('eligible-institution', { institutionEligible: undefined })).toMatch(/NAAC/);
  });

  it('keeps unanswered conditions unknown instead of guessing', () => {
    const j = guideRankHolders({ stage: 'applying' }, { now: NOW });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
  });

  it('lists the documents the institute verifies, and none for the portal upload', () => {
    const j = guideRankHolders(FRESH, { now: NOW });
    expect(j.documents.map((d) => d.id)).toEqual(['ug-qualification-and-marks', 'admission-proof', 'category-certificate']);
    expect(j.warnings.join(' ')).toMatch(/Students do not upload certificates on the portal/);
  });
});

describe('earlier awardees of the old scheme', () => {
  it('asks the old 60% first-year condition only of an earlier awardee', () => {
    const own = { ...CONTINUING, route: 'earlier-awardee', firstYearMastersAtLeast60: true };
    const j = guideRankHolders(own, { now: NOW });
    expect(j.criteria.map((c) => c.id)).toContain('first-year-marks-60-old-scheme');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(status(guideRankHolders({ ...own, firstYearMastersAtLeast60: false }, { now: NOW }), 'first-year-marks-60-old-scheme')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideRankHolders({ ...own, firstYearMastersAtLeast60: undefined }, { now: NOW }), 'first-year-marks-60-old-scheme')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(guideRankHolders(CONTINUING, { now: NOW }).criteria.map((c) => c.id)).not.toContain('first-year-marks-60-old-scheme');
  });

  it('gives them the old rate and no invented documents', () => {
    const j = guideRankHolders({ route: 'earlier-awardee', yearOfStudy: 2 }, { now: NOW });
    expect(j.award.amountPerYearRupees).toBe(37200);
    expect(j.award.note).toMatch(/Check the rate in your award letter/);
    expect(j.documents.map((d) => d.id)).toEqual(['legacy-progress-report']);
  });
});

describe('renewal and continuation', () => {
  it('finds no blocker when the conditions are met and uses the renewal document and wording', () => {
    const j = guideRankHolders(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.documents.map((d) => d.id)).toEqual(['institute-renewal-certificate']);
    expect(j.nextSteps.join(' ')).toMatch(/Apply for Renewal on the National Scholarship Portal/);
  });

  it('blocks continuation without promotion, after a change of course or institution, without attendance, or without the renewal application', () => {
    const cases = [
      ['promoted-after-first-year', { completedFirstYearAndPromoted: false }],
      ['same-course-and-institution', { sameCourseAndInstitution: false }],
      ['attendance-and-conduct', { attendanceAndConductOk: false }],
      ['renewal-applied', { renewalAppliedOnNsp: false }],
    ];
    for (const [id, change] of cases) expect(status(guideRankHolders({ ...CONTINUING, ...change }, { now: NOW }), id)).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('warns when a renewal is reported for a student who holds no earlier award', () => {
    const j = guideRankHolders(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/only for a student who already holds the scholarship/);
  });
});

describe('award', () => {
  it('gives the NSPG amount for a new applicant and counts the years left of two', () => {
    expect(guideRankHolders({}).award.amountPerYearRupees).toBe(150000);
    expect([1, 2].map((y) => guideRankHolders({ yearOfStudy: y }).award.maxYears)).toEqual([2, 1]);
    expect(guideRankHolders({ yearOfStudy: 3 }).award.maxYears).toBeNull();
    expect(guideRankHolders({ yearOfStudy: 0 }).award.maxYears).toBeNull();
    expect(guideRankHolders({ yearOfStudy: 'one' }).award.maxYears).toBeNull();
  });
});

describe('cycle (the NSPG cycle, read from the portal listing)', () => {
  const phase = (iso) => guideRankHolders(FRESH, { now: new Date(iso) }).cycle;

  it('is not yet open before 16 September 2026 and open until the end of 31 December 2026', () => {
    expect(phase('2026-09-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-09-16T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-05T10:00:00+05:30')).toMatchObject({ phase: CYCLE_PHASES.STUDENT_APPLICATION_OPEN, daysLeft: 26 });
    expect(phase('2026-12-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('moves to correction and verification, then closes after 31 January 2027', () => {
    expect(phase('2027-01-01T00:01:00+05:30').phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(phase('2027-01-15T23:59:00+05:30').windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(phase('2027-01-16T10:00:00+05:30').phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    const closed = phase('2027-02-01T00:01:00+05:30');
    expect(closed.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
  });

  it('says the dates are those of the merged scheme', () => {
    expect(guideRankHolders(FRESH, { now: NOW }).scheme.cycleLabel).toMatch(/National Scholarship for Post Graduate Studies/);
  });
});

describe('privacy, warnings and maintenance', () => {
  it('removes identifiers, bank, category and contact details and does not keep them', () => {
    const j = guideRankHolders({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', casteCategory: 'x', rankCertificateScan: 'y', emailAddress: 'a@b.in' }, { now: NOW });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'casteCategory', 'rankCertificateScan', 'emailAddress']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655|a@b\.in/);
  });

  it('states that rank is not a current condition, that selection is not guaranteed, and the one-scholarship rule', () => {
    const w = guideRankHolders(FRESH, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/no rank condition/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/Do not rely on them for 2026-27/);
    expect(w).toMatch(/only one scholarship at a time/);
    expect(w).toMatch(/names no separate grievance route/);
    expect(w).toMatch(/was not opened/);
  });

  it('warns once the record is older than 180 days', () => {
    const j = guideRankHolders(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('applies a reviewed change with a second reviewer, an official source and a real date', () => {
    const patch = { cycle: { ...URH_SCHEME.cycle, studentApplicationUntil: '2027-01-10' } };
    const meta = { author: 'a', reviewer: 'b', reason: 'portal extended the date', verifiedOn: '2026-12-28', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' };
    expect(() => applyReviewedChange(URH_SCHEME, patch, { ...meta, reviewer: ' a ' })).toThrow(/different person/);
    expect(() => applyReviewedChange(URH_SCHEME, patch, { ...meta, sourceUrl: 'http://scholarships.gov.in' })).toThrow(/official source/);
    expect(() => applyReviewedChange(URH_SCHEME, { cycle: { studentApplicationUntil: '2027-13-01' } }, meta)).toThrow(RangeError);
    const next = applyReviewedChange(URH_SCHEME, patch, meta);
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle.studentApplicationUntil).toBe('2026-12-31');
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(URH_SCHEME);
    expect(f.officialPages).toHaveLength(7);
    expect(f.officialPages.every((u) => OFFICIAL.test(u))).toBe(true);
  });
});

describe('journey wording', () => {
  it('names the National Scholarship Portal and the University Grants Commission, and never AICTE', () => {
    const open = guideRankHolders(FRESH, { now: NOW });
    const renew = guideRankHolders(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    for (const j of [open, renew]) {
      const text = `${j.disclaimer} ${j.nextSteps.join(' ')}`;
      expect(text).not.toMatch(/AICTE/);
    }
    expect(open.disclaimer).toMatch(/Only the National Scholarship Portal and the University Grants Commission can decide/);
    expect(open.nextSteps.join(' ')).toMatch(/Apply on the National Scholarship Portal/);
    expect(renew.nextSteps.join(' ')).toMatch(/Apply for Renewal on the National Scholarship Portal. Your institute verifies it/);
  });
});
