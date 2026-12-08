import crypto from 'node:crypto';

export class ServiceInformationChangeHistoryService {
  constructor() {
    this.serviceHistory = new Map();
  }

  recordChange(serviceId, changeEntry = {}) {
    const {
      changedField,
      previousValue,
      newValue,
      officialCircularReference,
      authorName = 'Editorial Team',
      changeReason = 'Annual Fee Revision'
    } = changeEntry;

    if (!serviceId || !changedField) {
      throw new Error('serviceId and changedField are required.');
    }

    if (!officialCircularReference) {
      throw new Error('officialCircularReference is mandatory for civic record provenance.');
    }

    const revisionId = `REV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const timestamp = new Date().toISOString();

    const record = {
      revisionId,
      serviceId,
      changedField,
      previousValue,
      newValue,
      officialCircularReference,
      authorName,
      changeReason,
      timestamp
    };

    if (!this.serviceHistory.has(serviceId)) {
      this.serviceHistory.set(serviceId, []);
    }

    this.serviceHistory.get(serviceId).push(record);
    return record;
  }

  getServiceHistory(serviceId) {
    const history = this.serviceHistory.get(serviceId) || [];
    // Sort descending by timestamp
    return [...history].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
}
