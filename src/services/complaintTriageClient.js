/**
 * Clients for the complaint triage workspace (#2752).
 *
 *  - createApiComplaintClient: calls /api/complaint-triage with the Clerk session token
 *    (Bearer) and the double-submit CSRF header.
 *  - createDemoComplaintClient: runs the same workflow in the browser on the in-memory
 *    store and the synthetic areas. Nothing leaves the tab and everything is lost on
 *    reload. The demo users are labels, not accounts.
 *
 * Both return the same shapes, so the page does not care which one it has.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { createComplaintTriageWorkflow, statusForErrorCode } from './complaintTriageWorkflowService.js';
import { MemoryComplaintTriageStore } from './complaintTriageMemoryStore.js';

export const API_BASE = '/api/complaint-triage';

export class ComplaintClientError extends Error {
  constructor(code, status, details) {
    super(code);
    this.name = 'ComplaintClientError';
    this.code = code;
    this.status = status;
    this.details = Array.isArray(details) ? details : [];
  }
}

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

const enc = (id) => encodeURIComponent(String(id));

/**
 * Through the app's API dispatcher a failure can be rewritten into the shared error
 * contract (api/_lib/errorContract.js), which has a generic code and no field details.
 * The page then works from the HTTP status. A direct handler call keeps the codes.
 */
const CODE_BY_STATUS = Object.freeze({
  400: 'invalid_input',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'body_too_large',
  422: 'invalid_input',
  429: 'rate_limited',
  503: 'service_unavailable',
});

function errorFromResponse(status, data) {
  const contract = data && data.errorVersion !== undefined;
  const code = !contract && typeof data?.code === 'string' ? data.code : CODE_BY_STATUS[status] || 'generic';
  return new ComplaintClientError(code, status, contract ? [] : data?.details);
}

export function createApiComplaintClient({ getToken = null, fetchImpl = (...args) => globalThis.fetch(...args), baseUrl = API_BASE } = {}) {
  async function request(path, { method = 'GET', body } = {}) {
    let token = null;
    if (typeof getToken === 'function') {
      try {
        token = await getToken();
      } catch {
        token = null;
      }
    }
    const headers = withCsrfHeaders({
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ComplaintClientError('network_unavailable', 0);
    }
    const data = await Promise.resolve()
      .then(() => response.json())
      .catch(() => null);
    if (!response.ok) throw errorFromResponse(response.status, data);
    if (!data || typeof data !== 'object') throw new ComplaintClientError('invalid_response', response.status);
    return data;
  }

  const post = (path, body = {}) => request(path, { method: 'POST', body });
  return {
    mode: 'live',
    hasToken: typeof getToken === 'function',
    health: () => request(''),
    me: () => request('/me'),
    summary: (params) => request(`/summary${queryString(params)}`),
    submit: (body) => post('/complaints', body),
    listMine: (params) => request(`/complaints/mine${queryString(params)}`),
    getComplaint: (id, params) => request(`/complaints/${enc(id)}${queryString(params)}`),
    requestCorrection: (id, body) => post(`/complaints/${enc(id)}/corrections`, body),
    decideCorrection: (id, correctionId, body) => post(`/complaints/${enc(id)}/corrections/${enc(correctionId)}/decision`, body),
    appeal: (id, body) => post(`/complaints/${enc(id)}/appeal`, body),
    decideAppeal: (id, body) => post(`/complaints/${enc(id)}/appeal/decision`, body),
    confirmResolution: (id) => post(`/complaints/${enc(id)}/confirm-resolution`),
    withdraw: (id) => post(`/complaints/${enc(id)}/withdraw`),
    review: (id, body) => post(`/complaints/${enc(id)}/review`, body),
    departmentAction: (id, body) => post(`/complaints/${enc(id)}/department-action`, body),
    close: (id, body) => post(`/complaints/${enc(id)}/close`, body),
    listQueue: (params) => request(`/queue${queryString(params)}`),
    listNotifications: () => request('/notifications'),
    markNotificationRead: (id) => post(`/notifications/${enc(id)}/read`),
    auditLog: (params) => request(`/audit-log${queryString(params)}`),
    runRetention: () => post('/retention/run'),
  };
}

/** Demo users. Labels for trying the workflow, not accounts. */
export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'citizen_a', type: 'human', id: 'demo-citizen-a', role: 'citizen', jurisdiction: '' }),
  Object.freeze({ key: 'citizen_b', type: 'human', id: 'demo-citizen-b', role: 'citizen', jurisdiction: '' }),
  Object.freeze({ key: 'officer_north', type: 'human', id: 'demo-officer-north', role: 'triage_officer', jurisdiction: 'demo-north' }),
  Object.freeze({ key: 'supervisor_north', type: 'human', id: 'demo-supervisor-north', role: 'supervisor', jurisdiction: 'demo-north' }),
  Object.freeze({ key: 'supervisor_all', type: 'human', id: 'demo-supervisor-all', role: 'supervisor', jurisdiction: '*' }),
  // A second appeal needs a supervisor who decided neither the decision nor the first appeal.
  Object.freeze({ key: 'supervisor_appeals', type: 'human', id: 'demo-supervisor-appeals', role: 'supervisor', jurisdiction: '*' }),
  Object.freeze({ key: 'department_north', type: 'human', id: 'demo-department-north', role: 'department_officer', jurisdiction: 'demo-north' }),
  Object.freeze({ key: 'auditor', type: 'human', id: 'demo-auditor', role: 'auditor', jurisdiction: '*' }),
]);

