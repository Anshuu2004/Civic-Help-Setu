/**
 * Tests for the government-form OCR review workflow (#2755): the form registry, the
 * server-side replay through the merged review core, the hand-off to existing service
 * workflows, roles and jurisdiction, the status flow, receipts, retention and the audit trail.
 * All names, numbers and places are SYNTHETIC. The identity-style number is generated here.
 */
import { describe, expect, it } from 'vitest';
import {
  createReviewSession,
  sha256Hex,
  validateSchema,
  verhoeffCheckDigit,
} from './formOcrCorrectionService.js';
import {
  FORM_REVIEW_LANGUAGES,
  GOVERNMENT_FORMS,
  SAMPLE_OCR_RESULTS,
  getGovernmentForm,
  publicFormList,
  toCoreSchema,
} from '../data/formOcrGovernmentForms.js';
import { CERTIFICATE_JURISDICTIONS } from './certificateReadinessService.js';
import { COMPETENT_REGISTRARS, CORRECTION_CATEGORIES } from './birthDeathCorrectionCaseService.js';
import { HANDOFF_WORKFLOW_IDS, buildWorkflowHandoff, maskReference } from './formOcrWorkflowHandoff.js';
import {
  canonicalJson,
  chainAuditEntry,
  createFormOcrReviewWorkflow,
  formatReceiptCode,
  normalizeReceiptCode,
  replayReview,
  resolveFormReviewJurisdiction,
  resolveFormReviewRole,
  validateSubmissionBody,
  verifyAuditEntries,
} from './formOcrReviewWorkflow.js';
import { createMemoryFormOcrReviewStore } from './formOcrReviewMemoryStore.js';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const ID_PREFIX = '23412341234';
const SYNTHETIC_ID = `${ID_PREFIX}${verhoeffCheckDigit(ID_PREFIX)}`;

const APPLICANT = { ref: 'act-applicant-a', role: 'citizen', jurisdiction: '' };
const OTHER_APPLICANT = { ref: 'act-applicant-b', role: 'citizen', jurisdiction: '' };
const ASSISTANT_DL = { ref: 'act-assistant-dl', role: 'assistant', jurisdiction: 'IN-DL' };
const OFFICER_DL = { ref: 'act-officer-dl', role: 'officer', jurisdiction: 'IN-DL' };
const OFFICER_KA = { ref: 'act-officer-ka', role: 'officer', jurisdiction: 'IN-KA' };
const AUDITOR = { ref: 'act-auditor', role: 'auditor', jurisdiction: '*' };

const CERT_VALUES = Object.freeze({
  certificateType: 'income',
  stateCode: 'IN-DL',
  applicantName: 'Asha Demo Kumari',
  guardianName: '',
  dateOfBirth: '14/02/1991',
  age: '35',
  mobile: '9876543210',
  email: '',
  addressLine: 'House 12, Demo Lane, Sample Nagar',
  pincode: '110001',
  residenceType: 'rented',
  annualFamilyIncome: '180000',
  identityNumber: SYNTHETIC_ID,
});

const CORRECTION_VALUES = Object.freeze({
  recordType: 'birth',
  stateCode: 'IN-UP',
  registrarId: 'UP_RURAL_PANCHAYAT',
  correctionCategory: 'delayed_registration',
  registrationNumber: 'DEMO-REG-0042',
  personName: 'Meera Demo Devi',
  eventDate: '03/11/2015',
  registrationDate: '20/12/2016',
  eventPlace: 'Demo District Hospital',
  fatherName: '',
  motherName: '',
  requestedChange: 'Registered late; please record the birth as Meera Demo Devi.',
  mobile: '',
});

