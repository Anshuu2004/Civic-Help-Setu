import { describe, it, expect } from 'vitest';
import { TOP_CLASS_SC_SCHEME, guideTopClassSc, portalFallback, printableChecklist } from './issue2312TopClassScScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, guideJourney } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = { inCoveredGroup: true, incomeWithinLimit: true, instituteNotified: true, fullTimeCourse: true, applyingAs: 'fresh', yearOfStudy: 1, withinSiblingLimit: true, noOtherScholarship: true };
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const run = (profile, opts = {}) => guideTopClassSc(profile, { now: OPEN_DAY, ...opts });

describe('Top Class SC record', () => {
  it('points every rule, document and source at an official https scholarships.gov.in page', () => {
    for (const c of TOP_CLASS_SC_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(TOP_CLASS_SC_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of TOP_CLASS_SC_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/scholarships\.gov\.in\//);
  });

  it('is frozen and says which guideline it uses and when it was checked', () => {
    expect(Object.isFrozen(TOP_CLASS_SC_SCHEME)).toBe(true);
    expect(TOP_CLASS_SC_SCHEME.guidelineVersion).toMatch(/applicable from 2025-26/);
    expect(TOP_CLASS_SC_SCHEME.guidelineIsCurrent).toBe(true);
    expect(TOP_CLASS_SC_SCHEME.lastVerifiedOn).toBe('2026-12-05');
    expect(TOP_CLASS_SC_SCHEME.sources.every((s) => s.readOn === '2026-12-05')).toBe(true);
  });

  it('records the earlier scheme it replaced', () => {
    expect(TOP_CLASS_SC_SCHEME.supersedes[0].note).toMatch(/continue to be assisted till the course ends/);
  });
});

describe('guideTopClassSc: conditions', () => {
  it('finds no blocker for a first-year student who meets every condition, and never guarantees', () => {
    const j = run(ELIGIBLE);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.mode).toBe('fresh');
  });

  it('is blocked for each condition that is not met', () => {
    expect(status(run({ ...ELIGIBLE, inCoveredGroup: false }), 'covered-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, incomeWithinLimit: false }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, instituteNotified: false }), 'notified-institution-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, fullTimeCourse: false }), 'notified-institution-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, withinSiblingLimit: false }), 'siblings-limit')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, noOtherScholarship: false }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
    expect(run({ ...ELIGIBLE, incomeWithinLimit: false }).overall).toBe(OVERALL.BLOCKED);
  });

  it('allows a fresh award only in the first year', () => {
    for (const y of [2, 3, 4]) expect(status(run({ ...ELIGIBLE, yearOfStudy: y }), 'fresh-first-year')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ ...ELIGIBLE, yearOfStudy: 1 }), 'fresh-first-year')).toBe(CRITERION_STATUS.MET);
  });

  it('lets a renewal student in a later year pass the first-year rule', () => {
    const j = run({ ...ELIGIBLE, applyingAs: 'renewal', yearOfStudy: 3 }, { application: { isRenewal: true, hasPriorAward: true } });
    expect(status(j, 'fresh-first-year')).toBe(CRITERION_STATUS.MET);
    expect(j.mode).toBe('renewal');
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
  });

  it('keeps unanswered conditions unknown and never turns them into a pass', () => {
    const j = run({});
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(run({ instituteNotified: true }), 'notified-institution-course')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run({ applyingAs: 'fresh' }), 'fresh-first-year')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run({ applyingAs: 'fresh', yearOfStudy: 'one' }), 'fresh-first-year')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run({ incomeWithinLimit: 'yes' }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('asks only yes/no questions about the group and says why the course is unknown', () => {
    const j = run({});
    const group = j.criteria.find((c) => c.id === 'covered-group');
    expect(group.note).toMatch(/does not ask which group/);
    expect(j.criteria.find((c) => c.id === 'notified-institution-course').note).toMatch(/2025-26/);
  });
});

describe('guideTopClassSc: documents and award', () => {
  it('lists the documents a fresh applicant has to have, with who issues the income certificate', () => {
    const docs = run(ELIGIBLE).documents;
    expect(docs.map((d) => d.id)).toEqual(['sc-certificate', 'income-certificate', 'admission-details', 'sibling-affidavit']);
    expect(docs.find((d) => d.id === 'income-certificate').label).toMatch(/Tehsildar/);
    expect(docs.find((d) => d.id === 'income-certificate').issuedBy).toMatch(/employer/);
  });

  it('marks which documents the student already has', () => {
    const docs = run(ELIGIBLE, { haveDocuments: ['sc-certificate'] }).documents;
    expect(docs.find((d) => d.id === 'sc-certificate').ready).toBe(true);
    expect(docs.find((d) => d.id === 'income-certificate').ready).toBe(false);
  });

  it('does not invent documents for a renewal', () => {
    const docs = run(ELIGIBLE, { application: { isRenewal: true, hasPriorAward: true } }).documents;
    expect(docs).toHaveLength(1);
    expect(docs[0].label).toMatch(/lists no documents for renewal/);
  });

  it('states the benefit components with the amounts from the guideline', () => {
    const first = run({ yearOfStudy: 1 }).award;
    expect(first.academicAllowanceRupees).toBe(86000);
    expect(first.components[0].ceilingRupeesPerYear).toBe(200000);
    expect(first.components[0].ceilingAppliesTo).toBe('private sector institutions');
    expect(run({ yearOfStudy: 2 }).award.academicAllowanceRupees).toBe(41000);
    expect(run({ yearOfStudy: 4 }).award.academicAllowanceRupees).toBe(41000);
  });

  it('leaves the allowance unknown when the year is missing or not a whole number, and invents no duration', () => {
    for (const p of [{}, { yearOfStudy: 0 }, { yearOfStudy: 'two' }, { yearOfStudy: 1.5 }]) {
      const a = run(p).award;
      expect(a.academicAllowanceRupees).toBeNull();
      expect(a.maxYears).toBeNull();
    }
  });
});

