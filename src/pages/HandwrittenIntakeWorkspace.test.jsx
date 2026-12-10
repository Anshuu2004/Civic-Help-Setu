// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HandwrittenIntakeWorkspace from './HandwrittenIntakeWorkspace';
import { INTAKE_DB_NAME, INTAKE_DEMO_DB_NAME } from '../services/handwrittenIntakeSecureQueue';
import { intakeText } from '../data/handwrittenIntakeStrings';
import { createHandwrittenIntakeHandler, pseudonymousActorRef } from '../../api/_lib/handlers/handwritten-intake.js';
import { createMemoryIntakeStore } from '../services/handwrittenIntakeMemoryStore';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';
import { createFakeIndexedDB } from '../../tests/helpers/fakeIndexedDb';
import { SAMPLE_VALUES } from '../../tests/helpers/handwrittenIntakeFixtures';

// Staff page for handwritten counter intake (#2756). Web Crypto is the real implementation;
// IndexedDB is the in-memory double (jsdom has none). In live mode, fetch is bridged to the
// real API handler on an in-memory store. All accounts and records are synthetic.
const authState = vi.hoisted(() => ({ current: null }));
vi.mock('../context/AuthContext', () => ({ useOptionalAuth: () => authState.current }));

const SALT = 'synthetic-page-test-salt-0123';
const SOUTH = 'delhi-south-collectorate';
const ACCOUNTS = {
  'tok-staff-a': { actorId: 'user_page_staff_a', role: 'counter_staff', officeId: SOUTH },
  'tok-staff-b': { actorId: 'user_page_staff_b', role: 'counter_staff', officeId: SOUTH },
  'tok-super-b': { actorId: 'user_page_super_b', role: 'supervisor', officeId: SOUTH },
};

let container;
let root;
let idb;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  idb = createFakeIndexedDB();
  authState.current = null;
  vi.stubGlobal('confirm', () => true);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const text = () => container.textContent;
const byId = (id) => container.querySelector(`#${id}`);
const button = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const queueItems = (status) => [...container.querySelectorAll(status ? `.hci-queue-item--${status}` : '.hci-queue-item')];

async function waitFor(check, timeout = 5000) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeout) {
    try {
      const value = check();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
  }
  throw lastError || new Error(`timed out waiting for ${check}`);
}

async function click(el) {
  await act(async () => el.click());
}

async function typeInto(input, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function choose(select, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function render(props = {}) {
  await act(async () => root.render(<HandwrittenIntakeWorkspace indexedDBImpl={idb} {...props} />));
}

async function startRecord() {
  const start = await waitFor(() => { const b = button('Start record'); return b && !b.disabled && b; });
  await click(start);
  await waitFor(() => byId('hci-complete'));
}

/** Type each field from the "paper form", save it and mark it checked, one by one. */
async function fillAndCheckEveryField(values = SAMPLE_VALUES) {
  const keys = [...container.querySelectorAll('input[id^="hci-field-"]')].map((el) => el.id.replace('hci-field-', ''));
  for (const key of keys) {
    await typeInto(byId(`hci-field-${key}`), values[key]);
    const save = byId(`hci-field-${key}-save`);
    if (!save.disabled) await click(save);
    const verify = await waitFor(() => { const b = byId(`hci-field-${key}-verify`); return !b.disabled && b; });
    await click(verify);
  }
  return keys;
}

function liveBridge({ store, isDown = () => false, override = null } = {}) {
  const handler = createHandwrittenIntakeHandler({
    verifyActor: async (req) => {
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      const account = ACCOUNTS[token];
      return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'authentication_required' };
    },
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 10000, windowMs: 60000 }),
    env: { HANDWRITTEN_INTAKE_ACTOR_SALT: SALT },
  });
  return vi.fn(async (url, init = {}) => {
    if (isDown()) throw new TypeError('Failed to fetch');
    const req = { method: init.method || 'GET', url, body: init.body, headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])) };
    const overridden = override && override(req);
    if (overridden) return { ok: false, status: overridden.status, json: async () => overridden.body };
    const r = {
      statusCode: 200, body: null, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    };
    await handler(req, r);
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.body };
  });
}

const signIn = (token, userId) => {
  authState.current = { isClerkConfigured: true, user: userId ? { id: userId } : null, getSessionToken: async () => authState.token };
  authState.token = token;
};