let counter = 0;
function setup({ retentionDays } = {}) {
  let clock = NOW;
  const store = createMemoryFormOcrReviewStore();
  // A test sealer that checks the record binding like AES-GCM's additional data does.
  const sealer = {
    mode: 'test',
    seal: (value, aad) => ({ alg: 'test', aad, data: JSON.stringify(value) }),
    open: (sealed, aad) => {
      if (sealed.aad !== aad) throw new Error('bound to another record');
      return JSON.parse(sealed.data);
    },
  };
  const wf = createFormOcrReviewWorkflow({
    store,
    sealer,
    keyedHash: (purpose, input) => sha256Hex(`test:${purpose}:${input}`),
    randomBytes: (n) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + (counter += 11)) % 256),
    nowMs: () => clock,
    ...(retentionDays ? { retentionDays } : {}),
  });
  return { store, wf, advance: (ms) => { clock += ms; } };
}

let clientSeq = 0;
const body = (over = {}) => ({
  clientSubmissionId: `client-submission-${String((clientSeq += 1)).padStart(6, '0')}`,
  formId: 'certificate-application',
  formVersion: 1,
  language: 'en',
  mode: 'manual',
  values: { ...CERT_VALUES },
  acknowledged: [],
  ...over,
});
const correctionBody = (over = {}) => body({ formId: 'civil-record-correction', values: { ...CORRECTION_VALUES }, ...over });

describe('form registry (src/data/formOcrGovernmentForms.js)', () => {
  it('every form passes the core schema validation in every language', () => {
    for (const form of GOVERNMENT_FORMS) {
      for (const lang of FORM_REVIEW_LANGUAGES) {
        const result = validateSchema(toCoreSchema(form, lang));
        expect(result.errors).toEqual([]);
        expect(result.ok).toBe(true);
      }
    }
  });

  it('has labels and help in all four languages and connects every form to a known workflow', () => {
    for (const form of GOVERNMENT_FORMS) {
      expect(HANDOFF_WORKFLOW_IDS).toContain(form.workflow.id);
      for (const lang of FORM_REVIEW_LANGUAGES) {
        expect(form.title[lang]).toBeTruthy();
        expect(form.summary[lang]).toBeTruthy();
        for (const f of form.fields) {
          expect(f.label[lang], `${form.id}.${f.key}.${lang}`).toBeTruthy();
          expect(f.help[lang], `${form.id}.${f.key}.help.${lang}`).toBeTruthy();
          for (const option of f.options || []) expect(f.optionLabels[option][lang], `${f.key}.${option}`).toBeTruthy();
        }
      }
    }
  });

  it('uses the ids of the existing services as option codes', () => {
    const state = getGovernmentForm('certificate-application').fields.find((f) => f.key === 'stateCode');
    expect(state.options).toEqual(CERTIFICATE_JURISDICTIONS.map((j) => j.id));
    const correction = getGovernmentForm('civil-record-correction');
    expect(correction.fields.find((f) => f.key === 'registrarId').options).toEqual(Object.keys(COMPETENT_REGISTRARS));
    expect(correction.fields.find((f) => f.key === 'correctionCategory').options).toEqual(CORRECTION_CATEGORIES.map((c) => c.id));
  });

  it('marks identity and registration numbers as stored with the last four characters only', () => {
    const list = publicFormList();
    const retain = Object.fromEntries(list.flatMap((f) => f.fields.map((x) => [`${f.id}.${x.key}`, x.retain])));
    expect(retain['certificate-application.identityNumber']).toBe('last4');
    expect(retain['civil-record-correction.registrationNumber']).toBe('last4');
    expect(retain['certificate-application.applicantName']).toBe('full');
    expect(JSON.stringify(list)).not.toMatch(/sample-structured-ocr/);
  });

  it('synthetic OCR samples load into the core review session with every band and no dropped items', () => {
    for (const form of GOVERNMENT_FORMS) {
      const session = createReviewSession(toCoreSchema(form), SAMPLE_OCR_RESULTS[form.id], { now: () => NOW });
      const view = session.view();
      const bands = new Set(view.fields.map((f) => f.band));
      expect(view.mode).toBe('ocr');
      expect(bands).toEqual(new Set(['high', 'medium', 'low', 'none']));
      expect(session.auditLog()[0].dropped).toBe(0);
      expect(JSON.stringify(SAMPLE_OCR_RESULTS[form.id])).not.toMatch(/\b\d{12}\b/);
    }
  });
});

