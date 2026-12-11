/**
 * Document verification workflow on top of the transparency log (#2757).
 *
 * This module connects the merged log core (src/services/documentTransparencyLogService.js,
 * PR #2912) to storage, roles and the API. It does NOT implement another hash registry,
 * Merkle tree or verifier: appends, proofs, signed heads, status derivation and the
 * independent verifier all come from the core.
 *
 * What it adds:
 *  - roles from server-side account metadata (issuer, log_admin, auditor) mapped onto the
 *    core's `issuer` and `admin` roles, with pseudonymous actor references in the log;
 *  - request rules: issuer registry and document types, nonce attestation, personal-data
 *    refusal, idempotent retries, an audit trail of refused attempts;
 *  - persistence: the log is rebuilt from stored records by replaying them through the
 *    core's own `append`, and every replayed leaf must match the stored leaf hash;
 *  - signed heads kept as stored checkpoints, refreshed when the tree grows or gets old;
 *  - privacy-preserving lookup by fingerprint prefix, read-only export for mirrors,
 *    consistency proofs, and a mirror sync that refuses a forked or unsigned history.
 *
 * It is pure JavaScript (no Node-only API), so the in-browser demo runs the same rules.
 * Time is injected (`nowMs`). The log stays optional: every caller must fall back to the
 * issuing office's usual process when anything here is unavailable.
 */
import {
  DEFAULT_CONFIG,
  REASON_CODES,
  SERVICE_VERSION,
  TransparencyError,
  createTransparencyLog,
  sha256Hex,
  verifySignedHead,
} from './documentTransparencyLogService.js';
import { DEMO_ISSUERS, DOCUMENT_TYPE_IDS } from '../data/documentVerificationIssuers.js';

