// @vitest-environment jsdom
/**
 * Browser-side helpers and API client of the government-form OCR review (#2755).
 * All data is SYNTHETIC.
 */
import { describe, expect, it, vi } from 'vitest';
import { GOVERNMENT_FORMS, SAMPLE_OCR_RESULTS, getGovernmentForm } from '../data/formOcrGovernmentForms.js';
import { createFormReviewTranslator, FORM_REVIEW_STRINGS, announceCatalog } from '../data/formOcrReviewStrings.js';
import { collectSubmission, newClientSubmissionId, parseOcrResultText, prefillFromPrevious, startReviewSession } from './formOcrReviewSession.js';
import { createDemoFormReviewClient, createHttpFormReviewClient } from './formOcrReviewClient.js';
import { validateSubmissionBody } from './formOcrReviewWorkflow.js';

const certificate = getGovernmentForm('certificate-application');

describe('parseOcrResultText', () => {
  it('accepts the structured OCR input format of the review core', () => {
    const r = parseOcrResultText(JSON.stringify({ formId: 'certificate-application', ...SAMPLE_OCR_RESULTS['certificate-application'] }));
    expect(r.ok).toBe(true);
    expect(r.formId).toBe('certificate-application');
    expect(r.ocr.engine).toEqual({ name: 'sample-structured-ocr', version: 'synthetic-1' });
  });

  it('refuses empty, unstructured, oversized and image-carrying input', () => {
    expect(parseOcrResultText('').code).toBe('ocr_empty');
    expect(parseOcrResultText('hello').code).toBe('ocr_not_structured');
    expect(parseOcrResultText('[1,2]').code).toBe('ocr_not_structured');
    expect(parseOcrResultText(JSON.stringify({ engine: { name: 'x' }, fields: [] })).code).toBe('ocr_not_structured');
    expect(parseOcrResultText('x'.repeat(200001)).code).toBe('ocr_too_large');
    const withImage = { engine: { name: 'x', version: '1' }, fields: [], page: 'data:image/png;base64,AAAA' };
    expect(parseOcrResultText(JSON.stringify(withImage)).code).toBe('ocr_image_data');
  });
});

describe('collectSubmission', () => {
  it('builds an OCR body the server accepts, with value-free analytics', () => {
    const session = startReviewSession(certificate, SAMPLE_OCR_RESULTS['certificate-application']);
    session.confirmHighConfidence();
    session.correct('stateCode', 'IN-DL');
    session.correct('mobile', '9876543210');
    for (const key of ['guardianName', 'age', 'addressLine', 'annualFamilyIncome']) session.confirm(key);
    const out = collectSubmission(session);
    expect(out.mode).toBe('ocr');
    expect(out.values.stateCode).toBe('IN-DL');
    expect(out.ocrAnalytics.perField.stateCode).toEqual({ band: 'medium', script: 'Latn', corrected: 1, distance: 'medium' });
    expect(JSON.stringify(out.ocrAnalytics)).not.toContain('Asha');
    const body = { clientSubmissionId: newClientSubmissionId(), formId: certificate.id, formVersion: 1, language: 'en', ...out };
    expect(validateSubmissionBody(body).ok).toBe(true);
  });

  it('marks a manual session and a resumed previous submission as manual input', () => {
    const manual = collectSubmission(startReviewSession(certificate, null));
    expect(manual.mode).toBe('manual');
    expect(manual.engine).toBeNull();
    const resumed = collectSubmission(startReviewSession(certificate, prefillFromPrevious(certificate, { applicantName: 'Demo' }, [])));
    expect(resumed.mode).toBe('manual');
    expect(resumed.ocrAnalytics).toBeNull();
  });
});

describe('prefillFromPrevious', () => {
  it('puts flagged fields in the low band and leaves masked numbers to be typed again', () => {
    const form = getGovernmentForm('civil-record-correction');
    const ocr = prefillFromPrevious(form, { personName: 'Demo Name', registrationNumber: 'XXXXXXXXX0042', eventPlace: 'Demo Town' }, ['personName']);
    expect(ocr.fields).toEqual([
      { key: 'personName', text: 'Demo Name', confidence: 0 },
      { key: 'eventPlace', text: 'Demo Town', confidence: 1 },
    ]);
    const session = startReviewSession(form, ocr);
    const view = session.view();
    expect(view.fields.find((f) => f.key === 'personName').band).toBe('low');
    expect(view.fields.find((f) => f.key === 'registrationNumber').status).toBe('pending');
  });
});

