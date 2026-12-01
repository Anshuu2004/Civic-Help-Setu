/**
 * Jurisdiction-Aware Service Search & Filtering (#1547)
 *
 * Extends src/data/jurisdictions.js and serviceCatalog.js to provide
 * transparent, jurisdiction-aware search and filtering while preserving
 * the invariant that missing jurisdiction metadata is "unknown" (never "national").
 */

import {
  JURISDICTION_LEVELS,
  JURISDICTION_LEVEL_LABELS,
  INDIAN_STATES_AND_UTS,
} from '../data/jurisdictions.js';
import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const JURISDICTION_PREF_KEY = 'civicbridge_jurisdiction_pref_v1';
export const JURISDICTION_AUDIT_KEY = 'civicbridge_jurisdiction_audit_v1';
export const ALLOWED_JURISDICTION_ROLES = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemoryOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

export function normalizeServiceJurisdiction(svc) {
  if (!svc || typeof svc !== 'object') {
    return { level: 'unknown', state: null, district: null, label: 'Unknown jurisdiction' };
  }

  const rawJur = svc.jurisdiction;
  if (rawJur && typeof rawJur === 'object' && !Array.isArray(rawJur)) {
    const level = JURISDICTION_LEVELS.includes(rawJur.level) ? rawJur.level : 'unknown';
    const state = typeof rawJur.state === 'string' && rawJur.state.trim() ? rawJur.state.trim() : null;
    const district = typeof rawJur.district === 'string' && rawJur.district.trim() ? rawJur.district.trim() : null;
    return {
      level,
      state,
      district,
      label: state ? `${JURISDICTION_LEVEL_LABELS[level] || level}: ${state}` : JURISDICTION_LEVEL_LABELS[level] || 'Unknown jurisdiction',
    };
  }

  const rawText = typeof rawJur === 'string'
    ? rawJur.trim()
    : typeof svc.state === 'string'
      ? svc.state.trim()
      : '';

  if (!rawText) {
    return { level: 'unknown', state: null, district: null, label: 'Unknown jurisdiction' };
  }
  if (rawText.toLowerCase() === 'national' || rawText.toLowerCase() === 'all india') {
    return { level: 'national', state: null, district: null, label: 'National' };
  }
  return {
    level: 'state',
    state: rawText,
    district: null,
    label: `State / UT: ${rawText}`,
  };
}

export function authorizeJurisdictionAdmin(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required to update jurisdiction metadata.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_JURISDICTION_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to update jurisdiction metadata.`,
    };
  }
  return { authorized: true, role };
}

export function saveUserJurisdictionPreference({ state = '', level = 'all' } = {}) {
  const cleanState = typeof state === 'string' ? state.trim() : '';
  if (hasForbiddenPII(cleanState)) {
    throw new Error('Jurisdiction preference must not contain personal data.');
  }
  const pref = { state: cleanState, level: String(level || 'all') };
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(JURISDICTION_PREF_KEY, JSON.stringify(pref));
    } catch {
      // ignore
    }
  }
  return pref;
}

export function getUserJurisdictionPreference() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(JURISDICTION_PREF_KEY) || 'null');
      if (parsed && typeof parsed === 'object') {
        return { state: String(parsed.state || ''), level: String(parsed.level || 'all') };
      }
    } catch {
      // ignore
    }
  }
  return { state: '', level: 'all' };
}

export function updateServiceJurisdictionOverride({
  serviceId,
  level,
  state = null,
  actor = null,
  services = null,
} = {}) {
  const auth = authorizeJurisdictionAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  if (!serviceId || typeof serviceId !== 'string') {
    const err = new Error('A valid serviceId is required.');
    err.status = 400;
    throw err;
  }
  if (!JURISDICTION_LEVELS.includes(level)) {
    const err = new Error(`Invalid jurisdiction level "${level}".`);
    err.status = 400;
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const target = catalog.find((s) => s.id === serviceId);
  if (!target) {
    const err = new Error(`Service "${serviceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const nextJur = { level, state: state ? String(state).trim() : null };
  inMemoryOverrides.set(serviceId, nextJur);
  inMemoryAuditLog = [
    {
      serviceId,
      newJurisdiction: nextJur,
      actorRole: auth.role,
      timestamp: new Date().toISOString(),
    },
    ...inMemoryAuditLog,
  ].slice(0, 100);

  return { serviceId, jurisdiction: nextJur };
}

export function searchServicesByJurisdiction({
  query = '',
  level = 'all',
  state = '',
  includeNational = true,
  includeUnknown = false,
  services = null,
} = {}) {
  const cleanQuery = typeof query === 'string' ? query.trim() : '';
  if (hasForbiddenPII(cleanQuery)) {
    const err = new Error('Search query must not contain personal data (email, phone, or 12-digit ID).');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const allowedLevels = ['all', ...JURISDICTION_LEVELS, 'unknown'];
  if (!allowedLevels.includes(level)) {
    const err = new Error(`Invalid jurisdiction level "${level}".`);
    err.status = 400;
    throw err;
  }

  const catalog = Array.isArray(services) ? services : getAllServices();
  const q = cleanQuery.toLowerCase();
  const targetState = String(state || '').trim().toLowerCase();

  const results = [];
  for (const svc of catalog) {
    if (!svc || !svc.id) continue;
    const override = inMemoryOverrides.get(svc.id);
    const effective = override ? { ...svc, jurisdiction: override } : svc;
    const jur = normalizeServiceJurisdiction(effective);

    if (jur.level === 'unknown' && !includeUnknown && level !== 'unknown') continue;
    if (level !== 'all' && jur.level !== level) continue;

    let rank = 2;
    let matchReason = jur.label;

    if (targetState) {
      const stateMatch = jur.state && jur.state.toLowerCase() === targetState;
      const isNationalFallback = jur.level === 'national' && includeNational;
      const isUnknownIncluded = jur.level === 'unknown' && includeUnknown;
      if (!stateMatch && !isNationalFallback && !isUnknownIncluded) continue;

      if (stateMatch) {
        rank = 0;
        matchReason = `Exact state match (${jur.state})`;
      } else if (isNationalFallback) {
        rank = 1;
        matchReason = 'National service applicable across states';
      } else {
        rank = 3;
        matchReason = 'Jurisdiction unverified (unknown)';
      }
    }

    if (q) {
      const hay = [
        effective.id,
        effective.name,
        effective.title,
        effective.department,
        effective.description,
        jur.label,
      ]
        .filter((v) => typeof v === 'string')
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }

    results.push({
      id: effective.id,
      name: effective.name || effective.title || effective.id,
      department: typeof effective.department === 'string' ? effective.department : 'Public Authority',
      description: typeof effective.description === 'string' ? effective.description : '',
      officialUrl: safeHttpUrl(effective.officialUrl || effective.applyUrl || effective.sourceUrl || '') || '',
      lastVerified: effective.lastVerified || null,
      jurisdiction: jur,
      matchReason,
      rank,
    });
  }

  results.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));

  return {
    availableStates: INDIAN_STATES_AND_UTS,
    availableLevels: JURISDICTION_LEVELS,
    count: results.length,
    results,
  };
}

export function clearJurisdictionSearchForTesting() {
  inMemoryOverrides = new Map();
  inMemoryAuditLog = [];
}
