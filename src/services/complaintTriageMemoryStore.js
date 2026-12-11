/**
 * In-memory store for the complaint triage workflow (#2752).
 *
 * Same interface as the Firestore store in api/_lib/complaintTriageStore.js:
 *
 *   get(collection, id)                                   -> document or null
 *   list(collection, { where, limit, cursor })            -> { items, nextCursor }, newest updatedAt first
 *   listDue(collection, { field, atOrBefore, limit })      -> documents whose numeric `field` <= atOrBefore
 *   commit(ops)                                           -> all-or-nothing create / replace / delete
 *
 * Every document has `id`, `version` (a replace must raise it by one) and `updatedAt`
 * (ISO time). Replace and delete name the version they expect, so a change made by
 * someone else in between fails with `version_conflict` instead of being overwritten.
 * Nothing here is persistent: it is for tests, local development and the demo mode.
 */

export const STORE_COLLECTIONS = Object.freeze(['complaints', 'receipts', 'notifications', 'auditEntries', 'auditHeads']);
export const MAX_LIST_LIMIT = 100;
export const MAX_COMMIT_OPS = 20;

const FIELD_RE = /^[a-zA-Z]{2,32}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const DUE_FIELDS = Object.freeze(['retentionDueAtMs', 'expiresAtMs']);

export class ComplaintStoreError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ComplaintStoreError';
    this.code = code;
  }
}

export function storeError(code, message) {
  return new ComplaintStoreError(code, message);
}

export function checkCollection(collection) {
  if (!STORE_COLLECTIONS.includes(collection)) throw storeError('invalid_collection', 'unknown collection');
  return collection;
}

export function clampLimit(limit, fallback = 50) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 1) return Math.min(fallback, MAX_LIST_LIMIT);
  return Math.min(MAX_LIST_LIMIT, Math.floor(n));
}

export function checkWhere(where = {}) {
  if (!where || typeof where !== 'object' || Array.isArray(where)) throw storeError('invalid_query', 'where must be an object');
  const entries = Object.entries(where);
  if (entries.length > 2) throw storeError('invalid_query', 'at most two filters');
  for (const [key, value] of entries) {
    if (!FIELD_RE.test(key)) throw storeError('invalid_query', 'invalid field name');
    if (typeof value !== 'string' || value.length === 0 || value.length > 160) throw storeError('invalid_query', 'filters must be short strings');
  }
  return where;
}

export function checkDue({ field, atOrBefore } = {}) {
  if (!DUE_FIELDS.includes(field)) throw storeError('invalid_query', 'unknown due field');
  if (!Number.isFinite(atOrBefore)) throw storeError('invalid_query', 'atOrBefore must be a number');
  return { field, atOrBefore };
}

/** Firestore rejects `undefined`; a JSON round trip removes it and copies the document. */
export function plainCopy(doc) {
  return JSON.parse(JSON.stringify(doc));
}

export function checkOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > MAX_COMMIT_OPS) throw storeError('invalid_ops', `commit needs 1 to ${MAX_COMMIT_OPS} operations`);
  const seen = new Set();
  return ops.map((op) => {
    if (!op || !['create', 'replace', 'delete'].includes(op.op)) throw storeError('invalid_ops', 'op must be create, replace or delete');
    checkCollection(op.collection);
    const id = op.op === 'delete' ? op.id : op.doc && op.doc.id;
    if (typeof id !== 'string' || !ID_RE.test(id)) throw storeError('invalid_ops', 'document id is missing or invalid');
    const key = `${op.collection}/${id}`;
    if (seen.has(key)) throw storeError('invalid_ops', 'the same document appears twice');
    seen.add(key);
    if (op.op === 'delete') {
      if (!Number.isInteger(op.expectedVersion)) throw storeError('invalid_ops', 'a delete names the version it expects');
      return { op: 'delete', collection: op.collection, id, expectedVersion: op.expectedVersion };
    }
    const doc = op.doc;
    if (!Number.isInteger(doc.version) || doc.version < 1) throw storeError('invalid_ops', 'document version must be a positive integer');
    if (typeof doc.updatedAt !== 'string') throw storeError('invalid_ops', 'document updatedAt is required');
    if (op.op === 'create' && doc.version !== 1) throw storeError('invalid_ops', 'a new document starts at version 1');
    if (op.op === 'replace' && doc.version !== op.expectedVersion + 1) throw storeError('invalid_ops', 'a replace must raise the version by one');
    return { op: op.op, collection: op.collection, id, expectedVersion: op.expectedVersion, doc: plainCopy(doc) };
  });
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** Opaque cursor for "after this item" in newest-first order. */
export function encodeCursor(updatedAt, id) {
  return toBase64Url(JSON.stringify([updatedAt, id]));
}

