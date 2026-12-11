/* global process */
/**
 * api/_lib/handwrittenIntakeStore.js
 *
 * Server storage for handwritten counter intake records (#2756).
 *
 * - FirestoreHandwrittenIntakeStore: firebase-admin via getFirestoreAdmin(). Each step runs in
 *   one Firestore transaction: a received record and its audit entry are written together or
 *   not at all, and two submissions with the same intake id create one record.
 * - createMemoryIntakeStore (re-exported): same interface, for tests and local development.
 *
 * Collections (server only, see firebase/firestore.rules):
 *   handwrittenIntakeRecords   one document per intake id: values, counts, retention dates
 *   handwrittenIntakeAudit     value-free hash chain, one document per entry (seq)
 *   handwrittenIntakeMeta      the chain head
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview: the API answers 503 storage_unavailable and saves nothing;
 *   - anything else: one in-memory store per process (lost on restart); GET /me says "memory".
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { chainIntakeAudit } from '../../src/services/handwrittenIntakeWorkflow.js';
import { createMemoryIntakeStore } from '../../src/services/handwrittenIntakeMemoryStore.js';

export { createMemoryIntakeStore };

export class IntakeStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'IntakeStoreError';
    this.code = code;
  }
}

export const HANDWRITTEN_INTAKE_COLLECTIONS = Object.freeze({
  records: 'handwrittenIntakeRecords',
  audit: 'handwrittenIntakeAudit',
  meta: 'handwrittenIntakeMeta',
});

const AUDIT_HEAD_DOC = 'auditHead';
const auditDocId = (seq) => String(seq).padStart(12, '0');

export class FirestoreHandwrittenIntakeStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
  }

  col(name) {
    return this.db.collection(HANDWRITTEN_INTAKE_COLLECTIONS[name]);
  }

  /** Reads go to the transaction; writes are buffered and issued after the last read. */
  async runInTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = new Map();
      const audits = [];
      const tx = {
        getRecord: async (id) => {
          if (staged.has(id)) return staged.get(id);
          const snap = await t.get(this.col('records').doc(id));
          return snap.exists ? snap.data() : null;
        },
        putRecord: (doc) => { staged.set(doc.intakeId, doc); },
        appendAudit: (fields) => { audits.push(fields); },
      };
      const result = await work(tx);
      const writes = [...staged.values()].map((doc) => [this.col('records').doc(doc.intakeId), doc]);
      if (audits.length) {
        const headRef = this.col('meta').doc(AUDIT_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of audits) {
          const entry = chainIntakeAudit(head, fields);
          writes.push([this.col('audit').doc(auditDocId(entry.seq)), entry]);
          head = { seq: entry.seq, hash: entry.hash };
        }
        writes.push([headRef, head]);
      }
      for (const [ref, data] of writes) t.set(ref, data);
      return result;
    });
  }

  async getRecord(id) {
    const snap = await this.col('records').doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  async listRecords({ officeId = null, limit = 50 } = {}) {
    let q = this.col('records');
    if (officeId) q = q.where('officeId', '==', officeId);
    const snap = await q.orderBy('receivedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listExpired({ officeId = null, nowMs, limit = 200 } = {}) {
    let q = this.col('records');
    if (officeId) q = q.where('officeId', '==', officeId);
    const snap = await q.where('status', '==', 'received').where('retainUntilMs', '<=', nowMs).orderBy('retainUntilMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }
}

let developmentStore = null;

const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/** Firestore when configured. Without it: 503 in production and preview, memory elsewhere. */
export async function getProductionHandwrittenIntakeStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreHandwrittenIntakeStore(db);
  if (isDeployedEnv(env)) throw new IntakeStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryIntakeStore();
  return developmentStore;
}

export function resetDevelopmentHandwrittenIntakeStoreForTests() {
  developmentStore = null;
}