describe('replayReview (server-side check with the core)', () => {
  const form = getGovernmentForm('certificate-application');

  it('accepts a clean form and returns normalised values and value-free field summaries', () => {
    const r = replayReview(form, { ...CERT_VALUES, dateOfBirth: '१४/०२/१९९१' }, [], { nowMs: NOW });
    expect(r.ok).toBe(true);
    expect(r.values.dateOfBirth).toBe('14/02/1991');
    expect(r.fields.find((f) => f.key === 'applicantName')).toEqual({ key: 'applicantName', filled: true, issues: [], acknowledged: [] });
    expect(JSON.stringify(r.fields)).not.toContain('Asha');
  });

  it('refuses a form whose issues were not acknowledged, and accepts it once they are', () => {
    const values = { ...CERT_VALUES, mobile: '98765', pincode: '' };
    const blocked = replayReview(form, values, [], { nowMs: NOW });
    expect(blocked).toMatchObject({ ok: false, code: 'not_ready' });
    expect(blocked.unacknowledged).toEqual(expect.arrayContaining([{ field: 'mobile', code: 'phone_format' }, { field: 'pincode', code: 'required_empty' }]));
    const ok = replayReview(form, values, [{ field: 'mobile', code: 'phone_format' }, { field: 'pincode', code: 'required_empty' }], { nowMs: NOW });
    expect(ok.ok).toBe(true);
    expect(ok.values.mobile).toBe('98765');
    expect(ok.fields.find((f) => f.key === 'mobile').acknowledged).toEqual(['phone_format']);
  });

  it('ignores acknowledgements for issues that are not there and reports cross-field notes', () => {
    const r = replayReview(form, { ...CERT_VALUES, age: '20' }, [{ field: 'applicantName', code: 'date_format' }], { nowMs: NOW });
    expect(r.ok).toBe(true);
    expect(r.notes).toEqual([{ id: 'age-dob', code: 'age_dob_mismatch', fields: ['dateOfBirth', 'age'] }]);
  });

  it('rejects raw image data in a value', () => {
    const r = replayReview(form, { ...CERT_VALUES, addressLine: 'data:image/png;base64,AAAA' }, [], { nowMs: NOW });
    expect(r).toEqual({ ok: false, code: 'invalid_value', field: 'addressLine' });
  });
});

describe('validateSubmissionBody', () => {
  it('accepts a well-formed OCR submission with value-free analytics', () => {
    const v = validateSubmissionBody(body({ mode: 'ocr', engine: { name: 'engine-x', version: '1.0' }, ocrAnalytics: { perField: { applicantName: { band: 'high', script: 'Latn', corrected: 0, distance: 'none' } } } }));
    expect(v.ok).toBe(true);
    expect(v.value.perField.applicantName.band).toBe('high');
  });

  it('names keys and rules in errors and never echoes a value', () => {
    const cases = [
      [{ photo: 'x' }, /unknown field: photo/],
      [{ values: { ...CERT_VALUES, extra: 'Asha' } }, /not in the form/],
      [{ values: { ...CERT_VALUES, age: 35 } }, /values.age must be text/],
      [{ values: { ...CERT_VALUES, addressLine: 'x'.repeat(501) } }, /too long/],
      [{ mode: 'ocr' }, /engine/],
      [{ engine: { name: 'e', version: '1' } }, /only sent with an OCR review/],
      [{ ocrAnalytics: { perField: {} } }, /only sent with an OCR review/],
      [{ formVersion: 2 }, /formVersion/],
      [{ clientSubmissionId: 'short' }, /clientSubmissionId/],
      [{ language: 'fr' }, /language/],
      [{ acknowledged: [{ field: 'mobile', code: 'phone_format', note: 'x' }] }, /acknowledged/],
      [{ assisted: { applicantPresent: true } }, /assisted/],
    ];
    for (const [over, pattern] of cases) {
      const v = validateSubmissionBody(body(over));
      expect(v.ok, JSON.stringify(Object.keys(over))).toBe(false);
      expect(v.errors.join(' | ')).toMatch(pattern);
      expect(v.errors.join(' ')).not.toContain('Asha');
    }
    expect(validateSubmissionBody(body({ formId: 'unknown-form' })).errors).toContain('formId is not a known form');
    expect(validateSubmissionBody(body({ mode: 'ocr', engine: { name: 'e', version: '1' }, ocrAnalytics: { perField: { applicantName: { band: 'excellent', script: null, corrected: 0, distance: 'none' } } } })).ok).toBe(false);
  });
});

