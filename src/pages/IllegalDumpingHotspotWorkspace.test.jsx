// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import IllegalDumpingHotspotWorkspace from './IllegalDumpingHotspotWorkspace.jsx';
import { createIllegalDumpingHotspotHandler } from '../../api/_lib/handlers/illegal-dumping-hotspots.js';
import { InMemoryIllegalDumpingStore } from '../../api/_lib/illegalDumpingHotspotStore.js';
import { buildSyntheticDemoState } from '../services/illegalDumpingWorkflowService.js';

// The page talks to the real API handler and an in-memory store holding SYNTHETIC records only.
const mocks = vi.hoisted(() => ({ auth: { user: null, getSessionToken: null } }));
vi.mock('../context/AuthContext', () => ({ useOptionalAuth: () => mocks.auth, useAuth: () => mocks.auth }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const ACCOUNTS = {
  'token-citizen': { userId: 'user_synthetic_citizen', appRole: 'citizen' },
  'token-supervisor': { userId: 'user_synthetic_supervisor', appRole: 'admin', dumpingRole: 'supervisor' },
};
const SITE = { lat: '12.978', lon: '77.641' }; // inside ward-101 (Indiranagar)

let host;
let root;
let store;
let fetchCalls;
let failSummary;

function installFetch() {
  const handler = createIllegalDumpingHotspotHandler({
    getStore: async () => store,
    rateLimiter: { take: () => ({ allowed: true }) },
    pseudonymSalt: () => 'synthetic-page-test-salt',
    verifyActor: async (req) => {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      return ACCOUNTS[token] ? { ok: true, ...ACCOUNTS[token] } : { ok: false, status: 401, error: 'Sign in to continue.' };
    },
  });
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    fetchCalls.push({ url, method: init.method || 'GET', headers: init.headers || {} });
    if (failSummary && url.endsWith('/summary')) throw new TypeError('network down');
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const res = {
      statusCode: 200, body: null, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    };
    await handler({ method: init.method || 'GET', url, headers, body: init.body ? JSON.parse(init.body) : undefined }, res);
    return { ok: res.statusCode < 300, status: res.statusCode, json: async () => JSON.parse(JSON.stringify(res.body)) };
  });
}

