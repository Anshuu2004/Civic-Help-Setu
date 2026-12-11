// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import EligibilityRulesCheckWorkspace from './EligibilityRulesCheckWorkspace.jsx';
import { PolicyClientError, createApiPolicyClient } from '../services/eligibilityPolicyClient.js';
import { createMemoryPolicyStore } from '../services/eligibilityPolicyMemoryStore.js';
import { createEligibilityPolicyWorkflow } from '../services/eligibilityPolicyWorkflowService.js';
import { createEligibilityPoliciesHandler } from '../../api/_lib/handlers/eligibility-policies.js';
import { APPLICANT_PROFILES_STORAGE_KEY, ACTIVE_PROFILE_STORAGE_KEY } from '../services/applicantProfileService';
import { publishAllOfficial } from '../../tests/helpers/eligibilityPolicyTestKit.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const TODAY = Date.parse('2026-12-10T10:00:00Z');

let root;
let host;

async function flush(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(props) {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <EligibilityRulesCheckWorkspace {...props} />
      </MemoryRouter>,
    ),
  );
  await flush();
}

const within = (selector) => host.querySelector(selector);
const all = (scope, selector) => [...(scope || host).querySelectorAll(selector)];
function button(scope, name) {
  const found = all(scope, 'button').find((node) => node.textContent.trim() === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function setValue(node, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await flush(4);
}
async function click(node) {
  await act(async () => node.click());
  await flush();
}
const radio = (field, value) => within(`input[name="epw-q-${field}"][value="${value}"]`);
const status = () => within('.epw-announcer').textContent;

async function answerKusum(overrides = {}) {
  const answers = { applicantType: 'individual_farmer', forIrrigation: 'true', gridPumpOnLand: 'false', systemAlreadyInstalled: 'false', pumpPlan: 'replace_diesel', inDarkZone: 'false', ...overrides };
  for (const [field, value] of Object.entries(answers)) await click(radio(field, value));
}

function handlerFetch(handler, currentUser) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url, 'http://localhost');
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ method: init.method || 'GET', path: target.pathname, headers });
    const res = {
      statusCode: 200,
      headers: {},
      body: undefined,
      setHeader(name, value) {
        this.headers[String(name).toLowerCase()] = value;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await handler({ method: init.method || 'GET', url: `${target.pathname}${target.search}`, headers: { ...headers, 'x-test-user': currentUser() }, body: init.body, query: {} }, res);
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.body };
  };
  return { fetchImpl, calls };
}

async function liveSetup() {
  const store = createMemoryPolicyStore();
  const now = () => TODAY;
  await publishAllOfficial(createEligibilityPolicyWorkflow({ store, now }));
  const handler = createEligibilityPoliciesHandler({
    verifyActor: async (req) => (req.headers.authorization ? { ok: true, actorId: 'user_2PageResident', role: 'citizen', scope: '' } : { ok: false, status: 401, code: 'unauthenticated' }),
    getStore: async () => store,
    rateLimiter: { take: () => ({ allowed: true }) },
    checkLimiter: { take: () => ({ allowed: true }) },
    writeLimiter: { take: () => ({ allowed: true }) },
    now,
    actorSalt: 'page-test-salt-0123',
  });
  return { store, ...handlerFetch(handler, () => 'resident') };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: TODAY });
  localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

const unreachable = {
  mode: 'live',
  hasToken: false,
  health: async () => {
    throw new PolicyClientError('network_unavailable', 0);
  },
  listPublished: async () => {
    throw new PolicyClientError('network_unavailable', 0);
  },
};

