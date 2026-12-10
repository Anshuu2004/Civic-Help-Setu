/* global process, Buffer */
/**
 * api/_lib/publicAssetDamageStore.js
 *
 * Storage for public-asset damage reports (#2749). Two implementations share one
 * interface:
 *   - FirestorePublicAssetDamageStore: production. Uses Firebase Admin, transactions
 *     for every write, idempotent intake keys and optimistic versions.
 *   - InMemoryPublicAssetDamageStore: tests and local development. Lost on restart.
 *
 * `getProductionPublicAssetDamageStore` returns Firestore when FIREBASE_SERVICE_ACCOUNT
 * is configured. Without it, development gets the in-memory store; a production
 * runtime (NODE_ENV or VERCEL_ENV "production") gets `storage_unavailable` (HTTP 503)
 * so reports are never accepted into memory that disappears, unless
 * PUBLIC_ASSET_DAMAGE_ALLOW_MEMORY_STORE=true is set on purpose for a demo.
 *
 * Interface (all async):
 *   createReport({ record, clientRequestId, fingerprint, notifications, auditEntries })
 *     -> { record, replayed }          throws idempotency_conflict
 *   getReport(reportId) -> record | null
 *   updateReport(reportId, expectedVersion, mutate(record) -> { record, notifications, auditEntries })
 *     -> record                        throws not_found, version_conflict
 *   mergeReports(primaryId, duplicateId, { primary, duplicate } versions, mutate(p, d) ->
 *     { primary, duplicate, notifications, auditEntries }) -> { primary, duplicate }
 *   listReports({ jurisdiction, status, limit, cursor }) -> { items, nextCursor }
 *   listRecentReports({ jurisdiction, sinceMs, limit }) -> items
 *   listReportsByReporter(reporterHash, { limit }) -> items
 *   listNotifications({ recipientKey, audience, limit }) -> items
 *   listAuditLog({ limit }) -> entries
 */

import { createHash, randomUUID } from 'node:crypto';
import { getFirestoreAdmin } from './firebaseAdmin.js';

export const REPORTS_COLLECTION = 'publicAssetDamageReports';
export const INTAKE_KEYS_COLLECTION = 'publicAssetDamageIntakeKeys';
export const NOTIFICATIONS_COLLECTION = 'publicAssetDamageNotifications';
export const AUDIT_COLLECTION = 'publicAssetDamageAudit';

const MAX_PAGE = 50;
const MAX_MEMORY_REPORTS = 2000;
const MAX_MEMORY_NOTIFICATIONS = 5000;
const MAX_MEMORY_AUDIT = 2000;
const SORT_KEY_RE = /^\d{15}\|[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

export class PublicAssetStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PublicAssetStoreError';
    this.code = code;
  }
}

const clean = (value) => JSON.parse(JSON.stringify(value));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const pageSize = (limit) => Math.min(MAX_PAGE, Math.max(1, Number.parseInt(limit, 10) || 20));

export function sortKeyFor(record) {
  return `${String(Math.max(0, Math.trunc(record.submittedAtMs))).padStart(15, '0')}|${record.reportId}`;
}

/** Adds the query fields the store needs (lower-case jurisdiction and a stable sort key). */
function indexed(record) {
  return { ...clean(record), jurisdictionKey: String(record.jurisdiction).toLowerCase(), sortKey: sortKeyFor(record) };
}

function stripIndex(row) {
  if (!row) return row;
  const { jurisdictionKey, sortKey, ...rest } = row;
  void jurisdictionKey;
  void sortKey;
  return rest;
}

export function encodeCursor(sortKey) {
  return Buffer.from(sortKey, 'utf8').toString('base64url');
}

export function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return null;
  if (typeof cursor !== 'string' || cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new PublicAssetStoreError('invalid_cursor');
  const value = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!SORT_KEY_RE.test(value)) throw new PublicAssetStoreError('invalid_cursor');
  return value;
}

export function intakeKeyId(reporterHash, clientRequestId) {
  return sha256(`${reporterHash || 'anonymous'}|${clientRequestId}`);
}

function checkVersion(current, expectedVersion) {
  if (expectedVersion !== undefined && expectedVersion !== null && current.version !== expectedVersion) throw new PublicAssetStoreError('version_conflict');
}

