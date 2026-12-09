/**
 * Clients for the toilet inspection workspace (#2746).
 *
 * - createHttpInspectionClient: calls /api/toilet-inspections with the Clerk session
 *   token and the CSRF header, like the other workspace API clients. Roles come from
 *   the server only.
 * - createDemoInspectionClient: runs the same workflow and rules in the browser on an
 *   in-memory store with SYNTHETIC facilities and a role selector. Used when staff
 *   sign-in is not configured, so the page can be tried locally. Nothing is sent or kept.
 *
 * Both return { ok:true, ... } or { ok:false, code, status?, errors? }.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { DEFAULT_SCORING } from './toiletInspectionService.js';
import {
  CHECKLIST_SCHEMA_VERSION,
  DEMO_FACILITIES,
  INSPECTION_ROLES,
  checklistConfig,
  createToiletInspectionWorkflow,
} from './toiletInspectionWorkflow.js';
import { createMemoryInspectionStore } from './toiletInspectionMemoryStore.js';

export const TOILET_INSPECTION_API = '/api/toilet-inspections';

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

export function createHttpInspectionClient({ getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body } = {}) {
    const token = await readToken(getToken);
    const doFetch = fetchImpl || globalThis.fetch;
    let response;
    try {
      response = await doFetch(`${TOILET_INSPECTION_API}${path}`, {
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
    facilities: () => call('/facilities'),
    history: (facilityId) => call(`/facilities/${encodeURIComponent(facilityId)}/history`),
    inspections: (query) => call(`/inspections${qs(query)}`),
    inspection: (id) => call(`/inspections/${encodeURIComponent(id)}`),
    submit: (body) => call('/inspections', { method: 'POST', body }),
    review: (id, body) => call(`/inspections/${encodeURIComponent(id)}/review`, { method: 'POST', body }),
    tickets: (query) => call(`/tickets${qs(query)}`),
    updateTicket: (id, body) => call(`/tickets/${encodeURIComponent(id)}/status`, { method: 'POST', body }),
    notifications: () => call('/notifications'),
    auditLog: () => call('/audit-log'),
  };
}

const DEMO_ACTORS = Object.freeze({
  inspector: { ref: 'demo-inspector', role: 'inspector', jurisdiction: 'demo-ward-a' },
  supervisor: { ref: 'demo-supervisor', role: 'supervisor', jurisdiction: 'demo-ward-a' },
  maintenance: { ref: 'demo-maintenance', role: 'maintenance', jurisdiction: 'demo-ward-a' },
  auditor: { ref: 'demo-auditor', role: 'auditor', jurisdiction: '*' },
});

/** Two synthetic past inspections so every role has something to look at. */
async function seedDemo(workflow, nowMs) {
  const inspector2 = { ref: 'demo-inspector-two', role: 'inspector', jurisdiction: 'demo-ward-a' };
  const supervisor2 = { ref: 'demo-supervisor-two', role: 'supervisor', jurisdiction: 'demo-ward-a' };
  const started = new Date(nowMs - 2 * 3600000).toISOString();
  await workflow.submit(inspector2, {
    inspectionId: 'demo-seed-one', facilityId: 'TF-DEMO-A1', startedAt: started,
    states: { water_availability: 'intermittent', fixtures: 'intact', cleanliness: 'acceptable', accessibility: 'accessible', lighting: 'dim' },
    note: 'Synthetic demo record.',
  });
  await workflow.review(supervisor2, 'demo-seed-one', {
    decision: 'confirm',
    finalStates: { water_availability: 'intermittent', fixtures: 'intact', cleanliness: 'acceptable', accessibility: 'accessible', lighting: 'dim' },
  });
  await workflow.submit(inspector2, {
    inspectionId: 'demo-seed-two', facilityId: 'TF-DEMO-A2', startedAt: started,
    states: { water_availability: 'available', fixtures: 'minor_damage', cleanliness: 'dirty', accessibility: 'partial', lighting: 'good' },
    note: 'Synthetic demo record.',
  });
}

export function createDemoInspectionClient({ now, nowMs = () => Date.now(), scoring = DEFAULT_SCORING } = {}) {
  const store = createMemoryInspectionStore();
  const workflow = createToiletInspectionWorkflow({ store, facilities: DEMO_FACILITIES, scoring, ...(now ? { now } : {}), nowMs });
  let current = 'inspector';
  const ready = seedDemo(workflow, nowMs());
  const as = (fn) => ready.then(() => fn(DEMO_ACTORS[current]));
  return {
    mode: 'demo',
    roles: INSPECTION_ROLES,
    setRole(role) {
      if (DEMO_ACTORS[role]) current = role;
      return current;
    },
    role: () => current,
    config: async () => ({ ok: true, schemaVersion: CHECKLIST_SCHEMA_VERSION, checklist: checklistConfig(scoring), scoring }),
    whoami: () => as((a) => workflow.whoami(a)),
    facilities: () => as((a) => workflow.listFacilities(a)),
    history: (facilityId) => as((a) => workflow.facilityHistory(a, facilityId)),
    inspections: (query) => as((a) => workflow.listInspections(a, query)),
    inspection: (id) => as((a) => workflow.getInspection(a, id)),
    submit: (body) => as((a) => workflow.submit(a, body)),
    review: (id, body) => as((a) => workflow.review(a, id, body)),
    tickets: (query) => as((a) => workflow.listTickets(a, query)),
    updateTicket: (id, body) => as((a) => workflow.updateTicket(a, id, body)),
    notifications: () => as((a) => workflow.listNotifications(a)),
    auditLog: () => as((a) => workflow.auditLog(a)),
  };
}
