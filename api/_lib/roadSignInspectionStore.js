/* global process */
/**
 * api/_lib/roadSignInspectionStore.js
 *
 * Storage for the road-sign inspection workflow (#2750).
 *
 *  - FirestoreRoadSignInspectionStore: production store (firebase-admin). Every commit
 *    is one Firestore transaction, so a review decision, the task it creates, the
 *    inventory update and the notifications are written together or not at all.
 *  - MemoryRoadSignInspectionStore (re-exported): same interface, for tests, local
 *    development and the in-browser demo.
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *  - in production (NODE_ENV or VERCEL_ENV is "production") the API refuses to store
 *    anything and answers 503 `storage_unavailable`, unless
 *    ROAD_SIGN_INSPECTIONS_ALLOW_MEMORY=true is set on purpose;
 *  - elsewhere it uses one in-memory store per warm function instance. The API then
 *    reports `persistent: false` and the page shows that records are temporary.
 *
 * Collections are server-only (firestore.rules denies client access). Composite
 * indexes are in firebase/firestore.indexes.json.
 */
import { FieldPath } from 'firebase-admin/firestore';
import { getFirestoreAdmin } from './firebaseAdmin.js';
import {
  MemoryRoadSignInspectionStore,
  checkCollection,
  checkOps,
  checkWhere,
  clampLimit,
  decodeCursor,
  encodeCursor,
  storeError,
} from '../../src/services/roadSignInspectionMemoryStore.js';

export { MemoryRoadSignInspectionStore };

export const FIRESTORE_COLLECTIONS = Object.freeze({
  reports: 'roadSignInspectionReports',
  tasks: 'roadSignInspectionTasks',
  changes: 'roadSignInventoryChanges',
  assets: 'roadSignInventoryAssets',
  notifications: 'roadSignInspectionNotifications',
});

export class FirestoreRoadSignInspectionStore {
  constructor(db) {
    this.db = db;
    this.kind = 'firestore';
    this.persistent = true;
  }

  ref(collection, id) {
    return this.db.collection(FIRESTORE_COLLECTIONS[checkCollection(collection)]).doc(id);
  }

  async get(collection, id) {
    const snapshot = await this.ref(collection, id).get();
    return snapshot.exists ? snapshot.data() : null;
  }

  async list(collection, { where = {}, limit = 50, cursor = null } = {}) {
    const lim = clampLimit(limit);
    const after = decodeCursor(cursor);
    let query = this.db.collection(FIRESTORE_COLLECTIONS[checkCollection(collection)]);
    for (const [field, value] of Object.entries(checkWhere(where))) query = query.where(field, '==', value);
    query = query.orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
    if (after) query = query.startAfter(after[0], after[1]);
    const snapshot = await query.limit(lim + 1).get();
    const items = snapshot.docs.slice(0, lim).map((doc) => doc.data());
    const last = items.at(-1);
    return { items, nextCursor: snapshot.docs.length > lim && last ? encodeCursor(last.updatedAt, last.id) : null };
  }

  async commit(ops) {
    const checked = checkOps(ops);
    return this.db.runTransaction(async (tx) => {
      const refs = checked.map((op) => this.ref(op.collection, op.doc.id));
      // Firestore transactions must read everything before the first write.
      const snapshots = [];
      for (const ref of refs) snapshots.push(await tx.get(ref));
      checked.forEach((op, i) => {
        const snapshot = snapshots[i];
        if (op.op === 'create' && snapshot.exists) throw storeError('already_exists', 'document already exists');
        if (op.op === 'replace') {
          if (!snapshot.exists) throw storeError('not_found', 'document not found');
          if (snapshot.data().version !== op.expectedVersion) throw storeError('version_conflict', 'document changed since it was read');
        }
      });
      checked.forEach((op, i) => {
        if (op.op === 'create') tx.create(refs[i], op.doc);
        else tx.set(refs[i], op.doc);
      });
      return checked.map((op) => op.doc);
    });
  }

  async create(collection, doc) {
    return (await this.commit([{ op: 'create', collection, doc }]))[0];
  }

  async replace(collection, doc, expectedVersion) {
    return (await this.commit([{ op: 'replace', collection, doc, expectedVersion }]))[0];
  }
}

let firestoreStore = null;
let memoryFallback = null;

export function isProductionEnv(env = process.env || {}) {
  return env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
}

/**
 * Firestore when configured. Otherwise an in-memory store outside production, and a
 * `storage_unavailable` error in production (fail closed rather than lose records).
 */
export async function getProductionRoadSignInspectionStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await getDb();
  if (db) {
    if (!firestoreStore || firestoreStore.db !== db) firestoreStore = new FirestoreRoadSignInspectionStore(db);
    return firestoreStore;
  }
  if (isProductionEnv(env) && env.ROAD_SIGN_INSPECTIONS_ALLOW_MEMORY !== 'true') {
    throw storeError('storage_unavailable', 'Firestore is not configured');
  }
  if (!memoryFallback) memoryFallback = new MemoryRoadSignInspectionStore();
  return memoryFallback;
}

export function resetRoadSignInspectionStoreForTests() {
  firestoreStore = null;
  memoryFallback = null;
}
