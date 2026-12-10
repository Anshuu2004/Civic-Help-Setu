// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import StreetlightOutageReportingWorkspace from './StreetlightOutageReportingWorkspace.jsx';
import { createStreetlightOutageReportsHandler } from '../../api/_lib/handlers/streetlight-outage-reports.js';
import { InMemoryStreetlightOutageStore } from '../../api/_lib/streetlightOutageReportStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';
import { TRACKING_STORAGE_KEY } from '../services/streetlightOutageReportsApi.js';

const auth = vi.hoisted(() => ({ value: { user: null, getSessionToken: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.value }));

// Synthetic accounts. The page talks to the real handler and an in-memory store through a fetch stub.
const ACTORS = {
  'Bearer citizen-token': { ok: true, actorId: 'user_citizen', role: 'citizen', streetlightRole: null, jurisdiction: '*' },
  'Bearer operator-token': { ok: true, actorId: 'user_operator', role: 'admin', streetlightRole: 'operator', jurisdiction: '*' },
};
const asCitizen = () => { auth.value = { user: { id: 'user_citizen', role: 'citizen' }, getSessionToken: async () => 'citizen-token' }; };
const asOperator = () => { auth.value = { user: { id: 'user_operator', role: 'admin' }, getSessionToken: async () => 'operator-token' }; };
const asGuest = () => { auth.value = { user: null, getSessionToken: null }; };

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let host;
let store;
let clock;
let storeAvailable;

function installApi() {
  const handler = createStreetlightOutageReportsHandler({
    verifyActor: async (req) => ACTORS[req.headers.authorization] || { ok: false, status: 401, error: 'Sign in to continue.' },
    getStore: async () => { if (!storeAvailable) throw new Error('no storage'); return store; },
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    reportLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    now: () => clock.ms,
    actorSalt: 'page-test-salt',
  });
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const res = {
      statusCode: 200, headers: {}, body: null,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    };
    await handler({ method: init.method || 'GET', url, headers, body: init.body ? JSON.parse(init.body) : undefined }, res);
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => structuredClone(res.body) };
  });
}

const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
};
const render = async () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<MemoryRouter><StreetlightOutageReportingWorkspace /></MemoryRouter>));
  await settle();
};
const all = (selector) => [...host.querySelectorAll(selector)];
const text = () => host.textContent;
const field = (label) => all('label').find((n) => n.textContent.trim().startsWith(label)).querySelector('input, select, textarea');
const setValue = (node, value) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const button = (name) => all('button').find((n) => n.textContent.trim() === name);
const click = async (node) => { act(() => node.click()); await settle(); };
const radio = (label) => all('label').find((n) => n.textContent.trim() === label).querySelector('input[type="radio"]');

async function seedReport(code = 'SL-ABCD-EFGH-JKMN-PQRS', poleCode = 'DC-W1-002') {
  const res = await fetch('/api/streetlight-outage-reports/reports', {
    method: 'POST',
    headers: { Authorization: 'Bearer citizen-token' },
    body: JSON.stringify({ reportId: code, jurisdiction: 'demo-city', location: { lat: 30.7004, lon: 76.7 }, observedAt: new Date(clock.ms - 60000).toISOString(), poleCode, declaredState: 'off' }),
  });
  return res.json();
}

