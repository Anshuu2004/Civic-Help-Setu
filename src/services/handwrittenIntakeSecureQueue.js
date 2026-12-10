/**
 * src/services/handwrittenIntakeSecureQueue.js
 *
 * Encrypted, persistent offline queue for handwritten counter intake records (#2756).
 *
 * The queue logic (idempotency keys, oldest-first sync, backoff, needs_attention, payload
 * wipe after sync, stale handling) is the core's `createOfflineQueue` from
 * src/services/handwrittenCounterIntakeService.js. This file only supplies what the core
 * leaves to the integrator:
 *
 *  - Real authenticated encryption: AES-256-GCM through Web Crypto (the algorithm constants
 *    and availability check are reused from civicDraftSyncExtension.js). Every payload gets
 *    a fresh 96-bit IV, and the item id is bound in as additional data, so a ciphertext
 *    moved to another item does not decrypt.
 *  - Device key management: one AES key per device queue, generated with
 *    `extractable: false`, kept as a CryptoKey object in IndexedDB. Page scripts can use it
 *    but cannot read its bytes. It never leaves the device and is never derived from a
 *    password, so nothing has to be typed at the counter.
 *  - No plaintext fallback. Without Web Crypto the queue refuses to open
 *    (`crypto_unavailable`). Unlike civicDraftSyncExtension's encryptedWrite, nothing is
 *    ever written unencrypted.
 *  - Persistence in IndexedDB (`civic_handwritten_intake_v1`). Only the core's sealed form
 *    is stored: ids, status, attempt counts, times, short error codes and the ciphertext.
 *    When IndexedDB is not available, the same encrypted queue lives in memory for this
 *    page only (`mode: 'session'`) and the page says so.
 *  - Account binding: the queue records which staff reference created it. Another account
 *    cannot open a queue that still holds unsent records (`owner_mismatch`); a supervisor
 *    can delete the device data instead. A queue with nothing unsent is reset for the new
 *    account.
 *  - Retention: on open and on request, stale unsent items move to `needs_attention` (core
 *    `sweep`), synced metadata older than the core's limit is purged (`purgeSynced`), and
 *    items still in `needs_attention` after `retentionMs` (30 days by default) are deleted.
 *  - Deletion: `discard` (one item a person looked at), `destroy` (the whole database, key
 *    included, so leftover ciphertext on disk can no longer be decrypted) and `lock` (drop
 *    the key and queue from memory, for sign-out).
 *
 * Limits: a non-extractable key protects against reading the key bytes from page script and
 * against copying the stored queue to another browser. It does not protect against code
 * running in this origin while the queue is open, or against someone with the unlocked
 * device and browser profile. Device encryption, screen lock and staff sign-out are still
 * needed. See docs/handwritten-intake-workflow.md.
 */
import { CounterIntakeError, DEFAULT_CONFIG, createOfflineQueue } from './handwrittenCounterIntakeService.js';
import { CRYPTO_ALGO, CRYPTO_KEY_LENGTH, isCryptoAvailable } from './civicDraftSyncExtension.js';

export const INTAKE_DB_NAME = 'civic_handwritten_intake_v1';
/** Separate database for the page's demo mode, so synthetic records never mix with real ones. */
export const INTAKE_DEMO_DB_NAME = 'civic_handwritten_intake_demo_v1';
export const INTAKE_DB_VERSION = 1;
export const INTAKE_DB_STORES = Object.freeze(['keys', 'items', 'meta']);
export const ENVELOPE_VERSION = 1;
export const IV_BYTES = 12;
export const DEFAULT_RETENTION_MS = 30 * 24 * 3600 * 1000;
/** Returned by unseal when a payload cannot be decrypted; the sender turns it into a permanent failure. */
export const UNSEAL_FAILED_MARKER = '__handwrittenIntakeUnsealFailed';

