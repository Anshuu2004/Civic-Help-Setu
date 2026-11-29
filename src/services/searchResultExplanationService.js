/**
 * src/services/searchResultExplanationService.js
 *
 * Service Directory Search Result Explanations (#1589).
 *
 * Extends `searchRankingEngine.js` (`CIVIC_SYNONYMS`, `CIVIC_PHONETIC_TRANSLITERATIONS`)
 * and `serviceCatalog.js` (`getAllServices`):
 *   - Produces transparent, factor-by-factor explanations for every search result
 *   - Preserves original citizen query (`citizen_entered`) separate from official records (`official_record`)
 *   - Enforces admin/maintainer authorization on explanation policy & audit logs
 *   - Rejects sensitive PII (Aadhaar, PAN, OTPs, passwords, biometrics)
 */

import { CIVIC_SYNONYMS, CIVIC_PHONETIC_TRANSLITERATIONS } from './searchRankingEngine.js';
import { getAllServices } from './serviceCatalog.js';

export const SEARCH_EXPLANATION_STORAGE_KEY = 'civicbridge_search_explanation_policy_v1';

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
  if (!storage) return { policy: { showFactorWeights: true, maxFactors: 4 }, auditLog: [] };
  try {
    const raw = storage.getItem(SEARCH_EXPLANATION_STORAGE_KEY);
    if (!raw) return { policy: { showFactorWeights: true, maxFactors: 4 }, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      policy: parsed?.policy && typeof parsed.policy === 'object'
        ? parsed.policy
        : { showFactorWeights: true, maxFactors: 4 },
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { policy: { showFactorWeights: true, maxFactors: 4 }, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(SEARCH_EXPLANATION_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function expandTokens(rawQuery) {
  const tokens = String(rawQuery || '')
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9-]/g, ''))
    .filter(Boolean);

  const expanded = new Set(tokens);
  const expansionsUsed = [];

  for (const tok of tokens) {
    if (CIVIC_SYNONYMS[tok]) {
      CIVIC_SYNONYMS[tok].forEach((s) => expanded.add(s.toLowerCase()));
      expansionsUsed.push(`${tok} -> [${CIVIC_SYNONYMS[tok].slice(0, 2).join(', ')}]`);
    }
    if (CIVIC_PHONETIC_TRANSLITERATIONS[tok]) {
      CIVIC_PHONETIC_TRANSLITERATIONS[tok].forEach((s) => expanded.add(s.toLowerCase()));
      expansionsUsed.push(`${tok} (translit) -> [${CIVIC_PHONETIC_TRANSLITERATIONS[tok].join(', ')}]`);
    }
  }

  return { tokens, expanded: [...expanded], expansionsUsed };
}

export function searchWithExplanations({
  query = '',
  stateFilter = '',
  categoryFilter = '',
  servicesOverride = null,
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ query, stateFilter, categoryFilter })) {
    return { ok: false, code: 400, error: 'Search query must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return { ok: false, code: 400, error: 'query is required.' };
  }

  const store = readStore(storage);
  const { tokens, expanded, expansionsUsed } = expandTokens(cleanQuery);
  const services = Array.isArray(servicesOverride) ? servicesOverride : getAllServices();
  const normState = String(stateFilter || '').trim().toLowerCase();
  const normCat = String(categoryFilter || '').trim().toLowerCase();

  const results = [];

  for (const svc of services) {
    if (normCat && normCat !== 'all' && String(svc.category || '').toLowerCase() !== normCat) {
      continue;
    }

    const nameLower = String(svc.name || '').toLowerCase();
    const descLower = `${svc.shortDescription || ''} ${svc.department || ''} ${svc.category || ''}`.toLowerCase();
    const factors = [];
    const matchedTerms = [];
    let score = 0;

    // 1. Direct title match
    const directHits = tokens.filter((t) => nameLower.includes(t));
    if (directHits.length > 0) {
      const pts = 50 + directHits.length * 10;
      score += pts;
      matchedTerms.push(...directHits);
      factors.push({
        factor: 'title_match',
        points: pts,
        detail: `Matched service title terms: ${directHits.join(', ')}`,
      });
    }

    // 2. Synonym / Transliteration match
    const expandedOnly = expanded.filter((t) => !tokens.includes(t) && (nameLower.includes(t) || descLower.includes(t)));
    if (expandedOnly.length > 0) {
      const pts = 30;
      score += pts;
      matchedTerms.push(...expandedOnly);
      factors.push({
        factor: 'synonym_or_transliteration',
        points: pts,
        detail: `Matched via civic synonym/transliteration: ${expandedOnly.slice(0, 3).join(', ')}`,
      });
    }

    // 3. Description / Department match
    const descHits = tokens.filter((t) => descLower.includes(t) && !directHits.includes(t));
    if (descHits.length > 0) {
      const pts = 20;
      score += pts;
      matchedTerms.push(...descHits);
      factors.push({
        factor: 'department_or_description',
        points: pts,
        detail: `Matched in department/description: ${descHits.join(', ')}`,
      });
    }

    // 4. Jurisdiction match
    if (normState) {
      const jurStates = Array.isArray(svc.jurisdiction?.states)
        ? svc.jurisdiction.states.map((s) => s.toLowerCase())
        : [];
      const isCentral = svc.jurisdiction?.level === 'central' || jurStates.length === 0;
      if (jurStates.includes(normState) || isCentral) {
        score += 15;
        factors.push({
          factor: 'jurisdiction_match',
          points: 15,
          detail: jurStates.includes(normState)
            ? `Matches selected state (${stateFilter})`
            : 'Applies across central/all-India jurisdiction',
        });
      }
    }

    if (score > 0) {
      results.push({
        serviceId: svc.id,
        name: svc.name,
        category: svc.category,
        department: svc.department || 'UNVERIFIED',
        score,
        matchedTerms: [...new Set(matchedTerms)],
        factors: factors.slice(0, store.policy.maxFactors || 4),
        showFactorWeights: Boolean(store.policy.showFactorWeights),
        provenance: 'official_record',
        verificationStatus: (svc.officialUrl || svc.url) && svc.lastVerifiedAt ? 'VERIFIED' : 'UNVERIFIED',
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  return {
    ok: true,
    originalQuery: cleanQuery,
    queryProvenance: 'citizen_entered',
    expansionsUsed,
    totalResults: results.length,
    results,
  };
}

export function updateExplanationDisplayPolicy({
  actorId,
  role = 'citizen',
  showFactorWeights = true,
  maxFactors = 4,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can update explanation display policy.' };
  }
  const boundedMax = Math.max(1, Math.min(10, Number(maxFactors) || 4));
  const store = readStore(storage);
  store.policy = {
    showFactorWeights: Boolean(showFactorWeights),
    maxFactors: boundedMax,
  };
  store.auditLog.push({
    auditId: `aud-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_explanation_policy',
    showFactorWeights: store.policy.showFactorWeights,
    maxFactors: boundedMax,
  });
  writeStore(store, storage);
  return { ok: true, policy: store.policy };
}

export function getExplanationAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}
