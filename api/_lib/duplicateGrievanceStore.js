/* global process */
/**
 * api/_lib/duplicateGrievanceStore.js
 *
 * Persistent storage for the duplicate grievance workflow (#2753): complaints, candidate
 * pairs (with their review decisions and appeals), in-app notifications and a hash-chained
 * audit log.
 *
 * - FirestoreDuplicateGrievanceStore: production store (firebase-admin via getFirestoreAdmin()).
 *   Each workflow step runs in one Firestore transaction: the complaint or pair, its
 *   notifications and its audit entries are written together or not at all.
 * - createMemoryDuplicateGrievanceStore (re-exported): same interface, for tests and local development.
 *
 * Candidate retrieval is an indexed query: ward equality (and asset equality when the new
 * complaint names an asset) plus a filing-time range, newest first, with a limit. The
 * composite indexes are in firebase/firestore.indexes.json; a test checks that every query
 * the workflow makes has one.
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview (NODE_ENV=production or VERCEL_ENV=production|preview): the API
 *     answers 503 storage_unavailable and saves nothing;
 *   - anything else (local development, tests): one in-memory store per process. Data is lost
 *     when the process stops; GET /api/duplicate-grievances/me reports storage "memory".
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { chainAuditEntry } from '../../src/services/duplicateGrievanceWorkflow.js';
import { createMemoryDuplicateGrievanceStore } from '../../src/services/duplicateGrievanceMemoryStore.js';

export { createMemoryDuplicateGrievanceStore };

export class DuplicateGrievanceStoreError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'DuplicateGrievanceStoreError';
    this.code = code;
  }
}

export const DUPLICATE_GRIEVANCE_COLLECTIONS = Object.freeze({
  complaints: 'duplicateGrievanceComplaints',
  pairs: 'duplicateGrievancePairs',
  notifications: 'duplicateGrievanceNotifications',
  audit: 'duplicateGrievanceAudit',
  meta: 'duplicateGrievanceMeta',
});

const AUDIT_HEAD_DOC = 'auditHead';
const IN_CHUNK = 30;
const auditDocId = (seq) => String(seq).padStart(12, '0');

export class FirestoreDuplicateGrievanceStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
  }

  col(name) { return this.db.collection(DUPLICATE_GRIEVANCE_COLLECTIONS[name]); }

  async read(name, id) {
    const snap = await this.col(name).doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  /** Reads go straight to the transaction; writes and deletes are buffered and issued after the last read. */
  async runInTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = { complaints: new Map(), pairs: new Map(), notifications: new Map() };
      const deleted = { pairs: new Set(), notifications: new Set() };
      const ops = [];
      const audits = [];
      const read = async (name, id) => {
        if (deleted[name] && deleted[name].has(id)) return null;
        if (staged[name].has(id)) return structuredClone(staged[name].get(id));
        const snap = await t.get(this.col(name).doc(id));
        return snap.exists ? snap.data() : null;
      };
      const put = (name, id, record) => {
        if (deleted[name]) deleted[name].delete(id);
        staged[name].set(id, record);
        ops.push(['set', this.col(name).doc(id), record]);
      };
      const remove = (name, id) => {
        staged[name].delete(id);
        deleted[name].add(id);
        ops.push(['delete', this.col(name).doc(id)]);
      };
      const tx = {
        getComplaint: (id) => read('complaints', id),
        getPair: (id) => read('pairs', id),
        getNotification: (id) => read('notifications', id),
        putComplaint: (r) => put('complaints', r.complaintId, r),
        putPair: (r) => put('pairs', r.pairId, r),
        putNotification: (r) => put('notifications', r.id, r),
        addNotification: (r) => put('notifications', r.id, r),
        deletePair: (id) => remove('pairs', id),
        deleteNotification: (id) => remove('notifications', id),
        appendAudit: (fields) => { audits.push(fields); },
      };
      const result = await work(tx);
      if (audits.length) {
        const headRef = this.col('meta').doc(AUDIT_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of audits) {
          const entry = chainAuditEntry(head, fields);
          ops.push(['set', this.col('audit').doc(auditDocId(entry.seq)), entry]);
          head = { seq: entry.seq, hash: entry.hash };
        }
        ops.push(['set', headRef, head]);
      }
      for (const [op, ref, data] of ops) {
        if (op === 'delete') t.delete(ref);
        else t.set(ref, data);
      }
      return result;
    });
  }

  getComplaint(id) { return this.read('complaints', id); }
  getPair(id) { return this.read('pairs', id); }
  getNotification(id) { return this.read('notifications', id); }

  async findComplaintByTrackingKey(key) {
    const snap = await this.col('complaints').where('trackingKey', '==', key).limit(1).get();
    return snap.docs.length ? snap.docs[0].data() : null;
  }

  async listCandidateComplaints({ ward, assetKey = null, fromMs, toMs, limit = 200 }) {
    let q = this.col('complaints').where('ward', '==', ward);
    if (assetKey !== null) q = q.where('assetKey', '==', assetKey);
    const snap = await q.where('createdAtMs', '>=', fromMs).where('createdAtMs', '<=', toMs).orderBy('createdAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listComplaints({ ward = null, ownerRef = null, limit = 50 } = {}) {
    let q = this.col('complaints');
    if (ward !== null) q = q.where('ward', '==', ward);
    if (ownerRef !== null) q = q.where('ownerRef', '==', ownerRef);
    const snap = await q.orderBy('createdAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listPairs({ ward = null, status = null, appealStatus = null, limit = 50 } = {}) {
    let q = this.col('pairs');
    if (ward !== null) q = q.where('ward', '==', ward);
    if (status !== null) q = q.where('status', '==', status);
    if (appealStatus !== null) q = q.where('appealStatus', '==', appealStatus);
    const snap = await q.orderBy(status === 'pending' ? 'score' : 'updatedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listPairsForComplaint(complaintId, { limit = 50 } = {}) {
    const snap = await this.col('pairs').where('complaintIds', 'array-contains', complaintId).limit(limit).get();
    return snap.docs.map((d) => d.data()).sort((a, b) => (a.pairId < b.pairId ? -1 : 1));
  }

  async listNotifications({ complaintIds = [], limit = 50 } = {}) {
    const ids = [...new Set(complaintIds)];
    const chunks = [];
    for (let i = 0; i < ids.length; i += IN_CHUNK) chunks.push(ids.slice(i, i + IN_CHUNK));
    const snaps = await Promise.all(chunks.map((chunk) => this.col('notifications').where('complaintId', 'in', chunk).orderBy('createdAtMs', 'desc').limit(limit).get()));
    return snaps.flatMap((s) => s.docs.map((d) => d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs || (a.id < b.id ? 1 : -1))
      .slice(0, limit);
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }

  async listComplaintsDueForTextRemoval({ nowMs, limit = 200 }) {
    const snap = await this.col('complaints').where('textPurged', '==', false).where('textPurgeAtMs', '<=', nowMs).orderBy('textPurgeAtMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listPairsDueForDeletion({ nowMs, limit = 200 }) {
    const snap = await this.col('pairs').where('deleteAtMs', '<=', nowMs).orderBy('deleteAtMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listNotificationsDueForDeletion({ nowMs, limit = 200 }) {
    const snap = await this.col('notifications').where('deleteAtMs', '<=', nowMs).orderBy('deleteAtMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }
}

let developmentStore = null;

const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/**
 * Firestore when configured. Without it: an error (the API answers 503) in production and
 * preview, one in-memory store per process elsewhere (see the file header).
 */
export async function getProductionDuplicateGrievanceStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreDuplicateGrievanceStore(db);
  if (isDeployedEnv(env)) throw new DuplicateGrievanceStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryDuplicateGrievanceStore();
  return developmentStore;
}

export function resetDevelopmentDuplicateGrievanceStoreForTests() {
  developmentStore = null;
}
