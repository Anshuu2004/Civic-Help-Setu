import { describe, it, expect } from 'vitest';
import { PM_VIDYALAXMI_SCHEME, guidePmVidyalaxmi, loanStatusAdvice, portalFallback, printableChecklist, CLOSING_SOON_DAYS } from './issue2321PmVidyalaxmiService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness, transitionApplication } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  admissionQuota: 'merit',
  instituteListed: true,
  studyInIndia: true,
  courseLevel: 'degree',
  benefitUsedBefore: false,
  familyIncomeBand: '4.5-to-8-lakh',
  noOtherScholarshipOrSubvention: true,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const OFFICIAL = /^https:\/\/(pmvidyalaxmi\.co\.in|www\.education\.gov\.in|static\.pib\.gov\.in|www\.pib\.gov\.in)\//;

describe('PM-Vidyalaxmi record', () => {
  it('points every rule, document and source at an official https page', () => {
    for (const c of PM_VIDYALAXMI_SCHEME.criteria) expect(c.source).toMatch(/https:\/\//);
    for (const route of Object.values(PM_VIDYALAXMI_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/pmvidyalaxmi\.co\.in\//);
    for (const s of PM_VIDYALAXMI_SCHEME.sources) expect(s.url).toMatch(OFFICIAL);
    for (const k of PM_VIDYALAXMI_SCHEME.kinds) expect(k.source).toMatch(/https:\/\//);
    for (const s of PM_VIDYALAXMI_SCHEME.journey) expect(s.source).toMatch(/https:\/\//);
  });

  it('marks the pages whose text could not be read, and does not claim a publication date it did not see', () => {
    const unread = PM_VIDYALAXMI_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url);
    expect(unread).toHaveLength(3);
    expect(unread.join(' ')).toMatch(/Scheme_Leaflet/);
    expect(PM_VIDYALAXMI_SCHEME.claimWindowNotice.publishedOn).toBeNull();
    expect(PM_VIDYALAXMI_SCHEME.claimWindowNotice.coversLoanYears).toBeNull();
    expect(PM_VIDYALAXMI_SCHEME.claimWindowNotice.extensionsAnnounced).toBe(false);
  });

  it('says the scheme is current, a loan, and records what happened to the related schemes', () => {
    expect(PM_VIDYALAXMI_SCHEME.kind).toBe('education-loan');
    expect(PM_VIDYALAXMI_SCHEME.status.state).toBe('current');
    expect(PM_VIDYALAXMI_SCHEME.status.approvedOn).toBe('2024-11-06');
    const byId = Object.fromEntries(PM_VIDYALAXMI_SCHEME.relatedSchemes.map((s) => [s.id, s]));
    expect(byId['pm-usp-csis'].relation).toBe('continues; not merged');
    expect(byId.cgfssd.relation).toBe('moved');
    expect(byId.cgfssd.statement).toMatch(/JanSamarth/);
  });

  it('separates a loan, a guarantee, an interest subvention and a scholarship', () => {
    const ids = PM_VIDYALAXMI_SCHEME.kinds.map((k) => k.id);
    expect(ids).toEqual(['loan', 'credit-guarantee', 'interest-subvention', 'scholarship']);
    const byId = Object.fromEntries(PM_VIDYALAXMI_SCHEME.kinds.map((k) => [k.id, k]));
    expect(byId.loan.repayable).toBe(true);
    expect(byId['interest-subvention'].repayable).toBe(false);
    expect(byId.scholarship.meaning).toMatch(/PM-Vidyalaxmi is not a scholarship/);
  });

  it('is frozen, so a rule cannot be changed by accident', () => {
    expect(Object.isFrozen(PM_VIDYALAXMI_SCHEME)).toBe(true);
    expect(Object.isFrozen(PM_VIDYALAXMI_SCHEME.criteria)).toBe(true);
    expect(Object.isFrozen(PM_VIDYALAXMI_SCHEME.cycle)).toBe(true);
  });
});

describe('guidePmVidyalaxmi conditions', () => {
  it('finds no blocker for an eligible student and never guarantees anything', () => {
    const j = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.award.amountPaidToStudent).toBeNull();
  });

  it('is blocked for a non-merit quota, an unlisted institute, a foreign or non-degree course, or a repeat use', () => {
    for (const quota of ['management', 'nri', 'other']) expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, admissionQuota: quota }, { now: TODAY }), 'merit-admission')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, instituteListed: false }, { now: TODAY }), 'listed-institute')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, studyInIndia: false }, { now: TODAY }), 'course-in-india')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, courseLevel: 'other' }, { now: TODAY }), 'course-in-india')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, benefitUsedBefore: true }, { now: TODAY }), 'first-use')).toBe(CRITERION_STATUS.NOT_MET);
    expect(guidePmVidyalaxmi({ ...ELIGIBLE, admissionQuota: 'management' }, { now: TODAY }).overall).toBe(OVERALL.BLOCKED);
  });

  it('accepts a diploma as well as a degree', () => {
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, courseLevel: 'diploma' }, { now: TODAY }), 'course-in-india')).toBe(CRITERION_STATUS.MET);
  });

  it('keeps an unanswered or unrecognised answer unknown instead of guessing', () => {
    const j = guidePmVidyalaxmi({}, { now: TODAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    for (const c of j.criteria) expect(c.status).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, admissionQuota: 'not sure' }, { now: TODAY }), 'merit-admission')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, studyInIndia: true, courseLevel: undefined }, { now: TODAY }), 'course-in-india')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guidePmVidyalaxmi({ ...ELIGIBLE, benefitUsedBefore: 'maybe' }, { now: TODAY }), 'first-use')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('does not use income to decide the loan, because students of all income groups can apply', () => {
    const rich = guidePmVidyalaxmi({ ...ELIGIBLE, familyIncomeBand: 'above-8-lakh' }, { now: TODAY });
    expect(rich.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(rich.criteria.map((c) => c.id)).not.toContain('family-income');
  });
});