const settle = async () => {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
};
async function render() {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><IllegalDumpingHotspotWorkspace /></MemoryRouter>);
  });
  await settle();
}
const $ = (sel) => host.querySelector(sel);
const text = () => host.textContent;
const button = (label) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const setValue = async (selector, value) => {
  const el = $(selector);
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const click = async (el) => {
  await act(async () => { el.click(); });
  await settle();
};
const signIn = (token) => {
  mocks.auth = { user: { id: `synthetic-${token}`, role: token === 'token-supervisor' ? 'admin' : 'citizen' }, getSessionToken: async () => token };
};
async function fillReport({ description = 'Synthetic page test: broken tiles and cement bags.' } = {}) {
  await setValue('#idh-ward', 'ward-101');
  await setValue('#idh-lat', SITE.lat);
  await setValue('#idh-lon', SITE.lon);
  await setValue('#idh-waste', 'construction_debris');
  await setValue('#idh-description', description);
}

describe('IllegalDumpingHotspotWorkspace (#2745)', () => {
  beforeEach(() => {
    store = new InMemoryIllegalDumpingStore({ seed: buildSyntheticDemoState(Date.now()) });
    store.kind = 'memory';
    fetchCalls = [];
    failSummary = false;
    mocks.auth = { user: null, getSessionToken: null };
    installFetch();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete globalThis.fetch;
  });

  it('shows the public ward map and table, and asks a signed-out visitor to sign in to report', async () => {
    await render();
    expect($('h1').textContent).toBe('Illegal dumping reports and hotspots');
    expect($('svg[role="img"]').getAttribute('aria-labelledby')).toBe('idh-map-title idh-map-desc');
    expect(host.querySelectorAll('.idh-map__ward')).toHaveLength(10);
    expect(host.querySelectorAll('.idh-map__cell')).toHaveLength(1); // the synthetic cell with three reporters
    expect($('table caption').textContent).toContain('Ward-wise summary');
    expect(host.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(text()).toContain('Demo storage');
    expect($('a[href="/login"]')).not.toBeNull();
    expect($('form')).toBeNull();
    expect(text()).not.toContain('Your reports');
    expect(text()).not.toContain('Municipal staff dashboard');
  });

  it('lists what is missing, moves focus to the errors and sends nothing', async () => {
    signIn('token-citizen');
    await render();
    const before = fetchCalls.filter((c) => c.method === 'POST').length;
    await click(button('Send report'));
    const summary = $('#idh-errors');
    expect(summary.textContent).toContain('Choose the ward where you saw the dumping.');
    expect(summary.textContent).toContain('Enter a latitude and a longitude');
    expect(summary.textContent).toContain('Choose a waste category.');
    expect(document.activeElement).toBe(summary);
    expect($('#idh-ward').getAttribute('aria-invalid')).toBe('true');
    expect($('#idh-ward').getAttribute('aria-describedby')).toContain('idh-ward-error');
    expect(fetchCalls.filter((c) => c.method === 'POST').length).toBe(before);
  });

  it('refuses contact details and a place outside the ward on the device', async () => {
    signIn('token-citizen');
    await render();
    await fillReport({ description: 'Owner is at someone@example.org, call 9876543210' });
    await click(button('Send report'));
    expect($('#idh-errors').textContent).toContain('Remove phone numbers, e-mail addresses');
    await fillReport();
    await setValue('#idh-lat', '12.935');
    await setValue('#idh-lon', '77.624');
    await click(button('Send report'));
    expect($('#idh-errors').textContent).toContain('outside the selected ward');
    expect(fetchCalls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('sends a report with the session token and CSRF-aware headers, then shows it under your reports', async () => {
    signIn('token-citizen');
    // jsdom drops __Host- cookies on http, so use the alias cookie name the client also reads.
    document.cookie = 'csrf_token=synthetic-csrf-token-123';
    await render();
    expect(text()).toContain('You have not sent any reports yet.');
    await fillReport();
    await click(button('Send report'));
    const post = fetchCalls.find((c) => c.method === 'POST');
    expect(post.url).toBe('/api/illegal-dumping-hotspots/reports');
    expect(post.headers.Authorization).toBe('Bearer token-citizen');
    expect(post.headers['X-CSRF-Token']).toBe('synthetic-csrf-token-123');
    expect($('.idh-status').textContent).toMatch(/^Report sent\. Reference dr-[a-p]{24}\. Received\. Waiting for a municipal reviewer\.$/);
    expect(text()).toContain('Construction and demolition debris in Indiranagar');
    expect(text()).toContain('Status: Received. Waiting for a municipal reviewer.');
    expect($('#idh-description').value).toBe('');
    document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });

  it('fills the location from the device, rounded to about 100 metres', async () => {
    signIn('token-citizen');
    const getCurrentPosition = vi.fn((ok) => ok({ coords: { latitude: 12.978456, longitude: 77.641234 } }));
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
    await render();
    await click(button('Use my current location'));
    expect($('#idh-lat').value).toBe('12.978');
    expect($('#idh-lon').value).toBe('77.641');
    expect(text()).toContain('rounded to about 100 metres');
    delete navigator.geolocation;
  });

  it('shows an error with a retry when the map cannot load', async () => {
    failSummary = true;
    await render();
    expect($('[role="alert"]').textContent).toContain('could not be reached');
    failSummary = false;
    await click(button('Try again'));
    expect(host.querySelectorAll('tbody tr')).toHaveLength(10);
  });

  it('lets a supervisor review a report, confirm a hotspot, approve an inspection and record its progress', async () => {
    signIn('token-supervisor');
    await render();
    expect(text()).toContain('Municipal staff dashboard');
    expect(text()).toContain('supervisor (reviews, boundaries, inspection approval and progress) for all wards');
    expect(text()).toContain('Suggested, waiting for review');

    const reviewCards = () => [...host.querySelectorAll('.idh-staff .idh-card')].filter((c) => c.textContent.includes('Confirm dumping'));
    const pending = reviewCards().length;
    await click(reviewCards()[0].querySelector('button'));
    expect($('.idh-staff').parentElement.textContent).toContain('Report confirmed as dumping.');
    expect(reviewCards()).toHaveLength(pending - 1);

    await click(button('Confirm hotspot'));
    expect(text()).toContain('Hotspot confirmed.');
    expect(text()).toContain('Confirmed by a reviewer');
    await click(button('Approve inspection task'));
    expect(text()).toContain('Inspection task approved.');
    expect(text()).toContain('Site inspection in Indiranagar: Approved, not yet scheduled');

    const taskForm = () => $('.idh-staff form.idh-actions');
    await setValue(`#${taskForm().querySelector('select').id}`, 'in_progress');
    await act(async () => { taskForm().requestSubmit(); });
    await settle();
    expect(text()).toContain('Site inspection in Indiranagar: Inspection in progress');
    await setValue(`#${taskForm().querySelector('select').id}`, 'completed');
    await setValue(`#${taskForm().querySelectorAll('select')[1].id}`, 'site_cleared');
    await act(async () => { taskForm().requestSubmit(); });
    await settle();
    expect(text()).toContain('Inspection completed');
    expect(text()).toContain('Outcome: Site cleared.');
    expect(text()).toContain('open to in_progress by supervisor');
    expect(text()).toContain('Inspection task in Indiranagar: inspection completed (site cleared).'); // staff notification
    expect(host.querySelectorAll('.idh-map__hotspot--completed')).toHaveLength(1);
  });

  it('shows a refused staff action as an alert when the dashboard is out of date', async () => {
    signIn('token-supervisor');
    await render();
    // Meanwhile another reviewer claims the suggestion (written straight into the in-memory store).
    const item = [...store.reviewItems.values()][0];
    store.reviewItems.set(item.id, { ...item, status: 'in_review', reviewer: 'st-someone-else' });
    await click(button('Confirm hotspot'));
    const alert = $('.idh-staff').parentElement.querySelector('[role="alert"]');
    expect(alert.textContent).toBe('This item has changed or is being reviewed by someone else. Refresh and try again.');
    expect(text()).toContain('Suggested, waiting for review');
    await click(button('Run hotspot analysis now'));
    expect(text()).toContain('Hotspot analysis run.');
    expect(text()).toContain('Another reviewer is reviewing this suggestion.');
    expect(button('Confirm hotspot')).toBeUndefined();
  });
});
