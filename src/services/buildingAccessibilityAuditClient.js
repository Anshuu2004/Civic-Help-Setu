/**
 * Clients for the public-building accessibility audit workspace (#2751).
 *
 * - createHttpAuditClient: calls /api/building-accessibility-audits with the Clerk session
 *   token and the CSRF header, like the other workspace clients. Roles, jurisdiction and
 *   the auditor credential come from the server only.
 * - createDemoAuditClient: runs the same workflow and core rules in the browser on an
 *   in-memory store, with SYNTHETIC buildings, the SYNTHETIC test pack and a role selector.
 *   Nothing is sent or kept after the tab closes.
 *
 * Both return { ok:true, ... } or { ok:false, code, status?, errors? }.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { AUDIT_SCHEMA, DEMO_BUILDINGS, GUIDED_STEPS, createBuildingAccessibilityAuditWorkflow } from './buildingAccessibilityAuditWorkflow.js';
import { createMemoryAuditStore } from './buildingAccessibilityAuditMemoryStore.js';
import { SYNTHETIC_PACK_CONFIG } from './buildingAccessibilityStandardsConfig.js';

export const BUILDING_AUDIT_API = '/api/building-accessibility-audits';

/** Random id of letters only (the workflow refuses digits-only ids and scans notes for numbers). */
export function newClientId(prefix) {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => String.fromCharCode(97 + (b % 26))).join('')}`;
}

const qs = (query = {}) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
};
const seg = (v) => encodeURIComponent(String(v));

async function readToken(getToken) {
  try {
    return getToken ? await getToken() : null;
  } catch {
    return null;
  }
}

export function createHttpAuditClient({ getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body } = {}) {
    const token = await readToken(getToken);
    const doFetch = fetchImpl || globalThis.fetch;
    let response;
    try {
      response = await doFetch(`${BUILDING_AUDIT_API}${path}`, {
        method,
        credentials: 'same-origin',
        headers: withCsrfHeaders({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return { ok: false, code: 'network_error', status: 0 };
    }
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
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
    hasToken: Boolean(getToken),
    health: () => call(''),
    whoami: () => call('/me'),
    standards: () => call('/standards'),
    buildings: () => call('/buildings'),
    history: (buildingId) => call(`/buildings/${seg(buildingId)}/history`),
    audits: (query) => call(`/audits${qs(query)}`),
    audit: (id) => call(`/audits/${seg(id)}`),
    create: (body) => call('/audits', { method: 'POST', body }),
    saveAnswers: (id, body) => call(`/audits/${seg(id)}/answers`, { method: 'POST', body }),
    addObservation: (id, body) => call(`/audits/${seg(id)}/observations`, { method: 'POST', body }),
    resolveObservation: (id, obsId, body) => call(`/audits/${seg(id)}/observations/${seg(obsId)}/resolve`, { method: 'POST', body }),
    submit: (id, body = {}) => call(`/audits/${seg(id)}/submit`, { method: 'POST', body }),
    returnToDraft: (id, body) => call(`/audits/${seg(id)}/return`, { method: 'POST', body }),
    signOff: (id, body) => call(`/audits/${seg(id)}/sign-off`, { method: 'POST', body }),
    report: (id) => call(`/audits/${seg(id)}/report`),
    notifications: () => call('/notifications'),
    auditLog: () => call('/audit-log'),
  };
}

/** SYNTHETIC demo people. Labels for trying the workflow, not real accounts. */
export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'surveyor_a', ref: 'demo-surveyor-a', role: 'surveyor', jurisdiction: 'demo-ward-a' }),
  Object.freeze({ key: 'auditor_a', ref: 'demo-auditor-a', role: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'DEMO-CREDENTIAL-A' }),
  Object.freeze({ key: 'auditor_b', ref: 'demo-auditor-b', role: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'DEMO-CREDENTIAL-B' }),
  Object.freeze({ key: 'coordinator', ref: 'demo-coordinator', role: 'coordinator', jurisdiction: '*' }),
]);

const SEED_ANSWERS = [
  { checkId: 'ent.door_width', value: 96, unit: 'cm', source: 'tape', uncertainty: 1 },
  { checkId: 'ent.step_free', value: false },
  { checkId: 'ramp.slope', value: 7.5, unit: 'percent', source: 'laser', uncertainty: 1 },
  { checkId: 'ramp.handrail', value: true },
  { checkId: 'lift.car_width', notAssessed: true, reason: 'Lift switched off during the visit' },
  { checkId: 'lift.audio_call', value: false },
  { checkId: 'toilet.clear_turn', value: 160, unit: 'cm', source: 'tape', uncertainty: 2 },
  { checkId: 'toilet.grab_bar', value: true },
  { checkId: 'tactile.continuous', value: false },
  { checkId: 'tactile.contrast', value: 40, unit: 'percent', source: 'document', uncertainty: 5 },
];

/** One signed-off audit (history) and one draft with an observation waiting for an auditor. */
async function seedDemo(workflow) {
  const by = (key) => DEMO_ACTORS.find((a) => a.key === key);
  const seedSurveyor = { ref: 'demo-surveyor-seed', role: 'surveyor', jurisdiction: 'demo-ward-a' };
  const key = 'SYNTHETIC-TEST-PACK@1.0.0';
  await workflow.createAudit(seedSurveyor, { auditId: 'aud-demo-library', buildingId: 'BLD-DEMO-A2', standardKey: key });
  await workflow.saveAnswers(seedSurveyor, 'aud-demo-library', { answers: SEED_ANSWERS });
  await workflow.submit(seedSurveyor, 'aud-demo-library', {});
  await workflow.signOff(by('auditor_b'), 'aud-demo-library', { statement: 'Synthetic demo sign-off after a site visit.' });
  await workflow.createAudit(by('surveyor_a'), { auditId: 'aud-demo-office', buildingId: 'BLD-DEMO-A1', standardKey: key });
  await workflow.saveAnswers(by('surveyor_a'), 'aud-demo-office', { answers: SEED_ANSWERS.slice(0, 4) });
  await workflow.addObservation(by('surveyor_a'), 'aud-demo-office', {
    observationId: 'obs-demo-planter', element: 'entrance', kind: 'obstruction', note: 'Synthetic demo: a planter narrows the side door.',
  });
}

export function createDemoAuditClient({ actorKey = DEMO_ACTORS[0].key, now, nowMs } = {}) {
  const store = createMemoryAuditStore();
  const workflow = createBuildingAccessibilityAuditWorkflow({
    store, buildings: DEMO_BUILDINGS, packConfigs: [SYNTHETIC_PACK_CONFIG], allowSynthetic: true, ...(now ? { now } : {}), ...(nowMs ? { nowMs } : {}),
  });
  let current = DEMO_ACTORS.find((a) => a.key === actorKey) || DEMO_ACTORS[0];
  const ready = seedDemo(workflow);
  const as = (fn) => ready.then(() => fn(current));
  return {
    mode: 'demo',
    hasToken: true,
    actors: DEMO_ACTORS,
    setActor(key) {
      current = DEMO_ACTORS.find((a) => a.key === key) || current;
      return current.key;
    },
    actorKey: () => current.key,
    health: async () => ({ ok: true, service: 'building-accessibility-audits', status: 'healthy', schema: AUDIT_SCHEMA, elements: [...GUIDED_STEPS], standardsConfig: 'ok', realPacks: 0, syntheticPackAllowed: true }),
    whoami: () => as((a) => workflow.whoami(a)),
    standards: () => as((a) => workflow.listStandards(a)),
    buildings: () => as((a) => workflow.listBuildings(a)),
    history: (buildingId) => as((a) => workflow.buildingHistory(a, buildingId)),
    audits: (query) => as((a) => workflow.listAudits(a, query)),
    audit: (id) => as((a) => workflow.getAudit(a, id)),
    create: (body) => as((a) => workflow.createAudit(a, body)),
    saveAnswers: (id, body) => as((a) => workflow.saveAnswers(a, id, body)),
    addObservation: (id, body) => as((a) => workflow.addObservation(a, id, body)),
    resolveObservation: (id, obsId, body) => as((a) => workflow.resolveObservation(a, id, obsId, body)),
    submit: (id, body = {}) => as((a) => workflow.submit(a, id, body)),
    returnToDraft: (id, body) => as((a) => workflow.returnToDraft(a, id, body)),
    signOff: (id, body) => as((a) => workflow.signOff(a, id, body)),
    report: (id) => as((a) => workflow.report(a, id)),
    notifications: () => as((a) => workflow.listNotifications(a)),
    auditLog: () => as((a) => workflow.auditLog(a)),
  };
}
