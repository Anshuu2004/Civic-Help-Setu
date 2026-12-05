import { describe, it, expect } from 'vitest';
import {
  NSP_LIFECYCLE_SCHEME,
  SCHEME_WINDOWS,
  CLOSING_SOON_DAYS,
  guideNspLifecycle,
  resolveWindow,
  windowPhase,
  portalFallback,
  printableChecklist,
} from './issue2331NspApplicationLifecycleService.js';
import { APPLICATION_STAGES, CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness, transitionApplication } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const READY = {
  hasOtr: true,
  instituteRegisteredOnNsp: true,
  instituteSelectedCorrectly: true,
  atMostOneMeritScheme: true,
  applicationFinalSubmitted: true,
  profileRefreshedFromOtr: true,
  defectKind: 'none',
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const GOV = /^https:\/\/(scholarships|nsp|pfms)\.(gov|nic)\.in\//;
const at = (iso, window, extra = {}) => guideNspLifecycle(READY, { now: new Date(iso), window, ...extra });

describe('lifecycle record', () => {
  it('points every rule, document, stage and source at an official https gov.in or nic.in page', () => {
    for (const c of NSP_LIFECYCLE_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const route of Object.values(NSP_LIFECYCLE_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of Object.values(NSP_LIFECYCLE_SCHEME.stages)) expect(s.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const w of NSP_LIFECYCLE_SCHEME.withdrawal) expect(w.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of NSP_LIFECYCLE_SCHEME.sources) expect(s.url).toMatch(GOV);
  });

  it('marks the pages not read, and the older SOP as older', () => {
    expect(NSP_LIFECYCLE_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual(['https://nsp.gov.in/grievanceregistration/', 'https://pfms.nic.in/SitePages/KnowYourPayment_Dw_NewNew.aspx']);
    expect(NSP_LIFECYCLE_SCHEME.guidelineVersion).toMatch(/SOP v1\.0 of 24 July 2019, which is older/);
    expect(NSP_LIFECYCLE_SCHEME.sources.find((s) => /Standard Operating/.test(s.label)).label).toMatch(/older than the FAQ/);
  });

  it('has no dates of its own, so no scheme window is ever assumed', () => {
    for (const [k, v] of Object.entries(NSP_LIFECYCLE_SCHEME.cycle)) if (k !== 'label') expect(v).toBeNull();
    const j = guideNspLifecycle(READY, { now: TODAY });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(j.nextSteps.join(' ')).toMatch(/No scheme dates are chosen/);
    expect(j.closingSoon).toBe(false);
  });

  it('models every stage of the timeline with a meaning, an action and a source', () => {
    expect(Object.keys(NSP_LIFECYCLE_SCHEME.stages).sort()).toEqual(Object.values(APPLICATION_STAGES).sort());
    for (const s of Object.values(NSP_LIFECYCLE_SCHEME.stages)) {
      expect(s.meaning.length).toBeGreaterThan(10);
      expect(s.studentCan.length).toBeGreaterThan(10);
    }
    expect(NSP_LIFECYCLE_SCHEME.stages.selected.meaning).toMatch(/not in the documents read/);
  });

  it('is a process journey with no amount and says incentives and loan interest support are not explained here', () => {
    expect(NSP_LIFECYCLE_SCHEME.kind).toBe('process-journey');
    expect(NSP_LIFECYCLE_SCHEME.award().amountRupees).toBeNull();
    expect(NSP_LIFECYCLE_SCHEME.kinds.map((k) => k.id)).toEqual(['scholarship', 'incentive', 'education-loan-interest-support']);
  });

  it('is frozen, including the window fixtures', () => {
    expect(Object.isFrozen(NSP_LIFECYCLE_SCHEME)).toBe(true);
    expect(Object.isFrozen(NSP_LIFECYCLE_SCHEME.stages)).toBe(true);
    expect(Object.isFrozen(SCHEME_WINDOWS)).toBe(true);
    expect(Object.isFrozen(SCHEME_WINDOWS['typical-2026-27'])).toBe(true);
  });
});

describe('conditions and checks', () => {
  it('finds no blocker when the application is in order, and never promises selection or payment', () => {
    const j = guideNspLifecycle(READY, { now: TODAY, window: 'typical-2026-27' });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.award.amountRupees).toBeNull();
    expect(j.warnings.join(' ')).toMatch(/Verification does not mean selection and does not promise payment/);
  });

  it('flags each failed check with the fix from the official pages', () => {
    const cases = [
      [{ hasOtr: false }, 'otr-ready'],
      [{ instituteRegisteredOnNsp: false }, 'institute-on-nsp'],
      [{ instituteSelectedCorrectly: false }, 'right-institute'],
      [{ atMostOneMeritScheme: false }, 'merit-limit'],
      [{ applicationFinalSubmitted: false }, 'final-submitted'],
      [{ profileRefreshedFromOtr: false }, 'profile-in-sync'],
    ];
    for (const [change, id] of cases) {
      const j = guideNspLifecycle({ ...READY, ...change }, { now: TODAY, window: 'typical-2026-27' });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
      expect(j.criteria.find((c) => c.id === id).note.length).toBeGreaterThan(20);
    }
  });

  it('says the institute added to NSP is requested through a nodal officer, the wrong institute needs a defect, and the extra merit scheme must be withdrawn', () => {
    const note = (change, id) => guideNspLifecycle({ ...READY, ...change }, { now: TODAY }).criteria.find((c) => c.id === id).note;
    expect(note({ instituteRegisteredOnNsp: false }, 'institute-on-nsp')).toMatch(/district or state nodal officer/);
    expect(note({ instituteSelectedCorrectly: false }, 'right-institute')).toMatch(/marked defective by the selected institute/);
    expect(note({ atMostOneMeritScheme: false }, 'merit-limit')).toMatch(/Withdraw the extra application/);
    expect(note({ profileRefreshedFromOtr: false }, 'profile-in-sync')).toMatch(/withdraw it and submit a fresh one while the scheme date is still open/);
  });

  it('allows a scheme-related defect, and a Basic Information defect only with one active application and an unchanged eligibility', () => {
    const d = (p) => status(guideNspLifecycle({ ...READY, ...p }, { now: TODAY }), 'defect-correctable');
    expect(d({ defectKind: 'none' })).toBe(CRITERION_STATUS.MET);
    expect(d({ defectKind: 'scheme' })).toBe(CRITERION_STATUS.MET);
    expect(d({ defectKind: 'basic-information', onlyOneActiveApplication: true, changeKeepsSchemeEligibility: true })).toBe(CRITERION_STATUS.MET);
    expect(d({ defectKind: 'basic-information', onlyOneActiveApplication: false, changeKeepsSchemeEligibility: true })).toBe(CRITERION_STATUS.NOT_MET);
    expect(d({ defectKind: 'basic-information', onlyOneActiveApplication: true, changeKeepsSchemeEligibility: false })).toBe(CRITERION_STATUS.NOT_MET);
    expect(d({ defectKind: 'basic-information', onlyOneActiveApplication: true })).toBe(CRITERION_STATUS.UNKNOWN);
    expect(d({ defectKind: undefined })).toBe(CRITERION_STATUS.UNKNOWN);
    expect(d({ defectKind: 'something else' })).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('keeps everything unknown for an empty profile', () => {
    const j = guideNspLifecycle({}, { now: TODAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    for (const c of j.criteria) expect(c.status).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('warns about duplicate profiles and about a renewal with no earlier award', () => {
    const dup = guideNspLifecycle(READY, { now: TODAY, application: { profileCount: 2 } });
    expect(dup.warnings.join(' ')).toMatch(/More than one profile is reported/);
    const ren = guideNspLifecycle(READY, { now: TODAY, application: { isRenewal: true, hasPriorAward: false } });
    expect(ren.warnings.join(' ')).toMatch(/no earlier award is reported/);
    expect(ren.mode).toBe('renewal');
  });
});

describe('documents', () => {
  const ids = (route, app) => guideNspLifecycle({ route }, { now: TODAY, application: app }).documents.map((d) => d.id);

  it('lists what the manual says to have ready for a fresh application, and says scheme uploads vary', () => {
    const docs = guideNspLifecycle({}, { now: TODAY }).documents;
    expect(docs.map((d) => d.id)).toEqual(['otr', 'basic-details', 'institute-enrolment', 'class-10', 'class-12', 'competitive-exam', 'ration-card-pppid', 'address', 'domicile', 'udid', 'scheme-uploads']);
    expect(docs.find((d) => d.id === 'scheme-uploads').label).toMatch(/requirements vary by scheme/);
    expect(docs.find((d) => d.id === 'udid').label).toMatch(/UDID portal and consent/);
    expect(ids('fresh')).toHaveLength(docs.length);
  });

  it('uses the defect items for a defect and the renewal items for a renewal', () => {
    expect(ids('defect')).toEqual(['defect-reason', 'corrected-record']);
    expect(ids('fresh', { isRenewal: true, hasPriorAward: true })).toEqual(['previous-award-application', 'previous-year-marks', 'active-account']);
  });

  it('names an issuing authority only where an official page does', () => {
    const docs = guideNspLifecycle({}, { now: TODAY }).documents;
    expect(docs.find((d) => d.id === 'udid').issuedBy).toBe('UDID portal');
    expect(docs.find((d) => d.id === 'domicile').issuedBy).toBeNull();
  });

  it('marks items ready only when the student says so and prints a checklist with official pages', () => {
    const j = guideNspLifecycle({}, { now: TODAY, haveDocuments: ['otr', 'address'] });
    expect(j.documents.filter((d) => d.ready).map((d) => d.id)).toEqual(['otr', 'address']);
    const text = printableChecklist(j);
    expect(text).toMatch(/\[x\] Your OTR number/);
    expect(text).toMatch(/https:\/\/scholarships\.gov\.in\//);
  });
});

describe('scheme windows (AY 2026-27)', () => {
  it('has the windows read from the listing, each ending on a real date, with the opening date first', () => {
    expect(Object.keys(SCHEME_WINDOWS)).toEqual(['typical-2026-27', 'pre-matric-beedi-2026-27', 'pm-yasasvi-2026-27', 'csss-listing-2026-27']);
    for (const w of Object.values(SCHEME_WINDOWS)) {
      expect(w.opensOn <= w.studentApplicationUntil).toBe(true);
      for (const k of ['studentApplicationUntil', 'defectCorrectionUntil', 'instituteVerificationUntil', 'officerVerificationUntil']) expect(w[k]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('is not yet open the day before the opening date and open from its first minute (India time)', () => {
    expect(at('2026-05-31T23:59:00+05:30', 'typical-2026-27').cycle.phase).toBe(CYCLE_PHASES.NOT_YET_OPEN);
    expect(at('2026-06-01T00:00:00+05:30', 'typical-2026-27').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });

  it('keeps the student window open to the last minute of 31 December 2026, then only the later steps', () => {
    const last = at('2026-12-31T23:59:00+05:30', 'typical-2026-27');
    expect(last.cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(last.nextSteps.join(' ')).toMatch(/open until 2026-12-31/);
    const after = at('2027-01-01T00:00:00+05:30', 'typical-2026-27');
    expect(after.cycle.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(after.cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    expect(after.nextSteps.join(' ')).toMatch(/New student applications are closed/);
  });

  it('walks through each closing date of the typical window and shows an expired cycle as closed', () => {
    expect(at('2027-01-15T23:59:00+05:30', 'typical-2026-27').cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
    const officer = at('2027-01-16T00:00:00+05:30', 'typical-2026-27');
    expect(officer.cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(officer.nextSteps.join(' ')).toMatch(/The defect-correction window has closed/);
    expect(officer.nextSteps.join(' ')).toMatch(/Only the nodal officer step is open/);
    expect(at('2027-01-31T23:59:00+05:30', 'typical-2026-27').cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    const closed = at('2027-02-01T00:00:00+05:30', 'typical-2026-27');
    expect(closed.cycle.phase).toBe(CYCLE_PHASES.CLOSED);
    expect(closed.nextSteps.join(' ')).toMatch(/Every step of this scheme's window has closed/);
    expect(closed.closingSoon).toBe(false);
  });

  it('reads the date in India time, not UTC', () => {
    expect(at('2026-12-31T18:29:00Z', 'typical-2026-27').cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(at('2026-12-31T18:30:00Z', 'typical-2026-27').cycle.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
  });

  it('shows correction only on 5 December 2026 for a scheme whose student window closed on 30 November', () => {
    const j = at('2026-12-05T10:00:00+05:30', 'pm-yasasvi-2026-27');
    expect(j.cycle.phase).toBe(CYCLE_PHASES.DEFECT_CORRECTION_ONLY);
    expect(j.cycle.windows).toEqual({ student: false, defect: true, institute: true, officer: true });
  });

  it('shows only the nodal officer step on 5 December 2026 for a scheme whose institute window closed on 30 November', () => {
    const j = at('2026-12-05T10:00:00+05:30', 'pre-matric-beedi-2026-27');
    expect(j.cycle.phase).toBe(CYCLE_PHASES.OFFICER_VERIFICATION_ONLY);
    expect(j.cycle.windows).toEqual({ student: false, defect: false, institute: false, officer: true });
    expect(at('2026-12-16T00:00:00+05:30', 'pre-matric-beedi-2026-27').cycle.phase).toBe(CYCLE_PHASES.CLOSED);
  });

  it('flags closing soon in the last 14 days of an open window only', () => {
    expect(CLOSING_SOON_DAYS).toBe(14);
    expect(at('2026-12-17T10:00:00+05:30', 'typical-2026-27').closingSoon).toBe(true);
    expect(at('2026-12-16T10:00:00+05:30', 'typical-2026-27').closingSoon).toBe(false);
    expect(at('2026-12-05T10:00:00+05:30', 'pm-yasasvi-2026-27').closingSoon).toBe(true);
    expect(at('2027-02-01T10:00:00+05:30', 'typical-2026-27').closingSoon).toBe(false);
    expect(at('2026-05-30T10:00:00+05:30', 'typical-2026-27').closingSoon).toBe(false);
  });

  it('tells the student when two NSP pages disagree about a deadline', () => {
    const j = at('2026-12-05T10:00:00+05:30', 'csss-listing-2026-27');
    expect(j.warnings.join(' ')).toMatch(/Two NSP pages disagree/);
    expect(j.warnings.join(' ')).toMatch(/30-11-2026/);
    expect(at('2026-12-05T10:00:00+05:30', 'typical-2026-27').warnings.join(' ')).not.toMatch(/Two NSP pages disagree/);
  });

  it('accepts a window the maintainer passes in, merges it over the empty cycle, and rejects unknown or impossible ones', () => {
    const custom = { opensOn: '2027-06-01', studentApplicationUntil: '2027-12-31' };
    expect(resolveWindow(custom).defectCorrectionUntil).toBeNull();
    expect(at('2027-07-01T10:00:00+05:30', custom).cycle.phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
    expect(() => resolveWindow('nope')).toThrow(/Unknown scheme window/);
    expect(() => resolveWindow([])).toThrow(/id or an object/);
    expect(() => resolveWindow(42)).toThrow(/id or an object/);
    expect(() => at('2027-07-01T10:00:00+05:30', { opensOn: '2027-02-30', studentApplicationUntil: '2027-12-31' })).toThrow(/real YYYY-MM-DD/);
    expect(resolveWindow()).toBe(NSP_LIFECYCLE_SCHEME.cycle);
    expect(windowPhase('typical-2026-27', new Date('2026-12-05T10:00:00+05:30')).phase).toBe(CYCLE_PHASES.STUDENT_APPLICATION_OPEN);
  });
});

describe('timeline states and the student\'s own stage', () => {
  it('gives the student a next step for every stage', () => {
    for (const stage of Object.values(APPLICATION_STAGES)) {
      const j = guideNspLifecycle(READY, { now: TODAY, window: 'typical-2026-27', application: { stage } });
      expect(j.stage.label.length).toBeGreaterThan(2);
      expect(j.nextSteps.join(' ')).toContain(j.stage.label);
    }
  });

  it('tells a student with a defect how to fix it, and says so when the defect window is not open', () => {
    const open = at('2026-12-05T10:00:00+05:30', 'typical-2026-27', { application: { stage: 'defect_pending' } });
    expect(open.nextSteps.join(' ')).toMatch(/Fill\/Edit Application Form/);
    expect(open.nextSteps.join(' ')).not.toMatch(/defect window is not open/);
    const shut = at('2027-01-20T10:00:00+05:30', 'typical-2026-27', { application: { stage: 'defect_pending' } });
    expect(shut.nextSteps.join(' ')).toMatch(/the defect window is not open/);
    expect(shut.nextSteps.join(' ')).toMatch(/do not rely on an extension that is not published/);
  });

  it('tells a student waiting for institute verification to follow up, and a student awaiting payment to track it on PFMS', () => {
    expect(at('2026-12-05T10:00:00+05:30', 'typical-2026-27', { application: { stage: 'institute_verification_pending' } }).nextSteps.join(' ')).toMatch(/Follow up with the institute/);
    expect(at('2026-12-05T10:00:00+05:30', 'typical-2026-27', { application: { stage: 'payment_pending' } }).nextSteps.join(' ')).toMatch(/PFMS/);
    expect(at('2026-12-05T10:00:00+05:30', 'typical-2026-27', { application: { stage: 'grievance' } }).nextSteps.join(' ')).toMatch(/Grievance Redressal Officers/);
  });

  it('moves the student\'s own application through the allowed transitions and writes a trail', () => {
    let app = { stage: 'not_announced' };
    for (const next of ['open', 'institute_verification_pending', 'defect_pending', 'institute_verification_pending', 'selected', 'sanctioned', 'payment_pending', 'closed']) app = transitionApplication(app, next);
    expect(app.trail).toHaveLength(8);
    expect(app.stage).toBe('closed');
    expect(() => transitionApplication(app, 'selected')).toThrow(/cannot move from closed to selected/);
    expect(transitionApplication(app, 'grievance').stage).toBe('grievance');
    expect(() => transitionApplication({ stage: 'open' }, 'payment_pending')).toThrow(/cannot move/);
  });
});

describe('withdrawal, helpdesk and safety', () => {
  it('records the withdrawal rules, including the one that a withdrawn fresh application cannot be revoked', () => {
    const j = guideNspLifecycle(READY, { now: TODAY });
    expect(j.withdrawal.map((w) => w.rule).join(' ')).toMatch(/cannot be withdrawn/);
    expect(j.withdrawal.map((w) => w.rule).join(' ')).toMatch(/fresh application cannot be revoked/);
    expect(j.withdrawal.map((w) => w.rule).join(' ')).toMatch(/Basic Information cannot be changed while you have an application/);
  });

  it('gives the official helpdesk and grievance routes only', () => {
    const j = guideNspLifecycle(READY, { now: TODAY });
    expect(j.helpdesk.nsp.email).toBe('helpdesk@nsp.gov.in');
    expect(j.helpdesk.pfms.tollFree).toBe('1800 118 111');
    expect(j.helpdesk.grievance.page).toMatch(/^https:\/\/nsp\.gov\.in\//);
    expect(JSON.stringify(j.helpdesk)).not.toMatch(/gmail|yahoo|whatsapp/i);
  });

  it('lists rejection scenarios and says the list is not complete', () => {
    const r = guideNspLifecycle(READY, { now: TODAY }).rejectionReasons.join(' ');
    expect(r).toMatch(/marks it defective/);
    expect(r).toMatch(/fake/);
    expect(r).toMatch(/give no complete list/);
  });

  it('warns about agents, look-alike sites, credential sharing, the UDID consent and the older SOP', () => {
    const w = guideNspLifecycle(READY, { now: TODAY }).warnings.join(' ');
    expect(w).toMatch(/Never pay an agent/);
    expect(w).toMatch(/look-alike sites/);
    expect(w).toMatch(/UDID portal and consent/);
    expect(w).toMatch(/older SOP \(v1\.0, 24 July 2019\)/);
    expect(w).toMatch(/You cannot verify your own application/);
    expect(w).toMatch(/No extension is announced/);
  });

  it('removes identity, credentials, bank, caste, religion, contact, diagnosis and upload answers and never echoes them', () => {
    const j = guideNspLifecycle({ ...READY, aadhaarNumber: '123412341234', otp: '654321', password: 'secret1', bankAccount: '9988776655', mobileNumber: '9999999999', caste: 'x', religion: 'y', disabilityDiagnosis: 'z', uploadedMarksheet: 'a.pdf', applicationId: 'ID1' }, { now: TODAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount', 'caste', 'disabilityDiagnosis', 'mobileNumber', 'otp', 'password', 'religion', 'uploadedMarksheet'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|654321|secret1|9988776655|9999999999/);
  });
});

describe('source freshness, fallback and reviewed changes', () => {
  it('warns when the record was last checked long ago', () => {
    expect(sourceFreshness(NSP_LIFECYCLE_SCHEME, TODAY).fresh).toBe(true);
    const old = guideNspLifecycle(READY, { now: new Date('2027-07-01T10:00:00+05:30'), window: 'typical-2026-27' });
    expect(old.freshness.fresh).toBe(false);
    expect(old.warnings.join(' ')).toMatch(/Last checked \d+ days ago/);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(NSP_LIFECYCLE_SCHEME);
    expect(f.portalReachable).toBe(false);
    expect(f.officialPages).toHaveLength(NSP_LIFECYCLE_SCHEME.sources.length);
    for (const url of f.officialPages) expect(url).toMatch(GOV);
  });

  it('records a changed guideline only through a reviewed change, keeps the old value, and refuses a change that is not reviewed or not official', () => {
    const meta = { author: 'maintainer-a', reviewer: 'maintainer-b', reason: 'New FAQ version', verifiedOn: '2027-01-10', sourceUrl: 'https://scholarships.gov.in/studentFAQs' };
    const next = applyReviewedChange(NSP_LIFECYCLE_SCHEME, { guidelineVersion: 'Application FAQ V2.3 (test data)' }, meta);
    expect(next.version).toBe(2);
    expect(next.history[0].before.guidelineVersion).toMatch(/Application FAQ V2\.2/);
    expect(NSP_LIFECYCLE_SCHEME.version).toBe(1);
    expect(() => applyReviewedChange(NSP_LIFECYCLE_SCHEME, { guidelineVersion: 'x' }, { ...meta, reviewer: 'maintainer-a' })).toThrow(/different person/);
    expect(() => applyReviewedChange(NSP_LIFECYCLE_SCHEME, { guidelineVersion: 'x' }, { ...meta, sourceUrl: 'https://example.com/faq' })).toThrow(/official source URL/);
    expect(() => applyReviewedChange(NSP_LIFECYCLE_SCHEME, { guidelineVersion: 'x' }, { ...meta, verifiedOn: '2027-13-01' })).toThrow(/real YYYY-MM-DD/);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision makers and uses no AICTE or misleading wording', () => {
    const j = guideNspLifecycle(READY, { now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: false } });
    const text = [j.disclaimer, ...j.nextSteps, NSP_LIFECYCLE_SCHEME.applyStep, NSP_LIFECYCLE_SCHEME.renewStep].join(' ');
    expect(j.disclaimer).toMatch(/Only .+ can decide eligibility, selection and payment/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).toMatch(/scholarships.gov.in|National Scholarship Portal/);
    expect(text).not.toMatch(/ask your institute to verify the application/);
  });
});
