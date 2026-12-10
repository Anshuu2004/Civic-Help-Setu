// @vitest-environment jsdom
/**
 * Issuer and log-administrator dashboard (#2757): demo workflow for every role (issue,
 * revoke, replace, cross-office refusal, auditor view) and live mode against the real API
 * handler (session token and CSRF header, missing role, refused personal data).
 * Offices, documents, accounts and keys are SYNTHETIC; keys are generated per run.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoDocumentLogClient, createHttpDocumentLogClient } from '../services/documentVerificationClient.js';
import { createDocumentVerificationHandler } from '../../api/_lib/handlers/document-verification.js';
import { createMemoryDocumentLogStore } from '../services/documentTransparencyLogMemoryStore.js';
import { resetDocumentLogKeysForTests } from '../../api/_lib/documentLogSigning.js';
import { createRateLimiter } from '../../api/_lib/abuseGuard.js';

const mocks = vi.hoisted(() => ({ auth: { isClerkConfigured: false, getSessionToken: null, user: null } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth, useOptionalAuth: () => mocks.auth }));

import DocumentIssuerWorkspace from './DocumentIssuerWorkspace.jsx';

const H = (n) => n.toString(16).padStart(2, '0').repeat(32);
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
  document.cookie = 'csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function waitFor(check, label = 'condition') {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}; page text: ${container.textContent.slice(0, 900)}`);
}
const text = () => container.textContent;
const findButton = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label) || null;
const button = (label) => {
  const found = findButton(label);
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
const $ = (sel) => container.querySelector(sel);
const render = async (props) => {
  await act(async () => root.render(<MemoryRouter><DocumentIssuerWorkspace {...props} /></MemoryRouter>));
};
const waitReady = (label) => waitFor(() => text().includes('Working as'), label);
const switchActor = async (key, expected) => {
  await setValue($('#di-demo-actor'), key);
  await waitFor(() => text().includes(expected), key);
};

describe('demo mode', () => {
  it('lets an issuer record, revoke and replace its own documents with reasons', async () => {
    await render({ demoClientFactory: () => createDemoDocumentLogClient() });
    await waitReady('ready');
    expect($('h1').textContent).toBe('Document records dashboard');
    expect(text()).toContain('Demo mode: synthetic offices');
    expect(text()).toContain('Working as issuer for Demo Municipal Office A (synthetic).');
    expect($('[role="region"][aria-label="Records"]').getAttribute('tabindex')).toBe('0');
    for (const id of ['di-issue-doc-file', 'di-issue-doc-text', 'di-issue-type', 'di-issue-date', 'di-issue-ref', 'di-issue-nonce', 'di-revoke-doc-text', 'di-revoke-reason-code', 'di-revoke-reason-text', 'di-replace-old']) {
      expect(container.querySelector(`label[for="${id}"]`), id).not.toBeNull();
    }
    expect(findButton('Record rotation')).toBeNull();

    await setValue($('#di-issue-doc-text'), H(1));
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Confirm that the document carries a random number'), 'nonce');

    await act(async () => { $('#di-issue-nonce').click(); });
    await setValue($('#di-issue-ref'), 'call 9876543210');
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Remove personal details'), 'pii');

    await setValue($('#di-issue-ref'), 'OFFICE-REF-2026-17');
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Recorded as entry 5.'), 'issued');
    await waitFor(() => text().includes(H(1)), 'listed');

    await setValue($('#di-revoke-doc-text'), H(1));
    await setValue($('#di-revoke-reason-code'), 'issued_in_error');
    await setValue($('#di-revoke-reason-text'), 'Wrong date printed.');
    await click(button('Revoke record'));
    await waitFor(() => text().includes('Revocation recorded as entry 6.'), 'revoked');
    await waitFor(() => text().includes('issued in error: Wrong date printed.'), 'reason listed');

    await setValue($('#di-issue-doc-text'), H(2));
    await act(async () => { $('#di-issue-nonce').click(); });
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Recorded as entry 7.'), 'issued 2');
    await setValue($('#di-replace-old'), H(2));
    await setValue($('#di-replace-new-text'), H(3));
    await setValue($('#di-replace-reason-text'), 'Corrected copy.');
    await act(async () => { $('#di-replace-nonce').click(); });
    await click(button('Replace record'));
    await waitFor(() => text().includes('Replacement recorded as entry 8.'), 'replaced');
    expect(document.querySelector('[role="status"]')).not.toBeNull();
  });

  it('refuses another office’s records, and gives auditors and administrators their own views', async () => {
    await render({ demoClientFactory: () => createDemoDocumentLogClient() });
    await waitReady('ready');
    await setValue($('#di-issue-doc-text'), H(9));
    await act(async () => { $('#di-issue-nonce').click(); });
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Recorded as entry 5.'), 'issued');

    await switchActor('issuer_b', 'Working as issuer for Demo Revenue Office B (synthetic).');
    expect(text()).toContain('No records yet.');
    expect([...$('#di-issue-type').options].map((o) => o.value)).toEqual(['residence_certificate', 'income_certificate', 'caste_certificate']);
    await setValue($('#di-revoke-doc-text'), H(9));
    await setValue($('#di-revoke-reason-text'), 'Not ours.');
    await click(button('Revoke record'));
    await waitFor(() => text().includes('Your role cannot do this, or the record belongs to another office.'), 'refused');

    await switchActor('auditor', 'Working as auditor (read only).');
    expect(findButton('Record fingerprint')).toBeNull();
    expect(findButton('Revoke record')).toBeNull();
    await waitFor(() => $('[role="region"][aria-label="Audit trail"]'), 'audit table');
    expect($('[role="region"][aria-label="Audit trail"]').textContent).toContain('denied');
    expect(text()).toContain(H(9));

    await switchActor('log_admin', 'Working as log administrator.');
    expect(findButton('Record fingerprint')).toBeNull();
    expect(findButton('Record rotation')).not.toBeNull();
    await setValue($('#di-revoke-doc-text'), H(9));
    await setValue($('#di-revoke-reason-code'), 'court_or_legal_order');
    await setValue($('#di-revoke-reason-text'), 'Order received by the office.');
    await click(button('Revoke record'));
    await waitFor(() => text().includes('Revocation recorded as entry 6.'), 'admin revoke');
  });
});

describe('live mode against the API handler', () => {
  let env;
  beforeAll(async () => {
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const publicKeyHex = Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
    env = {
      DOCUMENT_LOG_ACTOR_SALT: 'synthetic-page-salt-0123456789',
      DOCUMENT_LOG_SIGNING_KEY: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: jwk.d, x: jwk.x, kid: 'synthetic-dash-key' }),
      DOCUMENT_LOG_PUBLIC_KEYRING: JSON.stringify([{ keyId: 'synthetic-dash-key', publicKeyHex, validFrom: '2026-01-01T00:00:00Z' }]),
    };
  });

  const ACCOUNTS = {
    'tok-synthetic-issuer': { actorId: 'user_synthetic_issuer', logRole: 'issuer', issuerId: 'demo-municipal-office-a' },
    'tok-synthetic-citizen': { actorId: 'user_synthetic_citizen', logRole: null, issuerId: null },
  };
  function setup(token) {
    resetDocumentLogKeysForTests();
    const store = createMemoryDocumentLogStore();
    const handler = createDocumentVerificationHandler({
      verifyActor: async (req) => {
        const account = ACCOUNTS[(req.headers.authorization || '').replace(/^Bearer /, '')];
        return account ? { ok: true, ...account } : { ok: false, status: 401, error: 'authentication_required' };
      },
      getStore: async () => store,
      rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
      env,
    });
    const requests = [];
    const fetchImpl = async (url, init = {}) => {
      requests.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
      const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      const res = {
        statusCode: 200, body: null,
        setHeader() {}, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; return this; }, end() { return this; },
      };
      await handler({ method: init.method || 'GET', url, headers, body: init.body }, res);
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => res.body };
    };
    return { store, requests, client: createHttpDocumentLogClient({ getToken: async () => token, fetchImpl }) };
  }

  it('records through the API with the session token and CSRF header, and keeps account ids out', async () => {
    document.cookie = 'csrf_token=csrf-synthetic-123';
    const { store, requests, client } = setup('tok-synthetic-issuer');
    await render({ liveClient: client });
    await waitReady('ready');
    expect(text()).not.toContain('Demo mode');
    expect(text()).toContain('No records yet.');
    await setValue($('#di-issue-doc-text'), H(4));
    await act(async () => { $('#di-issue-nonce').click(); });
    await click(button('Record fingerprint'));
    await waitFor(() => text().includes('Recorded as entry 0.'), 'issued');
    await waitFor(() => text().includes(H(4)), 'listed');
    const post = requests.find((r) => r.method === 'POST');
    expect(post.url).toBe('/api/document-verification/issue');
    expect(post.headers.Authorization).toBe('Bearer tok-synthetic-issuer');
    expect(post.headers['X-CSRF-Token']).toBe('csrf-synthetic-123');
    expect(JSON.parse(post.body)).toEqual({ docHash: H(4), docType: 'birth_certificate', issuedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), nonceAttested: true });
    expect(JSON.stringify(await store.readRecords(0, 10))).not.toContain('user_synthetic');
    expect(text()).not.toContain('user_synthetic');
  });

  it('explains a missing role and a missing session', async () => {
    const noRole = setup('tok-synthetic-citizen');
    await render({ liveClient: noRole.client });
    await waitFor(() => text().includes('Your account has no document log role.'), 'no role');
    expect(findButton('Record fingerprint')).toBeNull();
    expect(findButton('Try it with demo data')).not.toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    const signedOut = setup(null);
    await render({ liveClient: signedOut.client });
    await waitFor(() => text().includes('Sign in with an issuer'), 'sign in');
  });
});