// Each test drives the whole page through many steps; give it time on slow machines.
describe('EligibilityRulesCheckWorkspace', { timeout: 60000 }, () => {
  it('offers demo mode, then explains a check condition by condition with sources', async () => {
    await render({ apiClient: unreachable });
    expect(within('[role="alert"]').textContent).toContain('could not be reached');
    await click(button(host, 'Use demo mode'));
    expect(host.textContent).toContain('that is not a real check of the sources');

    await setValue(within('#epw-service'), 'pm-kusum-component-b');
    expect(host.textContent).toContain('Applies in: all of India');
    expect(host.textContent).toContain('A reviewer checked these rules against the sources');
    await answerKusum();
    await click(button(host, 'Check my answers'));

    const result = within('.epw-result');
    expect(result.querySelector('h3').textContent).toBe('Result: Your answers appear to meet the conditions');
    expect(document.activeElement).toBe(result.querySelector('h3'));
    expect(result.textContent).toContain('This is advice only, not a decision.');
    expect(result.textContent).toContain('At least one of these:');
    expect(result.textContent).toContain('Not needed: another option is met');
    const links = all(result, '.epw-tree a');
    expect(links.length).toBeGreaterThan(5);
    for (const a of links) {
      expect(new URL(a.href).protocol).toBe('https:');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }

    // Unknown stays unknown: the result asks for the missing answer, it does not refuse.
    await click(radio('inDarkZone', 'unknown'));
    await click(button(host, 'Check my answers'));
    const again = within('.epw-result');
    expect(again.querySelector('h3').textContent).toBe('Result: More information is needed');
    expect(again.textContent).toContain('This is not a refusal.');
    expect(again.textContent).toContain('Is the land in an area declared a dark zone');
    expect(again.textContent).toContain('Not answered');
  });

  it('sends a request in the demo, lists it and deletes it', async () => {
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-service'), 'sbm-urban-household-toilet');
    await click(radio('householdSituation', 'insanitary_latrine'));
    await click(radio('receivedToiletFundsBefore', 'false'));
    expect(button(host, 'Ask an officer to decide').disabled).toBe(true);
    await setValue(within('#epw-state'), 'Karnataka');
    await click(button(host, 'Ask an officer to decide'));
    expect(status()).toContain('Request sent. An officer in Karnataka will look at it.');

    const cases = within('#epw-cases');
    expect(cases.textContent).toContain('Waiting for an officer');
    expect(cases.textContent).toContain('Latest advice: Your answers appear to meet the conditions');
    await click(button(cases, 'Delete this request'));
    await click(button(cases, 'Yes, delete'));
    expect(status()).toContain('Request deleted.');
    expect(within('#epw-cases').textContent).toContain('You have not sent any requests.');
  });

  it('switches language for the interface and the policy text', async () => {
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-language'), 'hi');
    expect(within('h1').textContent).toBe('योजना की शर्तें जाँचें');
    expect(within('.epw-page').getAttribute('lang')).toBe('hi');
    expect(all(host, '#epw-service option').map((o) => o.textContent)).toContain('पीएम विश्वकर्मा: कौन पंजीकरण कर सकता है');
    await setValue(within('#epw-language'), 'ta');
    expect(within('h1').textContent).toBe('திட்ட நிபந்தனைகளைச் சரிபார்க்கவும்');
    await setValue(within('#epw-service'), 'pm-vishwakarma');
    // Tamil policy text is not written yet: the page says it falls back to English.
    expect(host.textContent).toContain('ஆங்கிலத்தில் காட்டப்படுகிறது');
  });

  it('offers the age and State saved in an applicant profile, never the built-in example', async () => {
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-service'), 'pm-vishwakarma');
    expect(host.textContent).not.toContain('Use the age saved in your applicant profile');
    act(() => root.unmount());
    host.remove();

    localStorage.setItem(APPLICANT_PROFILES_STORAGE_KEY, JSON.stringify([{ id: 'prof_x', name: 'Synthetic', relationship: 'parent', age: 47, state: 'Kerala', updatedAt: '2026-12-01T00:00:00.000Z' }]));
    localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, 'prof_x');
    await render({ apiClient: unreachable });
    await click(button(host, 'Use demo mode'));
    await setValue(within('#epw-service'), 'pm-vishwakarma');
    await click(button(host, 'Use the age saved in your applicant profile (47)'));
    expect(within('#epw-q-age').value).toBe('47');
    await click(button(host, 'Use the State saved in your applicant profile (Kerala)'));
    expect(within('#epw-state').value).toBe('Kerala');
  });

  it('works against the real API handler: a quick check stores nothing, a request sends the token and CSRF header', async () => {
    document.cookie = 'csrf_token=page-test-csrf-token';
    const live = await liveSetup();

    // Signed out: checks work, requests need sign-in.
    await render({ apiClient: createApiPolicyClient({ fetchImpl: live.fetchImpl }) });
    expect(host.textContent).toContain('Live service with temporary storage.');
    await setValue(within('#epw-service'), 'pm-kusum-component-b');
    await answerKusum();
    await click(button(host, 'Check my answers'));
    expect(within('.epw-result h3').textContent).toContain('appear to meet');
    expect(await live.store.listCases({})).toEqual([]);
    expect(host.textContent).toContain('Sign in to ask an officer to decide.');
    expect(all(host, 'button').some((b) => b.textContent === 'Ask an officer to decide')).toBe(false);
    act(() => root.unmount());
    host.remove();

    await render({ apiClient: createApiPolicyClient({ getToken: async () => 'test-session-token', fetchImpl: live.fetchImpl }) });
    await setValue(within('#epw-service'), 'pm-kusum-component-b');
    await answerKusum({ inDarkZone: 'unknown' });
    await setValue(within('#epw-state'), 'Punjab');
    await click(button(host, 'Ask an officer to decide'));
    expect(status()).toContain('Request sent. An officer in Punjab will look at it.');
    const post = live.calls.find((c) => c.method === 'POST' && c.path === '/api/eligibility-policies/cases');
    expect(post.headers.authorization).toBe('Bearer test-session-token');
    expect(post.headers['x-csrf-token']).toBe('page-test-csrf-token');
    const checkCall = live.calls.find((c) => c.path === '/api/eligibility-policies/check');
    expect(checkCall.headers.authorization).toBeUndefined();
    const stored = await live.store.listCases({});
    expect(stored).toHaveLength(1);
    expect(stored[0].evaluations[0].outcome).toBe('needs_information');
    expect(JSON.stringify(stored)).not.toContain('user_2PageResident');

    // Correct the request: the form is filled with the stored answers.
    await click(button(within('#epw-cases'), 'Correct my answers'));
    expect(host.textContent).toContain('You are correcting a request you already sent.');
    expect(radio('pumpPlan', 'replace_diesel').checked).toBe(true);
    await click(radio('inDarkZone', 'false'));
    await click(button(host, 'Send corrected answers'));
    expect(status()).toContain('Corrected answers sent.');
    expect((await live.store.listCases({}))[0].evaluations.map((e) => e.outcome)).toEqual(['needs_information', 'meets_criteria']);
  });
});
