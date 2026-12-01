import { describe, it, expect } from 'vitest';
import { AUTHORITY_PRIORITY, resolveEmergencySourceConflict } from './emergencySourceConflictResolverService';

describe('Emergency Information Source Conflict Resolver (#1888)', () => {
  it('prioritizes NDMA_NATIONAL over community reports even if community is newer', () => {
    const res = resolveEmergencySourceConflict([
      { id: 'c1', authorityTier: 'COMMUNITY_REPORT', publishedAt: '2026-03-15T12:00:00Z', message: 'Rumor' },
      { id: 'n1', authorityTier: 'NDMA_NATIONAL', publishedAt: '2026-03-15T10:00:00Z', message: 'Official NDMA' },
    ]);
    expect(res.selectedAdvisory.id).toBe('n1');
    expect(res.conflictDetected).toBe(true);
    expect(res.supersededCount).toBe(1);
    expect(AUTHORITY_PRIORITY.NDMA_NATIONAL).toBeGreaterThan(AUTHORITY_PRIORITY.COMMUNITY_REPORT);
  });

  it('breaks ties within the same authority tier by most recent publishedAt', () => {
    const res = resolveEmergencySourceConflict([
      { id: 's1', authorityTier: 'SDMA_STATE', publishedAt: '2026-03-15T09:00:00Z' },
      { id: 's2', authorityTier: 'SDMA_STATE', publishedAt: '2026-03-15T11:00:00Z' },
    ]);
    expect(res.selectedAdvisory.id).toBe('s2');
  });
});
