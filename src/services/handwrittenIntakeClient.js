/**
 * Clients for the handwritten counter intake page (#2756).
 *
 * - createHttpIntakeClient: calls /api/handwritten-intake with the Clerk session token and
 *   the CSRF header, like the other staff workspaces. Roles come from the server only.
 * - createDemoIntakeClient: runs the same workflow and checks in this tab on an in-memory
 *   store, for trying the page without staff sign-in. It can pretend to be offline so the
 *   queue states can be practised. Nothing is sent anywhere.
 * - toQueueSender: turns a client into the `send(payload, intakeId)` function of the core's
 *   offline queue, marking refusals that cannot succeed on a retry as permanent.
 * - Recogniser hook: the handwriting recogniser stays a replaceable component
 *   ({ engine: { name, version }, recognise(input) }) and none is bundled. Without one the
 *   record opens for manual entry, which is the core's own fallback.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { generateUUID } from './citizenDraftSyncEngine.js';
import { DISCLAIMER, SERVICE_VERSION } from './handwrittenCounterIntakeService.js';
import { INTAKE_ID_RE, INTAKE_WORKFLOW_VERSION, PERMANENT_SUBMIT_CODES, createHandwrittenIntakeWorkflow, listIntakeForms } from './handwrittenIntakeWorkflow.js';
import { createMemoryIntakeStore } from './handwrittenIntakeMemoryStore.js';

export const HANDWRITTEN_INTAKE_API = '/api/handwritten-intake';

/** A new record id (`hci-` + a random UUID). It is also the idempotency key of the submission. */
export function newIntakeId() {
  const id = `hci-${String(generateUUID()).toLowerCase()}`;
  if (!INTAKE_ID_RE.test(id)) throw new Error('could not create a record id');
  return id;
}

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

export function createHttpIntakeClient({ getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body } = {}) {
    const token = await readToken(getToken);
    const doFetch = fetchImpl || globalThis.fetch;
    let response;
    try {
      response = await doFetch(`${HANDWRITTEN_INTAKE_API}${path}`, {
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
      };
    }
    return { ...(data || {}), ok: true, status: response.status };
  }

  return {
    mode: 'live',
    config: () => call(''),
    whoami: () => call('/me'),
    submit: (intakeId, record) => call('/records', { method: 'POST', body: { intakeId, record } }),
    record: (intakeId) => call(`/records/${encodeURIComponent(intakeId)}`),
    records: () => call('/records'),
    deleteRecord: (intakeId, reason) => call(`/records/${encodeURIComponent(intakeId)}/delete`, { method: 'POST', body: { reason } }),
    runRetention: () => call('/retention/run', { method: 'POST', body: {} }),
    auditLog: () => call('/audit-log'),
  };
}

const DEMO_ACTORS = Object.freeze({
  counter_staff: Object.freeze({ ref: 'demo-counter-staff', role: 'counter_staff', officeId: '*' }),
  supervisor: Object.freeze({ ref: 'demo-supervisor', role: 'supervisor', officeId: '*' }),
});

export function createDemoIntakeClient({ nowMs = () => Date.now(), retentionDays } = {}) {
  const store = createMemoryIntakeStore();
  const workflow = createHandwrittenIntakeWorkflow({ store, nowMs, ...(retentionDays ? { retentionDays } : {}) });
  let current = 'counter_staff';
  let offline = false;
  const as = (fn) => Promise.resolve().then(() => fn(DEMO_ACTORS[current]));
  return {
    mode: 'demo',
    roles: Object.keys(DEMO_ACTORS),
    setRole(role) {
      if (DEMO_ACTORS[role]) current = role;
      return current;
    },
    role: () => current,
    /** Demo only: make submissions fail like a lost connection. */
    setOffline(value) {
      offline = Boolean(value);
      return offline;
    },
    isOffline: () => offline,
    config: async () => ({
      ok: true, service: 'handwritten-intake', version: INTAKE_WORKFLOW_VERSION, serviceVersion: SERVICE_VERSION,
      disclaimer: DISCLAIMER, retentionDays: workflow.retentionDays, recogniser: 'none', forms: listIntakeForms(),
    }),
    whoami: () => as((a) => workflow.whoami(a)),
    submit: (intakeId, record) => (offline ? Promise.resolve({ ok: false, code: 'network_error', status: 0 })
      : as((a) => workflow.submit(a, JSON.parse(JSON.stringify({ intakeId, record }))))),
    record: (intakeId) => as((a) => workflow.getRecord(a, intakeId)),
    records: () => as((a) => workflow.listRecords(a)),
    deleteRecord: (intakeId, reason) => as((a) => workflow.deleteRecord(a, intakeId, { reason })),
    runRetention: () => as((a) => workflow.runRetention(a)),
    auditLog: () => as((a) => workflow.auditLog(a)),
  };
}

/** `send(payload, intakeId)` for the core's offline queue. */
export function toQueueSender(client) {
  return async (payload, intakeId) => {
    const result = await client.submit(intakeId, payload);
    if (result && result.ok) return { ok: true };
    const code = (result && result.code) || 'unknown';
    return { ok: false, error: code, permanent: PERMANENT_SUBMIT_CODES.includes(code) };
  };
}

// ---------------------------------------------------------------------------
// Recogniser hook
// ---------------------------------------------------------------------------

/**
 * Run an optional recogniser. Returns its output, or null when there is none or it failed,
 * in which case the core opens the record for manual entry.
 */
export async function runRecogniser(recogniser, input) {
  if (!recogniser || typeof recogniser.recognise !== 'function') return null;
  try {
    const out = await recogniser.recognise(input);
    return out && typeof out === 'object' && Array.isArray(out.fields) ? out : null;
  } catch {
    return null;
  }
}

// SYNTHETIC sample text, written by hand to show each kind of uncertainty reason in the demo.
// It is not the output of any model and says nothing about recognition accuracy.
const DEMO_SAMPLES = Object.freeze({
  applicantName: ['Asha Kumari', 0.94],
  guardianName: ['Ramesh Kumar', 0.71],
  dateOfBirth: ['1O-04-1990', 0.62],
  mobileNumber: ['98OO12345', 0.55],
  address: ['House 12, Demo Nagar', 0.88],
  pinCode: ['११०००१', 0.9],
  purpose: ['Scholarship application', 0.8],
  vehicleClass: ['LMV', 0.97],
});

/** Demo-only stand-in that returns fixed synthetic text. Never used in live mode. */
export function createSyntheticDemoRecogniser() {
  const engine = { name: 'synthetic-demo-sample', version: '1' };
  return {
    engine,
    async recognise({ form }) {
      return {
        engine,
        fields: form.fields.filter((f) => DEMO_SAMPLES[f.key]).map((f) => ({ key: f.key, text: DEMO_SAMPLES[f.key][0], confidence: DEMO_SAMPLES[f.key][1] })),
      };
    },
  };
}
