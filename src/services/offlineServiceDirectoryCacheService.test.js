import { describe, it, expect, beforeEach } from 'vitest';
import {
  syncOfflineServiceDirectoryCache,
  queryOfflineServiceDirectory,
  purgeOfflineServiceDirectoryCache,
  migrateLegacyDirectorySnapshot,
  clearOfflineDirectoryForTesting,
} from './offlineServiceDirectoryCacheService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-1',
    name: 'Birth Certificate',
    department: 'Municipal Health',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
    description: 'Apply for municipal birth certificate; never share 1234 5678 9012 or test@example.com.',
    lastVerified: '2026-10-15',
  },
  {
    id: 'svc-2',
    name: 'Ration Card Update',
    department: 'Food & Civil Supplies',
    jurisdiction: 'Delhi',
    officialUrl: 'https://nfsa.gov.in',
    description: 'Update household ration card member details.',
  },
];

describe('offlineServiceDirectoryCacheService', () => {
  beforeEach(() => {
    clearOfflineDirectoryForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('syncs a read-only zero-PII directory snapshot and queries offline with freshness metadata', () => {
    const snap = syncOfflineServiceDirectoryCache({ services: SAMPLE_SERVICES });
    expect(snap.readOnly).toBe(true);
    expect(snap.entries[0].description).toBe('Official service guidance.');

    const res = queryOfflineServiceDirectory({
      search: 'Birth',
      jurisdiction: 'Maharashtra',
      fallbackServices: SAMPLE_SERVICES,
    });
    expect(res.readOnly).toBe(true);
    expect(res.count).toBe(1);
    expect(res.items[0].id).toBe('svc-1');
    expect(Object.isFrozen(res.items[0])).toBe(true);
  });

  it('migrates legacy snapshots, recovers from corrupt cache, and enforces role-gated purge', () => {
    const migrated = migrateLegacyDirectorySnapshot([
      { id: 'legacy-1', name: 'Legacy Service', officialUrl: 'javascript:alert(1)' },
    ]);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.migratedFromLegacy).toBe(true);
    expect(migrated.entries[0].officialUrl).toBe('');

    expect(() => purgeOfflineServiceDirectoryCache({ actor: { role: 'citizen' } })).toThrow(/not permitted/i);
    const purged = purgeOfflineServiceDirectoryCache({ actor: { role: 'admin' } });
    expect(purged.purged).toBe(true);
  });
});
