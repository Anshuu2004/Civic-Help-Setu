/**
 * Clients for the government-form OCR review page (#2755).
 *
 * - createHttpFormReviewClient: calls /api/form-ocr-review with the Clerk session token and
 *   the CSRF header, like the other workspace API clients. Roles come from the server only.
 * - createDemoFormReviewClient: runs the same workflow and rules in the browser on an
 *   in-memory store, with a role selector and SYNTHETIC data. Used when sign-in is not
 *   configured, so the page can be tried locally. Values are not encrypted in demo mode
 *   (they never leave the tab) and everything is gone when the tab closes.
 *
 * Both return { ok:true, ... } or { ok:false, code, status?, errors?, unreviewed?, unacknowledged? }.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { sha256Hex } from './formOcrCorrectionService.js';
import { FORM_REVIEW_LANGUAGES, publicFormList } from '../data/formOcrGovernmentForms.js';
import { ACTION_REASON_CODES, SUBMISSION_STATUSES, createFormOcrReviewWorkflow } from './formOcrReviewWorkflow.js';
import { createMemoryFormOcrReviewStore } from './formOcrReviewMemoryStore.js';

export const FORM_OCR_REVIEW_API = '/api/form-ocr-review';

const qs = (query = {}) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
};

async function readToken(getToken) {
  try {
    return getToken ? await getToken() : null;
  } catch {
    return null;
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function createHttpFormReviewClient({ getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body, auth = true } = {}) {
    const token = auth ? await readToken(getToken) : null;
    const doFetch = fetchImpl || globalThis.fetch;
    let response;
    try {
      response = await doFetch(`${FORM_OCR_REVIEW_API}${path}`, {
        method,
        credentials: 'same-origin',
        headers: withCsrfHeaders({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return { ok: false, code: 'network_error', status: 0 };
    }
    const data = await readJson(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: (data && (data.code || data.error)) || (response.status === 429 ? 'rate_limited' : 'request_failed'),
        errors: data && Array.isArray(data.errors) ? data.errors : [],
        unreviewed: data && Array.isArray(data.unreviewed) ? data.unreviewed : [],
        unacknowledged: data && Array.isArray(data.unacknowledged) ? data.unacknowledged : [],
      };
    }
    return { ...(data || {}), ok: true, status: response.status };
  }

  const id = (value) => encodeURIComponent(value);
  return {
    mode: 'live',
    config: () => call('', { auth: false }),
    whoami: () => call('/me'),
    submit: (body) => call('/submissions', { method: 'POST', body }),
    mySubmissions: () => call('/submissions'),
    mySubmission: (submissionId) => call(`/submissions/${id(submissionId)}`),
    myValues: (submissionId) => call(`/submissions/${id(submissionId)}/values`),
    resubmit: (submissionId, body) => call(`/submissions/${id(submissionId)}/resubmit`, { method: 'POST', body }),
    deleteMine: (submissionId) => call(`/submissions/${id(submissionId)}/delete`, { method: 'POST', body: {} }),
    queue: (query) => call(`/queue${qs(query)}`),
    queueItem: (submissionId) => call(`/queue/${id(submissionId)}`),
    queueValues: (submissionId) => call(`/queue/${id(submissionId)}/values`),
    setStatus: (submissionId, body) => call(`/queue/${id(submissionId)}/status`, { method: 'POST', body }),
    receiptStatus: (receiptCode) => call('/receipt/status', { method: 'POST', body: { receiptCode }, auth: false }),
    receiptDelete: (receiptCode) => call('/receipt/delete', { method: 'POST', body: { receiptCode }, auth: false }),
    analytics: () => call('/analytics'),
    auditLog: () => call('/audit-log'),
    purge: () => call('/retention/purge', { method: 'POST', body: {} }),
  };
}

/** Demo users: labels for trying the workflow, not accounts. */
export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'applicant', ref: 'act-demo-applicant', role: 'citizen', jurisdiction: '' }),
  Object.freeze({ key: 'assistant', ref: 'act-demo-assistant', role: 'assistant', jurisdiction: 'IN-DL' }),
  Object.freeze({ key: 'officer', ref: 'act-demo-officer', role: 'officer', jurisdiction: 'IN-DL' }),
  Object.freeze({ key: 'auditor', ref: 'act-demo-auditor', role: 'auditor', jurisdiction: '*' }),
]);

