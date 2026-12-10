/* global process */
/**
 * api/_lib/eligibilityPolicyStore.js
 *
 * Persistent storage for the eligibility policy workflow (#2754).
 *
 * - FirestoreEligibilityPolicyStore: production store (firebase-admin via
 *   getFirestoreAdmin()). Each workflow step runs in one Firestore transaction: policy
 *   versions, the service summary, cases, notifications and the hash-chained audit
 *   entries are written together or not at all. Writes are staged and issued after the
 *   last read, as Firestore transactions require.
 * - createMemoryPolicyStore (re-exported): same interface, for tests and local development.
 *
 * Rule sets, provenance and case details are stored as JSON strings, so Firestore's
 * limits on nested arrays and depth never apply to a rule tree. Fields used in queries
 * stay top-level.
 *
 * Without Firestore (no FIREBASE_SERVICE_ACCOUNT):
 *   - production and preview (NODE_ENV=production or VERCEL_ENV=production|preview): the
 *     API answers 503 storage_unavailable and saves nothing;
 *   - anything else (local development, tests): one in-memory store per process, lost on
 *     restart. GET /api/eligibility-policies/me reports storage "memory".
 */
import { getFirestoreAdmin } from './firebaseAdmin.js';
import { chainAuditEntry, versionDocId } from '../../src/services/eligibilityPolicyWorkflowService.js';
import { createMemoryPolicyStore } from '../../src/services/eligibilityPolicyMemoryStore.js';

export { createMemoryPolicyStore };

export const ELIGIBILITY_POLICY_COLLECTIONS = Object.freeze({
  services: 'eligibilityPolicyServices',
  versions: 'eligibilityPolicyVersions',
  cases: 'eligibilityPolicyCases',
  notifications: 'eligibilityPolicyNotifications',
  audit: 'eligibilityPolicyAudit',
  meta: 'eligibilityPolicyMeta',
});

export class EligibilityPolicyStoreError extends Error {
  constructor(code) {
    super(code);
    this.name = 'EligibilityPolicyStoreError';
    this.code = code;
  }
}

const AUDIT_HEAD_DOC = 'auditHead';
const auditDocId = (seq) => String(seq).padStart(12, '0');
const plain = (value) => JSON.parse(JSON.stringify(value));

const VERSION_FIELDS = ['id', 'service', 'version', 'status', 'published', 'jurisdictionKey', 'authorRef', 'lastEditedBy', 'approverRef', 'publishedBy', 'rollbackOf', 'basedOn', 'createdAtMs', 'updatedAtMs', 'approvedAtMs', 'publishedAtMs', 'withdrawnAtMs'];
const CASE_FIELDS = ['caseId', 'citizenRef', 'service', 'state', 'jurisdictionKey', 'status', 'language', 'minimised', 'createdAtMs', 'updatedAtMs', 'expiresAtMs'];

function pick(record, fields) {
  const out = {};
  for (const f of fields) if (record[f] !== undefined) out[f] = record[f];
  return out;
}

export function toVersionDoc(record) {
  return plain({ ...pick(record, VERSION_FIELDS), ruleSetJson: JSON.stringify(record.ruleSet), provenanceJson: JSON.stringify(record.provenance), reviewsJson: JSON.stringify(record.reviews || []) });
}

export function fromVersionDoc(doc) {
  if (!doc) return null;
  const { ruleSetJson, provenanceJson, reviewsJson, ...rest } = doc;
  return { ...rest, ruleSet: JSON.parse(ruleSetJson), provenance: JSON.parse(provenanceJson), reviews: JSON.parse(reviewsJson || '[]') };
}

export function toCaseDoc(record) {
  const detail = { evaluations: record.evaluations, decision: record.decision, decisionHistory: record.decisionHistory, appeal: record.appeal, coreDecision: record.coreDecision || null };
  return plain({ ...pick(record, CASE_FIELDS), detailJson: JSON.stringify(detail) });
}

export function fromCaseDoc(doc) {
  if (!doc) return null;
  const { detailJson, ...rest } = doc;
  return { ...rest, ...JSON.parse(detailJson) };
}

export class FirestoreEligibilityPolicyStore {
  constructor(db) {
    this.db = db;
    this.kind = 'firestore';
    this.persistent = true;
  }

  col(name) {
    return this.db.collection(ELIGIBILITY_POLICY_COLLECTIONS[name]);
  }

