import { describe, it, expect } from 'vitest';
import { OTR_SCHEME, guideNspOtr, otrState, troubleshoot, portalFallback, printableChecklist } from './issue2330NspOtrService.js';
import { CRITERION_STATUS, CYCLE_PHASES, OVERALL, applyReviewedChange, sourceFreshness, transitionApplication } from './aicteScholarshipJourneyCore.js';

const TODAY = new Date('2026-12-05T10:00:00+05:30');
const READY = {
  hasActiveNumber: true,
  route: 'aadhaar',
  simLinkedToIdProof: true,
  faceAuthDone: true,
  profileMatchesIdRecords: true,
  isAdult: true,
  idUpdatedAfterAge18: true,
  onlyOneOtr: true,
  registrationStage: 'otr',
};
const status = (journey, id) => journey.criteria.find((c) => c.id === id).status;
const GOV = /^https:\/\/(scholarships|nsp)\.gov\.in\//;

describe('OTR record', () => {
  it('points every rule, document, troubleshooting step and source at an official https gov.in page', () => {
    for (const c of OTR_SCHEME.criteria) expect(c.source).toMatch(/https:\/\/(scholarships|nsp)\.gov\.in\//);
    for (const route of Object.values(OTR_SCHEME.documentRoutes)) for (const d of route) expect(d.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const t of OTR_SCHEME.troubleshooting) expect(t.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
    for (const s of OTR_SCHEME.sources) expect(s.url).toMatch(GOV);
    for (const e of OTR_SCHEME.eras) expect(e.source).toMatch(/https:\/\/scholarships\.gov\.in\//);
  });

  it('marks the two pages that open by script as unread', () => {
    expect(OTR_SCHEME.sources.filter((s) => s.readOn === null).map((s) => s.url)).toEqual(['https://nsp.gov.in/grievanceregistration/', 'https://scholarships.gov.in/otrapplication/#/login-page']);
  });

  it('is a process journey with no award, no deadline of its own, and says the portal is open for AY 2026-27 from 1 June 2026', () => {
    expect(OTR_SCHEME.kind).toBe('process-journey');
    expect(OTR_SCHEME.cycle.opensOn).toBeNull();
    expect(OTR_SCHEME.cycle.label).toMatch(/No deadline for OTR is published/);
    expect(OTR_SCHEME.status.academicYearOpenFrom).toBe('2026-06-01');
    expect(OTR_SCHEME.award()).toEqual({ kind: 'registration-number', amountRupees: null, note: expect.stringMatching(/carries no money/) });
  });

  it('keeps the two eras apart: face authentication optional in AY 2023-24, mandatory for OTR from AY 2024-25', () => {
    expect(OTR_SCHEME.eras.map((e) => e.academicYear)).toEqual(['2023-24', '2024-25 onwards']);
    expect(OTR_SCHEME.eras[0].faceAuthentication).toBe('optional');
    expect(OTR_SCHEME.eras[1].faceAuthentication).toMatch(/mandatory/);
  });

  it('distinguishes OTR from scholarships, fee reimbursement, fellowships and education-loan interest support', () => {
    expect(OTR_SCHEME.kinds.map((k) => k.id)).toEqual(['otr', 'scholarship', 'education-loan-interest-support']);
    expect(OTR_SCHEME.kinds[0].meaning).toMatch(/not a scholarship/);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(OTR_SCHEME)).toBe(true);
    expect(Object.isFrozen(OTR_SCHEME.criteria)).toBe(true);
    expect(Object.isFrozen(OTR_SCHEME.troubleshooting)).toBe(true);
  });
});

describe('conditions and checks', () => {
  it('finds no blocker for a student whose OTR is in order, and never guarantees a scholarship', () => {
    const j = guideNspOtr(READY, { now: TODAY });
    expect(j.overall).toBe(OVERALL.NO_BLOCKER_FOUND);
    expect(j.guarantee).toBe(false);
    expect(j.state.state).toBe('otr_generated');
    expect(j.award.amountRupees).toBeNull();
  });

  it('flags each missing piece with the fix from the official FAQ', () => {
    const cases = [
      [{ hasActiveNumber: false }, 'active-number'],
      [{ route: 'none' }, 'id-route'],
      [{ simLinkedToIdProof: false }, 'number-linked'],
      [{ faceAuthDone: false, idLockReleased: true }, 'face-authentication'],
      [{ faceAuthDone: false, idLockReleased: false }, 'biometric-lock'],
      [{ profileMatchesIdRecords: false }, 'profile-matches'],
      [{ idUpdatedAfterAge18: false }, 'adult-id-updated'],
      [{ onlyOneOtr: false }, 'one-otr'],
    ];
    for (const [change, id] of cases) {
      const j = guideNspOtr({ ...READY, ...change }, { now: TODAY });
      expect(status(j, id)).toBe(CRITERION_STATUS.NOT_MET);
      expect(j.overall).toBe(OVERALL.BLOCKED);
      expect(j.criteria.find((c) => c.id === id).note.length).toBeGreaterThan(20);
      expect(j.nextSteps).toContain(j.criteria.find((c) => c.id === id).note);
    }
  });

  it('tells a student with a profile mismatch to correct the OTR, not the form, and to withdraw and resubmit after submission', () => {
    const note = guideNspOtr({ ...READY, profileMatchesIdRecords: false }, { now: TODAY }).criteria.find((c) => c.id === 'profile-matches').note;
    expect(note).toMatch(/cannot be edited in the application form/);
    expect(note).toMatch(/only before the application is submitted/);
    expect(note).toMatch(/withdrawn and resubmitted while the scheme dates are still open/);
  });

  it('applies the adult rule only to a student who is 18 or older, and the enrolment-ID rule only to an enrolment-ID registration', () => {
    expect(status(guideNspOtr({ ...READY, isAdult: false, idUpdatedAfterAge18: undefined }, { now: TODAY }), 'adult-id-updated')).toBe(CRITERION_STATUS.MET);
    expect(status(guideNspOtr({ ...READY, isAdult: undefined }, { now: TODAY }), 'adult-id-updated')).toBe(CRITERION_STATUS.UNKNOWN);
    const eid = { ...READY, route: 'enrolment-slip' };
    expect(status(guideNspOtr({ ...eid, idDetailsAddedInMonth: false }, { now: TODAY }), 'enrolment-id-completed')).toBe(CRITERION_STATUS.NOT_MET);
    expect(status(guideNspOtr({ ...eid, idDetailsAddedInMonth: true }, { now: TODAY }), 'enrolment-id-completed')).toBe(CRITERION_STATUS.MET);
    expect(status(guideNspOtr({ ...eid }, { now: TODAY }), 'enrolment-id-completed')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideNspOtr(READY, { now: TODAY }), 'enrolment-id-completed')).toBe(CRITERION_STATUS.MET);
  });

  it('does not ask about the biometric lock once face authentication is done', () => {
    expect(status(guideNspOtr({ ...READY, idLockReleased: false }, { now: TODAY }), 'biometric-lock')).toBe(CRITERION_STATUS.MET);
  });

  it('keeps everything unknown for an empty or unrecognised profile', () => {
    const j = guideNspOtr({}, { now: TODAY });
    expect(j.overall).toBe(OVERALL.INCOMPLETE);
    expect(status(j, 'id-route')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideNspOtr({ route: 'by post' }, { now: TODAY }), 'id-route')).toBe(CRITERION_STATUS.UNKNOWN);
    expect(status(guideNspOtr({ hasActiveNumber: 'yes' }, { now: TODAY }), 'active-number')).toBe(CRITERION_STATUS.UNKNOWN);
  });

  it('warns when more than one profile is reported for the same student', () => {
    const j = guideNspOtr(READY, { now: TODAY, application: { profileCount: 2 } });
    expect(j.warnings.join(' ')).toMatch(/More than one profile is reported/);
  });
});

