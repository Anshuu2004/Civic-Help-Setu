/* global process, Buffer */
/**
 * api/_lib/floodDepthReportStore.js
 *
 * Storage for the flood-depth reporting workflow (#2748): reports, official readings,
 * assessments (advisories), a hash-chained audit log and notifications.
 *
 * Two implementations with the same async interface:
 *   - FirestoreFloodDepthStore: used when FIREBASE_SERVICE_ACCOUNT is configured.
 *     Idempotent report creation, superseding and decisions run in transactions;
 *     decisions use optimistic concurrency on `version`.
 *   - InMemoryFloodDepthStore: tests and local development. Data is lost on restart.
 *
 * getProductionFloodDepthStore() picks Firestore when configured. Without it, it falls
 * back to one in-memory store per server instance (reported as `persistent: false` so the
 * page can say so), unless FLOOD_DEPTH_REQUIRE_FIRESTORE=true, in which case it refuses
 * with `storage_unavailable` (the handler answers 503).
 */

import { getFirestoreAdmin } from './firebaseAdmin.js';
import {
  OPEN_STATUSES,
  chainAuditEntry,
  jurisdictionCovers,
  markSuperseded,
  supersedeTargets,
} from '../../src/services/floodReportWorkflowService.js';

export class FloodStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'FloodStoreError';
    this.code = code;
  }
}

const LIMITS = Object.freeze({ reports: 5000, readings: 2000, assessments: 2000, audit: 5000, notifications: 500, idempotency: 5000 });
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const clampLimit = (n, max = 100, dflt = 50) => Math.min(max, Math.max(1, Number.parseInt(n, 10) || dflt));

/** Sort key: newest first by time, then id, as one string so one orderBy suffices in Firestore. */
export function sortKey(ms, id) {
  return `${String(ms).padStart(15, '0')}_${id}`;
}

export function encodeCursor(key) {
  return Buffer.from(String(key)).toString('base64url');
}