describe('hand-off to the existing service workflows', () => {
  it('certificate form: verified document list of the certificate readiness checker, with conditional documents', () => {
    const h = buildWorkflowHandoff(getGovernmentForm('certificate-application'), { ...CERT_VALUES }, { nowMs: NOW });
    expect(h).toMatchObject({ workflowId: 'certificate-readiness', route: '/certificate-readiness', serviceId: 'income-certificate', status: 'prepared' });
    expect(h.summary).toMatchObject({ certificateType: 'income', jurisdictionId: 'IN-DL', ruleId: 'income:IN-DL', isVerifiedRule: true, circumstances: { isRentedResidence: true, isMinor: false } });
    expect(h.summary.documents.some((d) => d.includes('rent agreement'))).toBe(true);
    expect(JSON.stringify(h.summary)).not.toContain('Asha');
    const unverified = buildWorkflowHandoff(getGovernmentForm('certificate-application'), { ...CERT_VALUES, stateCode: 'IN-KA' }, { nowMs: NOW });
    expect(unverified.summary.isVerifiedRule).toBe(false);
    expect(unverified.summary.notice).toMatch(/not yet indexed/);
    const minor = buildWorkflowHandoff(getGovernmentForm('certificate-application'), { ...CERT_VALUES, dateOfBirth: '01/01/2015' }, { nowMs: NOW });
    expect(minor.summary.circumstances.isMinor).toBe(true);
  });

  it('correction form: case packet from the correction case builder, applicant text kept in the sealed detail', () => {
    const h = buildWorkflowHandoff(getGovernmentForm('civil-record-correction'), { ...CORRECTION_VALUES }, { nowMs: NOW });
    expect(h).toMatchObject({ workflowId: 'birth-death-correction', status: 'prepared' });
    expect(h.summary.classification).toMatchObject({ categoryId: 'delayed_registration', requiresMagistrateOrder: true });
    expect(h.summary.classification.delayTier).toBeTruthy();
    expect(h.summary.registrar.registrarTitle).toBeTruthy();
    expect(JSON.stringify(h.summary)).not.toContain('Meera');
    expect(h.detail.printableApplicationDraft).toContain('XXXXXXXXX0042');
    expect(h.detail.printableApplicationDraft).not.toContain('DEMO-REG-0042');
  });

  it('returns needs_staff instead of failing when the target workflow refuses the input', () => {
    const form = getGovernmentForm('civil-record-correction');
    expect(buildWorkflowHandoff(form, { ...CORRECTION_VALUES, requestedChange: 'too short' }).code).toBe('correction_text_too_short');
    expect(buildWorkflowHandoff(form, { ...CORRECTION_VALUES, requestedChange: `wrong number ${SYNTHETIC_ID} on record` }).code).toBe('correction_text_has_identity_data');
    expect(buildWorkflowHandoff(form, { ...CORRECTION_VALUES, correctionCategory: '' }).status).toBe('needs_staff');
    expect(buildWorkflowHandoff(getGovernmentForm('certificate-application'), { ...CERT_VALUES, certificateType: '' }).code).toBe('certificate_type_missing');
    expect(buildWorkflowHandoff({ id: 'x', workflow: { id: 'nowhere' } }, {}).code).toBe('workflow_not_connected');
    expect(maskReference('AB12')).toBe('XXXX');
    expect(maskReference('DEMO-REG-0042')).toBe('XXXXXXXXX0042');
  });
});

