/**
 * Civic Service Change Notification Diff Engine (#1893)
 *
 * Computes structured field-level diffs between two versions of a civic
 * service record (fees, documents, deadlines, official URLs) and generates
 * human-readable change notifications.
 */

export function computeServiceRecordDiff(previousRecord = {}, nextRecord = {}) {
  const trackedFields = ['title', 'feeAmount', 'officialUrl', 'deadline', 'requiredDocuments'];
  const changes = [];

  for (const field of trackedFields) {
    const prevVal = previousRecord[field];
    const nextVal = nextRecord[field];
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      changes.push({
        field,
        previousValue: prevVal ?? null,
        newValue: nextVal ?? null,
      });
    }
  }

  return {
    serviceId: nextRecord.id || previousRecord.id || 'unknown',
    hasChanges: changes.length > 0,
    changeCount: changes.length,
    changes,
    detectedAt: new Date().toISOString(),
  };
}
