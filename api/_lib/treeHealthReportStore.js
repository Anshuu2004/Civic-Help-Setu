/* global process, Buffer */
/**
 * api/_lib/treeHealthReportStore.js
 *
 * Storage for tree-health reports and arborist inspections (#2747). Two stores share one
 * interface:
 *
 *   FirestoreTreeHealthStore  production. Collections treeHealthCases, treeHealthAudit,
 *                             treeHealthAuditHead (one document) and treeHealthWeatherAlerts.
 *                             A case write and its audit entries commit in one transaction,
 *                             with an optimistic version check on the case.
 *   InMemoryTreeHealthStore   tests and local development. Lost when the process stops.
 *
 * getProductionTreeHealthStore() returns the Firestore store when FIREBASE_SERVICE_ACCOUNT is
 * set. Without it, a Vercel production deployment (VERCEL_ENV=production) refuses with
 * storage_unavailable, so reports are never silently kept in memory there; previews and local
 * runs fall back to the in-memory store and the API reports `storage: "memory"`.
 *
 * Audit entries are re-chained onto the stored head with the core's hashing
 * (rechainAuditEntries), so verifyAuditChain() from the core checks the stored log.
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { CASE_ID_RE, rechainAuditEntries } from '../../src/services/treeHealthReportWorkflow.js';
import { verifyAuditChain } from '../../src/services/treeHealthReportingService.js';

export class TreeHealthStoreError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export const TREE_HEALTH_COLLECTIONS = Object.freeze({
  cases: 'treeHealthCases',
  audit: 'treeHealthAudit',
  auditHead: 'treeHealthAuditHead',
  weather: 'treeHealthWeatherAlerts',
});

const MAX_PAGE = 50;
const GENESIS_HEAD = Object.freeze({ seq: 0, hash: 'GENESIS' });
const copy = (x) => JSON.parse(JSON.stringify(x));
export const clampLimit = (value, fallback = 20) => Math.min(MAX_PAGE, Math.max(1, Number.parseInt(value, 10) || fallback));
const byPriority = (a, b) => b.urgencyScore - a.urgencyScore || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byNewest = (a, b) => (a.firstReportedAt < b.firstReportedAt ? 1 : a.firstReportedAt > b.firstReportedAt ? -1 : 0);

export function encodeCursor(score, id) {
  return Buffer.from(JSON.stringify([score, id])).toString('base64url');
}

export function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return null;
  if (typeof cursor !== 'string' || cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new TreeHealthStoreError('invalid_cursor');
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (!Array.isArray(value) || value.length !== 2 || !Number.isFinite(value[0]) || typeof value[1] !== 'string' || !CASE_ID_RE.test(value[1])) throw new Error('shape');
    return value;
  } catch {
    throw new TreeHealthStoreError('invalid_cursor');
  }
}

function pageOf(sorted, limit, cursor) {
  const n = clampLimit(limit);
  const after = decodeCursor(cursor);
  const start = after ? sorted.findIndex((c) => byPriority(c, { urgencyScore: after[0], id: after[1] }) > 0) : 0;
  const rest = start < 0 ? [] : sorted.slice(start);
  const items = rest.slice(0, n);
  const last = items[items.length - 1];
  return { items, nextCursor: rest.length > n && last ? encodeCursor(last.urgencyScore, last.id) : null };
}

/** Verify a stored segment: from genesis when it starts at seq 1, otherwise from its first entry. */
function verifySegment(ascending) {
  if (!ascending.length) return { ok: true, length: 0, partial: false };
  const first = ascending[0];
  const result = verifyAuditChain(ascending, { prevHash: first.prevHash, startSeq: first.seq });
  return { ...result, partial: first.seq !== 1, fromSeq: first.seq };
}

export class InMemoryTreeHealthStore {
  constructor({ maxCases = 5000, maxAudit = 50000, maxAlerts = 500 } = {}) {
    this.kind = 'memory';
    this.persistent = false;
    this.maxCases = maxCases;
    this.maxAudit = maxAudit;
    this.maxAlerts = maxAlerts;
    this.cases = new Map();
    this.audit = [];
    this.head = { ...GENESIS_HEAD };
    this.alerts = new Map();
  }

  async getCase(id) {
    const c = this.cases.get(id);
    return c ? copy(c) : null;
  }

