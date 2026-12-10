/**
 * In-memory store for the eligibility policy workflow (#2754).
 *
 * Same interface as the Firestore store in api/_lib/eligibilityPolicyStore.js. Used by
 * tests, local development and the page's demo mode. Data lives in this object only and
 * is lost when the process or tab ends.
 *
 * Transactions run one at a time on a copy of the data. If the work throws, nothing of
 * it is kept; otherwise its writes and its audit entries are applied together.
 */
import { chainAuditEntry, versionDocId } from './eligibilityPolicyWorkflowService.js';

const clone = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));
const byUpdatedDesc = (a, b) => b.updatedAtMs - a.updatedAtMs || (a.caseId < b.caseId ? 1 : -1);
const byCreatedDesc = (a, b) => b.createdAtMs - a.createdAtMs || (a.id < b.id ? 1 : -1);

export function createMemoryPolicyStore({ maxRecords = 5000, maxAudit = 10000 } = {}) {
  let data = { metas: new Map(), versions: new Map(), cases: new Map(), notifications: new Map(), audit: [], head: null };
  let tail = Promise.resolve();

  const versionsOf = (versions, service) =>
    [...versions.values()].filter((v) => v.service === service).sort((a, b) => a.version - b.version).map(clone);

  return {
    kind: 'memory',
    persistent: false,

    runTransaction(work) {
      const run = tail.then(async () => {
        const draft = {
          metas: new Map(data.metas),
          versions: new Map(data.versions),
          cases: new Map(data.cases),
          notifications: new Map(data.notifications),
        };
        const audits = [];
        const tx = {
          getServiceMeta: async (service) => clone(draft.metas.get(service)),
          listVersions: async (service) => versionsOf(draft.versions, service),
          getVersion: async (service, version) => clone(draft.versions.get(versionDocId(service, version))),
          getCase: async (caseId) => clone(draft.cases.get(caseId)),
          getNotification: async (id) => clone(draft.notifications.get(id)),
          putServiceMeta: (meta) => draft.metas.set(meta.service, clone(meta)),
          putVersion: (record) => draft.versions.set(record.id, clone(record)),
          putCase: (record) => draft.cases.set(record.caseId, clone(record)),
          deleteCase: (caseId) => draft.cases.delete(caseId),
          putNotification: (n) => draft.notifications.set(n.id, clone(n)),
          deleteNotification: (id) => draft.notifications.delete(id),
          appendAudit: (fields) => audits.push(clone(fields)),
        };
        const result = await work(tx);
        const total = draft.metas.size + draft.versions.size + draft.cases.size + draft.notifications.size;
        if (total > maxRecords) throw Object.assign(new Error('memory store is full'), { code: 'storage_unavailable' });
        let head = data.head;
        const entries = [];
        for (const fields of audits) {
          const entry = chainAuditEntry(head, fields);
          entries.push(entry);
          head = { seq: entry.seq, hash: entry.hash };
        }
        data = { ...draft, audit: data.audit.concat(entries).slice(-maxAudit), head };
        return result;
      });
      tail = run.catch(() => {});
      return run;
    },

    async getServiceMeta(service) {
      return clone(data.metas.get(service));
    },
    async listServiceMetas({ limit = 200 } = {}) {
      return [...data.metas.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, limit).map(clone);
    },
    async getVersion(service, version) {
      return clone(data.versions.get(versionDocId(service, version)));
    },
    async listVersions(service) {
      return versionsOf(data.versions, service);
    },
    async getCase(caseId) {
      return clone(data.cases.get(caseId));
    },
    async listCases({ citizenRef = null, state = null, status = null, limit = 100 } = {}) {
      return [...data.cases.values()]
        .filter((c) => (citizenRef === null || c.citizenRef === citizenRef) && (state === null || c.state === state) && (status === null || c.status === status))
        .sort(byUpdatedDesc)
        .slice(0, limit)
        .map(clone);
    },
    async listNotifications({ audienceRef = null, audienceRole = null, jurisdictionKey = null, limit = 50 } = {}) {
      return [...data.notifications.values()]
        .filter((n) => (audienceRef !== null ? n.audienceRef === audienceRef : n.audienceRole === audienceRole && (jurisdictionKey === null || n.jurisdictionKey === jurisdictionKey)))
        .sort(byCreatedDesc)
        .slice(0, limit)
        .map(clone);
    },
    async listAudit({ limit = 100 } = {}) {
      return data.audit.slice(-limit).map(clone);
    },
    async listExpired({ kind, nowMs, limit = 200 } = {}) {
      const source = kind === 'cases' ? data.cases : kind === 'notifications' ? data.notifications : new Map();
      return [...source.values()].filter((r) => Number.isFinite(r.expiresAtMs) && r.expiresAtMs <= nowMs).slice(0, limit).map(clone);
    },
  };
}
