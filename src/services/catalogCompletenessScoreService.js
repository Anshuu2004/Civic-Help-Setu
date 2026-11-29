/**
 * src/services/catalogCompletenessScoreService.js
 *
 * Explainable Catalog Completeness Score (#1582).
 *
 * Extends `dataFreshnessTrustService.js` (`TRUST_DISCLAIMER`) and `serviceCatalog.js`:
 *   - Deterministic 100-point rubric across 5 transparent criteria
 *   - Explains earned vs missing points per service record
 *   - Enforces `admin` / `maintainer` authorization on rubric weight updates & audit logs
 *   - Rejects sensitive PII and records non-PII audit events
 */

import { TRUST_DISCLAIMER } from './dataFreshnessTrustService.js';
import { getAllServices } from './serviceCatalog.js';

export const COMPLETENESS_STORAGE_KEY = 'civicbridge_catalog_completeness_v1';

export const DEFAULT_COMPLETENESS_WEIGHTS = Object.freeze({
  official_source_citation: 25,
  jurisdiction_and_department: 20,
  procedural_steps: 20,
  document_checklist: 20,
  fees_and_timeline: 15,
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
  if (!storage) return { weights: { ...DEFAULT_COMPLETENESS_WEIGHTS }, auditLog: [] };
  try {
    const raw = storage.getItem(COMPLETENESS_STORAGE_KEY);
    if (!raw) return { weights: { ...DEFAULT_COMPLETENESS_WEIGHTS }, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      weights: parsed?.weights && typeof parsed.weights === 'object'
        ? parsed.weights
        : { ...DEFAULT_COMPLETENESS_WEIGHTS },
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { weights: { ...DEFAULT_COMPLETENESS_WEIGHTS }, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(COMPLETENESS_STORAGE_KEY, JSON.stringify(store));
  return true;
}

export function scoreServiceCompleteness(service, weights = DEFAULT_COMPLETENESS_WEIGHTS) {
  const s = service || {};
  const hasSource = Boolean((s.sourceUrl || s.officialUrl || s.url) && s.lastVerifiedAt);
  const hasJur = Boolean(s.jurisdiction && s.department);
  const hasSteps = Array.isArray(s.steps) && s.steps.length > 0;
  const hasDocs = Array.isArray(s.documents) && s.documents.length > 0;
  const hasFeesTime = Boolean((s.fees || s.feeType) && (s.processingTime || s.speedDays !== undefined));

  const checks = [
    {
      criterion: 'official_source_citation',
      maxPoints: Number(weights.official_source_citation ?? 25),
      met: hasSource,
      detail: hasSource ? 'Official source URL and lastVerifiedAt present' : 'Missing sourceUrl or lastVerifiedAt (UNVERIFIED)',
    },
    {
      criterion: 'jurisdiction_and_department',
      maxPoints: Number(weights.jurisdiction_and_department ?? 20),
      met: hasJur,
      detail: hasJur ? 'Jurisdiction and department specified' : 'Missing jurisdiction or department',
    },
    {
      criterion: 'procedural_steps',
      maxPoints: Number(weights.procedural_steps ?? 20),
      met: hasSteps,
      detail: hasSteps ? `${s.steps.length} procedural step(s) documented` : 'No procedural steps documented',
    },
    {
      criterion: 'document_checklist',
      maxPoints: Number(weights.document_checklist ?? 20),
      met: hasDocs,
      detail: hasDocs ? `${s.documents.length} required document(s) listed` : 'No document checklist listed',
    },
    {
      criterion: 'fees_and_timeline',
      maxPoints: Number(weights.fees_and_timeline ?? 15),
      met: hasFeesTime,
      detail: hasFeesTime ? 'Fee and processing timeline documented' : 'Missing fee or processing timeline',
    },
  ];

  const factors = checks.map((c) => ({
    criterion: c.criterion,
    earned: c.met ? c.maxPoints : 0,
    maxPoints: c.maxPoints,
    met: c.met,
    detail: c.detail,
  }));

  const score = factors.reduce((sum, f) => sum + f.earned, 0);
  const tier = score >= 80 ? 'complete' : score >= 50 ? 'partial' : 'incomplete';
  const missingFields = factors.filter((f) => !f.met).map((f) => f.criterion);

  return {
    serviceId: s.id || 'unknown',
    name: s.name || 'Unnamed Service',
    category: s.category || 'General',
    score,
    tier,
    missingFields,
    factors,
    provenance: 'official_record',
  };
}

export function evaluateCatalogCompleteness({
  records = null,
  category = 'all',
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ category })) {
    return { ok: false, code: 400, error: 'Filter must not contain sensitive PII.' };
  }

  const store = readStore(storage);
  const source = Array.isArray(records) ? records : getAllServices();
  const filtered = category && category !== 'all'
    ? source.filter((r) => String(r.category || '').toLowerCase() === String(category).toLowerCase())
    : source;

  const evaluations = filtered.map((rec) => scoreServiceCompleteness(rec, store.weights));
  const avgScore = evaluations.length > 0
    ? Number((evaluations.reduce((acc, e) => acc + e.score, 0) / evaluations.length).toFixed(1))
    : 0;

  return {
    ok: true,
    evaluatedAt: new Date().toISOString(),
    weights: store.weights,
    totalServices: evaluations.length,
    averageScore: avgScore,
    completeCount: evaluations.filter((e) => e.tier === 'complete').length,
    partialCount: evaluations.filter((e) => e.tier === 'partial').length,
    incompleteCount: evaluations.filter((e) => e.tier === 'incomplete').length,
    evaluations,
    disclaimer: TRUST_DISCLAIMER,
  };
}

export function updateCompletenessWeights({
  actorId,
  role = 'citizen',
  weights = {},
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can update completeness rubric weights.' };
  }

  const keys = Object.keys(DEFAULT_COMPLETENESS_WEIGHTS);
  const next = {};
  let sum = 0;
  for (const k of keys) {
    const val = Number(weights[k] ?? DEFAULT_COMPLETENESS_WEIGHTS[k]);
    if (!Number.isFinite(val) || val < 0) {
      return { ok: false, code: 400, error: `Invalid weight for ${k}.` };
    }
    next[k] = val;
    sum += val;
  }
  if (sum !== 100) {
    return { ok: false, code: 400, error: `Weights must sum to 100 (received ${sum}).` };
  }

  const store = readStore(storage);
  store.weights = next;
  store.auditLog.push({
    auditId: `aud-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_completeness_weights',
    weights: next,
  });
  writeStore(store, storage);
  return { ok: true, weights: next };
}

export function getCompletenessAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}
