import { describe, it, expect } from 'vitest';
import {
  MINORITY_SCHEME, LEGACY_MINORITY_SCHEMES, LISTED_MINORITY_SCHEMES,
  guideMinority, explainMinorityScholarships, legacyFor, portalFallback, printableChecklist,
} from './issue2310MinorityScholarshipService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, guideJourney } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const OFFICIAL = /https:\/\/([a-z0-9-]+\.)*(gov|nic|sansad)\.in\//;
const run = (profile, opts = {}) => guideMinority(profile, { now: TODAY, ...opts });
const status = (j, id) => j.criteria.find((c) => c.id === id).status;

describe('minority record', () => {
  it('points every rule, document, legacy entry and source at an official https page', () => {
    for (const c of MINORITY_SCHEME.criteria) expect(c.source).toMatch(OFFICIAL);
    for (const route of Object.values(MINORITY_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(OFFICIAL);
    for (const s of MINORITY_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/([a-z0-9-]+\.)*(gov|nic|sansad)\.in\//);
    for (const l of LEGACY_MINORITY_SCHEMES) {
      expect(l.sources.length).toBeGreaterThan(0);
      for (const s of l.sources) expect(s.url).toMatch(/^https:\/\//);
    }
  });

  it('says its guideline is not current, has no cycle, and lists the one page it could not open', () => {
    expect(MINORITY_SCHEME.guidelineIsCurrent).toBe(false);
    expect(MINORITY_SCHEME.guidelineVersion).toMatch(/old/);
    expect(MINORITY_SCHEME.cycle).toBeNull();
    expect(MINORITY_SCHEME.sources.filter((s) => s.readOn === null)).toHaveLength(1);
    expect(Object.isFrozen(MINORITY_SCHEME)).toBe(true);
  });
});

describe('what closed and what replaced it', () => {
  it('records the discontinued schemes with the year, the reason and the sources', () => {
    const byId = Object.fromEntries(LEGACY_MINORITY_SCHEMES.map((l) => [l.id, l]));
    expect(byId['pre-matric-class-1-8'].status).toBe('discontinued');
    expect(byId['pre-matric-class-1-8'].effectiveFrom).toBe('2022-23');
    expect(byId['pre-matric-class-1-8'].reason).toMatch(/Right to Education Act, 2009/);
    expect(byId['maulana-azad-national-fellowship'].status).toBe('discontinued');
    expect(byId['maulana-azad-national-fellowship'].effectiveFrom).toBe('2022-23');
    expect(byId['maulana-azad-national-fellowship'].whatChanged).toMatch(/continue to receive the fellowship till the end of their tenure/);
  });

  it('names as replacements only what the official pages name, and invents none for classes I to VIII', () => {
    const manf = LEGACY_MINORITY_SCHEMES.find((l) => l.id === 'maulana-azad-national-fellowship');
    expect(manf.replacedBy).toHaveLength(3);
    expect(manf.replacedBy.join(' ')).toMatch(/UGC and CSIR/);
    expect(manf.replacedBy.join(' ')).toMatch(/Ministry of Tribal Affairs/);
    const pre = LEGACY_MINORITY_SCHEMES.find((l) => l.id === 'pre-matric-class-1-8');
    expect(pre.replacedBy).toEqual([]);
    expect(pre.replacementNote).toMatch(/name no successor scheme/);
  });

  it('records the narrowing of Merit-cum-Means and the move of technical courses to Post-Matric, without an invented year', () => {
    const l = LEGACY_MINORITY_SCHEMES.find((x) => x.id === 'technical-courses-moved-to-post-matric');
    expect(l.status).toBe('restructured');
    expect(l.effectiveFrom).toBeNull();
    expect(l.replacedBy[0]).toMatch(/Post-Matric/);
  });

  it('keeps the schemes that are still only listed apart from the closed ones, with their status unconfirmed', () => {
    expect(LISTED_MINORITY_SCHEMES.map((s) => s.route)).toEqual(['class-9-10', 'post-matric', 'merit-cum-means']);
    for (const s of LISTED_MINORITY_SCHEMES) expect(s.status).toMatch(/not confirmed/);
    const e = explainMinorityScholarships();
    expect(e.asOf).toBe('2026-12-05');
    expect(e.legacy).toBe(LEGACY_MINORITY_SCHEMES);
    expect(e.caveat).toMatch(/not found/);
  });

  it('looks up a discontinued route and returns nothing for routes that are still listed', () => {
    expect(legacyFor('class-1-8').id).toBe('pre-matric-class-1-8');
    expect(legacyFor('manf-fellowship').id).toBe('maulana-azad-national-fellowship');
    expect(legacyFor('post-matric')).toBeNull();
    expect(legacyFor('merit-cum-means')).toBeNull();
    expect(legacyFor(undefined)).toBeNull();
  });
});

describe('guideMinority', () => {
  it('blocks classes I to VIII and the fellowship, and attaches what the sources say changed', () => {
    const a = run({ route: 'class-1-8', inNotifiedCommunity: true });
    expect(status(a, 'stage-still-covered')).toBe(CRITERION_STATUS.NOT_MET);
    expect(a.overall).toBe(OVERALL.BLOCKED);
    expect(a.legacy.id).toBe('pre-matric-class-1-8');
    const b = run({ route: 'manf-fellowship' });
    expect(status(b, 'stage-still-covered')).toBe(CRITERION_STATUS.NOT_MET);
    expect(b.legacy.replacedBy.length).toBe(3);
  });

  it('treats classes IX and X, post-matric and Merit-cum-Means as still listed', () => {
    for (const route of ['class-9-10', 'post-matric', 'merit-cum-means']) expect(status(run({ route }), 'stage-still-covered')).toBe(CRITERION_STATUS.MET);
    expect(run({ route: 'post-matric' }).legacy).toBeNull();
  });

  it('keeps an unrecognised or missing stage unknown', () => {
    expect(status(run({}), 'stage-still-covered')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run({ route: 'phd' }), 'stage-still-covered')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('blocks a student outside the notified communities, asked only as yes or no', () => {
    expect(status(run({ route: 'post-matric', inNotifiedCommunity: false }), 'notified-community')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ route: 'post-matric', inNotifiedCommunity: true }), 'notified-community')).toBe(CRITERION_STATUS.MET);
    expect(status(run({ route: 'post-matric', inNotifiedCommunity: 'yes' }), 'notified-community')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(run({}).criteria.find((c) => c.id === 'notified-community').note).toMatch(/does not ask which one/);
  });

  it('applies the listed-institution condition to Merit-cum-Means only', () => {
    expect(status(run({ route: 'merit-cum-means', institutionListed: false }), 'listed-institution')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(run({ route: 'merit-cum-means', institutionListed: true }), 'listed-institution')).toBe(CRITERION_STATUS.MET);
    expect(status(run({ route: 'merit-cum-means' }), 'listed-institution')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(run({ route: 'post-matric' }), 'listed-institution')).toBe(CRITERION_STATUS.MET);
    expect(status(run({}), 'listed-institution')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('never reports "no blocker found" because the income and marks rules are unconfirmed', () => {
    const j = run({ route: 'post-matric', inNotifiedCommunity: true, institutionListed: true, incomeWithinLimit: true, marksOk: true });
    expect(status(j, 'income-ceiling')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(j, 'marks-condition')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.guarantee).toBe(false);
    expect(j.criteria.find((c) => c.id === 'income-ceiling').note).toMatch(/No current guideline was read/);
  });

  it('shows no amounts and no documents it did not read', () => {
    const j = run({ route: 'post-matric' });
    expect(j.award.amountPerYearRupees).toBeNull();
    expect(j.award.components).toEqual([]);
    expect(j.documents).toHaveLength(1);
    expect(j.documents[0].label).toMatch(/No current document checklist was read/);
    expect(run({}, { application: { isRenewal: true, hasPriorAward: true } }).documents[0].label).toMatch(/No current renewal procedure was read/);
  });

  it('shows the cycle as not announced on any day, never open', () => {
    for (const d of ['2026-06-01T10:00:00+05:30', '2026-12-05T10:00:00+05:30', '2027-12-31T23:59:00+05:30']) {
      const c = guideMinority({ route: 'post-matric' }, { now: new Date(d) }).cycle;
      expect(c.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
      expect(c.windows.student).toBe(false);
    }
    expect(run({}).nextSteps.join(' ')).toMatch(/No application dates are published/);
  });

  it('can take dates later through a reviewed change, which then follow the usual phases', () => {
    const next = applyReviewedChange(
      MINORITY_SCHEME,
      { cycle: { label: 'Academic Year 2027-28', opensOn: '2027-07-01', studentApplicationUntil: '2027-09-30', defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null }, guidelineIsCurrent: true },
      { author: 'a', reviewer: 'b', reason: 'notice published', verifiedOn: '2027-07-02', sourceUrl: 'https://www.minorityaffairs.gov.in/' },
    );
    expect(next.version).toBe(2);
    expect(next.history[0].before.cycle).toBeNull();
    expect(MINORITY_SCHEME.cycle).toBeNull();
  });
});

describe('warnings, privacy and fallback', () => {
  it('warns that the 2026-27 portal listing shows no Ministry of Minority Affairs scheme and that the guidelines are old', () => {
    const w = run({ route: 'post-matric' }).warnings.join(' ');
    expect(w).toMatch(/shows no scheme of the Ministry of Minority Affairs/);
    expect(w).toMatch(/labelled "\(old\)"/);
    expect(w).toMatch(/New 15 Point Programme/);
    expect(w).toMatch(/Check the current guideline on the scheme page/);
  });

  it('removes sensitive answers and never repeats them', () => {
    const j = run({ route: 'post-matric', religion: 'x', aadhaarNumber: '123412341234', bankAccount: '99887766', disabilityType: 'y' });
    expect(j.redactedFields).toEqual(['religion', 'aadhaarNumber', 'bankAccount', 'disabilityType']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|99887766/);
  });

  it('warns when the record is stale', () => {
    const j = guideMinority({ route: 'post-matric' }, { now: new Date('2027-09-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback that points only at the official pages', () => {
    expect(printableChecklist(run({ route: 'post-matric' }))).toMatch(/minorityaffairs\.gov\.in/);
    const f = portalFallback(MINORITY_SCHEME);
    expect(f.officialPages).toHaveLength(MINORITY_SCHEME.sources.length);
    expect(f.steps.join(' ')).toMatch(/Do not pay an agent/);
  });
});

describe('journey wording', () => {
  it('names the Ministry as the decider and never tells a student to apply for a scheme not confirmed open', () => {
    const j = run({ route: 'post-matric' });
    expect(j.disclaimer).toMatch(/Only the Ministry of Minority Affairs/);
    expect([j.disclaimer, ...j.nextSteps].join(' ')).not.toMatch(/AICTE|National Scholarship Portal/);
  });

  it('keeps that wording even if a window were open, until a reviewed change says otherwise', () => {
    const open = { ...MINORITY_SCHEME, cycle: { label: 'test', opensOn: '2026-06-01', studentApplicationUntil: '2026-12-31', defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null } };
    const steps = guideJourney(open, { route: 'post-matric' }, { now: TODAY }).nextSteps.join(' ');
    expect(steps).toMatch(/do not apply anywhere yet/);
    const renew = guideJourney(open, {}, { now: TODAY, application: { isRenewal: true, hasPriorAward: true } }).nextSteps.join(' ');
    expect(renew).toMatch(/No current renewal procedure was read/);
  });
});
