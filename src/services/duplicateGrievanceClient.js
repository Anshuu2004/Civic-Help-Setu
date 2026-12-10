/**
 * Clients for the complaint and duplicate review workspace (#2753).
 *
 * - createHttpGrievanceClient: calls /api/duplicate-grievances with the Clerk session token
 *   and the CSRF header, like the other workspace API clients. Roles come from the server.
 * - createDemoGrievanceClient: runs the same workflow and rules in the browser on the
 *   in-memory store, with SYNTHETIC wards, complaints and people to switch between. Used
 *   when sign-in is not configured, so the page can be tried locally. Nothing is sent or kept.
 *
 * Both return { ok:true, ... } or { ok:false, code, status?, errors? }.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { DEFAULT_CONFIG, MODEL_VERSION, RULE_VERSION } from './semanticDuplicateGrievanceService.js';
import {
  CITIZEN_CHANNELS,
  DEFAULT_RETENTION,
  DEFAULT_WORKFLOW_OPTIONS,
  DEV_REF_SALT,
  NOTIFICATION_CODES,
  STAFF_CHANNELS,
  WORKFLOW_VERSION,
  createDuplicateGrievanceWorkflow,
  matchingConstraints,
} from './duplicateGrievanceWorkflow.js';
import { createMemoryDuplicateGrievanceStore } from './duplicateGrievanceMemoryStore.js';
import { COMPLAINT_LANGUAGES, GRIEVANCE_UI_LANGUAGES } from '../data/duplicateGrievanceStrings.js';
import { DEMO_GRIEVANCE_ASSETS, DEMO_GRIEVANCE_WARDS, GRIEVANCE_CATEGORIES } from '../data/duplicateGrievanceWards.js';

export const DUPLICATE_GRIEVANCE_API = '/api/duplicate-grievances';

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

const enc = encodeURIComponent;

export function createHttpGrievanceClient({ getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body } = {}) {
    const token = await readToken(getToken);
    const doFetch = fetchImpl || globalThis.fetch;
    let response;
    try {
      response = await doFetch(`${DUPLICATE_GRIEVANCE_API}${path}`, {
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
    file: (body) => call('/complaints', { method: 'POST', body }),
    claim: (body) => call('/complaints/claim', { method: 'POST', body }),
    mine: () => call('/complaints/mine'),
    track: (code, lang) => call(`/track/${enc(code)}${qs({ lang })}`),
    correct: (id, body) => call(`/complaints/${enc(id)}/correct`, { method: 'POST', body }),
    recheck: (id) => call(`/complaints/${enc(id)}/recheck`, { method: 'POST', body: {} }),
    complaints: (query) => call(`/complaints${qs(query)}`),
    queue: (query) => call(`/queue${qs(query)}`),
    appeals: (query) => call(`/appeals${qs(query)}`),
    pair: (id, lang) => call(`/pairs/${enc(id)}${qs({ lang })}`),
    decide: (id, body) => call(`/pairs/${enc(id)}/decision`, { method: 'POST', body }),
    undo: (id, body) => call(`/pairs/${enc(id)}/undo`, { method: 'POST', body }),
    appeal: (id, body) => call(`/pairs/${enc(id)}/appeal`, { method: 'POST', body }),
    resolveAppeal: (id, body) => call(`/pairs/${enc(id)}/appeal-resolution`, { method: 'POST', body }),
    notifications: (lang) => call(`/notifications${qs({ lang })}`),
    markRead: (id) => call(`/notifications/${enc(id)}/read`, { method: 'POST', body: {} }),
    auditLog: () => call('/audit-log'),
    runRetention: () => call('/retention/run', { method: 'POST', body: {} }),
  };
}

/** SYNTHETIC people for the demo. They are labels, not accounts. */
export const DEMO_PEOPLE = Object.freeze({
  citizen_a: Object.freeze({ ref: 'demo-citizen-a', role: 'citizen', jurisdiction: [], label: 'Citizen A' }),
  citizen_b: Object.freeze({ ref: 'demo-citizen-b', role: 'citizen', jurisdiction: [], label: 'Citizen B' }),
  intake: Object.freeze({ ref: 'demo-intake', role: 'intake', jurisdiction: '*', label: 'Intake staff (e-mail and call centre)' }),
  reviewer_1: Object.freeze({ ref: 'demo-reviewer-one', role: 'reviewer', jurisdiction: ['demo-ward-01', 'demo-ward-02'], label: 'Reviewer 1 (wards 1 and 2)' }),
  reviewer_2: Object.freeze({ ref: 'demo-reviewer-two', role: 'reviewer', jurisdiction: '*', label: 'Reviewer 2 (all wards)' }),
  supervisor: Object.freeze({ ref: 'demo-supervisor', role: 'supervisor', jurisdiction: '*', label: 'Supervisor' }),
  auditor: Object.freeze({ ref: 'demo-auditor', role: 'auditor', jurisdiction: '*', label: 'Auditor' }),
});

