/**
 * In-memory store for the duplicate grievance workflow (#2753).
 *
 * Same interface as FirestoreDuplicateGrievanceStore in api/_lib/duplicateGrievanceStore.js.
 * Used by tests, by the API in local development when Firestore is not configured, and by
 * the browser demo. It holds data for the life of one process or tab only.
 *
 * Candidate retrieval uses a per-ward index sorted by filing time (binary search on the
 * time window), so it reads only complaints of one ward inside the window, like the
 * Firestore composite index does. `stats().candidateRowsExamined` counts those reads.
 *
 * Interface:
 *   mode                                                   'memory'
 *   runInTransaction(work)                                 work(tx); writes apply only if work resolves
 *     tx.getComplaint(id) tx.getPair(id) tx.getNotification(id)
 *     tx.putComplaint(r) tx.putPair(r) tx.putNotification(r) tx.addNotification(r)
 *     tx.deletePair(id) tx.deleteNotification(id) tx.appendAudit(fields)
 *   getComplaint(id) getPair(id) getNotification(id)
 *   findComplaintByTrackingKey(key)
 *   listCandidateComplaints({ ward, assetKey?, fromMs, toMs, limit })     newest first
 *   listComplaints({ ward?, ownerRef?, limit })                           newest first
 *   listPairs({ ward?, status?, appealStatus?, limit })                   pending by score, others newest change first
 *   listPairsForComplaint(complaintId, { limit })
 *   listNotifications({ complaintIds, limit })                           newest first
 *   listAudit({ limit })                                                  latest window, oldest first
 *   listComplaintsDueForTextRemoval({ nowMs, limit })                     earliest due first
 *   listPairsDueForDeletion({ nowMs, limit }) listNotificationsDueForDeletion({ nowMs, limit })
 */
import { chainAuditEntry } from './duplicateGrievanceWorkflow.js';

const clone = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const byId = (field) => (a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0);

