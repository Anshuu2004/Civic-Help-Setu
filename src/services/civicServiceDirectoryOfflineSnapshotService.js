/**
 * Civic Service Directory Offline Snapshot Service (#1906)
 *
 * Generates, verifies, and restores deterministic offline-first snapshots of the
 * public civic service directory for low-connectivity kiosks, rural facilitation
 * centers, and disaster-resilient citizen access.
 *
 * Strictly privacy-by-default: snapshots contain only public service metadata,
 * official portal URLs, and verified timestamps — zero citizen PII.
 */

export const SNAPSHOT_SCHEMA_VERSION = '2.0.0';

export const SNAPSHOT_STATUS = Object.freeze({
  FRESH: 'FRESH',
  STALE: 'STALE',
  EXPIRED: 'EXPIRED',
  CORRUPTED: 'CORRUPTED',
});

export const DEFAULT_MAX_AGE_DAYS = 14;
export const DEFAULT_EXPIRY_DAYS = 45;

/**
 * Computes a deterministic FNV-1a style checksum for snapshot integrity verification.
 */
export function computeSnapshotChecksum(payload) {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  let hash = 0x811c9dc5;
  for (let i = 0; i < serialized.length; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Strips any accidental non-public or personal fields from service records before snapshotting.
 */
export function sanitizeServiceForSnapshot(service) {
  if (!service || typeof service !== 'object') {
    throw new Error('Invalid service record provided for offline snapshot.');
  }

  return {
    id: String(service.id || '').trim(),
    title: String(service.title || '').trim(),
    department: String(service.department || 'General Civic Department').trim(),
    jurisdiction: String(service.jurisdiction || 'National').trim(),
    category: String(service.category || 'Citizen Services').trim(),
    officialUrl: String(service.officialUrl || '').trim(),
    helpline: String(service.helpline || '').trim(),
    requiredDocuments: Array.isArray(service.requiredDocuments)
      ? service.requiredDocuments.map((d) => String(d).trim()).filter(Boolean)
      : [],
    lastVerifiedAt: service.lastVerifiedAt || new Date().toISOString().split('T')[0],
  };
}

/**
 * Builds a signed, checksummed offline snapshot bundle from an array of civic services.
 */
export function createOfflineDirectorySnapshot(services = [], options = {}) {
  if (!Array.isArray(services) || services.length === 0) {
    throw new Error('At least one civic service record is required to build an offline snapshot.');
  }

  const sanitizedServices = services.map(sanitizeServiceForSnapshot);
  const generatedAt = options.generatedAt || new Date().toISOString();
  const jurisdictionScope = options.jurisdictionScope || 'ALL';

  const body = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotId: `SNAP-${Date.now().toString(36).toUpperCase()}`,
    generatedAt,
    jurisdictionScope,
    totalRecords: sanitizedServices.length,
    services: sanitizedServices,
  };

  const checksum = computeSnapshotChecksum(body);

  return {
    ...body,
    checksum,
  };
}

/**
 * Evaluates the freshness and integrity of an offline snapshot.
 */
export function verifyOfflineSnapshot(snapshot, referenceDate = new Date()) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.services)) {
    return {
      isValid: false,
      status: SNAPSHOT_STATUS.CORRUPTED,
      reason: 'Snapshot structure is missing required service records.',
    };
  }

  const { checksum, ...body } = snapshot;
  const expectedChecksum = computeSnapshotChecksum(body);

  if (!checksum || checksum !== expectedChecksum) {
    return {
      isValid: false,
      status: SNAPSHOT_STATUS.CORRUPTED,
      reason: 'Snapshot checksum mismatch; bundle may be tampered or truncated.',
    };
  }

  const generatedMs = Date.parse(snapshot.generatedAt);
  if (Number.isNaN(generatedMs)) {
    return {
      isValid: false,
      status: SNAPSHOT_STATUS.CORRUPTED,
      reason: 'Invalid generatedAt timestamp in snapshot.',
    };
  }

  const ageDays = Math.floor((referenceDate.getTime() - generatedMs) / (1000 * 60 * 60 * 24));

  if (ageDays > DEFAULT_EXPIRY_DAYS) {
    return {
      isValid: false,
      status: SNAPSHOT_STATUS.EXPIRED,
      ageDays,
      reason: `Snapshot is ${ageDays} days old, exceeding the ${DEFAULT_EXPIRY_DAYS}-day expiry limit.`,
    };
  }

  if (ageDays > DEFAULT_MAX_AGE_DAYS) {
    return {
      isValid: true,
      status: SNAPSHOT_STATUS.STALE,
      ageDays,
      reason: `Snapshot is ${ageDays} days old; usable offline but refresh is recommended.`,
    };
  }

  return {
    isValid: true,
    status: SNAPSHOT_STATUS.FRESH,
    ageDays: Math.max(0, ageDays),
    reason: 'Snapshot integrity and freshness verified.',
  };
}

/**
 * Queries an offline snapshot locally by keyword, jurisdiction, or category.
 */
export function queryOfflineSnapshot(snapshot, filters = {}) {
  const verification = verifyOfflineSnapshot(snapshot, filters.referenceDate);
  if (!verification.isValid) {
    throw new Error(`Cannot query invalid snapshot (${verification.status}): ${verification.reason}`);
  }

  const keyword = (filters.keyword || '').trim().toLowerCase();
  const jurisdiction = (filters.jurisdiction || '').trim().toLowerCase();
  const category = (filters.category || '').trim().toLowerCase();

  const matches = snapshot.services.filter((svc) => {
    if (jurisdiction && svc.jurisdiction.toLowerCase() !== jurisdiction) return false;
    if (category && svc.category.toLowerCase() !== category) return false;
    if (keyword) {
      const haystack = `${svc.title} ${svc.department} ${svc.category}`.toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });

  return {
    snapshotId: snapshot.snapshotId,
    status: verification.status,
    ageDays: verification.ageDays,
    totalMatches: matches.length,
    results: matches,
  };
}