describe('submission workflow', () => {
  it('stores a submission sealed, with masked identity numbers and a value-free view and audit', async () => {
    const { wf, store } = setup();
    const r = await wf.submit(APPLICANT, body());
    expect(r.ok).toBe(true);
    expect(r.duplicate).toBe(false);
    expect(r.receiptCode).toBeNull();
    expect(r.trackingReference).toMatch(/^FRV-[A-F0-9]{10}$/);
    expect(r.submission).toMatchObject({ formId: 'certificate-application', status: 'submitted', revision: 1, workflowId: 'certificate-readiness', valuesErased: false });
    expect(r.submission.handoff.summary.ruleId).toBe('income:IN-DL');
    expect(JSON.stringify(r)).not.toContain('Asha');

    const record = await store.getSubmission(r.submission.submissionId);
    expect(record.jurisdictionKey).toBe('in-dl');
    expect(record.ownerRef).toBe(APPLICANT.ref);
    expect(record.expiresAtMs).toBe(NOW + 30 * DAY);
    const sealed = JSON.parse(record.sealed.data);
    expect(sealed.values.applicantName).toBe('Asha Demo Kumari');
    expect(sealed.values.identityNumber).toBe(`XXXXXXXX${SYNTHETIC_ID.slice(-4)}`);
    expect(JSON.stringify(record)).not.toContain(SYNTHETIC_ID);

    const audit = await store.listAudit();
    expect(audit.map((e) => e.type)).toEqual(['submitted']);
    expect(audit[0]).toMatchObject({ actorRole: 'applicant', status: 'submitted', handoffStatus: 'prepared' });
    expect(audit[0].actorRef).toBeUndefined();
    expect(JSON.stringify(audit)).not.toMatch(/Asha|110001|9876543210/);
  });

  it('is idempotent per client submission id and keeps ids apart per person', async () => {
    const { wf, store } = setup();
    const b = body();
    const first = await wf.submit(APPLICANT, b);
    const again = await wf.submit(APPLICANT, { ...b, values: { ...CERT_VALUES, applicantName: 'Changed Name' } });
    expect(again.duplicate).toBe(true);
    expect(again.submission.submissionId).toBe(first.submission.submissionId);
    const other = await wf.submit(OTHER_APPLICANT, b);
    expect(other.submission.submissionId).not.toBe(first.submission.submissionId);
    expect((await store.listQueue({})).length).toBe(2);
  });

  it('returns the not-ready list from the core and stores nothing', async () => {
    const { wf, store } = setup();
    const r = await wf.submit(APPLICANT, body({ values: { ...CERT_VALUES, pincode: '12' } }));
    expect(r).toMatchObject({ ok: false, code: 'not_ready', unacknowledged: [{ field: 'pincode', code: 'pincode_format' }] });
    expect(await store.listQueue({})).toEqual([]);
    expect(await store.listAudit()).toEqual([]);
  });

  it('keeps the correction case packet draft sealed and the registration number masked', async () => {
    const { wf, store } = setup();
    const r = await wf.submit(APPLICANT, correctionBody());
    expect(r.submission.handoff).toMatchObject({ workflowId: 'birth-death-correction', status: 'prepared' });
    const record = await store.getSubmission(r.submission.submissionId);
    expect(record.jurisdiction).toBe('IN-UP');
    const sealed = JSON.parse(record.sealed.data);
    expect(sealed.values.registrationNumber).toBe('XXXXXXXXX0042');
    expect(sealed.handoffDetail.printableApplicationDraft).toContain('Meera Demo Devi');
    expect(JSON.stringify({ ...record, sealed: null })).not.toContain('Meera');
  });

  it('lets only the owner see, read and delete a submission', async () => {
    const { wf, store } = setup();
    const { submission } = await wf.submit(APPLICANT, body());
    const id = submission.submissionId;
    expect((await wf.listOwn(APPLICANT)).submissions.map((s) => s.submissionId)).toEqual([id]);
    expect((await wf.listOwn(OTHER_APPLICANT)).submissions).toEqual([]);
    expect(await wf.getOwn(OTHER_APPLICANT, id)).toEqual({ ok: false, code: 'not_found' });
    expect(await wf.deleteOwn(OTHER_APPLICANT, id)).toEqual({ ok: false, code: 'not_found' });
    const values = await wf.ownValues(APPLICANT, id);
    expect(values.values.applicantName).toBe('Asha Demo Kumari');
    expect(await wf.getOwn(APPLICANT, 'not-an-id')).toEqual({ ok: false, code: 'not_found' });
    expect(await wf.deleteOwn(APPLICANT, id)).toEqual({ ok: true, deleted: true });
    expect(await store.getSubmission(id)).toBeNull();
    expect((await store.listAudit()).map((e) => e.type)).toEqual(['submitted', 'values_viewed', 'deleted_by_applicant']);
  });
});