export function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return null;
  if (typeof cursor !== 'string' || cursor.length > 200 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new FloodStoreError('invalid_cursor');
  const key = Buffer.from(cursor, 'base64url').toString();
  if (!/^\d{15}_[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(key)) throw new FloodStoreError('invalid_cursor');
  return key;
}

/** null/undefined means "no scope filter" (public reads); '' matches nothing; '*' matches everything. */
function scopeFilter(jurisdictions) {
  if (jurisdictions === null || jurisdictions === undefined || jurisdictions === '*') return () => true;
  return (r) => jurisdictionCovers(jurisdictions, r.jurisdiction);
}

/* ---------------------------------------------------------------- in memory */

export class InMemoryFloodDepthStore {
  constructor() {
    this.kind = 'memory';
    this.persistent = false;
    this.reports = new Map();
    this.idempotency = new Map();
    this.readings = [];
    this.assessments = new Map();
    this.audit = [];
    this.notifications = [];
  }

  async createReport(report, { idempotencyKey = null, fingerprint = null } = {}) {
    if (idempotencyKey) {
      const prior = this.idempotency.get(idempotencyKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new FloodStoreError('idempotency_conflict');
        return { report: clone(this.reports.get(prior.reportId)), replayed: true };
      }
    }
    if (this.reports.has(report.id)) throw new FloodStoreError('duplicate_id');
    this.reports.set(report.id, clone(report));
    if (idempotencyKey) this.idempotency.set(idempotencyKey, { reportId: report.id, fingerprint });
    while (this.reports.size > LIMITS.reports) this.reports.delete(this.reports.keys().next().value);
    while (this.idempotency.size > LIMITS.idempotency) this.idempotency.delete(this.idempotency.keys().next().value);
    return { report: clone(report), replayed: false };
  }

  async getReport(id) {
    return clone(this.reports.get(id)) || null;
  }

  async listReports({ areaId = null, sinceMs = 0, limit = 50 } = {}) {
    return [...this.reports.values()]
      .filter((r) => (!areaId || r.areaId === areaId) && Date.parse(r.observedAt) >= sinceMs)
      .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))
      .slice(0, clampLimit(limit, 500))
      .map(clone);
  }

  async addReading(reading) {
    this.readings.unshift(clone(reading));
    if (this.readings.length > LIMITS.readings) this.readings.length = LIMITS.readings;
    return clone(reading);
  }

  async listReadings({ areaId = null, jurisdictions = null, limit = 100 } = {}) {
    const inScope = scopeFilter(jurisdictions);
    return this.readings
      .filter((r) => (!areaId || r.areaId === areaId) && inScope(r))
      .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))
      .slice(0, clampLimit(limit, 200, 100))
      .map(clone);
  }

  async createAssessment(record) {
    if (this.assessments.has(record.id)) throw new FloodStoreError('duplicate_id');
    const existing = [...this.assessments.values()].filter((r) => r.areaId === record.areaId && (OPEN_STATUSES.includes(r.status) || r.status === 'published'));
    const targets = supersedeTargets(existing, record);
    this.assessments.set(record.id, clone(record));
    for (const t of targets) this.assessments.set(t.id, markSuperseded(t, record.id, record.createdAt));
    for (const reportId of record.reportIds) {
      const report = this.reports.get(reportId);
      if (report) report.assessmentId = record.id;
    }
    while (this.assessments.size > LIMITS.assessments) this.assessments.delete(this.assessments.keys().next().value);
    return { record: clone(record), superseded: targets.map((t) => t.id) };
  }

  async getAssessment(id) {
    return clone(this.assessments.get(id)) || null;
  }

  async updateAssessment(next, expectedVersion) {
    const current = this.assessments.get(next.id);
    if (!current) throw new FloodStoreError('not_found');
    if (current.version !== expectedVersion) throw new FloodStoreError('version_conflict');
    const targets = next.status === 'published'
      ? supersedeTargets([...this.assessments.values()].filter((r) => r.areaId === next.areaId && r.status === 'published'), next)
      : [];
    this.assessments.set(next.id, clone(next));
    for (const t of targets) this.assessments.set(t.id, markSuperseded(t, next.id, next.updatedAt));
    return { record: clone(next), superseded: targets.map((t) => t.id) };
  }

  async listAssessments({ jurisdictions = null, areaId = null, limit = 50, cursor = null } = {}) {
    const after = decodeCursor(cursor);
    const inScope = scopeFilter(jurisdictions);
    const max = clampLimit(limit, 200);
    const rows = [...this.assessments.values()]
      .filter((r) => inScope(r) && (!areaId || r.areaId === areaId))
      .map((r) => ({ r, key: sortKey(Date.parse(r.createdAt), r.id) }))
      .sort((a, b) => (a.key < b.key ? 1 : -1))
      .filter(({ key }) => !after || key < after);
    const page = rows.slice(0, max);
    return {
      items: page.map(({ r }) => clone(r)),
      nextCursor: rows.length > max ? encodeCursor(page[page.length - 1].key) : null,
    };
  }

  async appendAudit(entry) {
    const prev = this.audit.length ? this.audit[this.audit.length - 1] : null;
    const chained = chainAuditEntry(prev, entry);
    this.audit.push(chained);
    // Oldest entries are dropped past the cap; verification then starts at the first kept entry.
    if (this.audit.length > LIMITS.audit) this.audit.shift();
    return clone(chained);
  }

  async listAudit({ jurisdictions = null, limit = 50 } = {}) {
    const inScope = scopeFilter(jurisdictions);
    return this.audit.filter((e) => !e.jurisdiction || inScope(e)).slice(-clampLimit(limit, 200)).reverse().map(clone);
  }

  async allAuditForTests() {
    return this.audit.map(clone);
  }

  async appendNotification(n) {
    this.notifications.unshift(clone(n));
    if (this.notifications.length > LIMITS.notifications) this.notifications.length = LIMITS.notifications;
    return clone(n);
  }

  async listNotifications({ audience = 'public', jurisdictions = null, areaId = null, limit = 30 } = {}) {
    const inScope = scopeFilter(jurisdictions);
    return this.notifications
      .filter((n) => n.audience === audience && (!areaId || n.areaId === areaId) && inScope(n))
      .slice(0, clampLimit(limit, 100, 30))
      .map(clone);
  }
}

