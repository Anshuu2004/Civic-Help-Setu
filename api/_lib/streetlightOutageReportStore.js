/* global process */
/**
 * api/_lib/streetlightOutageReportStore.js
 *
 * Storage for the streetlight outage reporting workflow (#2744). Two stores with the
 * same interface:
 *   - FirestoreStreetlightOutageStore: production. Every write runs in one Firestore
 *     transaction together with its audit entry.
 *   - InMemoryStreetlightOutageStore: tests and local demos. Lost on restart.
 *
 * The rules (create or merge, verify, update, resolve) are pure functions in
 * src/services/streetlightOutageWorkflow.js. The store reads what they need, runs
 * them, and writes the result atomically. It never decides an outcome itself.
 *
 * Interface:
 *   ingestReport({ jurisdiction, reportId, payloadHash, poleId, nowIso, plan })
 *       plan(candidates, newId) -> { ok, merged, outage, audit } | { ok:false, code }
 *       Same reportId + same payload replays the first answer (idempotent);
 *       same reportId + other payload -> idempotency_conflict.
 *   mutateOutage(id, mutate, { nowIso })   mutate(current) -> { ok, outage, audit } | { ok:false, code }
 *   getOutage(id), getReceipt(reportId)
 *   listOutages({ jurisdiction, state: 'open'|'closed', limit })
 *   listAudit({ jurisdiction, limit })      newest `limit` entries, oldest first
 *
 * Firestore collections (server only; the deny-all rule in firebase/firestore.rules
 * already blocks browser access, the Admin SDK bypasses rules):
 *   streetlightOutages/{outageId}
 *   streetlightOutagePoleSlots/{sha256(jurisdiction|poleId)}   the one open outage per pole
 *   streetlightOutageReceipts/{sha256(trackingCode)}           tracking code -> outage, idempotency
 *   streetlightOutageAuditChains/{jurisdiction}                chain head { seq, hash }
 *   streetlightOutageAuditChains/{jurisdiction}/entries/{seq}  hash-chained entries
 */
import { createHash, randomBytes } from 'node:crypto';
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { OPEN_STATUSES, buildAuditEntry } from '../../src/services/streetlightOutageWorkflow.js';

export const STREETLIGHT_COLLECTIONS = Object.freeze({
  outages: 'streetlightOutages',
  slots: 'streetlightOutagePoleSlots',
  receipts: 'streetlightOutageReceipts',
  audit: 'streetlightOutageAuditChains',
});
export const MAX_OPEN_LIST = 500;
export const MAX_CLOSED_LIST = 100;
export const MAX_AUDIT_LIST = 200;
const MAX_NO_POLE_CANDIDATES = 100;

export class StreetlightStoreError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const hashId = (value) => createHash('sha256').update(String(value)).digest('hex');
const toPlain = (value) => JSON.parse(JSON.stringify(value));
const isOpen = (o) => Boolean(o) && OPEN_STATUSES.includes(o.status);
const slotKey = (jurisdiction, poleId) => `${jurisdiction}|${poleId}`;
const clampLimit = (limit, max, fallback) => {
  const n = Number(limit);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : Math.min(fallback, max);
};

/** Time-prefixed random id, e.g. slo-mfx0k2p3-9c1e44ab. */
export function newOutageId(nowMs = Date.now()) {
  return `slo-${nowMs.toString(36)}-${randomBytes(4).toString('hex')}`;
}

/** Adds the fields the lists query on. Derived from status, never set by callers. */
export function withIndexFields(record, nowIso) {
  const open = isOpen(record);
  return toPlain({
    ...record,
    stateKey: `${record.jurisdiction}|${open ? 'open' : 'closed'}`,
    openKey: open && !record.poleId ? `${record.jurisdiction}|nopole` : null,
    closedAtMs: open ? null : Date.parse(record.closedAt || nowIso),
    updatedAt: nowIso,
  });
}