const KEY_ROW_ID = 'queue-key';
const OWNER_ROW_ID = 'owner';
const PROFILE_ROW_ID = 'profile';
const ROLE_RE = /^[a-z_]{1,32}$/;
const OFFICE_RE = /^(\*|[a-z0-9]+(?:-[a-z0-9]+)*)$/;
const OWNER_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class SecureQueueError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'SecureQueueError';
    this.code = code;
    Object.assign(this, details);
  }
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

function usableCrypto(candidate) {
  return Boolean(candidate && candidate.subtle && typeof candidate.subtle.generateKey === 'function' && typeof candidate.getRandomValues === 'function');
}

/** The Web Crypto object to use, or null. `undefined` means "the browser's own". */
export function resolveIntakeCrypto(cryptoImpl) {
  if (cryptoImpl === undefined) return isCryptoAvailable() && usableCrypto(globalThis.crypto) ? globalThis.crypto : null;
  return usableCrypto(cryptoImpl) ? cryptoImpl : null;
}

function browserIndexedDb() {
  try {
    return typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB ? globalThis.indexedDB : null;
  } catch {
    return null;
  }
}

/** What this device supports, before opening anything. */
export function secureStorageSupport({ cryptoImpl, indexedDBImpl } = {}) {
  const hasCrypto = Boolean(resolveIntakeCrypto(cryptoImpl));
  const hasIdb = Boolean(indexedDBImpl === undefined ? browserIndexedDb() : indexedDBImpl);
  return { crypto: hasCrypto, indexedDB: hasIdb, mode: !hasCrypto ? 'unavailable' : hasIdb ? 'persistent' : 'session' };
}

// ---------------------------------------------------------------------------
// Storage backends: IndexedDB, and an in-memory one with the same interface
// ---------------------------------------------------------------------------

const requestResult = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('indexeddb_request_failed'));
});

const transactionDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error('indexeddb_transaction_failed'));
  tx.onabort = () => reject(tx.error || new Error('indexeddb_transaction_aborted'));
});

/** Delete the whole intake database: queue, metadata and the device key. */
export function deleteIntakeDatabase(indexedDBImpl = browserIndexedDb(), name = INTAKE_DB_NAME) {
  if (!indexedDBImpl) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    const request = indexedDBImpl.deleteDatabase(name);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error || new Error('indexeddb_delete_failed'));
    // onblocked: another tab still has it open. Our connections close on versionchange,
    // so deletion finishes as soon as they do.
  });
}

