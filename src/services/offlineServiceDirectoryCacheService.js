/**
 * Offline-Friendly Read-Only Service Directory Cache (#1563)
 *
 * Maintains a versioned, zero-PII, read-only offline snapshot of the public
 * Civic Help Setu service directory with backward-compatible migration,
 * corrupt-cache recovery, and role-gated administrative purge/sync controls.
 */

import { getAllServices } from './serviceCatalog.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const DIRECTORY_CACHE_KEY = 'civicbridge_offline_directory_cache_v1';
export const DIRECTORY_CACHE_SCHEMA_VERSION = 1;
export const DEFAULT_CACHE_TTL_HOURS = 72;
export const ALLOWED_CACHE_ADMIN_ROLES = Object.freeze(['admin', 'maintainer']);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;

let inMemorySnapshot = null;

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text);
}

function toSafeString(val, fallback = '') {
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) return val.filter((v) => typeof v === 'string').join(', ') || fallback;
  return fallback;
}

export function sanitizeDirectoryEntry(svc) {
  if (!svc || typeof svc !== 'object' || !svc.id) return null;
  const name = toSafeString(svc.name) || toSafeString(svc.title) || String(svc.id);
  const description = toSafeString(svc.description);
  const officialUrl = safeHttpUrl(
    toSafeString(svc.officialUrl) || toSafeString(svc.applyUrl) || toSafeString(svc.sourceUrl)
  );

  return Object.freeze({
    id: String(svc.id),
    name: hasForbiddenPII(name) ? '[REDACTED]' : name,
    department: toSafeString(svc.department, 'Public Authority'),
    jurisdiction: toSafeString(svc.jurisdiction) || toSafeString(svc.state) || 'National',
    category: toSafeString(svc.category, 'General Civic Service'),
    description: hasForbiddenPII(description) ? 'Official service guidance.' : description,
    officialUrl: officialUrl || '',
    lastVerified: toSafeString(svc.lastVerified) || null,
    fees: toSafeString(svc.fees) || null,
    timeline: toSafeString(svc.timeline) || null,
    documents: Object.freeze(
      Array.isArray(svc.documents)
        ? svc.documents.filter((d) => typeof d === 'string' && !hasForbiddenPII(d)).slice(0, 10)
        : []
    ),
    readOnly: true,
  });
}

export function authorizeCacheAdmin(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for cache administration.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_CACHE_ADMIN_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to administer the offline directory cache.`,
    };
  }
  return { authorized: true, role };
}

export function migrateLegacyDirectorySnapshot(rawData) {
  if (!rawData) return null;
  if (Array.isArray(rawData)) {
    const entries = rawData.map(sanitizeDirectoryEntry).filter(Boolean);
    return Object.freeze({
      schemaVersion: DIRECTORY_CACHE_SCHEMA_VERSION,
      readOnly: true,
      cachedAt: new Date().toISOString(),
      migratedFromLegacy: true,
      entries: Object.freeze(entries),
    });
  }
  if (typeof rawData === 'object' && Array.isArray(rawData.entries)) {
    const entries = rawData.entries.map(sanitizeDirectoryEntry).filter(Boolean);
    return Object.freeze({
      schemaVersion: DIRECTORY_CACHE_SCHEMA_VERSION,
      readOnly: true,
      cachedAt: typeof rawData.cachedAt === 'string' ? rawData.cachedAt : new Date().toISOString(),
      migratedFromLegacy: Number(rawData.schemaVersion || 0) < DIRECTORY_CACHE_SCHEMA_VERSION,
      entries: Object.freeze(entries),
    });
  }
  return null;
}

export function getOfflineDirectorySnapshot({ fallbackServices = null } = {}) {
  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(DIRECTORY_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const migrated = migrateLegacyDirectorySnapshot(parsed);
        if (migrated && migrated.entries.length > 0) {
          inMemorySnapshot = migrated;
          return migrated;
        }
      }
    } catch {
      // Corrupt cache: fall through to safe recovery
    }
  }

  if (inMemorySnapshot && inMemorySnapshot.entries.length > 0) {
    return inMemorySnapshot;
  }

  // Safe recovery from built-in / active catalog
  const source = Array.isArray(fallbackServices) ? fallbackServices : getAllServices();
  const entries = source.map(sanitizeDirectoryEntry).filter(Boolean);
  const recovered = Object.freeze({
    schemaVersion: DIRECTORY_CACHE_SCHEMA_VERSION,
    readOnly: true,
    cachedAt: new Date().toISOString(),
    recoveredFromCatalog: true,
    entries: Object.freeze(entries),
  });
  inMemorySnapshot = recovered;
  return recovered;
}

export function syncOfflineServiceDirectoryCache({
  services = null,
  actor = null,
  requireAdmin = false,
} = {}) {
  if (requireAdmin) {
    const auth = authorizeCacheAdmin(actor);
    if (!auth.authorized) {
      const err = new Error(auth.error);
      err.status = auth.status;
      throw err;
    }
  }

  const rawList = Array.isArray(services) ? services : getAllServices();
  const entries = rawList.map(sanitizeDirectoryEntry).filter(Boolean);
  const snapshot = Object.freeze({
    schemaVersion: DIRECTORY_CACHE_SCHEMA_VERSION,
    readOnly: true,
    cachedAt: new Date().toISOString(),
    entryCount: entries.length,
    entries: Object.freeze(entries),
  });

  inMemorySnapshot = snapshot;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(DIRECTORY_CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // Fallback to in-memory snapshot if quota exceeded
    }
  }
  return snapshot;
}

export function purgeOfflineServiceDirectoryCache({ actor = null } = {}) {
  const auth = authorizeCacheAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  inMemorySnapshot = null;
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(DIRECTORY_CACHE_KEY);
    } catch {
      // ignore
    }
  }
  return { purged: true, actorRole: auth.role };
}

export function queryOfflineServiceDirectory({
  search = '',
  jurisdiction = 'all',
  category = 'all',
  ttlHours = DEFAULT_CACHE_TTL_HOURS,
  nowMs = Date.now(),
  fallbackServices = null,
} = {}) {
  const snapshot = getOfflineDirectorySnapshot({ fallbackServices });
  const q = String(search || '').trim().toLowerCase();
  const jur = String(jurisdiction || 'all').trim().toLowerCase();
  const cat = String(category || 'all').trim().toLowerCase();

  const cachedMs = Date.parse(snapshot.cachedAt);
  const ageHours = Number.isNaN(cachedMs) ? 0 : Math.max(0, Math.round((nowMs - cachedMs) / 3_600_000));
  const isStale = ageHours > Number(ttlHours || DEFAULT_CACHE_TTL_HOURS);

  const items = snapshot.entries.filter((entry) => {
    if (jur !== 'all' && entry.jurisdiction.toLowerCase() !== jur) return false;
    if (cat !== 'all' && entry.category.toLowerCase() !== cat) return false;
    if (q) {
      const hay = `${entry.id} ${entry.name} ${entry.department} ${entry.jurisdiction} ${entry.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return Object.freeze({
    readOnly: true,
    schemaVersion: snapshot.schemaVersion,
    cachedAt: snapshot.cachedAt,
    ageHours,
    isStale,
    totalCached: snapshot.entries.length,
    count: items.length,
    items: Object.freeze(items),
  });
}

export function clearOfflineDirectoryForTesting() {
  inMemorySnapshot = null;
}