/** Which pole slots change when an outage goes from `current` to `next`. */
export function slotChanges(current, next) {
  const before = isOpen(current) && current.poleId ? slotKey(current.jurisdiction, current.poleId) : null;
  const after = isOpen(next) && next.poleId ? slotKey(next.jurisdiction, next.poleId) : null;
  return { remove: before && before !== after ? before : null, add: after && after !== before ? after : null };
}

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------

export class InMemoryStreetlightOutageStore {
  constructor({ maxOutages = 10000 } = {}) {
    this.kind = 'memory';
    this.persistent = false;
    this.maxOutages = maxOutages;
    this.outages = new Map();
    this.slots = new Map();
    this.receipts = new Map();
    this.audit = new Map();
  }

  #appendAudit(jurisdiction, spec, subjectId, at) {
    const chain = this.audit.get(jurisdiction) || [];
    const prev = chain.length ? chain[chain.length - 1] : null;
    const entry = buildAuditEntry(prev, { ...spec, subjectId }, at);
    chain.push(entry);
    this.audit.set(jurisdiction, chain);
    return entry;
  }

  // No await between the reads and the writes below, so each call is atomic in one process.
  async ingestReport({ jurisdiction, reportId, payloadHash, poleId, nowIso, plan }) {
    const receipt = this.receipts.get(reportId);
    if (receipt) {
      if (receipt.payloadHash !== payloadHash) return { ok: false, code: 'idempotency_conflict' };
      const outage = this.outages.get(receipt.outageId);
      return { ok: true, replay: true, merged: receipt.merged, outage: outage ? toPlain(outage) : null };
    }
    let candidates;
    if (poleId) {
      const holder = this.outages.get(this.slots.get(slotKey(jurisdiction, poleId)));
      candidates = isOpen(holder) ? [toPlain(holder)] : [];
    } else {
      const key = `${jurisdiction}|nopole`;
      candidates = [...this.outages.values()].filter((o) => o.openKey === key).slice(0, MAX_NO_POLE_CANDIDATES).map(toPlain);
    }
    const result = plan(candidates, newOutageId(Date.parse(nowIso)));
    if (!result || !result.ok) return result || { ok: false, code: 'plan_failed' };
    if (!result.merged && this.outages.size >= this.maxOutages) return { ok: false, code: 'store_full' };
    const record = withIndexFields(result.outage, nowIso);
    this.outages.set(record.id, record);
    if (!result.merged && record.poleId && isOpen(record)) this.slots.set(slotKey(jurisdiction, record.poleId), record.id);
    this.receipts.set(reportId, { outageId: record.id, jurisdiction, payloadHash, merged: result.merged, createdAt: nowIso });
    this.#appendAudit(jurisdiction, result.audit, record.id, nowIso);
    return { ok: true, replay: false, merged: result.merged, outage: toPlain(record) };
  }

  async mutateOutage(id, mutate, { nowIso }) {
    const current = this.outages.get(id);
    if (!current) return { ok: false, code: 'not_found' };
    const result = mutate(toPlain(current));
    if (!result || !result.ok) return result || { ok: false, code: 'mutate_failed' };
    const next = withIndexFields(result.outage, nowIso);
    const { remove, add } = slotChanges(current, next);
    if (add) {
      const holderId = this.slots.get(add);
      if (holderId && holderId !== id && isOpen(this.outages.get(holderId))) return { ok: false, code: 'pole_has_open_outage' };
    }
    this.outages.set(id, next);
    if (remove && this.slots.get(remove) === id) this.slots.delete(remove);
    if (add) this.slots.set(add, id);
    this.#appendAudit(next.jurisdiction, result.audit, id, nowIso);
    return { ok: true, outage: toPlain(next) };
  }

  async getOutage(id) {
    const o = this.outages.get(id);
    return o ? toPlain(o) : null;
  }

  async getReceipt(reportId) {
    const r = this.receipts.get(reportId);
    return r ? { outageId: r.outageId, merged: r.merged, createdAt: r.createdAt } : null;
  }

  async listOutages({ jurisdiction, state = 'open', limit } = {}) {
    const key = `${jurisdiction}|${state === 'closed' ? 'closed' : 'open'}`;
    const rows = [...this.outages.values()].filter((o) => o.stateKey === key);
    if (state === 'closed') {
      rows.sort((a, b) => b.closedAtMs - a.closedAtMs || (a.id < b.id ? 1 : -1));
      return rows.slice(0, clampLimit(limit, MAX_CLOSED_LIST, 50)).map(toPlain);
    }
    return rows.slice(0, clampLimit(limit, MAX_OPEN_LIST, MAX_OPEN_LIST)).map(toPlain);
  }

  async listAudit({ jurisdiction, limit } = {}) {
    const chain = this.audit.get(jurisdiction) || [];
    return chain.slice(-clampLimit(limit, MAX_AUDIT_LIST, 50)).map(toPlain);
  }
}

