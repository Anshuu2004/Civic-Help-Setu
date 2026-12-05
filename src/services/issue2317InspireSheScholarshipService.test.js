import { describe, it, expect } from 'vitest';
import { INSPIRE_SHE_SCHEME, guideInspireShe, portalFallback } from './issue2317InspireSheScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange } from './aicteScholarshipJourneyCore.js';

const NOW = new Date('2026-12-05T10:00:00+05:30');
const FRESH = {
  stage: 'applying', route: 'class-xii-top-1-percent', courseInListedScience: true, distanceMode: false, ageInRange: true,
  enrolledInYearOfClassXII: true, noOtherScholarship: true,
};
const CONTINUING = {
  stage: 'continuing', yearOfStudy: 2, courseInListedScience: true, distanceMode: false, noOtherScholarship: true,
  passedFirstAttemptWithMinimum: true, noDisallowedChange: true, movingToMsc: false, reportsSubmittedOnTime: true,
};
const status = (j, id) => j.criteria.find((c) => c.id === id)?.status;
const ids = (j) => j.documents.map((d) => d.id);

describe('INSPIRE-SHE record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    const official = /https:\/\/(www\.)?(online-inspire|dst)\.gov\.in\//;
    for (const c of INSPIRE_SHE_SCHEME.criteria) expect(c.source).toMatch(official);
    for (const route of Object.values(INSPIRE_SHE_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(official);
    for (const s of INSPIRE_SHE_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/(www\.)?(online-inspire|dst)\.gov\.in\//);
  });

  it('names the Department of Science and Technology and its own portal, not the National Scholarship Portal', () => {
    expect(INSPIRE_SHE_SCHEME.administeredBy).toMatch(/Department of Science and Technology/);
    expect(INSPIRE_SHE_SCHEME.portal).toMatch(/Not the National Scholarship Portal/);
    expect(JSON.stringify(INSPIRE_SHE_SCHEME.sources)).not.toMatch(/scholarships\.gov\.in/);
  });

  it('marks the old application instructions as not used for any rule', () => {
    const old = INSPIRE_SHE_SCHEME.sources.find((s) => /2013/.test(s.label));
    expect(old).toBeTruthy();
    for (const c of INSPIRE_SHE_SCHEME.criteria) expect(c.source).not.toContain(old.url);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(INSPIRE_SHE_SCHEME)).toBe(true);
    expect(Object.isFrozen(INSPIRE_SHE_SCHEME.cycle)).toBe(true);
  });
});