  _appendAudit(entries) {
    if (!entries || !entries.length) return [];
    if (this.audit.length + entries.length > this.maxAudit) throw new TreeHealthStoreError('store_full');
    const { entries: chained, head } = rechainAuditEntries(entries, this.head);
    this.audit.push(...chained);
    this.head = head;
    return chained;
  }

  /** Create (expectedVersion null) or update (expectedVersion = stored version) a case with its audit entries. */
  async commitCase({ record, expectedVersion = null, auditEntries = [] }) {
    if (!record || !CASE_ID_RE.test(record.id || '')) throw new TreeHealthStoreError('invalid_record');
    const current = this.cases.get(record.id);
    if (expectedVersion === null) {
      if (current) throw new TreeHealthStoreError('exists');
      if (this.cases.size >= this.maxCases) throw new TreeHealthStoreError('store_full');
    } else {
      if (!current) throw new TreeHealthStoreError('not_found');
      if (current.version !== expectedVersion) throw new TreeHealthStoreError('conflict');
    }
    const saved = copy(record);
    this._appendAudit(auditEntries);
    this.cases.set(saved.id, saved);
    return copy(saved);
  }

  async appendAudit(entries) {
    return this._appendAudit(entries);
  }

  async listRecentOpenCases({ jurisdictionId, sinceIso, limit = 200 }) {
    return [...this.cases.values()]
      .filter((c) => c.jurisdictionId === jurisdictionId && c.open && c.lastReportAt >= sinceIso)
      .sort((a, b) => (a.lastReportAt < b.lastReportAt ? 1 : -1))
      .slice(0, limit)
      .map(copy);
  }

  async listCases({ jurisdictionId, open = true, limit, cursor } = {}) {
    const sorted = [...this.cases.values()].filter((c) => c.jurisdictionId === jurisdictionId && c.open === open).sort(byPriority);
    const page = pageOf(sorted, limit, cursor);
    return { items: page.items.map(copy), nextCursor: page.nextCursor };
  }

  async listCasesByReporter(bucket, { limit } = {}) {
    return [...this.cases.values()]
      .filter((c) => Array.isArray(c.reporterBuckets) && c.reporterBuckets.includes(bucket))
      .sort(byNewest)
      .slice(0, clampLimit(limit))
      .map(copy);
  }

  async listAudit({ subjectId = null, limit } = {}) {
    const n = clampLimit(limit, 50);
    return this.audit.filter((e) => !subjectId || e.subjectId === subjectId).slice(-n).reverse().map(copy);
  }

  async verifyAudit() {
    return { ...verifyAuditChain(this.audit), partial: false, fromSeq: this.audit.length ? 1 : null };
  }

  async saveWeatherAlert(alert) {
    if (this.alerts.has(alert.id)) return { alert: copy(this.alerts.get(alert.id)), created: false };
    if (this.alerts.size >= this.maxAlerts) throw new TreeHealthStoreError('store_full');
    this.alerts.set(alert.id, copy(alert));
    return { alert: copy(alert), created: true };
  }

  async listWeatherAlerts({ jurisdictionId }) {
    return [...this.alerts.values()].filter((a) => a.jurisdictionId === jurisdictionId).map(copy);
  }
}

export class FirestoreTreeHealthStore {
  constructor(db) {
    this.kind = 'firestore';
    this.persistent = true;
    this.db = db;
    this.cases = db.collection(TREE_HEALTH_COLLECTIONS.cases);
    this.auditCol = db.collection(TREE_HEALTH_COLLECTIONS.audit);
    this.headRef = db.collection(TREE_HEALTH_COLLECTIONS.auditHead).doc('head');
    this.alertsCol = db.collection(TREE_HEALTH_COLLECTIONS.weather);
  }

  async getCase(id) {
    if (!CASE_ID_RE.test(id || '')) return null;
    const snap = await this.cases.doc(id).get();
    return snap.exists ? snap.data() : null;
  }

  _writeAudit(tx, headSnap, entries) {
    if (!entries || !entries.length) return;
    const head = headSnap && headSnap.exists ? headSnap.data() : GENESIS_HEAD;
    const { entries: chained, head: next } = rechainAuditEntries(entries, head);
    for (const e of chained) tx.create(this.auditCol.doc(String(e.seq).padStart(12, '0')), e);
    tx.set(this.headRef, next);
  }