describe('benefit components', () => {
  const sub = (p) => guidePmVidyalaxmi(p, { now: TODAY }).award.interestSubvention3Percent.status;

  it('shows the 3% interest subvention as possible, never as certain, within the income limit and with no other help', () => {
    expect(sub(ELIGIBLE)).toBe('possible');
    expect(sub({ ...ELIGIBLE, familyIncomeBand: 'up-to-4.5-lakh' })).toBe('possible');
    expect(guidePmVidyalaxmi(ELIGIBLE, { now: TODAY }).award.interestSubvention3Percent.guaranteed).toBe(false);
  });

  it('shows it as not met above the income limit or with another scholarship, subvention or fee reimbursement', () => {
    expect(sub({ ...ELIGIBLE, familyIncomeBand: 'above-8-lakh' })).toBe('not_met');
    expect(sub({ ...ELIGIBLE, noOtherScholarshipOrSubvention: false })).toBe('not_met');
  });

  it('keeps it unknown until both the income band and the other-help answer are given', () => {
    expect(sub({})).toBe('unknown');
    expect(sub({ familyIncomeBand: '4.5-to-8-lakh' })).toBe('unknown');
    expect(sub({ noOtherScholarshipOrSubvention: true })).toBe('unknown');
    expect(sub({ familyIncomeBand: 'rich', noOtherScholarshipOrSubvention: true })).toBe('unknown');
  });

  it('carries the verified figures and no invented amount', () => {
    const a = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY }).award;
    expect(a.interestSubvention3Percent).toMatchObject({ familyIncomeUpToRupees: 800000, loanPrincipalUpToRupees: 1000000, slotsPerYear: 100000 });
    expect(a.creditGuarantee).toMatchObject({ forLoansUpToRupees: 750000, coverPercent: 75 });
    expect(a.loan).toMatchObject({ repayable: true, collateralFree: true, repaymentYearsAfterMoratorium: 15 });
    expect(a.loan.interestRateCap).toMatch(/plus 0\.5%/);
  });

  it('points a student with family income up to Rs 4.5 lakh at the separate PM-USP CSIS scheme, and does not for a higher income', () => {
    const csis = (p) => guidePmVidyalaxmi(p, { now: TODAY }).award.fullInterestSubventionForCsis;
    expect(csis({ familyIncomeBand: 'up-to-4.5-lakh' }).status).toBe('ask-portal');
    expect(csis({ familyIncomeBand: '4.5-to-8-lakh' }).status).toBe('not_met');
    expect(csis({}).status).toBe('unknown');
    expect(csis({}).note).toMatch(/separate scheme/);
  });
});