export async function openIndexedDbBackend(indexedDBImpl = browserIndexedDb(), name = INTAKE_DB_NAME) {
  if (!indexedDBImpl) throw new SecureQueueError('storage_unavailable');
  const db = await new Promise((resolve, reject) => {
    const request = indexedDBImpl.open(name, INTAKE_DB_VERSION);
    request.onupgradeneeded = () => {
      const upgrade = request.result;
      for (const store of INTAKE_DB_STORES) {
        if (!upgrade.objectStoreNames.contains(store)) upgrade.createObjectStore(store, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb_open_failed'));
    request.onblocked = () => reject(new SecureQueueError('storage_unavailable'));
  });
  db.onversionchange = () => db.close();
  let closed = false;
  return {
    kind: 'indexeddb',
    async get(store, id) {
      const value = await requestResult(db.transaction(store, 'readonly').objectStore(store).get(id));
      return value === undefined ? null : value;
    },
    async getAll(store) {
      return requestResult(db.transaction(store, 'readonly').objectStore(store).getAll());
    },
    /** One readwrite transaction: all puts and deletes land together or not at all. */
    async write(store, puts = [], deletes = []) {
      const tx = db.transaction(store, 'readwrite');
      const done = transactionDone(tx);
      const os = tx.objectStore(store);
      for (const value of puts) os.put(value);
      for (const id of deletes) os.delete(id);
      await done;
    },
    close() {
      if (!closed) db.close();
      closed = true;
    },
    async destroy() {
      this.close();
      await deleteIntakeDatabase(indexedDBImpl, name);
    },
  };
}

/** Same interface in memory. Values are structured-cloned like IndexedDB does. */
export function createMemoryBackend() {
  const stores = Object.fromEntries(INTAKE_DB_STORES.map((s) => [s, new Map()]));
  return {
    kind: 'memory',
    async get(store, id) {
      return stores[store].has(id) ? structuredClone(stores[store].get(id)) : null;
    },
    async getAll(store) {
      return [...stores[store].values()].map((v) => structuredClone(v));
    },
    async write(store, puts = [], deletes = []) {
      const cloned = puts.map((v) => structuredClone(v));
      for (const value of cloned) stores[store].set(value.id, value);
      for (const id of deletes) stores[store].delete(id);
    },
    close() {},
    async destroy() {
      for (const map of Object.values(stores)) map.clear();
    },
    /** Raw stored rows, for tests that check nothing readable is kept. */
    dump() {
      return Object.fromEntries(Object.entries(stores).map(([k, map]) => [k, [...map.values()]]));
    },
  };
}

// ---------------------------------------------------------------------------
// AES-GCM sealing
// ---------------------------------------------------------------------------

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

const additionalData = (id) => textEncoder.encode(`civic-handwritten-intake|v${ENVELOPE_VERSION}|${id}`);

export async function sealIntakeText(cryptoObj, key, id, text) {
  const iv = cryptoObj.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = await cryptoObj.subtle.encrypt({ name: CRYPTO_ALGO, iv, additionalData: additionalData(id), tagLength: 128 }, key, textEncoder.encode(text));
  return { v: ENVELOPE_VERSION, alg: 'A256GCM', iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(cipher)) };
}

/** Throws when the key, the id or the ciphertext does not match (GCM tag check). */
export async function unsealIntakeText(cryptoObj, key, id, envelope) {
  if (!envelope || envelope.v !== ENVELOPE_VERSION || typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') {
    throw new SecureQueueError('unseal_failed');
  }
  const plain = await cryptoObj.subtle.decrypt({ name: CRYPTO_ALGO, iv: base64ToBytes(envelope.iv), additionalData: additionalData(id), tagLength: 128 }, key, base64ToBytes(envelope.ct));
  return textDecoder.decode(plain);
}

const isAesKey = (key) => Boolean(key && typeof key === 'object' && key.type === 'secret' && key.algorithm && key.algorithm.name === CRYPTO_ALGO);

async function loadOrCreateKey(backend, cryptoObj, createdAt) {
  const row = await backend.get('keys', KEY_ROW_ID);
  if (row && isAesKey(row.key)) return row.key;
  const key = await cryptoObj.subtle.generateKey({ name: CRYPTO_ALGO, length: CRYPTO_KEY_LENGTH }, false, ['encrypt', 'decrypt']);
  await backend.write('keys', [{ id: KEY_ROW_ID, key, createdAt, extractable: false }]);
  return key;
}

/**
 * Pseudonymous staff reference for this device: SHA-256 of the account id. It goes into
 * the core's record (verifiedBy, audit staffId) and binds the queue to the account; the
 * server keeps its own salted reference instead.
 */
export async function localStaffRef(accountId, cryptoImpl) {
  const cryptoObj = resolveIntakeCrypto(cryptoImpl);
  if (!cryptoObj) throw new SecureQueueError('crypto_unavailable');
  const digest = await cryptoObj.subtle.digest('SHA-256', textEncoder.encode(`civic-handwritten-intake|${String(accountId)}`));
  return `stf-${Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

const metaKey = (item) => `${item.status}|${item.attempts}|${item.nextAttemptAt}|${item.lastError}|${item.sealed === null ? 0 : 1}`;

/**
 * Open (or create) the encrypted queue for one staff reference.
 * Throws SecureQueueError: crypto_unavailable, bad_owner, owner_mismatch ({ unsent }).
 */
export async function openSecureIntakeQueue({
  ownerRef,
  backend: injectedBackend = null,
  indexedDBImpl,
  cryptoImpl,
  dbName = INTAKE_DB_NAME,
  now = () => Date.now(),
  retentionMs = DEFAULT_RETENTION_MS,
  queueConfig = {},
} = {}) {
  if (typeof ownerRef !== 'string' || !OWNER_RE.test(ownerRef)) throw new SecureQueueError('bad_owner');
  const cryptoObj = resolveIntakeCrypto(cryptoImpl);
  if (!cryptoObj) throw new SecureQueueError('crypto_unavailable');

  let backend = injectedBackend;
  if (!backend) {
    const idb = indexedDBImpl === undefined ? browserIndexedDb() : indexedDBImpl;
    if (idb) {
      try {
        backend = await openIndexedDbBackend(idb, dbName);
      } catch {
        backend = null;
      }
    }
    if (!backend) backend = createMemoryBackend();
  }
  const mode = backend.kind === 'memory' ? 'session' : 'persistent';

  let rows = await backend.getAll('items');
  const owner = await backend.get('meta', OWNER_ROW_ID);
  if (owner && owner.ownerRef !== ownerRef) {
    const unsent = rows.filter((r) => !r || r.status !== 'synced').length;
    if (unsent > 0) {
      backend.close();
      throw new SecureQueueError('owner_mismatch', { unsent });
    }
    // Only synced metadata of another account: nothing to lose, so start again with a new key.
    await backend.write('items', [], rows.map((r) => r.id));
    await backend.write('keys', [], [KEY_ROW_ID]);
    await backend.write('meta', [], [PROFILE_ROW_ID]);
    rows = [];
  }
  if (!owner || owner.ownerRef !== ownerRef) await backend.write('meta', [{ id: OWNER_ROW_ID, ownerRef, createdAt: now() }]);

  let key = await loadOrCreateKey(backend, cryptoObj, now());
  let open = true;

  const seal = async (text, id) => {
    if (!key) throw new SecureQueueError('locked');
    return sealIntakeText(cryptoObj, key, id, text);
  };
  // A payload that does not decrypt (tampered, moved, or its key is gone) is reported to the
  // sender as a marker, which answers with a permanent failure: the item goes to
  // needs_attention with `unseal_failed` instead of being retried eight times.
  const unseal = async (envelope, id) => {
    if (!key) throw new SecureQueueError('locked');
    try {
      return await unsealIntakeText(cryptoObj, key, id, envelope);
    } catch {
      return JSON.stringify({ [UNSEAL_FAILED_MARKER]: true });
    }
  };

  const queue = createOfflineQueue({ seal, unseal, now, config: queueConfig, restore: rows });
  const restoreReport = queue.restored();
  // Deletion never comes before the core's own stale limit has flagged the item for a person.
  const staleMs = Number.isFinite(queueConfig.maxAgeMs) ? queueConfig.maxAgeMs : DEFAULT_CONFIG.maxAgeMs;
  const effectiveRetentionMs = Math.max(Number.isFinite(retentionMs) ? retentionMs : DEFAULT_RETENTION_MS, staleMs);

  // What is on disk, by id, so each write only touches items that changed.
  let stored = new Map(queue.snapshot().map((i) => [i.id, metaKey(i)]));
  async function persist() {
    const snap = queue.snapshot();
    const puts = snap.filter((i) => stored.get(i.id) !== metaKey(i));
    const ids = new Set(snap.map((i) => i.id));
    const deletes = [...stored.keys()].filter((id) => !ids.has(id));
    if (puts.length || deletes.length) await backend.write('items', puts, deletes);
    stored = new Map(snap.map((i) => [i.id, metaKey(i)]));
  }

  let chain = Promise.resolve();
  const exclusive = (fn) => {
    const run = chain.then(() => {
      if (!open) throw new SecureQueueError('locked');
      return fn();
    });
    chain = run.catch(() => {});
    return run;
  };

  // `stale`: older than the core's stale limit, so sync no longer sends it (a retry would
  // be swept straight back to needs_attention). Staff re-check the paper form instead.
  const withDeadline = (item) => ({ ...item, deleteAfter: item.createdAt + effectiveRetentionMs, stale: now() - item.createdAt > staleMs });

  const api = {
    mode,
    ownerRef,
    restoreReport,
    retentionMs: effectiveRetentionMs,

    /** Seal and store a completed payload. Resolves after the encrypted item is on disk. */
    enqueue(payload, intakeId) {
      return exclusive(async () => {
        const item = await queue.enqueueAsync(payload, intakeId);
        try {
          await persist();
        } catch {
          // The sealed item stays in this page's queue and is written again on the next change.
          throw new SecureQueueError('storage_failed', { item });
        }
        return item;
      });
    },

    /** Send due items through `send(payload, intakeId)`; see the core's sync for the result. */
    sync(send, options = {}) {
      return exclusive(async () => {
        const guarded = async (payload, id) => {
          if (payload && payload[UNSEAL_FAILED_MARKER]) return { ok: false, error: 'unseal_failed', permanent: true };
          return send(payload, id);
        };
        try {
          return await queue.sync(guarded, options);
        } finally {
          await persist();
        }
      });
    },

    /** A person sends a needs_attention item again. */
    retry(id) {
      return exclusive(async () => {
        const item = queue.retry(id);
        await persist();
        return item;
      });
    },

    /** A person deletes one needs_attention item (for example after re-entering the paper form). */
    discard(id) {
      return exclusive(async () => {
        const item = queue.list().find((i) => i.id === id);
        if (!item || item.status !== 'needs_attention') throw new CounterIntakeError('bad_state', 'only needs_attention items can be discarded');
        queue.remove(id);
        await persist();
        return item;
      });
    },

    /** Sweep stale items, purge old synced metadata and delete items past the retention limit. */
    enforceRetention() {
      return exclusive(async () => {
        const movedToAttention = queue.sweep();
        const purgedSynced = queue.purgeSynced();
        let expired = 0;
        const t = now();
        for (const item of queue.list()) {
          if (item.status === 'needs_attention' && t - item.createdAt > effectiveRetentionMs) {
            queue.remove(item.id);
            expired += 1;
          }
        }
        await persist();
        return { movedToAttention, purgedSynced, expired };
      });
    },

    list() {
      return queue.list().map(withDeadline);
    },
    stats() {
      return queue.stats();
    },
    unsentCount() {
      return queue.list().filter((i) => i.status !== 'synced').length;
    },
    isOpen() {
      return open;
    },

    /**
     * Role and office from the last successful sign-in check, so the counter can keep working
     * when the server cannot be reached. The server checks them again on every submission.
     */
    getProfile() {
      return exclusive(async () => {
        const row = await backend.get('meta', PROFILE_ROW_ID);
        return row && row.ownerRef === ownerRef ? { role: row.role, officeId: row.officeId, savedAt: row.savedAt } : null;
      });
    },
    saveProfile({ role, officeId }) {
      return exclusive(async () => {
        if (!ROLE_RE.test(String(role)) || !OFFICE_RE.test(String(officeId))) throw new SecureQueueError('bad_profile');
        await backend.write('meta', [{ id: PROFILE_ROW_ID, ownerRef, role, officeId, savedAt: now() }]);
      });
    },

    /** Drop the key and the queue from memory (sign-out, page closed). Stored data stays encrypted. */
    lock() {
      open = false;
      key = null;
      backend.close();
    },

    /** Delete everything on this device for the intake queue, the key included. */
    destroy() {
      return exclusive(async () => {
        open = false;
        key = null;
        await backend.destroy();
      });
    },
  };
  await api.enforceRetention();
  return api;
}