describe('newClientSubmissionId', () => {
  it('returns 24 letters and digits from the given random source', () => {
    const id = newClientSubmissionId((a) => a.fill(7));
    expect(id).toBe('h'.repeat(24));
    expect(newClientSubmissionId()).toMatch(/^[a-z0-9]{24}$/);
  });
});

describe('strings', () => {
  it('has every English key in Hindi, Bengali and Tamil, with the same placeholders', () => {
    const en = FORM_REVIEW_STRINGS.en;
    for (const code of ['hi', 'bn', 'ta']) {
      const dict = FORM_REVIEW_STRINGS[code];
      expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
      for (const [key, value] of Object.entries(en)) {
        const vars = (s) => (s.match(/\{\w+\}/g) || []).sort();
        expect(vars(dict[key]), `${code} ${key}`).toEqual(vars(value));
      }
    }
  });

  it('falls back to English and fills placeholders; the announce catalog localises the whole sentence', () => {
    const t = createFormReviewTranslator('xx');
    expect(t('result.reference', { ref: 'FRV-1' })).toBe('Reference: FRV-1');
    expect(t('no.such.key')).toBe('no.such.key');
    const session = startReviewSession(certificate, SAMPLE_OCR_RESULTS['certificate-application'], { language: 'hi' });
    const sentence = session.announce('pincode', announceCatalog(createFormReviewTranslator('hi')));
    expect(sentence).toBe('पिन कोड. आपके दस्तावेज़ से पढ़ा गया, उच्च भरोसा. मान: 110001.');
    expect(GOVERNMENT_FORMS).toHaveLength(2);
  });
});

describe('HTTP client', () => {
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

  it('sends the bearer token, CSRF header and JSON body, and maps errors to codes', async () => {
    document.cookie = 'csrf_token=csrf-xyz';
    const fetchImpl = vi.fn(async () => json(422, { ok: false, code: 'not_ready', unreviewed: ['applicantName'], unacknowledged: [{ field: 'pincode', code: 'pincode_format' }] }));
    const client = createHttpFormReviewClient({ getToken: async () => 'tok-1', fetchImpl });
    const r = await client.submit({ formId: 'certificate-application' });
    expect(r).toMatchObject({ ok: false, status: 422, code: 'not_ready', unreviewed: ['applicantName'] });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/form-ocr-review/submissions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok-1');
    expect(init.headers['X-CSRF-Token']).toBe('csrf-xyz');
    expect(JSON.parse(init.body)).toEqual({ formId: 'certificate-application' });
  });

  it('does not send the token to public endpoints, encodes ids and reports network errors', async () => {
    const fetchImpl = vi.fn(async () => json(200, { ok: true }));
    const client = createHttpFormReviewClient({ getToken: async () => 'tok-1', fetchImpl });
    await client.receiptStatus('ABCD-EFGH-JKMN');
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBeUndefined();
    await client.queueValues('fsr-a/b');
    expect(fetchImpl.mock.calls[1][0]).toBe('/api/form-ocr-review/queue/fsr-a%2Fb/values');
    await client.queue({ status: 'submitted', empty: '' });
    expect(fetchImpl.mock.calls[2][0]).toBe('/api/form-ocr-review/queue?status=submitted');
    const offline = createHttpFormReviewClient({ fetchImpl: async () => { throw new TypeError('offline'); } });
    expect(await offline.whoami()).toEqual({ ok: false, code: 'network_error', status: 0 });
  });
});

describe('demo client', () => {
  it('runs the same workflow in memory with demo users and a seeded synthetic submission', async () => {
    const client = createDemoFormReviewClient();
    expect((await client.whoami()).actor.role).toBe('citizen');
    expect((await client.queue()).code).toBe('forbidden');
    expect(client.setActor('officer')).toBe('officer');
    const queue = await client.queue();
    expect(queue.ok).toBe(true);
    expect(queue.submissions).toHaveLength(1);
    expect((await client.config()).storage).toEqual({ available: true, mode: 'memory' });
    expect(client.setActor('nobody')).toBe('officer');
  });
});
