/**
 * Civic Form Field Explainer and Plain-Language Glossary Service (#142, #1939)
 *
 * Implements curated administrative term lookups, acronym and abbreviation resolution,
 * category filtering, verification flagging, source/review metadata, service guidance links,
 * contextual "What does this mean?" explainers, safe fallbacks without AI-invented legal advice,
 * user correction suggestion submissions, and maintainer content workflow publishing.
 */

import {
  CIVIC_GLOSSARY,
  GLOSSARY_CATEGORIES,
  GLOSSARY_CATEGORY_LABELS,
  getAcronymFullForms,
  searchGlossary,
  searchGlossaryWithTypos,
} from '../data/civicGlossary.js';
import { MOCK_SERVICES } from '../data/services.js';
import { getAllServices } from './serviceCatalog.js';
import { requirePermission } from './accessControl.js';
import { addAuditLog } from './adminService.js';
import { sanitizePlainText, sanitizeTextFields, safeHttpUrl } from '../utils/safeContent.js';

export const GLOSSARY_SUGGESTIONS_STORAGE_KEY = 'civic_glossary_suggestions';
export const CUSTOM_GLOSSARY_STORAGE_KEY = 'civicbridge_custom_glossary_v1';
export const GLOSSARY_REVIEW_MAX_AGE_DAYS = 365;

export const GLOSSARY_DISCLAIMER =
  'Informational only — not legal advice. Plain-language definitions and examples explain civic terminology and do not replace official statutes, rules, or instructions from the issuing department.';

const VALID_CATEGORY_KEYS = new Set(
  Object.values(GLOSSARY_CATEGORIES).filter((cat) => cat !== GLOSSARY_CATEGORIES.ALL)
);

