/**
 * Browser side of document verification (#2757).
 *
 * - hashFile: the selected file is read and hashed on this device with Web Crypto
 *   (SHA-256). The file is never uploaded. Only the first 4 hex characters of its
 *   fingerprint go to the server for a lookup, and the server returns the proof bundles
 *   for every recorded fingerprint with that prefix.
 * - checkDocument: verifies the matching bundle with the core's independent verifier
 *   (`verifyProofBundle` from documentTransparencyLogService.js) against the signed head
 *   and the public keyring, optionally compares the head with an independent mirror, and
 *   turns the result into one outcome the page can explain: valid, revoked, replaced,
 *   unknown, stale, issuer_mismatch, inconsistent_view, cannot_confirm, unavailable or
 *   unsupported_browser. Nothing but `valid` is presented as confirmed, and nothing is
 *   ever presented as "forged".
 * - createHttpDocumentLogClient: calls /api/document-verification (Clerk session token and
 *   CSRF header for signed-in calls).
 * - getDemoDocumentLogClient: the same workflow and core in this tab, on an in-memory log
 *   with SYNTHETIC issuers and sample documents and an ephemeral key. Nothing is sent.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { DEFAULT_CONFIG, createKeyring, fingerprint, generateEd25519Key, verifyProofBundle } from './documentTransparencyLogService.js';
import { LOOKUP_PREFIX_LENGTH, createDocumentVerificationWorkflow, pseudonymousActorRef } from './documentVerificationWorkflow.js';
import { createMemoryDocumentLogStore } from './documentTransparencyLogMemoryStore.js';
import { checkViewConsistency } from './documentLogMonitor.js';
import { DEMO_ISSUERS } from '../data/documentVerificationIssuers.js';

export const DOCUMENT_VERIFICATION_API = '/api/document-verification';
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const HASH_RE = /^[0-9a-f]{64}$/;

// ---------------------------------------------------------------------------
// Local hashing
// ---------------------------------------------------------------------------

export async function readFileBytes(file) {
  if (file && typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error || new Error('read_failed'));
    reader.readAsArrayBuffer(file);
  });
}

/** SHA-256 hex of bytes with Web Crypto; the core's pure implementation when Web Crypto is missing. */
export async function hashBytes(bytes) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return fingerprint(bytes);
}

/** Hash a selected file on this device. Returns { ok, docHash } or { ok:false, code }. */
export async function hashFile(file) {
  if (!file) return { ok: false, code: 'no_file' };
  if (typeof file.size === 'number' && file.size > MAX_FILE_BYTES) return { ok: false, code: 'file_too_large' };
  try {
    return { ok: true, docHash: await hashBytes(await readFileBytes(file)) };
  } catch {
    return { ok: false, code: 'read_failed' };
  }
}

export const normaliseFingerprint = (text) => (typeof text === 'string' ? text.replace(/[\s:-]/g, '').toLowerCase() : '');
export const isFingerprint = (text) => HASH_RE.test(text);

let ed25519Probe = null;
// RFC 8032 section 7.1, test 1 public key: a well-formed key for the capability probe.
const RFC8032_TEST_PUBLIC_KEY = Uint8Array.from('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'.match(/../g), (h) => parseInt(h, 16));
/** Ed25519 in Web Crypto is needed to check signed heads (recent browsers have it). */
export function ed25519Available() {
  if (!ed25519Probe) {
    ed25519Probe = (async () => {
      try {
        const subtle = globalThis.crypto && globalThis.crypto.subtle;
        if (!subtle) return false;
        await subtle.importKey('raw', RFC8032_TEST_PUBLIC_KEY, { name: 'Ed25519' }, false, ['verify']);
        return true;
      } catch {
        return false;
      }
    })();
  }
  return ed25519Probe;
}

// ---------------------------------------------------------------------------
// HTTP client
// ---------------------------------------------------------------------------

const qs = (query = {}) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
};

async function readToken(getToken) {
  try {
    return getToken ? await getToken() : null;
  } catch {
    return null;
  }
}