/* ----------------------------------------------------------------- firestore */

const COLLECTIONS = Object.freeze({
  reports: 'floodDepthReports',
  idempotency: 'floodDepthIdempotency',
  readings: 'floodDepthReadings',
  assessments: 'floodDepthAssessments',
  audit: 'floodDepthAudit',
  notifications: 'floodDepthNotifications',
  meta: 'floodDepthMeta',
});

/** Firestore rejects `undefined`; JSON round-trip removes it. Adds numeric sort fields. */
function toDoc(value, extra = {}) {
  return { ...clone(value), ...extra };
}

function fromDoc(snapshot) {
  if (!snapshot || !snapshot.exists) return null;
  const data = snapshot.data();
  delete data.sortKey;
  delete data.observedAtMs;
  delete data.open;
  return data;
}

const assessmentDoc = (r) => toDoc(r, { sortKey: sortKey(Date.parse(r.createdAt), r.id), open: OPEN_STATUSES.includes(r.status) });

export class FirestoreFloodDepthStore {
  constructor(db) {
    this.kind = 'firestore';
    this.persistent = true;
    this.db = db;
    this.col = Object.fromEntries(Object.entries(COLLECTIONS).map(([k, name]) => [k, db.collection(name)]));
  }

  async createReport(report, { idempotencyKey = null, fingerprint = null } = {}) {
    const reportRef = this.col.reports.doc(report.id);
    return this.db.runTransaction(async (tx) => {
      const idemRef = idempotencyKey ? this.col.idempotency.doc(idempotencyKey) : null;
      if (idemRef) {
        const prior = await tx.get(idemRef);
        if (prior.exists) {
          const p = prior.data();
          if (p.fingerprint !== fingerprint) throw new FloodStoreError('idempotency_conflict');
          const existing = await tx.get(this.col.reports.doc(p.reportId));
          return { report: fromDoc(existing), replayed: true };
        }
      }
      tx.create(reportRef, toDoc(report, { observedAtMs: Date.parse(report.observedAt) }));
      if (idemRef) tx.create(idemRef, { reportId: report.id, fingerprint, createdAt: report.receivedAt });
      return { report: clone(report), replayed: false };
    });
  }

  async getReport(id) {
    return fromDoc(await this.col.reports.doc(id).get());
  }

  async listReports({ areaId = null, sinceMs = 0, limit = 50 } = {}) {
    let q = this.col.reports;
    if (areaId) q = q.where('areaId', '==', areaId);
    q = q.where('observedAtMs', '>=', sinceMs).orderBy('observedAtMs', 'desc').limit(clampLimit(limit, 500));
    const snap = await q.get();
    return snap.docs.map(fromDoc);
  }

  async addReading(reading) {
    await this.col.readings.doc(reading.id).create(toDoc(reading, { observedAtMs: Date.parse(reading.observedAt) }));
    return clone(reading);
  }

  async listReadings({ areaId = null, jurisdictions = null, limit = 100 } = {}) {
    let q = this.col.readings;
    if (areaId) q = q.where('areaId', '==', areaId);
    const snap = await q.orderBy('observedAtMs', 'desc').limit(clampLimit(limit, 200, 100)).get();
    return snap.docs.map(fromDoc).filter(scopeFilter(jurisdictions));
  }

  async createAssessment(record) {
    return this.db.runTransaction(async (tx) => {
      const openSnap = await tx.get(this.col.assessments.where('areaId', '==', record.areaId).where('status', 'in', [...OPEN_STATUSES, 'published']));
      const existing = openSnap.docs.map(fromDoc);
      const reportRefs = record.reportIds.map((id) => this.col.reports.doc(id));
      const reportSnaps = await Promise.all(reportRefs.map((ref) => tx.get(ref)));
      const targets = supersedeTargets(existing, record);
      tx.create(this.col.assessments.doc(record.id), assessmentDoc(record));
      for (const t of targets) tx.set(this.col.assessments.doc(t.id), assessmentDoc(markSuperseded(t, record.id, record.createdAt)));
      reportSnaps.forEach((s, i) => {
        if (s.exists) tx.update(reportRefs[i], { assessmentId: record.id });
      });
      return { record: clone(record), superseded: targets.map((t) => t.id) };
    });
  }

