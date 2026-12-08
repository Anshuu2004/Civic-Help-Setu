import { describe, it, expect } from 'vitest';
import { CSIS_SCHEME, guideCsis, portalFallback, printableChecklist, CLOSING_SOON_DAYS } from './issue2322CsisInterestSubsidyService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness, transitionApplication } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const ELIGIBLE = {
  loanSanctionedAndDisbursed: true,
  familyIncomeBand: 'up-to-4.5-lakh',
  studyInIndia: true,
  courseKind: 'technical-professional',
  instituteAccreditation: 'naac-institute',
  admissionQuota: 'merit',
  noOtherScholarshipOrSubvention: true,
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const OFFICIAL = /^https:\/\/(pmvidyalaxmi\.co\.in|www\.education\.gov\.in|static\.pib\.gov\.in|www\.pib\.gov\.in|www\.vidyalakshmi\.co\.in)\//;

describe('CSIS record', () => {
  it('points every rule, document and source at an official https page', () => {
    for (const c of CSIS_SCHEME.criteria) expect(c.source).toMatch(/https:\/\//);
    for (const route of Object.values(CSIS_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/pmvidyalaxmi\.co\.in\//);
    for (const s of CSIS_SCHEME.sources) expect(s.url).toMatch(OFFICIAL);
    for (const k of CSIS_SCHEME.kinds) expect(k.source).toMatch(/https:\/\//);
    for (const s of CSIS_SCHEME.journey) expect(s.source).toMatch(/https:\/\//);
  });

  it('marks the two pages it could not read and does not claim a publication date it did not see', () => {
    const unread = CSIS_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url);
    expect(unread).toEqual(['https://www.education.gov.in/scholarships-education-loan-4', 'https://www.vidyalakshmi.co.in/']);
    expect(CSIS_SCHEME.claimWindowNotice).toEqual({ publishedOn: null, coversLoanYears: null, extensionsAnnounced: false });
  });

  it('says exactly what the official papers say about the scheme status: current, administered through the PM-Vidyalaxmi portal, not merged', () => {
    expect(CSIS_SCHEME.status.state).toBe('current');
    expect(CSIS_SCHEME.status.mergedIntoPmVidyalaxmi).toBe(false);
    expect(CSIS_SCHEME.status.statement).toMatch(/Existing PM-USP CSIS is being administered through the PM-Vidyalaxmi portal/);
    expect(CSIS_SCHEME.status.statement).toMatch(/supplements the PM-USP CSIS/);
  });

  it('keeps the 2018 loan limit as history and never as a current rule', () => {
    expect(CSIS_SCHEME.supersededRules).toHaveLength(1);
    expect(CSIS_SCHEME.supersededRules[0].statedOn).toBe('2018-08-02');
    expect(CSIS_SCHEME.supersededRules[0].now).toMatch(/Rs 10 lakh/);
    expect(guideCsis(ELIGIBLE, { now: TODAY }).award.loanPrincipalUpToRupees).toBe(1000000);
  });

  it('separates a loan, an interest subsidy and a scholarship, and says the subsidy is not repayable but the loan is', () => {
    const byId = Object.fromEntries(CSIS_SCHEME.kinds.map((k) => [k.id, k]));
    expect(Object.keys(byId)).toEqual(['loan', 'interest-subsidy', 'scholarship']);
    expect(byId.loan.repayable).toBe(true);
    expect(byId['interest-subsidy'].repayable).toBe(false);
    expect(byId.loan.meaning).toMatch(/does not reduce the principal/);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(CSIS_SCHEME)).toBe(true);
    expect(Object.isFrozen(CSIS_SCHEME.criteria)).toBe(true);
  });
});

describe('guideCsis conditions', () => {
  it('finds no blocker for an eligible student and never guarantees anything', () => {
    const j = guideCsis(ELIGIBLE, { now: TODAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.award.amountToStudent).toBeNull();
  });

  it('applies the income limit of Rs 4.5 lakh and points the next band at PM-Vidyalaxmi', () => {
    expect(status(guideCsis({ ...ELIGIBLE, familyIncomeBand: '4.5-to-8-lakh' }, { now: TODAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsis({ ...ELIGIBLE, familyIncomeBand: 'above-8-lakh' }, { now: TODAY }), 'family-income')).toBe(CRITERION_STATUS.NOT_MET);
    const j = guideCsis({ ...ELIGIBLE, familyIncomeBand: '4.5-to-8-lakh' }, { now: TODAY });
    expect(j.overall).toBe(OVERALL.BLOCKED);
    expect(j.criteria.find((c) => c.id === 'family-income').note).toMatch(/PM-Vidyalaxmi guide/);
    expect(j.award.note).toMatch(/3% interest subvention under PM-Vidyalaxmi/);
    expect(guideCsis(ELIGIBLE, { now: TODAY }).award.note).toBeNull();
  });

  it('asks about family income and not about an EWS certificate', () => {
    const j = guideCsis({}, { now: TODAY });
    expect(j.criteria.find((c) => c.id === 'family-income').note).toMatch(/not an EWS certificate/);
    expect(j.warnings.join(' ')).toMatch(/not an EWS certificate/);
  });

  it('is blocked when the loan is not disbursed, the course is not technical or professional, or the course is outside India', () => {
    expect(status(guideCsis({ ...ELIGIBLE, loanSanctionedAndDisbursed: false }, { now: TODAY }), 'loan-disbursed')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsis({ ...ELIGIBLE, courseKind: 'other' }, { now: TODAY }), 'technical-professional-course')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideCsis({ ...ELIGIBLE, studyInIndia: false }, { now: TODAY }), 'technical-professional-course')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('accepts each accreditation route and blocks an institute with none', () => {
    for (const a of ['naac-institute', 'nba-programme', 'ini-or-cftf', 'regulator-approved']) {
      expect(status(guideCsis({ ...ELIGIBLE, instituteAccreditation: a }, { now: TODAY }), 'accredited-institute')).toBe(CRITERION_STATUS.MET);
    }
    expect(status(guideCsis({ ...ELIGIBLE, instituteAccreditation: 'none' }, { now: TODAY }), 'accredited-institute')).toBe(CRITERION_STATUS.NOT_MET);
  });

  it('excludes management and NRI quota and any other scholarship, subvention or fee reimbursement', () => {
    for (const q of ['management', 'nri', 'other']) expect(status(guideCsis({ ...ELIGIBLE, admissionQuota: q }, { now: TODAY }), 'merit-admission')).toBe(CRITERION_STATUS.NOT_MET);
    const j = guideCsis({ ...ELIGIBLE, noOtherScholarshipOrSubvention: false }, { now: TODAY });
    expect(status(j, 'no-other-help')).toBe(CRITERION_STATUS.NOT_MET);
    expect(j.criteria.find((c) => c.id === 'no-other-help').note).toMatch(/Ask the bank/);
  });

  it('keeps every unanswered or unrecognised answer unknown instead of guessing', () => {
    const j = guideCsis({}, { now: TODAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    for (const c of j.criteria) expect(c.status).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideCsis({ ...ELIGIBLE, instituteAccreditation: 'maybe' }, { now: TODAY }), 'accredited-institute')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideCsis({ ...ELIGIBLE, courseKind: undefined }, { now: TODAY }), 'technical-professional-course')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideCsis({ ...ELIGIBLE, familyIncomeBand: 'rich' }, { now: TODAY }), 'family-income')).toBe(CRITERION_STATUS.UNKNOWN);
  });
});

describe('benefit', () => {
  it('describes interest only, full during the moratorium, on principal up to Rs 10 lakh, with no beneficiary limit and no invented amount', () => {
    const a = guideCsis(ELIGIBLE, { now: TODAY }).award;
    expect(a).toMatchObject({ kind: 'interest-subsidy', repayable: false, coversInterestOnly: true, loanPrincipalUpToRupees: 1000000, familyIncomeUpToRupees: 450000, beneficiaryLimit: 'none stated' });
    expect(a.moratorium).toBe('Course period plus one year');
    expect(a.amountToStudent).toBeNull();
    expect(guideCsis(ELIGIBLE, { now: TODAY }).warnings.join(' ')).toMatch(/You still repay the loan principal/);
  });
});

describe('documents', () => {
  it('lists only the income proof the manual names, and says no other document is named', () => {
    const docs = guideCsis(ELIGIBLE, { now: TODAY }).documents;
    expect(docs.map((d) => d.id)).toEqual(['income-proof', 'other-documents-unlisted']);
    expect(docs[1].label).toMatch(/name no other document/);
  });

  it('uses the income proof alone for a later-year claim and warns about a claim with no earlier award', () => {
    const j = guideCsis(ELIGIBLE, { now: TODAY, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.documents.map((d) => d.id)).toEqual(['income-proof']);
    expect(j.mode).toBe('renewal');
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
  });

  it('marks documents ready only when the student says so and prints a checklist with the official pages', () => {
    const j = guideCsis(ELIGIBLE, { now: TODAY, haveDocuments: ['income-proof'] });
    expect(j.documents.find((d) => d.id === 'income-proof').ready).toBe(true);
    expect(j.nextSteps.join(' ')).not.toMatch(/Get 1 document/);
    const text = printableChecklist(j);
    expect(text).toMatch(/\[x\] Income certificate issued by a public authority/);
    expect(text).toMatch(/https:\/\/pmvidyalaxmi\.co\.in\//);
  });
});

describe('claim window and timeline', () => {
  const at = (iso, p = ELIGIBLE) => guideCsis(p, { now: new Date(iso) });

  it('is not yet open before 1 September 2026 and open from its first minute (India time)', () => {
    const before = at('2026-08-31T23:59:00+05:30');
    expect(before.cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(before.nextSteps.join(' ')).toMatch(/opens on 2026-09-01/);
    expect(at('2026-09-01T00:00:00+05:30').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('is open to the last minute of 31 December 2026 and closed after it, so an expired window never looks active', () => {
    expect(at('2026-12-31T23:59:00+05:30').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const closed = at('2027-01-01T00:00:00+05:30');
    expect(closed.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.nextSteps.join(' ')).toMatch(/closed and no new one is announced/);
    expect(closed.closingSoon).toBe(false);
    expect(at('2026-12-31T19:00:00Z').cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('flags closing soon in the last 14 days only, and tells the student to ask the bank', () => {
    expect(CLOSING_SOON_DAYS).toBe(14);
    expect(at('2026-12-17T10:00:00+05:30').closingSoon).toBe(true);
    expect(at('2026-12-16T10:00:00+05:30').closingSoon).toBe(false);
    const open = at('2026-12-05T10:00:00+05:30');
    expect(open.nextSteps.join(' ')).toMatch(/Ask your loan-financing bank to submit the claim/);
    expect(open.claimWindowOnly).toBe(true);
    expect(open.scheme.cycleLabel).toMatch(/PM-USP CSIS and PM-Vidyalaxmi/);
  });

  it('says the notice does not state which loan years the window covers', () => {
    expect(at('2026-12-05T10:00:00+05:30').warnings.join(' ')).toMatch(/does not say which loan years it covers/);
  });

  it('records the student\'s own stage only through the allowed transitions', () => {
    let app = { stage: 'not_announced' };
    app = transitionApplication(app, 'open');
    app = transitionApplication(app, 'grievance');
    expect(app.trail).toHaveLength(2);
    expect(() => transitionApplication({ stage: 'closed' }, 'selected')).toThrow(/cannot move/);
    expect(guideCsis(ELIGIBLE, { now: TODAY, application: { stage: 'grievance' } }).nextSteps.join(' ')).toMatch(/Initiate Grievance/);
  });
});

describe('guidance, privacy and safety', () => {
  it('removes identity, bank, loan account, caste, religion, contact and upload answers and never echoes them', () => {
    const j = guideCsis({ ...ELIGIBLE, aadhaarNumber: '123412341234', bankAccountNumber: '9988776655', loanAccountNo: 'L-1', category: 'EWS', religion: 'x', mobile: '9999999999', otp: '123456', uploadedIncomeCertificate: 'a.pdf' }, { now: TODAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccountNumber', 'category', 'loanAccountNo', 'mobile', 'otp', 'religion', 'uploadedIncomeCertificate'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|9988776655|9999999999|123456/);
  });

  it('warns about Aadhaar on the portal, about agents, and that the bank submits the claim', () => {
    const w = guideCsis(ELIGIBLE, { now: TODAY }).warnings.join(' ');
    expect(w).toMatch(/Aadhaar is mandatory/);
    expect(w).toMatch(/do not pay an agent/);
    expect(w).toMatch(/approach your loan financing bank\/branch/);
    expect(w).toMatch(/could not be read/);
  });

  it('gives the helpdesk and the record-correction steps and the rejection reasons', () => {
    const j = guideCsis(ELIGIBLE, { now: TODAY });
    expect(j.helpdesk.tollFree).toBe('1800 1031');
    expect(j.recordChecks.map((r) => r.label).join(' ')).toMatch(/allotment letter/);
    expect(j.rejectionReasons.join(' ')).toMatch(/not submitted by the bank/);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(CSIS_SCHEME);
    expect(f.portalReachable).toBe(false);
    expect(f.officialPages).toHaveLength(CSIS_SCHEME.sources.length);
    for (const url of f.officialPages) expect(url).toMatch(OFFICIAL);
  });
});

describe('source freshness and reviewed changes', () => {
  const patch = { cycle: { ...CSIS_SCHEME.cycle, label: 'Claim window for a later year (test data)', opensOn: '2027-09-01', studentApplicationUntil: '2027-12-31' } };
  const meta = { author: 'maintainer-a', reviewer: 'maintainer-b', reason: 'New window notice', verifiedOn: '2027-09-02' };

  it('warns when the record was last checked long ago', () => {
    expect(sourceFreshness(CSIS_SCHEME, TODAY).fresh).toBe(true);
    const old = guideCsis(ELIGIBLE, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(old.freshness.fresh).toBe(false);
    expect(old.warnings.join(' ')).toMatch(/Last checked \d+ days ago/);
  });

  it('records a new window only through a reviewed change that cites a gov.in source, and keeps the old window in the history', () => {
    const next = applyReviewedChange(CSIS_SCHEME, patch, { ...meta, sourceUrl: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2294003' });
    expect(next.version).toBe(2);
    expect(next.cycle.opensOn).toBe('2027-09-01');
    expect(next.history[0].before.cycle.opensOn).toBe('2026-09-01');
    expect(CSIS_SCHEME.cycle.opensOn).toBe('2026-09-01');
  });

  it('refuses a change without a second reviewer, without a gov.in source or with an impossible date', () => {
    expect(() => applyReviewedChange(CSIS_SCHEME, patch, { ...meta, reviewer: 'maintainer-a', sourceUrl: 'https://www.pib.gov.in/x' })).toThrow(/different person/);
    expect(() => applyReviewedChange(CSIS_SCHEME, patch, { ...meta, sourceUrl: 'https://pmvidyalaxmi.co.in/' })).toThrow(/official source URL/);
    expect(() => applyReviewedChange(CSIS_SCHEME, { cycle: { ...patch.cycle, opensOn: '2027-02-30' } }, { ...meta, sourceUrl: 'https://www.pib.gov.in/x' })).toThrow(/real YYYY-MM-DD/);
  });

  it('lets a reviewer mark the guideline as no longer current', () => {
    const stale = applyReviewedChange(CSIS_SCHEME, { guidelineIsCurrent: false, guidelineVersion: 'Superseded (test data)' }, { ...meta, sourceUrl: 'https://www.pib.gov.in/x' });
    expect(stale.guidelineIsCurrent).toBe(false);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision makers and uses no AICTE or misleading wording', () => {
    const j = guideCsis(ELIGIBLE, { now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: false } });
    const text = [j.disclaimer, ...j.nextSteps, CSIS_SCHEME.applyStep, CSIS_SCHEME.renewStep].join(' ');
    expect(j.disclaimer).toMatch(/Only .+ can decide eligibility, selection and payment/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).toMatch(/PM-Vidyalaxmi portal/);
    expect(text).not.toMatch(/National Scholarship Portal/);
    expect(text).not.toMatch(/apply (on|for) (the )?(a )?scholarship/i);
    expect(j.disclaimer).toMatch(/bank/);
  });
});