function checkNextVersion(current, next) {
  if (!next || next.version !== current.version + 1 || next.reportId !== current.reportId) throw new PublicAssetStoreError('version_conflict');
}

/* ------------------------------------------------------------------ in memory */

export class InMemoryPublicAssetDamageStore {
  constructor() {
    this.kind = 'memory';
    this.reports = new Map();
    this.intakeKeys = new Map();
    this.notifications = [];
    this.audit = [];
  }

  writeSide(notifications = [], auditEntries = []) {
    for (const n of notifications) {
      const id = sha256(n.notificationId);
      if (!this.notifications.some((x) => x.id === id)) this.notifications.unshift({ id, ...clean(n) });
    }
    if (this.notifications.length > MAX_MEMORY_NOTIFICATIONS) this.notifications.length = MAX_MEMORY_NOTIFICATIONS;
    for (const a of auditEntries) this.audit.unshift(clean(a));
    if (this.audit.length > MAX_MEMORY_AUDIT) this.audit.length = MAX_MEMORY_AUDIT;
  }

  async createReport({ record, clientRequestId, fingerprint, notifications = [], auditEntries = [] }) {
    const keyId = intakeKeyId(record.reporterHash, clientRequestId);
    const key = this.intakeKeys.get(keyId);
    if (key) {
      if (key.fingerprint !== fingerprint || !this.reports.has(key.reportId)) throw new PublicAssetStoreError('idempotency_conflict');
      return { record: stripIndex(clean(this.reports.get(key.reportId))), replayed: true };
    }
    if (this.reports.has(record.reportId)) throw new PublicAssetStoreError('duplicate_id');
    this.intakeKeys.set(keyId, { reportId: record.reportId, fingerprint });
    this.reports.set(record.reportId, indexed(record));
    if (this.reports.size > MAX_MEMORY_REPORTS) {
      const oldest = [...this.reports.values()].sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))[0];
      this.reports.delete(oldest.reportId);
    }
    this.writeSide(notifications, auditEntries);
    return { record: clean(record), replayed: false };
  }

  async getReport(reportId) {
    const row = this.reports.get(reportId);
    return row ? stripIndex(clean(row)) : null;
  }

  async updateReport(reportId, expectedVersion, mutate) {
    const row = this.reports.get(reportId);
    if (!row) throw new PublicAssetStoreError('not_found');
    const current = stripIndex(clean(row));
    checkVersion(current, expectedVersion);
    const out = mutate(current);
    checkNextVersion(current, out.record);
    this.reports.set(reportId, indexed(out.record));
    this.writeSide(out.notifications, out.auditEntries);
    return clean(out.record);
  }

  async mergeReports(primaryId, duplicateId, versions, mutate) {
    const p = this.reports.get(primaryId);
    const d = this.reports.get(duplicateId);
    if (!p || !d) throw new PublicAssetStoreError('not_found');
    const primary = stripIndex(clean(p));
    const duplicate = stripIndex(clean(d));
    checkVersion(primary, versions && versions.primary);
    checkVersion(duplicate, versions && versions.duplicate);
    const out = mutate(primary, duplicate);
    checkNextVersion(primary, out.primary);
    checkNextVersion(duplicate, out.duplicate);
    this.reports.set(primaryId, indexed(out.primary));
    this.reports.set(duplicateId, indexed(out.duplicate));
    this.writeSide(out.notifications, out.auditEntries);
    return { primary: clean(out.primary), duplicate: clean(out.duplicate) };
  }

  sorted() {
    return [...this.reports.values()].sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1));
  }

  async listReports({ jurisdiction = '*', status, limit, cursor } = {}) {
    const after = decodeCursor(cursor);
    const size = pageSize(limit);
    const jKey = String(jurisdiction).toLowerCase();
    const rows = this.sorted()
      .filter((r) => jurisdiction === '*' || r.jurisdictionKey === jKey)
      .filter((r) => !status || r.status === status)
      .filter((r) => !after || r.sortKey < after);
    const page = rows.slice(0, size);
    return {
      items: page.map((r) => stripIndex(clean(r))),
      nextCursor: rows.length > size ? encodeCursor(page[page.length - 1].sortKey) : null,
    };
  }

  async listRecentReports({ jurisdiction, sinceMs, limit = 200 } = {}) {
    const jKey = String(jurisdiction).toLowerCase();
    return this.sorted()
      .filter((r) => r.jurisdictionKey === jKey && r.submittedAtMs >= sinceMs)
      .slice(0, Math.min(500, limit))
      .map((r) => stripIndex(clean(r)));
  }

  async listReportsByReporter(reporterHash, { limit = 50 } = {}) {
    if (!reporterHash) return [];
    return this.sorted()
      .filter((r) => r.reporterHash === reporterHash)
      .slice(0, Math.min(MAX_PAGE, limit))
      .map((r) => stripIndex(clean(r)));
  }

  async listNotifications({ recipientKey, audience, limit = 30 } = {}) {
    return this.notifications
      .filter((n) => (recipientKey ? n.recipientKey === recipientKey : audience ? n.audience === audience : false))
      .sort((a, b) => b.atMs - a.atMs)
      .slice(0, Math.min(MAX_PAGE, limit))
      .map((n) => clean(n));
  }

  async listAuditLog({ limit = 50 } = {}) {
    return this.audit.slice(0, Math.min(100, Math.max(1, Number(limit) || 50))).map((a) => clean(a));
  }
}

