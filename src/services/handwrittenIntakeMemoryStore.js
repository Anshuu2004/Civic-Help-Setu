/**
 * In-memory store for the handwritten counter intake workflow (#2756).
 *
 * Same interface as FirestoreHandwrittenIntakeStore (api/_lib/handwrittenIntakeStore.js):
 *   runInTransaction(work)   work(tx) with tx.getRecord / tx.putRecord / tx.appendAudit;
 *                            writes are applied only when work resolves, all or nothing
 *   getRecord(id), listRecords({ officeId, limit }), listExpired({ officeId, nowMs, limit }),
 *   listAudit({ limit })
 *
 * Used by tests, by local development without Firestore, and by the page's demo mode.
 * Never used in production (the API answers 503 there instead).
 */
import { chainIntakeAudit } from './handwrittenIntakeWorkflow.js';

export function createMemoryIntakeStore() {
  let records = new Map();
  let audit = [];
  let tail = Promise.resolve();

  return {
    mode: 'memory',

    runInTransaction(work) {
      const run = tail.then(async () => {
        const staged = new Map();
        const auditFields = [];
        const tx = {
          getRecord: async (id) => {
            const row = staged.has(id) ? staged.get(id) : records.get(id);
            return row ? structuredClone(row) : null;
          },
          putRecord: (doc) => { staged.set(doc.intakeId, structuredClone(doc)); },
          appendAudit: (fields) => { auditFields.push(structuredClone(fields)); },
        };
        const result = await work(tx);
        const nextRecords = new Map(records);
        for (const [id, doc] of staged) nextRecords.set(id, doc);
        const nextAudit = audit.slice();
        let head = nextAudit.length ? nextAudit[nextAudit.length - 1] : null;
        for (const fields of auditFields) {
          const entry = chainIntakeAudit(head ? { seq: head.seq, hash: head.hash } : null, fields);
          nextAudit.push(entry);
          head = entry;
        }
        records = nextRecords;
        audit = nextAudit;
        return result;
      });
      tail = run.catch(() => {});
      return run;
    },

    async getRecord(id) {
      const row = records.get(id);
      return row ? structuredClone(row) : null;
    },

    async listRecords({ officeId = null, limit = 50 } = {}) {
      return [...records.values()]
        .filter((r) => !officeId || r.officeId === officeId)
        .sort((a, b) => b.receivedAtMs - a.receivedAtMs || (a.intakeId < b.intakeId ? 1 : -1))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },

    async listExpired({ officeId = null, nowMs, limit = 200 } = {}) {
      return [...records.values()]
        .filter((r) => r.status === 'received' && r.retainUntilMs <= nowMs && (!officeId || r.officeId === officeId))
        .sort((a, b) => a.retainUntilMs - b.retainUntilMs)
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },

    async listAudit({ limit = 100 } = {}) {
      return audit.slice(-limit).map((e) => structuredClone(e));
    },
  };
}
