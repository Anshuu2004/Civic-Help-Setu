/**
 * api/_lib/counterAppointmentStore.js
 *
 * In-memory store for counter appointment booking (#2844). It resets when the serverless
 * instance restarts; a persistent adapter can implement the same methods.
 */

import { createSampleCounterState, migrateCounterState } from '../../src/services/counterAppointmentService.js';

const MAX_AUDIT_LOG = 200;

export class InMemoryCounterStore {
  constructor(initialState = createSampleCounterState()) {
    this.state = migrateCounterState(initialState);
    this.auditLog = [];
  }

  async getState() {
    return this.state;
  }

  async setState(next) {
    this.state = migrateCounterState(next);
    return this.state;
  }

  async appendAuditLog(entry) {
    const safe = {
      id: `ca-aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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

export function getProductionCounterStore() {
  if (!defaultStore) defaultStore = new InMemoryCounterStore();
  return defaultStore;
}

export function resetDefaultCounterStoreForTests() {
  defaultStore = null;
}
