/* global process */
/**
 * API tests for the government-form OCR review workflow (#2755): sign-in, roles and
 * jurisdiction from account metadata, encryption of stored values, the fail-closed secret,
 * rate limits, body limits, the full applicant and staff flow, receipt codes, retention,
 * and routing through api/[...path].js with its Origin and CSRF checks.
 * All accounts, names and numbers are SYNTHETIC.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createFormOcrReviewHandler, defaultVerifyFormReviewActor } from '../api/_lib/handlers/form-ocr-review.js';
import { FORM_OCR_REVIEW_COLLECTIONS, FirestoreFormOcrReviewStore } from '../api/_lib/formOcrReviewStore.js';
import { createServerFormReviewCrypto, resolveFormReviewSecret } from '../api/_lib/formOcrReviewSecrets.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { verhoeffCheckDigit } from '../src/services/formOcrCorrectionService.js';
import { verifyAuditEntries } from '../src/services/formOcrReviewWorkflow.js';
import { FormReviewFirestoreFixture } from './helpers/formOcrReviewFirestore.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

const NOW = Date.parse('2026-12-09T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const SECRET = 'synthetic-test-secret-for-form-ocr-review-0001';
const ID_PREFIX = '34534534534';
const SYNTHETIC_ID = `${ID_PREFIX}${verhoeffCheckDigit(ID_PREFIX)}`;
const ACCOUNTS = {
  'tok-applicant': { actorId: 'user_applicant_a', role: 'citizen', jurisdiction: '' },
  'tok-applicant-b': { actorId: 'user_applicant_b', role: 'citizen', jurisdiction: '' },
  'tok-assistant': { actorId: 'user_assistant_dl', role: 'assistant', jurisdiction: 'IN-DL' },
  'tok-officer': { actorId: 'user_officer_dl', role: 'officer', jurisdiction: 'IN-DL' },
  'tok-officer-ka': { actorId: 'user_officer_ka', role: 'officer', jurisdiction: 'IN-KA' },
  'tok-auditor': { actorId: 'user_auditor', role: 'auditor', jurisdiction: '*' },
};
const verifyActor = async (req) => {
  const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const account = ACCOUNTS[token];
  return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'invalid_token' };
};

const VALUES = Object.freeze({
  certificateType: 'income',
  stateCode: 'IN-DL',
  applicantName: 'Asha Demo Kumari',
  dateOfBirth: '14/02/1991',
  age: '35',
  mobile: '9876543210',
  addressLine: 'House 12, Demo Lane, Sample Nagar',
  pincode: '110001',
  residenceType: 'rented',
  annualFamilyIncome: '180000',
  identityNumber: SYNTHETIC_ID,
});
const PLAINTEXT = ['Asha Demo Kumari', 'Demo Lane', '9876543210', SYNTHETIC_ID, '180000'];

function res() {
  return {
    statusCode: 200, body: null, headers: {}, writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

let db; let store; let handler; let clock;
const make = (over = {}) => createFormOcrReviewHandler({
  verifyActor,
  getStore: async () => store,
  resolveSecret: () => ({ ok: true, secret: SECRET, ephemeral: false }),
  rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  receiptLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  retentionDays: 30,
  nowMs: () => clock,
  ...over,
});
const call = async (method, path, { token, body, query, h = handler, headers = {} } = {}) => {
  const r = res();
  await h({ method, url: `/api/form-ocr-review${path}`, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body, query }, r);
  return r;
};
let seq = 0;
const submission = (over = {}) => ({
  clientSubmissionId: `api-test-submission-${String((seq += 1)).padStart(4, '0')}`,
  formId: 'certificate-application',
  formVersion: 1,
  language: 'en',
  mode: 'ocr',
  engine: { name: 'synthetic-engine', version: '0.1' },
  values: { ...VALUES },
  acknowledged: [],
  ocrAnalytics: { perField: { applicantName: { band: 'high', script: 'Latn', corrected: 0, distance: 'none' }, mobile: { band: 'low', script: 'Latn', corrected: 1, distance: 'small' } } },
  ...over,
});

describe('form OCR review API (#2755)', () => {
  beforeEach(() => {
    clock = NOW;
    db = new FormReviewFirestoreFixture();
    store = new FirestoreFormOcrReviewStore(db);
    handler = make();
  });

  it('serves a public health check with the forms and no records', async () => {
    const r = await call('GET', '');
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ service: 'form-ocr-review', status: 'healthy', retentionDays: 30, storage: { available: true, mode: 'firestore' } });
    expect(r.body.forms.map((f) => f.id)).toEqual(['certificate-application', 'civil-record-correction']);
    expect(r.body.languages).toEqual(['en', 'hi', 'bn', 'ta']);
    expect(r.body.submissions).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('requires a verified session for everything else', async () => {
    for (const path of ['/me', '/submissions', '/queue', '/analytics', '/audit-log']) {
      expect((await call('GET', path)).statusCode).toBe(401);
      expect((await call('GET', path, { token: 'tok-unknown' })).body.code).toBe('invalid_token');
    }
    expect((await call('POST', '/submissions', { body: submission() })).statusCode).toBe(401);
  });

  it('fails closed without a usable secret, and never stores anything then', async () => {
    const closed = make({ resolveSecret: () => ({ ok: false }) });
    const r = await call('POST', '/submissions', { token: 'tok-applicant', body: submission(), h: closed });
    expect(r.statusCode).toBe(503);
    expect(r.body.code).toBe('secret_not_configured');
    expect((await call('POST', '/receipt/status', { body: { receiptCode: 'AAAA-AAAA-AAAA' }, h: closed })).statusCode).toBe(503);
    expect((await call('GET', '', { h: closed })).statusCode).toBe(200);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)).toEqual([]);

    expect(resolveFormReviewSecret({ NODE_ENV: 'production' })).toEqual({ ok: false });
    expect(resolveFormReviewSecret({ VERCEL_ENV: 'preview', FORM_OCR_REVIEW_SECRET: 'too-short-0123456789' })).toEqual({ ok: false });
    expect(resolveFormReviewSecret({ NODE_ENV: 'production', FORM_OCR_REVIEW_SECRET: SECRET })).toEqual({ ok: true, secret: SECRET, ephemeral: false });
    const dev = resolveFormReviewSecret({ NODE_ENV: 'development' });
    expect(dev).toMatchObject({ ok: true, ephemeral: true });
    expect(dev.secret.length).toBeGreaterThanOrEqual(32);
  });

  it('reports role, jurisdiction and storage without the account id', async () => {
    const r = await call('GET', '/me', { token: 'tok-officer' });
    expect(r.body).toMatchObject({ ok: true, actor: { role: 'officer', jurisdiction: 'IN-DL' }, storage: 'firestore', sealing: 'aes-256-gcm', secret: 'configured', retentionDays: 30 });
    expect(r.body.actor.ref).toMatch(/^act-[a-f0-9]{24}$/);
    expect(JSON.stringify(r.body)).not.toContain('user_officer_dl');
  });

  it('stores submissions encrypted: no form value appears in Firestore or in the audit log', async () => {
    const r = await call('POST', '/submissions', { token: 'tok-applicant', body: submission() });
    expect(r.statusCode).toBe(201);
    expect(r.body.submission).toMatchObject({ status: 'submitted', workflowId: 'certificate-readiness' });
    expect(r.body.submission.handoff.summary.ruleId).toBe('income:IN-DL');
    const raw = JSON.stringify([...db.data.values()]);
    for (const value of PLAINTEXT) expect(raw).not.toContain(value);
    expect(raw).not.toContain('user_applicant_a');
    const [doc] = db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions);
    expect(doc.sealed).toMatchObject({ v: 1, alg: 'aes-256-gcm' });
    // The stored identity number is the masked one, even inside the encrypted values.
    const opened = createServerFormReviewCrypto(SECRET).sealer.open(doc.sealed, doc.submissionId);
    expect(opened.values.identityNumber).toBe(`XXXXXXXX${SYNTHETIC_ID.slice(-4)}`);
    expect(opened.values.applicantName).toBe('Asha Demo Kumari');
    expect(verifyAuditEntries(db.rows(FORM_OCR_REVIEW_COLLECTIONS.audit)).ok).toBe(true);
  });

  it('refuses sealed values moved to another record', async () => {
    const one = (await call('POST', '/submissions', { token: 'tok-applicant', body: submission() })).body.submission.submissionId;
    const two = (await call('POST', '/submissions', { token: 'tok-applicant', body: submission() })).body.submission.submissionId;
    const key = `${FORM_OCR_REVIEW_COLLECTIONS.submissions}/${two}`;
    db.data.set(key, { ...db.data.get(key), sealed: db.data.get(`${FORM_OCR_REVIEW_COLLECTIONS.submissions}/${one}`).sealed });
    const r = await call('GET', `/submissions/${two}/values`, { token: 'tok-applicant' });
    expect(r.statusCode).toBe(503);
    expect(r.body.code).toBe('values_unreadable');
    expect((await call('GET', `/submissions/${one}/values`, { token: 'tok-applicant' })).body.values.pincode).toBe('110001');
  });

  it('answers 422 with field keys and issue codes when the form is not ready, without echoing values', async () => {
    const r = await call('POST', '/submissions', { token: 'tok-applicant', body: submission({ values: { ...VALUES, mobile: '98765' } }) });
    expect(r.statusCode).toBe(422);
    expect(r.body).toMatchObject({ code: 'not_ready', unacknowledged: [{ field: 'mobile', code: 'phone_format' }] });
    expect(JSON.stringify(r.body)).not.toContain('98765');
    const ok = await call('POST', '/submissions', { token: 'tok-applicant', body: submission({ values: { ...VALUES, mobile: '98765' }, acknowledged: [{ field: 'mobile', code: 'phone_format' }] }) });
    expect(ok.statusCode).toBe(201);
  });

  it('rejects bad bodies, paths and methods', async () => {
    expect((await call('POST', '/submissions', { token: 'tok-applicant', body: '{oops' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/submissions', { token: 'tok-applicant', body: [1] })).body.code).toBe('invalid_body');
    expect((await call('POST', '/submissions', { token: 'tok-applicant', body: { values: { addressLine: 'x'.repeat(21000) } } })).body.code).toBe('invalid_body');
    const unknown = await call('POST', '/submissions', { token: 'tok-applicant', body: submission({ documentImage: 'data:image/png;base64,AAAA' }) });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.body.errors).toContain('unknown field: documentImage');
    const media = await call('POST', '/submissions', { token: 'tok-applicant', body: submission({ values: { ...VALUES, addressLine: 'data:image/jpeg;base64,AAAA' } }) });
    expect(media.body).toMatchObject({ code: 'invalid_value', field: 'addressLine' });
    expect((await call('GET', '/submissions/bad%20id', { token: 'tok-applicant' })).body.code).toBe('invalid_path');
    expect((await call('GET', '/nowhere', { token: 'tok-applicant' })).statusCode).toBe(404);
    expect((await call('DELETE', '/submissions', { token: 'tok-applicant' })).statusCode).toBe(405);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)).toHaveLength(0);
  });

  it('runs the applicant and staff flow end to end', async () => {
    const created = await call('POST', '/submissions', { token: 'tok-applicant', body: submission() });
    const id = created.body.submission.submissionId;
    expect((await call('GET', '/submissions', { token: 'tok-applicant' })).body.submissions).toHaveLength(1);
    expect((await call('GET', `/submissions/${id}`, { token: 'tok-applicant-b' })).statusCode).toBe(404);

    const queue = await call('GET', '/queue', { token: 'tok-assistant', query: { status: 'submitted' } });
    expect(queue.body.submissions.map((s) => s.submissionId)).toEqual([id]);
    expect(JSON.stringify(queue.body)).not.toContain('Asha');
    expect((await call('GET', '/queue', { token: 'tok-applicant' })).statusCode).toBe(403);
    expect((await call('GET', `/queue/${id}`, { token: 'tok-officer-ka' })).body.code).toBe('wrong_jurisdiction');
    expect((await call('GET', `/queue/${id}/values`, { token: 'tok-assistant' })).statusCode).toBe(403);
    expect((await call('GET', `/queue/${id}/values`, { token: 'tok-officer' })).body.values.applicantName).toBe('Asha Demo Kumari');

    const ask = await call('POST', `/queue/${id}/status`, { token: 'tok-officer', body: { status: 'action_required', reasonCode: 'value_unclear', fields: ['addressLine'] } });
    expect(ask.body.submission.actionRequest).toMatchObject({ reasonCode: 'value_unclear', fields: ['addressLine'] });
    expect((await call('POST', `/queue/${id}/status`, { token: 'tok-officer', body: { status: 'completed', note: 'called them' } })).statusCode).toBe(400);
    const again = await call('POST', `/submissions/${id}/resubmit`, { token: 'tok-applicant', body: { formVersion: 1, values: { ...VALUES, addressLine: 'House 14, Demo Lane, Sample Nagar' } } });
    expect(again.body.submission).toMatchObject({ status: 'submitted', revision: 2 });
    expect((await call('POST', `/queue/${id}/status`, { token: 'tok-officer', body: { status: 'completed' } })).body.submission.valuesErased).toBe(true);
    expect((await call('GET', `/submissions/${id}/values`, { token: 'tok-applicant' })).statusCode).toBe(410);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)[0].sealed).toBeNull();

    const analytics = await call('GET', '/analytics', { token: 'tok-auditor' });
    expect(analytics.body).toMatchObject({ total: 1, byStatus: { completed: 1 }, corrections: { rows: [], suppressedGroups: 2 } });
    const audit = await call('GET', '/audit-log', { token: 'tok-auditor' });
    expect(audit.body.chain.ok).toBe(true);
    expect(audit.body.entries.map((e) => e.type)).toEqual(['submitted', 'values_viewed', 'status_changed', 'resubmitted', 'completed_values_erased']);
    expect((await call('GET', '/audit-log', { token: 'tok-officer' })).statusCode).toBe(403);

    expect((await call('POST', `/submissions/${id}/delete`, { token: 'tok-applicant' })).body.deleted).toBe(true);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)).toEqual([]);
  });

  it('gives assisted applicants a receipt code for status and deletion', async () => {
    const assisted = { applicantPresent: true, applicantConsent: true };
    expect((await call('POST', '/submissions', { token: 'tok-applicant', body: submission({ assisted }) })).statusCode).toBe(403);
    const r = await call('POST', '/submissions', { token: 'tok-assistant', body: submission({ assisted }) });
    expect(r.statusCode).toBe(201);
    const code = r.body.receiptCode;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    expect(JSON.stringify([...db.data.values()])).not.toContain(code);
    const status = await call('POST', '/receipt/status', { body: { receiptCode: code } });
    expect(status.body.submission).toMatchObject({ status: 'submitted', formId: 'certificate-application' });
    expect(JSON.stringify(status.body)).not.toContain('Asha');
    expect((await call('POST', '/receipt/status', { body: { receiptCode: code, extra: 1 } })).body.code).toBe('invalid_body');
    expect((await call('POST', '/receipt/status', { body: { receiptCode: 'ZZZZ-ZZZZ-ZZZZ' } })).statusCode).toBe(404);
    expect((await call('POST', '/receipt/delete', { body: { receiptCode: code } })).body.deleted).toBe(true);
    expect((await call('POST', '/receipt/status', { body: { receiptCode: code } })).statusCode).toBe(404);
  });

  it('enforces retention on reads and through the purge endpoint', async () => {
    const id = (await call('POST', '/submissions', { token: 'tok-applicant', body: submission() })).body.submission.submissionId;
    await call('POST', '/submissions', { token: 'tok-applicant-b', body: submission() });
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)[0].expiresAt.getTime()).toBe(NOW + 30 * DAY);
    clock = NOW + 30 * DAY;
    expect((await call('GET', `/submissions/${id}`, { token: 'tok-applicant' })).statusCode).toBe(404);
    expect((await call('POST', '/retention/purge', { token: 'tok-applicant' })).statusCode).toBe(403);
    const purged = await call('POST', '/retention/purge', { token: 'tok-auditor' });
    expect(purged.body).toEqual({ ok: true, purged: 1 });
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)).toEqual([]);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.audit).filter((e) => e.type === 'purged_expired')).toHaveLength(2);
  });

  it('rate limits per address, per receipt lookup and per submitting account', async () => {
    const tight = make({ rateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    const headers = { 'x-vercel-forwarded-for': '203.0.113.9' };
    await call('GET', '', { h: tight, headers });
    await call('GET', '', { h: tight, headers });
    const limited = await call('GET', '', { h: tight, headers });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeTruthy();

    const receipts = make({ receiptLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    await call('POST', '/receipt/status', { h: receipts, headers, body: { receiptCode: 'AAAA-AAAA-AAAA' } });
    expect((await call('POST', '/receipt/status', { h: receipts, headers, body: { receiptCode: 'AAAA-AAAA-AAAA' } })).statusCode).toBe(429);

    const submits = make({ submitLimiter: createRateLimiter({ limit: 1, windowMs: 60000 }) });
    expect((await call('POST', '/submissions', { h: submits, token: 'tok-applicant', body: submission() })).statusCode).toBe(201);
    expect((await call('POST', '/submissions', { h: submits, token: 'tok-applicant', body: submission() })).statusCode).toBe(429);
    expect((await call('POST', '/submissions', { h: submits, token: 'tok-applicant-b', body: submission() })).statusCode).toBe(201);
  });

  it('answers 503 when storage is down', async () => {
    const down = make({ getStore: async () => { throw new Error('no firestore'); } });
    expect((await call('GET', '/me', { token: 'tok-applicant', h: down })).body.code).toBe('storage_unavailable');
    expect((await call('GET', '', { h: down })).body.storage).toEqual({ available: false });
    db.failNext = true;
    expect((await call('POST', '/submissions', { token: 'tok-applicant', body: submission() })).statusCode).toBe(503);
  });
});

describe('defaultVerifyFormReviewActor (Clerk)', () => {
  const req = { headers: { authorization: 'Bearer synthetic.session.token' } };
  let saved;
  beforeEach(() => { saved = process.env.CLERK_SECRET_KEY; });
  afterEach(() => {
    if (saved === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = saved;
  });

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyFormReviewActor({ headers: {} })).toMatchObject({ ok: false, status: 401 });
    delete process.env.CLERK_SECRET_KEY;
    expect(await defaultVerifyFormReviewActor(req)).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes the role and jurisdiction from publicMetadata, never from the request', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_synthetic';
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { formReviewRole: 'assistant', jurisdiction: 'IN-DL' } });
    expect(await defaultVerifyFormReviewActor({ ...req, body: { role: 'officer' } })).toEqual({ ok: true, actorId: 'user_synthetic_1', role: 'assistant', jurisdiction: 'IN-DL' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin' } });
    expect(await defaultVerifyFormReviewActor(req)).toMatchObject({ role: 'officer', jurisdiction: '*' });
    clerk.getUser = async () => ({ publicMetadata: { formReviewRole: 'superuser' } });
    expect(await defaultVerifyFormReviewActor(req)).toMatchObject({ ok: true, role: 'citizen', jurisdiction: '' });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyFormReviewActor(req)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });
});

describe('route registration in api/[...path].js', () => {
  // The full default export also runs the gateway middleware, which currently recurses
  // inside the error-contract proxy when a handler is reached in-process (the existing
  // public-toilets dispatcher test fails the same way on main). Routing is checked on the
  // dispatcher with the same request-security wrapper and without the gateway.
  const router = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('serves the health check and routes sub-paths to the handler', async () => {
    const health = res();
    await router({ method: 'GET', url: '/api/form-ocr-review', headers: {}, query: { path: ['form-ocr-review'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('form-ocr-review');

    const me = res();
    await router({ method: 'GET', url: '/api/form-ocr-review/me', headers: {}, query: { path: ['form-ocr-review', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
    expect(me.body.code).toBe('authentication_required');
  });

  it('keeps the CSRF and Origin protection for mutations', async () => {
    const forgedOrigin = { method: 'POST', url: '/api/form-ocr-review/submissions', query: { path: ['form-ocr-review', 'submissions'] }, body: submission(),
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json' } };
    const forged = res();
    await router(forgedOrigin, forged);
    expect(forged.statusCode).toBe(403);
    expect(forged.body.code).toBe('ORIGIN_NOT_ALLOWED');
    const viaDefault = res();
    await apiRouter({ ...forgedOrigin }, viaDefault);
    expect(viaDefault.statusCode).toBe(403);

    const cookieOnly = res();
    await router({ ...forgedOrigin, headers: { origin: 'http://localhost:5173', cookie: 'session=abc', 'content-type': 'application/json' } }, cookieOnly);
    expect(cookieOnly.statusCode).toBe(403);
    expect(cookieOnly.body.code).toBe('CSRF_TOKEN_MISSING');
  });
});
