import { describe, it, expect } from 'vitest';
import {
  APPLICATION_STAGES,
  CRITERION_STATUS,
  CYCLE_PHASES,
  OVERALL,
  applyReviewedChange,
  cyclePhase,
  documentChecklist,
  evaluateCriteria,
  guideJourney,
  istDate,
  overallFrom,
  portalFallback,
  printableChecklist,
  schemeWording,
  sanitizeProfile,
  sourceFreshness,
  transitionApplication,
} from './aicteScholarshipJourneyCore.js';

// Test fixtures, not real data: two made-up cycles so that an academic-year change can be tested.
const CYCLE_A = {
  label: 'Test cycle A',
  opensOn: '2030-06-01',
  studentApplicationUntil: '2030-12-31',
  defectCorrectionUntil: '2031-01-15',
  instituteVerificationUntil: '2031-01-15',
  officerVerificationUntil: '2031-01-31',
};
const CYCLE_B = { ...CYCLE_A, label: 'Test cycle B', opensOn: '2031-06-01', studentApplicationUntil: '2031-11-30' };

const SCHEME = {
  id: 'test-scheme',
  name: 'Test scheme',
  version: 1,
  lastVerifiedOn: '2030-05-01',
  guidelineVersion: 'Test 2030',
  guidelineIsCurrent: true,
  cycle: CYCLE_A,
  sources: [{ label: 'Official page', url: 'https://scholarships.gov.in/x', readOn: '2030-05-01' }],
  criteria: [
    { id: 'a', label: 'Condition A', test: (p) => (typeof p.a === 'boolean' ? p.a : undefined), source: 's1', whenNotMet: 'A fails', whenUnknown: 'Say A' },
    { id: 'b', label: 'Condition B', test: (p) => { if (p.b === 'throw') throw new Error('x'); return typeof p.b === 'boolean' ? p.b : undefined; }, source: 's2', whenNotMet: 'B fails', whenUnknown: 'Say B' },
  ],
  documentRoutes: {
    default: [{ id: 'income', label: 'Income certificate', issuedBy: 'State', source: 's' }],
    one: [{ id: 'cert', label: 'Certificate', issuedBy: null, source: 's' }],
    renewal: [{ id: 'promo', label: 'Promotion proof', issuedBy: 'Institute', source: 's' }],
  },
  warnings: ['Never pay an agent.'],
  award: () => ({ amountPerYearRupees: 1 }),
};
const at = (iso) => new Date(iso);

describe('sanitizeProfile', () => {
  it('keeps yes/no and short-choice answers and trims strings', () => {
    const { profile, redacted } = sanitizeProfile({ isGirl: true, level: '  degree  ', yearOfStudy: 2 });
    expect(profile).toEqual({ isGirl: true, level: 'degree', yearOfStudy: 2 });
    expect(redacted).toEqual([]);
  });

  it('removes identifiers, credentials, bank, caste, religion and medical details', () => {
    const bad = ['aadhaarNumber', 'Aadhar', 'panCard', 'password', 'otp', 'bankAccountNo', 'ifsc', 'casteCertificate', 'religion', 'diagnosis', 'udidNumber', 'mobile', 'email', 'homeAddress', 'fullName', 'dob', 'uploadedDocument'];
    const input = Object.fromEntries(bad.map((k) => [k, 'x']));
    const { profile, redacted } = sanitizeProfile({ ...input, level: 'degree' });
    expect(profile).toEqual({ level: 'degree' });
    expect(redacted.sort()).toEqual([...bad].sort());
  });

  it('matches short words only as the whole word or a prefix, so ordinary answers are kept', () => {
    const { profile } = sanitizeProfile({ spinning: 1, company: 2, hotpot: 3 });
    expect(Object.keys(profile).sort()).toEqual(['company', 'hotpot', 'spinning']);
  });

  it('rejects input that is not an object', () => {
    for (const v of [null, undefined, 5, 'x', []]) expect(() => sanitizeProfile(v)).toThrow(TypeError);
  });
});