/* ------------------------------------------------------------------ Firestore */

export class FirestorePublicAssetDamageStore {
  constructor(db) {
    this.kind = 'firestore';
    this.db = db;
  }

  col(name) {
    return this.db.collection(name);
  }

  writeSide(tx, notifications = [], auditEntries = []) {
    for (const n of notifications) tx.set(this.col(NOTIFICATIONS_COLLECTION).doc(sha256(n.notificationId)), clean(n));
    for (const a of auditEntries) tx.set(this.col(AUDIT_COLLECTION).doc(`${a.atMs}-${randomUUID()}`), clean(a));
  }

  async createReport({ record, clientRequestId, fingerprint, notifications = [], auditEntries = [] }) {
    const keyRef = this.col(INTAKE_KEYS_COLLECTION).doc(intakeKeyId(record.reporterHash, clientRequestId));
    const reportRef = this.col(REPORTS_COLLECTION).doc(record.reportId);
    return this.db.runTransaction(async (tx) => {
      const keySnap = await tx.get(keyRef);
      if (keySnap.exists) {
        const key = keySnap.data();
        if (key.fingerprint !== fingerprint) throw new PublicAssetStoreError('idempotency_conflict');
        const existing = await tx.get(this.col(REPORTS_COLLECTION).doc(key.reportId));
        if (!existing.exists) throw new PublicAssetStoreError('idempotency_conflict');
        return { record: stripIndex(existing.data()), replayed: true };
      }
      tx.create(keyRef, { reportId: record.reportId, fingerprint, createdAtMs: record.submittedAtMs });
      tx.create(reportRef, indexed(record));
      this.writeSide(tx, notifications, auditEntries);
      return { record: clean(record), replayed: false };
    });
  }

  async getReport(reportId) {
    const snap = await this.col(REPORTS_COLLECTION).doc(reportId).get();
    return snap.exists ? stripIndex(snap.data()) : null;
  }