export function decodeCursor(cursor) {
  if (cursor === null || cursor === undefined || cursor === '') return null;
  if (typeof cursor !== 'string' || cursor.length > 400 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw storeError('invalid_cursor', 'invalid cursor');
  try {
    const value = JSON.parse(fromBase64Url(cursor));
    if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string' || typeof value[1] !== 'string' || !ID_RE.test(value[1])) throw new Error('shape');
    return value;
  } catch {
    throw storeError('invalid_cursor', 'invalid cursor');
  }
}

export function newestFirst(a, b) {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

export class MemoryComplaintTriageStore {
  constructor({ maxDocsPerCollection = 5000 } = {}) {
    this.kind = 'memory';
    this.persistent = false;
    this.maxDocs = maxDocsPerCollection;
    this.data = new Map(STORE_COLLECTIONS.map((c) => [c, new Map()]));
  }

  async get(collection, id) {
    const doc = this.data.get(checkCollection(collection)).get(id);
    return doc ? plainCopy(doc) : null;
  }

  async list(collection, { where = {}, limit = 50, cursor = null } = {}) {
    const rows = this.data.get(checkCollection(collection));
    const filters = Object.entries(checkWhere(where));
    const lim = clampLimit(limit);
    const after = decodeCursor(cursor);
    const matching = [...rows.values()]
      .filter((doc) => filters.every(([k, v]) => doc[k] === v))
      .sort(newestFirst)
      .filter((doc) => !after || newestFirst(doc, { updatedAt: after[0], id: after[1] }) > 0);
    const items = matching.slice(0, lim).map(plainCopy);
    const last = items.at(-1);
    return { items, nextCursor: matching.length > lim && last ? encodeCursor(last.updatedAt, last.id) : null };
  }

  async listDue(collection, { field, atOrBefore, limit = 100 } = {}) {
    const rows = this.data.get(checkCollection(collection));
    checkDue({ field, atOrBefore });
    return [...rows.values()]
      .filter((doc) => typeof doc[field] === 'number' && doc[field] <= atOrBefore)
      .sort((a, b) => a[field] - b[field] || (a.id < b.id ? -1 : 1))
      .slice(0, clampLimit(limit, 100))
      .map(plainCopy);
  }

  async commit(ops) {
    const checked = checkOps(ops);
    for (const op of checked) {
      const rows = this.data.get(op.collection);
      const current = rows.get(op.id);
      if (op.op === 'create') {
        if (current) throw storeError('already_exists', 'document already exists');
        if (rows.size >= this.maxDocs) throw storeError('storage_full', 'the in-memory store is full');
      } else {
        if (!current) throw storeError('not_found', 'document not found');
        if (current.version !== op.expectedVersion) throw storeError('version_conflict', 'document changed since it was read');
      }
    }
    for (const op of checked) {
      const rows = this.data.get(op.collection);
      if (op.op === 'delete') rows.delete(op.id);
      else rows.set(op.id, op.doc);
    }
    return checked.map((op) => (op.doc ? plainCopy(op.doc) : null));
  }
}
