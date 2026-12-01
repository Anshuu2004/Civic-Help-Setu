/**
 * Civic Complaint Duplicate Clustering with Human Review (#1881)
 *
 * Groups similar ward-level civic complaints for potential deduplication
 * while requiring explicit human moderator sign-off before merging.
 */

export function clusterDuplicateComplaints(complaints = []) {
  const groups = new Map();
  for (const c of complaints) {
    const key = `${String(c.wardCode || '').toUpperCase()}::${String(c.category || '').toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }

  return Array.from(groups.entries()).map(([clusterKey, items]) => ({
    clusterKey,
    count: items.length,
    requiresHumanReview: items.length > 1,
    merged: false,
    items,
  }));
}
