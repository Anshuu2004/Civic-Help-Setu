// @vitest-environment jsdom
/**
 * Page tests for the complaint triage workspace (#2752): the citizen form with its
 * redacted preview, the staff dashboard, tracking and notifications in demo mode, the
 * language switch, and live-mode sign-in, error and request headers.
 * All data is SYNTHETIC.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createComplaintTriageWorkflow } from '../services/complaintTriageWorkflowService.js';
import { MemoryComplaintTriageStore } from '../services/complaintTriageMemoryStore.js';
import { missingKeys } from '../data/complaintTriageStrings.js';

const mocks = vi.hoisted(() => ({ auth: { isClerkConfigured: false, getSessionToken: null, user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import ComplaintTriageWorkspace from './ComplaintTriageWorkspace.jsx';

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
const render = async () => {
  await act(async () => root.render(<ComplaintTriageWorkspace />));
  await waitFor(() => !container.querySelector('[role="status"]') || !text().includes('Loading'), 'load');
};
const button = (label, scope = container) => {
  const found = [...scope.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(label));
  if (!found) throw new Error(`button not found: ${label}`);
  return found;
};
const click = async (el) => {
  await act(async () => { el.click(); });
  await tick();
};
const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const byLabel = (label) => {
  const l = [...container.querySelectorAll('label')].find((x) => x.textContent.trim() === label);
  if (!l) throw new Error(`label not found: ${label}`);
  return container.querySelector(`#${CSS.escape(l.htmlFor)}`);
};
const switchActor = async (key) => {
  await setValue(container.querySelector('#ct-demo-actor'), key);
  await waitFor(() => container.querySelector('nav') !== null, `actor ${key}`);
};

async function fileComplaint(description) {
  await setValue(byLabel('Area'), 'demo-north');
  await setValue(byLabel('Ward'), 'N-01');
  await click(container.querySelector('input[name="ct-form-started"][value="this_week"]'));
  await setValue(byLabel('Describe the problem'), description);
  await click(container.querySelector('#ct-form-consent'));
  await click(button('Send complaint'));
  await waitFor(() => text().includes('Your tracking code is'), 'submission');
}

describe('ComplaintTriageWorkspace demo mode', () => {
  it('renders an accessible form with the emergency notice and labelled controls', async () => {
    await render();
    expect(container.querySelector('h1').textContent).toContain('Civic complaints');
    expect(container.firstElementChild.getAttribute('lang')).toBe('en');
    expect(text()).toContain('Demo mode.');
    expect(text()).toContain('call 112');
    expect(container.querySelector('a[href="https://112.gov.in/"]').getAttribute('rel')).toContain('noopener');
    const legends = [...container.querySelectorAll('fieldset legend')].map((l) => l.textContent);
    expect(legends).toEqual(['What is the problem about?', 'When did it start?', 'Is anyone in danger because of this problem?']);
    for (const control of container.querySelectorAll('form select, form textarea')) {
      expect(container.querySelector(`label[for="${control.id}"]`), control.id).not.toBeNull();
    }
    expect(container.querySelector('nav').getAttribute('aria-label')).toBe('Sections');
  });

  it('shows an error summary that links to each field', async () => {
    await render();
    await click(button('Send complaint'));
    const alert = container.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Please fix these fields');
    expect([...alert.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['#ct-form-jurisdiction', '#ct-form-startedWhen', '#ct-form-description', '#ct-form-consent']);
    expect(container.querySelector('#ct-form-description').getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('#ct-form-description').getAttribute('aria-describedby')).toContain('ct-form-description-error');
  });

  it('previews the redacted text before sending', async () => {
    await render();
    await setValue(byLabel('Describe the problem'), 'My name is Ravi Kumar, call 9876543210, the drain is blocked');
    const preview = container.querySelector('.ct-preview__text').textContent;
    expect(preview).toBe('My name is [name], call [number], the drain is blocked');
    expect(text()).toContain('Removed before saving: long number (phone or ID) (1), name (1).');
  });

  it('runs a complaint from the form through staff review to the citizen tracking view', async () => {
    await render();
    await fileComplaint('Deep pothole and broken road near the junction, two wheelers are falling');
    expect(container.querySelector('[role="status"]').textContent).toMatch(/CT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/);

    await switchActor('officer_north');
    expect(text()).toContain('Working as triage officer for Demo North (synthetic).');
    await waitFor(() => text().includes('Waiting for review (1)'), 'queue count');
    const row = container.querySelector('tbody tr');
    expect(row.textContent).toContain('Road damage or potholes (0.84*)');
    await click(button('Open', row));
    await waitFor(() => container.querySelector('#ct-detail-heading') !== null, 'detail');
    expect(document.activeElement).toBe(container.querySelector('#ct-detail-heading'));
    const detail = container.querySelector('.ct-detail');
    expect(detail.textContent).toContain('phrase-match score, not a calibrated probability');
    expect(detail.textContent).toContain('Not verified for this area.');
    expect(detail.textContent).toContain('A person will check the suggested category.');
    expect(detail.textContent).toContain('Phrases: pothole, broken road');

    await setValue(detail.querySelector('textarea'), 'Matches the road category');
    await click(button('Record decision', detail));
    await waitFor(() => text().includes('Decision recorded.'), 'decision');
    expect(container.querySelector('.ct-detail').textContent).toContain('Sent to the department');

    await switchActor('citizen_a');
    await click(button('Notifications'));
    await waitFor(() => text().includes('was sent to the Roads department'), 'notification');
    await click(button('Mark as read'));
    await waitFor(() => !text().includes('Mark as read') || text().includes('read'), 'read');

    await click(button('My complaints'));
    await waitFor(() => text().includes('Sent to the department'), 'my list');
    await click(button('Show more'));
    expect(text()).toContain('Sent to: Roads department.');
    expect(text()).toContain('A person reviews every complaint before it goes to a department.');
    expect(container.querySelector('button[aria-expanded="true"]')).not.toBeNull();
  }, 30000);

  it('keeps the review buttons away from roles that cannot use them', async () => {
    await render();
    await fileComplaint('There is a fire and the transformer is sparking near the market');
    await switchActor('officer_north');
    await waitFor(() => container.querySelector('tbody tr') !== null, 'queue');
    expect(container.querySelector('tbody tr').textContent).toContain('needs supervisor');
    await click(button('Open', container.querySelector('tbody tr')));
    await waitFor(() => container.querySelector('.ct-detail') !== null, 'detail');
    expect(container.querySelector('.ct-detail').textContent).toContain('Needs a supervisor.');
    expect(() => button('Record decision', container.querySelector('.ct-detail'))).toThrow();

    await switchActor('auditor');
    await click(button('Audit log and retention'));
    await waitFor(() => text().includes('Hash chain checked'), 'audit');
    expect(text()).toContain('complaint.submitted');
    expect(text()).not.toContain('transformer');
  }, 30000);

  it('switches the interface language and marks it on the page', async () => {
    await render();
    await setValue(container.querySelector('#ct-language'), 'hi');
    expect(container.querySelector('h1').textContent).toContain('नागरिक शिकायतें');
    expect(container.firstElementChild.getAttribute('lang')).toBe('hi');
    await setValue(container.querySelector('#ct-language'), 'ta');
    expect(button('புகாரை அனுப்பவும்')).toBeTruthy();
  });
});

describe('translations', () => {
  it('covers every citizen-facing text in Hindi, Bengali and Tamil', () => {
    const citizenKeys = ['form', 'category', 'landmark', 'started', 'redaction', 'field', 'mine', 'correction', 'appeal', 'status', 'urgency', 'stage', 'dept', 'reason', 'source', 'reasonCode', 'timeline', 'notify', 'notifications', 'error'];
    const staffOnly = (key) => key.startsWith('notify.staff_') || ['error.jurisdiction_forbidden', 'error.four_eyes', 'error.own_complaint', 'error.supervisor_required', 'error.closure_not_allowed_yet', 'error.no_suggestion', 'error.max_escalation_reached', 'error.invalid_reason_code', 'error.invalid_department', 'error.invalid_decision', 'error.no_open_appeal', 'field.unknown_field'].includes(key);
    expect(missingKeys('hi', [...citizenKeys, 'dash', 'detail', 'review', 'audit', 'retention'])).toEqual([]);
    for (const language of ['bn', 'ta']) expect(missingKeys(language, citizenKeys).filter((k) => !staffOnly(k))).toEqual([]);
  });
});

describe('ComplaintTriageWorkspace live mode', () => {
  const config = () => ({ ...createComplaintTriageWorkflow({ store: new MemoryComplaintTriageStore() }).config(), status: 'healthy', storage: { kind: 'firestore', persistent: true }, areasSynthetic: true });
  const json = (status, body) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

  it('asks a signed-out visitor to sign in and offers demo mode', async () => {
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => null, user: null };
    const fetchMock = vi.fn((url) => (url.endsWith('/me') ? json(401, { code: 'unauthenticated' }) : json(200, config())));
    vi.stubGlobal('fetch', fetchMock);
    await render();
    await waitFor(() => text().includes('Sign in to file and track complaints.'), 'sign-in');
    expect(container.querySelector('a[href="/login"]')).not.toBeNull();
    await click(button('Use demo mode'));
    await waitFor(() => text().includes('Demo mode.') && container.querySelector('nav') !== null, 'demo');
    await click(button('Leave demo mode'));
    await waitFor(() => text().includes('Sign in to file and track complaints.'), 'back to live');
  });

  it('sends the session token and shows a retry when the service is down', async () => {
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => 'session-token', user: { id: 'u1' } };
    let down = true;
    const fetchMock = vi.fn((url) => {
      if (down) return Promise.reject(new TypeError('Failed to fetch'));
      if (url.endsWith('/me')) return json(200, { role: 'citizen', jurisdiction: '', storage: { kind: 'firestore', persistent: true } });
      if (url.includes('/complaints/mine')) return json(200, { items: [], nextCursor: null });
      if (url.endsWith('/notifications')) return json(200, { items: [], unread: 0 });
      return json(200, config());
    });
    vi.stubGlobal('fetch', fetchMock);
    await render();
    await waitFor(() => text().includes('No connection.'), 'error');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    down = false;
    await click(button('Try again'));
    await waitFor(() => text().includes('Live service. Complaints are saved on the server.'), 'live');
    const [, init] = fetchMock.mock.calls.find(([url]) => url.endsWith('/me'));
    expect(init.headers.Authorization).toBe('Bearer session-token');
    expect(init.credentials).toBe('same-origin');
    await click(button('My complaints'));
    expect(text()).toContain('You have not filed any complaints yet.');
  });
});
