/**
 * api/_lib/civicDraftSyncStore.js
 *
 * Server-side in-memory store for the Civic Draft Sync API (#1424).
 *
 * Invariants:
 *  - Bounded at MAX_DRAFTS (500) entries; oldest evicted when full.
 *  - Full audit log retained (capped at MAX_AUDIT_LOG entries).
 *  - No PII stored: payloads are pre-screened before reaching this store.
 *  - Singleton via getProductionStore() to share state across requests within
 *    the same serverless function instance.
 */

const MAX_DRAFTS = 500;
const MAX_AUDIT_LOG = 2000;

export class InMemoryCivicDraftSyncStore {
  constructor() {
    /** @type {Map<string, object>} draftId → draft record */
    this._drafts = new Map();
    /** @type {Array<object>} chronological audit entries */
    this._auditLog = [];
    this._receipts = new Map();
    this._conflictSequence = 0;
  }

  // ---------------------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------------------

  _evictIfFull() {
    if (this._drafts.size >= MAX_DRAFTS) {
      // Evict oldest by createdAt
      let oldest = null;
      let oldestTime = Infinity;
      for (const [id, d] of this._drafts) {
        const t = new Date(d.createdAt || 0).getTime();
        if (t < oldestTime) {
          oldestTime = t;
          oldest = id;
        }
      }
      if (oldest) this._drafts.delete(oldest);
    }
  }

  _appendAudit(entry) {
    if (this._auditLog.length >= MAX_AUDIT_LOG) {
      this._auditLog.shift();
    }
    this._auditLog.push({ ...entry, auditedAt: new Date().toISOString() });
  }

  // ---------------------------------------------------------------------------
  // DRAFT OPERATIONS
  // ---------------------------------------------------------------------------

