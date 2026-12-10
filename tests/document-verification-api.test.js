// @vitest-environment node
/* global process, Buffer */
/**
 * /api/document-verification (#2757): authentication, roles, security rules, key custody,
 * fail-closed production behaviour, read-only mirror mode and routing.
 * Accounts, offices, documents and keys are SYNTHETIC; keys are generated per run.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import apiRouter, { createApiDispatcher } from '../api/[...path].js';
import { withRequestSecurity } from '../api/_lib/requestSecurity.js';
import { createDocumentVerificationHandler, defaultVerifyDocumentLogActor } from '../api/_lib/handlers/document-verification.js';
import { createMemoryDocumentLogStore } from '../api/_lib/documentTransparencyLogStore.js';
import { loadDocumentLogKeys, resetDocumentLogKeysForTests } from '../api/_lib/documentLogSigning.js';
import { createRateLimiter } from '../api/_lib/abuseGuard.js';
import { createKeyring, verifyProofBundle, verifySignedHead } from '../src/services/documentTransparencyLogService.js';
import { createDocumentVerificationWorkflow, syncMirrorFromPrimary } from '../src/services/documentVerificationWorkflow.js';

const clerk = vi.hoisted(() => ({ verifyToken: null, getUser: null }));
vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => clerk.verifyToken(...args),
  createClerkClient: () => ({ users: { getUser: (...args) => clerk.getUser(...args) } }),
}));

const T0 = Date.parse('2026-12-09T10:00:00Z');
const H = (n) => n.toString(16).padStart(2, '0').repeat(32);
const SALT = 'synthetic-actor-salt-0123456789';
const ACCOUNTS = {
  'tok-issuer-a': { actorId: 'user_issuer_a', logRole: 'issuer', issuerId: 'demo-municipal-office-a' },
  'tok-issuer-b': { actorId: 'user_issuer_b', logRole: 'issuer', issuerId: 'demo-revenue-office-b' },
  'tok-admin-1': { actorId: 'user_log_admin', logRole: 'log_admin', issuerId: null },
  'tok-auditor': { actorId: 'user_auditor', logRole: 'auditor', issuerId: null },
  'tok-citizen': { actorId: 'user_citizen', logRole: null, issuerId: null },
};
const verifyActor = async (req) => {
  const token = (req.headers?.authorization || '').replace(/^Bearer /, '');
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  return ACCOUNTS[token] ? { ok: true, ...ACCOUNTS[token] } : { ok: false, status: 401, error: 'invalid_token' };
};

function res() {
  return {
    statusCode: 200, body: null, headers: {}, writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.writableEnded = true; return this; },
    end() { this.writableEnded = true; return this; },
  };
}

const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
async function makeKey(kid) {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { kid, jwk: JSON.stringify({ kty: 'OKP', crv: 'Ed25519', d: jwk.d, x: jwk.x, kid }), d: jwk.d, x: b64u(raw), publicKeyHex: Buffer.from(raw).toString('hex') };
}

let k1;
let k2;
beforeAll(async () => {
  k1 = await makeKey('synthetic-2026-a');
  k2 = await makeKey('synthetic-2026-b');
});

const keyringEnv = (...entries) => JSON.stringify(entries);
const entry = (k, extra = {}) => ({ keyId: k.kid, publicKeyHex: k.publicKeyHex, validFrom: '2026-12-01T00:00:00Z', ...extra });
const baseEnv = () => ({ DOCUMENT_LOG_ACTOR_SALT: SALT, DOCUMENT_LOG_SIGNING_KEY: k1.jwk, DOCUMENT_LOG_PUBLIC_KEYRING: keyringEnv(entry(k1)) });

let store;
let handler;
let clock;
const make = (over = {}) => createDocumentVerificationHandler({
  verifyActor,
  getStore: async () => store,
  rateLimiter: createRateLimiter({ limit: 1000, windowMs: 60000 }),
  nowMs: () => clock,
  env: baseEnv(),
  ...over,
});
const call = async (method, path, { token, body, h = handler, headers = {} } = {}) => {
  const r = res();
  await h({ method, url: `/api/document-verification${path}`, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body }, r);
  return r;
};
const issue = (docHash, docType = 'birth_certificate') => ({ docHash, docType, issuedAt: '2026-12-01', nonceAttested: true });

async function citizenCheck(docHash, h = handler) {
  const keys = (await call('GET', '/keys', { h })).body.keys;
  const look = (await call('GET', `/lookup?prefix=${docHash.slice(0, 4)}`, { h })).body;
  const bundle = look.bundles.find((b) => b.docHash === docHash) || { docHash, head: { ...look.signedHead.head }, items: [] };
  return verifyProofBundle({ docHash }, bundle, look.signedHead, createKeyring(keys), { now: clock });
}

beforeEach(() => {
  resetDocumentLogKeysForTests();
  store = createMemoryDocumentLogStore();
  clock = T0;
  handler = make();
});

describe('public read-only endpoints', () => {
  it('serves health, issuers and reason codes without sign-in and without records', async () => {
    const r = await call('GET', '');
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toMatchObject({ service: 'document-verification', mode: 'primary', lookupPrefixLength: 4, writesEnabled: true });
    expect(r.body.issuers.every((i) => i.synthetic && /synthetic/i.test(i.name))).toBe(true);
    expect(r.body.reasonCodes).toContain('superseded');
  });

  it('publishes only public keys, with fingerprints for people to compare', async () => {
    const r = await call('GET', '/keys');
    expect(r.body.keys).toEqual([{ keyId: k1.kid, publicKeyHex: k1.publicKeyHex, validFrom: '2026-12-01T00:00:00Z', validTo: null, compromisedFrom: null }]);
    expect(r.body.fingerprints[0].fingerprint).toMatch(/^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
    expect(r.body.ephemeral).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain(k1.d);
  });

  it('answers lookups by prefix only and checks out with the published keyring', async () => {
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) })).statusCode).toBe(201);
    expect(await citizenCheck(H(1))).toMatchObject({ valid: true, status: 'valid', issuer: 'demo-municipal-office-a' });
    expect((await call('GET', '/lookup?prefix=xy')).body.code).toBe('invalid_prefix');
    const head = (await call('GET', '/head')).body.signedHead;
    expect(await verifySignedHead(head, createKeyring([entry(k1)]))).toEqual({ ok: true, reason: null });
    const exported = (await call('GET', '/export?from=0&limit=10')).body;
    expect(exported.entries).toHaveLength(1);
    expect((await call('GET', '/checkpoints?from=0')).body.checkpoints.length).toBeGreaterThan(0);
    expect((await call('GET', '/consistency?from=0')).body).toMatchObject({ ok: true, oldSize: 0, newSize: 1 });
    expect((await call('GET', '/export?from=-1')).statusCode).toBe(400);
  });
});

describe('signed-in workflow', () => {
  it('requires a verified session and a log role', async () => {
    for (const [method, path] of [['GET', '/me'], ['GET', '/records'], ['GET', '/audit'], ['POST', '/issue'], ['POST', '/revoke'], ['POST', '/replace'], ['POST', '/key-rotation']]) {
      expect((await call(method, path)).statusCode).toBe(401);
      expect((await call(method, path, { token: 'tok-unknown' })).statusCode).toBe(401);
      const citizen = await call(method, path, { token: 'tok-citizen' });
      expect(citizen.statusCode).toBe(403);
      expect(citizen.body.code).toBe('log_role_required');
    }
  });

  it('runs issue, revoke and replace with roles, ownership and traceable reasons', async () => {
    const me = await call('GET', '/me', { token: 'tok-issuer-a' });
    expect(me.body.actor).toMatchObject({ role: 'issuer', issuerId: 'demo-municipal-office-a', permissions: ['view_own', 'issue', 'revoke_own', 'replace_own'] });
    expect(me.body.storage).toBe('memory');
    expect(JSON.stringify(me.body)).not.toContain('user_issuer_a');

    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) })).statusCode).toBe(201);
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) })).body).toMatchObject({ ok: true, duplicate: true });
    expect((await call('POST', '/issue', { token: 'tok-issuer-b', body: issue(H(1), 'income_certificate') })).statusCode).toBe(409);
    expect((await call('POST', '/issue', { token: 'tok-auditor', body: issue(H(2)) })).statusCode).toBe(403);
    expect((await call('POST', '/revoke', { token: 'tok-issuer-b', body: { docHash: H(1), reasonCode: 'other', reasonText: 'Not ours.' } })).body.code).toBe('forbidden');
    expect((await call('POST', '/revoke', { token: 'tok-issuer-a', body: { docHash: H(9), reasonCode: 'other', reasonText: 'Synthetic.' } })).statusCode).toBe(404);

    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(2), 'trade_licence') })).statusCode).toBe(201);
    const replaced = await call('POST', '/replace', { token: 'tok-issuer-a', body: { docHash: H(2), newDocHash: H(3), reasonCode: 'superseded', reasonText: 'Corrected copy.', nonceAttested: true } });
    expect(replaced.statusCode).toBe(201);
    expect(replaced.body.checkpoint).toBe('signed');
    const revoked = await call('POST', '/revoke', { token: 'tok-admin-1', body: { docHash: H(1), reasonCode: 'court_or_legal_order', reasonText: 'Order received by the office.' } });
    expect(revoked.statusCode).toBe(201);
    expect(await citizenCheck(H(1))).toMatchObject({ status: 'revoked', reason: { code: 'court_or_legal_order' } });
    expect(await citizenCheck(H(2))).toMatchObject({ status: 'replaced', replacedBy: H(3) });
    expect(await citizenCheck(H(3))).toMatchObject({ valid: true, status: 'valid' });

    const own = await call('GET', '/records', { token: 'tok-issuer-b' });
    expect(own.body.items).toEqual([]);
    const all = await call('GET', '/records?limit=2', { token: 'tok-auditor' });
    expect(all.body.items.map((r) => r.type)).toEqual(['revoke', 'replace']);
    expect(all.body.items[0].by).not.toBe(all.body.items[1].by);
    const audit = await call('GET', '/audit', { token: 'tok-auditor' });
    expect(audit.body.items.some((a) => a.outcome === 'denied' && a.action === 'revoke')).toBe(true);
    expect((await call('GET', '/audit', { token: 'tok-issuer-a' })).statusCode).toBe(403);
  });

  it('refuses personal data, document contents and malformed bodies without echoing them', async () => {
    for (const extra of [{ holderName: 'X' }, { fileContent: 'JVBERi0xLjQ=' }, { base64: 'AAAA' }, { meta: { email: 'a@b.co' } }]) {
      const r = await call('POST', '/issue', { token: 'tok-issuer-a', body: { ...issue(H(1)), ...extra } });
      expect(r.statusCode).toBe(400);
      expect(r.body).toEqual({ ok: false, code: 'personal_data_rejected', error: 'personal_data_rejected' });
    }
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) });
    const phone = await call('POST', '/revoke', { token: 'tok-issuer-a', body: { docHash: H(1), reasonCode: 'other', reasonText: 'call 9876543210' } });
    expect(phone.body.code).toBe('personal_data_rejected');
    expect(JSON.stringify(phone.body)).not.toContain('9876543210');
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: '{not json' })).body.code).toBe('invalid_body');
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: [1] })).body.code).toBe('invalid_body');
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: { docHash: 'a'.repeat(5000) } })).body.code).toBe('invalid_body');
    const missing = await call('POST', '/issue', { token: 'tok-issuer-a', body: { docHash: H(2), docType: 'birth_certificate' } });
    expect(missing.body).toMatchObject({ code: 'invalid_entry', errors: ['nonceAttested'] });
    expect((await store.getMeta()).size).toBe(1);
  });

  it('routes strictly and rate-limits', async () => {
    expect((await call('PUT', '/issue', { token: 'tok-issuer-a' })).statusCode).toBe(405);
    expect((await call('GET', '/issue', { token: 'tok-issuer-a' })).statusCode).toBe(405);
    expect((await call('GET', '/nothing-here')).statusCode).toBe(404);
    expect((await call('POST', '')).statusCode).toBe(404);
    expect((await call('GET', '/records/extra', { token: 'tok-auditor' })).statusCode).toBe(404);
    expect((await call('GET', '/bad%20segment')).statusCode).toBe(400);
    const limited = make({ rateLimiter: createRateLimiter({ limit: 2, windowMs: 60000 }) });
    await call('GET', '', { h: limited });
    await call('GET', '', { h: limited });
    const third = await call('GET', '', { h: limited });
    expect(third.statusCode).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
  });

  it('never stores or returns account ids', async () => {
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) });
    await call('POST', '/revoke', { token: 'tok-issuer-b', body: { docHash: H(1), reasonCode: 'other', reasonText: 'x' } });
    await call('POST', '/revoke', { token: 'tok-admin-1', body: { docHash: H(1), reasonCode: 'other', reasonText: 'Synthetic.' } });
    const stored = JSON.stringify([await store.readRecords(0, 10), await store.listAudit({}), await store.listCheckpoints(0, 10)]);
    expect(stored).not.toMatch(/user_/);
    for (const path of ['/export', '/checkpoints', '/head', `/lookup?prefix=${H(1).slice(0, 4)}`]) expect(JSON.stringify((await call('GET', path)).body)).not.toMatch(/user_/);
  });
});

describe('key custody and fail-closed deployment', () => {
  const prod = (extra = {}) => ({ NODE_ENV: 'production', ...baseEnv(), ...extra });

  it('refuses signed-in routes when deployed without a real actor salt', async () => {
    const h = make({ env: prod({ DOCUMENT_LOG_ACTOR_SALT: 'short' }) });
    expect((await call('GET', '/me', { token: 'tok-issuer-a', h })).body.code).toBe('actor_salt_not_configured');
    expect((await call('GET', '', { h })).statusCode).toBe(200);
  });

  it('does not write without a signing key when deployed, and never invents an ephemeral key there', async () => {
    const h = make({ env: prod({ DOCUMENT_LOG_SIGNING_KEY: '', DOCUMENT_LOG_ALLOW_SYNTHETIC_ISSUERS: 'true' }) });
    const keys = await call('GET', '/keys', { h });
    expect(keys.body).toMatchObject({ ephemeral: false, keyStatus: 'signing_unavailable' });
    const write = await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)), h });
    expect(write.statusCode).toBe(503);
    expect(write.body.code).toBe('signing_unavailable');
    expect((await call('GET', '/head', { h })).body.code).toBe('no_signed_head');
    expect((await call('GET', '', { h })).body.writesEnabled).toBe(false);
  });

  it('refuses synthetic offices in production unless explicitly allowed', async () => {
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)), h: make({ env: prod() }) })).body.code).toBe('synthetic_issuer_not_allowed');
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)), h: make({ env: prod({ DOCUMENT_LOG_ALLOW_SYNTHETIC_ISSUERS: 'true' }) }) })).statusCode).toBe(201);
  });

  it('refuses a signing key that is not the published one, or is malformed', async () => {
    for (const [env, code] of [
      [{ DOCUMENT_LOG_SIGNING_KEY: k2.jwk }, 'signing_key_not_in_keyring'],
      [{ DOCUMENT_LOG_PUBLIC_KEYRING: keyringEnv({ ...entry(k1), publicKeyHex: k2.publicKeyHex }) }, 'signing_key_not_in_keyring'],
      [{ DOCUMENT_LOG_SIGNING_KEY: '{"kty":"RSA"}' }, 'signing_key_invalid'],
      [{ DOCUMENT_LOG_SIGNING_KEY: 'not json' }, 'signing_key_invalid'],
      [{ DOCUMENT_LOG_PUBLIC_KEYRING: '[{"keyId":"x"}]' }, 'keyring_invalid'],
    ]) {
      resetDocumentLogKeysForTests();
      const h = make({ env: { ...baseEnv(), ...env } });
      expect((await call('GET', '/keys', { h })).body.keyStatus).toBe(code);
      const w = await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)), h });
      expect(w.statusCode).toBe(503);
    }
    expect((await store.getMeta()).size).toBe(0);
  });

  it('uses an ephemeral key only outside deployment, and says so', async () => {
    const h = make({ env: { DOCUMENT_LOG_ACTOR_SALT: SALT } });
    const keys = await call('GET', '/keys', { h });
    expect(keys.body.ephemeral).toBe(true);
    expect(keys.body.keys[0].keyId).toMatch(/^dev-ephemeral-/);
    expect((await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)), h })).statusCode).toBe(201);
  });

  it('follows the rotation procedure: publish the new key, switch the secret, record the rotation; old heads still verify', async () => {
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) });
    const oldHead = (await call('GET', '/head')).body.signedHead;
    clock += 3600 * 1000;
    const rotatedAt = new Date(clock).toISOString();
    const rotatedEnv = { ...baseEnv(), DOCUMENT_LOG_SIGNING_KEY: k2.jwk, DOCUMENT_LOG_PUBLIC_KEYRING: keyringEnv(entry(k1, { validTo: rotatedAt }), entry(k2, { validFrom: rotatedAt })) };
    const h = make({ env: rotatedEnv });
    const rec = await call('POST', '/key-rotation', { token: 'tok-admin-1', body: { oldKeyId: k1.kid, newKeyId: k2.kid, newPublicKey: k2.publicKeyHex }, h });
    expect(rec.statusCode).toBe(201);
    expect(rec.body.signedHead.head.keyId).toBe(k2.kid);
    const published = createKeyring(JSON.parse(rotatedEnv.DOCUMENT_LOG_PUBLIC_KEYRING));
    expect((await verifySignedHead(oldHead, published)).ok).toBe(true);
    expect((await verifySignedHead(rec.body.signedHead, published)).ok).toBe(true);
    expect((await call('POST', '/key-rotation', { token: 'tok-issuer-a', body: { oldKeyId: k1.kid, newKeyId: k2.kid, newPublicKey: k2.publicKeyHex }, h })).statusCode).toBe(403);
    expect(await citizenCheck(H(1), h)).toMatchObject({ valid: true });
  });

  it('answers 503 when storage is down or the stored log does not replay', async () => {
    const down = make({ getStore: async () => { throw new Error('no db'); } });
    expect((await call('GET', '/head', { h: down })).body.code).toBe('storage_unavailable');
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) });
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(2)) });
    const rows = await store.readRecords(0, 10);
    const tampered = { ...store, readRecords: async () => rows.map((r) => (r.seq === 0 ? { ...r, entry: { ...r.entry, docType: 'death_certificate' } } : r)) };
    const r = await call('GET', '/head', { h: make({ getStore: async () => tampered }) });
    expect(r.statusCode).toBe(503);
    expect(r.body.code).toBe('log_integrity_error');
  });

  it('validates a configured issuer registry and fails closed when it is invalid', async () => {
    const bad = make({ env: { ...baseEnv(), DOCUMENT_VERIFICATION_ISSUERS_JSON: '[{"id":"x"}]' } });
    expect((await call('GET', '', { h: bad })).body.code).toBe('issuer_registry_invalid');
    const realLooking = [{ id: 'office-1', name: 'Office One', status: 'active', docTypes: ['birth_certificate'], source: { url: 'https://records.example.gov.in/', checkedOn: '2026-12-01', authority: 'Example authority' } }];
    const good = make({ env: { ...baseEnv(), DOCUMENT_VERIFICATION_ISSUERS_JSON: JSON.stringify(realLooking) } });
    expect((await call('GET', '', { h: good })).body.issuers.map((i) => i.id)).toEqual(['office-1']);
  });
});

describe('read-only mirror deployment', () => {
  it('serves the primary’s signed heads and proofs and refuses every write', async () => {
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(1)) });
    await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(2)) });
    const primaryWf = createDocumentVerificationWorkflow({ store, nowMs: () => clock });
    const mirrorStore = createMemoryDocumentLogStore();
    const keyring = createKeyring([entry(k1)]);
    const synced = await syncMirrorFromPrimary({ store: mirrorStore, keyring, fetchCheckpoints: (f, l) => primaryWf.checkpointsPage(f, l), fetchEntries: (f, l) => primaryWf.exportPage(f, l) });
    expect(synced.ok).toBe(true);
    const mirror = make({ getStore: async () => mirrorStore, env: { DOCUMENT_LOG_MODE: 'mirror', DOCUMENT_LOG_PUBLIC_KEYRING: keyringEnv(entry(k1)) } });
    expect((await call('GET', '', { h: mirror })).body).toMatchObject({ mode: 'mirror', writesEnabled: false });
    expect((await call('GET', '/head', { h: mirror })).body.signedHead).toEqual((await call('GET', '/head')).body.signedHead);
    expect(await citizenCheck(H(2), mirror)).toMatchObject({ valid: true });
    const w = await call('POST', '/issue', { token: 'tok-issuer-a', body: issue(H(3)), h: mirror });
    expect(w.statusCode).toBe(405);
    expect(w.body.code).toBe('read_only_mirror');
    expect((await mirrorStore.getMeta()).size).toBe(2);
  });
});

describe('defaultVerifyDocumentLogActor (Clerk session + server metadata)', () => {
  const req = { headers: { authorization: 'Bearer synthetic-session-token' } };

  it('needs a bearer token and a configured secret', async () => {
    expect(await defaultVerifyDocumentLogActor({ headers: {} }, {})).toMatchObject({ ok: false, status: 401 });
    expect(await defaultVerifyDocumentLogActor(req, {})).toMatchObject({ ok: false, status: 503, error: 'authentication_not_configured' });
  });

  it('takes the role and issuer only from publicMetadata', async () => {
    const env = { CLERK_SECRET_KEY: 'sk_test_synthetic' };
    clerk.verifyToken = async () => ({ sub: 'user_synthetic_1' });
    clerk.getUser = async () => ({ publicMetadata: { documentLogRole: 'issuer', documentIssuerId: 'demo-municipal-office-a' } });
    expect(await defaultVerifyDocumentLogActor({ ...req, body: { role: 'log_admin' } }, env)).toEqual({ ok: true, actorId: 'user_synthetic_1', logRole: 'issuer', issuerId: 'demo-municipal-office-a' });
    clerk.getUser = async () => ({ publicMetadata: { role: 'admin', documentIssuerId: 'demo-municipal-office-a' } });
    expect(await defaultVerifyDocumentLogActor(req, env)).toMatchObject({ logRole: 'auditor', issuerId: null });
    clerk.getUser = async () => ({ publicMetadata: { role: 'citizen', documentLogRole: 'superuser' } });
    expect(await defaultVerifyDocumentLogActor(req, env)).toMatchObject({ ok: true, logRole: null });
    clerk.verifyToken = async () => { throw new Error('expired'); };
    expect(await defaultVerifyDocumentLogActor(req, env)).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });

  it('loads keys from the process environment by default', async () => {
    const saved = { ...process.env };
    try {
      delete process.env.NODE_ENV;
      delete process.env.VERCEL_ENV;
      process.env.DOCUMENT_LOG_SIGNING_KEY = k1.jwk;
      process.env.DOCUMENT_LOG_PUBLIC_KEYRING = keyringEnv(entry(k1));
      const loaded = await loadDocumentLogKeys();
      expect(loaded).toMatchObject({ error: null, ephemeral: false, mode: 'primary' });
      expect(loaded.signer.keyId).toBe(k1.kid);
    } finally {
      process.env = saved;
    }
  });
});

describe('route registration in api/[...path].js', () => {
  // The full default export also runs the gateway and backpressure middleware, which
  // currently recurse inside the error-contract proxy when a handler is reached in-process
  // (tests/public-toilets.test.js fails the same way on main). Routing is checked on the
  // dispatcher with the same request-security wrapper and without those two middlewares.
  const router = withRequestSecurity(createApiDispatcher({ gatewayMiddleware: null, backpressureMiddleware: null }), { allowMissingOrigin: true });

  it('serves the health check and routes sub-paths to the handler', async () => {
    const health = res();
    await router({ method: 'GET', url: '/api/document-verification', headers: {}, query: { path: ['document-verification'] } }, health);
    expect(health.statusCode).toBe(200);
    expect(health.body.service).toBe('document-verification');
    const me = res();
    await router({ method: 'GET', url: '/api/document-verification/me', headers: {}, query: { path: ['document-verification', 'me'] } }, me);
    expect(me.statusCode).toBe(401);
  });

  it('keeps the CSRF and Origin protection for writes', async () => {
    const forged = { method: 'POST', url: '/api/document-verification/issue', query: { path: ['document-verification', 'issue'] }, body: issue(H(1)), headers: { origin: 'https://attacker.example', 'content-type': 'application/json' } };
    const r = res();
    await router(forged, r);
    expect(r.statusCode).toBe(403);
    expect(r.body.code).toBe('ORIGIN_NOT_ALLOWED');
    const viaDefault = res();
    await apiRouter({ ...forged }, viaDefault);
    expect(viaDefault.statusCode).toBe(403);
    const cookieOnly = res();
    await router({ ...forged, headers: { origin: 'http://localhost:5173', cookie: 'session=abc', 'content-type': 'application/json' } }, cookieOnly);
    expect(cookieOnly.statusCode).toBe(403);
    expect(cookieOnly.body.code).toBe('CSRF_TOKEN_MISSING');
  });
});

afterEach(() => {
  clerk.verifyToken = null;
  clerk.getUser = null;
});
