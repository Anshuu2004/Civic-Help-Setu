// @vitest-environment jsdom
/**
 * Citizen document check page (#2757): unavailable log and fallback, demo samples for every
 * outcome with non-accusing wording, local hashing against the real API handler (only a
 * 4-character prefix leaves the page), form errors, focus and language switching.
 * Offices, documents, accounts and keys are SYNTHETIC; keys are generated per run.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { createHash } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import DocumentVerificationWorkspace from './DocumentVerificationWorkspace.jsx';
import { createDemoDocumentLogClient, createHttpDocumentLogClient } from '../services/documentVerificationClient.js';
import { createDocumentVerificationHandler } from '../../api/_lib/handlers/document-verification.js';
import { createMemoryDocumentLogStore } from '../services/documentTransparencyLogMemoryStore.js';
import { resetDocumentLogKeysForTests } from '../../api/_lib/documentLogSigning.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

let container;
let root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function waitFor(check, label = 'condition') {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 800)}`);
}
const text = () => container.textContent;
const button = (label) => {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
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
const chooseFile = async (el, file) => {
  await act(async () => {
    Object.defineProperty(el, 'files', { value: [file], configurable: true });
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const resultTitle = () => container.querySelector('#dv-result-title');
const render = async (props) => {
  await act(async () => root.render(<MemoryRouter><DocumentVerificationWorkspace mirrorClient={null} pinnedKeys={null} {...props} /></MemoryRouter>));
};
const failingClient = () => createHttpDocumentLogClient({ fetchImpl: async () => { throw new Error('offline'); } });

describe('when the log cannot be reached', () => {
  it('says so, points to the issuing office, and offers the synthetic demo', async () => {
    await render({ liveClient: failingClient(), demoClientFactory: () => createDemoDocumentLogClient() });
    await waitFor(() => text().includes('cannot be reached'), 'unavailable');
    expect(container.querySelector('h1').textContent).toBe('Check a document against its issuer’s record');
    expect(text()).toContain('This check is optional.');
    expect(text()).toContain('never uploaded');
    expect(text()).toContain('Confirm with the issuing office');
    expect(container.querySelector('a[href="/document-authenticity"]')).not.toBeNull();
    expect(container.querySelector('form')).toBeNull();
    await click(button('Try it with demo data'));
    await waitFor(() => text().includes('Synthetic samples'), 'demo');
    expect(text()).toContain('Demo mode: synthetic offices');
    expect(container.querySelector('#dv-doc-file').getAttribute('type')).toBe('file');
    expect(container.querySelector('label[for="dv-doc-text"]')).not.toBeNull();
    expect(container.querySelector('label[for="dv-issuer"]')).not.toBeNull();
  });
});

describe('when the API path serves the app instead of the log', () => {
  it('treats an HTML answer as unavailable instead of an empty log', async () => {
    const htmlClient = createHttpDocumentLogClient({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } }) });
    expect(await htmlClient.config()).toMatchObject({ ok: false, code: 'invalid_response' });
    await render({ liveClient: htmlClient, demoClientFactory: () => createDemoDocumentLogClient() });
    await waitFor(() => text().includes('cannot be reached'), 'unavailable');
    expect(container.querySelector('form')).toBeNull();
  });
});

describe('demo samples', () => {
  const expected = {
    'Current record': ['Matches a current record', 'Demo Municipal Office A (synthetic)'],
    'Revoked record': ['The issuing office revoked this record', 'issued in error'],
    'Replaced record': ['A newer document replaces this one', 'Ask the issuing office for the current copy'],
    'No record': ['No record found', 'That does not mean the document is false'],
    'Stale log view': ['The log view is out of date', 'more than 24 hours old'],
  };

  it('explains every outcome without calling a document forged, and moves focus to the result', async () => {
    await render({ liveClient: failingClient(), demoClientFactory: () => createDemoDocumentLogClient() });
    await waitFor(() => text().includes('Try it with demo data'), 'unavailable');
    await click(button('Try it with demo data'));
    await waitFor(() => text().includes('Synthetic samples'), 'demo');
    for (const [label, [title, detail]] of Object.entries(expected)) {
      await click(button(label));
      await waitFor(() => resultTitle() && resultTitle().textContent === title, label);
      expect(text()).toContain(detail);
      expect(document.activeElement).toBe(resultTitle());
      expect(text()).toContain('not a legal decision');
      expect(text()).not.toMatch(/forg|fake|fraud/i);
      const fallback = container.querySelector('#dv-fallback-title');
      if (label === 'Current record') expect(fallback).toBeNull();
      else expect(fallback.textContent).toBe('Confirm with the issuing office');
    }
    expect(text()).toContain('synthetic demo office');
  });

  it('flags a record from a different office than the one expected', async () => {
    await render({ liveClient: failingClient(), demoClientFactory: () => createDemoDocumentLogClient() });
    await waitFor(() => text().includes('Try it with demo data'), 'unavailable');
    await click(button('Try it with demo data'));
    await waitFor(() => text().includes('Synthetic samples'), 'demo');
    await setValue(container.querySelector('#dv-issuer'), 'demo-revenue-office-b');
    await click(button('Current record'));
    await waitFor(() => resultTitle() && resultTitle().textContent === 'Recorded by a different office', 'mismatch');
  });
});

describe('live check against the API handler', () => {
  const H = (n) => n.toString(16).padStart(2, '0').repeat(32);
  let env;
  beforeAll(async () => {
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const publicKeyHex = Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
    env = {
      DOCUMENT_LOG_ACTOR_SALT: 'synthetic-page-salt-0123456789',
      DOCUMENT_LOG_SIGNING_KEY: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: jwk.d, x: jwk.x, kid: 'synthetic-page-key' }),
      DOCUMENT_LOG_PUBLIC_KEYRING: JSON.stringify([{ keyId: 'synthetic-page-key', publicKeyHex, validFrom: '2026-01-01T00:00:00Z' }]),
    };
  });

  function setup() {
    resetDocumentLogKeysForTests();
    const store = createMemoryDocumentLogStore();
    const handler = createDocumentVerificationHandler({
      verifyActor: async (req) => (req.headers.authorization === 'Bearer tok-synthetic-issuer' ? { ok: true, actorId: 'user_synthetic', logRole: 'issuer', issuerId: 'demo-municipal-office-a' } : { ok: false, status: 401, error: 'authentication_required' }),
      getStore: async () => store,
      rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
      env,
    });
    const requests = [];
    const fetchImpl = async (url, init = {}) => {
      requests.push({ url, method: init.method || 'GET', headers: init.headers || null, body: init.body });
      const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      const res = {
        statusCode: 200, body: null, headers: {},
        setHeader() {}, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; return this; }, end() { return this; },
      };
      await handler({ method: init.method || 'GET', url, headers, body: init.body }, res);
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.body };
    };
    return {
      requests,
      client: createHttpDocumentLogClient({ fetchImpl }),
      issuerClient: createHttpDocumentLogClient({ getToken: async () => 'tok-synthetic-issuer', fetchImpl }),
    };
  }

  it('fingerprints the chosen file in the page and sends only a 4-character prefix', async () => {
    const { requests, client, issuerClient } = setup();
    const bytes = new TextEncoder().encode('SYNTHETIC CERTIFICATE | nonce:4f1c2a9e0b7d6c5a3e2f1d0c9b8a7f6e');
    const docHash = createHash('sha256').update(bytes).digest('hex');
    expect(await issuerClient.issue({ docHash, docType: 'birth_certificate', issuedAt: '2026-12-01', nonceAttested: true })).toMatchObject({ ok: true, status: 201 });
    requests.length = 0;

    await render({ liveClient: client, mirrorClient: client });
    await waitFor(() => container.querySelector('form'), 'form');
    await chooseFile(container.querySelector('#dv-doc-file'), new File([bytes], 'certificate.pdf', { type: 'application/pdf' }));
    await click(button('Check document'));
    await waitFor(() => resultTitle() && resultTitle().textContent === 'Matches a current record', 'valid');
    expect(text()).toContain('Demo Municipal Office A (synthetic)');
    expect(text()).toContain(docHash);
    expect(text()).toContain('The signing key came from the log server.');
    expect(text()).toContain('An independent mirror agrees with this view.');

    const prefixes = requests.filter((r) => r.url.includes('/lookup')).map((r) => new URL(r.url, 'http://localhost').searchParams.get('prefix'));
    expect(prefixes).toEqual([docHash.slice(0, 4)]);
    for (const r of requests) {
      expect(r.method).toBe('GET');
      expect(r.body).toBeUndefined();
      expect(r.headers).toBeNull();
      expect(r.url).not.toContain(docHash.slice(0, 8));
    }
  });

  it('shows a fingerprint error for bad text input', async () => {
    const { client } = setup();
    await render({ liveClient: client });
    await waitFor(() => container.querySelector('form'), 'form');
    await setValue(container.querySelector('#dv-doc-text'), 'abc');
    await click(button('Check document'));
    await waitFor(() => container.querySelector('#dv-form-error'), 'error');
    expect(container.querySelector('#dv-form-error').textContent).toBe('A fingerprint has 64 characters using 0-9 and a-f.');
    expect(container.querySelector('#dv-doc-text').getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('#dv-doc-text').getAttribute('aria-describedby')).toBe('dv-form-error');
    await setValue(container.querySelector('#dv-doc-text'), H(1));
    await click(button('Check document'));
    await waitFor(() => resultTitle() && resultTitle().textContent === 'No record found', 'unknown');
  });
});

describe('languages', () => {
  it('switches the page to Hindi', async () => {
    await render({ liveClient: failingClient(), demoClientFactory: () => createDemoDocumentLogClient() });
    await waitFor(() => text().includes('cannot be reached'), 'unavailable');
    await setValue(container.querySelector('#dv-language'), 'hi');
    expect(container.querySelector('h1').textContent).toBe('जारी करने वाले कार्यालय के रिकॉर्ड से दस्तावेज़ जाँचें');
    expect(container.querySelector('[lang="hi"]')).not.toBeNull();
    expect(container.querySelector('label[for="dv-language"]').textContent.trim()).toBe('भाषा');
  });
});