describe('demo mode (no staff sign-in configured)', () => {
  it('shows the safeguards, and completes only after every field is checked one by one', async () => {
    await render();
    await waitFor(() => button('Start record'));
    expect(text()).toContain('does not decide, promise or imply eligibility');
    expect(text()).toContain('No handwriting recogniser is installed');
    expect(text()).toContain('Demo mode');
    expect(button('Check all')).toBeUndefined();
    await startRecord();
    expect(text()).toContain('The field is empty.');
    expect(text()).toContain('Typed by staff');
    expect(text()).toContain('0 of 7 fields checked');

    await click(byId('hci-complete'));
    expect(text()).toContain('Check these fields first');
    expect(queueItems()).toHaveLength(0);

    await fillAndCheckEveryField();
    expect(text()).toContain('7 of 7 fields checked');
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('synced').length === 1);
    expect(byId('hci-complete')).toBeNull();
    // Only the demo database is used, and it holds no readable values.
    expect(idb.databases.has(INTAKE_DEMO_DB_NAME)).toBe(true);
    expect(idb.databases.has(INTAKE_DB_NAME)).toBe(false);
    const stored = JSON.stringify(['items', 'meta', 'keys'].map((s) => idb.rows(INTAKE_DEMO_DB_NAME, s)));
    for (const value of [SAMPLE_VALUES.applicantName, SAMPLE_VALUES.address, SAMPLE_VALUES.mobileNumber]) expect(stored).not.toContain(value);
  }, 30000);

  it('a changed field must be checked again', async () => {
    await render();
    await startRecord();
    await fillAndCheckEveryField();
    await typeInto(byId('hci-field-address'), 'House 13, Demo Nagar');
    expect(text()).toContain('Save the change first, then check it.');
    expect(byId('hci-field-address-verify').disabled).toBe(true);
    await click(byId('hci-field-address-save'));
    expect(text()).toContain('6 of 7 fields checked');
    await click(byId('hci-complete'));
    expect(text()).toContain('Check these fields first: Address');
  }, 30000);

  it('keeps records while offline, shows why, and sends them when staff press send now', async () => {
    await render();
    await waitFor(() => button('Start record'));
    const offline = [...container.querySelectorAll('input[type="checkbox"]')].find((el) => el.parentElement.textContent.includes('Pretend the connection is down'));
    await click(offline);
    await startRecord();
    await fillAndCheckEveryField();
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('failed').length === 1);
    expect(text()).toContain('Last problem: No connection to the server.');
    expect(text()).toContain('Deleted from this device after');
    await click(offline);
    await click(button('Send now'));
    await waitFor(() => queueItems('synced').length === 1);
    expect(text()).toContain('Sent 1, not sent 0.');
  }, 30000);

  it('shows the uncertainty reasons of synthetic sample text', async () => {
    await render();
    await waitFor(() => button('Start record'));
    const sample = [...container.querySelectorAll('input[type="checkbox"]')].find((el) => el.parentElement.textContent.includes('synthetic sample text'));
    await click(sample);
    await startRecord();
    expect(text()).toContain('Letters that look like digits');
    expect(text()).toContain('Indian-script digits were changed to 0-9.');
    expect(text()).toContain('Does not look like a 10-digit mobile number.');
    expect(text()).toContain('Suggested by the recogniser (confidence 55%)');
    // The least certain field comes first.
    const first = container.querySelector('.hci-fields > li');
    expect(first.className).toContain('hci-field--high_uncertainty');
    expect(byId('hci-field-pinCode').value).toBe('110001');
  }, 30000);

  it('warns about identity numbers and does not let staff check them', async () => {
    await render();
    await startRecord();
    await typeInto(byId('hci-field-address'), 'Card 1234 5678 9012');
    const alert = container.querySelector('#hci-field-address-identity');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(byId('hci-field-address').getAttribute('aria-invalid')).toBe('true');
    await click(byId('hci-field-address-save'));
    expect(byId('hci-field-address-verify').disabled).toBe(true);
  }, 30000);

  it('a failing recogniser leaves the record open for typing', async () => {
    const recogniser = { engine: { name: 'broken', version: '0' }, recognise: async () => { throw new Error('model missing'); } };
    await render({ recogniser });
    await startRecord();
    expect(text()).toContain('The recogniser output could not be used.');
    expect(text()).toContain('Typed by staff');
  }, 30000);

  it('switches the page language', async () => {
    await render();
    await waitFor(() => button('Start record'));
    await choose(byId('hci-language'), 'hi');
    expect(container.querySelector('h1').textContent).toBe(intakeText('hi', 'title'));
    expect(text()).toContain(intakeText('hi', 'disclaimer'));
    await choose(byId('hci-language'), 'ta');
    expect(container.querySelector('h1').textContent).toBe(intakeText('ta', 'title'));
  }, 30000);

  it('refuses to complete records without Web Crypto and stores nothing', async () => {
    await render({ cryptoImpl: null });
    await waitFor(() => text().includes('Secure storage is not available'));
    expect(button('Start record').disabled).toBe(true);
    expect(idb.databases.size).toBe(0);
  }, 30000);
});