  /**
   * Upsert a draft for a user. Idempotency is handled upstream (idempotencyMiddleware);
   * this method merges fields to support partial updates.
   *
   * @param {object} opts
   * @returns {object} The stored draft record
   */
  _precondition(baseRevision) {
    if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
      throw Object.assign(new Error('baseRevision must be a nonnegative safe integer'), { status: 400 });
    }
  }

  _replay(draftId, userId, key, input) {
    if (!key) return null;
    const receipt = this._receipts.get(JSON.stringify([draftId, userId, key]));
    if (!receipt) return null;
    if (receipt.input !== JSON.stringify(input)) throw Object.assign(new Error('Idempotency key reused with different input'), { status: 409 });
    return structuredClone(receipt.result);
  }

  _receipt(draftId, userId, key, input, result) {
    if (key) {
      if (this._receipts.size >= MAX_AUDIT_LOG) this._receipts.delete(this._receipts.keys().next().value);
      this._receipts.set(JSON.stringify([draftId, userId, key]), { input: JSON.stringify(input), result: structuredClone(result) });
    }
    return structuredClone(result);
  }

  upsertDraft({ draftId, userId, entityType, schemaVersion = 1, payload = {}, idempotencyKey, jurisdictionId = 'all', baseRevision }) {
    this._precondition(baseRevision);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Object.assign(new Error('payload must be an object'), { status: 400 });
    const existing = this._drafts.get(draftId);
    if (existing && existing.userId !== userId) throw Object.assign(new Error('Draft not found'), { status: 404 });
    const input = { operation: 'upsert', baseRevision, entityType, schemaVersion, payload, jurisdictionId };
    const replay = this._replay(draftId, userId, idempotencyKey, input);
    if (replay) return replay;
    const now = new Date().toISOString();
    if (baseRevision !== (existing?.revision ?? 0)) {
      if (!existing) throw Object.assign(new Error('Draft does not exist at the requested revision'), { status: 409 });
      const conflict = {
        conflictId: `${draftId}:${existing.revision}:${++this._conflictSequence}`,
        draftId, userId, serverRevision: existing.revision, clientRevision: baseRevision,
        serverPayload: structuredClone(existing.payload), clientPayload: structuredClone(payload), conflictAt: now,
      };
      const conflicted = { ...existing, syncStatus: 'CONFLICTED', _conflict: conflict };
      this._drafts.set(draftId, conflicted);
      this._appendAudit({ action: 'CONFLICT_DETECTED', draftId, userId, serverRevision: existing.revision });
      // Rejected requests do not consume an idempotency key; the caller may refresh.
      return structuredClone(conflicted);
    }
    if (!existing) this._evictIfFull();
    const record = {
      ...(existing || {}), draftId, userId, entityType, schemaVersion, jurisdictionId,
      payload: { ...(existing?.payload || {}), ...structuredClone(payload) },
      revision: baseRevision + 1, idempotencyKey, syncStatus: 'SYNCED', _conflict: null,
      createdAt: existing?.createdAt || now, updatedAt: now,
    };
    this._drafts.set(draftId, record);
    this._appendAudit({ action: existing ? 'UPSERT_UPDATE' : 'UPSERT_INSERT', draftId, userId, revision: record.revision });
    return this._receipt(draftId, userId, idempotencyKey, input, record);
  }

  /**
   * Retrieve a single draft by ID.
   * @param {string} draftId
   * @param {string} userId  — enforces data scoping; returns null if not owner
   */
  getDraft(draftId, userId) {
    const d = this._drafts.get(draftId);
    if (!d) return null;
    if (d.userId !== userId) return null; // Scoped by actor
    return structuredClone(d);
  }

  /**
   * List all drafts for a user, newest first.
   * @param {string} userId
   * @param {{ entityType?: string, limit?: number, offset?: number }} opts
   */
  listUserDrafts(userId, { entityType = null, limit = 50, offset = 0 } = {}) {
    let results = [];
    for (const d of this._drafts.values()) {
      if (d.userId !== userId) continue;
      if (entityType && d.entityType !== entityType) continue;
      results.push(d);
    }
    results.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    const total = results.length;
    return { items: results.slice(offset, offset + limit), total };
  }

  /**
   * Mark a draft as having a server-detected conflict.
   */
  markConflict(draftId, userId, conflictData) {
    const d = this._drafts.get(draftId);
    if (!d || d.userId !== userId) return null;
    d.syncStatus = 'CONFLICTED';
    d._conflict = { ...conflictData, conflictAt: new Date().toISOString() };
    d.updatedAt = new Date().toISOString();
    this._drafts.set(draftId, d);
    this._appendAudit({ action: 'MARK_CONFLICT', draftId, userId });
    return d;
  }

  /**
   * Resolve a conflict: apply the chosen payload and clear conflict state.
   */
  resolveConflict(draftId, userId, { resolvedPayload, strategy, resolvedBy, baseRevision, conflictId, idempotencyKey }) {
    this._precondition(baseRevision);
    const d = this._drafts.get(draftId);
    if (!d || d.userId !== userId) return null;
    const input = { operation: 'resolve', baseRevision, conflictId, strategy, resolvedPayload };
    const replay = this._replay(draftId, userId, idempotencyKey, input);
    if (replay) return replay;
    if (d.revision !== baseRevision || d.syncStatus !== 'CONFLICTED' || d._conflict?.conflictId !== conflictId) {
      throw Object.assign(new Error('Conflict changed; retrieve the current draft before resolving'), { status: 409 });
    }
    if (!['KEEP_LOCAL', 'KEEP_REMOTE', 'MANUAL_MERGE'].includes(strategy)) throw Object.assign(new Error('Invalid resolution strategy'), { status: 400 });
    const payload = strategy === 'KEEP_LOCAL' ? d._conflict.clientPayload
      : strategy === 'KEEP_REMOTE' ? d.payload : resolvedPayload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Object.assign(new Error('Resolved payload must be an object'), { status: 400 });
    const updated = { ...d, payload: structuredClone(payload), syncStatus: 'SYNCED', _conflict: null,
      revision: d.revision + 1, updatedAt: new Date().toISOString(), idempotencyKey };
    this._drafts.set(draftId, updated);
    this._appendAudit({ action: 'CONFLICT_RESOLVED', draftId, userId, strategy, resolvedBy, revision: updated.revision });
    return this._receipt(draftId, userId, idempotencyKey, input, updated);
  }

  /**
   * Return a redacted audit log slice (most recent first). Admin-only.
   */
  getAuditLog({ limit = 100, offset = 0 } = {}) {
    const sorted = [...this._auditLog].reverse();
    return { items: sorted.slice(offset, offset + limit), total: this._auditLog.length };
  }

  /** Test / introspection helpers */
  get size() {
    return this._drafts.size;
  }

  clear() {
    this._drafts.clear();
    this._auditLog.length = 0;
    this._receipts.clear();
  }
}

// ---------------------------------------------------------------------------
// SINGLETON
// ---------------------------------------------------------------------------

let _productionStore = null;

export function getProductionCivicDraftSyncStore() {
  if (!_productionStore) {
    _productionStore = new InMemoryCivicDraftSyncStore();
  }
  return _productionStore;
}
