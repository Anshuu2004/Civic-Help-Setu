/**
 * In-memory store for the government-form OCR review workflow (#2755).
 *
 * Same interface as FirestoreFormOcrReviewStore in api/_lib/formOcrReviewStore.js. Used by
 * tests, by the API in local development when Firestore is not configured, and by the
 * browser demo. It holds data for the life of one process or tab only.
 *
 * Interface:
 *   mode                                  'memory'
 *   runInTransaction(work)                work(tx) with tx.getSubmission(id), tx.putSubmission(record),
 *                                         tx.deleteSubmission(id), tx.appendAudit(fields).
 *                                         Writes apply only if work resolves.
 *   getSubmission(id)
 *   findByReceiptHash(hash)               the one submission with that receipt hash, or null
 *   listByOwner(ownerRef, { limit })      newest first (submittedAtMs)
 *   listQueue({ jurisdictionKey, status, limit })   newest first (updatedAtMs)
 *   listExpired(nowMs, { limit })         expiresAtMs <= nowMs, oldest deadline first
 *   listAudit({ limit })                  oldest first (latest window)
 */
import { chainAuditEntry } from './formOcrReviewWorkflow.js';

const clone = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const byDesc = (field) => (a, b) => b[field] - a[field] || (a.submissionId < b.submissionId ? 1 : -1);

export function createMemoryFormOcrReviewStore({ maxSubmissions = 5000, maxAudit = 10000 } = {}) {
  const submissions = new Map();
  let audit = [];
  let tail = Promise.resolve();

  function runInTransaction(work) {
    const run = tail.then(async () => {
      const staged = new Map(); // id -> record | null (deleted)
      const audits = [];
      const tx = {
        getSubmission: async (id) => clone(staged.has(id) ? staged.get(id) : submissions.get(id) ?? null),
        putSubmission: (record) => { staged.set(record.submissionId, clone(record)); },
        deleteSubmission: (id) => { staged.set(id, null); },
        appendAudit: (fields) => { audits.push(clone(fields)); },
      };
      const result = await work(tx);
      // Build audit entries first: a rejected entry throws before anything is committed.
      let head = audit.length ? audit[audit.length - 1] : null;
      const entries = audits.map((fields) => {
        head = chainAuditEntry(head, fields);
        return head;
      });
      for (const [id, record] of staged) {
        if (record === null) submissions.delete(id);
        else submissions.set(id, record);
      }
      while (submissions.size > maxSubmissions) submissions.delete(submissions.keys().next().value);
      audit = [...audit, ...entries].slice(-maxAudit);
      return result;
    });
    tail = run.catch(() => {});
    return run;
  }

  return {
    mode: 'memory',
    runInTransaction,
    async getSubmission(id) {
      return clone(submissions.get(id) ?? null);
    },
    async findByReceiptHash(hash) {
      if (!hash) return null;
      for (const r of submissions.values()) if (r.receiptHash === hash) return clone(r);
      return null;
    },
    async listByOwner(ownerRef, { limit = 50 } = {}) {
      return [...submissions.values()].filter((r) => r.ownerRef === ownerRef).sort(byDesc('submittedAtMs')).slice(0, limit).map(clone);
    },
    async listQueue({ jurisdictionKey = null, status = null, limit = 50 } = {}) {
      return [...submissions.values()]
        .filter((r) => (!jurisdictionKey || r.jurisdictionKey === jurisdictionKey) && (!status || r.status === status))
        .sort(byDesc('updatedAtMs'))
        .slice(0, limit)
        .map(clone);
    },
    async listExpired(nowMs, { limit = 100 } = {}) {
      return [...submissions.values()].filter((r) => r.expiresAtMs <= nowMs).sort((a, b) => a.expiresAtMs - b.expiresAtMs).slice(0, limit).map(clone);
    },
    async listAudit({ limit = 100 } = {}) {
      return audit.slice(-limit).map(clone);
    },
  };
}