/** Synthetic complaints so every demo person has something to look at. */
async function seedDemo(workflow, nowMs) {
  const P = DEMO_PEOPLE;
  const hoursAgo = (h) => new Date(nowMs - h * 3600000).toISOString();
  await workflow.fileComplaint(P.citizen_b, {
    clientRequestId: 'demo-seed-light-web', channel: 'web', ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en',
    text: 'The streetlight at the market gate has not worked for three nights and the road is very dark.',
  });
  await workflow.fileComplaint(P.intake, {
    clientRequestId: 'demo-seed-light-call', channel: 'call_centre', ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en', receivedAt: hoursAgo(5),
    text: 'Caller says the streetlight at the market gate has not worked for three nights, road is dark.',
  });
  await workflow.fileComplaint(P.intake, {
    clientRequestId: 'demo-seed-drain-mail', channel: 'email_import', ward: 'demo-ward-01', assetId: 'DR-DEMO-0103', category: 'drainage', language: 'en', receivedAt: hoursAgo(20),
    text: 'Drain in the fish market lane is overflowing and dirty water is on the road.',
  });
  await workflow.fileComplaint(P.citizen_b, {
    clientRequestId: 'demo-seed-tap-mobile', channel: 'mobile', ward: 'demo-ward-02', assetId: 'WS-DEMO-0202', category: 'water_supply', language: 'en',
    text: 'The public tap at the ghat is leaking all day and a lot of water is wasted.',
  });
  const tapCall = await workflow.fileComplaint(P.intake, {
    clientRequestId: 'demo-seed-tap-call', channel: 'call_centre', ward: 'demo-ward-02', assetId: 'WS-DEMO-0202', category: 'water_supply', language: 'en', receivedAt: hoursAgo(3),
    text: 'Caller reports the public tap at the ghat is leaking all day and water is wasted.',
  });
  const pairId = tapCall.ok && tapCall.detection && tapCall.detection.candidates[0] ? tapCall.detection.candidates[0].pairId : null;
  if (pairId) await workflow.decide(P.reviewer_1, pairId, { decision: 'confirm', reason: 'Same tap at the ghat, same leak, reported on the same day.' });
  await workflow.fileComplaint(P.citizen_a, {
    clientRequestId: 'demo-seed-garbage-web', channel: 'web', ward: 'demo-ward-03', assetId: 'GB-DEMO-0301', category: 'garbage', language: 'hi',
    text: 'स्टेशन के निकास के पास एक हफ्ते से कचरा नहीं उठाया गया है।',
  });
}

export function createDemoGrievanceClient({ nowMs = () => Date.now() } = {}) {
  const store = createMemoryDuplicateGrievanceStore();
  const workflow = createDuplicateGrievanceWorkflow({ store, salt: DEV_REF_SALT, nowMs });
  let current = 'citizen_a';
  const ready = seedDemo(workflow, nowMs()).catch(() => {});
  const as = (fn) => ready.then(() => fn(DEMO_PEOPLE[current]));
  return {
    mode: 'demo',
    people: Object.entries(DEMO_PEOPLE).map(([key, p]) => ({ key, label: p.label, role: p.role })),
    setPerson(key) {
      if (DEMO_PEOPLE[key]) current = key;
      return current;
    },
    person: () => current,
    config: async () => ({
      ok: true,
      service: 'duplicate-grievances',
      configured: true,
      workflowVersion: WORKFLOW_VERSION,
      modelVersion: MODEL_VERSION,
      ruleVersion: RULE_VERSION,
      channels: { citizen: CITIZEN_CHANNELS, staff: STAFF_CHANNELS },
      wards: DEMO_GRIEVANCE_WARDS.map((w) => ({ ...w })),
      assets: DEMO_GRIEVANCE_ASSETS.map((a) => ({ ...a })),
      categories: GRIEVANCE_CATEGORIES,
      complaintLanguages: COMPLAINT_LANGUAGES,
      uiLanguages: GRIEVANCE_UI_LANGUAGES,
      notificationCodes: NOTIFICATION_CODES,
      constraints: matchingConstraints(DEFAULT_CONFIG, DEFAULT_WORKFLOW_OPTIONS),
      retention: { ...DEFAULT_RETENTION },
      storage: { available: true, mode: 'memory' },
    }),
    whoami: () => as((a) => workflow.whoami(a)),
    file: (body) => as((a) => workflow.fileComplaint(a, body)),
    claim: (body) => as((a) => workflow.claimComplaint(a, body)),
    mine: () => as((a) => workflow.myComplaints(a)),
    track: (code, lang) => ready.then(() => workflow.track(code, { lang })),
    correct: (id, body) => as((a) => workflow.correctComplaint(a, id, body)),
    recheck: (id) => as((a) => workflow.recheck(a, id)),
    complaints: (query) => as((a) => workflow.listComplaints(a, query)),
    queue: (query) => as((a) => workflow.reviewQueue(a, query)),
    appeals: (query) => as((a) => workflow.listAppeals(a, query)),
    pair: (id, lang) => as((a) => workflow.getPair(a, id, { lang })),
    decide: (id, body) => as((a) => workflow.decide(a, id, body)),
    undo: (id, body) => as((a) => workflow.undo(a, id, body)),
    appeal: (id, body) => as((a) => workflow.appeal(a, id, body)),
    resolveAppeal: (id, body) => as((a) => workflow.resolveAppeal(a, id, body)),
    notifications: (lang) => as((a) => workflow.notifications(a, { lang })),
    markRead: (id) => as((a) => workflow.markNotificationRead(a, id)),
    auditLog: () => as((a) => workflow.auditLog(a)),
    runRetention: () => as((a) => workflow.runRetention(a)),
  };
}
