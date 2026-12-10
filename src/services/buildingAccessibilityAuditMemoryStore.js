/**
 * In-memory store for the public-building accessibility audit workflow (#2751).
 *
 * Same interface as FirestoreBuildingAuditStore in api/_lib/buildingAccessibilityAuditStore.js.
 * Used by tests, by the API in local development when Firestore is not configured, and by
 * the browser demo. It keeps data for the life of one process or browser tab only.
 *
 * Interface:
 *   mode                                   'memory'
 *   auditSign(text)                        hash used for the audit chain (core stableHash here)
 *   runInTransaction(work)                 work(tx) with tx.getAudit, tx.putAudit,
 *                                          tx.addNotification, tx.appendAudit.
 *                                          Writes apply only if work resolves.
 *   getAudit(id)
 *   listAudits({ jurisdictionKey, buildingId, status, surveyorRef, limit })   newest update first
 *   listNotifications({ role, jurisdictionKey, actorRef, limit })              newest first
 *   listAuditLog({ limit })                                                     oldest first (latest window)
 */
import { stableHash } from './buildingAccessibilityWalkthroughService.js';
import { chainAuditEntry } from './buildingAccessibilityAuditWorkflow.js';

const clone = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const newestFirst = (field, idField) => (a, b) => b[field] - a[field] || (a[idField] < b[idField] ? 1 : a[idField] > b[idField] ? -1 : 0);

export function createMemoryAuditStore({ maxAudits = 5000, maxNotifications = 2000, maxAuditLog = 10000, sign = stableHash } = {}) {
  const audits = new Map();
  let notifications = [];
  let log = [];
  let tail = Promise.resolve();

  function runInTransaction(work) {
    const run = tail.then(async () => {
      const staged = { audits: new Map(), notifications: [], entries: [] };
      const tx = {
        getAudit: async (id) => clone(staged.audits.get(id) ?? audits.get(id) ?? null),
        putAudit: (record) => { staged.audits.set(record.auditId, clone(record)); },
        addNotification: (n) => { staged.notifications.push(clone(n)); },
        appendAudit: (fields) => { staged.entries.push(clone(fields)); },
      };
      const result = await work(tx);
      // Build the chain first: an entry that cannot be built throws before anything is kept.
      let head = log.length ? log[log.length - 1] : null;
      const entries = staged.entries.map((fields) => {
        head = chainAuditEntry(head, fields, sign);
        return head;
      });
      for (const [id, r] of staged.audits) {
        audits.delete(id);
        audits.set(id, r);
      }
      while (audits.size > maxAudits) audits.delete(audits.keys().next().value);
      notifications = [...notifications, ...staged.notifications].slice(-maxNotifications);
      log = [...log, ...entries].slice(-maxAuditLog);
      return result;
    });
    tail = run.catch(() => {});
    return run;
  }

  return {
    mode: 'memory',
    auditSign: sign,
    runInTransaction,
    async getAudit(id) { return clone(audits.get(id) ?? null); },
    async listAudits({ jurisdictionKey = null, buildingId = null, status = null, surveyorRef = null, limit = 50 } = {}) {
      return [...audits.values()]
        .filter((r) => (!jurisdictionKey || r.jurisdictionKey === jurisdictionKey) && (!buildingId || r.buildingId === buildingId)
          && (!status || r.status === status) && (!surveyorRef || r.surveyorRef === surveyorRef))
        .sort(newestFirst('updatedAtMs', 'auditId'))
        .slice(0, limit)
        .map(clone);
    },
    async listNotifications({ role = null, jurisdictionKey = null, actorRef = null, limit = 30 } = {}) {
      return notifications
        .filter((n) => (actorRef && n.audienceActorRef === actorRef)
          || (role && n.audienceRole === role && (!jurisdictionKey || n.jurisdictionKey === jurisdictionKey)))
        .sort(newestFirst('createdAtMs', 'id'))
        .slice(0, limit)
        .map(clone);
    },
    async listAuditLog({ limit = 100 } = {}) {
      return log.slice(-limit).map(clone);
    },
  };
}