describe('StreetlightOutageReportingWorkspace (#2744)', () => {
  beforeEach(() => {
    localStorage.clear();
    store = new InMemoryStreetlightOutageStore();
    storeAvailable = true;
    clock = { ms: Date.now() };
    installApi();
    asGuest();
  });
  afterEach(() => {
    if (root) act(() => root.unmount());
    if (host) host.remove();
    root = null;
    host = null;
  });

  it('server-renders the heading and a loading state', () => {
    const html = renderToString(<MemoryRouter><StreetlightOutageReportingWorkspace /></MemoryRouter>);
    expect(html).toContain('Streetlight outage reporting');
    expect(html).toContain('Loading the streetlight service');
  });

  it('asks guests to sign in and hides the municipal review section', async () => {
    await render();
    expect(text()).toContain('Report a streetlight that is out');
    expect(all('a').find((a) => a.textContent === 'Sign in').getAttribute('href')).toBe('/login');
    expect(button('Send report').disabled).toBe(true);
    expect(button('Municipal review')).toBeUndefined();
    expect(button('Report an outage').getAttribute('aria-pressed')).toBe('true');
  });

  it('lets a citizen report an outage, then track it and see it in the public list', async () => {
    asCitizen();
    await render();
    await click(button('Send report'));
    expect(host.querySelector('[role="alert"]').textContent).toMatch(/off, flickering or dim/);

    setValue(field('Pole (optional)'), 'DC-W1-002');
    expect(field('Latitude').value).toBe('30.7004');
    act(() => radio('Off').click());
    await click(button('Send report'));
    const code = host.querySelector('[data-testid="slr-tracking-code"]').textContent;
    expect(code).toMatch(/^SL-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}$/);
    expect(text()).toContain('A municipal reviewer will check it');
    expect(JSON.parse(localStorage.getItem(TRACKING_STORAGE_KEY))).toEqual([{ code, seenEvents: 1 }]);
    const posted = JSON.parse(fetch.mock.calls.find(([, init]) => init && init.method === 'POST')[1].body);
    expect(Object.keys(posted).sort()).toEqual(['declaredState', 'jurisdiction', 'location', 'observedAt', 'poleCode', 'reportId']);

    await click(button('Track my reports'));
    expect(text()).toContain(code);
    expect(text()).toContain('Waiting for verification');
    expect(text()).toContain('No new updates since your last check.');

    await click(button('Reported outages'));
    const items = all('ul[aria-label="Open outages"] > li');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('Pole DC-W1-002 (Main junction)');
    expect(items[0].textContent).toContain('Critical: junction');
  });

  it('shows the server validation message when a report is refused', async () => {
    asCitizen();
    await render();
    setValue(field('Latitude'), '28.6');
    setValue(field('Longitude'), '77.2');
    act(() => radio('Dim').click());
    await click(button('Send report'));
    expect(host.querySelector('[role="alert"]').textContent).toContain('The location is outside the chosen area.');
    expect(localStorage.getItem(TRACKING_STORAGE_KEY)).toBeNull();
  });

  it('lets municipal staff verify, stage and resolve; the citizen then sees a new update', async () => {
    await seedReport();
    localStorage.setItem(TRACKING_STORAGE_KEY, JSON.stringify([{ code: 'SL-ABCD-EFGH-JKMN-PQRS', seenEvents: 1 }]));
    clock.ms += 13 * 3600000; // junction: verification is overdue after 12 hours
    asOperator();
    await render();
    await click(button('Municipal review'));
    expect(text()).toContain('Escalations (1)');
    expect(text()).toContain('is waiting for operator confirmation');
    expect(text()).toContain('critical location:junction');

    setValue(field('Decision'), 'confirmed');
    await click(button('Save decision'));
    expect(text()).toContain('decision saved');
    expect(text()).toContain('Verified outage');

    setValue(field('Repair stage'), 'crew_assigned');
    await click(button('Save update'));
    expect(text()).toContain('Crew assigned');

    await click(button('Mark repaired'));
    expect(text()).toContain('The review queue is empty.');

    asCitizen();
    await click(button('Track my reports'));
    expect(text()).toContain('1 of your reports has a new update.');
    expect(text()).toContain('The streetlight was repaired and the outage is closed.');
    await click(button('Mark update as read'));
    expect(JSON.parse(localStorage.getItem(TRACKING_STORAGE_KEY))[0].seenEvents).toBe(4);
    expect(text()).toContain('No new updates since your last check.');
  });

  it('shows an error with a retry when the service cannot be reached, and a notice when storage is missing', async () => {
    const working = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await render();
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not reach the streetlight service');
    globalThis.fetch = working;
    storeAvailable = false;
    await click(button('Try again'));
    expect(text()).toContain('Report storage is not configured on this server');
    await click(button('Reported outages'));
    expect(all('[role="alert"]').map((n) => n.textContent).join(' ')).toContain('The streetlight service is not available right now.');
    expect(button('Try again')).toBeTruthy();
  });

  it('refuses a malformed tracking code with a hint', async () => {
    await render();
    await click(button('Track my reports'));
    expect(text()).toContain('No tracking codes saved on this device yet.');
    setValue(field('Tracking code'), 'hello');
    await click(button('Check status'));
    expect(host.querySelector('#slr-track-error').textContent).toContain('SL-ABCD-EFGH-JKMN-PQRS');
    expect(field('Tracking code').getAttribute('aria-invalid')).toBe('true');
  });
});
