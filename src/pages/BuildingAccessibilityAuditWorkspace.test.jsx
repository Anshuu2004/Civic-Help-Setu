// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import BuildingAccessibilityAuditWorkspace from './BuildingAccessibilityAuditWorkspace.jsx';
import { createHttpAuditClient } from '../services/buildingAccessibilityAuditClient.js';
import { AUDIT_STRINGS, AUDIT_UI_LANGUAGES, createAuditTranslator } from '../data/buildingAccessibilityAuditStrings.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;

// The demo client and the components resolve in promise chains; let them all settle.
const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};
const render = async (props = {}) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<BuildingAccessibilityAuditWorkspace {...props} />));
  await settle();
};
const all = (selector, scope = host) => [...scope.querySelectorAll(selector)];
const text = () => host.textContent;
const byId = (id) => host.querySelector(`#${CSS.escape(id)}`);
const labelled = (id) => {
  const node = byId(id);
  const label = host.querySelector(`label[for="${id}"]`);
  return { node, label: label ? label.textContent : null };
};
const button = (name) => all('button').find((node) => (node.getAttribute('aria-label') || node.textContent).trim() === name);
const buttonStarting = (prefix) => all('button').find((node) => node.textContent.trim().startsWith(prefix));
const click = async (node) => {
  expect(node, 'button to click').toBeTruthy();
  await act(async () => node.click());
  await settle();
};
const type = async (node, value) => {
  expect(node, 'field to type in').toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
};
const liveRegion = () => host.querySelector('[role="status"][aria-live="polite"]').textContent;
const asDemoUser = (key) => type(byId('baa-demo-actor'), key);

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('BuildingAccessibilityAuditWorkspace demo mode (#2751)', () => {
  it('starts in demo mode without Clerk, says reports are not certificates and labels its controls', async () => {
    await render();
    expect(all('h1').map((n) => n.textContent)).toEqual(['Public-building accessibility audit']);
    expect(text()).toContain('They are not a certificate of accessibility or of legal compliance.');
    expect(text()).toContain('Demo mode. Synthetic buildings and the synthetic test pack');
    expect(text()).toContain('Working as surveyor for demo-ward-a.');
    expect(labelled('baa-demo-actor').label).toContain('Demo user');
    expect(labelled('baa-language').label).toContain('Language');
    // No nested <main>: the app shell already provides it.
    expect(host.querySelector('main')).toBeNull();
    // Every form control on the page has a label.
    for (const control of all('input, select, textarea')) {
      expect(host.querySelector(`label[for="${control.id}"]`), control.id).toBeTruthy();
    }
    // A surveyor sees only their own audit, and the table has a caption and header cells.
    expect(host.querySelector('table caption').textContent).toBe('Audits, most recently changed first');
    expect(all('tbody th[scope="row"]').map((n) => n.textContent)).toEqual(['Demo ward office (synthetic)']);
  });

  it('runs the guided walkthrough, independent observation review, submission and independent sign-off', async () => {
    await render();
    await click(button('Open audit of Demo ward office (synthetic) (Draft)'));
    expect(byId('baa-detail-title').textContent).toBe('Audit of Demo ward office (synthetic)');
    expect(document.activeElement).toBe(byId('baa-detail-title'));
    expect(text()).toContain('Synthetic test pack: invented values, not a real standard.');
    expect(text()).toContain('Estimates from photos are not accepted.');

    // Step 3: lifts. Saving a measurement without saying how it was measured is refused per field.
    await click(buttonStarting('3. Lifts'));
    expect(buttonStarting('3. Lifts').getAttribute('aria-current')).toBe('step');
    const carWidth = host.querySelector('fieldset.baa-check');
    expect(carWidth.querySelector('legend').textContent).toBe('Inside width of the lift car');
    await click(byId('lift-car_width-measured'));
    await type(byId('lift-car_width-value'), '120');
    await type(byId('lift-car_width-unc'), '1');
    await click(button('Save this step'));
    expect(byId('lift-car_width-err').textContent).toBe('Choose how the value was measured.');
    expect(carWidth.getAttribute('aria-describedby')).toContain('lift-car_width-err');
    expect(text()).toContain('Some answers are not valid.');

    await type(byId('lift-car_width-source'), 'laser');
    await click(byId('lift-audio_call-yes'));
    await click(button('Save this step'));
    expect(liveRegion()).toBe('Step saved.');
    expect(text()).toContain('6 of 10 checks answered');

    // The observation waiting for an auditor blocks submission.
    await click(button('Submit for sign-off'));
    expect(text()).toContain('An auditor must confirm or reject every observation first.');

    // Auditor A resolves the observation from the dashboard filter.
    await asDemoUser('auditor_a');
    expect(text()).toContain('Auditor dashboard');
    await click(buttonStarting('1 Observations to resolve'));
    await click(button('Open audit of Demo ward office (synthetic) (Draft)'));
    await type(byId('baa-resolve-obs-demo-planter'), 'Planter seen on the site visit.');
    await click(button('Confirm'));
    expect(liveRegion()).toBe('Observation Confirmed.');

    // The surveyor submits.
    await asDemoUser('surveyor_a');
    await click(button('Open audit of Demo ward office (synthetic) (Draft)'));
    await click(button('Submit for sign-off'));
    expect(liveRegion()).toBe('Audit submitted. Auditors in this area have been notified.');
    expect(text()).toContain('Answers can only change while the audit is a draft.');

    // Auditor B signs off; the statement is required.
    await asDemoUser('auditor_b');
    await click(buttonStarting('1 Waiting for sign-off'));
    await click(button('Open audit of Demo ward office (synthetic) (Waiting for sign-off)'));
    await click(button('Sign off'));
    expect(text()).toContain('Write a sign-off statement of at least 10 characters.');
    await type(byId('baa-signoff-statement'), 'Checked on site; measurements match the record.');
    await click(button('Sign off'));
    expect(liveRegion()).toBe('Audit signed off. The surveyor and coordinators have been notified.');
    expect(text()).toContain('Sign-off checked: the stored answers match the signed content.');

    // The remediation report comes from the core export and is not a certificate.
    const toggle = button('Show remediation report');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    const report = host.querySelector('.baa-report');
    expect(report.querySelector('h3').textContent).toBe('Remediation report');
    expect(report.textContent).toContain('They are not a certificate of accessibility or of legal compliance.');
    expect(report.textContent).toMatch(/Signed off on .+ by auditor demo-auditor/);
    expect(all('tbody th[scope="row"]', report).map((n) => n.textContent)).toContain('Step-free route to the entrance (Entrance)');
    expect(report.textContent).toContain('No official source (synthetic pack)');
    expect(report.textContent).toContain('Entrance: Obstruction');
    expect(button('Download text report (English)')).toBeTruthy();

    // The surveyor is notified in the app.
    await asDemoUser('surveyor_a');
    await click(buttonStarting('Notifications ('));
    expect(text()).toMatch(/Audit aud-demo-office of BLD-DEMO-A1 was signed off with \d+ action\(s\) needed\./);
  }, 30000);

  it('does not let an auditor resolve an observation they recorded themselves', async () => {
    await render();
    await asDemoUser('auditor_a');
    await click(button('Open audit of Demo ward office (synthetic) (Draft)'));
    await type(byId('baa-obs-kind'), 'signage_missing');
    await type(byId('baa-obs-note'), 'No sign to the lift from the entrance.');
    await click(button('Add observation'));
    expect(liveRegion()).toBe('Observation recorded. Auditors have been notified.');
    expect(text()).toContain('You recorded this audit or this observation, so another auditor must resolve it.');
    // The planter observation was recorded by the surveyor, so it can still be resolved here.
    expect(byId('baa-resolve-obs-demo-planter')).toBeTruthy();
  });

  it('rejects personal data in observation notes', async () => {
    await render();
    await click(button('Open audit of Demo ward office (synthetic) (Draft)'));
    await type(byId('baa-obs-kind'), 'other');
    await type(byId('baa-obs-note'), 'Call the caretaker on 9876543210 for the key.');
    await click(button('Add observation'));
    expect(text()).toContain('Personal data is not accepted.');
  });

  it('switches the interface language and keeps building names as data', async () => {
    await render();
    await type(byId('baa-language'), 'hi');
    expect(host.querySelector('.baa-page').getAttribute('lang')).toBe('hi');
    expect(all('h1').map((n) => n.textContent)).toEqual([AUDIT_STRINGS.hi.title]);
    expect(text()).toContain(AUDIT_STRINGS.hi['mode.demo']);
    expect(all('tbody th[scope="row"]').map((n) => n.textContent)).toEqual(['Demo ward office (synthetic)']);
  });

  it('shows standards packs with their status and says no real pack is configured', async () => {
    await render();
    await click(button('Standards packs'));
    expect(text()).toContain('No real, jurisdiction-specific standards pack is configured yet.');
    expect(host.querySelector('.baa-pack summary').textContent).toContain('Synthetic');
  });
});

