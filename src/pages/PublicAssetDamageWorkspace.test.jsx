// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getDefaultPublicAssetRegistry } from '../services/publicAssetRegistry.js';
import { applyStaffAction, createIntakeRecord, normaliseCitizenSubmission, staffPseudonym, toCitizenView, toStaffView } from '../services/publicAssetDamageWorkflow.js';

const authState = vi.hoisted(() => ({ value: null }));
vi.mock('../context/AuthContext', () => ({ useOptionalAuth: () => authState.value }));

import PublicAssetDamageWorkspace from './PublicAssetDamageWorkspace.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Synthetic data only, built with the real workflow so the shapes match the API.
const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const registry = getDefaultPublicAssetRegistry();
function record(overrides = {}) {
  const checked = normaliseCitizenSubmission(
    { clientRequestId: 'req-page-0001', assetClass: 'bench', defects: ['broken_slat'], assetId: 'SYN-BLR-BEN-001', capturedAt: '2026-12-09T09:00:00.000Z', ...overrides },
    { now: NOW, registry }
  );
  return createIntakeRecord(checked.value, { reportId: 'PAD-0001', reporterRef: 'user_page', registry, now: NOW, salt: 'page-salt' }).record;
}
const staffActor = { type: 'human', id: staffPseudonym('user_staff', 'page-salt'), role: 'reviewer' };

const CITIZEN = { user: { id: 'user_page', role: 'citizen' }, getSessionToken: async () => 'citizen-token' };
const STAFF = { user: { id: 'user_staff', role: 'admin' }, getSessionToken: async () => 'staff-token' };

let host;
let root;
let handlers;
let calls;

function respond(status, body) {
  return { ok: status < 400, status, json: async () => body };
}

beforeEach(() => {
  calls = [];
  handlers = {
    registry: (url) => {
      const u = new URL(url, 'http://localhost');
      const assetClass = u.searchParams.get('assetClass') || undefined;
      const jurisdiction = u.searchParams.get('jurisdiction') || undefined;
      return respond(200, { source: 'test', jurisdictions: registry.jurisdictions(), assets: registry.search({ assetClass, jurisdiction }) });
    },
  };
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    const path = new URL(url, 'http://localhost').pathname.replace('/api/public-asset-damage', '');
    const method = init.method || 'GET';
    const key = path === '/registry' ? 'registry' : `${method} ${path}`;
    const handler = handlers[key];
    if (!handler) return respond(404, { error: 'not mocked', code: 'ERR_NOT_FOUND' });
    return handler(url, init);
  });
  authState.value = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  vi.restoreAllMocks();
});

async function settle() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
}

async function render() {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<PublicAssetDamageWorkspace />));
  await settle();
}

const $ = (sel) => host.querySelector(sel);
const all = (sel) => [...host.querySelectorAll(sel)];
const button = (text) => all('button').find((b) => b.textContent.trim() === text);

async function choose(el, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}

async function click(el) {
  await act(async () => el.click());
  await settle();
}

const posts = () => calls.filter((c) => c.init.method === 'POST');

