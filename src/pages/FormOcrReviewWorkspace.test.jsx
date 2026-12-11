// @vitest-environment jsdom
/**
 * Page tests for the government-form OCR review workspace (#2755): the citizen review of a
 * synthetic OCR result (bands in words, checks, corrections, acknowledgements, submit gating),
 * the manual-entry fallback, the staff queue and correction request, help-desk receipts,
 * languages, keyboard and screen-reader attributes, and live-mode API calls.
 * All data is SYNTHETIC.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: { isClerkConfigured: false, getSessionToken: null, user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import FormOcrReviewWorkspace from './FormOcrReviewWorkspace.jsx';

// Each test walks a whole review in a simulated browser, which takes a few seconds.
vi.setConfig({ testTimeout: 30000 });

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mocks.auth = { isClerkConfigured: false, getSessionToken: null, user: null };
  window.history.replaceState({}, '', '/form-ocr-review');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
async function waitFor(check, label = 'condition') {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 800)}`);
}
const panel = (id) => container.querySelector(`#fr-panel-${id}`);
const text = (id) => (id ? panel(id).textContent : container.textContent);
const buttonIn = (el, label) => {
  const found = [...el.querySelectorAll('button')].find((b) => b.textContent.includes(label));
  if (!found) throw new Error(`button not found: ${label}`);
  return found;
};
const click = async (el) => { await act(async () => { el.click(); }); await tick(); };
const setValue = async (el, value) => {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const card = (key) => container.querySelector(`#fr-field-${key}`);
const correctField = async (key, value) => {
  await setValue(container.querySelector(`#fr-field-${key}-input`), value);
  await click(buttonIn(card(key), 'Save correction'));
};
const confirmField = async (key) => click(buttonIn(card(key), 'Confirm as shown'));
const submitButton = () => buttonIn(panel('review'), 'Submit form');
const liveRegion = () => container.querySelector('[aria-live="polite"]');

async function render() {
  await act(async () => root.render(<FormOcrReviewWorkspace />));
  await waitFor(() => container.querySelector('[role="tablist"]'), 'page ready');
}
async function chooseSource(value) {
  await click(container.querySelector(`input[name="fr-source"][value="${value}"]`));
}
async function startReview(source = 'sample', formId = null) {
  if (formId) await setValue(container.querySelector('#fr-form'), formId);
  await chooseSource(source);
  await click(buttonIn(panel('review'), 'Start review'));
  await waitFor(() => container.querySelector('#fr-review-heading'), 'review started');
}
async function switchActor(key) {
  await setValue(container.querySelector('#fr-demo-actor'), key);
  await waitFor(() => container.querySelector('#fr-tab-receipt') && (key === 'applicant' ? !container.querySelector('#fr-tab-queue') : container.querySelector('#fr-tab-queue') || key === 'applicant'), `actor ${key}`);
}
async function openTab(id) {
  await click(container.querySelector(`#fr-tab-${id}`));
}
async function fillManualCertificate({ pincode = '110001', state = 'IN-DL' } = {}) {
  await correctField('certificateType', 'income');
  await correctField('stateCode', state);
  await correctField('applicantName', 'Demo Person');
  await correctField('dateOfBirth', '01/01/1990');
  await correctField('addressLine', 'House 1, Demo Street');
  await correctField('pincode', pincode);
}

describe('FormOcrReviewWorkspace demo mode', () => {
  it('renders the header, demo notice and keyboard-operable tabs', async () => {
    await render();
    expect(container.querySelector('h1').textContent).toBe('Review a government form');
    expect(text()).toContain('No photo or scan is uploaded');
    expect(text()).toContain('Demo mode. Synthetic data');
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    expect(tabs.map((b) => b.textContent)).toEqual(['Review a form', 'My submissions', 'Check a receipt']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('-1');
    expect(panel('review').getAttribute('role')).toBe('tabpanel');
    expect(panel('mine').hidden).toBe(true);
    await act(async () => {
      tabs[0].focus();
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await tick();
    expect(container.querySelector('#fr-tab-mine').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement.id).toBe('fr-tab-mine');
    expect(panel('mine').hidden).toBe(false);
    await act(async () => {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(container.querySelector('#fr-tab-receipt').getAttribute('aria-selected')).toBe('true');
  });

  it('reviews a synthetic OCR result: bands in words, checks, corrections and gated submit', async () => {
    await render();
    await startReview('sample');
    expect(text('review')).toContain('Reviewing: Certificate application');
    expect(text('review')).toContain('Read by: sample-structured-ocr synthetic-1');
    expect(container.querySelectorAll('fieldset.fr-field')).toHaveLength(13);
    expect(card('applicantName').textContent).toContain('High confidence');
    expect(card('stateCode').textContent).toContain('Medium confidence, please check');
    expect(card('guardianName').textContent).toContain('Low confidence, please check carefully');
    expect(card('email').textContent).toContain('Not read, please type it');
    expect(card('dateOfBirth').textContent).toContain('14/02/1991');
    expect(card('stateCode').textContent).toContain('This is not one of the choices');
    expect(card('mobile').textContent).toContain('10-digit mobile number');
    expect(submitButton().disabled).toBe(true);

    await click(buttonIn(panel('review'), 'Confirm all high-confidence fields that have no issues (5)'));
    await waitFor(() => liveRegion().textContent.includes('Confirmed 5 fields.'), 'bulk announcement');
    for (const key of ['certificateType', 'applicantName', 'dateOfBirth', 'pincode', 'residenceType']) expect(card(key).textContent).toContain('Confirmed');
    expect(submitButton().disabled).toBe(true);

    await correctField('stateCode', 'IN-DL');
    expect(card('stateCode').textContent).toContain('Corrected');
    expect(card('stateCode').textContent).not.toContain('not one of the choices');
    await waitFor(() => liveRegion().textContent.startsWith('Correction saved. State or local body. Read from your document, medium confidence, please check. Value: IN-DL.'), 'correction announcement');
    await correctField('mobile', '9876543210');
    for (const key of ['guardianName', 'age', 'addressLine', 'annualFamilyIncome']) await confirmField(key);
    expect(text('review')).toContain('Age in years does not match Date of birth.');
    expect(text('review')).toContain('Every field has been looked at. You can submit.');
    expect(submitButton().disabled).toBe(false);
    expect(container.querySelector('#fr-panel-review input[type="checkbox"]')).toBeNull();

    await click(submitButton());
    await waitFor(() => text('review').includes('Submitted'), 'submitted');
    expect(text('review')).toMatch(/Reference: FRV-[A-F0-9]{10}/);
    expect(text('review')).toContain('Prepared by the certificate readiness checker.');
    expect(text('review')).toContain('Documents to bring');
    const open = [...panel('review').querySelectorAll('a')].find((a) => a.textContent === 'Open the certificate readiness checker');
    expect(open.getAttribute('href')).toBe('/certificate-readiness');
    expect(document.activeElement.id).toBe('fr-result-heading');

    await openTab('mine');
    await waitFor(() => text('mine').includes('Status: Submitted'), 'my submissions');
    await click(buttonIn(panel('mine'), 'Show what I sent'));
    await waitFor(() => text('mine').includes('Asha Demo Kumari'), 'values shown');
    expect(text('mine')).toContain('Income certificate');
  });

  it('falls back to typing the form, and lets a check be kept on purpose', async () => {
    await render();
    await startReview('manual');
    expect(text('review')).toContain('Manual entry: there is no OCR result');
    expect(card('applicantName').textContent).toContain('Not read, please type it');
    expect(card('applicantName').textContent).toContain('Not filled yet');
    const links = [...panel('review').querySelectorAll('.fr-submit a')].map((a) => a.textContent);
    expect(links).toEqual(['Certificate type', 'State or local body', 'Applicant name', 'Date of birth', 'Address', 'PIN code']);
    await fillManualCertificate({ pincode: '012345' });
    expect(card('pincode').textContent).toContain('A PIN code has 6 digits');
    expect(container.querySelector('#fr-field-pincode-input').getAttribute('aria-invalid')).toBe('true');
    expect(submitButton().disabled).toBe(true);
    await click(buttonIn(card('pincode'), 'Keep this value'));
    expect(card('pincode').textContent).toContain('Kept as it is');
    expect(document.activeElement.id).toBe('fr-field-pincode');
    expect(submitButton().disabled).toBe(false);
    await click(submitButton());
    await waitFor(() => text('review').includes('Reference: FRV-'), 'submitted');
    expect(text('review')).toContain('Prepared by the certificate readiness checker.');
  });

  it('opens unusable OCR files as manual entry and accepts a structured OCR result file', async () => {
    await render();
    await chooseSource('file');
    const input = container.querySelector('#fr-ocr-file');
    expect(container.querySelector('label[for="fr-ocr-file"]').textContent).toBe('OCR result file');
    expect(input.getAttribute('accept')).toBe('.json,application/json');
    await click(buttonIn(panel('review'), 'Start review'));
    expect(text('review')).toContain('Choose a file first.');

    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['not json'], 'scan.txt', { type: 'text/plain' })] });
    await click(buttonIn(panel('review'), 'Start review'));
    await waitFor(() => container.querySelector('#fr-review-heading'), 'fallback review');
    expect(text('review')).toContain('The OCR result could not be used. The form was opened for typing instead. This file is not a structured OCR result.');
    expect(text('review')).toContain('Manual entry');
    await click(buttonIn(panel('review'), 'Cancel and clear'));
    await waitFor(() => text('review').includes('Cancelled. Everything in this review was cleared.'), 'cancelled');
    await click(buttonIn(panel('review'), 'Start again'));

    await chooseSource('file');
    const again = container.querySelector('#fr-ocr-file');
    Object.defineProperty(again, 'files', { configurable: true, value: [new File(['png'], 'photo.png', { type: 'image/png' })] });
    await click(buttonIn(panel('review'), 'Start review'));
    await waitFor(() => container.querySelector('#fr-review-heading'), 'image fallback');
    expect(text('review')).toContain('This file contains image data.');
    await click(buttonIn(panel('review'), 'Cancel and clear'));
    await click(buttonIn(panel('review'), 'Start again'));

    await chooseSource('file');
    const good = container.querySelector('#fr-ocr-file');
    const ocr = { formId: 'certificate-application', engine: { name: 'any-engine', version: '2.0' }, fields: [{ key: 'applicantName', text: 'Demo Name', confidence: 0.75 }] };
    Object.defineProperty(good, 'files', { configurable: true, value: [new File([JSON.stringify(ocr)], 'result.json', { type: 'application/json' })] });
    await click(buttonIn(panel('review'), 'Start review'));
    await waitFor(() => container.querySelector('#fr-review-heading'), 'file review');
    expect(text('review')).toContain('Read by: any-engine 2.0');
    expect(card('applicantName').textContent).toContain('Medium confidence, please check');
  });

  it('preselects the form from ?form= and builds a correction case for the record correction form', async () => {
    window.history.replaceState({}, '', '/form-ocr-review?form=civil-record-correction');
    await render();
    expect(container.querySelector('#fr-form').value).toBe('civil-record-correction');
    await startReview('sample');
    expect(text('review')).toContain('Reviewing: Birth or death record correction');
    expect(text('review')).toContain('Date of birth or death is after Date of registration.');
    await click(buttonIn(panel('review'), 'Confirm all high-confidence fields'));
    for (const c of [...container.querySelectorAll('fieldset.fr-field')]) {
      if (c.textContent.includes('Needs your decision')) await click(buttonIn(c, 'Confirm as shown'));
    }
    await waitFor(() => !submitButton().disabled, 'ready');
    await click(submitButton());
    await waitFor(() => text('review').includes('Reference: FRV-'), 'submitted');
    expect(text('review')).toContain('Prepared by the birth and death record correction case builder.');
    expect(text('review')).toContain('Evidence checklist');
  });

  it('lets an officer ask for a correction that the applicant then resubmits', async () => {
    await render();
    await startReview('manual');
    await fillManualCertificate();
    await click(submitButton());
    await waitFor(() => text('review').includes('Reference: FRV-'), 'submitted');
    const reference = panel('review').querySelector('.fr-reference').textContent.replace('Reference: ', '');

    await switchActor('officer');
    expect([...container.querySelectorAll('[role="tab"]')].map((b) => b.textContent)).toEqual(['Review a form', 'My submissions', 'Staff queue', 'Audit and analytics', 'Check a receipt']);
    expect(text()).toContain('Signed in as officer for Delhi.');
    await openTab('queue');
    await waitFor(() => text('queue').includes(reference), 'queue lists the submission');
    expect(text('queue')).toContain('Submissions for Delhi');
    const item = [...panel('queue').querySelectorAll('.fr-card')].find((c) => c.textContent.includes(reference));
    const openButton = buttonIn(item, 'Open');
    expect(openButton.getAttribute('aria-expanded')).toBe('false');
    await click(openButton);
    expect(item.querySelector('table caption').textContent).toBe('Fields');
    expect(item.textContent).toContain('Viewing values is recorded in the audit log.');
    expect(item.textContent).not.toContain('Demo Person');
    await click(buttonIn(item, 'Show values'));
    await waitFor(() => item.textContent.includes('Demo Person'), 'values for officer');
    await click(buttonIn(item, 'Send request'));
    expect(item.textContent).toContain('Choose at least one field.');
    const nameBox = [...item.querySelectorAll('.fr-ask label')].find((l) => l.textContent.includes('Applicant name')).querySelector('input');
    await click(nameBox);
    await click(buttonIn(item, 'Send request'));
    await waitFor(() => text('queue').includes('Status changed to Correction requested.'), 'status changed');

    await openTab('audit');
    await waitFor(() => text('audit').includes('Submissions: 2'), 'analytics');
    expect(text('audit')).toContain('Correction requested: 1');
    expect(text('audit')).toContain('Groups with fewer than 5 forms are hidden');

    await switchActor('applicant');
    await openTab('mine');
    await waitFor(() => text('mine').includes('Correction requested for: Applicant name. A value could not be read or understood.'), 'request shown');
    await click(buttonIn(panel('mine'), 'Correct and resubmit'));
    await waitFor(() => text('review').includes('Starting from your previous submission'), 'resubmission review');
    expect(container.querySelector('#fr-tab-review').getAttribute('aria-selected')).toBe('true');
    expect(card('applicantName').textContent).toContain('Staff asked you to check this field.');
    expect(card('applicantName').textContent).toContain('Low confidence');
    await click(buttonIn(panel('review'), 'Confirm all high-confidence fields'));
    await correctField('applicantName', 'Demo Person Corrected');
    const resend = buttonIn(panel('review'), 'Send corrected form');
    expect(resend.disabled).toBe(false);
    await click(resend);
    await waitFor(() => text('review').includes(`Reference: ${reference}`), 'resubmitted');
    await click(buttonIn(panel('review'), 'Review another form'));
    await openTab('mine');
    await waitFor(() => text('mine').includes('Status: Submitted'), 'status back to submitted');
  });

  it('lets a help-desk assistant submit for a present applicant and the applicant use the receipt code', async () => {
    await render();
    await switchActor('assistant');
    await startReview('manual');
    await fillManualCertificate();
    const boxes = [...panel('review').querySelectorAll('.fr-submit input[type="checkbox"]')];
    expect(boxes).toHaveLength(2);
    await click(boxes[0]);
    await click(submitButton());
    expect(text('review')).toContain('Tick both boxes to submit for an applicant');
    await click(boxes[1]);
    await click(submitButton());
    await waitFor(() => text('review').includes('Receipt code for the applicant'), 'receipt shown');
    const code = text('review').match(/applicant: ([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/)[1];

    await switchActor('applicant');
    await openTab('receipt');
    await setValue(container.querySelector('#fr-receipt-code'), code.toLowerCase());
    await click(buttonIn(panel('receipt'), 'Check status'));
    await waitFor(() => text('receipt').includes('Status: Submitted'), 'receipt status');
    await click(buttonIn(panel('receipt'), 'Delete this submission'));
    expect(text('receipt')).toContain('Delete this submission and everything in it now?');
    expect(document.activeElement.textContent).toBe('Keep it');
    await click(buttonIn(panel('receipt'), 'Yes, delete'));
    await waitFor(() => text('receipt').includes('The submission was deleted.'), 'deleted');
    await click(buttonIn(panel('receipt'), 'Check status'));
    await waitFor(() => text('receipt').includes('Not found.'), 'gone');
  });

  it('shows the auditor a verified, value-free audit log', async () => {
    await render();
    await startReview('manual');
    await fillManualCertificate();
    await click(submitButton());
    await waitFor(() => text('review').includes('Reference: FRV-'), 'submitted');
    await switchActor('auditor');
    await openTab('audit');
    await waitFor(() => text('audit').includes('Hash chain intact for the entries shown.'), 'audit log');
    expect(text('audit')).toContain('submitted');
    expect(text('audit')).not.toContain('Demo Person');
    expect(text('audit')).not.toContain('House 1');
  });

  it('switches the whole page to Hindi, including bands and field labels', async () => {
    await render();
    await setValue(container.querySelector('#fr-language'), 'hi');
    expect(container.querySelector('h1').textContent).toBe('सरकारी फ़ॉर्म की जाँच करें');
    expect(container.querySelector('.fr-page').getAttribute('lang')).toBe('hi');
    await chooseSource('sample');
    await click(buttonIn(panel('review'), 'जाँच शुरू करें'));
    await waitFor(() => container.querySelector('#fr-review-heading'), 'review in Hindi');
    expect(card('applicantName').querySelector('legend').textContent).toContain('आवेदक का नाम');
    expect(card('applicantName').textContent).toContain('उच्च भरोसा');
    await click(buttonIn(card('guardianName'), 'जैसा दिखा वैसा पुष्टि करें'));
    await waitFor(() => liveRegion().textContent.includes('पुष्टि हुई।'), 'Hindi announcement');
    expect(liveRegion().textContent).toContain('मान:');
  });

  it('gives every control a label and points descriptions at existing elements', async () => {
    await render();
    await startReview('sample');
    const controls = [...container.querySelectorAll('input, select')].filter((el) => !el.closest('[hidden]'));
    expect(controls.length).toBeGreaterThan(12);
    for (const el of controls) {
      const labelled = (el.id && container.querySelector(`label[for="${el.id}"]`)) || el.closest('label');
      expect(labelled, `label for ${el.id || el.name}`).toBeTruthy();
    }
    for (const el of container.querySelectorAll('[aria-describedby]')) {
      for (const id of el.getAttribute('aria-describedby').split(' ')) expect(document.getElementById(id), `described by ${id}`).not.toBeNull();
    }
    for (const fs of container.querySelectorAll('fieldset')) expect(fs.querySelector('legend')).not.toBeNull();
    expect(liveRegion().getAttribute('role')).toBe('status');
    const badge = card('guardianName').querySelector('.fr-badge-band');
    expect(badge.textContent).toBe('Low confidence, please check carefully');
  });
});

describe('FormOcrReviewWorkspace live mode', () => {
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const config = { ok: true, service: 'form-ocr-review', retentionDays: 30, storage: { available: true, mode: 'firestore' }, forms: [], languages: ['en', 'hi', 'bn', 'ta'] };

  beforeEach(() => {
    mocks.auth = { isClerkConfigured: true, getSessionToken: async () => 'session-token-1', user: { id: 'user_1' } };
    document.cookie = 'csrf_token=csrf-abc123';
  });

  it('sends the session token and CSRF header and shows the server role', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/form-ocr-review') return json(200, config);
      if (url === '/api/form-ocr-review/me') return json(200, { ok: true, actor: { ref: 'act-1', role: 'officer', jurisdiction: 'IN-KA' }, permissions: ['submit', 'list_own', 'list_queue', 'view_values', 'set_status', 'analytics', 'purge'], retentionDays: 30, storage: 'firestore', sealing: 'aes-256-gcm' });
      if (url.startsWith('/api/form-ocr-review/queue')) return json(200, { ok: true, submissions: [] });
      return json(404, { ok: false, code: 'not_found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    await render();
    expect(text()).toContain('Live service. Submissions are stored encrypted on the server for 30 days at most.');
    expect(text()).toContain('Signed in as officer for Karnataka.');
    expect(container.querySelector('#fr-demo-actor')).toBeNull();
    const meCall = fetchMock.mock.calls.find(([url]) => url === '/api/form-ocr-review/me');
    expect(meCall[1].headers.Authorization).toBe('Bearer session-token-1');
    expect(meCall[1].headers['X-CSRF-Token']).toBe('csrf-abc123');
    const configCall = fetchMock.mock.calls.find(([url]) => url === '/api/form-ocr-review');
    expect(configCall[1].headers.Authorization).toBeUndefined();
    await openTab('queue');
    await waitFor(() => text('queue').includes('No submissions here.'), 'empty queue');
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/form-ocr-review/queue')).toBe(true);
  });

  it('asks a signed-out visitor to sign in and offers the demo instead', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url === '/api/form-ocr-review' ? json(200, config) : json(401, { ok: false, code: 'authentication_required' }))));
    await render();
    expect(text()).toContain('Sign in to submit a form and follow its status.');
    expect([...container.querySelectorAll('[role="tab"]')].map((b) => b.textContent)).toEqual(['Review a form', 'Check a receipt']);
    await click(buttonIn(container, 'Use demo mode'));
    await waitFor(() => text().includes('Demo mode. Synthetic data'), 'demo mode');
    expect(container.querySelector('#fr-demo-actor')).not.toBeNull();
    expect(buttonIn(container, 'Leave demo mode')).toBeTruthy();
  });

  it('explains an unreachable service and retries', async () => {
    let up = false;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (!up) throw new TypeError('offline');
      return url === '/api/form-ocr-review' ? json(200, config) : json(401, { ok: false, code: 'authentication_required' });
    }));
    await act(async () => root.render(<FormOcrReviewWorkspace />));
    await waitFor(() => text().includes('could not be reached'), 'unavailable');
    expect(text()).toContain('No connection. Check your internet and try again.');
    up = true;
    await click(buttonIn(container, 'Try again'));
    await waitFor(() => text().includes('Sign in to submit a form'), 'recovered');
  });

  it('maps a server-side not-ready answer back to the fields', async () => {
    const fetchMock = vi.fn(async (url, init) => {
      if (url === '/api/form-ocr-review') return json(200, config);
      if (url === '/api/form-ocr-review/me') return json(200, { ok: true, actor: { ref: 'act-2', role: 'citizen', jurisdiction: '' }, permissions: ['submit', 'list_own'], retentionDays: 30, storage: 'firestore', sealing: 'aes-256-gcm' });
      if (url === '/api/form-ocr-review/submissions' && init.method === 'POST') return json(422, { ok: false, code: 'not_ready', unreviewed: ['applicantName'], unacknowledged: [] });
      return json(200, { ok: true, submissions: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    await render();
    await startReview('manual');
    await fillManualCertificate();
    expect(container.querySelector('.fr-submit').textContent).toContain('Also add it to my application tracker on this device');
    await click(submitButton());
    await waitFor(() => text('review').includes('The server found points that still need a decision:'), 'server not ready');
    expect(panel('review').querySelector('[role="alert"]').textContent).toContain('Applicant name');
    const post = fetchMock.mock.calls.find(([url, init]) => url === '/api/form-ocr-review/submissions' && init.method === 'POST');
    const body = JSON.parse(post[1].body);
    expect(Object.keys(body).sort()).toEqual(['acknowledged', 'clientSubmissionId', 'formId', 'formVersion', 'language', 'mode', 'values']);
    expect(body.mode).toBe('manual');
    expect(post[1].headers.Authorization).toBe('Bearer session-token-1');
    expect(post[1].headers['X-CSRF-Token']).toBe('csrf-abc123');
    // The review stays open so the applicant can fix it and resend with the same id.
    expect(card('applicantName')).not.toBeNull();
  });
});
