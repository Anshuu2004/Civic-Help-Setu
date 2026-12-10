/* global process */
/**
 * api/_lib/illegalDumpingHotspotStore.js
 *
 * Persistent storage for the illegal-dumping reporting and hotspot inspection workflow (#2745).
 *
 * Both stores keep the same records (reports, hotspots, review items, inspection tasks, the
 * hash-chained audit log and in-app notifications) behind the same interface:
 *   loadState()                -> { version, auditHead, reports, hotspots, tasks, reviewItems }
 *   commit(changes)            -> { version }   (throws code 'version_conflict' if someone else wrote first)
 *   listAudit({ limit })       -> newest first
 *   listNotifications({ reporter, staffWards, limit }) -> newest first
 *
 * Every write goes through `commit`, which checks that the stored version is still the one that was
 * loaded and then bumps it. That serialises writers, keeps the audit chain linear (seq and prevHash
 * follow the stored head) and lets the handler retry on a conflict.
 *
 * FirestoreIllegalDumpingStore is used when Firebase Admin is configured (FIREBASE_SERVICE_ACCOUNT).
 * Without it, development and preview use InMemoryIllegalDumpingStore seeded with SYNTHETIC demo
 * records (lost when the process restarts). In production (VERCEL_ENV=production) the API refuses
 * to fall back unless ILLEGAL_DUMPING_ALLOW_MEMORY_STORE=true, so reports are never silently lost.
 */

import { getFirestoreAdmin } from './firebaseAdmin.js';
import { buildSyntheticDemoState } from '../../src/services/illegalDumpingWorkflowService.js';

export const MAX_LOADED_REPORTS = 5000;
export const MAX_LOADED_HOTSPOTS = 2000;
export const MAX_LOADED_TASKS = 2000;
export const MAX_WRITES_PER_COMMIT = 450;

export const COLLECTIONS = Object.freeze({
  meta: 'illegalDumpingMeta',
  reports: 'illegalDumpingReports',
  hotspots: 'illegalDumpingHotspots',
  tasks: 'illegalDumpingTasks',
  reviewItems: 'illegalDumpingReviewItems',
  audit: 'illegalDumpingAudit',
  notifications: 'illegalDumpingNotifications',
});

export class IllegalDumpingStoreError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const clone = (value) => JSON.parse(JSON.stringify(value));
const auditDocId = (seq) => String(seq).padStart(12, '0');
const clampLimit = (limit, def, max) => Math.min(max, Math.max(1, Number.parseInt(limit, 10) || def));

function writeCount(changes) {
  return (changes.reports || []).length + (changes.hotspots || []).length + (changes.tasks || []).length
    + (changes.reviewItems || []).length + (changes.auditEntries || []).length + (changes.notifications || []).length + 1;
}

function checkChanges(changes, currentHead) {
  if (!changes || !Number.isInteger(changes.expectedVersion)) throw new IllegalDumpingStoreError('invalid_commit');
  if (writeCount(changes) > MAX_WRITES_PER_COMMIT) throw new IllegalDumpingStoreError('commit_too_large');
  const entries = changes.auditEntries || [];
  // The new entries must continue the stored chain exactly.
  let prevSeq = currentHead ? currentHead.seq : 0;
  let prevHash = currentHead ? currentHead.hash : 'GENESIS';
  for (const e of entries) {
    if (e.seq !== prevSeq + 1 || e.prevHash !== prevHash) throw new IllegalDumpingStoreError('audit_chain_mismatch');
    prevSeq = e.seq; prevHash = e.hash;
  }
  return entries.length ? { seq: prevSeq, hash: prevHash } : currentHead;
}

/** In-memory store with the production interface. For tests and local development only. */
export class InMemoryIllegalDumpingStore {
  constructor({ seed = null } = {}) {
    this.kind = 'memory';
    this.version = 0;
    this.auditHead = null;
    this.reports = new Map();
    this.hotspots = new Map();
    this.tasks = new Map();
    this.reviewItems = new Map();
    this.audit = [];
    this.notifications = new Map();
    if (seed) this.applySync({ ...seed, expectedVersion: 0 });
  }