describe('PublicAssetDamageWorkspace (#2749)', () => {
  it('renders an accessible form with every control labelled and no staff tab for the public', async () => {
    await render();
    expect($('h1').textContent).toContain('Report damage');
    expect(host.textContent).toContain('No photos, names, phone numbers or free text are collected');
    expect(host.textContent).toContain('Sign in to send a report');
    expect(button('Staff dashboard')).toBeUndefined();
    const options = all('#pad-asset-class option').map((o) => o.value);
    expect(options).toEqual(['', 'bench', 'bus_stop', 'shelter', 'public_fixture']);
    expect(all('#pad-area option').map((o) => o.value)).toContain('Delhi');
    for (const el of all('input, select, textarea')) {
      const labelled = el.closest('label') || (el.id && host.querySelector(`label[for="${el.id}"]`));
      expect(labelled, el.outerHTML).toBeTruthy();
    }
    expect(all('input[type="file"]')).toHaveLength(0);
    expect(all('textarea')).toHaveLength(0);
    expect($('fieldset legend').textContent).toBe('What damage can you see?');
  });

  it('checks required answers before sending anything', async () => {
    authState.value = CITIZEN;
    await render();
    await click(button('Send report'));
    const alert = $('p[role="alert"].pad-error');
    expect(alert.textContent).toContain('Choose the type of asset');
    expect(alert.textContent).toContain('Choose an asset');
    expect($('#pad-asset-class').getAttribute('aria-invalid')).toBe('true');
    expect(posts()).toHaveLength(0);
  });

  it('sends a structured report with the session token and CSRF header, and shows the reference', async () => {
    authState.value = CITIZEN;
    document.cookie = 'csrf_token=csrf-test-value';
    handlers['POST /reports'] = () => respond(201, { report: toCitizenView(record(), { now: NOW }), replayed: false, storage: 'memory' });
    await render();
    await choose($('#pad-asset-class'), 'bench');
    await click(all('input[type="checkbox"]').find((c) => c.parentElement.textContent.includes('Broken slat')));
    await choose($('#pad-area'), 'Bengaluru, Karnataka');
    expect(all('#pad-asset option').map((o) => o.value)).toEqual(['', 'SYN-BLR-BEN-001', 'SYN-BLR-BEN-002', 'SYN-BLR-BEN-003']);
    await choose($('#pad-asset'), 'SYN-BLR-BEN-001');
    await click(button('Send report'));
    expect(posts()).toHaveLength(1);
    const sent = posts()[0];
    expect(sent.url).toBe('/api/public-asset-damage/reports');
    expect(Object.keys(sent.body).sort()).toEqual(['assetClass', 'assetId', 'capturedAt', 'clientRequestId', 'defects', 'locale']);
    expect(sent.body).toMatchObject({ assetClass: 'bench', defects: ['broken_slat'], assetId: 'SYN-BLR-BEN-001', locale: 'en' });
    expect(sent.init.headers.Authorization).toBe('Bearer citizen-token');
    expect(sent.init.headers['X-CSRF-Token']).toBe('csrf-test-value');
    expect(sent.init.credentials).toBe('same-origin');
    expect($('p[role="status"].pad-result').textContent).toContain('PAD-0001');
  });

  it('explains a server refusal in plain words and keeps the answers', async () => {
    authState.value = CITIZEN;
    handlers['POST /reports'] = () => respond(400, { error: 'Personal details and media are not accepted.', code: 'ERR_PERSONAL_DATA', details: ['personal_field:name'] });
    await render();
    await choose($('#pad-asset-class'), 'bench');
    await click(all('input[type="checkbox"]')[0]);
    await choose($('#pad-asset'), 'SYN-BLR-BEN-002');
    await click(button('Send report'));
    expect($('p[role="alert"].pad-error').textContent).toContain('Remove personal details');
    expect($('#pad-asset').value).toBe('SYN-BLR-BEN-002');
  });

  it('shows a retry when the asset list cannot be loaded', async () => {
    let fail = true;
    const ok = handlers.registry;
    handlers.registry = (url) => (fail ? respond(503, { error: 'down', code: 'ERR_STORAGE_UNAVAILABLE' }) : ok(url));
    await render();
    expect(host.textContent).toContain('The asset list could not be loaded.');
    fail = false;
    await click(button('Try again'));
    expect(host.textContent).not.toContain('The asset list could not be loaded.');
    expect(all('#pad-asset option').length).toBeGreaterThan(1);
  });

  it('switches the page to Hindi', async () => {
    await render();
    await choose($('#pad-lang'), 'hi');
    expect($('main').getAttribute('lang')).toBe('hi');
    expect($('h1').textContent).toContain('क्षति');
    expect(button('रिपोर्ट भेजें')).toBeTruthy();
  });

  it('lists my reports with status, progress and updates, and reopens a repaired one', async () => {
    authState.value = CITIZEN;
    let r = applyStaffAction(record(), { type: 'approve', note: 'confirmed' }, { actor: staffActor, now: NOW + 1000, registry }).record;
    for (const a of [{ type: 'assign', crewId: 'crew-mw-1' }, { type: 'start' }, { type: 'progress', stage: 'work_completed', percent: 100 }, { type: 'resolve', evidenceRef: 'WO-1' }]) {
      r = applyStaffAction(r, a, { actor: staffActor, now: NOW + 2000, registry }).record;
    }
    handlers['GET /my-reports'] = () =>
      respond(200, {
        reports: [toCitizenView(r, { now: NOW + 3000 })],
        notifications: [{ notificationId: 'n1', reportId: 'PAD-0001', type: 'status_changed', status: 'resolved', fromStatus: 'in_repair', at: '2026-12-09T10:00:02.000Z' }],
      });
    handlers['POST /reports/PAD-0001/reopen'] = () => respond(200, { report: { ...toCitizenView(r, { now: NOW }), status: 'reopened', canReopen: false } });
    await render();
    await click(button('My reports'));
    expect(host.textContent).toContain('Staff marked the repair as done');
    expect(host.textContent).toContain('Progress: Work completed (100%)');
    expect(host.textContent).toContain('Report PAD-0001: Staff marked the repair as done');
    await click(button('Problem still there? Reopen'));
    await choose($('textarea'), 'Slat is loose again');
    await click(button('Send'));
    const sent = posts().find((c) => c.url === '/api/public-asset-damage/reports/PAD-0001/reopen');
    expect(sent.body).toEqual({ reason: 'Slat is loose again' });
    expect(calls.filter((c) => c.url === '/api/public-asset-damage/my-reports')).toHaveLength(2);
  });

  it('gives staff a queue and sends approve with the report version', async () => {
    authState.value = STAFF;
    const item = toStaffView(record(), { now: NOW });
    const approved = toStaffView(applyStaffAction(record(), { type: 'approve', note: 'Seen on site' }, { actor: staffActor, now: NOW + 1000, registry }).record, { now: NOW + 1000 });
    handlers['GET /reports'] = () => respond(200, { items: [item], nextCursor: null, staffRole: 'reviewer', storage: 'memory' });
    handlers['GET /notifications'] = () => respond(200, { notifications: [] });
    handlers['POST /reports/PAD-0001/actions'] = () => respond(200, { report: approved });
    await render();
    await click(button('Staff dashboard'));
    expect(host.textContent).toContain('Demo storage');
    expect(host.textContent).toContain('Your role: reviewer');
    expect(host.textContent).toContain('PAD-0001');
    expect(host.textContent).toContain('Media: none accepted');
    expect(all('select[id$="-action"] option').map((o) => o.value)).toEqual(['approve', 'correct', 'reject']);
    await choose($('textarea[id$="-note"]'), 'Seen on site');
    await click(button('Apply'));
    const sent = posts()[0];
    expect(sent.url).toBe('/api/public-asset-damage/reports/PAD-0001/actions');
    expect(sent.body).toEqual({ action: 'approve', expectedVersion: 1, note: 'Seen on site' });
    expect(sent.init.headers.Authorization).toBe('Bearer staff-token');
    expect(host.textContent).toContain('Saved. Report PAD-0001 is now: Confirmed.');
    expect(all('select[id$="-action"] option').map((o) => o.value)).toEqual(['assign', 'reject']);
  });

  it('reloads the report and says so when another person changed it first', async () => {
    authState.value = STAFF;
    const item = toStaffView(record(), { now: NOW });
    handlers['GET /reports'] = () => respond(200, { items: [item], nextCursor: null, staffRole: 'reviewer', storage: 'firestore' });
    handlers['GET /notifications'] = () => respond(200, { notifications: [] });
    handlers['POST /reports/PAD-0001/actions'] = () => respond(409, { error: 'changed', code: 'ERR_VERSION_CONFLICT' });
    handlers['GET /reports/PAD-0001'] = () => respond(200, { report: { ...item, version: 2, status: 'rejected', allowedActions: ['retriage'] } });
    await render();
    await click(button('Staff dashboard'));
    await choose($('textarea[id$="-note"]'), 'Seen on site');
    await click(button('Apply'));
    expect($('article p[role="alert"]').textContent).toContain('Someone else changed this report');
    expect(all('select[id$="-action"] option').map((o) => o.value)).toEqual(['retriage']);
  });
});
