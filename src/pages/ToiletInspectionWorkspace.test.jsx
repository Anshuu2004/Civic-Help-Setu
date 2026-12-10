// @vitest-environment jsdom
/**
 * Page tests for the toilet inspection workspace (#2746): demo-mode workflow for every
 * role, live-mode API calls (auth and CSRF headers, error states) and the offline queue.
 * All data is SYNTHETIC.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checklistConfig } from '../services/toiletInspectionWorkflow.js';
import { DEFAULT_SCORING } from '../services/toiletInspectionService.js';

const mocks = vi.hoisted(() => ({ auth: { isClerkConfigured: false, getSessionToken: null, user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import ToiletInspectionWorkspace, { OFFLINE_QUEUE_KEY } from './ToiletInspectionWorkspace.jsx';

let container; let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mocks.auth = { isClerkConfigured: false, getSessionToken: null, user: null };
  localStorage.clear();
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
  for (let i = 0; i < 60; i += 1) {
    if (check()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 600)}`);
}
const text = () => container.textContent;
const render = async () => {
  await act(async () => root.render(<ToiletInspectionWorkspace />));
  await waitFor(() => !text().includes('Loading inspections'), 'load');
};
const button = (label) => {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent.includes(label));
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
const radio = (prefix, item, state) => container.querySelector(`input[name="${prefix}-${item}"][value="${state}"]`);
const fillChecklist = async (prefix, states) => {
  for (const [item, state] of Object.entries(states)) await click(radio(prefix, item, state));
};
const switchRole = async (role) => {
  await setValue(container.querySelector('#ti-demo-role'), role);
  await waitFor(() => !text().includes('Loading inspections'), `role ${role}`);
};
const GOOD = { water_availability: 'available', fixtures: 'intact', cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' };

describe('ToiletInspectionWorkspace demo mode', () => {
  it('renders an accessible checklist form with labelled controls and the privacy notice', async () => {
    await render();
    expect(container.querySelector('h1').textContent).toBe('Public toilet inspection and maintenance');
    expect(text()).toContain('no photos are taken or uploaded');
    expect(text()).toContain('Demo mode.');
    const legends = [...container.querySelectorAll('fieldset legend')].map((l) => l.textContent);
    expect(legends).toEqual(['Water availability', 'Broken fixtures', 'Cleanliness', 'Accessibility', 'Lighting']);
    const controls = [...container.querySelectorAll('input, select, textarea')];
    expect(controls.length).toBeGreaterThan(15);
    for (const el of controls) {
      const labelled = el.closest('label') || (el.id && container.querySelector(`label[for="${el.id}"]`));
      expect(labelled, `${el.outerHTML} has no label`).toBeTruthy();
    }
    expect(container.querySelector('input[type="file"]')).toBeNull();
    for (const region of container.querySelectorAll('[role="region"]')) expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('inspector: validates, shows a provisional score, submits and lists the inspection', async () => {
    await render();
    expect(text()).toContain('You have not sent any inspections yet.');
    await click(button('Send for review'));
    expect(text()).toContain('Choose the facility you inspected.');
    await setValue(container.querySelector('#ti-facility'), 'TF-DEMO-A1');
    await fillChecklist('ti-new', { water_availability: 'none', fixtures: 'intact' });
    await click(button('Send for review'));
    expect(text()).toContain('Missing: Cleanliness, Accessibility, Lighting.');
    await fillChecklist('ti-new', { cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' });
    expect(text()).toContain('Needs urgent attention');
    expect(text()).toContain('If confirmed as reported: 1 maintenance ticket(s).');
    await setValue(container.querySelector('#ti-note'), 'Tank empty at time of visit');
    await click(button('Send for review'));
    await waitFor(() => text().includes('Inspection sent for review'), 'submit');
    expect(text()).toContain('Maintenance tickets are created only after staff confirm an inspection.');
    await waitFor(() => text().includes('My inspections (1)'), 'list refresh');
    expect(text()).toContain('Waiting for review');
    expect(radio('ti-new', 'water_availability', 'none').checked).toBe(false);
  });

  it('inspector: a note with a phone number is refused', async () => {
    await render();
    await setValue(container.querySelector('#ti-facility'), 'TF-DEMO-A2');
    await fillChecklist('ti-new', GOOD);
    await setValue(container.querySelector('#ti-note'), 'Caretaker 9876543210');
    await click(button('Send for review'));
    await waitFor(() => text().includes('Personal data is not accepted'), 'personal data error');
    expect(text()).toContain('You have not sent any inspections yet.');
  });

  it('supervisor: reviews with a correction, needs a reason, and confirmation creates tickets', async () => {
    await render();
    await switchRole('supervisor');
    expect(text()).toContain('Review queue (1)');
    expect(text()).toContain('Facility conditions');
    await click(button('Review demo-seed-two'));
    expect(text()).toContain('Reported: Dirty.');
    await click(radio('ti-review', 'cleanliness', 'acceptable'));
    expect(text()).toContain('Cleanliness (corrected)');
    expect(text()).toContain('Corrections: 1.');
    await click(button('Confirm inspection'));
    await waitFor(() => text().includes('Add a short reason'), 'note required');
    await setValue(container.querySelector('#ti-review-note'), 'Cleaned while on site');
    await click(button('Confirm inspection'));
    await waitFor(() => text().includes('confirmed. 1 maintenance ticket(s) created.'), 'confirm');
    await waitFor(() => text().includes('Review queue (0)'), 'queue refresh');
    expect(text()).toContain('No inspections are waiting for review.');
    await click(button('Show history for TF-DEMO-A2'));
    await waitFor(() => text().includes('Score history for Demo toilet block A2'), 'history');
    expect(container.querySelector('[aria-label="Score history for TF-DEMO-A2"] tbody tr th').textContent).toBe('demo-seed-two');
  });

  it('supervisor: rejecting needs a reason and creates no tickets', async () => {
    await render();
    await switchRole('supervisor');
    const before = container.querySelectorAll('[aria-labelledby="ti-tickets-heading"] tbody tr').length;
    await click(button('Review demo-seed-two'));
    await click(button('Reject inspection'));
    await waitFor(() => text().includes('Add a short reason'), 'reason');
    await setValue(container.querySelector('#ti-review-note'), 'Wrong facility chosen');
    await click(button('Reject inspection'));
    await waitFor(() => text().includes('rejected. No tickets were created.'), 'reject');
    await waitFor(() => text().includes('Review queue (0)'), 'refresh');
    expect(container.querySelectorAll('[aria-labelledby="ti-tickets-heading"] tbody tr').length).toBe(before);
  });

  it('maintenance: sees tickets and notifications, moves a ticket to in progress', async () => {
    await render();
    await switchRole('maintenance');
    expect(container.querySelector('#ti-new-heading')).toBeNull();
    expect(text()).toContain('Maintenance tickets (2 not done)');
    expect(text()).toContain('New normal maintenance ticket');
    const update = [...container.querySelectorAll('button')].find((b) => b.textContent.startsWith('Update tkt-'));
    await click(update);
    await setValue(container.querySelector('#ti-ticket-note'), 'Fitter booked');
    await click(button('Save status'));
    await waitFor(() => text().includes('is now In progress'), 'ticket update');
    await waitFor(() => text().includes('Fitter booked'), 'history note');
  });

  it('auditor: sees the audit trail with an intact hash chain and no review controls', async () => {
    await render();
    await switchRole('auditor');
    expect(text()).toContain('Hash chain check: intact');
    expect(text()).toContain('inspection.confirmed');
    expect(container.querySelector('#ti-review-heading')).toBeNull();
    expect(container.querySelector('#ti-new-heading')).toBeNull();
  });
});

describe('ToiletInspectionWorkspace live mode', () => {
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const health = { ok: true, checklist: checklistConfig(DEFAULT_SCORING), scoring: DEFAULT_SCORING };
  const me = { ok: true, actor: { ref: 'stf-abc', role: 'inspector', jurisdiction: 'demo-ward-a', permissions: ['submit', 'view_own'] }, storage: 'firestore' };
  const facilities = { ok: true, facilities: [{ id: 'TF-DEMO-A1', label: 'Demo toilet block A1 (market road)', jurisdiction: 'demo-ward-a' }] };

  beforeEach(() => {
    mocks.auth = { isClerkConfigured: true, getSessionToken: vi.fn(async () => 'session-token-1'), user: { id: 'u' } };
    document.cookie = 'csrf_token=csrf-abc123';
  });

  it('sends the session token and CSRF header, and explains a missing staff role', async () => {
    const fetchMock = vi.fn(async (url) => (url === '/api/toilet-inspections' ? json(200, health) : json(403, { ok: false, code: 'staff_role_required' })));
    vi.stubGlobal('fetch', fetchMock);
    await render();
    expect(text()).toContain('does not have a toilet inspection staff role');
    expect(text()).not.toContain('Demo mode.');
    const meCall = fetchMock.mock.calls.find(([url]) => url === '/api/toilet-inspections/me');
    expect(meCall[1].headers.Authorization).toBe('Bearer session-token-1');
    expect(meCall[1].headers['X-CSRF-Token']).toBe('csrf-abc123');
    expect(meCall[1].credentials).toBe('same-origin');
    fetchMock.mockImplementation(async (url) => {
      if (url === '/api/toilet-inspections') return json(200, health);
      if (url === '/api/toilet-inspections/me') return json(200, me);
      if (url.startsWith('/api/toilet-inspections/facilities')) return json(200, facilities);
      return json(200, { ok: true, items: [] });
    });
    await click(button('Try again'));
    await waitFor(() => text().includes('Signed in as Inspector'), 'retry');
  });

  it('shows a sign-in prompt when the session is missing or expired', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/toilet-inspections' ? json(200, health) : json(401, { ok: false, code: 'authentication_required' }))));
    await render();
    expect(text()).toContain('Sign in with a staff account');
    expect(container.querySelector('a[href="/login"]')).toBeTruthy();
  });

  it('keeps an inspection on the device when the network fails and sends it later', async () => {
    let online = false;
    const posted = [];
    const fetchMock = vi.fn(async (url, init = {}) => {
      if (url === '/api/toilet-inspections') return json(200, health);
      if (url === '/api/toilet-inspections/me') return json(200, me);
      if (url === '/api/toilet-inspections/facilities') return json(200, facilities);
      if (url === '/api/toilet-inspections/inspections' && init.method === 'POST') {
        if (!online) throw new TypeError('Failed to fetch');
        const body = JSON.parse(init.body);
        posted.push(body);
        return json(201, { ok: true, duplicate: false, inspection: { inspectionId: body.inspectionId } });
      }
      return json(200, { ok: true, items: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    await render();
    await setValue(container.querySelector('#ti-facility'), 'TF-DEMO-A1');
    await fillChecklist('ti-new', GOOD);
    await click(button('Send for review'));
    await waitFor(() => text().includes('Saved on this device'), 'queued');
    expect(text()).toContain('1 inspection(s) saved on this device and not sent yet.');
    const stored = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY));
    expect(stored).toHaveLength(1);
    expect(stored[0].states).toEqual(GOOD);
    expect(stored[0].inspectionId).toMatch(/^insp-[a-z]{20}$/);

    online = true;
    await click(button('Send saved inspections now'));
    await waitFor(() => text().includes('1 saved inspection(s) sent.'), 'sync');
    expect(posted).toHaveLength(1);
    expect(posted[0].inspectionId).toBe(stored[0].inspectionId);
    expect(JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY))).toEqual([]);
    expect(text()).not.toContain('saved on this device and not sent yet');
  });
});