  runTransaction(work) {
    return this.db.runTransaction(async (t) => {
      const staged = new Map(); // path -> { ref, data } (data null = delete)
      const audits = [];
      const stage = (ref, data) => staged.set(ref.path, { ref, data });
      const read = async (ref) => {
        if (staged.has(ref.path)) return staged.get(ref.path).data;
        const snap = await t.get(ref);
        return snap.exists ? snap.data() : null;
      };
      const versionRef = (service, version) => this.col('versions').doc(versionDocId(service, version));
      const tx = {
        getServiceMeta: async (service) => read(this.col('services').doc(service)),
        listVersions: async (service) => {
          const snap = await t.get(this.col('versions').where('service', '==', service));
          const rows = new Map(snap.docs.map((d) => [d.data().id, d.data()]));
          for (const { data } of staged.values()) if (data && data.ruleSetJson && data.service === service) rows.set(data.id, data);
          return [...rows.values()].map(fromVersionDoc).sort((a, b) => a.version - b.version);
        },
        getVersion: async (service, version) => fromVersionDoc(await read(versionRef(service, version))),
        getCase: async (caseId) => fromCaseDoc(await read(this.col('cases').doc(caseId))),
        getNotification: async (id) => read(this.col('notifications').doc(id)),
        putServiceMeta: (meta) => stage(this.col('services').doc(meta.service), plain(meta)),
        putVersion: (record) => stage(versionRef(record.service, record.version), toVersionDoc(record)),
        putCase: (record) => stage(this.col('cases').doc(record.caseId), toCaseDoc(record)),
        deleteCase: (caseId) => stage(this.col('cases').doc(caseId), null),
        putNotification: (n) => stage(this.col('notifications').doc(n.id), plain(n)),
        deleteNotification: (id) => stage(this.col('notifications').doc(id), null),
        appendAudit: (fields) => audits.push(plain(fields)),
      };
      const result = await work(tx);
      if (audits.length) {
        const headRef = this.col('meta').doc(AUDIT_HEAD_DOC);
        const headSnap = await t.get(headRef);
        let head = headSnap.exists ? headSnap.data() : null;
        for (const fields of audits) {
          const entry = chainAuditEntry(head, fields);
          stage(this.col('audit').doc(auditDocId(entry.seq)), entry);
          head = { seq: entry.seq, hash: entry.hash };
        }
        stage(headRef, head);
      }
      for (const { ref, data } of staged.values()) {
        if (data === null) t.delete(ref);
        else t.set(ref, data);
      }
      return result;
    });
  }

  async getServiceMeta(service) {
    const snap = await this.col('services').doc(service).get();
    return snap.exists ? snap.data() : null;
  }

  async listServiceMetas({ limit = 200 } = {}) {
    const snap = await this.col('services').orderBy('updatedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async getVersion(service, version) {
    const snap = await this.col('versions').doc(versionDocId(service, version)).get();
    return snap.exists ? fromVersionDoc(snap.data()) : null;
  }

  async listVersions(service) {
    const snap = await this.col('versions').where('service', '==', service).get();
    return snap.docs.map((d) => fromVersionDoc(d.data())).sort((a, b) => a.version - b.version);
  }

  async getCase(caseId) {
    const snap = await this.col('cases').doc(caseId).get();
    return snap.exists ? fromCaseDoc(snap.data()) : null;
  }

  async listCases({ citizenRef = null, state = null, status = null, limit = 100 } = {}) {
    let q = this.col('cases');
    if (citizenRef) q = q.where('citizenRef', '==', citizenRef);
    if (state) q = q.where('state', '==', state);
    if (status) q = q.where('status', '==', status);
    const snap = await q.orderBy('updatedAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => fromCaseDoc(d.data()));
  }

  async listNotifications({ audienceRef = null, audienceRole = null, jurisdictionKey = null, limit = 50 } = {}) {
    let q = this.col('notifications');
    if (audienceRef) q = q.where('audienceRef', '==', audienceRef);
    else {
      q = q.where('audienceRole', '==', audienceRole);
      if (jurisdictionKey) q = q.where('jurisdictionKey', '==', jurisdictionKey);
    }
    const snap = await q.orderBy('createdAtMs', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data());
  }

  async listAudit({ limit = 100 } = {}) {
    const snap = await this.col('audit').orderBy('seq', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data()).reverse();
  }

  async listExpired({ kind, nowMs, limit = 200 } = {}) {
    const name = kind === 'cases' ? 'cases' : 'notifications';
    const snap = await this.col(name).where('expiresAtMs', '<=', nowMs).orderBy('expiresAtMs', 'asc').limit(limit).get();
    return snap.docs.map((d) => (name === 'cases' ? fromCaseDoc(d.data()) : d.data()));
  }
}

let developmentStore = null;

export const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/**
 * Firestore when configured. Without it: refuse (503) in production and preview, one
 * in-memory store per process elsewhere (see the file header).
 */
export async function getProductionEligibilityPolicyStore({ env = process.env || {}, getDb = getFirestoreAdmin } = {}) {
  const db = await Promise.resolve().then(getDb).catch(() => null);
  if (db) return new FirestoreEligibilityPolicyStore(db);
  if (isDeployedEnv(env)) throw new EligibilityPolicyStoreError('storage_unavailable');
  if (!developmentStore) developmentStore = createMemoryPolicyStore();
  return developmentStore;
}

export function resetDevelopmentEligibilityPolicyStoreForTests() {
  developmentStore = null;
}