// ---------------------------------------------------------------------------
// Firestore store
// ---------------------------------------------------------------------------

export class FirestoreStreetlightOutageStore {
  constructor(db) {
    this.kind = 'firestore';
    this.persistent = true;
    this.db = db;
  }

  outageRef(id) { return this.db.collection(STREETLIGHT_COLLECTIONS.outages).doc(id); }
  slotRef(key) { return this.db.collection(STREETLIGHT_COLLECTIONS.slots).doc(hashId(key)); }
  receiptRef(reportId) { return this.db.collection(STREETLIGHT_COLLECTIONS.receipts).doc(hashId(reportId)); }
  headRef(jurisdiction) { return this.db.collection(STREETLIGHT_COLLECTIONS.audit).doc(jurisdiction); }
  entries(jurisdiction) { return this.headRef(jurisdiction).collection('entries'); }

  #appendAuditTx(tx, jurisdiction, headSnap, spec, subjectId, at) {
    const prev = headSnap.exists ? headSnap.data() : null;
    const entry = buildAuditEntry(prev, { ...spec, subjectId }, at);
    tx.set(this.entries(jurisdiction).doc(String(entry.seq).padStart(10, '0')), entry);
    tx.set(this.headRef(jurisdiction), { jurisdiction, seq: entry.seq, hash: entry.hash });
  }

  async ingestReport({ jurisdiction, reportId, payloadHash, poleId, nowIso, plan }) {
    return this.db.runTransaction(async (tx) => {
      // Firestore transactions need every read before the first write.
      const receiptRef = this.receiptRef(reportId);
      const receiptSnap = await tx.get(receiptRef);
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data();
        if (receipt.payloadHash !== payloadHash) return { ok: false, code: 'idempotency_conflict' };
        const snap = await tx.get(this.outageRef(receipt.outageId));
        return { ok: true, replay: true, merged: receipt.merged, outage: snap.exists ? snap.data() : null };
      }
      let candidates = [];
      let slotRef = null;
      if (poleId) {
        slotRef = this.slotRef(slotKey(jurisdiction, poleId));
        const slot = await tx.get(slotRef);
        if (slot.exists) {
          const holder = await tx.get(this.outageRef(slot.data().outageId));
          if (holder.exists && isOpen(holder.data())) candidates = [holder.data()];
        }
      } else {
        const snap = await tx.get(this.db.collection(STREETLIGHT_COLLECTIONS.outages)
          .where('openKey', '==', `${jurisdiction}|nopole`).limit(MAX_NO_POLE_CANDIDATES));
        candidates = snap.docs.map((d) => d.data());
      }
      const headSnap = await tx.get(this.headRef(jurisdiction));
      const result = plan(candidates, newOutageId(Date.parse(nowIso)));
      if (!result || !result.ok) return result || { ok: false, code: 'plan_failed' };
      const record = withIndexFields(result.outage, nowIso);
      if (result.merged) tx.set(this.outageRef(record.id), record);
      else tx.create(this.outageRef(record.id), record);
      if (!result.merged && slotRef && record.poleId === poleId && isOpen(record)) tx.set(slotRef, { outageId: record.id, jurisdiction, poleId });
      tx.create(receiptRef, { outageId: record.id, jurisdiction, payloadHash, merged: result.merged, createdAt: nowIso });
      this.#appendAuditTx(tx, jurisdiction, headSnap, result.audit, record.id, nowIso);
      return { ok: true, replay: false, merged: result.merged, outage: record };
    });
  }

  async mutateOutage(id, mutate, { nowIso }) {
    return this.db.runTransaction(async (tx) => {
      const ref = this.outageRef(id);
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false, code: 'not_found' };
      const current = snap.data();
      const result = mutate(toPlain(current));
      if (!result || !result.ok) return result || { ok: false, code: 'mutate_failed' };
      const next = withIndexFields(result.outage, nowIso);
      const { remove, add } = slotChanges(current, next);
      const removeSnap = remove ? await tx.get(this.slotRef(remove)) : null;
      if (add) {
        const addSnap = await tx.get(this.slotRef(add));
        if (addSnap.exists && addSnap.data().outageId !== id) {
          const holder = await tx.get(this.outageRef(addSnap.data().outageId));
          if (holder.exists && isOpen(holder.data())) return { ok: false, code: 'pole_has_open_outage' };
        }
      }
      const headSnap = await tx.get(this.headRef(next.jurisdiction));
      tx.set(ref, next);
      if (removeSnap && removeSnap.exists && removeSnap.data().outageId === id) tx.delete(this.slotRef(remove));
      if (add) tx.set(this.slotRef(add), { outageId: id, jurisdiction: next.jurisdiction, poleId: next.poleId });
      this.#appendAuditTx(tx, next.jurisdiction, headSnap, result.audit, id, nowIso);
      return { ok: true, outage: next };
    });
  }

  async getOutage(id) {
    const snap = await this.outageRef(id).get();
    return snap.exists ? snap.data() : null;
  }

  async getReceipt(reportId) {
    const snap = await this.receiptRef(reportId).get();
    if (!snap.exists) return null;
    const r = snap.data();
    return { outageId: r.outageId, merged: r.merged, createdAt: r.createdAt };
  }

  /**
   * Open outages: one equality filter, no ordering, so no composite index is needed
   * (the handler sorts by priority). Closed outages: newest first, which needs the
   * (stateKey, closedAtMs desc) index in firebase/firestore.indexes.json.
   */
  async listOutages({ jurisdiction, state = 'open', limit } = {}) {
    const base = this.db.collection(STREETLIGHT_COLLECTIONS.outages);
    if (state === 'closed') {
      const snap = await base.where('stateKey', '==', `${jurisdiction}|closed`).orderBy('closedAtMs', 'desc')
        .limit(clampLimit(limit, MAX_CLOSED_LIST, 50)).get();
      return snap.docs.map((d) => d.data());
    }
    const snap = await base.where('stateKey', '==', `${jurisdiction}|open`).limit(clampLimit(limit, MAX_OPEN_LIST, MAX_OPEN_LIST)).get();
    return snap.docs.map((d) => d.data());
  }

  async listAudit({ jurisdiction, limit } = {}) {
    const snap = await this.entries(jurisdiction).orderBy('seq', 'desc').limit(clampLimit(limit, MAX_AUDIT_LIST, 50)).get();
    return snap.docs.map((d) => d.data()).reverse();
  }
}

// ---------------------------------------------------------------------------
// Store selection
// ---------------------------------------------------------------------------

let memoryStore = null;

/**
 * Firestore when FIREBASE_SERVICE_ACCOUNT is configured. Without it the API fails
 * closed (503, nothing is accepted) unless STREETLIGHT_ALLOW_MEMORY_STORE=true is set
 * for a local demo; then reports live in this server's memory and vanish on restart.
 */
export async function getProductionStreetlightOutageStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await getDb();
  if (db) return new FirestoreStreetlightOutageStore(db);
  if (env.STREETLIGHT_ALLOW_MEMORY_STORE === 'true') {
    if (!memoryStore) memoryStore = new InMemoryStreetlightOutageStore();
    return memoryStore;
  }
  throw new StreetlightStoreError('storage_unavailable');
}

export function resetStreetlightMemoryStoreForTests() {
  memoryStore = null;
}
