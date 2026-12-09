/**
 * api/_lib/roadworkNoticeStore.js
 *
 * In-memory store for the roadwork noticeboard (#2841), seeded with synthetic notices. A deployment
 * swaps it for a database-backed store with the same four methods
 * (listNotices, getNotice, saveNotice, appendAudit).
 */

import { SEED_ROADWORK_NOTICES } from '../../src/data/roadworkNoticeSeed.js';

const MAX_AUDIT = 200;

export class InMemoryRoadworkNoticeStore {
  constructor(seed = SEED_ROADWORK_NOTICES) {
    this.notices = new Map(seed.map((n) => [n.id, structuredClone(n)]));
    this.audit = [];
  }

  async listNotices() {
    return Array.from(this.notices.values());
  }

  async getNotice(id) {
    return this.notices.get(id) || null;
  }

  async saveNotice(notice) {
    if (!notice || !notice.id) throw new Error('Notice requires an id');
    this.notices.set(notice.id, notice);
    return notice;
  }

  async appendAudit(entry) {
    this.audit.unshift({ at: new Date().toISOString(), ...entry });
    if (this.audit.length > MAX_AUDIT) this.audit.length = MAX_AUDIT;
  }
}

let defaultStore = null;

export function getDefaultRoadworkNoticeStore() {
  if (!defaultStore) defaultStore = new InMemoryRoadworkNoticeStore();
  return defaultStore;
}
