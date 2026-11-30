import crypto from 'node:crypto';

export class ServiceChangeHistoryDiffViewerService {
  constructor() {
    this.diffAuditRecords = new Map();
  }

  computeRevisionDiff(serviceId, baselineSnapshot = {}, updatedSnapshot = {}, changeContext = {}) {
    if (!serviceId) throw new Error('serviceId is required.');

    const { author = 'Admin', gazetteCitation = 'Official Gazette 2026' } = changeContext;
    const diffId = `DIFF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const fieldChanges = [];

    const allKeys = new Set([...Object.keys(baselineSnapshot), ...Object.keys(updatedSnapshot)]);

    for (const key of allKeys) {
      const oldVal = baselineSnapshot[key];
      const newVal = updatedSnapshot[key];

      if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        fieldChanges.push({
          field: key,
          oldValue: oldVal ?? null,
          newValue: newVal ?? null,
          changeType: oldVal === undefined ? 'ADDED' : (newVal === undefined ? 'REMOVED' : 'MODIFIED')
        });
      }
    }

    const diffRecord = {
      diffId,
      serviceId,
      author,
      gazetteCitation,
      changesCount: fieldChanges.length,
      fieldChanges,
      hasBreakingChanges: fieldChanges.some(c => c.field === 'statutoryFee' || c.field === 'requiredDocuments'),
      timestamp: new Date().toISOString()
    };

    this.diffAuditRecords.set(diffId, diffRecord);
    return diffRecord;
  }

  getDiff(diffId) {
    return this.diffAuditRecords.get(diffId) || null;
  }
}