describe('staff workflow', () => {
  it('limits the queue to the jurisdiction and values to officers, and audits every view', async () => {
    const { wf, store } = setup();
    const dl = await wf.submit(APPLICANT, body());
    await wf.submit(APPLICANT, correctionBody());
    expect((await wf.listQueue(OFFICER_DL)).submissions.map((s) => s.formId)).toEqual(['certificate-application']);
    expect((await wf.listQueue(AUDITOR)).submissions).toHaveLength(2);
    expect((await wf.listQueue(APPLICANT)).code).toBe('forbidden');
    expect((await wf.listQueue({ ...OFFICER_DL, jurisdiction: '' })).code).toBe('jurisdiction_required');
    expect((await wf.listQueue(OFFICER_DL, { status: 'weird' })).code).toBe('invalid_query');

    const id = dl.submission.submissionId;
    expect((await wf.getForStaff(OFFICER_KA, id)).code).toBe('wrong_jurisdiction');
    const staffView = await wf.getForStaff(ASSISTANT_DL, id);
    expect(staffView.submission.jurisdiction).toBe('IN-DL');
    expect(JSON.stringify(staffView)).not.toContain('Asha');
    expect((await wf.staffValues(ASSISTANT_DL, id)).code).toBe('forbidden');
    expect((await wf.staffValues(AUDITOR, id)).code).toBe('forbidden');
    const officerValues = await wf.staffValues(OFFICER_DL, id);
    expect(officerValues.values.applicantName).toBe('Asha Demo Kumari');
    const viewed = (await store.listAudit()).find((e) => e.type === 'values_viewed');
    expect(viewed).toMatchObject({ actorRole: 'officer', actorRef: OFFICER_DL.ref });
  });

  it('asks the applicant for a correction, takes the resubmission and erases values on completion', async () => {
    const { wf, store, advance } = setup();
    const { submission } = await wf.submit(APPLICANT, body());
    const id = submission.submissionId;
    expect((await wf.setStatus(ASSISTANT_DL, id, { status: 'in_review' })).code).toBe('forbidden');
    expect((await wf.setStatus(OFFICER_DL, id, { status: 'in_review' })).submission.status).toBe('in_review');
    expect((await wf.setStatus(OFFICER_DL, id, { status: 'action_required' })).code).toBe('invalid_status');
    expect((await wf.setStatus(OFFICER_DL, id, { status: 'action_required', reasonCode: 'free text', fields: ['mobile'] })).code).toBe('invalid_status');
    expect((await wf.setStatus(OFFICER_DL, id, { status: 'in_review', note: 'x' })).code).toBe('invalid_status');
    const asked = await wf.setStatus(OFFICER_DL, id, { status: 'action_required', reasonCode: 'does_not_match_document', fields: ['mobile', 'addressLine'] });
    expect(asked.submission.actionRequest).toMatchObject({ reasonCode: 'does_not_match_document', fields: ['mobile', 'addressLine'] });

    expect((await wf.resubmit(OTHER_APPLICANT, id, { formVersion: 1, values: CERT_VALUES })).code).toBe('not_found');
    expect((await wf.resubmit(APPLICANT, id, { formVersion: 1, values: CERT_VALUES, mode: 'ocr' })).code).toBe('invalid_submission');
    advance(DAY);
    const again = await wf.resubmit(APPLICANT, id, { formVersion: 1, language: 'hi', values: { ...CERT_VALUES, mobile: '9123456780' } });
    expect(again.submission).toMatchObject({ status: 'submitted', revision: 2, actionRequest: null, language: 'hi' });
    expect(again.submission.expiresAtMs).toBe(NOW + DAY + 30 * DAY);
    expect((await wf.ownValues(APPLICANT, id)).values.mobile).toBe('9123456780');
    expect((await wf.resubmit(APPLICANT, id, { formVersion: 1, values: CERT_VALUES })).code).toBe('bad_state');

    const done = await wf.setStatus(OFFICER_DL, id, { status: 'completed' });
    expect(done.submission).toMatchObject({ status: 'completed', valuesErased: true });
    expect((await store.getSubmission(id)).sealed).toBeNull();
    expect((await wf.staffValues(OFFICER_DL, id)).code).toBe('values_erased');
    expect((await wf.ownValues(APPLICANT, id)).code).toBe('values_erased');
    expect((await wf.setStatus(OFFICER_DL, id, { status: 'in_review' })).code).toBe('bad_state');
    expect((await wf.getOwn(APPLICANT, id)).submission.history.map((h) => h.status)).toEqual(['submitted', 'in_review', 'action_required', 'submitted', 'completed']);
    expect((await store.listAudit()).map((e) => e.type)).toEqual(['submitted', 'status_changed', 'status_changed', 'resubmitted', 'values_viewed', 'completed_values_erased']);
  });

  it('assisted submissions get a receipt code for status checks and deletion, and citizens cannot make them', async () => {
    const { wf, store } = setup();
    const assisted = { applicantPresent: true, applicantConsent: true };
    expect((await wf.submit(APPLICANT, body({ assisted }))).code).toBe('forbidden');
    const r = await wf.submit(ASSISTANT_DL, body({ assisted }));
    expect(r.receiptCode).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    const record = await store.getSubmission(r.submission.submissionId);
    expect(record).toMatchObject({ assisted: true, ownerRef: null, assistedByRef: ASSISTANT_DL.ref });
    expect(JSON.stringify(record)).not.toContain(r.receiptCode);
    expect((await wf.listOwn(ASSISTANT_DL)).submissions).toEqual([]);

    const pretty = formatReceiptCode(r.receiptCode).toLowerCase();
    const status = await wf.receiptStatus(pretty);
    expect(status.submission).toMatchObject({ formId: 'certificate-application', status: 'submitted', valuesErased: false });
    expect(JSON.stringify(status)).not.toMatch(/Asha|jurisdiction|ownerRef/);
    expect((await wf.receiptStatus('AAAA-AAAA-AAAA')).code).toBe('not_found');
    expect((await wf.receiptStatus('not a code')).code).toBe('not_found');
    expect(normalizeReceiptCode('ab0d-efgh-jkmn')).toBe('');
    expect((await wf.receiptDelete(r.receiptCode)).deleted).toBe(true);
    expect((await wf.receiptStatus(r.receiptCode)).code).toBe('not_found');
    expect((await store.listAudit()).at(-1)).toMatchObject({ type: 'deleted_by_receipt_holder', actorRole: 'receipt_holder' });
  });
});