  async commitCase({ record, expectedVersion = null, auditEntries = [] }) {
    if (!record || !CASE_ID_RE.test(record.id || '')) throw new TreeHealthStoreError('invalid_record');
    const ref = this.cases.doc(record.id);
    const saved = copy(record);
    return this.db.runTransaction(async (tx) => {
      // Firestore transactions need every read before the first write.
      const snap = await tx.get(ref);
      const headSnap = auditEntries.length ? await tx.get(this.headRef) : null;
      if (expectedVersion === null) {
        if (snap.exists) throw new TreeHealthStoreError('exists');
      } else {
        if (!snap.exists) throw new TreeHealthStoreError('not_found');
        if (snap.data().version !== expectedVersion) throw new TreeHealthStoreError('conflict');
      }
      tx.set(ref, saved);
      this._writeAudit(tx, headSnap, auditEntries);
      return saved;
    });
  }

  async appendAudit(entries) {
    if (!entries || !entries.length) return [];
    return this.db.runTransaction(async (tx) => {
      const headSnap = await tx.get(this.headRef);
      this._writeAudit(tx, headSnap, entries);
      return [];
    });
  }

  /** Index: jurisdictionId ASC, open ASC, lastReportAt ASC (firebase/firestore.indexes.json). */
  async listRecentOpenCases({ jurisdictionId, sinceIso, limit = 200 }) {
    const snap = await this.cases
      .where('jurisdictionId', '==', jurisdictionId)
      .where('open', '==', true)
      .where('lastReportAt', '>=', sinceIso)
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data());
  }

  /** Index: jurisdictionId ASC, open ASC, urgencyScore DESC, id ASC (firebase/firestore.indexes.json). */
  async listCases({ jurisdictionId, open = true, limit, cursor } = {}) {
    const n = clampLimit(limit);
    const after = decodeCursor(cursor);
    let query = this.cases
      .where('jurisdictionId', '==', jurisdictionId)
      .where('open', '==', open)
      .orderBy('urgencyScore', 'desc')
      .orderBy('id', 'asc');
    if (after) query = query.startAfter(after[0], after[1]);
    const snap = await query.limit(n + 1).get();
    const items = snap.docs.slice(0, n).map((d) => d.data());
    const last = items[items.length - 1];
    return { items, nextCursor: snap.docs.length > n && last ? encodeCursor(last.urgencyScore, last.id) : null };
  }

  async listCasesByReporter(bucket, { limit } = {}) {
    const snap = await this.cases.where('reporterBuckets', 'array-contains', bucket).limit(MAX_PAGE).get();
    return snap.docs.map((d) => d.data()).sort(byNewest).slice(0, clampLimit(limit));
  }

  async listAudit({ subjectId = null, limit } = {}) {
    const n = clampLimit(limit, 50);
    if (subjectId) {
      const snap = await this.auditCol.where('subjectId', '==', subjectId).limit(200).get();
      return snap.docs.map((d) => d.data()).sort((a, b) => b.seq - a.seq).slice(0, n);
    }
    const snap = await this.auditCol.orderBy('seq', 'desc').limit(n).get();
    return snap.docs.map((d) => d.data());
  }

  /** Checks the most recent `limit` entries (a partial check once the log is longer). */
  async verifyAudit({ limit = 500 } = {}) {
    const snap = await this.auditCol.orderBy('seq', 'desc').limit(limit).get();
    return verifySegment(snap.docs.map((d) => d.data()).reverse());
  }

  async saveWeatherAlert(alert) {
    const ref = this.alertsCol.doc(alert.id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return { alert: snap.data(), created: false };
      tx.create(ref, copy(alert));
      return { alert: copy(alert), created: true };
    });
  }

  async listWeatherAlerts({ jurisdictionId }) {
    const snap = await this.alertsCol.where('jurisdictionId', '==', jurisdictionId).limit(100).get();
    return snap.docs.map((d) => d.data());
  }
}

let memoryStore = null;

export function getMemoryTreeHealthStore() {
  if (!memoryStore) memoryStore = new InMemoryTreeHealthStore();
  return memoryStore;
}

export function resetMemoryTreeHealthStoreForTests() {
  memoryStore = null;
}

export async function getProductionTreeHealthStore({ env = process.env, getDb = getFirestoreAdmin } = {}) {
  const db = await getDb();
  if (db) return new FirestoreTreeHealthStore(db);
  if (env && env.VERCEL_ENV === 'production') throw new TreeHealthStoreError('storage_unavailable');
  return getMemoryTreeHealthStore();
}