const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** A second synthetic applicant's form, so the staff queue is not empty in the demo. */
async function seedDemo(workflow) {
  const other = { ref: 'act-demo-other-applicant', role: 'citizen', jurisdiction: '' };
  await workflow.submit(other, {
    clientSubmissionId: 'demo-seed-submission-0001',
    formId: 'certificate-application',
    formVersion: 1,
    language: 'hi',
    mode: 'ocr',
    engine: { name: 'sample-structured-ocr', version: 'synthetic-1' },
    values: {
      certificateType: 'domicile', stateCode: 'IN-DL', applicantName: 'Demo Applicant Two', dateOfBirth: '01/06/1985',
      mobile: '9000000001', addressLine: 'Flat 3, Example Road, Demo Colony', pincode: '110002', residenceType: 'family',
    },
    acknowledged: [],
    ocrAnalytics: { perField: { applicantName: { band: 'medium', script: 'Deva', corrected: 1, distance: 'small' }, pincode: { band: 'high', script: 'Latn', corrected: 0, distance: 'none' } } },
  });
}

export function createDemoFormReviewClient({ nowMs = () => Date.now() } = {}) {
  const store = createMemoryFormOcrReviewStore();
  // A per-tab salt keeps demo ids apart between tabs. Demo only: no secret is involved.
  const salt = Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
  const workflow = createFormOcrReviewWorkflow({
    store,
    sealer: { mode: 'none-demo', seal: (value, aad) => ({ alg: 'none-demo', aad, value: JSON.parse(JSON.stringify(value)) }), open: (sealed) => JSON.parse(JSON.stringify(sealed.value)) },
    keyedHash: (purpose, input) => sha256Hex(`demo:${salt}:${purpose}:${input}`),
    randomBytes,
    nowMs,
  });
  let current = DEMO_ACTORS[0];
  const ready = seedDemo(workflow).catch(() => {});
  const as = (fn) => ready.then(() => fn(current));
  return {
    mode: 'demo',
    actors: DEMO_ACTORS,
    setActor(key) {
      current = DEMO_ACTORS.find((a) => a.key === key) || current;
      return current.key;
    },
    actorKey: () => current.key,
    config: async () => ({ ok: true, languages: FORM_REVIEW_LANGUAGES, forms: publicFormList(), statuses: SUBMISSION_STATUSES, reasonCodes: ACTION_REASON_CODES, retentionDays: workflow.retentionDays, storage: { available: true, mode: 'memory' } }),
    whoami: () => as((a) => workflow.whoami(a)),
    submit: (body) => as((a) => workflow.submit(a, body)),
    mySubmissions: () => as((a) => workflow.listOwn(a)),
    mySubmission: (submissionId) => as((a) => workflow.getOwn(a, submissionId)),
    myValues: (submissionId) => as((a) => workflow.ownValues(a, submissionId)),
    resubmit: (submissionId, body) => as((a) => workflow.resubmit(a, submissionId, body)),
    deleteMine: (submissionId) => as((a) => workflow.deleteOwn(a, submissionId)),
    queue: (query) => as((a) => workflow.listQueue(a, query)),
    queueItem: (submissionId) => as((a) => workflow.getForStaff(a, submissionId)),
    queueValues: (submissionId) => as((a) => workflow.staffValues(a, submissionId)),
    setStatus: (submissionId, body) => as((a) => workflow.setStatus(a, submissionId, body)),
    receiptStatus: (receiptCode) => ready.then(() => workflow.receiptStatus(receiptCode)),
    receiptDelete: (receiptCode) => ready.then(() => workflow.receiptDelete(receiptCode)),
    analytics: () => as((a) => workflow.analytics(a)),
    auditLog: () => as((a) => workflow.auditLog(a)),
    purge: () => as((a) => workflow.purgeExpired(a)),
  };
}