describe('documents', () => {
  const ids = (p, app) => guidePmVidyalaxmi(p, { now: TODAY, application: app }).documents.map((d) => d.id);

  it('lists the documents the portal FAQ names', () => {
    expect(ids(ELIGIBLE)).toEqual(['class-10-marksheet', 'last-qualifying-marksheet', 'admission-proof', 'schedule-of-expenses', 'income-proof', 'photographs']);
  });

  it('adds the co-obligant photograph only on the collateral route', () => {
    expect(ids({ ...ELIGIBLE, route: 'collateral-required' })).toContain('co-obligant-photo');
    expect(ids(ELIGIBLE)).not.toContain('co-obligant-photo');
  });

  it('lists only the income proof for a later-year interest-subvention claim, and warns about a claim with no earlier award', () => {
    expect(ids(ELIGIBLE, { isRenewal: true, hasPriorAward: true })).toEqual(['income-proof']);
    const j = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.mode).toBe('renewal');
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
  });

  it('marks documents ready only when the student says so, and prints a checklist with the official pages', () => {
    const j = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY, haveDocuments: ['class-10-marksheet'] });
    expect(j.documents.filter((d) => d.ready).map((d) => d.id)).toEqual(['class-10-marksheet']);
    const text = printableChecklist(j);
    expect(text).toMatch(/\[x\] Class X marksheet/);
    expect(text).toMatch(/https:\/\/pmvidyalaxmi\.co\.in\//);
    expect(j.nextSteps.join(' ')).toMatch(/PDF or JPEG, at most 200 KB/);
  });
});