function resolveStorage(explicitStorage) {
  if (explicitStorage !== undefined) {
    return explicitStorage && typeof explicitStorage.getItem === 'function' ? explicitStorage : null;
  }
  try {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isUsableEntry(entry) {
  return (
    Boolean(entry) &&
    typeof entry === 'object' &&
    typeof entry.id === 'string' &&
    entry.id.trim().length > 0 &&
    typeof entry.term === 'string' &&
    entry.term.trim().length > 0 &&
    typeof entry.simpleMeaning === 'string' &&
    entry.simpleMeaning.trim().length > 0
  );
}

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/**
 * Computes whether a glossary entry is verified or needs verification.
 * Flags entries explicitly marked `needs-verification` / `needsVerification`,
 * entries missing a valid HTTPS source or review date, or entries past the
 * annual review age threshold.
 *
 * @param {Object} entry
 * @param {number} [now=Date.now()]
 * @returns {{ status: 'verified'|'needs-verification', needsVerification: boolean, reasons: string[] }}
 */
export function getGlossaryVerificationStatus(entry, now = Date.now()) {
  if (!entry || typeof entry !== 'object') {
    return {
      status: 'needs-verification',
      needsVerification: true,
      reasons: ['Entry metadata is missing.'],
    };
  }

  const reasons = [];
  if (entry.verificationStatus === 'needs-verification' || entry.needsVerification === true) {
    reasons.push(
      entry.verificationReason || 'Flagged for maintainer verification against official department guidance.'
    );
  }

  const source = entry.reviewedSource;
  if (!source || typeof source !== 'object') {
    reasons.push('Missing official source and review metadata.');
  } else {
    if (!source.name || !String(source.name).trim()) {
      reasons.push('Source name is missing.');
    }
    const cleanUrl = safeHttpUrl(source.url);
    if (!cleanUrl || !cleanUrl.startsWith('https://')) {
      reasons.push('Valid HTTPS official source URL is required.');
    }
    if (!isValidIsoDate(source.reviewDate)) {
      reasons.push('Valid review date (YYYY-MM-DD) is missing.');
    } else {
      const reviewMs = Date.parse(`${source.reviewDate}T00:00:00Z`);
      const ageDays = (now - reviewMs) / (1000 * 60 * 60 * 24);
      if (ageDays > GLOSSARY_REVIEW_MAX_AGE_DAYS) {
        reasons.push(`Last reviewed over ${GLOSSARY_REVIEW_MAX_AGE_DAYS} days ago (${source.reviewDate}).`);
      }
    }
  }

  const needsVerification = reasons.length > 0;
  return {
    status: needsVerification ? 'needs-verification' : 'verified',
    needsVerification,
    reasons,
  };
}

/**
 * Returns all published glossary entries (built-in curated entries merged with
 * maintainer-added/edited entries saved through the content workflow).
 * @param {Storage} [storage]
 * @returns {Array}
 */
export function getGlossaryEntries(storage) {
  const store = resolveStorage(storage);
  if (!store) return [...CIVIC_GLOSSARY];
  try {
    const raw = store.getItem(CUSTOM_GLOSSARY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const custom = Array.isArray(parsed)
      ? parsed.filter(isUsableEntry).map((entry) => sanitizeTextFields(entry))
      : [];
    if (custom.length === 0) return [...CIVIC_GLOSSARY];

    const customById = new Map(custom.map((item) => [item.id, item]));
    const builtInIds = new Set(CIVIC_GLOSSARY.map((item) => item.id));
    return CIVIC_GLOSSARY.map((item) => customById.get(item.id) || item).concat(
      custom.filter((item) => !builtInIds.has(item.id))
    );
  } catch {
    return [...CIVIC_GLOSSARY];
  }
}

/**
 * Resolves a glossary entry's related service guidance links against the service catalogue.
 * @param {Object} entry
 * @returns {Array<{ id: string, name: string, category: string }>}
 */
export function resolveRelatedServiceGuides(entry) {
  if (!entry || typeof entry !== 'object') return [];
  let services = MOCK_SERVICES;
  try {
    const loaded = getAllServices();
    if (Array.isArray(loaded) && loaded.length > 0) {
      services = loaded;
    }
  } catch {
    services = MOCK_SERVICES;
  }

  const byId = new Map(services.map((svc) => [svc.id, svc]));
  const seen = new Set();
  const resolved = [];

  if (Array.isArray(entry.relatedServiceIds)) {
    for (const serviceId of entry.relatedServiceIds) {
      const match = byId.get(serviceId);
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        resolved.push({ id: match.id, name: match.name, category: match.category || '' });
      }
    }
  }

  if (resolved.length === 0 && Array.isArray(entry.relatedServices)) {
    for (const label of entry.relatedServices) {
      const cleanLabel = String(label || '').trim().toLowerCase();
      if (!cleanLabel) continue;
      const match = services.find(
        (svc) =>
          svc.id.toLowerCase() === cleanLabel ||
          svc.name.toLowerCase() === cleanLabel ||
          svc.name.toLowerCase().includes(cleanLabel)
      );
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        resolved.push({ id: match.id, name: match.name, category: match.category || '' });
      }
    }
  }

  return resolved;
}

/**
 * Counts glossary entries per category.
 * @param {Array} [entries]
 * @returns {Record<string, number>}
 */
export function getGlossaryCategoryCounts(entries = getGlossaryEntries()) {
  const counts = {};
  for (const key of Object.values(GLOSSARY_CATEGORIES)) {
    counts[key] = 0;
  }
  counts[GLOSSARY_CATEGORIES.ALL] = entries.length;

  for (const entry of entries) {
    const cat = VALID_CATEGORY_KEYS.has(entry.category) ? entry.category : GLOSSARY_CATEGORIES.PROCEDURES;
    counts[cat] = (counts[cat] || 0) + 1;
  }
  return counts;
}

/**
 * Resolves a glossary entry by its ID or exact term/abbreviation match.
 * @param {string} identifier
 * @param {Storage} [storage]
 * @returns {Object|null}
 */
export function getGlossaryEntryById(identifier, storage) {
  if (!identifier || typeof identifier !== 'string') return null;
  const clean = identifier.trim().toLowerCase();
  const entries = getGlossaryEntries(storage);

  // 1. Direct ID match
  const byId = entries.find((item) => item.id.toLowerCase() === clean);
  if (byId) return byId;

  // 2. Exact term match
  const byTerm = entries.find((item) => item.term.toLowerCase() === clean);
  if (byTerm) return byTerm;

  // 3. Exact abbreviation match
  const byAbbr = entries.find((item) =>
    Array.isArray(item.abbreviations) && item.abbreviations.some((a) => a.toLowerCase() === clean)
  );
  if (byAbbr) return byAbbr;

  return null;
}

/**
 * Searches the glossary supporting terms, common abbreviations, category, and verification filters.
 * @param {string} query
 * @param {Object} [options]
 * @returns {Array}
 */
export function searchCivicGlossary(query = '', options = {}) {
  const { category = GLOSSARY_CATEGORIES.ALL, verificationFilter = 'all', storage } = options || {};
  const entries = getGlossaryEntries(storage);
  let matches = searchGlossary(query, entries);

  if (category && category !== GLOSSARY_CATEGORIES.ALL) {
    matches = matches.filter((item) => (item.category || GLOSSARY_CATEGORIES.PROCEDURES) === category);
  }
  if (verificationFilter === 'verified') {
    matches = matches.filter((item) => !getGlossaryVerificationStatus(item).needsVerification);
  } else if (verificationFilter === 'needs-verification') {
    matches = matches.filter((item) => getGlossaryVerificationStatus(item).needsVerification);
  }
  return matches;
}

/**
 * Typo-tolerant search with category and verification filtering over merged glossary entries.
 */
export function filterGlossaryEntries({
  query = '',
  category = GLOSSARY_CATEGORIES.ALL,
  verificationFilter = 'all',
  storage,
} = {}) {
  const allEntries = getGlossaryEntries(storage);
  const categoryScoped =
    category && category !== GLOSSARY_CATEGORIES.ALL
      ? allEntries.filter((item) => (item.category || GLOSSARY_CATEGORIES.PROCEDURES) === category)
      : allEntries;

  const verificationScoped =
    verificationFilter === 'verified'
      ? categoryScoped.filter((item) => !getGlossaryVerificationStatus(item).needsVerification)
      : verificationFilter === 'needs-verification'
        ? categoryScoped.filter((item) => getGlossaryVerificationStatus(item).needsVerification)
        : categoryScoped;

  const { results, isCloseMatch } = searchGlossaryWithTypos(query, verificationScoped);
  return {
    results,
    isCloseMatch,
    totalCount: allEntries.length,
    categoryCounts: getGlossaryCategoryCounts(allEntries),
    needsVerificationCount: allEntries.filter((item) => getGlossaryVerificationStatus(item).needsVerification).length,
    categoryLabels: GLOSSARY_CATEGORY_LABELS,
  };
}

/**
 * Contextual explainer for form field labels and legal jargon.
 *
 * Acceptance Criteria Compliance:
 * "Unknown terms produce a safe fallback rather than an AI-invented legal definition."
 *
 * @param {string} termOrLabel
 * @returns {Object} { found: boolean, entry?: Object, safeFallback?: Object }
 */
export function explainFormField(termOrLabel) {
  if (!termOrLabel || typeof termOrLabel !== 'string' || !termOrLabel.trim()) {
    return {
      found: false,
      term: '',
      safeFallback: {
        title: 'Unknown Field',
        definition: 'No field label or term was provided to explain.',
        disclaimer: 'Civic Help Setu does not invent administrative or legal definitions.',
        canSuggest: false,
      },
    };
  }

  const clean = termOrLabel.trim();
  const matched = getGlossaryEntryById(clean);

  if (matched) {
    return {
      found: true,
      term: clean,
      entry: matched,
    };
  }

  // Check if any known glossary term is a substring or keyword in the label
  const matches = searchCivicGlossary(clean);
  if (matches.length > 0) {
    return {
      found: true,
      term: clean,
      entry: matches[0],
      relatedMatches: matches.slice(1, 4),
    };
  }

  // Safe Fallback: Do NOT invent legal guidance
  return {
    found: false,
    term: clean,
    safeFallback: {
      title: clean,
      definition: `No verified official definition found for "${clean}".`,
      disclaimer:
        'Civic Help Setu provides verified civic guidance and strictly refuses to generate unverified, automated, or AI-invented legal definitions. Please consult the official departmental portal or instructions accompanying this specific form.',
      officialPortal: {
        name: 'National Government Services Portal',
        url: 'https://services.india.gov.in',
      },
      canSuggest: true,
    },
  };
}

function slugifyTerm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Maintainer content workflow: adds or updates a glossary entry in custom storage
 * (and records an audit log entry). Enforces `glossary.write` permission.
 *
 * @param {Object} entryData
 * @param {string} [actorName='SuperAdmin']
 * @param {Storage} [storage]
 * @returns {{ ok: boolean, entry?: Object, error?: string }}
 */
export function saveMaintainerGlossaryEntry(entryData = {}, actorName = 'SuperAdmin', storage) {
  requirePermission('glossary.write');
  const store = resolveStorage(storage);
  if (!store) {
    return { ok: false, error: 'Storage is not accessible to save glossary entries.' };
  }

  const term = sanitizePlainText(entryData.term, { max: 160, multiline: false });
  if (term.length < 2) {
    return { ok: false, error: 'Term name is required (at least 2 characters).' };
  }

  const simpleMeaning = sanitizePlainText(entryData.simpleMeaning, { max: 1000, multiline: false });
  if (simpleMeaning.length < 10) {
    return { ok: false, error: 'Plain-language explanation must be at least 10 characters.' };
  }

  const category = VALID_CATEGORY_KEYS.has(entryData.category)
    ? entryData.category
    : GLOSSARY_CATEGORIES.PROCEDURES;

  const rawSourceUrl = String(entryData.sourceUrl || entryData.reviewedSource?.url || '').trim();
  let safeSourceUrl = '';
  if (rawSourceUrl) {
    safeSourceUrl = safeHttpUrl(rawSourceUrl);
    if (!safeSourceUrl || !safeSourceUrl.startsWith('https://')) {
      return { ok: false, error: 'Official source URL must be a valid https:// link.' };
    }
  }

  const sourceName = sanitizePlainText(entryData.sourceName || entryData.reviewedSource?.name || '', {
    max: 200,
    multiline: false,
  });
  const reviewDate =
    sanitizePlainText(entryData.reviewDate || entryData.reviewedSource?.reviewDate || '', {
      max: 20,
      multiline: false,
    }) || new Date().toISOString().split('T')[0];

  if (!isValidIsoDate(reviewDate)) {
    return { ok: false, error: 'Review date must be in YYYY-MM-DD format.' };
  }

  const requestedStatus =
    entryData.verificationStatus === 'needs-verification' || entryData.needsVerification
      ? 'needs-verification'
      : 'verified';

  if (requestedStatus === 'verified' && (!sourceName || !safeSourceUrl)) {
    return {
      ok: false,
      error: 'Verified entries require both an official source name and an https:// source URL (or mark as needs verification).',
    };
  }

  const abbreviations = Array.isArray(entryData.abbreviations)
    ? entryData.abbreviations.map((a) => sanitizePlainText(a, { max: 40, multiline: false })).filter(Boolean)
    : String(entryData.abbreviationsText || '')
        .split(',')
        .map((a) => sanitizePlainText(a, { max: 40, multiline: false }))
        .filter(Boolean);

  const acronymFullForms = Array.isArray(entryData.acronymFullForms)
    ? entryData.acronymFullForms
        .filter((pair) => pair && pair.acronym && pair.fullForm)
        .map((pair) => ({
          acronym: sanitizePlainText(pair.acronym, { max: 40, multiline: false }),
          fullForm: sanitizePlainText(pair.fullForm, { max: 160, multiline: false }),
        }))
    : [];

  const relatedServiceIds = Array.isArray(entryData.relatedServiceIds)
    ? entryData.relatedServiceIds.map((id) => sanitizePlainText(id, { max: 80, multiline: false })).filter(Boolean)
    : [];

  const exampleEn = sanitizePlainText(entryData.exampleEn || entryData.examples?.en || '', {
    max: 400,
    multiline: false,
  });
  const exampleHi = sanitizePlainText(entryData.exampleHi || entryData.examples?.hi || '', {
    max: 400,
    multiline: false,
  });

  const cleanActor = sanitizePlainText(actorName || 'SuperAdmin', { max: 80, multiline: false });
  const id = sanitizePlainText(entryData.id || slugifyTerm(term), { max: 80, multiline: false });
  if (!id) {
    return { ok: false, error: 'Could not derive a valid entry identifier.' };
  }

  const record = sanitizeTextFields({
    id,
    term,
    category,
    abbreviations,
    acronymFullForms,
    hiTerm: sanitizePlainText(entryData.hiTerm || '', { max: 160, multiline: false }),
    bnTerm: sanitizePlainText(entryData.bnTerm || '', { max: 160, multiline: false }),
    taTerm: sanitizePlainText(entryData.taTerm || '', { max: 160, multiline: false }),
    simpleMeaning,
    simpleMeaningHi: sanitizePlainText(entryData.simpleMeaningHi || '', { max: 1000, multiline: false }),
    simpleMeaningBn: sanitizePlainText(entryData.simpleMeaningBn || '', { max: 1000, multiline: false }),
    simpleMeaningTa: sanitizePlainText(entryData.simpleMeaningTa || '', { max: 1000, multiline: false }),
    context: sanitizePlainText(entryData.context || '', { max: 500, multiline: false }),
    examples: {
      ...(exampleEn ? { en: exampleEn } : {}),
      ...(exampleHi ? { hi: exampleHi } : {}),
    },
    reviewedSource: {
      name: sourceName || 'Pending official source confirmation',
      url: safeSourceUrl,
      reviewDate,
      reviewedBy: sanitizePlainText(entryData.reviewedBy || cleanActor, { max: 80, multiline: false }),
    },
    verificationStatus: requestedStatus,
    needsVerification: requestedStatus === 'needs-verification',
    verificationReason:
      requestedStatus === 'needs-verification'
        ? sanitizePlainText(
            entryData.verificationReason || 'Pending maintainer verification against an official departmental source.',
            { max: 300, multiline: false }
          )
        : '',
    relatedServiceIds,
    updatedAt: new Date().toISOString(),
  });

  try {
    const raw = store.getItem(CUSTOM_GLOSSARY_STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing : [];
    const isEdit = list.some((item) => item.id === id) || CIVIC_GLOSSARY.some((item) => item.id === id);
    const updated = list.some((item) => item.id === id)
      ? list.map((item) => (item.id === id ? { ...item, ...record } : item))
      : [record, ...list];

    store.setItem(CUSTOM_GLOSSARY_STORAGE_KEY, JSON.stringify(updated));

    try {
      addAuditLog({
        action: isEdit ? 'GLOSSARY_ENTRY_UPDATED' : 'GLOSSARY_ENTRY_CREATED',
        actor: cleanActor,
        target: record.term,
        details: `Maintainer saved glossary entry "${record.term}" (${record.verificationStatus}) in category "${record.category}".`,
      });
    } catch {
      // Audit log may require audit.write or browser storage in minimal test harnesses
    }

    return { ok: true, entry: record, isEdit };
  } catch {
    return { ok: false, error: 'Failed to save glossary entry due to storage error.' };
  }
}

/**
 * Submits a user suggestion/correction for an administrative definition.
 *
 * Acceptance Criteria Compliance:
 * "Users can suggest a correction without directly editing published definitions."
 *
 * @param {Object} payload - { term, termId, suggestedDefinition, rationale, userContact }
 * @param {Storage} [storage=localStorage]
 * @returns {Object} Result { ok: boolean, error?: string, suggestionId?: string }
 */
export function submitGlossarySuggestion(
  payload = {},
  storage
) {
  const store = resolveStorage(storage);
  if (!store) {
    return { ok: false, error: 'Storage is not accessible to record suggestion.' };
  }

  const { term, termId, suggestedDefinition, rationale, userContact } = payload;

  const cleanTerm = (term || termId || '').trim();
  if (!cleanTerm) {
    return { ok: false, error: 'Term or field name is required.' };
  }

  const cleanDef = (suggestedDefinition || '').trim();
  if (cleanDef.length < 10) {
    return { ok: false, error: 'Suggested plain-language definition must be at least 10 characters.' };
  }

  const cleanRationale = (rationale || '').trim();
  if (cleanRationale.length < 5) {
    return { ok: false, error: 'Please provide a brief reason or source reference for this suggestion.' };
  }

  try {
    const existingRaw = store.getItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY);
    const suggestions = existingRaw ? JSON.parse(existingRaw) : [];

    const newSuggestion = sanitizeTextFields({
      id: `SUGG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      term: cleanTerm,
      termId: termId || null,
      suggestedDefinition: cleanDef,
      rationale: cleanRationale,
      userContact: userContact ? userContact.trim() : null,
      status: 'pending_editorial_review',
      createdAt: new Date().toISOString(),
    });

    suggestions.unshift(newSuggestion);
    store.setItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY, JSON.stringify(suggestions));

    return {
      ok: true,
      suggestionId: newSuggestion.id,
      message: 'Thank you! Your suggested clarification has been submitted for verified editorial review.',
    };
  } catch {
    return { ok: false, error: 'Failed to record suggestion due to storage error.' };
  }
}

/**
 * Maintainer workflow: approves a pending user suggestion and publishes it to the glossary
 * (defaulting to `needs-verification` unless an HTTPS official source is confirmed).
 */
export function approveGlossarySuggestion(suggestionId, overrides = {}, actorName = 'SuperAdmin', storage) {
  requirePermission('glossary.write');
  const store = resolveStorage(storage);
  if (!store) return { ok: false, error: 'Storage is not accessible.' };

  const suggestions = getGlossarySuggestions(store);
  const target = suggestions.find((item) => item.id === suggestionId);
  if (!target) {
    return { ok: false, error: 'Glossary suggestion not found.' };
  }

  const sourceUrlCandidate = safeHttpUrl(overrides.sourceUrl || target.rationale || '');
  const hasHttpsSource = Boolean(sourceUrlCandidate && sourceUrlCandidate.startsWith('https://'));
  const verificationStatus = overrides.verificationStatus || (hasHttpsSource && overrides.sourceName ? 'verified' : 'needs-verification');

  const saveResult = saveMaintainerGlossaryEntry(
    {
      id: overrides.id || target.termId || slugifyTerm(target.term),
      term: overrides.term || target.term,
      category: overrides.category || GLOSSARY_CATEGORIES.PROCEDURES,
      simpleMeaning: overrides.simpleMeaning || target.suggestedDefinition,
      abbreviationsText: overrides.abbreviationsText || '',
      acronymFullForms: overrides.acronymFullForms || [],
      exampleEn: overrides.exampleEn || '',
      context: overrides.context || '',
      relatedServiceIds: overrides.relatedServiceIds || [],
      sourceName: overrides.sourceName || (hasHttpsSource ? 'Reviewer-confirmed portal' : 'Community suggestion (pending official source check)'),
      sourceUrl: hasHttpsSource ? sourceUrlCandidate : '',
      verificationStatus,
      verificationReason:
        verificationStatus === 'needs-verification'
          ? overrides.verificationReason || 'Approved from contributor suggestion; awaiting primary official source URL verification.'
          : '',
    },
    actorName,
    store
  );

  if (!saveResult.ok) return saveResult;

  const updatedSuggestions = suggestions.map((item) =>
    item.id === suggestionId
      ? {
          ...item,
          status: 'approved',
          reviewedBy: actorName,
          reviewedAt: new Date().toISOString(),
          publishedEntryId: saveResult.entry.id,
        }
      : item
  );
  store.setItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY, JSON.stringify(updatedSuggestions));
  return { ok: true, entry: saveResult.entry };
}

/**
 * Maintainer workflow: dismisses a pending glossary suggestion.
 */
export function dismissGlossarySuggestion(suggestionId, actorName = 'SuperAdmin', storage) {
  requirePermission('glossary.write');
  const store = resolveStorage(storage);
  if (!store) return { ok: false, error: 'Storage is not accessible.' };

  const suggestions = getGlossarySuggestions(store);
  if (!suggestions.some((item) => item.id === suggestionId)) {
    return { ok: false, error: 'Glossary suggestion not found.' };
  }
  const updated = suggestions.map((item) =>
    item.id === suggestionId
      ? { ...item, status: 'dismissed', reviewedBy: actorName, reviewedAt: new Date().toISOString() }
      : item
  );
  store.setItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY, JSON.stringify(updated));
  return { ok: true };
}

/**
 * Reads all stored user suggestions.
 * @param {Storage} [storage=localStorage]
 * @returns {Array}
 */
export function getGlossarySuggestions(storage) {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Clears stored user suggestions.
 * @param {Storage} [storage=localStorage]
 * @returns {boolean}
 */
export function clearGlossarySuggestions(storage) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(GLOSSARY_SUGGESTIONS_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export { getAcronymFullForms };
