// @vitest-environment jsdom
/**
 * Page test for tree health reporting (#2747). fetch is routed into the real API handler with the
 * in-memory store and a fake sign-in check, so the page and the server are tested together.
 * All accounts and reports are synthetic.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import TreeHealthReportingWorkspace from './TreeHealthReportingWorkspace.jsx';
import { createTreeHealthReportsHandler } from '../../api/_lib/handlers/tree-health-reports.js';
import { InMemoryTreeHealthStore } from '../../api/_lib/treeHealthReportStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';
import { treeReportCatalog } from '../data/treeHealthReportingMessages.js';

const mockAuth = { user: null, getSessionToken: null };
vi.mock('../context/AuthContext', () => ({ useOptionalAuth: () => mockAuth }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACCOUNTS = {
  'tok-citizen': { actorId: 'user_page_citizen', role: 'citizen' },
  'tok-arb-blr': { actorId: 'user_page_arb', role: 'admin', treeRole: 'arborist', jurisdictionId: 'blr' },
  'tok-sup-blr': { actorId: 'user_page_sup', role: 'admin', treeRole: 'supervisor', jurisdictionId: 'blr' },
};

let store;
let handler;
let failNetwork;
let root;
let host;

function signIn(token, role) {
  mockAuth.user = token ? { id: `page-${token}`, role } : null;
  mockAuth.getSessionToken = token ? async () => token : null;
}

async function fakeFetch(url, init = {}) {
  if (failNetwork) throw new TypeError('Failed to fetch');
  const res = {
    statusCode: 200, headers: {}, payload: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.payload = body; return this; },
  };
  const headers = {};
  for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = v;
  await handler({ method: init.method || 'GET', url, headers, body: init.body ? JSON.parse(init.body) : undefined }, res);
  return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.payload };
}

const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
};

const render = async () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<MemoryRouter><TreeHealthReportingWorkspace /></MemoryRouter>));
  await settle();
};

const labelled = (text, selector = 'select') => {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith(text));
  return label ? label.querySelector(selector) : null;
};
const choose = (select, value) => act(() => {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
});
const click = (el) => act(() => { el.click(); });
const tab = (name) => [...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent === name);
const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name);

async function fillAndSendReport() {
  click(host.querySelector('input[name="tree-issue"][value="hanging_branch"]'));
  click(host.querySelector('input[name="tree-exposure"][value="road"]'));
  choose(labelled('Tree code'), 'BLR-TREE-0006');
  click(labelled('Touching or near power lines', 'input'));
  click(labelled('I am at a safe distance', 'input'));
  click(host.querySelector('form button[type="submit"]'));
  await settle();
}

beforeEach(() => {
  store = new InMemoryTreeHealthStore();
  failNetwork = false;
  handler = createTreeHealthReportsHandler({
    getStore: async () => store,
    now: () => Date.parse('2026-12-09T08:00:00Z'),
    rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    submitLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
    idSalt: 'page-test-salt',
    verifyActor: async (req) => {
      const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
      return ACCOUNTS[token] ? { ok: true, ...ACCOUNTS[token] } : { ok: false, status: 401, error: 'Sign in to continue.' };
    },
  });
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  signIn(null);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('TreeHealthReportingWorkspace (#2747)', () => {
  it('shows the safety notes, the demo-storage warning and the register, and asks guests to sign in', async () => {
    await render();
    const text = host.textContent;
    expect(host.querySelector('h1').textContent).toContain('Report a damaged tree');
    expect(text).toContain('call 112 first');
    expect(text).toContain('No tree is removed because of a report');
    expect(text).toContain('Demo storage');
    expect([...labelled('Tree code').options].map((o) => o.value)).toContain('BLR-TREE-0006');
    expect(host.querySelector('form button[type="submit"]').disabled).toBe(true);
    expect(host.querySelector('#tree-report-signin').textContent).toContain('Sign in to send a report');
    expect(host.querySelector('[role="tablist"]').textContent).not.toContain('Arborist dashboard');
  });

  it('lists every missing answer in an error summary and does not send anything', async () => {
    signIn('tok-citizen', 'citizen');
    await render();
    click(host.querySelector('form button[type="submit"]'));
    await settle(1);
    const summary = host.querySelector('[role="alert"]');
    expect(summary.textContent).toContain('Choose the problem you saw.');
    expect(summary.textContent).toContain('Choose where the tree is.');
    expect(summary.textContent).toContain('Add a location, or pick a registered tree code.');
    expect(summary.textContent).toContain('Confirm the safety and privacy statement.');
    expect(host.querySelector('input[name="tree-issue"]').getAttribute('aria-invalid')).toBe('true');
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('sends a report, shows the result and the update in My reports and the public list', async () => {
    signIn('tok-citizen', 'citizen');
    await render();
    await fillAndSendReport();
    expect(host.querySelector('#tree-report-done').textContent).toContain('Your report was received');
    expect(host.textContent).toContain('Reported, waiting for an arborist');
    expect(host.querySelector('#tree-report-done').parentElement.textContent).toContain('Priority');
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post[1].headers.Authorization).toBe('Bearer tok-citizen');
    expect(JSON.parse(post[1].body)).toMatchObject({ jurisdictionId: 'blr', treeCode: 'BLR-TREE-0006', declaredIssue: 'hanging_branch', exposure: 'road', safetyAcknowledged: true });

    click(tab('My reports'));
    await settle();
    expect(host.textContent).toContain('Report received.');
    expect(host.textContent).toContain('Tree BLR-TREE-0006');

    signIn(null);
    click(tab('Reported trees'));
    await settle();
    expect(host.textContent).toContain('Hanging or broken branch');
    expect(host.textContent).toContain('Not yet checked by an arborist');
    expect(host.textContent).toContain('Locations are rounded');
    expect(host.querySelector('a[href^="https://www.openstreetmap.org/"]')).not.toBeNull();
  });

  it('switches to Hindi, and shows English for languages without tree text', async () => {
    await render();
    choose(labelled('Language'), 'hi');
    expect(host.querySelector('h1').textContent).toContain('क्षतिग्रस्त पेड़ की सूचना दें');
    expect(host.querySelector('section').getAttribute('lang')).toBe('hi');
    expect(host.textContent).toContain('112');
    choose(labelled('भाषा'), 'ta');
    expect(host.querySelector('h1').textContent).toContain('Report a damaged tree');
    expect(host.querySelector('section').getAttribute('lang')).toBe('en');
    expect(treeReportCatalog.missingKeys('hi')).toEqual([]);
  });

  it('lets an arborist claim and confirm a case, and refuses a note with a phone number', async () => {
    signIn('tok-citizen', 'citizen');
    await render();
    await fillAndSendReport();
    act(() => root.unmount());
    host.remove();

    signIn('tok-arb-blr', 'admin');
    await render();
    click(tab('Arborist dashboard'));
    await settle();
    expect(host.textContent).toContain('Your role: Arborist');
    const caseButton = [...host.querySelectorAll('ul button')].find((b) => b.textContent.includes('BLR-TREE-0006'));
    click(caseButton);
    await settle();
    expect(host.querySelector('#tree-case-detail-heading')).not.toBeNull();
    expect(host.textContent).toContain('Rule factors');
    click(button('Start review'));
    await settle();
    expect(host.textContent).toContain('Being reviewed by an arborist');

    const note = labelled('Note', 'textarea');
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(note, 'call 9876543210 for access');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(button('Save decision'));
    await settle();
    expect(host.querySelector('[role="alert"]').textContent).toContain('phone numbers');
    expect(host.textContent).toContain('Being reviewed by an arborist');

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(note, 'Branch hangs over the bus lane');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(button('Save decision'));
    await settle();
    expect(host.textContent).toContain('Saved.');
    expect(host.textContent).toContain('Confirmed, field inspection needed');
    expect(host.textContent).toContain('Plan field visit');
    expect(host.textContent).not.toContain('Record a weather alert');
  });

  it('tells a signed-in account without tree access that the dashboard is not for it', async () => {
    ACCOUNTS['tok-admin-plain'] = { actorId: 'user_page_plain', role: 'citizen' };
    signIn('tok-admin-plain', 'admin');
    await render();
    click(tab('Arborist dashboard'));
    await settle();
    expect(host.textContent).toContain('Your account does not have access');
    delete ACCOUNTS['tok-admin-plain'];
  });

  it('shows the weather alert form to supervisors only, and an error state with retry when offline', async () => {
    signIn('tok-sup-blr', 'admin');
    await render();
    click(tab('Arborist dashboard'));
    await settle();
    expect(host.textContent).toContain('Record a weather alert');

    failNetwork = true;
    click(tab('Reported trees'));
    await settle();
    expect(host.textContent).toContain('No connection');
    failNetwork = false;
    click(button('Try again'));
    await settle();
    expect(host.textContent).toContain('No open tree reports in this city.');
  });
});