export const WORKFLOW_VERSION = 'doc-verification-1';
export const LOG_ROLES = Object.freeze(['issuer', 'log_admin', 'auditor']);
export const ROLE_PERMISSIONS = Object.freeze({
  issuer: Object.freeze(['view_own', 'issue', 'revoke_own', 'replace_own']),
  log_admin: Object.freeze(['view_all', 'revoke_any', 'replace_any', 'record_key_rotation', 'view_audit']),
  auditor: Object.freeze(['view_all', 'view_audit']),
});
/** Hex characters of the fingerprint sent to the server for a lookup. The rest stays on the device. */
export const LOOKUP_PREFIX_LENGTH = 4;
export const MAX_LOOKUP_BUNDLES = 16;
export const MAX_EXPORT_PAGE = 500;
export const DEFAULT_HEAD_REFRESH_MS = 60 * 60 * 1000;
export const DEFAULT_LOG_ID = 'civic-doc-log-dev';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const PREFIX_RE = /^[0-9a-f]{4,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export class DocumentLogError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'DocumentLogError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Roles, actors and personal data
// ---------------------------------------------------------------------------

/**
 * Log role from server-side account metadata only (Clerk publicMetadata). An app admin
 * without an explicit log role is a read-only auditor: issuing and revoking need an
 * explicit `documentLogRole`, so a general admin account cannot sign records by accident.
 */
export function resolveLogRole(publicMetadata, appRole = 'citizen') {
  const raw = publicMetadata && typeof publicMetadata.documentLogRole === 'string' ? publicMetadata.documentLogRole.trim().toLowerCase() : '';
  if (LOG_ROLES.includes(raw)) return raw;
  return appRole === 'admin' ? 'auditor' : null;
}

export function resolveIssuerId(publicMetadata) {
  const raw = publicMetadata && typeof publicMetadata.documentIssuerId === 'string' ? publicMetadata.documentIssuerId.trim() : '';
  return ID_RE.test(raw) ? raw : null;
}

/** Stable pseudonymous reference written to the public log instead of an account id. */
export function pseudonymousActorRef(accountId, salt) {
  if (typeof accountId !== 'string' || !accountId) throw new DocumentLogError('bad_actor');
  return `act-${sha256Hex(`document-log-actor|${salt || ''}|${accountId}`).slice(0, 24)}`;
}

const FORBIDDEN_KEYS = new Set([
  'name', 'fullname', 'firstname', 'lastname', 'holder', 'holdername', 'applicant', 'applicantname', 'citizen', 'citizenname',
  'fathername', 'mothername', 'spousename', 'phone', 'phonenumber', 'mobile', 'mobilenumber', 'email', 'emailaddress', 'aadhaar',
  'aadhar', 'aadhaarnumber', 'uid', 'pan', 'pannumber', 'voterid', 'passport', 'address', 'dob', 'dateofbirth', 'photo', 'image',
  'biometric', 'fingerprintimage', 'file', 'filecontent', 'filedata', 'content', 'contents', 'bytes', 'base64', 'dataurl', 'blob',
]);
const TEXT_PATTERNS = [
  ['email', /[^\s@]+@[^\s@]+\.[^\s@]{2,}/],
  ['long_number', /(?:\d[\s-]?){10,}/],
  ['pan_like', /\b[A-Z]{5}\d{4}[A-Z]\b/i],
  ['aadhaar_like', /\b\d{4}\s\d{4}\s\d{4}\b/],
];

/**
 * Personal data or document contents in a request body: forbidden keys anywhere, and
 * phone, e-mail, PAN-like or Aadhaar-like text in the free-text fields. Fingerprints are
 * not scanned (they are hex and would look like numbers).
 */
export function findPersonalData(body) {
  const hits = [];
  const walk = (value, depth) => {
    if (depth > 4 || !value || typeof value !== 'object') return;
    for (const [key, v] of Object.entries(value)) {
      const plain = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (FORBIDDEN_KEYS.has(plain) || FORBIDDEN_KEYS.has(plain.replace(/[0-9]/g, ''))) hits.push(`field:${key.slice(0, 32)}`);
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(body, 0);
  for (const field of ['reasonText', 'ref']) {
    const text = body && typeof body[field] === 'string' ? body[field] : '';
    for (const [code, re] of TEXT_PATTERNS) if (re.test(text)) hits.push(`${field}:${code}`);
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Issuer registry
// ---------------------------------------------------------------------------

const isOfficialUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)(gov|nic)\.in$/.test(url.hostname);
  } catch {
    return false;
  }
};

/**
 * Check an issuer registry. Synthetic issuers must say so. A real issuer must cite an
 * official https .gov.in / .nic.in source with the day it was checked, and the authority
 * that publishes it. Returns { ok, errors, issuers }.
 */
export function validateIssuerRegistry(list, { docTypes = DOCUMENT_TYPE_IDS } = {}) {
  const errors = [];
  if (!Array.isArray(list) || list.length === 0 || list.length > 500) return { ok: false, errors: ['registry_empty_or_too_large'], issuers: [] };
  const seen = new Set();
  list.forEach((issuer, i) => {
    const at = `issuer[${i}]`;
    if (!issuer || typeof issuer !== 'object') return errors.push(`${at}:not_object`);
    if (typeof issuer.id !== 'string' || !ID_RE.test(issuer.id)) errors.push(`${at}:id`);
    else if (seen.has(issuer.id)) errors.push(`${at}:duplicate_id`);
    else seen.add(issuer.id);
    if (typeof issuer.name !== 'string' || !issuer.name.trim() || issuer.name.length > 120) errors.push(`${at}:name`);
    if (!['active', 'suspended'].includes(issuer.status)) errors.push(`${at}:status`);
    if (!Array.isArray(issuer.docTypes) || issuer.docTypes.length === 0 || issuer.docTypes.some((d) => !docTypes.includes(d))) errors.push(`${at}:docTypes`);
    if (issuer.synthetic === true) {
      if (!/synthetic/i.test(issuer.name || '')) errors.push(`${at}:synthetic_issuer_must_be_labelled`);
    } else {
      const s = issuer.source;
      if (!s || !isOfficialUrl(s.url) || !DAY_RE.test(s.checkedOn || '') || typeof s.authority !== 'string' || !s.authority.trim()) errors.push(`${at}:official_source_required`);
      const ch = issuer.conventionalChannel;
      if (ch && ch.url && !isOfficialUrl(ch.url)) errors.push(`${at}:channel_url_not_official`);
    }
    return undefined;
  });
  return errors.length ? { ok: false, errors, issuers: [] } : { ok: true, errors: [], issuers: list };
}

/** Public view of an issuer (what the citizen page and the config endpoint show). */
export const publicIssuer = (i) => ({
  id: i.id,
  name: i.name,
  synthetic: i.synthetic === true,
  status: i.status,
  docTypes: [...i.docTypes],
  conventionalChannel: i.conventionalChannel ? { ...i.conventionalChannel } : null,
  source: i.source ? { ...i.source } : null,
});

// ---------------------------------------------------------------------------
// Log rebuilt from storage (cached per store, synced incrementally)
// ---------------------------------------------------------------------------

const logCache = new WeakMap();

/** The core needs an actor to replay a record. The leaf hash covers `by`, never the role. */
function replayActor(record) {
  if (record.entry && record.entry.type === 'issue') return { id: record.by, role: 'issuer', issuerId: record.entry.issuer };
  return { id: record.by, role: 'admin' };
}

function newCacheEntry(logId, config) {
  const c = { logId, clock: null, nowFn: () => Date.now(), byPrefix: new Map(), firstSeq: new Map(), seqs: new Map() };
  c.log = createTransparencyLog({ logId, config, now: () => (c.clock === null ? c.nowFn() : c.clock) });
  return c;
}

function indexHashes(c, record) {
  for (const h of [record.entry.docHash, record.entry.newDocHash]) {
    if (!h) continue;
    if (!c.seqs.has(h)) c.seqs.set(h, []);
    c.seqs.get(h).push(record.seq);
    if (c.firstSeq.has(h)) continue;
    c.firstSeq.set(h, record.seq);
    const p = h.slice(0, LOOKUP_PREFIX_LENGTH);
    if (!c.byPrefix.has(p)) c.byPrefix.set(p, new Set());
    c.byPrefix.get(p).add(h);
  }
}

/** Replay one stored or exported record. Throws log_integrity_error when it does not match. */
function replayRecord(c, record) {
  if (!record || record.seq !== c.log.size() || !record.entry || typeof record.by !== 'string') throw new DocumentLogError('log_integrity_error', `bad record at ${c.log.size()}`);
  c.clock = record.loggedAt;
  try {
    const out = c.log.append(replayActor(record), record.entry);
    if (out.leafHash !== record.leafHash || out.loggedAt !== record.loggedAt) throw new DocumentLogError('log_integrity_error', `leaf mismatch at ${record.seq}`);
  } catch (err) {
    if (err instanceof DocumentLogError) throw err;
    throw new DocumentLogError('log_integrity_error', `record ${record.seq} does not replay`);
  } finally {
    c.clock = null;
  }
  indexHashes(c, record);
}

/** Issuer of the document a record is about (stored with the record for per-issuer listing). */
function recordIssuer(c, entry) {
  if (entry.type === 'issue') return entry.issuer;
  if (entry.type === 'key_rotation') return '_log';
  return c.log.statusOf(entry.docHash).issuer || '_unknown';
}

export function invalidateLogCache(store) {
  logCache.delete(store);
}

/** Open the log for a store: rebuild once, then read only the records added since. */
export async function openStoredLog(store, { logId = DEFAULT_LOG_ID, nowMs = () => Date.now(), config = DEFAULT_CONFIG, pageSize = 1000 } = {}) {
  let c = logCache.get(store);
  const meta = await store.getMeta();
  if (!c || c.logId !== logId || meta.size < c.log.size()) {
    c = newCacheEntry(logId, config);
    logCache.set(store, c);
  }
  c.nowFn = nowMs;
  try {
    while (c.log.size() < meta.size) {
      const batch = await store.readRecords(c.log.size(), pageSize);
      if (!batch.length) throw new DocumentLogError('log_integrity_error', 'stored records are missing');
      for (const record of batch) replayRecord(c, record);
    }
  } catch (err) {
    logCache.delete(store);
    throw err;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const ALLOWED_FIELDS = {
  issue: ['docHash', 'docType', 'issuedAt', 'ref', 'nonceAttested'],
  revoke: ['docHash', 'reasonCode', 'reasonText'],
  replace: ['docHash', 'newDocHash', 'reasonCode', 'reasonText', 'nonceAttested'],
  key_rotation: ['oldKeyId', 'newKeyId', 'newPublicKey'],
};
const lowerHash = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v);

function parseIssuedAt(value, nowMs) {
  if (value === undefined || value === null || value === '') return nowMs;
  if (typeof value !== 'string' || value.length > 40) return null;
  const t = Date.parse(DAY_RE.test(value) ? `${value}T00:00:00Z` : value);
  return Number.isFinite(t) ? t : null;
}

function randomId(prefix) {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * options:
 *  store       storage with the interface of createMemoryDocumentLogStore
 *  logId       log id written in every signed head
 *  issuers     issuer registry (validated by the caller); defaults to DEMO_ISSUERS
 *  signer      { keyId, sign(message) } or null (no writes, no new heads)
 *  keyring     public keyring from the core's createKeyring
 *  readOnly    true for a mirror: no writes and no signing of its own
 *  allowSyntheticIssuers  false in production unless explicitly allowed
 *  nowMs, headRefreshMs, maxHeadAgeMs
 */
export function createDocumentVerificationWorkflow({
  store,
  logId = DEFAULT_LOG_ID,
  issuers = DEMO_ISSUERS,
  signer = null,
  keyring = null,
  readOnly = false,
  allowSyntheticIssuers = true,
  nowMs = () => Date.now(),
  headRefreshMs = DEFAULT_HEAD_REFRESH_MS,
  maxHeadAgeMs = DEFAULT_CONFIG.maxHeadAgeMs,
} = {}) {
  if (!store) throw new DocumentLogError('store_required');
  const open = () => openStoredLog(store, { logId, nowMs });
  const issuerById = new Map(issuers.map((i) => [i.id, i]));

  const audit = async (actor, action, outcome, code = null, seq = null) => {
    const event = { id: randomId('aud'), at: nowMs(), actorRef: actor ? actor.ref : null, role: actor ? actor.role : null, action, outcome, code, seq };
    try {
      await store.appendAudit(event);
    } catch {
      // The audit trail must not turn a refused request into a storage error.
    }
  };

  async function syncedTo(size) {
    let c = await open();
    if (size > c.log.size()) {
      invalidateLogCache(store);
      c = await open();
    }
    if (size > c.log.size()) throw new DocumentLogError('log_integrity_error', 'signed head is ahead of the stored log');
    return c;
  }

  /** Latest signed head, signing a new one when the tree grew or the head is older than the refresh interval. */
  async function currentSignedHead() {
    let latest = await store.latestCheckpoint();
    let c = await syncedTo(latest ? latest.head.size : 0);
    if (latest && (latest.head.logId !== logId || c.log.treeHead(latest.head.size).rootHash !== latest.head.rootHash)) {
      throw new DocumentLogError('log_integrity_error', 'stored head does not match the stored log');
    }
    const stale = !latest || latest.head.size < c.log.size() || nowMs() - latest.head.at >= headRefreshMs;
    if (stale && signer && !readOnly) {
      const signed = await c.log.checkpoint(signer);
      if (keyring) {
        const check = await verifySignedHead(signed, keyring);
        if (!check.ok) throw new DocumentLogError('signing_misconfigured', check.reason);
      }
      const stored = await store.appendCheckpoint(signed);
      latest = stored.stored ? signed : stored.latest;
      c = await syncedTo(latest.head.size);
      return { signedHead: { head: { ...latest.head }, signature: latest.signature }, fresh: true, c };
    }
    if (!latest) return { signedHead: null, fresh: false, c };
    return { signedHead: { head: { ...latest.head }, signature: latest.signature }, fresh: false, c };
  }

  function permits(actor, permission) {
    return Boolean(actor && ROLE_PERMISSIONS[actor.role] && ROLE_PERMISSIONS[actor.role].includes(permission));
  }

  function coreActor(actor) {
    return actor.role === 'issuer' ? { id: actor.ref, role: 'issuer', issuerId: actor.issuerId } : { id: actor.ref, role: 'admin' };
  }

  function checkFields(kind, body) {
    const extra = Object.keys(body).filter((k) => !ALLOWED_FIELDS[kind].includes(k));
    return extra.length ? [`unknown_field:${extra.slice(0, 3).join(',')}`] : [];
  }

  function issuerWriteCheck(actor) {
    const issuer = issuerById.get(actor.issuerId);
    if (!issuer) return 'issuer_not_registered';
    if (issuer.synthetic && !allowSyntheticIssuers) return 'synthetic_issuer_not_allowed';
    return null;
  }

  /** Map a core error to a result; refused attempts are audited without personal data. */
  async function coreFailure(err, actor, action) {
    if (err instanceof DocumentLogError && err.code === 'conflict') return fail('conflict');
    if (err instanceof TransparencyError) {
      if (err.code === 'forbidden') {
        await audit(actor, action, 'denied', 'forbidden');
        return fail('forbidden');
      }
      await audit(actor, action, 'rejected', err.code);
      return fail(err.code, err.errors ? { errors: err.errors } : {});
    }
    throw err;
  }

  /** Append through the core, then persist. A concurrent append elsewhere triggers a resync and retry. */
  async function appendAndPersist(actor, entry) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const c = await open();
      const out = c.log.append(coreActor(actor), entry);
      const view = c.log.entry(out.seq);
      const record = { seq: view.seq, entry: view.entry, by: view.by, loggedAt: view.loggedAt, leafHash: view.leafHash, issuerId: recordIssuer(c, view.entry) };
      try {
        await store.appendRecord(record);
        indexHashes(c, record);
        return record;
      } catch (err) {
        invalidateLogCache(store);
        if (!err || err.code !== 'conflict') throw err;
      }
    }
    throw new DocumentLogError('conflict', 'the log changed during the request; try again');
  }

  async function signAfterWrite() {
    try {
      const h = await currentSignedHead();
      return h.signedHead ? { checkpoint: 'signed', signedHead: h.signedHead } : { checkpoint: 'pending' };
    } catch {
      return { checkpoint: 'pending' };
    }
  }

  async function write(actor, kind, rawBody) {
    const action = kind;
    if (readOnly) return fail('read_only_mirror');
    if (!signer) return fail('signing_unavailable');
    const needed = {
      issue: ['issue'],
      revoke: ['revoke_own', 'revoke_any'],
      replace: ['replace_own', 'replace_any'],
      key_rotation: ['record_key_rotation'],
    }[kind];
    if (!needed.some((p) => permits(actor, p))) {
      await audit(actor, action, 'denied', 'role_not_permitted');
      return fail('forbidden');
    }
    const body = rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};
    const pii = findPersonalData(body);
    if (pii.length) {
      await audit(actor, action, 'rejected', 'personal_data_rejected');
      return fail('personal_data_rejected');
    }
    const errors = checkFields(kind, body);
    if (Object.values(body).some((v) => v !== null && typeof v === 'object')) errors.push('nested_values');
    if (errors.length) return fail('invalid_entry', { errors });

    if (actor.role === 'issuer') {
      const why = issuerWriteCheck(actor);
      if (why) {
        await audit(actor, action, 'denied', why);
        return fail(why);
      }
    }

    let entry;
    if (kind === 'issue') {
      const issuer = issuerById.get(actor.issuerId);
      if (issuer.status !== 'active') {
        await audit(actor, action, 'denied', 'issuer_suspended');
        return fail('issuer_suspended');
      }
      if (body.nonceAttested !== true) return fail('invalid_entry', { errors: ['nonceAttested'] });
      if (!issuer.docTypes.includes(body.docType)) return fail('invalid_entry', { errors: ['docType'] });
      const issuedAt = parseIssuedAt(body.issuedAt, nowMs());
      if (issuedAt === null) return fail('invalid_entry', { errors: ['issuedAt'] });
      entry = { type: 'issue', docHash: lowerHash(body.docHash), issuer: issuer.id, issuedAt, docType: body.docType };
      if (body.ref !== undefined && body.ref !== '') entry.ref = body.ref;
    } else if (kind === 'revoke') {
      entry = { type: 'revoke', docHash: lowerHash(body.docHash), reasonCode: body.reasonCode, reasonText: body.reasonText };
    } else if (kind === 'replace') {
      if (body.nonceAttested !== true) return fail('invalid_entry', { errors: ['nonceAttested'] });
      entry = { type: 'replace', docHash: lowerHash(body.docHash), newDocHash: lowerHash(body.newDocHash), reasonCode: body.reasonCode, reasonText: body.reasonText };
    } else {
      const oldKey = keyring && keyring.get(body.oldKeyId);
      const newKey = keyring && keyring.get(body.newKeyId);
      if (!oldKey) return fail('unknown_key', { errors: ['oldKeyId'] });
      if (!newKey || newKey.publicKeyHex !== body.newPublicKey) return fail('key_not_published', { errors: ['newKeyId'] });
      entry = { type: 'key_rotation', oldKeyId: body.oldKeyId, newKeyId: body.newKeyId, newPublicKey: body.newPublicKey };
    }

    // Idempotent retries: the same request after a lost response returns the stored record.
    const c = await open();
    if ((kind === 'issue' || kind === 'revoke' || kind === 'replace') && typeof entry.docHash === 'string' && HASH_RE.test(entry.docHash)) {
      const st = c.log.statusOf(entry.docHash);
      const seqs = c.seqs.get(entry.docHash) || [];
      let previous = null;
      for (let i = seqs.length - 1; i >= 0 && !previous; i -= 1) {
        const r = c.log.entry(seqs[i]);
        if (r.entry.docHash === entry.docHash && r.entry.type === kind) previous = r;
      }
      const same =
        previous &&
        ((kind === 'issue' && st.issuer === entry.issuer && previous.entry.docType === entry.docType) ||
          (kind === 'revoke' && st.status === 'revoked' && previous.entry.reasonCode === entry.reasonCode && previous.entry.reasonText === String(entry.reasonText ?? '').trim()) ||
          (kind === 'replace' && st.status === 'replaced' && st.replacedBy === entry.newDocHash));
      if (same && (actor.role !== 'issuer' || st.issuer === actor.issuerId)) return ok({ duplicate: true, record: { ...previous } });
    }

    let record;
    try {
      record = await appendAndPersist(actor, entry);
    } catch (err) {
      return coreFailure(err, actor, action);
    }
    await audit(actor, action, 'ok', null, record.seq);
    return ok({ duplicate: false, record, ...(await signAfterWrite()) });
  }

  function recordView(c, r) {
    const e = r.entry;
    return {
      seq: r.seq,
      type: e.type,
      docHash: e.docHash || null,
      newDocHash: e.newDocHash || null,
      docType: e.docType || null,
      issuedAt: e.issuedAt || null,
      reasonCode: e.reasonCode || null,
      reasonText: e.reasonText || null,
      by: r.by,
      loggedAt: r.loggedAt,
      issuerId: r.issuerId,
      currentStatus: e.docHash ? c.log.statusOf(e.docHash).status : null,
      newDocStatus: e.newDocHash ? c.log.statusOf(e.newDocHash).status : null,
    };
  }

  return {
    store,

    config() {
      return ok({
        service: 'document-verification',
        status: 'healthy',
        mode: readOnly ? 'mirror' : 'primary',
        serviceVersion: SERVICE_VERSION,
        workflowVersion: WORKFLOW_VERSION,
        logId,
        lookupPrefixLength: LOOKUP_PREFIX_LENGTH,
        maxHeadAgeMs,
        reasonCodes: [...REASON_CODES],
        docTypes: [...DOCUMENT_TYPE_IDS],
        issuers: issuers.map(publicIssuer),
        writesEnabled: Boolean(signer) && !readOnly,
      });
    },

    async whoami(actor) {
      const issuer = actor.issuerId ? issuerById.get(actor.issuerId) : null;
      return ok({
        actor: { ref: actor.ref, role: actor.role, issuerId: actor.issuerId || null, permissions: [...(ROLE_PERMISSIONS[actor.role] || [])] },
        issuer: issuer ? publicIssuer(issuer) : null,
        storage: store.mode || 'unknown',
        mode: readOnly ? 'mirror' : 'primary',
        writesEnabled: Boolean(signer) && !readOnly,
      });
    },

    async signedHead() {
      const h = await currentSignedHead();
      if (!h.signedHead) return fail('no_signed_head');
      return ok({ signedHead: h.signedHead, size: h.c.log.size(), fresh: h.fresh });
    },

    /** Proof bundles for every fingerprint starting with `prefix`. The server never learns which one the caller holds. */
    async lookup(prefix) {
      const p = lowerHash(prefix);
      if (typeof p !== 'string' || !PREFIX_RE.test(p)) return fail('invalid_prefix');
      const h = await currentSignedHead();
      if (!h.signedHead) return fail('no_signed_head');
      const size = h.signedHead.head.size;
      const bucket = h.c.byPrefix.get(p.slice(0, LOOKUP_PREFIX_LENGTH)) || new Set();
      const matches = [...bucket].filter((x) => x.startsWith(p) && h.c.firstSeq.get(x) < size).sort();
      const bundles = matches.slice(0, MAX_LOOKUP_BUNDLES).map((x) => h.c.log.proofBundle(x, size));
      return ok({ prefix: p, signedHead: h.signedHead, bundles, truncated: matches.length > MAX_LOOKUP_BUNDLES });
    },

    async consistency(fromSize, toSize) {
      const h = await currentSignedHead();
      if (!h.signedHead) return fail('no_signed_head');
      const to = toSize === undefined || toSize === null || toSize === '' ? h.signedHead.head.size : Number(toSize);
      const from = Number(fromSize);
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > to || to > h.c.log.size()) return fail('invalid_range');
      return ok({ ...h.c.log.consistencyProof(from, to), rootHash: h.c.log.treeHead(to).rootHash, signedHead: h.signedHead });
    },

    /** Read-only export for mirrors and auditors. Entries are already public through proofs. */
    async exportPage(from = 0, limit = 100) {
      const f = Number(from);
      const l = Math.min(Number(limit) || 100, MAX_EXPORT_PAGE);
      if (!Number.isInteger(f) || f < 0 || !Number.isInteger(l) || l < 1) return fail('invalid_range');
      const c = await open();
      return ok({ exportVersion: 1, serviceVersion: SERVICE_VERSION, logId, size: c.log.size(), from: f, entries: c.log.entries(f, f + l) });
    },

    async checkpointsPage(from = 0, limit = 100) {
      const f = Number(from);
      const l = Math.min(Number(limit) || 100, MAX_EXPORT_PAGE);
      if (!Number.isInteger(f) || f < 0 || !Number.isInteger(l) || l < 1) return fail('invalid_range');
      const meta = await store.getMeta();
      return ok({ logId, count: meta.checkpointCount, from: f, checkpoints: await store.listCheckpoints(f, l) });
    },

    async listRecords(actor, { limit = 50, before = null } = {}) {
      const all = permits(actor, 'view_all');
      if (!all && !permits(actor, 'view_own')) return fail('forbidden');
      if (!all && !actor.issuerId) return fail('issuer_not_registered');
      const l = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const b = before === null || before === undefined || before === '' ? null : Number(before);
      if (b !== null && (!Number.isInteger(b) || b < 0)) return fail('invalid_range');
      const c = await open();
      const rows = await store.listRecords({ issuerId: all ? null : actor.issuerId, before: b, limit: l });
      return ok({ items: rows.map((r) => recordView(c, r)), size: c.log.size() });
    },

    async auditLog(actor, { limit = 100 } = {}) {
      if (!permits(actor, 'view_audit')) return fail('forbidden');
      return ok({ items: await store.listAudit({ limit: Math.min(Math.max(Number(limit) || 100, 1), 200) }) });
    },

    issue: (actor, body) => write(actor, 'issue', body),
    revoke: (actor, body) => write(actor, 'revoke', body),
    replace: (actor, body) => write(actor, 'replace', body),
    recordKeyRotation: (actor, body) => write(actor, 'key_rotation', body),
  };
}

