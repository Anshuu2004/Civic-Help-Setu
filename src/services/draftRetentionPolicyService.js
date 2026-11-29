/**
 * src/services/draftRetentionPolicyService.js
 *
 * Data Retention Policy and Cleanup Job for Drafts (#1595).
 *
 * Extends existing retention patterns (`retentionCompactor.js` & `civicDraftSyncStore.js`):
 *   - Declarative TTL & grace-period policies per draft category
 *   - `dry-run` preview vs `enforce` cleanup execution
 *   - Legal-hold / active-dispute exemption so protected drafts are never purged
 *   - Role authorization (`admin` / `maintainer` for enforce & audit log; owner for legal-hold)
 *   - Zero-PII guard & non-PII cleanup audit trail
 */

export const DRAFT_RETENTION_STORAGE_KEY = 'civicbridge_draft_retention_policy_v1';

export const DEFAULT_DRAFT_RETENTION_POLICIES = Object.freeze({
  application_drafts: {
    policyId: 'application_drafts',
    label: 'Application Form Drafts',
    ttlDays: 30,
    graceDays: 7,
    legalHoldExempt: true,
    sourceUrl: '/docs/DATA_RETENTION.md',
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    verificationStatus: 'VERIFIED',
    provenance: 'official_record',
  },
  grievance_drafts: {
    policyId: 'grievance_drafts',
    label: 'Grievance & Evidence Drafts',
    ttlDays: 90,
    graceDays: 14,
    legalHoldExempt: true,
    sourceUrl: '/docs/DATA_RETENTION.md',
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    verificationStatus: 'VERIFIED',
    provenance: 'official_record',
  },
  abandoned_sync_drafts: {
    policyId: 'abandoned_sync_drafts',
    label: 'Abandoned Offline Sync Drafts',
    ttlDays: 14,
    graceDays: 3,
    legalHoldExempt: true,
    sourceUrl: '/docs/DATA_RETENTION.md',
    jurisdiction: 'Civic Help Setu Platform',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-02-01',
    verificationStatus: 'VERIFIED',
    provenance: 'official_record',
  },
});

const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SENSITIVE_KEY_RE = /\b(aadhaar|password|otp|biometric|fingerprint|iris)\b/i;

