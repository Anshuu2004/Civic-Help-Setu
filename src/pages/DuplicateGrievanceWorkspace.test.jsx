// @vitest-environment jsdom
/**
 * Page tests for the complaint and duplicate review workspace (#2753): demo mode for each
 * kind of person, translations, accessibility basics, and live mode against the real API
 * handler behind a fetch stub. All data is SYNTHETIC.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDuplicateGrievancesHandler } from '../../api/_lib/handlers/duplicate-grievances.js';
import { createMemoryDuplicateGrievanceStore } from '../services/duplicateGrievanceMemoryStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

const mocks = vi.hoisted(() => ({ auth: { isClerkConfigured: false, getSessionToken: null, user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import DuplicateGrievanceWorkspace from './DuplicateGrievanceWorkspace.jsx';

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mocks.auth = { isClerkConfigured: false, getSessionToken: null, user: null };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function waitFor(check, label = 'condition') {
  for (let i = 0; i < 80; i += 1) {
    if (check()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 800)}`);
}
const text = () => container.textContent;
const loaded = () => !container.querySelector('[role="status"]')?.textContent.match(/^(Loading|लोड)/);
const render = async (ready = () => loaded() && container.querySelector('h2')) => {
  await act(async () => root.render(<DuplicateGrievanceWorkspace />));
  await waitFor(ready, 'load');
};
const button = (label, scope = container) => {
  const found = [...scope.querySelectorAll('button')].find((b) => b.textContent.includes(label));
  if (!found) throw new Error(`button not found: ${label}`);
  return found;
};
const click = async (el) => { await act(async () => { el.click(); }); await tick(); };
const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const submit = async (form) => { await act(async () => { form.requestSubmit(); }); await tick(); await tick(); };
const switchPerson = async (key) => {
  await setValue(container.querySelector('#dg-demo-person'), key);
  await waitFor(() => loaded() && container.querySelector('h2'), `person ${key}`);
};
const section = (headingId) => container.querySelector(`#${headingId}`).closest('section');

function unlabelledControls() {
  return [...container.querySelectorAll('input, select, textarea')].filter((el) => {
    if (el.type === 'hidden') return false;
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
    if (el.closest('label')) return false;
    return !(el.id && container.querySelector(`label[for="${el.id}"]`));
  });
}

async function fileAsCitizen(fields) {
  const form = section('dg-file-heading').querySelector('form');
  await setValue(form.querySelector('#dg-file-ward'), fields.ward);
  if (fields.assetId) await setValue(form.querySelector('#dg-file-asset'), fields.assetId);
  await setValue(form.querySelector('#dg-file-category'), fields.category);
  await setValue(form.querySelector('#dg-file-text'), fields.text);
  await submit(form);
}

describe('DuplicateGrievanceWorkspace demo mode', () => {
  it('lets a citizen file a complaint, see it, its tracking code and a notification, with labelled controls', async () => {
    await render();
    expect(container.querySelector('h1').textContent).toBe('Complaints and possible duplicates');
    expect(text()).toContain('Demo mode.');
    expect(text()).toContain('never merged');
    expect(unlabelledControls()).toEqual([]);
    await fileAsCitizen({ ward: 'demo-ward-01', assetId: 'SL-DEMO-0102', category: 'streetlight', text: 'The light at the bus stop flickers all night long.' });
    await waitFor(() => text().includes('Complaint received.'), 'filed');
    expect(text()).toMatch(/Your tracking code is DG(-[A-P]{5}){4}/);
    await waitFor(() => section('dg-mine-heading').textContent.includes('The light at the bus stop flickers'), 'listed');
    expect(section('dg-notif-heading').textContent).toContain('We received your complaint');
    expect(unlabelledControls()).toEqual([]);
  });

  it('refuses a phone number with an alert, and switches the citizen text to Hindi', async () => {
    await render();
    await fileAsCitizen({ ward: 'demo-ward-02', category: 'road', text: 'Pothole on river road, call me on 98765 43210' });
    await waitFor(() => container.querySelector('[role="alert"]'), 'alert');
    expect(container.querySelector('[role="alert"]').textContent).toContain('Remove phone numbers');
    await setValue(container.querySelector('#dg-language'), 'hi');
    await waitFor(() => container.querySelector('h1').textContent === 'शिकायतें और संभावित दोहराव', 'hindi');
    expect(container.querySelector('label[for="dg-file-ward"]').textContent).toBe('वार्ड');
    expect(section('dg-notif-heading').textContent).toContain('मिल गई है');
  });

  it('shows a reviewer both complaints, the explanation, the constraints and history, and saves a decision', async () => {
    await render();
    await switchPerson('reviewer_2');
    const queue = section('dg-queue-heading');
    expect(queue.textContent).toContain('Possible duplicates waiting for review (1)');
    expect(queue.textContent).toContain('Both complaints name the same asset.');
    expect(queue.textContent).toContain('Same ward required');
    expect(queue.textContent).toContain('window 168 h');
    expect(queue.textContent).toContain('Call centre (entered by staff)');
    expect(queue.textContent).toContain('Website');
    expect(queue.textContent).toContain('Review history (0)');
    expect(section('dg-confirmed-heading').textContent).toContain('Confirmed links (undo a wrong link) (1)');
    const form = queue.querySelector('form');
    await setValue(form.querySelector('textarea'), 'Same pole at the market gate.');
    await submit(form);
    await waitFor(() => text().includes('Decision saved.'), 'decision');
    await waitFor(() => section('dg-queue-heading').textContent.includes('Possible duplicates waiting for review (0)'), 'queue empty');
    expect(section('dg-confirmed-heading').textContent).toContain('Confirmed links (undo a wrong link) (2)');
    expect(unlabelledControls()).toEqual([]);
  });

  it('lets a linked citizen appeal and a different reviewer resolve it', async () => {
    await render();
    await switchPerson('citizen_b');
    const mine = section('dg-mine-heading');
    expect(mine.textContent).toContain('Linked to another report of the same issue');
    expect(section('dg-notif-heading').textContent).toContain('A reviewer linked your complaint');
    await click(button('Appeal this link', mine));
    const form = mine.querySelector('form');
    await setValue(form.querySelector('textarea'), 'My tap is the one at the other end of the ghat.');
    await submit(form);
    await waitFor(() => text().includes('Appeal sent.'), 'appeal');

    await switchPerson('reviewer_1');
    const appeals = section('dg-appeals-heading');
    expect(appeals.textContent).toContain('Open appeals (1)');
    expect(appeals.textContent).toContain('You confirmed this link, so a different reviewer must resolve the appeal.');

    await switchPerson('reviewer_2');
    const appealForm = section('dg-appeals-heading').querySelector('form');
    await click(appealForm.querySelector('input[value="reversed"]'));
    await setValue(appealForm.querySelector('textarea'), 'Two taps at the ghat; different leaks.');
    await submit(appealForm);
    await waitFor(() => text().includes('Appeal resolved.'), 'resolved');

    await switchPerson('citizen_b');
    await waitFor(() => section('dg-mine-heading').textContent.includes('Appeal accepted: the link was removed.'), 'citizen sees outcome');
    expect(section('dg-notif-heading').textContent).toContain('Your appeal about complaint');
  });

  it('lets intake staff enter a call-centre complaint and shows the duplicate check', async () => {
    await render();
    await switchPerson('intake');
    const form = section('dg-intake-heading').querySelector('form');
    expect(form.querySelector('#dg-intake-channel').value).toBe('call_centre');
    await setValue(form.querySelector('#dg-intake-ward'), 'demo-ward-01');
    await setValue(form.querySelector('#dg-intake-asset'), 'DR-DEMO-0103');
    await setValue(form.querySelector('#dg-intake-category'), 'drainage');
    await setValue(form.querySelector('#dg-intake-text'), 'Caller says the drain in the fish market lane is overflowing onto the road.');
    await submit(form);
    await waitFor(() => text().includes('Duplicate check: checked'), 'intake done');
    expect(text()).toContain('1 possible duplicate(s) sent to review');
    expect(section('dg-complaints-heading').textContent).toContain('Call centre (entered by staff)');
  });

  it('lets the supervisor run retention and read a verified audit chain', async () => {
    await render();
    await switchPerson('supervisor');
    const panel = section('dg-audit-heading');
    expect(panel.textContent).toContain('Audit chain: intact');
    expect(panel.textContent).toContain('Complaint text is removed 365 days after filing');
    await click(button('Run retention now', panel));
    await waitFor(() => text().includes('Text removed from 0 complaint(s)'), 'retention');
    await switchPerson('auditor');
    expect(text()).not.toContain('Run retention now');
    expect(section('dg-audit-heading').textContent).toContain('Audit chain: intact');
  });
});

describe('DuplicateGrievanceWorkspace live mode', () => {
  function stubApi({ token = 'tok-citizen-live', getStore } = {}) {
    const store = createMemoryDuplicateGrievanceStore();
    const roomy = () => createRateLimiter({ limit: 1000, windowMs: 60000 });
    const handler = createDuplicateGrievancesHandler({
      verifyActor: async (req) => (req.headers.authorization === `Bearer ${token}` ? { ok: true, actorId: 'user_live', grievanceRole: 'citizen', jurisdiction: [] } : { ok: false, status: 401, error: 'authentication_required' }),
      getStore: getStore || (async () => store),
      rateLimiter: roomy(), trackLimiter: roomy(), intakeLimiter: roomy(),
      refSalt: 'synthetic-page-test-salt-0001',
    });
    const calls = [];
    const fetchStub = vi.fn(async (url, init = {}) => {
      const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      calls.push({ url, method: init.method || 'GET', headers });
      let status = 200;
      let payload = null;
      const res = {
        setHeader() {},
        status(code) { status = code; return this; },
        json(body) { payload = body; return this; },
      };
      await handler({ method: init.method || 'GET', url, headers, body: init.body }, res);
      return { ok: status >= 200 && status < 300, status, json: async () => payload };
    });
    vi.stubGlobal('fetch', fetchStub);
    return { calls };
  }

  it('sends the session token and CSRF header and saves through the API', async () => {
    document.cookie = 'csrf_token=synthetic-csrf-token';
    const { calls } = stubApi();
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => 'tok-citizen-live', user: { id: 'x' } };
    await render();
    expect(text()).not.toContain('Demo mode.');
    expect(text()).toContain('You are using this page as: Citizen.');
    await fileAsCitizen({ ward: 'demo-ward-03', category: 'garbage', text: 'Garbage has not been collected near the station exit this week.' });
    await waitFor(() => text().includes('Complaint received.'), 'filed');
    const post = calls.find((c) => c.method === 'POST');
    expect(post.url).toBe('/api/duplicate-grievances/complaints');
    expect(post.headers.authorization).toBe('Bearer tok-citizen-live');
    expect(post.headers['x-csrf-token']).toBe('synthetic-csrf-token');
    document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    await waitFor(() => section('dg-mine-heading').textContent.includes('Garbage has not been collected'), 'listed');
  });

  it('explains a missing session and still offers tracking by code', async () => {
    stubApi();
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => null, user: null };
    await render();
    expect(text()).toContain('Sign in to continue.');
    const form = section('dg-track-heading').querySelector('form');
    await setValue(form.querySelector('#dg-track-code'), 'DG-AAAAA-AAAAA-AAAAA-AAAAA');
    await submit(form);
    await waitFor(() => container.querySelector('[role="alert"]')?.textContent.includes('Not found.'), 'not found');
  });

  it('shows an error with a retry when storage is unavailable', async () => {
    stubApi({ getStore: async () => { throw new Error('down'); } });
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => 'tok-citizen-live', user: { id: 'x' } };
    await render(() => container.querySelector('[role="alert"]'));
    expect(container.querySelector('[role="alert"]').textContent).toContain('The complaint service is not available right now.');
    expect(button('Try again')).toBeTruthy();
  });
});