describe('registration state', () => {
  it('maps what the student reports to a state and a next step', () => {
    expect(otrState({ registrationStage: 'none' }).state).toBe('not_registered');
    expect(otrState({ registrationStage: 'reference-number' }).state).toBe('face_auth_pending');
    expect(otrState({ registrationStage: 'reference-number' }).next).toMatch(/eKYC with FaceAuth/);
    expect(otrState({ registrationStage: 'otr' }).state).toBe('otr_generated');
    expect(otrState({ registrationStage: 'otr', isAdult: true, idUpdatedAfterAge18: false }).state).toBe('ekyc_pending');
    expect(otrState({ registrationStage: 'otr', profileMatchesIdRecords: false }).state).toBe('profile_mismatch');
    expect(otrState({}).state).toBe('unknown');
    expect(otrState().state).toBe('unknown');
  });
});

describe('documents and routes', () => {
  const ids = (route, app) => guideNspOtr({ route }, { now: TODAY, application: app }).documents.map((d) => d.id);

  it('lists what the FAQ says to have ready for each way of registering', () => {
    expect(ids('aadhaar')).toEqual(['active-number', 'aadhaar-in-hand', 'number-linked-to-id', 'npci-seeding-status']);
    expect(ids('enrolment-slip')).toEqual(['active-number', 'enrolment-slip', 'number-linked-to-id', 'npci-seeding-status']);
    expect(ids('parent-guardian-aadhaar')).toEqual(['active-number', 'parent-aadhaar-in-hand', 'number-linked-to-id', 'npci-seeding-status']);
    expect(ids('reference-number-pending')).toEqual(['reference-number', 'android-apps', 'active-number']);
    expect(ids(undefined)).toEqual(['active-number', 'id-in-hand', 'npci-seeding-status']);
  });

  it('calls NPCI seeding desired and not required', () => {
    const d = guideNspOtr({ route: 'aadhaar' }, { now: TODAY }).documents.find((x) => x.id === 'npci-seeding-status');
    expect(d.label).toMatch(/desired, not required/);
  });

  it('uses the renewal-linking items for a renewal and warns about a renewal with no earlier award', () => {
    expect(ids('aadhaar', { isRenewal: true, hasPriorAward: true })).toEqual(['renewal-application-id', 'parent-number']);
    const j = guideNspOtr(READY, { now: TODAY, application: { isRenewal: true, hasPriorAward: false } });
    expect(j.mode).toBe('renewal');
    expect(j.warnings.join(' ')).toMatch(/no earlier award is reported/);
    expect(j.nextSteps.join(' ')).toMatch(/Link Renewal Application/);
  });

  it('marks items ready only when the student says so and prints a checklist with official pages', () => {
    const j = guideNspOtr({ route: 'aadhaar' }, { now: TODAY, haveDocuments: ['active-number'] });
    expect(j.documents.filter((d) => d.ready).map((d) => d.id)).toEqual(['active-number']);
    const text = printableChecklist(j);
    expect(text).toMatch(/\[x\] An active mobile number/);
    expect(text).toMatch(/https:\/\/scholarships\.gov\.in\//);
  });
});

describe('troubleshooting, helpdesk and grievance', () => {
  it('has the fix for each common problem, each from the FAQ', () => {
    const ids = OTR_SCHEME.troubleshooting.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['forgot-reference', 'forgot-otr', 'no-password', 'change-number', 'change-email', 'name-typo', 'dob-corrected', 'aadhaar-changed', 'not-seeded', 'eid-month', 'face-auth-fails', 'contact-details', 'link-renewal', 'old-reference-2023']));
    for (const t of OTR_SCHEME.troubleshooting) expect(t.steps.length).toBeGreaterThan(0);
    expect(troubleshoot('face-auth-fails').steps.join(' ')).toMatch(/error 904/);
    expect(troubleshoot('link-renewal').steps.join(' ')).toMatch(/Link Renewal Application/);
    expect(troubleshoot('nope')).toBeNull();
  });

  it('gives the official helpdesk and grievance routes and no unofficial contact', () => {
    const j = guideNspOtr(READY, { now: TODAY });
    expect(j.helpdesk.nsp).toEqual({ email: 'helpdesk@nsp.gov.in', phone: '0120-6619540', hours: expect.stringMatching(/8:00 AM to 8:00 PM/) });
    expect(j.helpdesk.pfms.tollFree).toBe('1800 118 111');
    expect(j.helpdesk.grievance.officersList).toMatch(GOV);
    expect(JSON.stringify(j.helpdesk)).not.toMatch(/gmail|yahoo|whatsapp/i);
  });

  it('warns about agents, fake portals, credential sharing and the only stated charge', () => {
    const w = guideNspOtr(READY, { now: TODAY }).warnings.join(' ');
    expect(w).toMatch(/OTR is free/);
    expect(w).toMatch(/Rs 30 in total/);
    expect(w).toMatch(/Never pay an agent/);
    expect(w).toMatch(/never share a password or an OTP/);
    expect(w).toMatch(/look-alike sites/);
    expect(w).toMatch(/does not mean you are eligible/);
    expect(w).toMatch(/version 1\.4 \(2024\)/);
  });
});