describe('retention and audit', () => {
  it('treats submissions past their deadline as gone and purges them with a value-free audit entry', async () => {
    const { wf, store, advance } = setup({ retentionDays: 7 });
    const { submission } = await wf.submit(APPLICANT, body());
    const id = submission.submissionId;
    expect(submission.expiresAtMs).toBe(NOW + 7 * DAY);
    advance(7 * DAY);
    expect(await wf.getOwn(APPLICANT, id)).toEqual({ ok: false, code: 'not_found' });
    expect(await store.getSubmission(id)).toBeNull();
    await wf.submit(APPLICANT, body());
    await wf.submit(APPLICANT, body());
    advance(8 * DAY);
    expect((await wf.listOwn(APPLICANT)).submissions).toEqual([]);
    expect(await store.listQueue({})).toEqual([]);
    expect((await store.listAudit()).filter((e) => e.type === 'purged_expired')).toHaveLength(3);
    expect((await wf.purgeExpired(APPLICANT)).code).toBe('forbidden');
    expect(await wf.purgeExpired(AUDITOR)).toEqual({ ok: true, purged: 0 });
  });

  it('clamps the retention period to 1-90 days', () => {
    expect(setup({ retentionDays: 500 }).wf.retentionDays).toBe(90);
    expect(setup({ retentionDays: 30 }).wf.retentionDays).toBe(30);
  });

  it('chains audit entries, detects tampering and refuses fields that could hold values', async () => {
    const { wf, store } = setup();
    const { submission } = await wf.submit(APPLICANT, body());
    await wf.setStatus(OFFICER_DL, submission.submissionId, { status: 'in_review' });
    const log = await wf.auditLog(AUDITOR);
    expect(log.chain).toEqual({ ok: true, brokenAt: null });
    expect((await wf.auditLog(OFFICER_DL)).code).toBe('forbidden');
    const entries = await store.listAudit();
    const tampered = entries.map((e, i) => (i === 1 ? { ...e, status: 'completed' } : e));
    expect(verifyAuditEntries(tampered)).toEqual({ ok: false, brokenAt: 1 });
    // Key order does not matter after a round trip through storage.
    const reordered = entries.map((e) => Object.fromEntries(Object.entries(e).reverse()));
    expect(verifyAuditEntries(reordered).ok).toBe(true);
    expect(() => chainAuditEntry(null, { type: 'submitted', applicantName: 'x' })).toThrow(/not allowed/);
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
  });

  it('reports value-free correction analytics and suppresses small groups', async () => {
    const { wf } = setup();
    const ocr = (corrected) => body({
      mode: 'ocr',
      engine: { name: 'engine-x', version: '1.0' },
      ocrAnalytics: { perField: { applicantName: { band: 'medium', script: 'Latn', corrected, distance: corrected ? 'small' : 'none' } } },
    });
    for (let i = 0; i < 4; i += 1) await wf.submit(APPLICANT, ocr(i % 2));
    let a = await wf.analytics(OFFICER_DL);
    expect(a.total).toBe(4);
    expect(a.byMode).toEqual({ ocr: 4, manual: 0 });
    expect(a.corrections.rows).toEqual([]);
    expect(a.corrections.suppressedGroups).toBe(1);
    await wf.submit(APPLICANT, ocr(1));
    a = await wf.analytics(AUDITOR);
    expect(a.corrections.rows).toEqual([expect.objectContaining({ field: 'applicantName', band: 'medium', shown: 5, corrected: 3, correctionRate: 0.6 })]);
    expect((await wf.analytics(ASSISTANT_DL)).code).toBe('forbidden');
  });
});

describe('roles from account metadata', () => {
  it('reads formReviewRole and jurisdiction, never a browser choice', () => {
    expect(resolveFormReviewRole({ formReviewRole: 'Officer' }, 'citizen')).toBe('officer');
    expect(resolveFormReviewRole({ formReviewRole: 'root' }, 'citizen')).toBe('citizen');
    expect(resolveFormReviewRole({}, 'admin')).toBe('officer');
    expect(resolveFormReviewJurisdiction({ jurisdiction: 'IN-DL' }, 'citizen')).toBe('IN-DL');
    expect(resolveFormReviewJurisdiction({ jurisdiction: '<script>' }, 'citizen')).toBe('');
    expect(resolveFormReviewJurisdiction({}, 'admin')).toBe('*');
  });

  it('whoami reports permissions, retention and storage without the account id', async () => {
    const { wf } = setup();
    const me = await wf.whoami(OFFICER_DL);
    expect(me).toMatchObject({ ok: true, actor: { role: 'officer', jurisdiction: 'IN-DL' }, retentionDays: 30, storage: 'memory', sealing: 'test' });
    expect(me.permissions).toEqual(expect.arrayContaining(['view_values', 'set_status']));
  });
});
