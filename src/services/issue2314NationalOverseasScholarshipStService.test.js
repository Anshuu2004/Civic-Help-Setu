import { describe, it, expect } from 'vitest';
import { NOS_ST_SCHEME, guideNationalOverseas, portalFallback, printableChecklist } from './issue2314NationalOverseasScholarshipStService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness } from './aicteScholarshipJourneyCore.js';

const NOW = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  level: 'masters', inCoveredGroup: true, withinAgeLimit: true, scoredAtLeast55: true, incomeWithinLimit: true,
  onlyOneChildAndFirstAward: true, notYetJoined: true, hasOfferOfAdmission: true, noOtherScholarship: true,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const guide = guideNationalOverseas;

describe('National Overseas Scholarship (ST) record', () => {
  it('points every rule, document and source at an official https gov.in or nic.in page', () => {
    const official = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in(\/|$)/;
    for (const c of NOS_ST_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/tribal\.nic\.in\//);
    for (const route of Object.values(NOS_ST_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/tribal\.nic\.in\//);
    for (const s of NOS_ST_SCHEME.sources) expect(s.url).toMatch(official);
    expect(NOS_ST_SCHEME.award({}).source).toMatch(/https:\/\/tribal\.nic\.in\//);
  });

  it('records the amendment for 2026-27 and marks the pages that could not be read', () => {
    expect(NOS_ST_SCHEME.guidelineVersion).toMatch(/amended for selection year 2026-27/);
    expect(NOS_ST_SCHEME.guidelineIsCurrent).toBe(true);
    expect(NOS_ST_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual([
      'https://overseas.tribal.gov.in/',
      'https://tribal.nic.in/Grievance/',
      'https://nosmsje.gov.in/',
    ]);
    expect(NOS_ST_SCHEME.history).toHaveLength(1);
    expect(NOS_ST_SCHEME.history[0].reason).toMatch(/post-doctoral research removed/);
    expect(NOS_ST_SCHEME.administeredBy).toMatch(/Ministry of Tribal Affairs/);
    expect(NOS_ST_SCHEME.lastVerifiedOn).toBe('2026-12-05');
  });

  it('is frozen', () => {
    expect(Object.isFrozen(NOS_ST_SCHEME)).toBe(true);
    expect(() => { NOS_ST_SCHEME.cycle.opensOn = '2000-01-01'; }).toThrow();
  });
});

describe('guideNationalOverseas eligibility', () => {
  it('finds no blocker for a Master\'s or Ph.D. candidate who meets every condition, and never guarantees an award', () => {
    for (const level of ['masters', 'phd']) {
      const j = guide({ ...ELIGIBLE, level }, { now: NOW });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('is blocked on each unmet condition', () => {
    expect(status(guide({ ...ELIGIBLE, inCoveredGroup: false }, { now: NOW }), 'covered-group')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, withinAgeLimit: false }, { now: NOW }), 'age-limit')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, scoredAtLeast55: false }, { now: NOW }), 'minimum-marks')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, incomeWithinLimit: false }, { now: NOW }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, onlyOneChildAndFirstAward: false }, { now: NOW }), 'one-child-one-award')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, notYetJoined: false }, { now: NOW }), 'not-yet-joined')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, hasOfferOfAdmission: false }, { now: NOW }), 'offer-of-admission')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guide({ ...ELIGIBLE, noOtherScholarship: false }, { now: NOW }), 'no-other-scholarship')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guide({ ...ELIGIBLE, withinAgeLimit: false }, { now: NOW }).overall).toBe(OVERALL.BLOCKED);
  });

  it('excludes bachelor level and post-doctoral research, which was removed for 2026-27', () => {
    for (const level of ['bachelors', 'postdoc', 'diploma']) {
      expect(status(guide({ ...ELIGIBLE, level }, { now: NOW }), 'course-level')).toBe(CRITERION_STATUS.NOT_MET);
    }
    expect(status(guide({ ...ELIGIBLE, level: '' }, { now: NOW }), 'course-level')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guide({ ...ELIGIBLE, level: undefined }, { now: NOW }), 'course-level')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('keeps everything unknown until it is answered, and does not take a non-boolean as an answer', () => {
    expect(guide({}, { now: NOW }).overall).toBe(OVERALL.INCOMPLETE);
    expect(status(guide({ ...ELIGIBLE, scoredAtLeast55: 'yes' }, { now: NOW }), 'minimum-marks')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guide({ ...ELIGIBLE, withinAgeLimit: null }, { now: NOW }), 'age-limit')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not apply the income ceiling to an orphan, but does if the answer is no', () => {
    expect(status(guide({ ...ELIGIBLE, incomeWithinLimit: false, orphan: true }, { now: NOW }), 'family-income')).toBe(CRITERION_STATUS.MET);
    expect(status(guide({ ...ELIGIBLE, incomeWithinLimit: false, orphan: false }, { now: NOW }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('explains the borderline case of the marks exemption without applying it', () => {
    const marks = guide({ ...ELIGIBLE, scoredAtLeast55: false }, { now: NOW }).criteria.find((c) => c.id === 'minimum-marks');
    expect(marks.note).toMatch(/already joined cannot apply/);
    expect(marks.status).toBe(CRITERION_STATUS.NOT_MET);
  });
});

describe('guideNationalOverseas documents and award', () => {
  it('lists the application documents from the 2026-27 FAQ', () => {
    const ids = guide(ELIGIBLE, { now: NOW }).documents.map((d) => d.id);
    expect(ids).toEqual([
      'date-of-birth-certificate', 'st-certificate', 'pvtg-certificate', 'photograph', 'income-certificate', 'one-child-declaration',
      'father-income-declaration', 'father-death-certificate', 'parents-death-certificates', 'qualifying-marksheet', 'offer-letter', 'language-test-certificate',
    ]);
  });

  it('lists the documents needed after the provisional award when the route says so', () => {
    const ids = guide({ ...ELIGIBLE, route: 'provisional-award' }, { now: NOW }).documents.map((d) => d.id);
    expect(ids).toEqual(['antecedent-form', 'health-certificate', 'passport', 'visa', 'verification-report', 'joining-report']);
  });

  it('has no renewal: the renewal list is empty', () => {
    const j = guide(ELIGIBLE, { now: NOW, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.documents).toEqual([]);
    expect(j.warnings.join(' ')).toMatch(/no renewal application/i);
  });

  it('names the issuing authority where the FAQ does, and leaves it null where it does not', () => {
    const docs = guide(ELIGIBLE, { now: NOW }).documents;
    expect(docs.find((d) => d.id === 'income-certificate').issuedBy).toMatch(/Tehsildar/);
    expect(docs.find((d) => d.id === 'one-child-declaration').issuedBy).toBeNull();
  });

  it('keeps each benefit component separate, with the rates in the guideline', () => {
    const a = guide({ level: 'masters' }).award;
    expect(a.components.map((c) => c.id)).toEqual(['maintenance-allowance', 'contingency-and-equipment', 'tuition-and-fees', 'visa-fees', 'medical-insurance', 'air-passage', 'local-travel', 'incidental-journey']);
    expect(a.components[0]).toMatchObject({ usdPerYear: 15400, gbpPerYearUk: 9900 });
    expect(a.components[1]).toMatchObject({ usdPerYear: 1532, gbpPerYearUk: 1116 });
    expect(a.components[7].usdUpTo).toBe(20);
    expect(a.amountPerYearRupees).toBeNull();
  });

  it('gives the longest period for the level, and null when the level is not known', () => {
    expect(guide({ level: 'masters' }).award.maxYears).toBe(2);
    expect(guide({ level: 'phd' }).award.maxYears).toBe(4);
    expect(guide({ level: 'postdoc' }).award.maxYears).toBeNull();
    expect(guide({}).award.maxYears).toBeNull();
  });
});

describe('guideNationalOverseas timeline', () => {
  it('uses only the dates in the 2026-27 advertisement and invents none for the later steps', () => {
    expect(NOS_ST_SCHEME.cycle).toMatchObject({ opensOn: '2026-05-15', studentApplicationUntil: '2026-06-30', studentApplicationUntilTime: '17:30 IST', defectCorrectionUntil: null, instituteVerificationUntil: null, officerVerificationUntil: null });
  });

  it('follows the phase boundaries in India time', () => {
    const phase = (iso) => guide(ELIGIBLE, { now: new Date(iso) }).cycle.phase;
    expect(phase('2026-05-14T23:59:00+05:30')).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-05-15T00:00:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-06-30T17:00:00+05:30')).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-07-01T00:00:00+05:30')).toBe(CYCLE_PHASES.CLOSED);
  });

  it('shows the cycle as closed today and never as open', () => {
    const j = guide(ELIGIBLE, { now: NOW });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(Object.values(j.cycle.windows).some(Boolean)).toBe(false);
    expect(j.nextSteps.join(' ')).toMatch(/closed/);
    expect(j.warnings.join(' ')).toMatch(/is over/);
  });

  it('shows a cycle with no dates as not announced, after a reviewed change that keeps the old one in the history', () => {
    const next = applyReviewedChange(NOS_ST_SCHEME, { cycle: { label: 'Selection year 2027-28', opensOn: null, studentApplicationUntil: null } }, { author: 'a', reviewer: 'b', reason: 'new year, no advertisement yet', verifiedOn: '2027-04-01', sourceUrl: 'https://tribal.nic.in/Scholarship.aspx' });
    expect(next.version).toBe(2);
    expect(next.history).toHaveLength(2);
    expect(next.history[1].before.cycle.opensOn).toBe('2026-05-15');
    expect(guide(ELIGIBLE, { now: NOW }).cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('describes the selection order, the award limits and the joining deadline without promising a result', () => {
    const w = guide(ELIGIBLE, { now: NOW }).warnings.join(' ');
    expect(w).toMatch(/does not guarantee an award/);
    expect(w).toMatch(/17 ST and 3 PVTG, with 6 earmarked for women/);
    expect(w).toMatch(/offer from a top 1,000 QS institution who have not yet joined/);
    expect(w).toMatch(/join a top 1,000 institution within 2 years/);
    expect(w).toMatch(/Post-doctoral research is not covered/);
    expect(w).toMatch(/Ministry of Social Justice and Empowerment/);
  });
});

describe('guideNationalOverseas privacy and support', () => {
  it('never asks for or keeps the Aadhaar number, passport or contact details', () => {
    const j = guide({ ...ELIGIBLE, aadhaarNumber: '123412341234', email: 'a@b.in', passwordText: 'x', caste: 'y' }, { now: NOW });
    expect(j.redactedFields).toEqual(['aadhaarNumber', 'email', 'passwordText', 'caste']);
    expect(JSON.stringify(j)).not.toMatch(/123412341234|a@b\.in/);
    expect(j.warnings.join(' ')).toMatch(/Aadhaar number is mandatory for registering/);
  });

  it('warns when the record is stale', () => {
    expect(sourceFreshness(NOS_ST_SCHEME, new Date('2027-07-01T10:00:00+05:30')).fresh).toBe(false);
    expect(guide(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') }).warnings.join(' ')).toMatch(/Last checked/);
  });

  it('prints a checklist and has a fallback for when the portal is down', () => {
    expect(printableChecklist(guide(ELIGIBLE, { now: NOW }))).toMatch(/National Overseas Scholarship/);
    expect(portalFallback(NOS_ST_SCHEME).officialPages).toHaveLength(10);
  });
});

describe('scheme wording', () => {
  const text = (options) => {
    const j = guide(ELIGIBLE, options);
    return [j.disclaimer, ...j.nextSteps].join(' ');
  };

  it('names this scheme\'s own portal and decision maker, not the AICTE or default wording', () => {
    const open = text({ now: new Date('2026-06-01T10:00:00+05:30') });
    const renewal = text({ now: new Date('2026-06-01T10:00:00+05:30'), application: { isRenewal: true, hasPriorAward: true } });
    for (const t of [open, renewal]) {
      expect(t).not.toMatch(/AICTE|promotion certificate/);
      expect(t).toMatch(/overseas\.tribal\.gov\.in|no renewal application/);
    }
    expect(open).toMatch(/Only the Ministry of Tribal Affairs can decide/);
    expect(open + renewal).not.toMatch(/National Scholarship Portal/); expect(renewal).toMatch(/no renewal application/);
  });
});