describe('timeline and application stages', () => {
  it('shows no invented deadline for OTR and says the dates belong to each scheme', () => {
    const j = guideNspOtr(READY, { now: TODAY });
    expect(j.cycle.phase).toBe(CYCLE_PHASES.NOT_ANNOUNCED);
    expect(j.nextSteps.join(' ')).toMatch(/OTR has no deadline of its own/);
    expect(j.nextSteps.join(' ')).toMatch(/All-Scholarships/);
  });

  it('moves a student\'s own application through the allowed stages only', () => {
    let app = { stage: 'not_announced' };
    app = transitionApplication(app, 'open');
    app = transitionApplication(app, 'defect_pending');
    expect(app.trail.map((t) => t.to)).toEqual(['open', 'defect_pending']);
    expect(() => transitionApplication(app, 'sanctioned')).toThrow(/cannot move/);
    expect(() => transitionApplication(app, 'made-up')).toThrow(/Unknown stage/);
  });
});

describe('privacy', () => {
  it('removes Aadhaar, reference and OTR numbers sent as identifiers, OTPs, passwords, bank and contact details, and never echoes them', () => {
    const j = guideNspOtr({ ...READY, aadhaarNumber: '123412341234', otp: '654321', password: 'secret1', bankAccount: '9988776655', mobileNumber: '9999999999', email: 'a@b.in', caste: 'x', religion: 'y', disabilityDiagnosis: 'z', uploadedFile: 'a.pdf', faceScan: 'img' }, { now: TODAY });
    expect(j.redactedFields.sort()).toEqual(['aadhaarNumber', 'bankAccount', 'caste', 'disabilityDiagnosis', 'email', 'faceScan', 'mobileNumber', 'otp', 'password', 'religion', 'uploadedFile'].sort());
    expect(JSON.stringify(j)).not.toMatch(/123412341234|654321|secret1|9988776655|9999999999|a@b\.in/);
  });
});