export function hasForbiddenPII(input) {
  if (!input) return false;
  if (typeof input === 'string') {
    return AADHAAR_RE.test(input) || PAN_RE.test(input);
  }
  if (typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== undefined && v !== null && String(v).trim() !== '') {
        return true;
      }
      if (hasForbiddenPII(v)) return true;
    }
  }
  return false;
}

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function readStore(storage = getDefaultStorage()) {
  if (!storage) return { drafts: [], policyOverrides: {}, tombstones: [], auditLog: [] };
  try {
    const raw = storage.getItem(DRAFT_RETENTION_STORAGE_KEY);
    if (!raw) return { drafts: [], policyOverrides: {}, tombstones: [], auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      drafts: Array.isArray(parsed?.drafts) ? parsed.drafts : [],
      policyOverrides: parsed?.policyOverrides && typeof parsed.policyOverrides === 'object' ? parsed.policyOverrides : {},
      tombstones: Array.isArray(parsed?.tombstones) ? parsed.tombstones : [],
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { drafts: [], policyOverrides: {}, tombstones: [], auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(DRAFT_RETENTION_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function listDraftRetentionPolicies(storage = getDefaultStorage()) {
  const store = readStore(storage);
  return Object.values(DEFAULT_DRAFT_RETENTION_POLICIES).map((p) => ({
    ...p,
    ...(store.policyOverrides[p.policyId] || {}),
  }));
}

export function registerDraftForRetention({
  draftId,
  ownerId,
  policyId = 'application_drafts',
  title = 'Untitled Draft',
  legalHold = false,
  updatedAt = new Date().toISOString(),
  storage = getDefaultStorage(),
}) {
  if (!ownerId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (hasForbiddenPII({ draftId, title })) {
    return { ok: false, code: 400, error: 'Draft metadata must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!DEFAULT_DRAFT_RETENTION_POLICIES[policyId]) {
    return { ok: false, code: 400, error: 'Unknown retention policyId.' };
  }

  const store = readStore(storage);
  const id = draftId || makeId('drf');
  const existingIdx = store.drafts.findIndex((d) => d.draftId === id);
  const record = {
    draftId: id,
    ownerId,
    policyId,
    title: String(title || 'Untitled Draft').trim(),
    legalHold: Boolean(legalHold),
    provenance: 'citizen_entered',
    updatedAt,
  };

  if (existingIdx >= 0) store.drafts[existingIdx] = record;
  else store.drafts.push(record);

  writeStore(store, storage);
  return { ok: true, draft: record };
}

export function setDraftLegalHold({
  draftId,
  actorId,
  legalHold,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  const store = readStore(storage);
  const draft = store.drafts.find((d) => d.draftId === draftId);
  if (!draft) return { ok: false, code: 404, error: 'Draft not found.' };
  if (draft.ownerId !== actorId) {
    return { ok: false, code: 403, error: 'Only the draft owner can change legal-hold status.' };
  }

  draft.legalHold = Boolean(legalHold);
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: new Date().toISOString(),
    actorId,
    action: 'set_legal_hold',
    draftId,
    legalHold: draft.legalHold,
  });
  writeStore(store, storage);
  return { ok: true, draft };
}

export function runDraftCleanupJob({
  actorId,
  role = 'citizen',
  mode = 'dry-run',
  policyId = null,
  nowMs = Date.now(),
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['dry-run', 'enforce'].includes(mode)) {
    return { ok: false, code: 400, error: 'mode must be dry-run or enforce.' };
  }
  if (mode === 'enforce' && !['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admin or maintainer roles can execute enforce cleanup.' };
  }

  const store = readStore(storage);
  const policies = listDraftRetentionPolicies(storage);
  const policyMap = Object.fromEntries(policies.map((p) => [p.policyId, p]));

  const eligibleForCleanup = [];
  const skippedLegalHold = [];
  const retained = [];

  for (const draft of store.drafts) {
    if (policyId && draft.policyId !== policyId) {
      retained.push(draft);
      continue;
    }
    const policy = policyMap[draft.policyId] || DEFAULT_DRAFT_RETENTION_POLICIES.application_drafts;
    const totalWindowMs = (Number(policy.ttlDays) + Number(policy.graceDays || 0)) * 86_400_000;
    const updatedMs = Date.parse(draft.updatedAt);
    const isExpired = !Number.isNaN(updatedMs) && updatedMs + totalWindowMs <= nowMs;

    if (isExpired && (draft.legalHold || draft.activeDispute)) {
      skippedLegalHold.push(draft.draftId);
      retained.push(draft);
    } else if (isExpired) {
      eligibleForCleanup.push(draft.draftId);
      if (mode === 'enforce') {
        store.tombstones.push({
          draftId: draft.draftId,
          policyId: draft.policyId,
          purgedAt: new Date(nowMs).toISOString(),
        });
      } else {
        retained.push(draft);
      }
    } else {
      retained.push(draft);
    }
  }

  if (mode === 'enforce') {
    store.drafts = retained;
  }

  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: `cleanup_${mode}`,
    eligibleCount: eligibleForCleanup.length,
    skippedLegalHoldCount: skippedLegalHold.length,
  });
  writeStore(store, storage);

  return {
    ok: true,
    mode,
    eligibleForCleanup,
    skippedLegalHold,
    retainedCount: retained.length,
    purgedCount: mode === 'enforce' ? eligibleForCleanup.length : 0,
  };
}

export function getDraftRetentionAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admin or maintainer roles can inspect cleanup audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}