describe('a new applicant', () => {
  it('finds no blocker for each eligible route and never promises an award', () => {
    for (const route of ['class-xii-top-1-percent', 'jee-or-neet-rank', 'kvpy-selected', 'ntse-jbnsts-or-olympiad']) {
      const j = guideInspireShe({ ...FRESH, route }, { now: NOW });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
      expect(j.mode).toBe('fresh');
    }
  });

  it('is blocked outside the routes, outside the listed subjects, in distance mode, out of the age group, a year late, or on another scholarship', () => {
    const cases = [
      ['eligible-route', { route: 'none' }],
      ['listed-science-course', { courseInListedScience: false }],
      ['regular-mode', { distanceMode: true }],
      ['age-17-to-22', { ageInRange: false }],
      ['same-year-as-class-xii', { enrolledInYearOfClassXII: false }],
      ['no-other-scholarship', { noOtherScholarship: false }],
    ];
    for (const [id, change] of cases) {
      const j = guideInspireShe({ ...FRESH, ...change }, { now: NOW });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('keeps an unrecognised route and missing answers unknown', () => {
    expect(status(guideInspireShe({ stage: 'applying', route: 'something else' }, { now: NOW }), 'eligible-route')).toBe(CRITERION_STATUS.UNKNOWN);
    const j = guideInspireShe({ stage: 'applying' }, { now: NOW });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
  });

  it('does not ask the continuation conditions of a new applicant', () => {
    const list = guideInspireShe(FRESH, { now: NOW }).criteria.map((c) => c.id);
    expect(list).not.toContain('passed-first-attempt-with-minimum');
    expect(list).not.toContain('reports-on-time');
  });

  it('lists the documents of the FAQ, and adds the rank certificate only for a rank or award route', () => {
    expect(ids(guideInspireShe(FRESH, { now: NOW }))).toEqual(['class-xii-marksheet', 'class-x-marksheet', 'endorsement-certificate', 'eligibility-note']);
    for (const route of ['jee-or-neet-rank', 'kvpy-selected', 'ntse-jbnsts-or-olympiad']) {
      expect(ids(guideInspireShe({ ...FRESH, route }, { now: NOW }))).toEqual(['class-xii-marksheet', 'class-x-marksheet', 'endorsement-certificate', 'eligibility-note', 'rank-certificate']);
    }
    expect(ids(guideInspireShe({ stage: 'applying' }, { now: NOW }))).toHaveLength(4);
  });

  it('marks the eligibility note as not mandatory', () => {
    const note = guideInspireShe(FRESH, { now: NOW }).documents.find((d) => d.id === 'eligibility-note');
    expect(note.label).toMatch(/not mandatory/);
  });
});

describe('yearly continuation', () => {
  it('asks only the continuation conditions and finds no blocker when they are met', () => {
    const j = guideInspireShe(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.criteria.map((c) => c.id)).not.toContain('eligible-route');
  });

  it('blocks continuation after a failed or low-scoring year, a disallowed change, late reports, or a break before the M.Sc.', () => {
    expect(status(guideInspireShe({ ...CONTINUING, passedFirstAttemptWithMinimum: false }, { now: NOW }), 'passed-first-attempt-with-minimum')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, noDisallowedChange: false }, { now: NOW }), 'allowed-change-only')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, reportsSubmittedOnTime: false }, { now: NOW }), 'reports-on-time')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, movingToMsc: true, noBreakBeforeMsc: false }, { now: NOW }), 'no-break-before-msc')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, movingToMsc: true, noBreakBeforeMsc: true }, { now: NOW }), 'no-break-before-msc')).toBe(CRITERION_STATUS.MET);
    expect(status(guideInspireShe({ ...CONTINUING, movingToMsc: true }, { now: NOW }), 'no-break-before-msc')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('allows a tenure of five years at most', () => {
    expect(status(guideInspireShe({ ...CONTINUING, yearOfStudy: 5 }, { now: NOW }), 'within-tenure')).toBe(CRITERION_STATUS.MET);
    expect(status(guideInspireShe({ ...CONTINUING, yearOfStudy: 6 }, { now: NOW }), 'within-tenure')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, yearOfStudy: 0 }, { now: NOW }), 'within-tenure')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideInspireShe({ ...CONTINUING, yearOfStudy: 'two' }, { now: NOW }), 'within-tenure')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('uses the renewal documents for a renewal', () => {
    const j = guideInspireShe(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(ids(j)).toEqual(['performance-report', 'yearly-marksheet', 'msc-enrolment-form', 'mentorship-report']);
    expect(j.documents[0].label).toMatch(/states whether the scholarship should be continued/);
  });

  it('says that continuation is a report upload on the INSPIRE portal, not a National Scholarship Portal renewal', () => {
    const j = guideInspireShe(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.nextSteps.join(' ')).not.toMatch(/National Scholarship Portal/);
    expect(j.disclaimer).toMatch(/Department of Science and Technology on the INSPIRE portal/);
    expect(j.disclaimer).not.toMatch(/AICTE/);
  });

  it('warns when a renewal is reported for a student who holds no earlier award', () => {
    const j = guideInspireShe(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/only for a student who already holds the scholarship/);
  });
});

describe('award', () => {
  it('splits the yearly value into the scholarship and the mentorship grant and counts the years left', () => {
    const a = guideInspireShe({ yearOfStudy: 2 }).award;
    expect(a.amountPerYearRupees).toBe(80000);
    expect(a.components.map((c) => c.amountPerYearRupees)).toEqual([60000, 20000]);
    expect(a.components.reduce((n, c) => n + c.amountPerYearRupees, 0)).toBe(a.amountPerYearRupees);
    expect([1, 2, 3, 4, 5].map((y) => guideInspireShe({ yearOfStudy: y }).award.maxYears)).toEqual([5, 4, 3, 2, 1]);
    expect(guideInspireShe({ yearOfStudy: 6 }).award.maxYears).toBeNull();
    expect(guideInspireShe({ yearOfStudy: 0 }).award.maxYears).toBeNull();
    expect(guideInspireShe({}).award.maxYears).toBeNull();
  });
});

