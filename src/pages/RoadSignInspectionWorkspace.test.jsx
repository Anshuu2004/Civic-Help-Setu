// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import RoadSignInspectionWorkspace from './RoadSignInspectionWorkspace.jsx';
import { InspectionClientError, createApiInspectionClient } from '../services/roadSignInspectionClient.js';
import { MemoryRoadSignInspectionStore } from '../services/roadSignInspectionMemoryStore.js';
import { createRoadSignInspectionHandler } from '../../api/_lib/handlers/road-sign-inspections.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SEGMENT = 'seg-ka-blr-nh44-01';
const SCHOOL_SIGN = 'RS-KA-BLR-NH44-KM14-02';

let root;
let host;

async function flush(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(props) {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<RoadSignInspectionWorkspace {...props} />));
  await flush();
}

const within = (selector) => host.querySelector(selector);
const all = (scope, selector) => [...(scope || host).querySelectorAll(selector)];
/** The control inside the label whose own text (before the control) is exactly `text`. */
function control(scope, text) {
  const label = all(scope, 'label').find((node) => node.firstChild && node.firstChild.textContent.trim() === text);
  if (!label) throw new Error(`no label "${text}"`);
  return label.querySelector('input, select, textarea');
}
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
  await flush(2);
}
async function click(node) {
  await act(async () => node.click());
  await flush();
}
const status = () => within('.rsi-announcer').textContent;

async function recordDamagedSchoolSign() {
  const form = within('#rsi-form');
  await setValue(control(form, 'Road'), SEGMENT);
  await setValue(control(form, 'Sign'), SCHOOL_SIGN);
  const damaged = all(form, 'input[type="radio"]').find((r) => r.value === 'damaged');
  await click(damaged);
  await setValue(control(form, 'Damage'), 'bent');
  await click(button(form, 'Send for review'));
}

function createRes() {
  return {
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
}

/** fetch() that calls the real API handler in-process. */
function handlerFetch(handler, currentUser) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const target = new URL(url, 'http://localhost');
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ method: init.method || 'GET', path: target.pathname, headers });
    const res = createRes();
    await handler({ method: init.method || 'GET', url: `${target.pathname}${target.search}`, headers: { ...headers, 'x-test-user': currentUser() }, body: init.body, query: {} }, res);
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.body };
  };
  return { fetchImpl, calls };
}

const USERS = {
  inspector: { actorId: 'user_2PageInspector', role: 'inspector', jurisdiction: 'IN-KA' },
  supervisor: { actorId: 'user_2PageSupervisor', role: 'supervisor', jurisdiction: 'IN-KA' },
  citizen: { actorId: 'user_2PageCitizen', role: 'citizen', jurisdiction: 'IN-KA' },
};

