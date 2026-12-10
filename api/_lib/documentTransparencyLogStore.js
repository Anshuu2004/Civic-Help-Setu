/* global process */
/**
 * api/_lib/documentTransparencyLogStore.js
 *
 * Persistent storage for the document transparency log (#2757).
 *
 * - FirestoreDocumentLogStore: production store (firebase-admin through getFirestoreAdmin()).
 *   A record is appended in one transaction that also moves the stored size, and only at
 *   the next sequence number, so concurrent writers cannot fork the log: the loser gets
 *   `conflict` and the workflow resyncs and retries. Signed heads are appended the same
 *   way and never go back in size or time.
 * - createMemoryDocumentLogStore (re-exported): same interface, for tests and development.
 *
 * Collections (server-only, see firebase/firestore.rules):
 *   documentLogEntries/{seq, zero padded}        { seq, entry, by, loggedAt, leafHash, issuerId }
 *   documentLogCheckpoints/{index, zero padded}  { index, head, signature }
 *   documentLogMeta/state                        { size, checkpointCount, latestCheckpoint }
 *   documentLogAudit/{id}                        { id, at, actorRef, role, action, outcome, code, seq }
 *
 * Without Firestore (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview: the API answers 503 storage_unavailable and stores nothing;
 *   - elsewhere: one in-memory store per process (lost on restart), reported as "memory".
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import {
  LogStoreError,
  assertCheckpointShape,
  assertRecordShape,
  checkpointGoesBack,
  createMemoryDocumentLogStore,
} from '../../src/services/documentTransparencyLogMemoryStore.js';

export { LogStoreError, createMemoryDocumentLogStore };

export const DOCUMENT_LOG_COLLECTIONS = Object.freeze({
  entries: 'documentLogEntries',
  checkpoints: 'documentLogCheckpoints',
  meta: 'documentLogMeta',
  audit: 'documentLogAudit',
});

const META_DOC = 'state';
const pad = (n) => String(n).padStart(12, '0');
const EMPTY_META = Object.freeze({ size: 0, checkpointCount: 0, latestCheckpoint: null });

export class FirestoreDocumentLogStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
  }

  col(name) {
    return this.db.collection(DOCUMENT_LOG_COLLECTIONS[name]);
  }

  metaRef() {
    return this.col('meta').doc(META_DOC);
  }

  async getMeta() {
    const snap = await this.metaRef().get();
    const m = snap.exists ? snap.data() : EMPTY_META;
    return { size: m.size || 0, checkpointCount: m.checkpointCount || 0 };
  }

  async readRecords(fromSeq, limit) {
    const snap = await this.col('entries').where('seq', '>=', fromSeq).orderBy('seq', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async appendRecord(record) {
    assertRecordShape(record);
    const ref = this.col('entries').doc(pad(record.seq));
    await this.db.runTransaction(async (t) => {
      const metaSnap = await t.get(this.metaRef());
      const existing = await t.get(ref);
      const meta = metaSnap.exists ? metaSnap.data() : { ...EMPTY_META };
      if ((meta.size || 0) !== record.seq || existing.exists) throw new LogStoreError('conflict');
      t.set(ref, { seq: record.seq, entry: record.entry, by: record.by, loggedAt: record.loggedAt, leafHash: record.leafHash, issuerId: record.issuerId });
      t.set(this.metaRef(), { size: record.seq + 1, checkpointCount: meta.checkpointCount || 0, latestCheckpoint: meta.latestCheckpoint || null });
    });
  }

  async listRecords({ issuerId = null, before = null, limit = 50 } = {}) {
    let q = this.col('entries');
    if (issuerId) q = q.where('issuerId', '==', issuerId);
    if (before !== null) q = q.where('seq', '<', before);
    const snap = await q.orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async latestCheckpoint() {
    const snap = await this.metaRef().get();
    const latest = snap.exists ? snap.data().latestCheckpoint : null;
    return latest || null;
  }

  async listCheckpoints(from, limit) {
    const snap = await this.col('checkpoints').where('index', '>=', from).orderBy('index', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async appendCheckpoint(signed) {
    assertCheckpointShape(signed);
    return this.db.runTransaction(async (t) => {
      const metaSnap = await t.get(this.metaRef());
      const meta = metaSnap.exists ? metaSnap.data() : { ...EMPTY_META };
      const latest = meta.latestCheckpoint || null;
      if (checkpointGoesBack(latest, signed)) return { stored: false, latest };
      const index = meta.checkpointCount || 0;
      const row = { index, head: { ...signed.head }, signature: signed.signature };
      t.set(this.col('checkpoints').doc(pad(index)), row);
      t.set(this.metaRef(), { size: meta.size || 0, checkpointCount: index + 1, latestCheckpoint: row });
      return { stored: true, index };
    });
  }

  async appendAudit(event) {
    await this.col('audit').doc(event.id).set(event);
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('at', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }
}

let developmentStore = null;

export const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/** Firestore when configured; 503 in production and preview without it; memory elsewhere. */
export async function getProductionDocumentLogStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreDocumentLogStore(db);
  if (isDeployedEnv(env)) throw new LogStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryDocumentLogStore();
  return developmentStore;
}

export function resetDevelopmentDocumentLogStoreForTests() {
  developmentStore = null;
}