export function createHttpDocumentLogClient({ baseUrl = DOCUMENT_VERIFICATION_API, getToken = null, fetchImpl = null } = {}) {
  async function call(path, { method = 'GET', body, auth = false } = {}) {
    const doFetch = fetchImpl || globalThis.fetch;
    const token = auth ? await readToken(getToken) : null;
    // Public reads are plain GETs (no custom headers) so an independent mirror on another origin can serve them.
    const headers = method === 'POST' || token ? withCsrfHeaders({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }) : undefined;
    let response;
    try {
      response = await doFetch(`${baseUrl}${path}`, { method, credentials: 'same-origin', ...(headers ? { headers } : {}), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch {
      return { ok: false, code: 'network_error', status: 0 };
    }
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      return { ok: false, status: response.status, code: (data && (data.code || data.error)) || 'request_failed', errors: data && Array.isArray(data.errors) ? data.errors : [] };
    }
    // A static host or SPA fallback can answer 200 with HTML: that is not the log.
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, status: response.status, code: 'invalid_response', errors: [] };
    return { ...data, ok: true, status: response.status };
  }
  return {
    mode: 'live',
    hasToken: typeof getToken === 'function',
    config: () => call(''),
    keys: () => call('/keys'),
    head: () => call('/head'),
    lookup: (prefix) => call(`/lookup${qs({ prefix })}`),
    consistency: (from, to) => call(`/consistency${qs({ from, to })}`),
    exportPage: (from, limit) => call(`/export${qs({ from, limit })}`),
    checkpoints: (from, limit) => call(`/checkpoints${qs({ from, limit })}`),
    whoami: () => call('/me', { auth: true }),
    records: (query) => call(`/records${qs(query)}`, { auth: true }),
    audit: () => call('/audit', { auth: true }),
    issue: (body) => call('/issue', { method: 'POST', body, auth: true }),
    revoke: (body) => call('/revoke', { method: 'POST', body, auth: true }),
    replace: (body) => call('/replace', { method: 'POST', body, auth: true }),
    keyRotation: (body) => call('/key-rotation', { method: 'POST', body, auth: true }),
  };
}

// ---------------------------------------------------------------------------
// Demo client (this tab only, synthetic)
// ---------------------------------------------------------------------------

export const DEMO_ACTORS = Object.freeze([
  Object.freeze({ key: 'issuer_a', role: 'issuer', issuerId: 'demo-municipal-office-a' }),
  Object.freeze({ key: 'issuer_b', role: 'issuer', issuerId: 'demo-revenue-office-b' }),
  Object.freeze({ key: 'log_admin', role: 'log_admin', issuerId: null }),
  Object.freeze({ key: 'auditor', role: 'auditor', issuerId: null }),
]);

const demoActor = (key) => {
  const a = DEMO_ACTORS.find((x) => x.key === key) || DEMO_ACTORS[0];
  return { ref: pseudonymousActorRef(`demo-${a.key}`, 'demo-only-salt'), role: a.role, issuerId: a.issuerId };
};

const randomHex = (n) => [...globalThis.crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Synthetic sample "documents": text with a random 128-bit nonce, as the issuer policy requires. */
async function sampleHash(label, nonce) {
  return hashBytes(new TextEncoder().encode(`SYNTHETIC SAMPLE DOCUMENT\n${label}\nnonce:${nonce}\n`));
}

export async function createDemoDocumentLogClient({ nowMs = () => Date.now() } = {}) {
  const key = await generateEd25519Key('demo-key-1');
  const keys = [{ keyId: key.keyId, publicKeyHex: key.publicKeyHex, validFrom: nowMs() - 30 * 86400000, validTo: null, compromisedFrom: null }];
  const keyring = createKeyring(keys);
  const store = createMemoryDocumentLogStore();
  const workflow = createDocumentVerificationWorkflow({ store, logId: 'demo-log', issuers: DEMO_ISSUERS, signer: key.signer, keyring, nowMs });
  const nonce = randomHex(16);
  const samples = {};
  for (const label of ['valid', 'revoked', 'replaced', 'replacement', 'unknown']) samples[label] = await sampleHash(label, nonce);
  const issuerA = demoActor('issuer_a');
  const issueBody = (docHash, docType) => ({ docHash, docType, nonceAttested: true });
  await workflow.issue(issuerA, issueBody(samples.valid, 'birth_certificate'));
  await workflow.issue(issuerA, issueBody(samples.revoked, 'trade_licence'));
  await workflow.revoke(issuerA, { docHash: samples.revoked, reasonCode: 'issued_in_error', reasonText: 'Synthetic sample: issued with a wrong date.' });
  await workflow.issue(issuerA, issueBody(samples.replaced, 'property_tax_receipt'));
  await workflow.replace(issuerA, { docHash: samples.replaced, newDocHash: samples.replacement, reasonCode: 'superseded', reasonText: 'Synthetic sample: corrected copy issued.', nonceAttested: true });

  let actor = issuerA;
  const wrap = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      return { ok: false, code: (err && err.code) || 'request_failed' };
    }
  };
  return {
    mode: 'demo',
    hasToken: true,
    samples: () => ({ ...samples }),
    setActor: (k) => {
      actor = demoActor(k);
    },
    config: () => wrap(async () => workflow.config()),
    keys: () => wrap(async () => ({ ok: true, keys, ephemeral: true, mode: 'demo' })),
    head: () => wrap(() => workflow.signedHead()),
    lookup: (prefix) => wrap(() => workflow.lookup(prefix)),
    consistency: (from, to) => wrap(() => workflow.consistency(from, to)),
    whoami: () => wrap(() => workflow.whoami(actor)),
    records: (query = {}) => wrap(() => workflow.listRecords(actor, query)),
    audit: () => wrap(() => workflow.auditLog(actor)),
    issue: (body) => wrap(() => workflow.issue(actor, body)),
    revoke: (body) => wrap(() => workflow.revoke(actor, body)),
    replace: (body) => wrap(() => workflow.replace(actor, body)),
    keyRotation: (body) => wrap(() => workflow.recordKeyRotation(actor, body)),
  };
}