function liveSetup(userKey) {
  let current = userKey;
  const store = new MemoryRoadSignInspectionStore();
  const handler = createRoadSignInspectionHandler({
    verifyActor: async (req) => {
      const user = USERS[req.headers['x-test-user']];
      return req.headers.authorization && user ? { ok: true, ...user } : { ok: false, status: 401, code: 'unauthenticated' };
    },
    getStore: async () => store,
    rateLimiter: { take: () => ({ allowed: true }) },
    writeLimiter: { take: () => ({ allowed: true }) },
    actorSalt: 'page-test',
  });
  const { fetchImpl, calls } = handlerFetch(handler, () => current);
  return { store, calls, fetchImpl, setUser: (key) => (current = key) };
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

describe('RoadSignInspectionWorkspace', () => {
  it('offers demo mode when the service is unreachable, then runs record, review and task in the demo', async () => {
    const unreachable = {
      mode: 'live',
      hasToken: true,
      health: async () => {
        throw new InspectionClientError('network_unavailable', 0);
      },
    };
    await render({ apiClient: unreachable });
    expect(within('[role="alert"]').textContent).toContain('could not be reached');
    await click(button(host, 'Use demo mode'));

    expect(host.textContent).toContain('Demo mode.');
    expect(host.textContent).toContain('Working as inspector for IN-KA.');
    expect(all(host, 'nav[aria-label="Sections"] a')).toHaveLength(6);

    // A missing sign choice is reported on the field.
    const form = within('#rsi-form');
    await click(button(form, 'Send for review'));
    expect(form.textContent).toContain('Please correct the fields marked below.');
    expect(control(form, 'Sign').getAttribute('aria-invalid')).toBe('true');

    await recordDamagedSchoolSign();
    expect(status()).toMatch(/Report rsi-[0-9a-f]+ was sent for review\./);

    // The author cannot approve.
    const queue = within('#rsi-queue');
    expect(queue.textContent).toContain(`School ahead sign ${SCHOOL_SIGN}`);
    expect(button(queue, 'Approve').disabled).toBe(true);
    expect(queue.textContent).toContain('Only a supervisor can approve or reject');

    // A supervisor in the same area approves with a reason; a task is created.
    await setValue(within('#rsi-demo-actor'), 'supervisor_ka');
    expect(host.textContent).toContain('Working as supervisor for IN-KA.');
    const queue2 = within('#rsi-queue');
    await click(button(queue2, 'Approve'));
    expect(queue2.textContent).toContain('This field is required.');
    await setValue(control(queue2, 'Reason (required, at least 5 characters)'), 'Bent sign in a school zone');
    await click(button(queue2, 'Approve'));
    expect(status()).toMatch(/Approved\. Inspection task insp-[0-9a-f]+ was created\./);
    expect(within('#rsi-tasks').textContent).toMatch(/Task insp-/);
    expect(within('#rsi-tasks').textContent).toContain('Inspection request only');

    // A supervisor from another state sees nothing from Karnataka.
    await setValue(within('#rsi-demo-actor'), 'supervisor_mh');
    expect(within('#rsi-tasks').textContent).toContain('No tasks.');
  });

  it('switches language and keeps the lang attribute in step', async () => {
    await render({ apiClient: { mode: 'live', hasToken: false, health: async () => ({ status: 'healthy' }) } });
    expect(host.textContent).toContain('Sign in with an inspector or supervisor account');
    await setValue(within('#rsi-language'), 'hi');
    expect(within('h1').textContent).toBe('सड़क संकेत निरीक्षण');
    expect(within('.rsi-page').getAttribute('lang')).toBe('hi');
    await setValue(within('#rsi-language'), 'ta');
    expect(within('.rsi-page').getAttribute('lang')).toBe('ta');
  });

  it('tells a signed-in person without a road-sign role that access is refused', async () => {
    const live = liveSetup('citizen');
    await render({ apiClient: createApiInspectionClient({ getToken: async () => 'test-session-token', fetchImpl: live.fetchImpl }) });
    expect(host.textContent).toContain('does not have an inspector or supervisor role');
    expect(within('#rsi-form')).toBeNull();
  });

  it('works against the real API handler with a session token and the CSRF header', async () => {
    document.cookie = 'csrf_token=page-test-csrf-token';
    const live = liveSetup('inspector');
    const client = createApiInspectionClient({ getToken: async () => 'test-session-token', fetchImpl: live.fetchImpl });
    await render({ apiClient: client });

    expect(host.textContent).toContain('Live service with temporary storage.');
    expect(host.textContent).toContain('The sign inventory is synthetic demo data');
    expect(host.textContent).toContain('Working as inspector for IN-KA.');

    await recordDamagedSchoolSign();
    expect(status()).toMatch(/was sent for review/);
    const post = live.calls.find((c) => c.method === 'POST' && c.path === '/api/road-sign-inspections/reports');
    expect(post.headers.authorization).toBe('Bearer test-session-token');
    expect(post.headers['x-csrf-token']).toBe('page-test-csrf-token');
    const stored = (await live.store.list('reports')).items;
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain('user_2Page');

    // The supervisor reviews in a fresh session.
    act(() => root.unmount());
    host.remove();
    live.setUser('supervisor');
    await render({ apiClient: createApiInspectionClient({ getToken: async () => 'test-session-token', fetchImpl: live.fetchImpl }) });
    const queue = within('#rsi-queue');
    await setValue(control(queue, 'Reason (required, at least 5 characters)'), 'Agree with the inspector');
    await click(button(queue, 'Approve'));
    expect(status()).toMatch(/Inspection task insp-[0-9a-f]+ was created/);
    expect((await live.store.list('tasks')).items).toHaveLength(1);
  });
});
