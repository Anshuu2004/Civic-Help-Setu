/**
 * Clients for the eligibility rules pages (#2754).
 *
 *  - createApiPolicyClient: calls /api/eligibility-policies. Signed-in calls send the
 *    Clerk session token (Bearer) and every write sends the double-submit CSRF header.
 *  - createDemoPolicyClient: runs the same workflow in the browser on the in-memory
 *    store. The official rule sets are imported, approved and published by demo users
 *    only to show the steps; that is not a real check of the sources. Nothing leaves
 *    the tab and everything is lost on reload. Demo users are not real sign-ins.
 *
 * Both return the same response shapes, so the pages do not care which one they have.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { ENGINE_VERSION } from './versionedEligibilityPolicyService.js';
import { WORKFLOW_VERSION, createEligibilityPolicyWorkflow, statusForErrorCode } from './eligibilityPolicyWorkflowService.js';
import { createMemoryPolicyStore } from './eligibilityPolicyMemoryStore.js';

export const API_BASE = '/api/eligibility-policies';

export class PolicyClientError extends Error {
  constructor(code, status, details) {
    super(code);
    this.name = 'PolicyClientError';
    this.code = code;
    this.status = status;
    this.details = Array.isArray(details) ? details : [];
  }
}

const enc = (id) => encodeURIComponent(String(id));

/**
 * Through the app's API dispatcher every failure is rewritten into the shared error
 * contract (api/_lib/errorContract.js): a generic code and no field details. The page
 * then works from the HTTP status. A direct call to the handler keeps the workflow's
 * own code and details.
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
  return new PolicyClientError(code, status, contract ? [] : data?.details);
}

export function createApiPolicyClient({ getToken = null, fetchImpl = (...args) => globalThis.fetch(...args), baseUrl = API_BASE } = {}) {
  async function request(path, { method = 'GET', body, signedIn = true } = {}) {
    let token = null;
    if (signedIn && typeof getToken === 'function') {
      try {
        token = await getToken();
      } catch {
        token = null;
      }
    }
    const base = {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const headers = method === 'GET' ? base : withCsrfHeaders(base);
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new PolicyClientError('network_unavailable', 0);
    }
    const data = await Promise.resolve()
      .then(() => response.json())
      .catch(() => null);
    if (!response.ok) throw errorFromResponse(response.status, data);
    if (!data || typeof data !== 'object') throw new PolicyClientError('invalid_response', response.status);
    return data;
  }
  const post = (path, body = {}) => request(path, { method: 'POST', body });
  const v = (service, version) => `/staff/policies/${enc(service)}/versions/${enc(version)}`;

  return {
    mode: 'live',
    hasToken: typeof getToken === 'function',
    // public
    health: () => request('', { signedIn: false }),
    listPublished: () => request('/policies', { signedIn: false }),
    getPolicy: (service) => request(`/policies/${enc(service)}`, { signedIn: false }).then((d) => d.policy),
    check: (body) => request('/check', { method: 'POST', body, signedIn: false }),
    // signed in
    me: () => request('/me'),
    listMyCases: () => request('/cases'),
    getCase: (id) => request(`/cases/${enc(id)}`).then((d) => d.case),
    createCase: (body) => post('/cases', body),
    correctCase: (id, body) => post(`/cases/${enc(id)}/correction`, body).then((d) => d.case),
    appealCase: (id, body) => post(`/cases/${enc(id)}/appeal`, body).then((d) => d.case),
    deleteCase: (id) => post(`/cases/${enc(id)}/delete`),
    listNotifications: () => request('/notifications'),
    markNotificationRead: (id) => post(`/notifications/${enc(id)}/read`),
    // staff
    listPolicies: () => request('/staff/policies'),
    importOfficial: () => post('/staff/policies/import-official'),
    createDraft: (service, body) => post(`/staff/policies/${enc(service)}/versions`, body).then((d) => d.version),
    getVersion: (service, version) => request(v(service, version)).then((d) => d.version),
    updateDraft: (service, version, body) => post(v(service, version), body).then((d) => d.version),
    simulate: (service, version) => request(`${v(service, version)}/simulation`),
    submit: (service, version) => post(`${v(service, version)}/submit`).then((d) => d.version),
    review: (service, version, body) => post(`${v(service, version)}/review`, body).then((d) => d.version),
    publish: (service, version) => post(`${v(service, version)}/publish`).then((d) => d.version),
    withdraw: (service, version, body) => post(`${v(service, version)}/withdraw`, body).then((d) => d.version),
    rollback: (service, body) => post(`/staff/policies/${enc(service)}/rollback`, body).then((d) => d.version),
    listCases: (status) => request(`/staff/cases?status=${enc(status || 'awaiting_decision')}`),
    decide: (id, body) => post(`/staff/cases/${enc(id)}/decision`, body).then((d) => d.case),
    resolveAppeal: (id, body) => post(`/staff/cases/${enc(id)}/appeal-resolution`, body).then((d) => d.case),
    audit: (limit = 100) => request(`/staff/audit?limit=${enc(limit)}`),
    runRetention: () => post('/staff/retention/run'),
  };
}

/** Demo users. They are labels for the demo only, not accounts. */
export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'citizen', ref: 'demo-citizen', role: 'citizen', scope: '' }),
  Object.freeze({ key: 'author', ref: 'demo-author', role: 'author', scope: '*' }),
  Object.freeze({ key: 'approver', ref: 'demo-approver', role: 'approver', scope: '*' }),
  Object.freeze({ key: 'officer_ka', ref: 'demo-officer-ka-a', role: 'officer', scope: 'Karnataka' }),
  Object.freeze({ key: 'officer_ka2', ref: 'demo-officer-ka-b', role: 'officer', scope: 'Karnataka' }),
]);