describe('claim window and timeline', () => {
  const at = (iso, p = ELIGIBLE) => guidePmVidyalaxmi(p, { now: new Date(iso) });

  it('is not yet open before 1 September 2026 (India time) and open from its first minute', () => {
    expect(at('2026-08-31T23:59:00+05:30').cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(at('2026-09-01T00:00:00+05:30').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('stays open to the last minute of 31 December 2026 and is closed from 1 January 2027, so an expired window is never shown as open', () => {
    expect(at('2026-12-31T23:59:00+05:30').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const closed = at('2027-01-01T00:00:00+05:30');
    expect(closed.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.nextSteps.join(' ')).toMatch(/closed and no new one is announced/);
    expect(closed.closingSoon).toBe(false);
  });

  it('reads the date in India time, not UTC', () => {
    expect(at('2026-12-31T19:00:00Z').cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(at('2026-12-31T18:29:00Z').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('flags closing soon within the last 14 days only', () => {
    expect(CLOSING_SOON_DAYS).toBe(14);
    expect(at('2026-12-17T10:00:00+05:30').closingSoon).toBe(true);
    expect(at('2026-12-16T10:00:00+05:30').closingSoon).toBe(false);
    expect(at('2026-12-05T10:00:00+05:30').closingSoon).toBe(false);
    expect(at('2026-12-17T10:00:00+05:30').nextSteps.join(' ')).toMatch(/closing soon/);
  });

  it('says there is no published deadline for the loan application itself', () => {
    expect(at('2026-12-05T10:00:00+05:30').nextSteps.join(' ')).toMatch(/No application deadline is published/);
  });

  it('is only the claim window, and the warnings say which year it covers is not stated', () => {
    const j = at('2026-12-05T10:00:00+05:30');
    expect(j.claimWindowOnly).toBe(true);
    expect(j.scheme.cycleLabel).toMatch(/claim window for FY 2025-26/);
    expect(j.warnings.join(' ')).toMatch(/does not say which loan years it covers/);
  });

  it('records the student\'s own application stage only through the allowed transitions', () => {
    let app = { stage: 'not_announced' };
    app = transitionApplication(app, 'open');
    app = transitionApplication(app, 'institute_verification_pending');
    expect(app.trail).toHaveLength(2);
    expect(() => transitionApplication(app, 'payment_pending')).toThrow(/cannot move/);
    expect(guidePmVidyalaxmi(ELIGIBLE, { now: TODAY, application: { stage: 'grievance' } }).nextSteps.join(' ')).toMatch(/Initiate Grievance/);
  });
});

describe('guidance, privacy and safety', () => {
  it('removes identity, bank, caste, religion, contact, diagnosis and upload answers and never echoes them', () => {
    const j = guidePmVidyalaxmi({ ...ELIGIBLE, aadhaarNumber: '123412341234', panNumber: 'ABCDE1234F', bankAccount: '9988776655', caste: 'x', religion: 'y', phone: '9999999999', loanAccountNumber: 'L1', diagnosis: 'z', uploadedPdf: 'a.pdf' }, { now: TODAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount', 'caste', 'diagnosis', 'loanAccountNumber', 'panNumber', 'phone', 'religion', 'uploadedPdf'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|ABCDE1234F|9988776655|9999999999/);
  });

  it('tells the student the loan must be repaid, that Aadhaar is needed on the portal, and warns against agents and fees', () => {
    const w = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY }).warnings.join(' ');
    expect(w).toMatch(/has to be repaid/);
    expect(w).toMatch(/Aadhaar is mandatory/);
    expect(w).toMatch(/never asks for a fee; do not pay an agent/);
    expect(w).toMatch(/one lakh students a year/);
    expect(w).toMatch(/exactly Rs 8 lakh/);
    expect(w).toMatch(/could not be read/);
  });

  it('gives the official helpdesk and the record-correction steps', () => {
    const j = guidePmVidyalaxmi(ELIGIBLE, { now: TODAY });
    expect(j.helpdesk.tollFree).toBe('1800 1031');
    expect(j.helpdesk.email).toBe('support@pmvidyalaxmi.co.in');
    expect(j.recordChecks.map((r) => r.label).join(' ')).toMatch(/allotment letter/);
    expect(j.rejectionReasons.join(' ')).toMatch(/a quota other than merit/i);
  });

  it('explains the portal statuses only where the FAQ does, and sends the rest to the bank', () => {
    expect(loanStatusAdvice('Submitted').advice).toMatch(/withdrawn/);
    expect(loanStatusAdvice('Rejected').advice).toMatch(/Contact the bank/);
    expect(loanStatusAdvice('Sanctioned').advice).toMatch(/does not explain it/);
    expect(loanStatusAdvice('Made up').known).toBe(false);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(PM_VIDYALAXMI_SCHEME);
    expect(f.portalReachable).toBe(false);
    expect(f.officialPages).toHaveLength(PM_VIDYALAXMI_SCHEME.sources.length);
    for (const url of f.officialPages) expect(url).toMatch(OFFICIAL);
  });
});

describe('source freshness and reviewed changes', () => {
  it('warns when the record was last checked long ago', () => {
    expect(sourceFreshness(PM_VIDYALAXMI_SCHEME, TODAY).fresh).toBe(true);
    const old = guidePmVidyalaxmi(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(old.freshness.fresh).toBe(false);
    expect(old.warnings.join(' ')).toMatch(/Last checked \d+ days ago/);
  });

  const patch = { cycle: { ...PM_VIDYALAXMI_SCHEME.cycle, label: 'Claim window for a later year (test data)', opensOn: '2027-09-01', studentApplicationUntil: '2027-12-31' } };
  const meta = { author: 'maintainer-a', reviewer: 'maintainer-b', reason: 'New window notice', verifiedOn: '2027-09-02' };

  it('records a new claim window only through a reviewed change that cites a gov.in source, and keeps the old window in the history', () => {
    const next = applyReviewedChange(PM_VIDYALAXMI_SCHEME, patch, { ...meta, sourceUrl: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294003' });
    expect(next.version).toBe(2);
    expect(next.cycle.opensOn).toBe('2027-09-01');
    expect(next.history).toHaveLength(1);
    expect(next.history[0].before.cycle.opensOn).toBe('2026-09-01');
    expect(PM_VIDYALAXMI_SCHEME.cycle.opensOn).toBe('2026-09-01');
  });

  it('refuses a change with no second reviewer, or a source that is not a gov.in or nic.in page', () => {
    expect(() => applyReviewedChange(PM_VIDYALAXMI_SCHEME, patch, { ...meta, reviewer: 'maintainer-a', sourceUrl: 'https://www.pib.gov.in/x' })).toThrow(/different person/);
    expect(() => applyReviewedChange(PM_VIDYALAXMI_SCHEME, patch, { ...meta, sourceUrl: 'https://pmvidyalaxmi.co.in/' })).toThrow(/official source URL/);
    expect(() => applyReviewedChange(PM_VIDYALAXMI_SCHEME, { cycle: { ...patch.cycle, opensOn: '2027-02-30' } }, { ...meta, sourceUrl: 'https://www.pib.gov.in/x' })).toThrow(/real YYYY-MM-DD/);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision makers and uses no AICTE or misleading wording', () => {
    const j = guidePmVidyalaxmi(ELIGIBLE, { now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: false } });
    const text = [j.disclaimer, ...j.nextSteps, PM_VIDYALAXMI_SCHEME.applyStep, PM_VIDYALAXMI_SCHEME.renewStep].join(' ');
    expect(j.disclaimer).toMatch(/Only .+ can decide eligibility, selection and payment/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).toMatch(/pmvidyalaxmi/);
    expect(text).not.toMatch(/National Scholarship Portal/);
    expect(text).not.toMatch(/apply (on|for) (the )?(a )?scholarship/i);
    expect(j.disclaimer).toMatch(/bank/);
  });
});