describe('cycle', () => {
  const cycle = (iso) => guideInspireShe(FRESH, { now: new Date(iso) }).cycle;

  it('is not yet open before 7 November 2026', () => {
    expect(cycle('2026-11-06T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
  });

  it('is open on 2026-12-05 and through the end of 7 December 2026', () => {
    expect(cycle('2026-11-07T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(cycle('2026-12-05T10:00:00+05:30')).toMatchObject({ phase: CYCLE_PHASES.STUDENT_APPLICATION_OPEN, daysLeft: 2 });
    expect(cycle('2026-12-07T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('is closed from 8 December 2026 and has no other windows, because none were published', () => {
    const c = cycle('2026-12-08T00:01:00+05:30');
    expect(c.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(c.windows).toEqual({ student: false, defect: false, institute: false, officer: false });
    expect(INSPIRE_SHE_SCHEME.cycle.defectCorrectionUntil).toBeNull();
  });

  it('names where the cycle dates were read', () => {
    expect(guideInspireShe(FRESH, { now: NOW }).scheme.cycleLabel).toMatch(/on online-inspire\.gov\.in on 2026-12-05/);
  });
});

describe('privacy, warnings and maintenance', () => {
  it('removes identifiers, bank, caste and contact details and does not keep them', () => {
    const j = guideInspireShe({ ...FRESH, aadhaarNumber: '123412341234', bankAccount: '9988776655', category: 'x', dateOfBirth: '2008-01-01', emailAddress: 'a@b.in' }, { now: NOW });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'bankAccount', 'category', 'dateOfBirth', 'emailAddress']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655|2008-01-01/);
  });

  it('states the number of awards, that selection is not guaranteed, and the portal that is used', () => {
    const w = guideInspireShe(FRESH, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/12,000 scholarships/);
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/not applied for on the National Scholarship Portal/);
  });

  it('flags the notice that was seen but not read and the disagreement between the FAQ and the guideline', () => {
    const w = guideInspireShe(FRESH, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/Legacy Batches 2013/);
    expect(w).toMatch(/The notice itself was not read/);
    expect(w).toMatch(/differ on what happens after a failed year/);
  });

  it('warns once the record is older than 180 days', () => {
    const j = guideInspireShe(FRESH, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('applies a reviewed change with a second reviewer and keeps the old cycle in history', () => {
    const patch = { cycle: { ...INSPIRE_SHE_SCHEME.cycle, studentApplicationUntil: '2026-12-14' } };
    const meta = { author: 'a', reviewer: 'b', reason: 'portal extended the call', verifiedOn: '2026-12-08', sourceUrl: 'https://online-inspire.gov.in/' };
    expect(() => applyReviewedChange(INSPIRE_SHE_SCHEME, patch, { ...meta, reviewer: 'A' })).toThrow(/different person/);
    const next = applyReviewedChange(INSPIRE_SHE_SCHEME, patch, meta);
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle.studentApplicationUntil).toBe('2026-12-07');
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(INSPIRE_SHE_SCHEME);
    expect(f.officialPages).toHaveLength(5);
    expect(f.officialPages.every((u) => /^https:\/\/(www\.)?(online-inspire|dst)\.gov\.in\//.test(u))).toBe(true);
  });
});

describe('journey wording', () => {
  it('names the INSPIRE portal and the Department of Science and Technology, and never the National Scholarship Portal or AICTE', () => {
    const open = guideInspireShe(FRESH, { now: NOW });
    const renew = guideInspireShe(CONTINUING, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    for (const j of [open, renew, guideInspireShe(FRESH, { now: new Date('2026-12-09T10:00:00+05:30') })]) {
      const text = `${j.disclaimer} ${j.nextSteps.join(' ')}`;
      expect(text).not.toMatch(/AICTE|National Scholarship Portal/);
    }
    expect(open.disclaimer).toMatch(/Only the Department of Science and Technology on the INSPIRE portal can decide/);
    expect(open.nextSteps.join(' ')).toMatch(/Apply on the INSPIRE portal/);
    expect(renew.nextSteps.join(' ')).toMatch(/Continuation is not a yearly application/);
  });
});