  applySync(changes) {
    if (!changes || !Number.isInteger(changes.expectedVersion)) throw new IllegalDumpingStoreError('invalid_commit');
    // Version first: a stale request must get a conflict (and retry), not a chain mismatch.
    if (changes.expectedVersion !== this.version) throw new IllegalDumpingStoreError('version_conflict');
    const head = checkChanges(changes, this.auditHead);
    for (const r of changes.reports || []) this.reports.set(r.reportId, clone(r));
    for (const h of changes.hotspots || []) this.hotspots.set(h.key, clone(h));
    for (const x of changes.tasks || []) this.tasks.set(x.id, clone(x));
    for (const x of changes.reviewItems || []) this.reviewItems.set(x.id, clone(x));
    for (const e of changes.auditEntries || []) this.audit.push(clone(e));
    for (const n of changes.notifications || []) this.notifications.set(n.id, clone(n));
    this.auditHead = head ? { ...head } : null;
    this.version += 1;
    return { version: this.version };
  }

  async loadState() {
    const reports = [...this.reports.values()]
      .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0))
      .slice(0, MAX_LOADED_REPORTS);
    return clone({
      version: this.version,
      auditHead: this.auditHead,
      reports,
      hotspots: [...this.hotspots.values()].slice(0, MAX_LOADED_HOTSPOTS),
      tasks: [...this.tasks.values()].slice(0, MAX_LOADED_TASKS),
      reviewItems: [...this.reviewItems.values()],
    });
  }

  async commit(changes) {
    return this.applySync(changes);
  }

  async listAudit({ limit = 50 } = {}) {
    const n = clampLimit(limit, 50, 100);
    return clone(this.audit.slice(-n).reverse());
  }

  async listNotifications({ reporter = null, staffWards = null, limit = 50 } = {}) {
    const n = clampLimit(limit, 50, 100);
    const all = [...this.notifications.values()].filter((x) => (reporter && x.recipient === reporter)
      || (Array.isArray(staffWards) && x.audience === 'staff' && (staffWards.includes('*') || staffWards.includes(x.wardId))));
    return clone(all.sort((a, b) => b.seq - a.seq || (a.id < b.id ? -1 : 1)).slice(0, n));
  }
}

/** Firestore-backed store. Server-only collections (the Firestore rules deny all client access). */
export class FirestoreIllegalDumpingStore {
  constructor(db) {
    this.kind = 'firestore';
    this.db = db;
  }

  col(name) { return this.db.collection(COLLECTIONS[name]); }

  async loadState() {
    // Read the version first: a commit that lands while the collections are read changes the
    // version, so the later commit of this request fails with a conflict and is retried.
    const meta = await this.col('meta').doc('state').get();
    const m = meta.exists ? meta.data() : {};
    const data = (snap) => snap.docs.map((d) => d.data());
    const [reports, hotspots, tasks, reviewItems] = await Promise.all([
      this.col('reports').orderBy('submittedAt', 'desc').limit(MAX_LOADED_REPORTS).get(),
      this.col('hotspots').limit(MAX_LOADED_HOTSPOTS).get(),
      this.col('tasks').limit(MAX_LOADED_TASKS).get(),
      this.col('reviewItems').limit(MAX_LOADED_HOTSPOTS).get(),
    ]);
    return {
      version: Number.isInteger(m.version) ? m.version : 0,
      auditHead: Number.isInteger(m.auditSeq) && m.auditSeq > 0 ? { seq: m.auditSeq, hash: m.auditHash } : null,
      reports: data(reports), hotspots: data(hotspots), tasks: data(tasks), reviewItems: data(reviewItems),
    };
  }