describe('source freshness, fallback and reviewed changes', () => {
  it('warns when the record was last checked long ago', () => {
    expect(sourceFreshness(OTR_SCHEME, TODAY).fresh).toBe(true);
    const old = guideNspOtr(READY, { now: new Date('2027-07-01T10:00:00+05:30') });
    expect(old.freshness.fresh).toBe(false);
    expect(old.warnings.join(' ')).toMatch(/Last checked \d+ days ago/);
  });

  it('has a fallback for when the portal is down that points only at official pages', () => {
    const f = portalFallback(OTR_SCHEME);
    expect(f.portalReachable).toBe(false);
    expect(f.officialPages).toHaveLength(OTR_SCHEME.sources.length);
    for (const url of f.officialPages) expect(url).toMatch(GOV);
  });

  it('changes the guideline version only through a reviewed change and keeps the old one in the history', () => {
    const meta = { author: 'maintainer-a', reviewer: 'maintainer-b', reason: 'New OTR FAQ', verifiedOn: '2027-01-10', sourceUrl: 'https://scholarships.gov.in/studentFAQs' };
    const next = applyReviewedChange(OTR_SCHEME, { guidelineVersion: 'OTR FAQ v1.5 (test data)' }, meta);
    expect(next.version).toBe(2);
    expect(next.history[0].before.guidelineVersion).toMatch(/OTR FAQ v1\.4/);
    expect(() => applyReviewedChange(OTR_SCHEME, { guidelineVersion: 'x' }, { ...meta, reviewer: 'maintainer-a' })).toThrow(/different person/);
    expect(() => applyReviewedChange(OTR_SCHEME, { guidelineVersion: 'x' }, { ...meta, sourceUrl: 'https://example.com/faq' })).toThrow(/official source URL/);
    expect(() => applyReviewedChange(OTR_SCHEME, { name: 'x' }, meta)).toThrow(/cannot be changed/);
  });
});

describe('journey wording', () => {
  it('names the right portal and decision makers and uses no AICTE or misleading wording', () => {
    const j = guideNspOtr(READY, { now: new Date('2026-12-05T10:00:00+05:30'), application: { isRenewal: false } });
    const text = [j.disclaimer, ...j.nextSteps, OTR_SCHEME.applyStep, OTR_SCHEME.renewStep].join(' ');
    expect(j.disclaimer).toMatch(/Only .+ can decide eligibility, selection and payment/);
    expect(text).not.toMatch(/AICTE/);
    expect(text).toMatch(/scholarships.gov.in|National Scholarship Portal/);
    expect(text).not.toMatch(/ask your institute to verify the application/);
  });
});
