// @vitest-environment jsdom
/**
 * Page test for SignalOutageReportWorkspace (#2743).
 *
 * fetch is bridged to the real API handler with the in-memory store, so the page is
 * tested against the actual endpoints, validation and permission checks. Every user,
 * report and location here is SYNTHETIC.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import SignalOutageReportWorkspace from './SignalOutageReportWorkspace.jsx';
import { createSignalOutageReportsHandler, actorRefFor } from '../../api/_lib/handlers/signal-outage-reports.js';
import { createMemorySignalOutageStore } from '../../api/_lib/signalOutageStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

const auth = vi.hoisted(() => ({ current: { user: null, loading: false, getSessionToken: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PEPPER = 'page-test-pepper';
const START = Date.parse('2026-12-08T12:00:00.000Z');
const ACTORS = {
  'Bearer citizen-a': { ok: true, actorId: 'user_citizen_a', role: 'citizen', jurisdiction: '*' },
  'Bearer reviewer-dl': { ok: true, actorId: 'user_rev_dl', role: 'admin', jurisdiction: 'IN-DL', municipalRole: 'reviewer' },
};
const USERS = {
  'citizen-a': { id: 'user_citizen_a', role: 'citizen', raw: { publicMetadata: {} } },
  'reviewer-dl': { id: 'user_rev_dl', role: 'admin', raw: { publicMetadata: { jurisdiction: 'IN-DL', municipalRole: 'reviewer' } } },
};
// One stable getter per user, as Clerk's getToken is stable between renders.
const TOKEN_GETTERS = Object.fromEntries(Object.keys(USERS).map((name) => [name, async () => name]));

let store;
let handler;
let calls;
let failNext;
let root;
let host;

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

async function invoke(method, url, headers, body) {
  const res = mockRes();
  await handler({ method, url, headers, body, socket: { remoteAddress: '127.0.0.1' } }, res);
  return res;
}

async function bridgeFetch(url, init = {}) {
  const headers = {};
  for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
  const method = init.method || 'GET';
  calls.push({ url, method, headers, body: init.body });
  if (failNext) {
    failNext = false;
    return { ok: false, status: 503, json: async () => ({ errorVersion: 1, code: 'ERR_STORAGE', error: 'Service unavailable' }) };
  }
  const res = await invoke(method, url, headers, init.body);
  return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.body };
}

/** Calls the API directly as a given actor, to set up data the page then shows. */
async function api(method, path, as, body) {
  const res = await invoke(method, `/api/signal-outage-reports${path}`, { authorization: `Bearer ${as}` }, body);
  expect(res.statusCode, `${method} ${path}`).toBeLessThan(300);
  return res.body;
}

const seedReport = (as = 'citizen-a') => api('POST', '/reports', as, {
  jurisdiction: 'IN-DL', assetType: 'traffic_signal', assetId: 'dl-sig-001', declaredCondition: 'dark',
  observedAt: '2026-12-08T11:30:00Z', clientRequestId: 'seed-request-0001',
});

const signIn = (name) => {
  auth.current = name
    ? { user: USERS[name], loading: false, getSessionToken: TOKEN_GETTERS[name] }
    : { user: null, loading: false, getSessionToken: null };
};

const settle = async () => {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }
};

async function render() {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<MemoryRouter><SignalOutageReportWorkspace now={() => START} /></MemoryRouter>));
  await settle();
}

const all = (selector) => [...host.querySelectorAll(selector)];
const byId = (id) => host.querySelector(`#${id}`);
const button = (name) => all('button').find((node) => node.textContent.trim() === name);
const text = () => host.textContent;
const setValue = (node, value) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const click = async (node) => {
  expect(node, 'element to click').toBeTruthy();
  act(() => node.click());
  await settle();
};
const posts = () => calls.filter((c) => c.method === 'POST');