const DEMO_REVIEW_REASON = 'Demo approval to show the steps. Not a real check of the sources.';

/**
 * In-browser workflow on the memory store. `actorKey` picks the demo user; the citizen
 * page uses the citizen, the staff page lets people switch. `seedCases` adds two
 * synthetic requests from the demo resident for the officer queue.
 */
export function createDemoPolicyClient({ actorKey = 'citizen', now, seedCases = false } = {}) {
  const store = createMemoryPolicyStore({ maxRecords: 2000, maxAudit: 2000 });
  const workflow = createEligibilityPolicyWorkflow({ store, ...(now ? { now } : {}) });
  const byKey = (key) => DEMO_ACTORS.find((a) => a.key === key);
  let current = byKey(actorKey) || DEMO_ACTORS[0];
  const actor = () => ({ ref: current.ref, role: current.role, scope: current.scope });

  const seeded = (async () => {
    const author = byKey('author');
    const approver = byKey('approver');
    const { created } = await workflow.importOfficialPackages(author);
    for (const { service, version } of created) {
      await workflow.submitForReview(author, service, version);
      await workflow.reviewVersion(approver, service, version, { decision: 'approve', reason: DEMO_REVIEW_REASON, sourcesChecked: true });
      await workflow.publishVersion(approver, service, version);
    }
    if (seedCases) {
      // Two SYNTHETIC requests from the demo resident, so the officer queue has work.
      const citizen = byKey('citizen');
      await workflow.createCase(citizen, {
        service: 'pm-kusum-component-b',
        state: 'Karnataka',
        answers: { applicantType: 'individual_farmer', forIrrigation: true, gridPumpOnLand: false, systemAlreadyInstalled: false, pumpPlan: 'replace_diesel' },
      });
      await workflow.createCase(citizen, {
        service: 'pm-vishwakarma',
        state: 'Karnataka',
        answers: { age: 41, trade: 'potter', selfEmployedUnorganised: true, similarCreditLoan: 'none', familyMemberRegistered: false, governmentServiceInFamily: false },
        evidence: ['aadhaar_card', 'mobile_number'],
      });
    }
  })();

  async function run(work) {
    try {
      await seeded;
      return await work();
    } catch (err) {
      const code = typeof err?.code === 'string' ? err.code : 'internal_error';
      throw new PolicyClientError(code, statusForErrorCode(code), err?.details);
    }
  }
  const ok = (promise) => promise.then((data) => ({ ok: true, ...data }));

  return {
    mode: 'demo',
    hasToken: true,
    setActor(key) {
      current = byKey(key) || current;
    },
    actorKey: () => current.key,
    health: async () => ({ ok: true, service: 'eligibility-policies', status: 'healthy', storage: { kind: 'memory', persistent: false }, versions: { engine: ENGINE_VERSION, workflow: WORKFLOW_VERSION } }),
    listPublished: () => run(() => ok(workflow.listPublished())),
    getPolicy: (service) => run(() => workflow.getPublishedPolicy(service)),
    check: (body) => run(() => ok(workflow.check(body))),
    me: () => run(() => ok(workflow.whoami(actor()))),
    listMyCases: () => run(() => ok(workflow.listMyCases(actor()))),
    getCase: (id) => run(() => workflow.getCase(actor(), id)),
    createCase: (body) => run(() => ok(workflow.createCase(actor(), body))),
    correctCase: (id, body) => run(() => workflow.correctCase(actor(), id, body)),
    appealCase: (id, body) => run(() => workflow.appealCase(actor(), id, body)),
    deleteCase: (id) => run(() => ok(workflow.deleteCase(actor(), id))),
    listNotifications: () => run(() => ok(workflow.listNotifications(actor()))),
    markNotificationRead: (id) => run(() => ok(workflow.markNotificationRead(actor(), id))),
    listPolicies: () => run(() => ok(workflow.listPolicies(actor()))),
    importOfficial: () => run(() => ok(workflow.importOfficialPackages(actor()))),
    createDraft: (service, body = {}) => run(() => workflow.createDraft(actor(), body.copyFrom !== undefined ? { service, copyFrom: Number(body.copyFrom) } : { service, package: body.package })),
    getVersion: (service, version) => run(() => workflow.getVersion(actor(), service, Number(version))),
    updateDraft: (service, version, body = {}) => run(() => workflow.updateDraft(actor(), service, Number(version), body)),
    simulate: (service, version) => run(() => ok(workflow.simulateVersion(actor(), service, Number(version)))),
    submit: (service, version) => run(() => workflow.submitForReview(actor(), service, Number(version))),
    review: (service, version, body = {}) => run(() => workflow.reviewVersion(actor(), service, Number(version), { ...body, sourcesChecked: body.sourcesChecked === true })),
    publish: (service, version) => run(() => workflow.publishVersion(actor(), service, Number(version))),
    withdraw: (service, version, body = {}) => run(() => workflow.withdrawVersion(actor(), service, Number(version), body)),
    rollback: (service, body = {}) => run(() => workflow.rollbackVersion(actor(), service, { ...body, toVersion: Number(body.toVersion) })),
    listCases: (status) => run(() => ok(workflow.listCases(actor(), { status: status || 'awaiting_decision' }))),
    decide: (id, body) => run(() => workflow.recordDecision(actor(), id, body)),
    resolveAppeal: (id, body) => run(() => workflow.resolveAppeal(actor(), id, body)),
    audit: (limit = 100) => run(() => ok(workflow.auditLog(actor(), { limit }))),
    runRetention: () => run(() => ok(workflow.runRetention(actor()))),
  };
}