describe('istDate', () => {
  it('uses the calendar date in India', () => {
    expect(istDate(at('2030-12-31T18:29:59Z'))).toBe('2030-12-31');
    expect(istDate(at('2030-12-31T18:30:00Z'))).toBe('2031-01-01');
    expect(istDate(at('2030-12-31T00:00:00Z'))).toBe('2030-12-31');
  });
  it('rejects an invalid date', () => {
    expect(() => istDate('not a date')).toThrow(TypeError);
  });
});

describe('cyclePhase', () => {
  it('is not announced when the cycle has no dates, and never assumes a window', () => {
    expect(cyclePhase(null, at('2030-07-01T00:00:00Z')).phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(cyclePhase({ label: 'x', opensOn: null }, at('2030-07-01T00:00:00Z')).phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
  });

  it('is not yet open before the first day, and counts the days to it', () => {
    const r = cyclePhase(CYCLE_A, at('2030-05-30T10:00:00Z'));
    expect(r.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(r.daysLeft).toBe(2);
    expect(r.nextDate).toBe('2030-06-01');
  });

  it('is open on the first day and on the last day, to the end of that day in India', () => {
    expect(cyclePhase(CYCLE_A, at('2030-06-01T00:00:00+05:30')).phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    const last = cyclePhase(CYCLE_A, at('2030-12-31T23:59:59+05:30'));
    expect(last.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(last.daysLeft).toBe(0);
  });

  it('moves on at the first moment of the next day in India', () => {
    const r = cyclePhase(CYCLE_A, at('2031-01-01T00:00:00+05:30'));
    expect(r.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(r.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(r.daysLeft).toBe(14);
  });

  it('reports every window that is open on the same day', () => {
    const r = cyclePhase(CYCLE_A, at('2031-01-15T12:00:00+05:30'));
    expect(r.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    const next = cyclePhase(CYCLE_A, at('2031-01-16T12:00:00+05:30'));
    expect(next.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(next.windows).toEqual({ student: false, defect: false, institute: false, officer: true });
  });

  it('is closed after the last step, so an expired cycle is never shown as open', () => {
    expect(cyclePhase(CYCLE_A, at('2031-01-31T23:59:59+05:30')).phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    const closed = cyclePhase(CYCLE_A, at('2031-02-01T00:00:00+05:30'));
    expect(closed.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.daysLeft).toBeNull();
  });

  it('handles an academic-year change: the next cycle opens after the last one closed', () => {
    const day = at('2031-06-02T09:00:00+05:30');
    expect(cyclePhase(CYCLE_A, day).phase).toBe(CYCLE_PHASES.CLOSED);
    expect(cyclePhase(CYCLE_B, day).phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('rejects a date that is not YYYY-MM-DD', () => {
    expect(() => cyclePhase({ ...CYCLE_A, studentApplicationUntil: '31-12-2030' }, at('2030-07-01T00:00:00Z'))).toThrow(RangeError);
    expect(() => cyclePhase({ ...CYCLE_A, defectCorrectionUntil: '2031-02-30' }, at('2030-07-01T00:00:00Z'))).toThrow(RangeError);
  });

  it('skips a step whose date is not published instead of guessing it', () => {
    const partial = { ...CYCLE_A, defectCorrectionUntil: null, instituteVerificationUntil: null };
    expect(cyclePhase(partial, at('2031-01-05T00:00:00+05:30')).phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
  });
});

describe('sourceFreshness', () => {
  it('is fresh within the age limit', () => {
    expect(sourceFreshness({ lastVerifiedOn: '2030-05-01' }, at('2030-06-01T00:00:00Z')).fresh).toBe(true);
  });
  it('is stale after the limit, and says how old it is', () => {
    const r = sourceFreshness({ lastVerifiedOn: '2030-01-01' }, at('2030-09-01T00:00:00Z'));
    expect(r.fresh).toBe(false);
    expect(r.ageDays).toBe(243);
    expect(r.reason).toMatch(/243 days ago/);
  });
  it('is not fresh without a date or with a date in the future', () => {
    expect(sourceFreshness({}).fresh).toBe(false);
    expect(sourceFreshness({ lastVerifiedOn: 'soon' }).fresh).toBe(false);
    expect(sourceFreshness({ lastVerifiedOn: '2031-01-01' }, at('2030-01-01T00:00:00Z')).reason).toMatch(/future/);
  });
  it('respects a custom limit', () => {
    expect(sourceFreshness({ lastVerifiedOn: '2030-05-01' }, at('2030-05-20T00:00:00Z'), 10).fresh).toBe(false);
  });
});

describe('criteria', () => {
  it('marks each condition met, not met or unknown, with the note for the case', () => {
    const r = evaluateCriteria(SCHEME, { a: true, b: false });
    expect(r.map((c) => c.status)).toEqual([CRITERION_STATUS.MET, CRITERION_STATUS.NOT_MET]);
    expect(r[1].note).toBe('B fails');
    expect(r[0].note).toBeNull();
    const u = evaluateCriteria(SCHEME, {});
    expect(u.map((c) => c.status)).toEqual([CRITERION_STATUS.UNKNOWN, CRITERION_STATUS.UNKNOWN]);
    expect(u[0].note).toBe('Say A');
  });

  it('treats a rule that throws as unknown, never as met', () => {
    expect(evaluateCriteria(SCHEME, { a: true, b: 'throw' })[1].status).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('is blocked when any condition fails, incomplete when one is unknown, and never a guarantee', () => {
    expect(overallFrom(evaluateCriteria(SCHEME, { a: false }))).toBe(OVERALL.BLOCKED);
    expect(overallFrom(evaluateCriteria(SCHEME, { a: true }))).toBe(OVERALL.INCOMPLETE);
    expect(overallFrom(evaluateCriteria(SCHEME, { a: true, b: true }))).toBe(OVERALL.NO_BLOCKER_FOUND);
  });
});

describe('documentChecklist', () => {
  it('uses the route of the student, the default route otherwise, and the renewal list for a renewal', () => {
    expect(documentChecklist(SCHEME, { route: 'one' }).map((d) => d.id)).toEqual(['cert']);
    expect(documentChecklist(SCHEME, {}).map((d) => d.id)).toEqual(['income']);
    expect(documentChecklist(SCHEME, { route: 'one' }, [], true).map((d) => d.id)).toEqual(['promo']);
  });
  it('marks the documents the student already has, and reports a missing one as not ready', () => {
    const list = documentChecklist(SCHEME, {}, ['income']);
    expect(list[0].ready).toBe(true);
    expect(documentChecklist(SCHEME, {}, [])[0].ready).toBe(false);
  });
  it('returns an empty list for a scheme with no routes', () => {
    expect(documentChecklist({}, {})).toEqual([]);
  });
});

describe('guideJourney', () => {
  const now = at('2030-07-01T10:00:00+05:30');

  it('returns the criteria, phase, documents and steps, and never claims a guarantee', () => {
    const j = guideJourney(SCHEME, { a: true, b: true }, { now, haveDocuments: ['income'] });
    expect(j.guarantee).toBe(false);
    expect(j.disclaimer).toMatch(/not a decision/);
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(j.mode).toBe('fresh');
    expect(j.nextSteps[0]).toMatch(/Apply on the National Scholarship Portal/);
    expect(j.award).toEqual({ amountPerYearRupees: 1 });
    expect(j.sources).toEqual(SCHEME.sources);
  });

  it('tells a renewal from a fresh application', () => {
    const j = guideJourney(SCHEME, { a: true, b: true }, { now, application: { isRenewal: true, hasPriorAward: true } });
    expect(j.mode).toBe('renewal');
    expect(j.documents.map((d) => d.id)).toEqual(['promo']);
    expect(j.nextSteps[0]).toMatch(/Renew on the National Scholarship Portal/);
    expect(j.warnings.join(' ')).not.toMatch(/marked as a renewal/);
  });

  it('warns when a renewal is reported without an earlier award', () => {
    const j = guideJourney(SCHEME, {}, { now, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.warnings.join(' ')).toMatch(/marked as a renewal but no earlier award/);
  });

  it('warns about duplicate profiles', () => {
    const j = guideJourney(SCHEME, {}, { now, application: { profileCount: 2 } });
    expect(j.warnings.join(' ')).toMatch(/More than one profile/);
    expect(guideJourney(SCHEME, {}, { now, application: { profileCount: 1 } }).warnings.join(' ')).not.toMatch(/More than one profile/);
  });

  it('lists missing documents in the next steps, with the right count', () => {
    const one = guideJourney(SCHEME, {}, { now });
    expect(one.nextSteps.join(' ')).toMatch(/Get 1 document ready: Income certificate/);
    const none = guideJourney(SCHEME, {}, { now, haveDocuments: ['income'] });
    expect(none.nextSteps.join(' ')).not.toMatch(/ready:/);
  });

  it('says so when a condition is not met, and when the cycle is not announced, not yet open or closed', () => {
    expect(guideJourney(SCHEME, { a: false }, { now }).nextSteps[0]).toMatch(/One condition is not met/);
    expect(guideJourney({ ...SCHEME, cycle: null }, {}, { now }).nextSteps.join(' ')).toMatch(/No application dates are published/);
    expect(guideJourney(SCHEME, {}, { now: at('2030-05-01T00:00:00Z') }).nextSteps.join(' ')).toMatch(/has not opened yet/);
    const closed = guideJourney(SCHEME, {}, { now: at('2031-03-01T00:00:00Z'), haveDocuments: ['income'] });
    expect(closed.nextSteps.join(' ')).toMatch(/cycle is closed/);
    expect(closed.nextSteps.join(' ')).not.toMatch(/ready:/);
  });

  it('describes the steps still open after the student window', () => {
    const j = guideJourney(SCHEME, {}, { now: at('2031-01-05T12:00:00+05:30'), haveDocuments: ['income'] });
    expect(j.nextSteps.join(' ')).toMatch(/New student applications are closed.*correcting an application marked defective, verification by the institute, verification by the nodal officer/);
  });

  it('adds steps for the stage the student reports', () => {
    const base = { now, haveDocuments: ['income'] };
    expect(guideJourney(SCHEME, {}, { ...base, application: { stage: APPLICATION_STAGES.DEFECT_PENDING } }).nextSteps.join(' ')).toMatch(/fix the defect/);
    expect(guideJourney(SCHEME, {}, { ...base, application: { stage: APPLICATION_STAGES.INSTITUTE_VERIFICATION_PENDING } }).nextSteps.join(' ')).toMatch(/verify the application/);
    expect(guideJourney(SCHEME, {}, { ...base, application: { stage: APPLICATION_STAGES.GRIEVANCE } }).nextSteps.join(' ')).toMatch(/grievance route/);
  });

  it('drops sensitive answers, reports that it did, and does not use them', () => {
    const j = guideJourney(SCHEME, { a: true, b: true, aadhaarNumber: '1234', bankAccount: '5678' }, { now });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount']);
    expect(j.warnings.join(' ')).toMatch(/never asks for them/);
    expect(JSON.stringify(j)).not.toMatch(/1234|5678/);
  });

  it('warns about a stale record and about an older guideline', () => {
    const j = guideJourney({ ...SCHEME, guidelineIsCurrent: false, lastVerifiedOn: '2029-01-01' }, {}, { now });
    expect(j.warnings.join(' ')).toMatch(/Test 2030 guideline/);
    expect(j.warnings.join(' ')).toMatch(/days ago/);
    expect(j.freshness.fresh).toBe(false);
  });

  it('works without any input', () => {
    const j = guideJourney(SCHEME, undefined, { now });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
  });
});

describe('printableChecklist', () => {
  it('prints the conditions, the documents, the next steps and the official sources', () => {
    const j = guideJourney(SCHEME, { a: true }, { now: at('2030-07-01T10:00:00+05:30'), haveDocuments: ['income'] });
    const text = printableChecklist(j);
    expect(text).toMatch(/Test scheme \(Test cycle A\)/);
    expect(text).toMatch(/\[x\] Condition A/);
    expect(text).toMatch(/\[ \] Condition B \(not known yet\)/);
    expect(text).toMatch(/\[x\] Income certificate - State/);
    expect(text).toMatch(/https:\/\/scholarships\.gov\.in\/x/);
  });
  it('says when the cycle is not announced', () => {
    expect(printableChecklist(guideJourney({ ...SCHEME, cycle: null }, {}))).toMatch(/cycle not announced/);
  });
});

describe('transitionApplication', () => {
  it('moves along the allowed flow and writes each step to the trail', () => {
    let app = { stage: APPLICATION_STAGES.NOT_ANNOUNCED };
    app = transitionApplication(app, APPLICATION_STAGES.OPEN, { at: '2030-06-02T00:00:00Z', note: 'applied' });
    app = transitionApplication(app, APPLICATION_STAGES.INSTITUTE_VERIFICATION_PENDING, { at: '2030-06-03T00:00:00Z' });
    app = transitionApplication(app, APPLICATION_STAGES.SELECTED);
    app = transitionApplication(app, APPLICATION_STAGES.SANCTIONED);
    app = transitionApplication(app, APPLICATION_STAGES.PAYMENT_PENDING);
    expect(app.stage).toBe('payment_pending');
    expect(app.trail.map((t) => `${t.from}>${t.to}`)).toEqual([
      'not_announced>open', 'open>institute_verification_pending', 'institute_verification_pending>selected', 'selected>sanctioned', 'sanctioned>payment_pending',
    ]);
    expect(app.trail[0]).toMatchObject({ at: '2030-06-02T00:00:00Z', note: 'applied' });
  });

  it('allows going back to fix a defect and raising a grievance', () => {
    let app = transitionApplication({ stage: 'open' }, 'defect_pending');
    app = transitionApplication(app, 'open');
    app = transitionApplication(app, 'grievance');
    expect(app.stage).toBe('grievance');
  });

  it('refuses a jump the flow does not allow, and an unknown stage', () => {
    expect(() => transitionApplication({ stage: 'open' }, 'payment_pending')).toThrow(/cannot move from open to payment_pending/);
    expect(() => transitionApplication({ stage: 'open' }, 'nonsense')).toThrow(/Unknown stage/);
    expect(() => transitionApplication({ stage: 'closed' }, 'open')).toThrow(RangeError);
  });

  it('starts from not_announced, does not change the input and limits the note', () => {
    const start = { trail: [] };
    const next = transitionApplication(start, 'open', { note: 'x'.repeat(500) });
    expect(start.stage).toBeUndefined();
    expect(next.trail[0].from).toBe('not_announced');
    expect(next.trail[0].note).toHaveLength(200);
  });
});

describe('applyReviewedChange', () => {
  const ok = { author: 'asha', reviewer: 'ravi', reason: 'New cycle published', verifiedOn: '2031-05-20', sourceUrl: 'https://scholarships.gov.in/All-Scholarships' };

  it('applies a reviewed change, bumps the version and keeps the old values in the history', () => {
    const next = applyReviewedChange(SCHEME, { cycle: CYCLE_B }, ok);
    expect(next.version).toBe(2);
    expect(next.cycle.label).toBe('Test cycle B');
    expect(next.lastVerifiedOn).toBe('2031-05-20');
    expect(next.history).toHaveLength(1);
    expect(next.history[0]).toMatchObject({ version: 2, author: 'asha', reviewer: 'ravi', changed: ['cycle'] });
    expect(next.history[0].before.cycle.label).toBe('Test cycle A');
    expect(SCHEME.version).toBe(1);
    expect(SCHEME.cycle.label).toBe('Test cycle A');
  });

  it('keeps the history across several changes, so an academic-year transition can be traced', () => {
    const v2 = applyReviewedChange(SCHEME, { cycle: CYCLE_B }, ok);
    const v3 = applyReviewedChange(v2, { guidelineVersion: 'Test 2031' }, { ...ok, verifiedOn: '2031-05-21' });
    expect(v3.version).toBe(3);
    expect(v3.history.map((h) => h.version)).toEqual([2, 3]);
  });

  it('needs a reviewer who is a different person from the author', () => {
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, reviewer: 'Asha ' })).toThrow(/different person/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, reviewer: '' })).toThrow(/author and a reviewer/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, author: undefined })).toThrow(/author and a reviewer/);
  });

  it('needs a reason, an official source and a verification date', () => {
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, reason: '  ' })).toThrow(/reason/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, sourceUrl: 'https://example.com/x' })).toThrow(/official source/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, sourceUrl: 'http://scholarships.gov.in/x' })).toThrow(/official source/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, sourceUrl: 'https://gov.in.evil.com/x' })).toThrow(/official source/);
    expect(() => applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, verifiedOn: '20/05/2031' })).toThrow(RangeError);
  });

  it('accepts a nic.in source and a sub-domain of gov.in', () => {
    expect(applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, sourceUrl: 'https://aicte.gov.in/schemes' }).version).toBe(2);
    expect(applyReviewedChange(SCHEME, { cycle: CYCLE_B }, { ...ok, sourceUrl: 'https://www.nic.in/x' }).version).toBe(2);
  });

  it('refuses fields that are not meant to change, and a bad patch', () => {
    expect(() => applyReviewedChange(SCHEME, { criteria: [] }, ok)).toThrow(/cannot be changed/);
    expect(() => applyReviewedChange(SCHEME, { id: 'other' }, ok)).toThrow(/cannot be changed/);
    expect(() => applyReviewedChange(SCHEME, null, ok)).toThrow(TypeError);
    expect(() => applyReviewedChange(SCHEME, [], ok)).toThrow(TypeError);
  });

  it('refuses a cycle date that is not a real date, and allows an unknown (null) date', () => {
    expect(() => applyReviewedChange(SCHEME, { cycle: { ...CYCLE_B, opensOn: '2031-13-01' } }, ok)).toThrow(RangeError);
    expect(applyReviewedChange(SCHEME, { cycle: { ...CYCLE_B, officerVerificationUntil: null } }, ok).cycle.officerVerificationUntil).toBeNull();
  });
});