describe('live mode (staff sign-in configured)', () => {
  it('sends to the API, and keeps working from the cached role when the server is unreachable', async () => {
    const store = createMemoryIntakeStore();
    let down = false;
    vi.stubGlobal('fetch', liveBridge({ store, isDown: () => down }));
    signIn('tok-staff-a', 'user_page_staff_a');
    await render();
    await startRecord();
    expect(text()).toContain('Counter step');
    expect(text()).not.toContain('Demo mode');
    await fillAndCheckEveryField();
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('synced').length === 1);
    const [saved] = await store.listRecords();
    expect(saved.values.applicantName).toBe(SAMPLE_VALUES.applicantName);
    expect(saved.submittedByRef).toBe(pseudonymousActorRef('user_page_staff_a', SALT));
    expect(JSON.stringify(saved)).not.toContain('user_page_staff_a');
    expect(fetch.mock.calls.some(([, init]) => init.headers.Authorization === 'Bearer tok-staff-a')).toBe(true);

    // Reload while the server cannot be reached: the cached role lets the counter keep working.
    await act(async () => root.unmount());
    root = createRoot(container);
    down = true;
    await render();
    await startRecord();
    await fillAndCheckEveryField();
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('failed').length === 1);
    expect(idb.rows(INTAKE_DB_NAME, 'items').filter((r) => r.sealed).length).toBe(1);
    down = false;
    await click(button('Send now'));
    await waitFor(() => queueItems('synced').length === 2);
    expect(await store.listRecords()).toHaveLength(2);
  }, 60000);

  it('a refusal the server will not change goes to a person, who can delete it', async () => {
    const store = createMemoryIntakeStore();
    const override = (req) => (req.method === 'POST' ? { status: 400, body: { ok: false, code: 'not_verified', errors: ['address'] } } : null);
    vi.stubGlobal('fetch', liveBridge({ store, override }));
    signIn('tok-staff-a', 'user_page_staff_a');
    await render();
    await startRecord();
    await fillAndCheckEveryField();
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('needs_attention').length === 1);
    expect(text()).toContain('The server found fields that were not checked.');
    expect(text()).toContain('Sending again will not help.');
    await click(button('Delete from device'));
    await waitFor(() => queueItems().length === 0);
  }, 60000);

  it('locks the queue on sign-out and deletes device data when nothing is unsent', async () => {
    const store = createMemoryIntakeStore();
    vi.stubGlobal('fetch', liveBridge({ store }));
    signIn('tok-staff-a', 'user_page_staff_a');
    await render();
    await waitFor(() => button('Start record'));
    expect(idb.databases.has(INTAKE_DB_NAME)).toBe(true);
    signIn(null, null);
    await render();
    await waitFor(() => text().includes('You signed out, so the queue was locked.'));
    await waitFor(() => !idb.databases.has(INTAKE_DB_NAME));
    expect(button('Start record')).toBeUndefined();
  }, 60000);

  it('another account cannot use unsent records left on the device; a supervisor can delete them', async () => {
    const store = createMemoryIntakeStore();
    let down = false;
    vi.stubGlobal('fetch', liveBridge({ store, isDown: () => down }));
    signIn('tok-staff-a', 'user_page_staff_a');
    await render();
    await startRecord();
    down = true;
    await fillAndCheckEveryField();
    await click(byId('hci-complete'));
    await waitFor(() => queueItems('failed').length === 1);
    down = false;

    signIn('tok-staff-b', 'user_page_staff_b');
    await render();
    await waitFor(() => text().includes('This device holds 1 unsent record(s) from another staff account.'));
    expect(button("Delete the other account's records from this device")).toBeUndefined();

    signIn('tok-super-b', 'user_page_super_b');
    await render();
    const wipe = await waitFor(() => button("Delete the other account's records from this device"));
    await click(wipe);
    await waitFor(() => button('Start record'));
    expect(text()).toContain('Intake data on this device was deleted.');
    expect(await store.listRecords()).toEqual([]);
  }, 60000);
});
