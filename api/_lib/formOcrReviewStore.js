/* global process */
/**
 * api/_lib/formOcrReviewStore.js
 *
 * Persistent storage for the government-form OCR review workflow (#2755).
 *
 * - FirestoreFormOcrReviewStore: production store (firebase-admin via getFirestoreAdmin()).
 *   Each workflow step runs in one Firestore transaction: the submission and its hash-chained
 *   audit entries are written (or deleted) together or not at all.
 * - createMemoryFormOcrReviewStore (re-exported): same interface, for tests and local development.
 *
 * Collections (server-only in firebase/firestore.rules):
 *   formOcrSubmissions/{submissionId}  value-free metadata + `sealed` (AES-GCM, see
 *                                      formOcrReviewSecrets.js) + `expiresAt` (Timestamp, used by
 *                                      the Firestore TTL policy in firestore.indexes.json)
 *   formOcrReviewAudit/{seq}           value-free hash-chained audit entries
 *   formOcrReviewMeta/auditHead        { seq, hash } of the latest audit entry
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview: the API answers 503 storage_unavailable and saves nothing;
 *   - anything else (local development, tests): one in-memory store per process.
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { chainAuditEntry } from '../../src/services/formOcrReviewWorkflow.js';
import { createMemoryFormOcrReviewStore } from '../../src/services/formOcrReviewMemoryStore.js';
import { isDeployedEnv } from './formOcrReviewSecrets.js';

export { createMemoryFormOcrReviewStore };

export class FormOcrReviewStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'FormOcrReviewStoreError';
    this.code = code;
  }
}

export const FORM_OCR_REVIEW_COLLECTIONS = Object.freeze({
  submissions: 'formOcrSubmissions',
  audit: 'formOcrReviewAudit',
  meta: 'formOcrReviewMeta',
});

const AUDIT_HEAD_DOC = 'auditHead';
const auditDocId = (seq) => String(seq).padStart(12, '0');

/** Firestore copy of a record: adds the TTL timestamp. */
const toDoc = (record) => ({ ...record, expiresAt: new Date(record.expiresAtMs) });
/** Plain record back: the TTL timestamp is a Firestore type and is dropped. */
function fromDoc(data) {
  if (!data) return null;
  const { expiresAt, ...record } = data;
  void expiresAt;
  return record;
}

export class FirestoreFormOcrReviewStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
  }

  col(name) {
    return this.db.collection(FORM_OCR_REVIEW_COLLECTIONS[name]);
  }

  /** Reads go straight to the transaction; writes are buffered and issued after the last read. */
  async runInTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = new Map();
      const writes = [];
      const audits = [];
      const tx = {
        getSubmission: async (id) => {
          if (staged.has(id)) return staged.get(id);
          const snap = await t.get(this.col('submissions').doc(id));
          return snap.exists ? fromDoc(snap.data()) : null;
        },
        putSubmission: (record) => {
          staged.set(record.submissionId, record);
          writes.push(['set', this.col('submissions').doc(record.submissionId), toDoc(record)]);
        },
        deleteSubmission: (id) => {
          staged.set(id, null);
          writes.push(['delete', this.col('submissions').doc(id)]);
        },
        appendAudit: (fields) => {
          audits.push(fields);
        },
      };
      const result = await work(tx);
      if (audits.length) {
        const headRef = this.col('meta').doc(AUDIT_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of audits) {
          const entry = chainAuditEntry(head, fields);
          writes.push(['set', this.col('audit').doc(auditDocId(entry.seq)), entry]);
          head = { seq: entry.seq, hash: entry.hash };
        }
        writes.push(['set', headRef, head]);
      }
      for (const [op, ref, data] of writes) {
        if (op === 'delete') t.delete(ref);
        else t.set(ref, data);
      }
      return result;
    });
  }

  async getSubmission(id) {
    const snap = await this.col('submissions').doc(id).get();
    return snap.exists ? fromDoc(snap.data()) : null;
  }

  async findByReceiptHash(hash) {
    if (!hash) return null;
    const snap = await this.col('submissions').where('receiptHash', '==', hash).limit(1).get();
    return snap.docs.length ? fromDoc(snap.docs[0].data()) : null;
  }

  async listByOwner(ownerRef, { limit = 50 } = {}) {
    const snap = await this.col('submissions').where('ownerRef', '==', ownerRef).orderBy('submittedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => fromDoc(d.data()));
  }

  async listQueue({ jurisdictionKey = null, status = null, limit = 50 } = {}) {
    let q = this.col('submissions');
    if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
    if (status) q = q.where('status', '==', status);
    const snap = await q.orderBy('updatedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => fromDoc(d.data()));
  }

  async listExpired(nowMs, { limit = 100 } = {}) {
    const snap = await this.col('submissions').where('expiresAtMs', '<=', nowMs).orderBy('expiresAtMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => fromDoc(d.data()));
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }
}

let developmentStore = null;

/**
 * Firestore when configured. Without it: 503 in production and preview, one in-memory
 * store per process elsewhere (see the file header).
 */
export async function getProductionFormOcrReviewStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreFormOcrReviewStore(db);
  if (isDeployedEnv(env)) throw new FormOcrReviewStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryFormOcrReviewStore();
  return developmentStore;
}

export function resetDevelopmentFormOcrReviewStoreForTests() {
  developmentStore = null;
}