export function createMemoryDuplicateGrievanceStore({ maxComplaints = 20000, maxAudit = 20000 } = {}) {
  const complaints = new Map();
  const pairs = new Map();
  const notifications = new Map();
  let audit = [];
  let tail = Promise.resolve();
  const wardIndex = new Map(); // ward -> [{ t, id }] sorted by t, then id
  const trackingIndex = new Map(); // trackingKey -> complaintId
  let candidateRowsExamined = 0;

  function lowerBound(list, t) {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function unindex(record) {
    const list = wardIndex.get(record.ward);
    if (!list) return;
    const i = list.findIndex((e) => e.id === record.complaintId);
    if (i !== -1) list.splice(i, 1);
  }

  function index(record) {
    if (!wardIndex.has(record.ward)) wardIndex.set(record.ward, []);
    const list = wardIndex.get(record.ward);
    let i = lowerBound(list, record.createdAtMs);
    while (i < list.length && list[i].t === record.createdAtMs && list[i].id < record.complaintId) i += 1;
    list.splice(i, 0, { t: record.createdAtMs, id: record.complaintId });
  }

  function saveComplaint(record) {
    const prev = complaints.get(record.complaintId);
    if (prev) unindex(prev);
    complaints.set(record.complaintId, record);
    index(record);
    trackingIndex.set(record.trackingKey, record.complaintId);
    while (complaints.size > maxComplaints) {
      const oldest = complaints.keys().next().value;
      unindex(complaints.get(oldest));
      trackingIndex.delete(complaints.get(oldest).trackingKey);
      complaints.delete(oldest);
    }
  }

  function runInTransaction(work) {
    const run = tail.then(async () => {
      const staged = { complaints: new Map(), pairs: new Map(), notifications: new Map(), deletedPairs: new Set(), deletedNotifications: new Set(), audits: [] };
      const read = (map, deleted, store, id) => (deleted && deleted.has(id) ? null : clone(map.get(id) ?? store.get(id) ?? null));
      const tx = {
        getComplaint: async (id) => read(staged.complaints, null, complaints, id),
        getPair: async (id) => read(staged.pairs, staged.deletedPairs, pairs, id),
        getNotification: async (id) => read(staged.notifications, staged.deletedNotifications, notifications, id),
        putComplaint: (r) => { staged.complaints.set(r.complaintId, clone(r)); },
        putPair: (r) => { staged.deletedPairs.delete(r.pairId); staged.pairs.set(r.pairId, clone(r)); },
        putNotification: (r) => { staged.notifications.set(r.id, clone(r)); },
        addNotification: (r) => { staged.notifications.set(r.id, clone(r)); },
        deletePair: (id) => { staged.pairs.delete(id); staged.deletedPairs.add(id); },
        deleteNotification: (id) => { staged.notifications.delete(id); staged.deletedNotifications.add(id); },
        appendAudit: (fields) => { staged.audits.push(clone(fields)); },
      };
      const result = await work(tx);
      // Build the audit entries first: a bad entry throws before anything is committed.
      let head = audit.length ? audit[audit.length - 1] : null;
      const entries = staged.audits.map((fields) => {
        head = chainAuditEntry(head, fields);
        return head;
      });
      for (const r of staged.complaints.values()) saveComplaint(r);
      for (const [id, r] of staged.pairs) pairs.set(id, r);
      for (const id of staged.deletedPairs) pairs.delete(id);
      for (const [id, r] of staged.notifications) notifications.set(id, r);
      for (const id of staged.deletedNotifications) notifications.delete(id);
      audit = [...audit, ...entries].slice(-maxAudit);
      return result;
    });
    tail = run.catch(() => {});
    return run;
  }

  const newest = (field, idField) => (a, b) => b[field] - a[field] || (a[idField] < b[idField] ? 1 : a[idField] > b[idField] ? -1 : 0);

  return {
    mode: 'memory',
    runInTransaction,
    stats: () => ({ complaints: complaints.size, pairs: pairs.size, notifications: notifications.size, audit: audit.length, candidateRowsExamined }),

    async getComplaint(id) { return clone(complaints.get(id) ?? null); },
    async getPair(id) { return clone(pairs.get(id) ?? null); },
    async getNotification(id) { return clone(notifications.get(id) ?? null); },

    async findComplaintByTrackingKey(key) {
      const id = trackingIndex.get(key);
      return id ? clone(complaints.get(id) ?? null) : null;
    },

    async listCandidateComplaints({ ward, assetKey = null, fromMs, toMs, limit = 200 }) {
      const list = wardIndex.get(ward) || [];
      const out = [];
      // Walk the window newest first: from the last entry at or before toMs down to fromMs.
      for (let i = lowerBound(list, toMs + 1) - 1; i >= 0 && list[i].t >= fromMs && out.length < limit; i -= 1) {
        candidateRowsExamined += 1;
        const c = complaints.get(list[i].id);
        if (c && (assetKey === null || c.assetKey === assetKey)) out.push(clone(c));
      }
      return out;
    },

    async listComplaints({ ward = null, ownerRef = null, limit = 50 } = {}) {
      return [...complaints.values()]
        .filter((c) => (ward === null || c.ward === ward) && (ownerRef === null || c.ownerRef === ownerRef))
        .sort(newest('createdAtMs', 'complaintId'))
        .slice(0, limit)
        .map(clone);
    },

    async listPairs({ ward = null, status = null, appealStatus = null, limit = 50 } = {}) {
      const order = status === 'pending'
        ? (a, b) => b.score - a.score || (a.pairId < b.pairId ? -1 : 1)
        : newest('updatedAtMs', 'pairId');
      return [...pairs.values()]
        .filter((p) => (ward === null || p.ward === ward) && (status === null || p.status === status) && (appealStatus === null || p.appealStatus === appealStatus))
        .sort(order)
        .slice(0, limit)
        .map(clone);
    },

    async listPairsForComplaint(complaintId, { limit = 50 } = {}) {
      return [...pairs.values()].filter((p) => p.complaintIds.includes(complaintId)).sort(byId('pairId')).slice(0, limit).map(clone);
    },

    async listNotifications({ complaintIds = [], limit = 50 } = {}) {
      const wanted = new Set(complaintIds);
      return [...notifications.values()].filter((n) => wanted.has(n.complaintId)).sort(newest('createdAtMs', 'id')).slice(0, limit).map(clone);
    },

    async listAudit({ limit = 100 } = {}) {
      return audit.slice(-limit).map(clone);
    },

    async listComplaintsDueForTextRemoval({ nowMs, limit = 200 }) {
      return [...complaints.values()]
        .filter((c) => c.textPurged === false && typeof c.textPurgeAtMs === 'number' && c.textPurgeAtMs <= nowMs)
        .sort((a, b) => a.textPurgeAtMs - b.textPurgeAtMs)
        .slice(0, limit)
        .map(clone);
    },

    async listPairsDueForDeletion({ nowMs, limit = 200 }) {
      return [...pairs.values()]
        .filter((p) => typeof p.deleteAtMs === 'number' && p.deleteAtMs <= nowMs)
        .sort((a, b) => a.deleteAtMs - b.deleteAtMs)
        .slice(0, limit)
        .map(clone);
    },

    async listNotificationsDueForDeletion({ nowMs, limit = 200 }) {
      return [...notifications.values()]
        .filter((n) => typeof n.deleteAtMs === 'number' && n.deleteAtMs <= nowMs)
        .sort((a, b) => a.deleteAtMs - b.deleteAtMs)
        .slice(0, limit)
        .map(clone);
    },
  };
}
