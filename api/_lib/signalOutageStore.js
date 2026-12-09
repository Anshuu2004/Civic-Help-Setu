/* global process */
/**
 * api/_lib/signalOutageStore.js
 *
 * Storage for traffic-signal outage and crossing visibility reports (#2743).
 *
 * One store class, two backends with the same small document API:
 *   - Firestore (firebase-admin) in production, when FIREBASE_SERVICE_ACCOUNT is set;
 *   - MemoryDocumentDb for tests and local development. It is not persistent: data is
 *     lost when the server process restarts. In production it is refused unless
 *     SIGNAL_OUTAGE_ALLOW_MEMORY_STORE=true is set on purpose (for a demo preview).
 *
 * Layout (Firestore paths):
 *   signalOutageIncidents/{incidentId}            incident + embedded review item
 *   signalOutageReports/{reportId}                one citizen report (pseudonymous bucket)
 *   signalOutageJurisdictions/{code}              audit chain head { auditSeq, auditHash }
 *   signalOutageJurisdictions/{code}/audit/{seq}  hash-chained audit entries
 *   signalOutageJurisdictions/{code}/notifications/{id}
 *
 * Every write of one workflow step happens in one transaction: the incident, its
 * review item, the report, the audit entries and the chain head move together. Queries
 * use single-field equality or a single orderBy only, so no composite index is needed.
 */

import { getFirestoreAdmin } from './firebaseAdmin.js';

export const SIGNAL_OUTAGE_COLLECTIONS = Object.freeze({
  incidents: 'signalOutageIncidents',
  reports: 'signalOutageReports',
  jurisdictions: 'signalOutageJurisdictions',
});

export const MAX_OPEN_INCIDENTS_PER_LOAD = 500;
const MAX_LIST = 200;

export class SignalOutageStoreError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const pad = (n) => String(n).padStart(10, '0');
const isOpen = (doc) => doc.status === 'open_unverified' || doc.status === 'verified';
const queueKeyFor = (doc) => `${doc.jurisdiction}|${isOpen(doc) ? 'open' : 'closed'}`;
const clampLimit = (limit, fallback) => Math.min(MAX_LIST, Math.max(1, Number.parseInt(limit, 10) || fallback));
const withoutQueueKey = (data) => {
  if (!data) return data;
  const out = { ...data };
  delete out.queueKey;
  return out;
};

export class SignalOutageStore {
  constructor(db, { kind = 'firestore', persistent = true } = {}) {
    if (!db) throw new SignalOutageStoreError('storage_unavailable');
    this.db = db;
    this.kind = kind;
    this.persistent = persistent;
    this.incidents = db.collection(SIGNAL_OUTAGE_COLLECTIONS.incidents);
    this.reports = db.collection(SIGNAL_OUTAGE_COLLECTIONS.reports);
    this.jurisdictions = db.collection(SIGNAL_OUTAGE_COLLECTIONS.jurisdictions);
  }

  info() {
    return { kind: this.kind, persistent: this.persistent };
  }

