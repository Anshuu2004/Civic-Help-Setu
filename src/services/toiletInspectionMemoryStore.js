/**
 * In-memory store for the toilet inspection workflow (#2746).
 *
 * Same interface as FirestoreToiletInspectionStore in api/_lib/toiletInspectionStore.js.
 * Used by tests, by the API in local development when Firestore is not configured,
 * and by the browser demo. It holds data for the life of one process or tab only.
 *
 * Interface:
 *   mode                                   'memory'
 *   runInTransaction(work)                 work(tx) with tx.getInspection, tx.getTicket,
 *                                          tx.putInspection, tx.putTicket, tx.addNotification,
 *                                          tx.appendAudit. Writes apply only if work resolves.
 *   getInspection(id), getTicket(id)
 *   listInspections({ jurisdictionKey, facilityId, status, inspectorRef, limit })   newest first
 *   listTickets({ jurisdictionKey, facilityId, status, limit })                     newest first
 *   listNotifications({ role, jurisdictionKey, actorRef, limit })                  newest first
 *   listAudit({ limit })                                                             oldest first (latest window)
 */
import { chainAuditEntry } from './toiletInspectionWorkflow.js';

const clone = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const newestFirst = (field, idField) => (a, b) => b[field] - a[field] || (a[idField] < b[idField] ? 1 : a[idField] > b[idField] ? -1 : 0);

export function createMemoryInspectionStore({ maxInspections = 5000, maxTickets = 5000, maxNotifications = 1000, maxAudit = 10000 } = {}) {
  const inspections = new Map();
  const tickets = new Map();
  let notifications = [];
  let audit = [];
  let tail = Promise.resolve();

  const trim = (map, max) => {
    while (map.size > max) map.delete(map.keys().next().value);
  };

  function runInTransaction(work) {
    const run = tail.then(async () => {
      const staged = { inspections: new Map(), tickets: new Map(), notifications: [], audits: [] };
      const tx = {
        getInspection: async (id) => clone(staged.inspections.get(id) ?? inspections.get(id) ?? null),
        getTicket: async (id) => clone(staged.tickets.get(id) ?? tickets.get(id) ?? null),
        putInspection: (record) => { staged.inspections.set(record.inspectionId, clone(record)); },
        putTicket: (ticket) => { staged.tickets.set(ticket.ticketId, clone(ticket)); },
        addNotification: (n) => { staged.notifications.push(clone(n)); },
        appendAudit: (fields) => { staged.audits.push(clone(fields)); },
      };
      const result = await work(tx);
      // Build audit entries first: a rejected entry throws before anything is committed.
      let head = audit.length ? audit[audit.length - 1] : null;
      const entries = staged.audits.map((fields) => {
        head = chainAuditEntry(head, fields);
        return head;
      });
      for (const [id, r] of staged.inspections) inspections.set(id, r);
      for (const [id, t] of staged.tickets) tickets.set(id, t);
      trim(inspections, maxInspections);
      trim(tickets, maxTickets);
      notifications = [...notifications, ...staged.notifications].slice(-maxNotifications);
      audit = [...audit, ...entries].slice(-maxAudit);
      return result;
    });
    tail = run.catch(() => {});
    return run;
  }

  return {
    mode: 'memory',
    runInTransaction,
    async getInspection(id) { return clone(inspections.get(id) ?? null); },
    async getTicket(id) { return clone(tickets.get(id) ?? null); },
    async listInspections({ jurisdictionKey = null, facilityId = null, status = null, inspectorRef = null, limit = 50 } = {}) {
      return [...inspections.values()]
        .filter((r) => (!jurisdictionKey || r.jurisdictionKey === jurisdictionKey) && (!facilityId || r.facilityId === facilityId)
          && (!status || r.status === status) && (!inspectorRef || r.inspectorRef === inspectorRef))
        .sort(newestFirst('submittedAtMs', 'inspectionId'))
        .slice(0, limit)
        .map(clone);
    },
    async listTickets({ jurisdictionKey = null, facilityId = null, status = null, limit = 50 } = {}) {
      return [...tickets.values()]
        .filter((t) => (!jurisdictionKey || t.jurisdictionKey === jurisdictionKey) && (!facilityId || t.facilityId === facilityId) && (!status || t.status === status))
        .sort(newestFirst('createdAtMs', 'ticketId'))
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
    async listAudit({ limit = 100 } = {}) {
      return audit.slice(-limit).map(clone);
    },
  };
}
