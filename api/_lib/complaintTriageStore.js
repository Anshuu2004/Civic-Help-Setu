/* global process */
/**
 * api/_lib/complaintTriageStore.js
 *
 * Storage for the complaint triage workflow (#2752).
 *
 *  - FirestoreComplaintTriageStore: production store (firebase-admin). Every commit is
 *    one Firestore transaction, so a complaint change, its notifications and its
 *    audit entries are written together or not at all. Replace and delete check the
 *    stored version, so two staff members cannot overwrite each other.
 *  - MemoryComplaintTriageStore (re-exported): same interface, for tests, local
 *    development and the in-browser demo.
 *
 * Without Firestore (no FIREBASE_SERVICE_ACCOUNT):
 *  - in production or preview (NODE_ENV=production, VERCEL_ENV=production|preview)
 *    the API refuses to store anything and answers 503 `storage_unavailable`;
 *  - elsewhere it uses one in-memory store per server instance and reports
 *    `persistent: false`, so the page can say records are temporary.
 *
 * Collections (server only, see firebase/firestore.rules):
 *   complaintTriageComplaints, complaintTriageReceipts, complaintTriageNotifications,
 *   complaintTriageAuditEntries, complaintTriageAuditHeads.
 * The composite indexes for the list queries are in firebase/firestore.indexes.json.
 */
import { FieldPath } from 'firebase-admin/firestore';
import { getFirestoreAdmin } from './firebaseAdmin.js';
import {
  MemoryComplaintTriageStore,
  checkCollection,
  checkDue,
  checkOps,
  checkWhere,
  clampLimit,
  decodeCursor,
  encodeCursor,
  storeError,
} from '../../src/services/complaintTriageMemoryStore.js';

export { MemoryComplaintTriageStore };

export const FIRESTORE_COLLECTIONS = Object.freeze({
  complaints: 'complaintTriageComplaints',
  receipts: 'complaintTriageReceipts',
  notifications: 'complaintTriageNotifications',
  auditEntries: 'complaintTriageAuditEntries',
  auditHeads: 'complaintTriageAuditHeads',
});

export class FirestoreComplaintTriageStore {
  constructor(db, { documentId = () => FieldPath.documentId() } = {}) {
    this.db = db;
    this.kind = 'firestore';
    this.persistent = true;
    this.documentId = documentId;
  }

  ref(collection, id) {
    return this.db.collection(FIRESTORE_COLLECTIONS[checkCollection(collection)]).doc(id);
  }

  async get(collection, id) {
    const snapshot = await this.ref(collection, id).get();
    return snapshot.exists ? snapshot.data() : null;
  }

  /** Equality filters, newest `updatedAt` first, then document id; needs a composite index per filter set. */
  async list(collection, { where = {}, limit = 50, cursor = null } = {}) {
    const lim = clampLimit(limit);
    const after = decodeCursor(cursor);
    let query = this.db.collection(FIRESTORE_COLLECTIONS[checkCollection(collection)]);
    for (const [field, value] of Object.entries(checkWhere(where))) query = query.where(field, '==', value);
    query = query.orderBy('updatedAt', 'desc').orderBy(this.documentId(), 'desc');
    if (after) query = query.startAfter(after[0], after[1]);
    const snapshot = await query.limit(lim + 1).get();
    const items = snapshot.docs.slice(0, lim).map((doc) => doc.data());
    const last = items.at(-1);
    return { items, nextCursor: snapshot.docs.length > lim && last ? encodeCursor(last.updatedAt, last.id) : null };
  }

  /** One range filter on a single numeric field, ordered by that field: a single-field index is enough. */
  async listDue(collection, { field, atOrBefore, limit = 100 } = {}) {
    checkDue({ field, atOrBefore });
    const snapshot = await this.db.collection(FIRESTORE_COLLECTIONS[checkCollection(collection)])
      .where(field, '<=', atOrBefore)
      .orderBy(field, 'asc')
      .limit(clampLimit(limit, 100))
      .get();
    return snapshot.docs.map((doc) => doc.data());
  }

  async commit(ops) {
    const checked = checkOps(ops);
    return this.db.runTransaction(async (tx) => {
      const refs = checked.map((op) => this.ref(op.collection, op.id));
      // Firestore transactions must read everything before the first write.
      const snapshots = [];
      for (const ref of refs) snapshots.push(await tx.get(ref));
      checked.forEach((op, i) => {
        const snapshot = snapshots[i];
        if (op.op === 'create' && snapshot.exists) throw storeError('already_exists', 'document already exists');
        if (op.op !== 'create') {
          if (!snapshot.exists) throw storeError('not_found', 'document not found');
          if (snapshot.data().version !== op.expectedVersion) throw storeError('version_conflict', 'document changed since it was read');
        }
      });
      checked.forEach((op, i) => {
        if (op.op === 'create') tx.create(refs[i], op.doc);
        else if (op.op === 'replace') tx.set(refs[i], op.doc);
        else tx.delete(refs[i]);
      });
      return checked.map((op) => op.doc || null);
    });
  }
}

let firestoreStore = null;
let memoryFallback = null;

export function isProductionLike(env = process.env || {}) {
  return env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
}

/**
 * Firestore when configured. Otherwise an in-memory store outside production and
 * preview, and a `storage_unavailable` error there (fail closed rather than lose records).
 */
export async function getProductionComplaintTriageStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  let db;
  try {
    db = await getDb();
  } catch {
    db = null;
  }
  if (db) {
    if (!firestoreStore || firestoreStore.db !== db) firestoreStore = new FirestoreComplaintTriageStore(db);
    return firestoreStore;
  }
  if (isProductionLike(env)) throw storeError('storage_unavailable', 'Firestore is not configured');
  if (!memoryFallback) memoryFallback = new MemoryComplaintTriageStore();
  return memoryFallback;
}

export function resetComplaintTriageStoreForTests() {
  firestoreStore = null;
  memoryFallback = null;
}
