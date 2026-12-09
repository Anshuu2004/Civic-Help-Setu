/**
 * api/_lib/officeServiceHoursStore.js
 *
 * In-memory store for the office service hours calendar (#2843). It resets when the
 * serverless instance restarts; a persistent adapter can implement the same methods.
 */

import {
  createSampleOfficeHoursState,
  migrateOfficeHoursState,
} from '../../src/services/officeServiceHoursService.js';

const MAX_AUDIT_LOG = 200;

export class InMemoryOfficeHoursStore {
  constructor(initialState = createSampleOfficeHoursState()) {
    this.state = migrateOfficeHoursState(initialState);
    this.auditLog = [];
  }

  async getState() {
    return this.state;
  }

  async setState(next) {
    this.state = migrateOfficeHoursState(next);
    return this.state;
  }

  async appendAuditLog(entry) {
    const safe = {
      id: `oh-aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      action: String(entry.action || 'UNKNOWN'),
      actorId: String(entry.actorId || 'system'),
      role: String(entry.role || 'unknown'),
      targetId: entry.targetId ? String(entry.targetId) : null,
      summary: String(entry.summary || '').slice(0, 240),
    };
    this.auditLog.unshift(safe);
    if (this.auditLog.length > MAX_AUDIT_LOG) this.auditLog.length = MAX_AUDIT_LOG;
    return safe;
  }

  async listAuditLog({ limit = 50 } = {}) {
    return this.auditLog.slice(0, Math.min(100, Math.max(1, Number(limit) || 50)));
  }
}

let defaultStore = null;

export function getProductionOfficeHoursStore() {
  if (!defaultStore) defaultStore = new InMemoryOfficeHoursStore();
  return defaultStore;
}

export function resetDefaultOfficeHoursStoreForTests() {
  defaultStore = null;
}
