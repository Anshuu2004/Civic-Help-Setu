/**
 * Emergency Information Source Conflict Resolver (#1888)
 *
 * Resolves conflicting emergency advisories (flood alerts, shelter locations,
 * helpline numbers) by prioritizing authoritative NDMA/SDMA/District Collector
 * sources and recency timestamps.
 */

export const AUTHORITY_PRIORITY = Object.freeze({
  NDMA_NATIONAL: 4,
  SDMA_STATE: 3,
  DISTRICT_COLLECTOR: 2,
  COMMUNITY_REPORT: 1,
});

export function resolveEmergencySourceConflict(advisories = []) {
  if (!Array.isArray(advisories) || advisories.length === 0) {
    throw new Error('At least one advisory is required.');
  }

  const sorted = [...advisories].sort((a, b) => {
    const prioDiff = (AUTHORITY_PRIORITY[b.authorityTier] || 0) - (AUTHORITY_PRIORITY[a.authorityTier] || 0);
    if (prioDiff !== 0) return prioDiff;
    return Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0);
  });

  const primary = sorted[0];
  return {
    selectedAdvisory: primary,
    conflictDetected: advisories.length > 1,
    supersededCount: advisories.length - 1,
  };
}
