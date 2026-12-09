/* global process */
/**
 * api/_lib/toiletInspectionStore.js
 *
 * Persistent storage for the public toilet inspection workflow (#2746).
 *
 * - FirestoreToiletInspectionStore: production store (firebase-admin via getFirestoreAdmin()).
 *   Each workflow step runs in one Firestore transaction: the inspection, its tickets,
 *   notifications and the hash-chained audit entries are written together or not at all.
 * - createMemoryInspectionStore (re-exported): same interface, for tests and local development.
 *
 * It does not reuse the FirestoreToiletStore class from publicToiletStore.js: that store is
 * the anonymous citizen-report moderation queue (#758/#1126), a different record type with a
 * different lifecycle. This store follows the same patterns (getFirestoreAdmin, transactions,
 * idempotent create, no production memory fallback) and reuses its ToiletStoreError class.
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview (NODE_ENV=production or VERCEL_ENV=production|preview): the API
 *     answers 503 storage_unavailable and saves nothing;
 *   - anything else (local development, tests): one in-memory store per process. Data is lost
 *     when the process stops; GET /api/toilet-inspections/me reports storage "memory".
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { ToiletStoreError } from './publicToiletStore.js';
import { chainAuditEntry } from '../../src/services/toiletInspectionWorkflow.js';
import { createMemoryInspectionStore } from '../../src/services/toiletInspectionMemoryStore.js';

export { ToiletStoreError, createMemoryInspectionStore };

export const TOILET_INSPECTION_COLLECTIONS = Object.freeze({
  inspections: 'toiletInspections',
  tickets: 'toiletMaintenanceTickets',
  notifications: 'toiletInspectionNotifications',
  audit: 'toiletInspectionAudit',
  meta: 'toiletInspectionMeta',
});

const AUDIT_HEAD_DOC = 'auditHead';
const auditDocId = (seq) => String(seq).padStart(12, '0');

export class FirestoreToiletInspectionStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
  }

  col(name) { return this.db.collection(TOILET_INSPECTION_COLLECTIONS[name]); }

  /** Reads go straight to the transaction; writes are buffered and issued after the last read. */
  async runInTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = { inspections: new Map(), tickets: new Map() };
      const writes = [];
      const audits = [];
      const read = async (name, id) => {
        const snap = await t.get(this.col(name).doc(id));
        return snap.exists ? snap.data() : null;
      };
      const tx = {
        getInspection: async (id) => staged.inspections.get(id) ?? read('inspections', id),
        getTicket: async (id) => staged.tickets.get(id) ?? read('tickets', id),
        putInspection: (record) => {
          staged.inspections.set(record.inspectionId, record);
          writes.push([this.col('inspections').doc(record.inspectionId), record]);
        },
        putTicket: (ticket) => {
          staged.tickets.set(ticket.ticketId, ticket);
          writes.push([this.col('tickets').doc(ticket.ticketId), ticket]);
        },
        addNotification: (n) => { writes.push([this.col('notifications').doc(n.id), n]); },
        appendAudit: (fields) => { audits.push(fields); },
      };
      const result = await work(tx);
      if (audits.length) {
        const headRef = this.col('meta').doc(AUDIT_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of audits) {
          const entry = chainAuditEntry(head, fields);
          writes.push([this.col('audit').doc(auditDocId(entry.seq)), entry]);
          head = { seq: entry.seq, hash: entry.hash };
        }
        writes.push([headRef, head]);
      }
      for (const [ref, data] of writes) t.set(ref, data);
      return result;
    });
  }

  async getInspection(id) {
    const snap = await this.col('inspections').doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  async getTicket(id) {
    const snap = await this.col('tickets').doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  async listInspections({ jurisdictionKey = null, facilityId = null, status = null, inspectorRef = null, limit = 50 } = {}) {
    let q = this.col('inspections');
    if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
    if (facilityId) q = q.where('facilityId', '==', facilityId);
    if (status) q = q.where('status', '==', status);
    if (inspectorRef) q = q.where('inspectorRef', '==', inspectorRef);
    const snap = await q.orderBy('submittedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listTickets({ jurisdictionKey = null, facilityId = null, status = null, limit = 50 } = {}) {
    let q = this.col('tickets');
    if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
    if (facilityId) q = q.where('facilityId', '==', facilityId);
    if (status) q = q.where('status', '==', status);
    const snap = await q.orderBy('createdAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listNotifications({ role = null, jurisdictionKey = null, actorRef = null, limit = 30 } = {}) {
    const queries = [];
    if (actorRef) queries.push(this.col('notifications').where('audienceActorRef', '==', actorRef));
    if (role) {
      let q = this.col('notifications').where('audienceRole', '==', role);
      if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
      queries.push(q);
    }
    const snaps = await Promise.all(queries.map((q) => q.orderBy('createdAtMs', 'desc').limit(limit).get()));
    const byId = new Map();
    for (const snap of snaps) for (const d of snap.docs) byId.set(d.data().id, d.data());
    return [...byId.values()].sort((a, b) => b.createdAtMs - a.createdAtMs || (a.id < b.id ? 1 : -1)).slice(0, limit);
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }
}

let developmentStore = null;

const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/**
 * Firestore when configured. Without it: 503 in production and preview, one in-memory
 * store per process elsewhere (see the file header).
 */
export async function getProductionToiletInspectionStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreToiletInspectionStore(db);
  if (isDeployedEnv(env)) throw new ToiletStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryInspectionStore();
  return developmentStore;
}

export function resetDevelopmentToiletInspectionStoreForTests() {
  developmentStore = null;
}
