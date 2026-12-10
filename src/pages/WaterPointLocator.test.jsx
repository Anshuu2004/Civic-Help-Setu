// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import WaterPointLocator from './WaterPointLocator.jsx';
import { createWaterPointLocatorHandler } from '../../api/_lib/handlers/water-point-locator.js';
import { InMemoryWaterPointStore } from '../../api/_lib/waterPointLocatorStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

let authValue = null;
vi.mock('../context/AuthContext', () => ({
  useOptionalAuth: () => authValue,
  useAuth: () => authValue,
}));

let container;
let root;
let store;
let handler;
let calls;

// A fetch that runs the real API handler, so the page and the API are tested together.
const makeFetch = () => async (url, init = {}) => {
  calls.push({ url, method: init.method || 'GET' });
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader() {},
      status(c) { this.statusCode = c; return this; },
      json(payload) { resolve({ ok: this.statusCode < 400, status: this.statusCode, json: async () => payload }); return this; },
    };
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    Promise.resolve(handler({ method: init.method || 'GET', url, body: init.body, headers }, res)).catch(reject);
  });
};

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};
const render = async (props = {}) => {
  await act(async () => {
    root.render(<WaterPointLocator fetchImpl={makeFetch()} {...props} />);
  });
  await flush();
};
const byText = (tag, text) => Array.from(container.querySelectorAll(tag)).find((n) => n.textContent.includes(text));
const type = async (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const submit = async (form, submitter) => {
  await act(async () => {
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }));
  });
  await flush();
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  authValue = { user: { id: 'cit-ui', role: 'citizen' }, isClerkConfigured: false, getSessionToken: null };
  store = new InMemoryWaterPointStore();
  calls = [];
  handler = createWaterPointLocatorHandler({
    getStore: async () => store,
    now: () => new Date().toISOString(),
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    writeLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('WaterPointLocator (#2839)', () => {
  it('shows a loading state first, then the list, the map pins and the detail panel', async () => {
    await act(async () => {
      root.render(<WaterPointLocator fetchImpl={makeFetch()} />);
    });
    expect(container.textContent).toContain('Loading water points');
    await flush();
    expect(container.querySelectorAll('.wpl-row')).toHaveLength(6);
    expect(container.querySelectorAll('.wpl-pin')).toHaveLength(6);
    expect(container.querySelector('h1').textContent).toMatch(/Drinking-water points/);
    const detail = container.querySelector('.wpl-detail');
    expect(detail.textContent).toContain('Official source');
    expect(detail.textContent).toContain('Last verified');
    expect(detail.textContent).toContain('Change history (1)');
    expect(container.textContent).toContain('synthetic');
  });

  it('selects a point from its map pin with the keyboard-reachable button', async () => {
    await render();
    const pin = Array.from(container.querySelectorAll('.wpl-pin')).find((b) => b.getAttribute('aria-label').includes('Demo Dispensary'));
    expect(pin.getAttribute('aria-label')).toMatch(/Sample Tap at Demo Dispensary/);
    await act(async () => pin.click());
    expect(container.querySelector('#wpl-detail-title').textContent).toBe('Sample Tap at Demo Dispensary');
    expect(pin.getAttribute('aria-pressed')).toBe('true');
  });

  it('filters by ward and search text and shows the empty state with a way out', async () => {
    await render();
    const ward = container.querySelector('select');
    await type(ward, 'Ward 9 (demo)');
    await flush();
    expect(container.querySelectorAll('.wpl-row')).toHaveLength(1);
    await type(ward, '');
    await type(container.querySelector('input[type="search"]'), 'zzzz-nothing');
    await flush();
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    await flush();
    expect(container.textContent).toContain('No water points match these filters');
    expect(container.querySelectorAll('.wpl-row')).toHaveLength(0);
  });

  it('shows an error with Retry, and recovers when the server comes back', async () => {
    let fail = true;
    const flaky = async (url, init) => {
      if (fail) throw new TypeError('network down');
      return makeFetch()(url, init);
    };
    await act(async () => root.render(<WaterPointLocator fetchImpl={flaky} />));
    await flush();
    const alert = container.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Could not reach the server');
    fail = false;
    await act(async () => byText('button', 'Retry').click());
    await flush();
    expect(container.querySelectorAll('.wpl-row')).toHaveLength(6);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the server message when the API answers with an error', async () => {
    const down = async () => ({ ok: false, status: 503, json: async () => ({ error: 'The water point register is unavailable. Try again later.' }) });
    await act(async () => root.render(<WaterPointLocator fetchImpl={down} />));
    await flush();
    expect(container.querySelector('[role="alert"]').textContent).toContain('register is unavailable');
  });

  it('sends a report that stays pending, and refuses a repeat with a clear message', async () => {
    await render();
    const form = container.querySelector('form[aria-label="Report the status of this point"]');
    await submit(form);
    expect(container.querySelector('.wpl-notice').textContent).toContain('waiting for a moderator');
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/reports'))).toBe(true);
    expect(container.querySelector('.wpl-detail').textContent).toContain('1 report(s) awaiting review');
    await submit(container.querySelector('form[aria-label="Report the status of this point"]'));
    expect(container.querySelector('.wpl-notice').textContent).toContain('already reported');
    expect(container.querySelector('.wpl-notice-error')).not.toBeNull();
  });

  it('disables forms and says why for a signed-out visitor', async () => {
    authValue = null;
    await render();
    expect(container.textContent).toContain('Sign in to send a report');
    expect(container.querySelector('form[aria-label="Suggest a water point"] button[type="submit"]').disabled).toBe(true);
    expect(container.querySelector('form[aria-label="Report the status of this point"] button[type="submit"]').disabled).toBe(true);
    expect(container.querySelector('.wpl-mod')).toBeNull();
  });

  it('submits a suggestion, shows field errors for bad input and names the match for a duplicate', async () => {
    await render();
    const form = () => container.querySelector('form[aria-label="Suggest a water point"]');
    const fill = async (values) => {
      for (const [name, v] of Object.entries(values)) await type(form().querySelector(`[name="${name}"]`), v);
    };
    await fill({ name: 'Test Tap by Demo Temple', ward: 'Ward 4 (demo)', lat: '99', lng: '81.0' });
    await submit(form());
    expect(container.querySelector('.wpl-notice').textContent).toContain('Latitude must be a number between -90 and 90');
    await fill({ lat: '26.9' });
    await submit(form());
    expect(container.querySelector('.wpl-notice').textContent).toContain('A moderator will check');
    expect(form().querySelector('[name="name"]').value).toBe('');
    await fill({ name: 'Sample Tap near Demo Park', ward: 'Ward 4 (demo)', lat: '26.8467', lng: '80.9462' });
    await submit(form());
    expect(container.querySelector('.wpl-notice').textContent).toContain('Matching point: Sample Tap near Demo Park');
    expect(container.querySelectorAll('.wpl-row')).toHaveLength(6); // pending suggestion is not public
  });

  it('gives a moderator the queue, confirm and correct controls and refuses without a reason', async () => {
    authValue = { user: { id: 'mod-ui', role: 'admin' }, isClerkConfigured: false, getSessionToken: null };
    // one pending report and one pending suggestion
    const citizenFetch = makeFetch();
    await citizenFetch('/api/water-point-locator/points/wp-seed-002/reports', { method: 'POST', body: JSON.stringify({ status: 'broken', note: 'No button response' }), headers: { 'x-user-role': 'citizen', 'x-user-id': 'c-a' } });
    await render();
    expect(container.querySelector('.wpl-queue').textContent).toContain('No button response');
    // approve the report from the queue
    const qForm = container.querySelector('.wpl-queue form');
    await submit(qForm, byText('button', 'Approve'));
    expect(container.querySelector('.wpl-queue').textContent).toContain('Nothing is waiting for review');
    // confirm the selected point
    const mod = container.querySelector('form[aria-label="Moderator correction"]');
    await type(mod.querySelector('[name="reason"]'), 'checked on site today');
    await act(async () => byText('button', 'Confirm as verified today').click());
    await flush();
    expect(container.querySelector('.wpl-notice').textContent).toContain('Point confirmed');
    expect(container.querySelector('.wpl-detail').textContent).toContain('Change history (2)');
    // correct with a source and see the change recorded
    await type(container.querySelector('form[aria-label="Moderator correction"] [name="accessibilityNotes"]'), 'Ramp and handrail added.');
    await type(container.querySelector('form[aria-label="Moderator correction"] [name="reason"]'), 'ramp added last week');
    await submit(container.querySelector('form[aria-label="Moderator correction"]'));
    expect(container.querySelector('.wpl-notice').textContent).toContain('Correction saved');
    expect(container.querySelector('.wpl-detail').textContent).toContain('Ramp and handrail added.');
    expect(container.querySelector('.wpl-history').textContent).toContain('changed: accessibilityNotes');
    // a too-short reason is refused by the server with a field message
    await type(container.querySelector('form[aria-label="Moderator correction"] [name="reason"]'), 'short');
    await submit(container.querySelector('form[aria-label="Moderator correction"]'));
    expect(container.querySelector('.wpl-notice-error').textContent).toContain('Reason must be at least 10 characters');
  });

  it('does not render moderator controls for a citizen even if the API would refuse them', async () => {
    await render();
    expect(container.querySelector('.wpl-queue')).toBeNull();
    expect(container.querySelector('form[aria-label="Moderator correction"]')).toBeNull();
    expect(calls.some((c) => c.url.includes('moderation'))).toBe(false);
  });

  it('labels every form control', async () => {
    await render();
    const unlabeled = Array.from(container.querySelectorAll('input, select, textarea')).filter(
      (el) => el.type !== 'hidden' && !el.closest('label') && !el.getAttribute('aria-label')
    );
    expect(unlabeled).toHaveLength(0);
  });
});