describe('BuildingAccessibilityAuditWorkspace live mode (#2751)', () => {
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

  it('asks staff to sign in when there is no session', async () => {
    await render({ apiClient: createHttpAuditClient({ getToken: null, fetchImpl: vi.fn() }) });
    const alert = host.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Sign in with a surveyor, auditor or coordinator account');
    expect(button('Use demo mode')).toBeTruthy();
  });

  it('explains a missing audit role and offers demo mode', async () => {
    const fetchImpl = vi.fn(async () => json(403, { error: 'staff_role_required' }));
    await render({ apiClient: createHttpAuditClient({ getToken: async () => 'token-1', fetchImpl }) });
    expect(host.querySelector('[role="alert"]').textContent).toContain('does not have an accessibility audit role');
    await click(button('Use demo mode'));
    expect(text()).toContain('Demo mode. Synthetic buildings');
  });

  it('sends the Clerk token and the CSRF header to the audit API', async () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('__Host-csrf=csrf-token-1');
    const actor = { ref: 'stf-abcdefghijklmnopqrstuvwx', role: 'auditor', jurisdiction: 'demo-ward-a', permissions: ['view_all', 'sign_off', 'view_audit_log'], hasCredential: true };
    const fetchImpl = vi.fn(async (url) => {
      if (url.endsWith('/me')) return json(200, { actor, storage: 'firestore', allowSynthetic: false });
      if (url.includes('/audits')) return json(200, { items: [] });
      if (url.endsWith('/buildings')) return json(200, { buildings: [] });
      if (url.endsWith('/notifications')) return json(200, { items: [] });
      return json(404, { error: 'not_found' });
    });
    await render({ apiClient: createHttpAuditClient({ getToken: async () => 'token-1', fetchImpl }) });
    expect(text()).toContain('Live service. Audits are saved on the server.');
    expect(text()).toContain('Working as auditor for demo-ward-a.');
    expect(text()).toContain('No audits match this filter.');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/api/building-accessibility-audits/me');
    expect(init.headers.Authorization).toBe('Bearer token-1');
    expect(init.headers['X-CSRF-Token']).toBe('csrf-token-1');
    expect(init.credentials).toBe('same-origin');
  });
});

describe('audit interface strings (#2751)', () => {
  it('has every English key in Hindi, Bengali and Tamil', () => {
    const keys = Object.keys(AUDIT_STRINGS.en).sort();
    for (const { code } of AUDIT_UI_LANGUAGES) {
      expect(Object.keys(AUDIT_STRINGS[code]).sort(), code).toEqual(keys);
    }
  });

  it('keeps the placeholders of each English string', () => {
    const names = (s) => (s.match(/\{[a-zA-Z]+\}/g) || []).sort();
    for (const { code } of AUDIT_UI_LANGUAGES) {
      for (const [key, value] of Object.entries(AUDIT_STRINGS.en)) {
        expect(names(AUDIT_STRINGS[code][key]), `${code} ${key}`).toEqual(names(value));
      }
    }
  });

  it('falls back to English, then to the key', () => {
    const t = createAuditTranslator('xx');
    expect(t('title')).toBe('Public-building accessibility audit');
    expect(t('no.such.key')).toBe('no.such.key');
    expect(createAuditTranslator('ta')('status.draft')).toBe(AUDIT_STRINGS.ta['status.draft']);
  });
});
