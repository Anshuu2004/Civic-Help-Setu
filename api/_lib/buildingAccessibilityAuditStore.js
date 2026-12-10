/* global process */
/**
 * api/_lib/buildingAccessibilityAuditStore.js
 *
 * Persistent storage for the public-building accessibility audit workflow (#2751).
 *
 * - FirestoreBuildingAuditStore: production store (firebase-admin via getFirestoreAdmin()).
 *   Each workflow step runs in one Firestore transaction: the audit record, its
 *   notifications and the hash-chained audit-log entries are written together or not at
 *   all. The chain uses SHA-256 in the format of the core createAuditLog().
 * - createMemoryAuditStore (re-exported): same interface, for tests and local development.
 *
 * When Firestore is not configured (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview (NODE_ENV=production or VERCEL_ENV=production|preview): the
 *     API answers 503 storage_unavailable and saves nothing;
 *   - anything else (local development, tests): one in-memory store per process. Data is
 *     lost when the process stops; GET /api/building-accessibility-audits/me reports "memory".
 */
import { createHash } from 'node:crypto';
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { chainAuditEntry } from '../../src/services/buildingAccessibilityAuditWorkflow.js';
import { createMemoryAuditStore } from '../../src/services/buildingAccessibilityAuditMemoryStore.js';

export { createMemoryAuditStore };

export const BUILDING_AUDIT_COLLECTIONS = Object.freeze({
  audits: 'buildingAccessibilityAudits',
  notifications: 'buildingAccessibilityAuditNotifications',
  log: 'buildingAccessibilityAuditLog',
  meta: 'buildingAccessibilityAuditMeta',
});

export class BuildingAuditStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'BuildingAuditStoreError';
    this.code = code;
  }
}

export const sha256Hex = (text) => createHash('sha256').update(String(text), 'utf8').digest('hex');

const LOG_HEAD_DOC = 'auditLogHead';
const logDocId = (seq) => String(seq).padStart(12, '0');

export class FirestoreBuildingAuditStore {
  constructor(db) {
    this.db = db;
    this.mode = 'firestore';
    this.auditSign = sha256Hex;
  }

  col(name) { return this.db.collection(BUILDING_AUDIT_COLLECTIONS[name]); }

  /** Reads go straight to the transaction; writes are buffered and issued after the last read. */
  async runInTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = new Map();
      const writes = [];
      const entries = [];
      const tx = {
        getAudit: async (id) => {
          if (staged.has(id)) return JSON.parse(JSON.stringify(staged.get(id)));
          const snap = await t.get(this.col('audits').doc(id));
          return snap.exists ? snap.data() : null;
        },
        putAudit: (record) => {
          staged.set(record.auditId, record);
          writes.push([this.col('audits').doc(record.auditId), record]);
        },
        addNotification: (n) => { writes.push([this.col('notifications').doc(n.id), n]); },
        appendAudit: (fields) => { entries.push(fields); },
      };
      const result = await work(tx);
      if (entries.length) {
        const headRef = this.col('meta').doc(LOG_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of entries) {
          const entry = chainAuditEntry(head, fields, this.auditSign);
          writes.push([this.col('log').doc(logDocId(entry.seq)), entry]);
          head = { seq: entry.seq, hash: entry.hash };
        }
        writes.push([headRef, head]);
      }
      for (const [ref, data] of writes) t.set(ref, data);
      return result;
    });
  }

  async getAudit(id) {
    const snap = await this.col('audits').doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  /** Equality filters in a fixed order, newest update first (indexes in firestore.indexes.json). */
  async listAudits({ jurisdictionKey = null, buildingId = null, status = null, surveyorRef = null, limit = 50 } = {}) {
    let q = this.col('audits');
    if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
    if (buildingId) q = q.where('buildingId', '==', buildingId);
    if (status) q = q.where('status', '==', status);
    if (surveyorRef) q = q.where('surveyorRef', '==', surveyorRef);
    const snap = await q.orderBy('updatedAtMs', 'desc').limit(limit).get();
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

  async listAuditLog({ limit = 100 } = {}) {
    const snap = await this.col('log').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }
}

let developmentStore = null;

export const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/** Firestore when configured. Without it: 503 in production and preview, memory elsewhere. */
export async function getProductionBuildingAuditStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreBuildingAuditStore(db);
  if (isDeployedEnv(env)) throw new BuildingAuditStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryAuditStore();
  return developmentStore;
}

export function resetDevelopmentBuildingAuditStoreForTests() {
  developmentStore = null;
}
