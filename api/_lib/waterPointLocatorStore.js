/**
 * api/_lib/waterPointLocatorStore.js
 *
 * In-memory store for the water point locator (#2839). It holds synthetic seed data and is reset
 * when the function instance is recycled; a deployment swaps it for a database-backed store with
 * the same four methods (listPoints, getPoint, savePoint, appendAudit).
 */

import { SEED_WATER_POINTS } from '../../src/data/waterPointLocatorSeed.js';

const MAX_AUDIT = 200;

export class InMemoryWaterPointStore {
  constructor(seed = SEED_WATER_POINTS) {
    this.points = new Map(seed.map((p) => [p.id, structuredClone(p)]));
    this.audit = [];
  }

  async listPoints() {
    return Array.from(this.points.values());
  }

  async getPoint(id) {
    return this.points.get(id) || null;
  }

  async savePoint(point) {
    if (!point || !point.id) throw new Error('Water point requires an id');
    this.points.set(point.id, point);
    return point;
  }

  async appendAudit(entry) {
    this.audit.unshift({ at: new Date().toISOString(), ...entry });
    if (this.audit.length > MAX_AUDIT) this.audit.length = MAX_AUDIT;
  }
}

let defaultStore = null;

export function getDefaultWaterPointStore() {
  if (!defaultStore) defaultStore = new InMemoryWaterPointStore();
  return defaultStore;
}

export function resetDefaultWaterPointStoreForTests() {
  defaultStore = null;
}