describe('guideTopClassSc: cycle', () => {
  it('is open on 2026-12-05 and on the last day, which runs to the end of the day in India', () => {
    expect(run(ELIGIBLE).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(guideTopClassSc(ELIGIBLE, { now: new Date('2026-12-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('moves to correction and verification once student applications close', () => {
    const jan = guideTopClassSc(ELIGIBLE, { now: new Date('2027-01-01T00:00:00+05:30') }).cycle;
    expect(jan.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(jan.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(guideTopClassSc(ELIGIBLE, { now: new Date('2027-01-16T09:00:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
  });

  it('shows the cycle as closed after the last date and never as open again', () => {
    for (const d of ['2027-02-01T00:00:00+05:30', '2027-06-01T10:00:00+05:30']) {
      const c = guideTopClassSc(ELIGIBLE, { now: new Date(d) }).cycle;
      expect(c.phase).toBe(CYCLE_PHASES.CLOSED);
      expect(c.windows.student).toBe(false);
    }
  });

  it('is not yet open before 2026-06-01', () => {
    expect(guideTopClassSc(ELIGIBLE, { now: new Date('2026-05-31T23:59:00+05:30') }).cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
  });

  it('shows not announced when a record has no dates', () => {
    const next = applyReviewedChange(TOP_CLASS_SC_SCHEME, { cycle: { label: 'Academic Year 2027-28', opensOn: null } }, { author: 'a', reviewer: 'b', reason: 'dates not yet published', verifiedOn: '2026-12-06', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' });
    const j = guideJourney(next, ELIGIBLE, { now: OPEN_DAY });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(j.nextSteps.join(' ')).toMatch(/No application dates are published/);
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle.opensOn).toBe('2026-06-01');
    expect(TOP_CLASS_SC_SCHEME.cycle.opensOn).toBe('2026-06-01');
  });
});

describe('guideTopClassSc: privacy, warnings and fallback', () => {
  it('removes identifiers and sensitive answers and never repeats them', () => {
    const j = run({ ...ELIGIBLE, aadhaarNumber: '123412341234', casteCategory: 'x', bankAccount: '99887766', mobile: '9999999999' });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'casteCategory', 'bankAccount', 'mobile']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|99887766|9999999999/);
  });

  it('tells the student that Aadhaar and an Aadhaar-seeded account are needed on the portal, but does not ask for them', () => {
    expect(run(ELIGIBLE).warnings.join(' ')).toMatch(/Aadhaar-seeded bank account mandatory for payment by DBT/);
  });

  it('warns that slots limit the awards, that girls have 30%, and that the institute list is for 2025-26', () => {
    const w = run(ELIGIBLE).warnings.join(' ');
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/Thirty percent/);
    expect(w).toMatch(/for 2025-26/);
  });

  it('warns about a stale record', () => {
    const j = guideTopClassSc(ELIGIBLE, { now: new Date('2027-09-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    const text = printableChecklist(run(ELIGIBLE));
    expect(text).toMatch(/Top Class Education scheme for SC students/);
    expect(text).toMatch(/scholarships\.gov\.in/);
    expect(portalFallback(TOP_CLASS_SC_SCHEME).officialPages).toHaveLength(3);
  });
});

describe('guideTopClassSc: wording', () => {
  it('names the right portal and authority, not AICTE', () => {
    const open = run(ELIGIBLE);
    expect(open.disclaimer).toMatch(/Only the Ministry of Social Justice and Empowerment/);
    expect(open.disclaimer).not.toMatch(/AICTE/);
    const text = [open.disclaimer, ...open.nextSteps].join(' ');
    expect(text).toMatch(/National Scholarship Portal/);
    expect(text).not.toMatch(/AICTE/);
    const renewal = run({ ...ELIGIBLE, applyingAs: 'renewal', yearOfStudy: 2 }, { application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.nextSteps.join(' ')).toMatch(/Verification by your institution confirms/);
    expect(renewal.nextSteps.join(' ')).not.toMatch(/bonafide/);
  });
});
