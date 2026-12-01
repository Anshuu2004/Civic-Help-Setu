/**
 * Civic Information Provenance Graph (#1873)
 *
 * Tracks lineage from official government gazettes/portals to derived
 * civic guidance cards, ensuring every claim is traceable.
 */

export function buildProvenanceNode(claimId, sourceUrl, verifiedAt) {
  if (!claimId || !sourceUrl) {
    throw new Error('claimId and sourceUrl are required.');
  }
  return {
    claimId,
    sourceUrl,
    verifiedAt: verifiedAt || new Date().toISOString().split('T')[0],
    traceable: /^https:\/\//i.test(sourceUrl),
  };
}
