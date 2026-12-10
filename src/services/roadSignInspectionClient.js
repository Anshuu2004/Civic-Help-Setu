/**
 * Clients for the road-sign inspection workspace (#2750).
 *
 *  - createApiInspectionClient: calls /api/road-sign-inspections with the Clerk
 *    session token (Bearer) and the double-submit CSRF header.
 *  - createDemoInspectionClient: runs the same workflow in the browser on the
 *    in-memory store and the synthetic inventory. Nothing leaves the tab and
 *    everything is lost on reload. The demo users are not real sign-ins.
 *
 * Both return the same response shapes, so the page does not care which one it has.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { RULES_VERSION } from './roadSignInventoryService.js';
import { WORKFLOW_VERSION, createRoadSignInspectionWorkflow, statusForErrorCode } from './roadSignInspectionWorkflowService.js';
import { MemoryRoadSignInspectionStore } from './roadSignInspectionMemoryStore.js';
import { createSeedInventoryProvider } from '../data/roadSignSeedInventory.js';

export const API_BASE = '/api/road-sign-inspections';

export class InspectionClientError extends Error {
  constructor(code, status, details) {
    super(code);
    this.name = 'InspectionClientError';
    this.code = code;
    this.status = status;
    this.details = Array.isArray(details) ? details : [];
  }
}

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

const enc = (id) => encodeURIComponent(String(id));

/**
 * Through the app's API dispatcher every failure is rewritten into the shared error
 * contract (api/_lib/errorContract.js): a generic code such as CONFLICT and no field
 * details. The page then works from the HTTP status. A direct call to the handler
 * (tests) keeps the workflow's own code and details.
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
  return new InspectionClientError(code, status, contract ? [] : data?.details);
}

export function createApiInspectionClient({ getToken = null, fetchImpl = (...args) => globalThis.fetch(...args), baseUrl = API_BASE } = {}) {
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
      throw new InspectionClientError('network_unavailable', 0);
    }
    const data = await Promise.resolve()
      .then(() => response.json())
      .catch(() => null);
    if (!response.ok) throw errorFromResponse(response.status, data);
    if (!data || typeof data !== 'object') throw new InspectionClientError('invalid_response', response.status);
    return data;
  }

  return {
    mode: 'live',
    hasToken: typeof getToken === 'function',
    health: () => request(''),
    summary: () => request('/summary'),
    listSegments: () => request('/segments'),
    listAssets: (params) => request(`/inventory${queryString(params)}`),
    locateSign: (params) => request(`/inventory/match${queryString(params)}`),
    listReports: (params) => request(`/reports${queryString(params)}`),
    getReport: (id) => request(`/reports/${enc(id)}`),
    submitReport: (input) => request('/reports', { method: 'POST', body: input }),
    reviewReport: (id, body) => request(`/reports/${enc(id)}/review`, { method: 'POST', body }),
    listTasks: (params) => request(`/tasks${queryString(params)}`),
    updateTask: (id, body) => request(`/tasks/${enc(id)}/status`, { method: 'POST', body }),
    listChanges: (params) => request(`/inventory-changes${queryString(params)}`),
    proposeChange: (body) => request('/inventory-changes', { method: 'POST', body }),
    reviewChange: (id, body) => request(`/inventory-changes/${enc(id)}/review`, { method: 'POST', body }),
    listNotifications: () => request('/notifications'),
    markNotificationRead: (id) => request(`/notifications/${enc(id)}/read`, { method: 'POST', body: {} }),
  };
}

/** Demo users. They are labels for the demo only, not accounts. */
export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'inspector_a', type: 'human', id: 'demo-inspector-a', role: 'inspector', jurisdiction: 'IN-KA' }),
  Object.freeze({ key: 'inspector_b', type: 'human', id: 'demo-inspector-b', role: 'inspector', jurisdiction: 'IN-KA' }),
  Object.freeze({ key: 'supervisor_ka', type: 'human', id: 'demo-supervisor-ka', role: 'supervisor', jurisdiction: 'IN-KA' }),
  Object.freeze({ key: 'supervisor_mh', type: 'human', id: 'demo-supervisor-mh', role: 'supervisor', jurisdiction: 'IN-MH' }),
]);

export function createDemoInspectionClient({ actorKey = DEMO_ACTORS[0].key, clock } = {}) {
  const store = new MemoryRoadSignInspectionStore({ maxDocsPerCollection: 1000 });
  const inventory = createSeedInventoryProvider();
  const workflow = createRoadSignInspectionWorkflow({ store, inventory, ...(clock ? { clock } : {}) });
  let current = DEMO_ACTORS.find((a) => a.key === actorKey) || DEMO_ACTORS[0];

  const actor = () => ({ type: current.type, id: current.id, role: current.role, jurisdiction: current.jurisdiction });
  async function run(work) {
    try {
      return await work();
    } catch (err) {
      const code = typeof err?.code === 'string' ? err.code : 'internal_error';
      throw new InspectionClientError(code, statusForErrorCode(code), err?.details);
    }
  }

  return {
    mode: 'demo',
    hasToken: true,
    setActor(key) {
      current = DEMO_ACTORS.find((a) => a.key === key) || current;
    },
    actorKey: () => current.key,
    health: async () => ({
      service: 'road-sign-inspections',
      status: 'healthy',
      storage: { kind: store.kind, persistent: false },
      inventory: { id: inventory.id, synthetic: true },
      versions: { rules: RULES_VERSION, workflow: WORKFLOW_VERSION },
    }),
    summary: () => run(() => workflow.summary(actor())),
    listSegments: () => run(() => workflow.listSegments(actor())),
    listAssets: (params = {}) => run(() => workflow.listAssets(actor(), params)),
    locateSign: (params = {}) => run(() => workflow.locateSign(actor(), params)),
    listReports: (params = {}) => run(() => workflow.listReports(actor(), params)),
    getReport: (id) => run(() => workflow.getReport(actor(), id)),
    submitReport: (input) => run(() => workflow.submitReport(actor(), input)),
    reviewReport: (id, body) => run(() => workflow.reviewReport(actor(), id, body)),
    listTasks: (params = {}) => run(() => workflow.listTasks(actor(), params)),
    updateTask: (id, body) => run(() => workflow.updateTask(actor(), id, body)),
    listChanges: (params = {}) => run(() => workflow.listChanges(actor(), params)),
    proposeChange: (body) => run(() => workflow.proposeChange(actor(), body)),
    reviewChange: (id, body) => run(() => workflow.reviewChange(actor(), id, body)),
    listNotifications: () => run(() => workflow.listNotifications(actor())),
    markNotificationRead: (id) => run(() => workflow.markNotificationRead(actor(), id)),
  };
}