export function createDemoComplaintClient({ actorKey = DEMO_ACTORS[0].key, clock } = {}) {
  const store = new MemoryComplaintTriageStore({ maxDocsPerCollection: 2000 });
  const workflow = createComplaintTriageWorkflow({ store, ...(clock ? { clock } : {}) });
  let current = DEMO_ACTORS.find((a) => a.key === actorKey) || DEMO_ACTORS[0];

  const actor = () => ({ type: current.type, id: current.id, role: current.role, jurisdiction: current.jurisdiction });
  async function run(work) {
    try {
      return await work();
    } catch (err) {
      const code = typeof err?.code === 'string' ? err.code : 'generic';
      throw new ComplaintClientError(code, statusForErrorCode(code), err?.details);
    }
  }

  return {
    mode: 'demo',
    hasToken: true,
    setActor(key) {
      current = DEMO_ACTORS.find((a) => a.key === key) || current;
    },
    actorKey: () => current.key,
    health: async () => ({ ...workflow.config(), status: 'healthy', storage: { kind: 'memory', persistent: false }, areasSynthetic: true }),
    me: async () => ({ role: current.role, jurisdiction: current.jurisdiction, storage: { kind: 'memory', persistent: false } }),
    summary: (params = {}) => run(() => workflow.summary(actor(), params)),
    submit: (body) => run(() => workflow.submitComplaint(actor(), body)),
    listMine: (params = {}) => run(() => workflow.listMine(actor(), params)),
    getComplaint: (id, params = {}) => run(() => workflow.getComplaint(actor(), id, params)),
    requestCorrection: (id, body) => run(() => workflow.requestCorrection(actor(), id, body)),
    decideCorrection: (id, correctionId, body) => run(() => workflow.decideCorrection(actor(), id, correctionId, body)),
    appeal: (id, body) => run(() => workflow.fileAppeal(actor(), id, body)),
    decideAppeal: (id, body) => run(() => workflow.decideAppeal(actor(), id, body)),
    confirmResolution: (id) => run(() => workflow.confirmResolution(actor(), id)),
    withdraw: (id) => run(() => workflow.withdraw(actor(), id)),
    review: (id, body) => run(() => workflow.reviewComplaint(actor(), id, body)),
    departmentAction: (id, body) => run(() => workflow.departmentAction(actor(), id, body)),
    close: (id, body) => run(() => workflow.closeComplaint(actor(), id, body)),
    listQueue: (params = {}) => run(() => workflow.listQueue(actor(), params)),
    listNotifications: () => run(() => workflow.listNotifications(actor())),
    markNotificationRead: (id) => run(() => workflow.markNotificationRead(actor(), id)),
    auditLog: (params = {}) => run(() => workflow.auditLog(actor(), params)),
    runRetention: () => run(() => workflow.runRetention(actor())),
  };
}