let sharedDemo = null;
/** One demo log per tab, shared by the citizen page and the issuer dashboard. */
export function getDemoDocumentLogClient() {
  if (!sharedDemo) {
    sharedDemo = createDemoDocumentLogClient().catch((err) => {
      sharedDemo = null;
      throw err;
    });
  }
  return sharedDemo;
}

export function resetDemoDocumentLogClientForTests() {
  sharedDemo = null;
}

// ---------------------------------------------------------------------------
// Citizen check
// ---------------------------------------------------------------------------

/** Parse a pinned public keyring (VITE_DOCUMENT_LOG_PUBLIC_KEYS, public by design). */
export function parsePinnedKeys(raw) {
  if (!raw) return null;
  try {
    const keys = typeof raw === 'string' ? JSON.parse(raw) : raw;
    createKeyring(keys);
    return keys;
  } catch {
    return null;
  }
}

function outcomeFor(result) {
  if (result.status === 'invalid') return 'cannot_confirm';
  if (result.status === 'unknown') return 'unknown';
  if (result.status === 'revoked') return 'revoked';
  if (result.status === 'replaced') return 'replaced';
  if (result.reasons.includes('stale_head') || result.reasons.includes('head_from_future')) return 'stale';
  if (result.reasons.includes('issuer_mismatch')) return 'issuer_mismatch';
  return result.valid ? 'valid' : 'cannot_confirm';
}

/**
 * Check a fingerprint against the log. Returns
 * { outcome, result?, signedHead?, headAgeMs?, stale, keyNote?, mirror?, code? }.
 */
export async function checkDocument({ client, docHash, expectedIssuer = null, pinnedKeys = null, mirrorClient = null, now = Date.now(), maxHeadAgeMs = DEFAULT_CONFIG.maxHeadAgeMs }) {
  if (!isFingerprint(docHash)) return { outcome: 'bad_input', stale: false };
  if (!(await ed25519Available())) return { outcome: 'unsupported_browser', stale: false };
  const keysRes = await client.keys();
  if (!keysRes || !keysRes.ok || !Array.isArray(keysRes.keys)) return { outcome: 'unavailable', code: (keysRes && keysRes.code) || 'keys_unavailable', stale: false };
  let keys = keysRes.keys;
  let keyNote = keysRes.ephemeral ? 'ephemeral' : 'server_keys';
  if (pinnedKeys && pinnedKeys.length) {
    const same = pinnedKeys.every((pk) => keysRes.keys.some((k) => k.keyId === pk.keyId && k.publicKeyHex === pk.publicKeyHex));
    keys = pinnedKeys;
    keyNote = same ? 'pinned' : 'server_keys_differ';
  }
  let keyring;
  try {
    keyring = createKeyring(keys);
  } catch {
    return { outcome: 'unavailable', code: 'keyring_invalid', stale: false };
  }

  let look = null;
  for (const length of [LOOKUP_PREFIX_LENGTH, 8, 64]) {
    look = await client.lookup(docHash.slice(0, length));
    if (!look || !look.ok) return { outcome: 'unavailable', code: (look && look.code) || 'lookup_failed', stale: false, keyNote };
    if (!look.truncated || look.bundles.some((b) => b && b.docHash === docHash)) break;
  }
  const signedHead = look.signedHead;
  const bundle = look.bundles.find((b) => b && b.docHash === docHash) || { docHash, head: { ...signedHead.head }, items: [] };
  const result = await verifyProofBundle({ docHash }, bundle, signedHead, keyring, { now, maxHeadAgeMs, ...(expectedIssuer ? { expectedIssuer } : {}) });
  const headAgeMs = now - signedHead.head.at;
  let outcome = outcomeFor(result);
  let mirror = null;
  if (mirrorClient) {
    mirror = await checkViewConsistency({ primaryClient: client, mirrorClient, keyring, now, options: { maxHeadAgeMs } });
    if (mirror.status === 'inconsistent') outcome = 'inconsistent_view';
  }
  return { outcome, result, signedHead, headAgeMs, stale: headAgeMs > maxHeadAgeMs, keyNote, mirror };
}