  async getAssessment(id) {
    return fromDoc(await this.col.assessments.doc(id).get());
  }

  async updateAssessment(next, expectedVersion) {
    return this.db.runTransaction(async (tx) => {
      const ref = this.col.assessments.doc(next.id);
      const current = fromDoc(await tx.get(ref));
      if (!current) throw new FloodStoreError('not_found');
      if (current.version !== expectedVersion) throw new FloodStoreError('version_conflict');
      let targets = [];
      if (next.status === 'published') {
        const pubSnap = await tx.get(this.col.assessments.where('areaId', '==', next.areaId).where('status', '==', 'published'));
        targets = supersedeTargets(pubSnap.docs.map(fromDoc), next);
      }
      tx.set(ref, assessmentDoc(next));
      for (const t of targets) tx.set(this.col.assessments.doc(t.id), assessmentDoc(markSuperseded(t, next.id, next.updatedAt)));
      return { record: clone(next), superseded: targets.map((t) => t.id) };
    });
  }

  async listAssessments({ jurisdictions = null, areaId = null, limit = 50, cursor = null } = {}) {
    const after = decodeCursor(cursor);
    const max = clampLimit(limit, 200);
    let q = this.col.assessments;
    if (areaId) q = q.where('areaId', '==', areaId);
    if (jurisdictions !== null && jurisdictions !== undefined && jurisdictions !== '*') {
      const list = String(jurisdictions).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
      if (!list.length) return { items: [], nextCursor: null };
      q = q.where('jurisdiction', 'in', list);
    }
    q = q.orderBy('sortKey', 'desc');
    if (after) q = q.startAfter(after);
    const snap = await q.limit(max + 1).get();
    const docs = snap.docs.slice(0, max);
    const items = docs.map(fromDoc);
    const last = docs[docs.length - 1];
    return { items, nextCursor: snap.docs.length > max && last ? encodeCursor(last.data().sortKey) : null };
  }

  async appendAudit(entry) {
    const headRef = this.col.meta.doc('auditHead');
    return this.db.runTransaction(async (tx) => {
      const head = await tx.get(headRef);
      const prev = head.exists ? head.data() : null;
      const chained = chainAuditEntry(prev, entry);
      tx.create(this.col.audit.doc(String(chained.seq).padStart(12, '0')), toDoc(chained));
      tx.set(headRef, { seq: chained.seq, hash: chained.hash });
      return clone(chained);
    });
  }

  async listAudit({ jurisdictions = null, limit = 50 } = {}) {
    const snap = await this.col.audit.orderBy('seq', 'desc').limit(clampLimit(limit, 200)).get();
    const inScope = scopeFilter(jurisdictions);
    return snap.docs.map((d) => d.data()).filter((e) => !e.jurisdiction || inScope(e));
  }

  async appendNotification(n) {
    await this.col.notifications.doc(n.id).create(toDoc(n, { atMs: Date.parse(n.at) }));
    return clone(n);
  }

  async listNotifications({ audience = 'public', jurisdictions = null, areaId = null, limit = 30 } = {}) {
    const max = clampLimit(limit, 100, 30);
    const snap = await this.col.notifications.where('audience', '==', audience).orderBy('atMs', 'desc').limit(max * 3).get();
    const inScope = scopeFilter(jurisdictions);
    return snap.docs
      .map((d) => {
        const data = d.data();
        delete data.atMs;
        return data;
      })
      .filter((n) => (!areaId || n.areaId === areaId) && inScope(n))
      .slice(0, max);
  }
}

/* ------------------------------------------------------------------ factory */

let memoryFallback = null;

export async function getProductionFloodDepthStore() {
  const db = await getFirestoreAdmin();
  if (db) return new FirestoreFloodDepthStore(db);
  if (process.env.FLOOD_DEPTH_REQUIRE_FIRESTORE === 'true') throw new FloodStoreError('storage_unavailable');
  if (!memoryFallback) memoryFallback = new InMemoryFloodDepthStore();
  return memoryFallback;
}

export function resetFloodDepthStoreForTests() {
  memoryFallback = null;
}