beforeEach(() => {
  store = createMemorySignalOutageStore();
  let seq = 0;
  handler = createSignalOutageReportsHandler({
    verifyActor: async (req) => ACTORS[req.headers.authorization] || { ok: false, status: 401, error: 'Sign in to use this service.' },
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    nowMs: () => START,
    pepper: PEPPER,
    newId: () => { seq += 1; return seq.toString(16).padStart(32, '0'); },
  });
  calls = [];
  failNext = false;
  document.cookie = 'csrf_token=test-csrf-token';
  vi.stubGlobal('fetch', bridgeFetch);
  signIn(null);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('SignalOutageReportWorkspace (#2743)', () => {
  it('loads the form, labels every field and asks a signed-out visitor to sign in', async () => {
    await render();
    expect(all('h1').map((n) => n.textContent)).toEqual(['Traffic signal and crossing problems']);
    expect(text()).toContain('Demo storage: reports are kept in server memory');
    expect(text()).toContain('Sign in to send a report');
    expect(button('Send report').disabled).toBe(true);
    expect(button('Municipal review')).toBeUndefined();
    expect(button('Report a problem').getAttribute('aria-pressed')).toBe('true');

    const controls = all('form select, form textarea, form input:not([type="radio"])');
    expect(controls.length).toBeGreaterThan(4);
    for (const control of controls) {
      expect(host.querySelector(`label[for="${control.id}"]`), control.id).toBeTruthy();
    }
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/signal-outage-reports']);
  });

  it('shows an error with a retry when the service cannot be reached', async () => {
    failNext = true;
    await render();
    expect(host.querySelector('[role="alert"]').textContent).toContain('The report service is not available right now');
    await click(button('Try again'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(byId('so-condition')).toBeTruthy();
  });

  it('checks the form locally, blocks contact details, then sends one report and shows its tracking reference', async () => {
    signIn('citizen-a');
    await render();

    await click(button('Send report'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('Choose the problem you saw.');
    expect(byId('so-condition').getAttribute('aria-invalid')).toBe('true');

    setValue(byId('so-condition'), 'dark');
    setValue(byId('so-asset'), 'dl-sig-001');
    setValue(byId('so-note'), 'Call me on 9876543210');
    await click(button('Send report'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('Remove phone numbers and e-mail addresses.');
    expect(posts()).toHaveLength(0);

    setValue(byId('so-note'), 'Dark since the morning rush.');
    await click(button('Send report'));
    const status = all('[role="status"]').find((n) => n.textContent.includes('Thank you'));
    expect(status.textContent).toContain('Status: Received.');
    expect(status.textContent).toMatch(/Tracking reference: [0-9a-f]{32}/);

    expect(posts()).toHaveLength(1);
    const [sent] = posts();
    expect(sent.url).toBe('/api/signal-outage-reports/reports');
    expect(sent.headers.authorization).toBe('Bearer citizen-a');
    expect(sent.headers['x-csrf-token']).toBe('test-csrf-token');
    const body = JSON.parse(sent.body);
    expect(Object.keys(body).sort()).toEqual(['assetId', 'assetType', 'clientRequestId', 'declaredCondition', 'jurisdiction', 'note', 'observedAt']);
    expect(body).toMatchObject({ jurisdiction: 'IN-DL', assetType: 'traffic_signal', assetId: 'dl-sig-001', declaredCondition: 'dark', observedAt: '2026-12-08T12:00:00Z' });
    expect(body.clientRequestId).toMatch(/^[0-9a-f]{32}$/);

    // Nothing stored or audited carries the Clerk user id.
    const [incident] = await store.listIncidents('IN-DL', { view: 'open' });
    const audit = await store.listAudit('IN-DL', { limit: 50 });
    expect(JSON.stringify([incident, audit])).not.toContain('user_citizen_a');
    expect(JSON.stringify(incident)).toContain(actorRefFor(PEPPER, 'user_citizen_a'));
  });

  it('sends a typed location with its road type when the place is not listed', async () => {
    signIn('citizen-a');
    await render();
    setValue(byId('so-asset-type'), 'zebra_crossing');
    setValue(byId('so-condition'), 'faded');
    act(() => host.querySelector('input[name="locationMode"][value="other"]').click());
    setValue(byId('so-lat'), '28.6001');
    setValue(byId('so-lon'), '77.2001');
    await click(button('Send report'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('Choose the type of road.');
    setValue(byId('so-road-class'), 'school_zone');
    await click(button('Send report'));
    expect(text()).toContain('Thank you. Your report was received.');
    expect(JSON.parse(posts()[0].body)).toMatchObject({ location: { lat: 28.6001, lon: 77.2001 }, roadClass: 'school_zone' });
  });

  it('lists my reports with their status and lets me appeal a dismissal', async () => {
    const created = await seedReport('citizen-a');
    const id = created.report.incident.id;
    await api('POST', `/incidents/${id}/claim`, 'reviewer-dl', {});
    await api('POST', `/incidents/${id}/decide`, 'reviewer-dl', { decision: 'dismissed', note: 'Signal working at inspection.' });

    signIn('citizen-a');
    await render();
    await click(button('My reports'));
    expect(text()).toContain('Signal is completely off');
    expect(text()).toContain('Not confirmed');

    await click(button('Appeal this decision'));
    await click(button('Send appeal'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('Write why you think the decision is wrong.');
    setValue(byId(`so-appeal-${id}`), 'Still dark tonight at 8 pm.');
    await click(button('Send appeal'));
    expect(text()).toContain('Your appeal was sent. A different reviewer will decide it.');
    expect(text()).toContain('Appeal pending');
    expect(button('Appeal this decision')).toBeUndefined();
  });

  it('shows an empty queue, then lets a reviewer claim and confirm a report without showing who sent it', async () => {
    signIn('reviewer-dl');
    await render();
    await click(button('Municipal review'));
    expect(text()).toContain('No open incidents in this area.');
    expect(text()).toContain('Your role here: reviewer.');

    await seedReport('citizen-a');
    await click(button('Refresh'));
    expect(all('article h3').map((n) => n.textContent)).toEqual(['Signal is completely off: Synthetic junction DL-1 (main road)']);
    expect(text()).toContain('Traffic signal maintenance');

    await click(button('Claim for review'));
    expect(text()).toContain('Claimed. You can now decide it.');
    expect(text()).toContain('(by you)');
    await click(button('Save decision'));
    expect(text()).toContain('Decision saved.');
    expect(text()).toContain('Status: Verified');
    expect(button('Mark as repaired')).toBeUndefined(); // a reviewer cannot close the repair

    expect(host.innerHTML).not.toContain('user_citizen_a');
    expect(host.innerHTML).not.toContain(actorRefFor(PEPPER, 'user_citizen_a'));
    expect(posts().every((c) => c.headers.authorization === 'Bearer reviewer-dl')).toBe(true);
  });

  it('shows the server refusal when a reviewer opens an area outside their jurisdiction', async () => {
    signIn('reviewer-dl');
    await render();
    await click(button('Municipal review'));
    setValue(byId('so-review-area'), 'IN-KA');
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('jurisdiction=IN-KA'))).toBe(true);
  });
});