  async commit(changes) {
    if (!changes || !Number.isInteger(changes.expectedVersion)) throw new IllegalDumpingStoreError('invalid_commit');
    if (writeCount(changes) > MAX_WRITES_PER_COMMIT) throw new IllegalDumpingStoreError('commit_too_large');
    const metaRef = this.col('meta').doc('state');
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(metaRef);
      const m = snap.exists ? snap.data() : {};
      const current = Number.isInteger(m.version) ? m.version : 0;
      if (current !== changes.expectedVersion) throw new IllegalDumpingStoreError('version_conflict');
      const head = checkChanges(changes, Number.isInteger(m.auditSeq) && m.auditSeq > 0 ? { seq: m.auditSeq, hash: m.auditHash } : null);
      for (const r of changes.reports || []) tx.set(this.col('reports').doc(r.reportId), clone(r));
      for (const h of changes.hotspots || []) tx.set(this.col('hotspots').doc(h.key), clone(h));
      for (const x of changes.tasks || []) tx.set(this.col('tasks').doc(x.id), clone(x));
      for (const x of changes.reviewItems || []) tx.set(this.col('reviewItems').doc(x.id), clone(x));
      for (const e of changes.auditEntries || []) tx.create(this.col('audit').doc(auditDocId(e.seq)), clone(e));
      for (const n of changes.notifications || []) tx.set(this.col('notifications').doc(n.id), clone(n));
      tx.set(metaRef, {
        version: current + 1,
        auditSeq: head ? head.seq : 0,
        auditHash: head ? head.hash : 'GENESIS',
        updatedAt: new Date().toISOString(),
      });
      return { version: current + 1 };
    });
  }

  async listAudit({ limit = 50 } = {}) {
    const n = clampLimit(limit, 50, 100);
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(n).get();
    return snap.docs.map((d) => d.data());
  }

  async listNotifications({ reporter = null, staffWards = null, limit = 50 } = {}) {
    const n = clampLimit(limit, 50, 100);
    const queries = [];
    if (reporter) queries.push(this.col('notifications').where('recipient', '==', reporter).orderBy('seq', 'desc').limit(n).get());
    if (Array.isArray(staffWards) && staffWards.length) {
      if (staffWards.includes('*')) queries.push(this.col('notifications').where('audience', '==', 'staff').orderBy('seq', 'desc').limit(n).get());
      else {
        const feeds = staffWards.slice(0, 30).map((w) => `staff:${w}`);
        queries.push(this.col('notifications').where('recipient', 'in', feeds).orderBy('seq', 'desc').limit(n).get());
      }
    }
    const seen = new Map();
    for (const snap of await Promise.all(queries)) for (const d of snap.docs) seen.set(d.id, d.data());
    return [...seen.values()].sort((a, b) => b.seq - a.seq || (a.id < b.id ? -1 : 1)).slice(0, n);
  }
}

let memoryStore = null;
let firestoreStore = null;

/** The shared in-memory store, seeded with synthetic demo records on first use. */
export function getDefaultInMemoryIllegalDumpingStore() {
  if (!memoryStore) memoryStore = new InMemoryIllegalDumpingStore({ seed: buildSyntheticDemoState(Date.now()) });
  return memoryStore;
}

export function resetIllegalDumpingStoresForTests() {
  memoryStore = null;
  firestoreStore = null;
}

export async function getProductionIllegalDumpingStore({ env = process.env, getDb = getFirestoreAdmin } = {}) {
  if (firestoreStore) return firestoreStore;
  const db = await getDb();
  if (db) {
    firestoreStore = new FirestoreIllegalDumpingStore(db);
    return firestoreStore;
  }
  if (env && env.VERCEL_ENV === 'production' && env.ILLEGAL_DUMPING_ALLOW_MEMORY_STORE !== 'true') {
    throw new IllegalDumpingStoreError('storage_unavailable');
  }
  return getDefaultInMemoryIllegalDumpingStore();
}
