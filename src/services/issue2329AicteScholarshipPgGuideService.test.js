import { describe, it, expect } from 'vitest';
import { AICTE_PG_SCHEME, guideAicteGatePg, portalFallback } from './issue2329AicteScholarshipPgGuideService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, cyclePhase } from './aicteScholarshipJourneyCore.js';

const OPEN_DAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  qualifyingExam: 'gate', scoreValidAtAdmission: true, programme: 'me-mtech', fullTime: true, instituteAicteApproved: true, withinApprovedIntake: true,
  firstYearThisCycle: true, managementSponsoredOrForeign: false, availedPgScholarshipBefore: false,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(gov|nic)\.in\//;

describe('AICTE PG record', () => {
  it('points every rule, document and source at an official https gov.in page', () => {
    for (const c of AICTE_PG_SCHEME.criteria) expect(c.source).toMatch(OFFICIAL);
    for (const route of Object.values(AICTE_PG_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(OFFICIAL);
    for (const s of AICTE_PG_SCHEME.sources) expect(s.url).toMatch(/^https:\/\/([a-z0-9-]+\.)*aicte\.gov\.in\//);
    expect(AICTE_PG_SCHEME.award({}).source).toMatch(OFFICIAL);
    expect(AICTE_PG_SCHEME.helpdesk.source).toMatch(OFFICIAL);
    expect(AICTE_PG_SCHEME.grievance.source).toMatch(OFFICIAL);
  });

  it('says the newest guideline is the 2023-24 one, marks it as not current, and marks the pages it did not open', () => {
    expect(AICTE_PG_SCHEME.guidelineVersion).toBe('2023-24');
    expect(AICTE_PG_SCHEME.guidelineIsCurrent).toBe(false);
    expect(AICTE_PG_SCHEME.sources.filter((s) => s.readOn === null)).toHaveLength(1);
    expect(AICTE_PG_SCHEME.grievance.readOn).toBeNull();
    expect(Object.isFrozen(AICTE_PG_SCHEME)).toBe(true);
    expect(AICTE_PG_SCHEME.lastVerifiedOn).toBe('2026-12-05');
  });

  it('does not describe the scheme as running for GPAT or pharmacy', () => {
    expect(AICTE_PG_SCHEME.status).toMatch(/GATE\/CEED scores and M\.E, M\.Tech and M\.Des programmes only/);
    expect(AICTE_PG_SCHEME.warnings.join(' ')).toMatch(/Pharmacy, M\.Arch and GPAT cannot be confirmed/);
  });
});

describe('guideAicteGatePg', () => {
  it('finds no blocker for a GATE or CEED student on a listed programme, and never guarantees', () => {
    for (const [qualifyingExam, programme] of [['gate', 'me-mtech'], ['ceed', 'mdes'], ['gate', 'mdes']]) {
      const j = guideAicteGatePg({ ...ELIGIBLE, qualifyingExam, programme }, { now: OPEN_DAY });
      expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
      expect(j.guarantee).toBe(false);
    }
  });

  it('adds a warning that the guideline is old, because it is not the current version', () => {
    expect(guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY }).warnings.join(' ')).toMatch(/2023-24 guideline/);
  });

  it('blocks each condition that fails', () => {
    const cases = [
      [{ qualifyingExam: 'none' }, 'qualifying-score'],
      [{ scoreValidAtAdmission: false }, 'score-valid-at-admission'],
      [{ programme: 'other' }, 'programme'],
      [{ fullTime: false }, 'full-time'],
      [{ instituteAicteApproved: false }, 'approved-institute-and-intake'],
      [{ withinApprovedIntake: false, ewsAboveIntake: false }, 'approved-institute-and-intake'],
      [{ firstYearThisCycle: false }, 'first-year-2026-27'],
      [{ managementSponsoredOrForeign: true }, 'not-management-sponsored-or-foreign'],
      [{ availedPgScholarshipBefore: true }, 'no-earlier-pg-scholarship'],
    ];
    for (const [change, id] of cases) {
      const j = guideAicteGatePg({ ...ELIGIBLE, ...change }, { now: OPEN_DAY });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
    }
  });

  it('accepts an EWS seat above the approved intake', () => {
    const j = guideAicteGatePg({ ...ELIGIBLE, withinApprovedIntake: false, ewsAboveIntake: true }, { now: OPEN_DAY });
    expect(status(j, 'approved-institute-and-intake')).toBe(CRITERION_STATUS.MET);
  });

  it('keeps a GPAT score, pharmacy and M.Arch unknown because the current notification does not name them', () => {
    const gpat = guideAicteGatePg({ ...ELIGIBLE, qualifyingExam: 'gpat' }, { now: OPEN_DAY });
    expect(status(gpat, 'qualifying-score')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(gpat.overall).toBe(OVERALL.INCOMPLETE);
    for (const programme of ['mpharm', 'march', 'dual-degree']) {
      const j = guideAicteGatePg({ ...ELIGIBLE, programme }, { now: OPEN_DAY });
      expect(status(j, 'programme')).toBe(CRITERION_STATUS.UNKNOWN);
      expect(j.overall).toBe(OVERALL.INCOMPLETE);
    }
  });

  it('keeps unanswered conditions unknown and never turns a missing answer into a yes', () => {
    const j = guideAicteGatePg({}, { now: OPEN_DAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(j.criteria.every((c) => c.status === CRITERION_STATUS.UNKNOWN)).toBe(true);
    expect(status(guideAicteGatePg({ instituteAicteApproved: true }, { now: OPEN_DAY }), 'approved-institute-and-intake')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideAicteGatePg({ fullTime: 'yes' }, { now: OPEN_DAY }), 'full-time')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideAicteGatePg({ managementSponsoredOrForeign: null }, { now: OPEN_DAY }), 'not-management-sponsored-or-foreign')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('lists the documents for a fresh application and no student documents for the continuing stage', () => {
    const fresh = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY });
    expect(fresh.mode).toBe('fresh');
    expect(fresh.documents.map((d) => d.id)).toEqual(['score-card', 'student-id', 'bank-check', 'aadhaar', 'category-certificate']);
    expect(fresh.documents.find((d) => d.id === 'category-certificate').label).toMatch(/Only if you claim a category/);
    const cont = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    expect(cont.mode).toBe('renewal');
    expect(cont.documents.map((d) => d.id)).toEqual(['monthly-attendance']);
    expect(cont.documents[0].label).toMatch(/No renewal application is described/);
  });

  it('never asks for or keeps the Aadhaar number, bank details, category or contact details', () => {
    const j = guideAicteGatePg({ ...ELIGIBLE, aadhaarNumber: '123412341234', bankAccountNumber: '9999888877', ifscCode: 'SBIN0000001', category: 'obc', mobile: '9876543210', gateRegistrationNumber: 'GA26S1' }, { now: OPEN_DAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccountNumber', 'category', 'ifscCode', 'mobile'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9999888877|SBIN0000001|9876543210/);
    expect(j.warnings.join(' ')).toMatch(/This guide never asks for the number or the account/);
  });

  it('flags a duplicate profile and a renewal reported without an earlier award', () => {
    const j = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: false, profileCount: 3 } });
    expect(j.warnings.join(' ')).toMatch(/More than one profile/);
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
  });

  it('gives the amount and the number of months from the course length, capped at 24', () => {
    expect(guideAicteGatePg({ courseDurationMonths: 24 }).award).toMatchObject({ amountPerMonthRupees: 12400, maxMonths: 24, maxTotalRupees: 297600 });
    expect(guideAicteGatePg({ courseDurationMonths: 18 }).award).toMatchObject({ maxMonths: 18, maxTotalRupees: 223200 });
    expect(guideAicteGatePg({ courseDurationMonths: 36 }).award.maxMonths).toBe(24);
    for (const bad of [0, -3, 'two', 12.5, null]) {
      const a = guideAicteGatePg({ courseDurationMonths: bad }).award;
      expect(a.maxMonths).toBeNull();
      expect(a.maxTotalRupees).toBeNull();
    }
    expect(guideAicteGatePg({}).award.kind).toMatch(/Not a fee reimbursement, fellowship or loan interest support/);
  });

  it('states the limits, the Aadhaar rule and the payment timing without promising payment', () => {
    const w = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY }).warnings.join(' ');
    expect(w).toMatch(/Rs\. 12,400 a month, for 24 months/);
    expect(w).toMatch(/cannot be extended/);
    expect(w).toMatch(/approved intake/);
    expect(w).toMatch(/8 to 10 hours a week/);
    expect(w).toMatch(/Aadhaar-active savings account in the student's own name/);
    expect(w).toMatch(/Creamy-layer OBC/);
    expect(w).toMatch(/before the 20th of a month/);
    expect(w).toMatch(/Meeting the conditions does not guarantee a payment/);
    expect(w).toMatch(/Never pay an agent/);
  });

  it('follows the 2026-27 cycle on each boundary day, in India time', () => {
    const phase = (iso) => guideAicteGatePg(ELIGIBLE, { now: new Date(iso) }).cycle;
    expect(phase('2026-09-30T23:59:00+05:30').phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(phase('2026-10-01T00:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2026-12-05T10:00:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2027-03-15T23:59:00+05:30').phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(phase('2027-03-16T00:00:00+05:30').phase).toBe(CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY);
    expect(phase('2027-03-16T00:00:00+05:30').windows).toEqual({ student: false, defect: false, institute: true, officer: false });
    expect(phase('2027-03-31T23:59:00+05:30').phase).toBe(CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY);
    expect(phase('2027-04-01T00:00:00+05:30').phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('keeps the 2025-26 cycle as history, closed, and never open', () => {
    const past = AICTE_PG_SCHEME.pastCycles[0];
    expect(past.label).toMatch(/2025-26/);
    expect(cyclePhase(past, new Date('2025-12-15T23:59:00+05:30')).phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(cyclePhase(past, new Date('2025-12-16T00:00:00+05:30')).phase).toBe(CYCLE_PHASES.INSTITUTE_VERIFICATION_ONLY);
    expect(cyclePhase(past, OPEN_DAY).phase).toBe(CYCLE_PHASES.CLOSED);
    expect(cyclePhase(past, OPEN_DAY).windows.student).toBe(false);
  });

  it('shows the cycle as not announced if the record has no dates, instead of guessing', () => {
    expect(cyclePhase({ ...AICTE_PG_SCHEME.cycle, opensOn: null }, OPEN_DAY).phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
  });

  it('warns when the record has not been checked for more than 180 days', () => {
    const j = guideAicteGatePg(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(j.freshness.fresh).toBe(false);
    expect(j.warnings.join(' ')).toMatch(/days ago/);
  });

  it('keeps the helpdesk from the AICTE page and a fallback that points only at official pages', () => {
    expect(AICTE_PG_SCHEME.helpdesk).toMatchObject({ schemeQueries: '011-29581119', technicalQueries: ['011-29581333', '011-29581338'], email: 'pgscholarship@aicte-india.org' });
    const f = portalFallback(AICTE_PG_SCHEME);
    expect(f.officialPages).toHaveLength(7);
    for (const url of f.officialPages) expect(url).toMatch(/^https:\/\//);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision maker, and never the wrong one', () => {
    const fresh = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY });
    const renewal = guideAicteGatePg(ELIGIBLE, { now: OPEN_DAY, application: { isRenewal: true, hasPriorAward: true } });
    const text = [fresh.disclaimer, ...fresh.nextSteps, renewal.disclaimer, ...renewal.nextSteps].join(' ');
    expect(text).toMatch(/AICTE PG scholarship portal \(pgscholarship\.aicte\.gov\.in\)/);
    expect(fresh.disclaimer).toMatch(/Only AICTE can decide eligibility, selection and payment/);
    expect(text).not.toMatch(/National Scholarship Portal/);
    expect(text).not.toMatch(/promotion certificate and the bonafide/);
  });
});