describe('portalFallback', () => {
  it('points only at the official pages and gives no dates or phone numbers', () => {
    const f = portalFallback(SCHEME);
    expect(f.portalReachable).toBe(false);
    expect(f.officialPages).toEqual(['https://scholarships.gov.in/x']);
    expect(f.steps.join(' ')).toMatch(/Do not pay an agent/);
    expect(f.steps.join(' ')).not.toMatch(/\d{4}-\d{2}-\d{2}|\+?\d{10}/);
  });
});

describe('wording that depends on the scheme', () => {
  const now = at('2030-07-01T10:00:00+05:30');

  it('keeps the National Scholarship Portal and AICTE wording when the scheme does not say otherwise', () => {
    const w = schemeWording(SCHEME);
    expect(w.apply).toBe('Apply on the National Scholarship Portal, then ask your institute to verify the application.');
    expect(w.renew).toMatch(/^Renew on the National Scholarship Portal with the promotion certificate/);
    expect(w.disclaimer).toBe('This is guidance from published rules, not a decision. Only the National Scholarship Portal and AICTE can decide eligibility, selection and payment.');
  });

  it('uses the portal and the deciding body named by the scheme', () => {
    const scheme = { ...SCHEME, applyOn: 'the Example Board portal', decidedBy: 'the Example Board' };
    const j = guideJourney(scheme, { a: true, b: true }, { now, haveDocuments: ['income'] });
    expect(j.nextSteps[0]).toBe('Apply on the Example Board portal, then ask your institute to verify the application.');
    expect(j.disclaimer).toBe('This is guidance from published rules, not a decision. Only the Example Board can decide eligibility, selection and payment.');
    expect(JSON.stringify(j)).not.toMatch(/AICTE|National Scholarship Portal/);
    const renewal = guideJourney(scheme, {}, { now, application: { isRenewal: true, hasPriorAward: true } });
    expect(renewal.nextSteps[0]).toMatch(/^Renew on the Example Board portal/);
  });

  it('lets a scheme replace the whole apply and renew sentence', () => {
    const scheme = { ...SCHEME, applyStep: 'Fill in the paper form and send it to the district office.', renewStep: 'Send the renewal letter.' };
    expect(guideJourney(scheme, {}, { now }).nextSteps[0]).toBe('Fill in the paper form and send it to the district office.');
    expect(guideJourney(scheme, {}, { now, application: { isRenewal: true, hasPriorAward: true } }).nextSteps[0]).toBe('Send the renewal letter.');
  });
});

describe('document routes', () => {
  it('does not read a route from Object.prototype', () => {
    for (const route of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(documentChecklist(SCHEME, { route }).map((d) => d.id)).toEqual(['income']);
    }
  });
});