  /**
   * Load the state one workflow step needs, run `work(state)` and apply the writes it
   * returns, all in one transaction. `work` returns { result, writes } where writes is
   * { incidents, reports, notifications, audit } or null.
   */
  async transact(jurisdiction, { loadOpen = false, incidentId = null, reportId = null } = {}, work) {
    return this.db.runTransaction(async (tx) => {
      const jRef = this.jurisdictions.doc(jurisdiction);
      const jSnap = await tx.get(jRef);
      const headData = jSnap.exists ? jSnap.data() : null;
      const auditHead = headData && Number.isInteger(headData.auditSeq) && headData.auditSeq > 0
        ? { seq: headData.auditSeq, hash: headData.auditHash }
        : null;
      let incidents = [];
      if (loadOpen) {
        const snap = await tx.get(this.incidents.where('queueKey', '==', `${jurisdiction}|open`).limit(MAX_OPEN_INCIDENTS_PER_LOAD));
        incidents = snap.docs.map((d) => withoutQueueKey(d.data()));
      } else if (incidentId) {
        const snap = await tx.get(this.incidents.doc(incidentId));
        if (snap.exists) incidents = [withoutQueueKey(snap.data())];
      }
      let existingReport = null;
      if (reportId) {
        const snap = await tx.get(this.reports.doc(reportId));
        existingReport = snap.exists ? snap.data() : null;
      }

      const out = await work({ jurisdiction, auditHead, incidents, existingReport });
      const writes = out && out.writes;
      if (writes) {
        for (const inc of writes.incidents || []) {
          if (inc.jurisdiction !== jurisdiction) throw new SignalOutageStoreError('jurisdiction_mismatch');
          tx.set(this.incidents.doc(inc.id), plain({ ...inc, queueKey: queueKeyFor(inc) }));
        }
        for (const report of writes.reports || []) tx.set(this.reports.doc(report.reportId), plain(report));
        for (const n of writes.notifications || []) tx.set(jRef.collection('notifications').doc(n.id), plain(n));
        const audit = writes.audit || [];
        if (audit.length) {
          // Entries are stored exactly as hashed; adding a field would break verification.
          for (const entry of audit) tx.set(jRef.collection('audit').doc(pad(entry.seq)), plain(entry));
          const last = audit[audit.length - 1];
          tx.set(jRef, { jurisdiction, auditSeq: last.seq, auditHash: last.hash }, { merge: true });
        }
      }
      return out ? out.result : undefined;
    });
  }

  async getIncident(id) {
    const snap = await this.incidents.doc(id).get();
    return snap.exists ? withoutQueueKey(snap.data()) : null;
  }

  async getIncidents(ids) {
    const unique = [...new Set(ids)].slice(0, MAX_LIST);
    const docs = await Promise.all(unique.map((id) => this.getIncident(id)));
    return docs.filter(Boolean);
  }

  /** view: open | closed | all. Sorting is left to the caller (no composite index). */
  async listIncidents(jurisdiction, { view = 'open', limit = 100 } = {}) {
    const n = clampLimit(limit, 100);
    const query = view === 'all'
      ? this.incidents.where('jurisdiction', '==', jurisdiction)
      : this.incidents.where('queueKey', '==', `${jurisdiction}|${view === 'closed' ? 'closed' : 'open'}`);
    const snap = await query.limit(n).get();
    return snap.docs.map((d) => withoutQueueKey(d.data()));
  }

  async listReportsByReporter(reporterBucket, { limit = 50 } = {}) {
    const snap = await this.reports.where('reporterBucket', '==', reporterBucket).limit(clampLimit(limit, 50)).get();
    return snap.docs.map((d) => d.data()).sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
  }

  /** Newest first. */
  async listAudit(jurisdiction, { limit = 100 } = {}) {
    const snap = await this.jurisdictions.doc(jurisdiction).collection('audit').orderBy('seq', 'desc').limit(clampLimit(limit, 100)).get();
    return snap.docs.map((d) => d.data());
  }

  async getAuditHead(jurisdiction) {
    const snap = await this.jurisdictions.doc(jurisdiction).get();
    if (!snap.exists) return null;
    const data = snap.data();
    return Number.isInteger(data.auditSeq) ? { seq: data.auditSeq, hash: data.auditHash } : null;
  }

  /** Newest first. */
  async listNotifications(jurisdiction, { limit = 50 } = {}) {
    const snap = await this.jurisdictions.doc(jurisdiction).collection('notifications').orderBy('createdAt', 'desc').limit(clampLimit(limit, 50)).get();
    return snap.docs.map((d) => d.data());
  }
}

// ---------------------------------------------------------------------------
// MemoryDocumentDb: the subset of the Firestore Admin API the store uses, in memory.
// Transactions are serialised and atomic, and like Firestore they refuse a read after
// a write. It is the development and test backend, not a persistence layer.
// ---------------------------------------------------------------------------

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

class MemoryDocRef {
  constructor(db, path) {
    this.db = db;
    this.path = path;
    this.id = path.slice(path.lastIndexOf('/') + 1);
  }

  collection(name) {
    return new MemoryQuery(this.db, `${this.path}/${name}`);
  }

  async get() {
    return this.db.snapshotOf(this.path, this.db.docs);
  }
}

class MemoryQuery {
  constructor(db, path, filters = [], order = null, max = null) {
    this.db = db;
    this.path = path;
    this.filters = filters;
    this.order = order;
    this.max = max;
  }