// ---------------------------------------------------------------------------
// Mirror sync
// ---------------------------------------------------------------------------

/**
 * Bring a read-only mirror's store up to date from a primary. Nothing is stored unless the
 * primary's new signed heads verify against the PUBLIC keyring and their roots match the
 * mirror's own replay of the history (its old entries plus the new ones). A primary that
 * rewrote history therefore produces `fork_detected` and the mirror keeps its copy.
 *
 * fetchCheckpoints(from, limit) -> { checkpoints: [{ index, head, signature }] }
 * fetchEntries(from, limit)     -> { entries: [{ seq, entry, by, loggedAt, leafHash }] }
 */
export async function syncMirrorFromPrimary({ store, logId = DEFAULT_LOG_ID, keyring, fetchCheckpoints, fetchEntries, pageSize = 200, maxPages = 50, nowMs = () => Date.now() }) {
  if (!keyring) return fail('keyring_required');
  const meta = await store.getMeta();
  let previous = await store.latestCheckpoint();
  const newCheckpoints = [];
  for (let page = 0, from = meta.checkpointCount; page < maxPages; page += 1) {
    const res = await fetchCheckpoints(from, pageSize);
    const list = res && Array.isArray(res.checkpoints) ? res.checkpoints : [];
    if (!list.length) break;
    for (const cp of list) {
      const check = await verifySignedHead(cp, keyring);
      if (!check.ok || cp.head.logId !== logId) return fail('bad_checkpoint', { reason: check.reason || 'log_id' });
      if (previous && (cp.head.size < previous.head.size || cp.head.at < previous.head.at)) return fail('checkpoint_shrank');
      newCheckpoints.push({ head: cp.head, signature: cp.signature });
      previous = cp;
    }
    from += list.length;
  }
  if (!newCheckpoints.length) return ok({ appendedEntries: 0, appendedCheckpoints: 0, size: meta.size });
  const target = newCheckpoints[newCheckpoints.length - 1].head.size;

  let c;
  const fresh = [];
  try {
    c = await openStoredLog(store, { logId, nowMs });
    while (c.log.size() < target) {
      const res = await fetchEntries(c.log.size(), Math.min(pageSize, target - c.log.size()));
      const list = res && Array.isArray(res.entries) ? res.entries : [];
      if (!list.length) throw new DocumentLogError('incomplete_export');
      for (const r of list.slice(0, target - c.log.size())) {
        const issuerId = r.entry && r.entry.type !== 'issue' && r.entry.type !== 'key_rotation' && HASH_RE.test(r.entry.docHash || '') ? c.log.statusOf(r.entry.docHash).issuer || '_unknown' : null;
        replayRecord(c, r);
        fresh.push({ seq: r.seq, entry: r.entry, by: r.by, loggedAt: r.loggedAt, leafHash: r.leafHash, issuerId: issuerId || recordIssuer(c, r.entry) });
      }
    }
    for (const cp of newCheckpoints) {
      if (c.log.treeHead(cp.head.size).rootHash !== cp.head.rootHash) throw new DocumentLogError('fork_detected');
    }
  } catch (err) {
    invalidateLogCache(store);
    if (err instanceof DocumentLogError) return fail(err.code === 'log_integrity_error' ? 'fork_detected' : err.code);
    throw err;
  }
  try {
    for (const record of fresh) await store.appendRecord(record);
    for (const cp of newCheckpoints) await store.appendCheckpoint(cp);
  } catch (err) {
    invalidateLogCache(store);
    throw err;
  }
  return ok({ appendedEntries: fresh.length, appendedCheckpoints: newCheckpoints.length, size: c.log.size() });
}
