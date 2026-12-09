// @vitest-environment jsdom
/**
 * Page tests for the flood-depth reporting workflow (#2748). The page talks to the real
 * API handler through the real browser client; only sign-in is faked and storage is
 * the in-memory store. All data is synthetic.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FloodDepthReportingWorkspace from './FloodDepthReportingWorkspace.jsx';
import { createFloodDepthReportsClient } from '../services/floodDepthReportsApi.js';
import { createFloodDepthReportsHandler } from '../../api/_lib/handlers/flood-depth-reports.js';
import { InMemoryFloodDepthStore } from '../../api/_lib/floodDepthReportStore.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

const auth = vi.hoisted(() => ({ value: { user: null, getSessionToken: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.value }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TOKENS = {
  'resident-token': { actorId: 'user_resident', role: 'citizen', jurisdiction: '' },
  'emergency-token': { actorId: 'user_emergency', role: 'emergency_officer', jurisdiction: 'demo-city-north' },
};

function signIn(token) {
  auth.value = token
    ? { user: { id: token, role: 'citizen' }, getSessionToken: async () => token }
    : { user: null, getSessionToken: null };
}

function createServer() {
  const store = new InMemoryFloodDepthStore();
  const handler = createFloodDepthReportsHandler({
    getStore: async () => store,
    rateLimiter: createRateLimiter({ limit: 10000, windowMs: 60000 }),
    reportLimiter: createRateLimiter({ limit: 10000, windowMs: 60000 }),
    verifyActor: async (req) => {
      const header = req.headers.authorization || '';
      const user = TOKENS[header.replace('Bearer ', '')];
      return user ? { ok: true, ...user } : { ok: false, status: 401, error: 'unauthenticated' };
    },
  });
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {} });
    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) {
        this.headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(b) {
        this.body = b;
        return this;
      },
    };
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    await handler({ method: init.method || 'GET', url, headers, body: init.body ? JSON.parse(init.body) : undefined }, res);
    return { ok: res.statusCode < 300, status: res.statusCode, json: async () => res.body };
  };
  const client = createFloodDepthReportsClient({ fetchImpl, getToken: () => auth.value.getSessionToken?.() });
  return { store, client, calls, fetchImpl };
}

let root;
let host;
const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};
async function render(client) {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<FloodDepthReportingWorkspace client={client} />));
  await flush();
}
const all = (sel) => [...host.querySelectorAll(sel)];
const byText = (sel, text) => all(sel).find((n) => n.textContent.trim() === text);
function field(labelText) {
  const label = all('label').find((l) => l.textContent.trim() === labelText);
  if (!label) throw new Error(`no label "${labelText}"`);
  return host.querySelector(`#${CSS.escape(label.htmlFor)}`);
}
async function setValue(el, value) {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function click(el) {
  await act(async () => el.click());
  await flush();
}

describe('FloodDepthReportingWorkspace (#2748)', () => {
  let server;
  beforeEach(() => {
    server = createServer();
    signIn(null);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('renders the safety notice, the demo-storage note, accessible tabs and a fully labelled form', async () => {
    await render(server.client);
    expect(host.querySelector('h1').textContent).toBe('Flood depth reports and advisories');
    expect(host.textContent).toContain('This page never gives evacuation orders');
    expect(host.textContent).toContain('Demo storage: the server keeps reports in memory');
    const tabs = all('[role="tab"]');
    expect(tabs.map((t) => t.textContent)).toEqual(['Report flooding', 'Flood dashboard', 'Authority review']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe(tabs[0].id);
    for (const control of all('form select, form input:not([type="radio"]), form textarea')) {
      expect(host.querySelector(`label[for="${control.id}"]`), control.outerHTML).not.toBeNull();
    }
    for (const radio of all('form input[type="radio"]')) expect(radio.closest('label')).not.toBeNull();
    expect(host.textContent).toContain('Sign in to send a report.');
    expect(byText('button', 'Send report').disabled).toBe(true);
  });

  it('lists missing answers in an error summary and marks the fields', async () => {
    signIn('resident-token');
    await render(server.client);
    await click(byText('button', 'Send report'));
    const summary = host.querySelector('[role="alert"]');
    expect(summary.textContent).toContain('Choose an area.');
    expect(summary.textContent).toContain('Choose how deep the water looks.');
    expect(field('Area').getAttribute('aria-invalid')).toBe('true');
    expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('submits a marker reading, shows the receipt and status, and keeps the receipt on this device', async () => {
    signIn('resident-token');
    await render(server.client);
    await setValue(field('Area'), 'demo-ward-01');
    await setValue(field('Reference marker nearby'), 'RS-W01-UNDERPASS');
    expect(field('Which marker did you read?').value).toBe('depth-post');
    await setValue(field('Centimetres of the marker still above the water'), '70');
    await click(byText('button', 'Send report'));
    expect(host.textContent).toContain('Report received');
    const receipt = host.textContent.match(/FDR-[a-f0-9]{20}/)[0];
    expect(host.textContent).toContain('Waiting for approval by an emergency officer');
    expect(host.textContent).toContain('Your reading was used as a depth measurement.');
    expect(JSON.parse(localStorage.getItem('civic.floodDepthReceipts.v1'))[0].id).toBe(receipt);
    const post = server.calls.find((c) => c.method === 'POST');
    expect(post.headers['Idempotency-Key']).toMatch(/^flood-/);
    expect(post.headers.Authorization).toBe('Bearer resident-token');
    await click(all('button').find((b) => b.getAttribute('aria-label') === `Check status ${receipt}`));
    expect(host.querySelector(`[aria-label="Status of report ${receipt}"]`).textContent).toContain('Waiting for approval');
  });

  it('shows the server refusal of personal data next to the landmark field and stores nothing', async () => {
    signIn('resident-token');
    await render(server.client);
    await setValue(field('Area'), 'demo-ward-02');
    await click(all('input[type="radio"]').find((r) => r.value === 'knee'));
    await setValue(field('Nearby landmark (optional)'), 'Call me on 9876543210');
    await click(byText('button', 'Send report'));
    expect(field('Nearby landmark (optional)').getAttribute('aria-invalid')).toBe('true');
    expect(host.textContent).toContain('Remove personal details such as names, phone numbers');
    expect(await server.store.listReports({ sinceMs: 0 })).toEqual([]);
  });

  it('lets an emergency officer approve, then the dashboard shows the published advisory and a notification', async () => {
    signIn('resident-token');
    await server.client.submitReport({
      areaId: 'demo-ward-01',
      siteId: 'RS-W01-UNDERPASS',
      observedAt: new Date(Date.now() - 5 * 60000).toISOString(),
      measurement: { type: 'reference', referenceObjectId: 'depth-post', visibleAboveWaterCm: 70, readingToleranceCm: 5 },
    });
    await render(server.client);
    await click(byText('[role="tab"]', 'Authority review'));
    expect(host.textContent).toContain('Your account does not have a flood duty officer or emergency officer role.');
    act(() => root.unmount());
    host.remove();

    signIn('emergency-token');
    await render(server.client);
    await click(byText('[role="tab"]', 'Authority review'));
    expect(host.textContent).toContain('Needs: emergency officer');
    expect(host.textContent).toContain('Based on a resident reading that an officer must check.');
    await setValue(field('Reason for your decision'), 'Confirmed by patrol');
    await click(byText('button', 'Approve and publish'));
    expect(host.textContent).toContain('Nothing is waiting for review.');
    expect(all('[role="status"]').some((n) => n.textContent === 'Decision saved.')).toBe(true);

    await click(byText('[role="tab"]', 'Flood dashboard'));
    const cardHeading = all('h3').find((h) => h.textContent === 'Demo Ward 1, Riverside');
    const cardEl = cardHeading.closest('article');
    expect(cardEl.textContent).toContain('Flood warning');
    expect(cardEl.textContent).toContain('Depth 35 to 65 cm');
    expect(cardEl.textContent).toContain('Could reach: Possible serious flooding');
    expect(cardEl.textContent).toContain('Marker reading by a resident');
    const alert = cardEl.querySelector('[role="alert"]');
    expect(alert.getAttribute('aria-live')).toBe('assertive');
    expect(alert.textContent).toContain('This service does not give evacuation orders.');
    expect(host.textContent).toContain('Flood warning published for Demo Ward 1, Riverside');
  });

  it('switches the page and the alert text to Hindi', async () => {
    await render(server.client);
    await setValue(field('Language'), 'hi');
    await flush();
    expect(host.querySelector('h1').textContent).toBe('बाढ़ की गहराई की रिपोर्ट और सलाह');
    expect(all('[role="tab"]')[0].textContent).toBe('बाढ़ की रिपोर्ट करें');
    expect(host.querySelector('main').getAttribute('lang')).toBe('hi');
  });

  it('moves between tabs with the arrow keys', async () => {
    await render(server.client);
    const [first] = all('[role="tab"]');
    first.focus();
    await act(async () => first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    await flush();
    const second = all('[role="tab"]')[1];
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(second);
    await act(async () => second.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
    expect(all('[role="tab"]')[2].getAttribute('aria-selected')).toBe('true');
  });

  it('shows an error with Try again when the service cannot be reached, and recovers', async () => {
    let down = true;
    const flaky = createFloodDepthReportsClient({
      fetchImpl: (...args) => (down ? Promise.reject(new TypeError('Failed to fetch')) : server.fetchImpl(...args)),
    });
    await render(flaky);
    expect(host.querySelector('[role="alert"]').textContent).toBe('Could not load flood data. Check your connection and try again.');
    down = false;
    await click(byText('button', 'Try again'));
    expect(field('Area')).not.toBeNull();
  });
});