  async updateReport(reportId, expectedVersion, mutate) {
    const ref = this.col(REPORTS_COLLECTION).doc(reportId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new PublicAssetStoreError('not_found');
      const current = stripIndex(snap.data());
      checkVersion(current, expectedVersion);
      const out = mutate(current);
      checkNextVersion(current, out.record);
      tx.set(ref, indexed(out.record));
      this.writeSide(tx, out.notifications, out.auditEntries);
      return clean(out.record);
    });
  }

  async mergeReports(primaryId, duplicateId, versions, mutate) {
    const pRef = this.col(REPORTS_COLLECTION).doc(primaryId);
    const dRef = this.col(REPORTS_COLLECTION).doc(duplicateId);
    return this.db.runTransaction(async (tx) => {
      const pSnap = await tx.get(pRef);
      const dSnap = await tx.get(dRef);
      if (!pSnap.exists || !dSnap.exists) throw new PublicAssetStoreError('not_found');
      const primary = stripIndex(pSnap.data());
      const duplicate = stripIndex(dSnap.data());
      checkVersion(primary, versions && versions.primary);
      checkVersion(duplicate, versions && versions.duplicate);
      const out = mutate(primary, duplicate);
      checkNextVersion(primary, out.primary);
      checkNextVersion(duplicate, out.duplicate);
      tx.set(pRef, indexed(out.primary));
      tx.set(dRef, indexed(out.duplicate));
      this.writeSide(tx, out.notifications, out.auditEntries);
      return { primary: clean(out.primary), duplicate: clean(out.duplicate) };
    });
  }

  async listReports({ jurisdiction = '*', status, limit, cursor } = {}) {
    const after = decodeCursor(cursor);
    const size = pageSize(limit);
    let query = this.col(REPORTS_COLLECTION);
    if (jurisdiction !== '*') query = query.where('jurisdictionKey', '==', String(jurisdiction).toLowerCase());
    if (status) query = query.where('status', '==', status);
    query = query.orderBy('sortKey', 'desc');
    if (after) query = query.startAfter(after);
    const snapshot = await query.limit(size + 1).get();
    const rows = snapshot.docs.map((doc) => doc.data());
    const page = rows.slice(0, size);
    return {
      items: page.map(stripIndex),
      nextCursor: rows.length > size ? encodeCursor(page[page.length - 1].sortKey) : null,
    };
  }

  async listRecentReports({ jurisdiction, sinceMs, limit = 200 } = {}) {
    const since = `${String(Math.max(0, Math.trunc(sinceMs))).padStart(15, '0')}|`;
    const snapshot = await this.col(REPORTS_COLLECTION)
      .where('jurisdictionKey', '==', String(jurisdiction).toLowerCase())
      .where('sortKey', '>=', since)
      .orderBy('sortKey', 'desc')
      .limit(Math.min(500, limit))
      .get();
    return snapshot.docs.map((doc) => stripIndex(doc.data()));
  }

  async listReportsByReporter(reporterHash, { limit = 50 } = {}) {
    if (!reporterHash) return [];
    const snapshot = await this.col(REPORTS_COLLECTION)
      .where('reporterHash', '==', reporterHash)
      .orderBy('sortKey', 'desc')
      .limit(Math.min(MAX_PAGE, limit))
      .get();
    return snapshot.docs.map((doc) => stripIndex(doc.data()));
  }

  async listNotifications({ recipientKey, audience, limit = 30 } = {}) {
    if (!recipientKey && !audience) return [];
    const query = recipientKey
      ? this.col(NOTIFICATIONS_COLLECTION).where('recipientKey', '==', recipientKey)
      : this.col(NOTIFICATIONS_COLLECTION).where('audience', '==', audience);
    const snapshot = await query.orderBy('atMs', 'desc').limit(Math.min(MAX_PAGE, limit)).get();
    return snapshot.docs.map((doc) => doc.data());
  }

  async listAuditLog({ limit = 50 } = {}) {
    const snapshot = await this.col(AUDIT_COLLECTION).orderBy('atMs', 'desc').limit(Math.min(100, Math.max(1, Number(limit) || 50))).get();
    return snapshot.docs.map((doc) => doc.data());
  }
}

/* ------------------------------------------------------------------ selection */

let memoryStore = null;

export function getMemoryPublicAssetDamageStore() {
  if (!memoryStore) memoryStore = new InMemoryPublicAssetDamageStore();
  return memoryStore;
}

export function resetMemoryPublicAssetDamageStoreForTests() {
  memoryStore = null;
}

export function isProductionRuntime(env = process.env || {}) {
  return env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
}

/** Firestore when configured; in-memory only outside production (see file header). */
export async function getProductionPublicAssetDamageStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await getDb();
  if (db) return new FirestorePublicAssetDamageStore(db);
  if (isProductionRuntime(env) && env.PUBLIC_ASSET_DAMAGE_ALLOW_MEMORY_STORE !== 'true') throw new PublicAssetStoreError('storage_unavailable');
  return getMemoryPublicAssetDamageStore();
}