  doc(id) {
    if (typeof id !== 'string' || !id || id.includes('/')) throw new SignalOutageStoreError('invalid_document_id');
    return new MemoryDocRef(this.db, `${this.path}/${id}`);
  }

  where(field, op, value) {
    if (op !== '==') throw new SignalOutageStoreError('unsupported_query');
    return new MemoryQuery(this.db, this.path, [...this.filters, [field, value]], this.order, this.max);
  }

  orderBy(field, direction = 'asc') {
    return new MemoryQuery(this.db, this.path, this.filters, [field, direction], this.max);
  }

  limit(n) {
    return new MemoryQuery(this.db, this.path, this.filters, this.order, n);
  }

  run(docs) {
    const prefix = `${this.path}/`;
    let rows = [];
    for (const [path, data] of docs) {
      if (!path.startsWith(prefix) || path.slice(prefix.length).includes('/')) continue;
      if (this.filters.every(([f, v]) => data[f] === v)) rows.push([path, data]);
    }
    if (this.order) {
      const [f, dir] = this.order;
      rows.sort(([pa, a], [pb, b]) => {
        const c = a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : pa < pb ? -1 : pa > pb ? 1 : 0;
        return dir === 'desc' ? -c : c;
      });
    } else {
      rows.sort(([pa], [pb]) => (pa < pb ? -1 : pa > pb ? 1 : 0));
    }
    if (Number.isInteger(this.max)) rows = rows.slice(0, this.max);
    const out = rows.map(([path, data]) => ({ id: path.slice(prefix.length), exists: true, data: () => clone(data) }));
    return { docs: out, size: out.length, empty: out.length === 0 };
  }

  async get() {
    return this.run(this.db.docs);
  }
}

export class MemoryDocumentDb {
  constructor({ maxDocs = 50000 } = {}) {
    this.docs = new Map();
    this.maxDocs = maxDocs;
    this.tail = Promise.resolve();
  }

  collection(path) {
    return new MemoryQuery(this, path);
  }

  snapshotOf(path, docs) {
    const data = docs.get(path);
    return { id: path.slice(path.lastIndexOf('/') + 1), exists: data !== undefined, data: () => clone(data) };
  }

  runTransaction(work) {
    const run = async () => {
      const writes = [];
      const tx = {
        get: async (target) => {
          if (writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          return target instanceof MemoryDocRef ? this.snapshotOf(target.path, this.docs) : target.run(this.docs);
        },
        set: (ref, data, options = {}) => {
          writes.push([ref.path, clone(data), !!options.merge]);
          return tx;
        },
      };
      const result = await work(tx);
      const next = new Map(this.docs);
      for (const [path, data, merge] of writes) next.set(path, merge && next.has(path) ? { ...next.get(path), ...data } : data);
      if (next.size > this.maxDocs) throw new SignalOutageStoreError('store_full');
      this.docs = next;
      return result;
    };
    const execution = this.tail.then(run);
    this.tail = execution.catch(() => {});
    return execution;
  }
}

// ---------------------------------------------------------------------------
// Store selection.
// ---------------------------------------------------------------------------

export function createMemorySignalOutageStore(options = {}) {
  return new SignalOutageStore(new MemoryDocumentDb(options), { kind: 'memory', persistent: false });
}

let memoryStore = null;
let firestoreStore = null;

/**
 * Firestore when it is configured. Otherwise an in-memory store in development and
 * tests, and an error (the API answers 503) in production, so a deployment without
 * storage never pretends to keep citizen reports.
 */
export async function getProductionSignalOutageStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  let db;
  try {
    db = await getDb();
  } catch {
    db = null;
  }
  if (db) {
    if (!firestoreStore || firestoreStore.db !== db) firestoreStore = new SignalOutageStore(db, { kind: 'firestore', persistent: true });
    return firestoreStore;
  }
  const production = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
  if (production && env.SIGNAL_OUTAGE_ALLOW_MEMORY_STORE !== 'true') throw new SignalOutageStoreError('storage_unavailable');
  if (!memoryStore) memoryStore = createMemorySignalOutageStore();
  return memoryStore;
}

export function resetSignalOutageStoresForTests() {
  memoryStore = null;
  firestoreStore = null;
}
