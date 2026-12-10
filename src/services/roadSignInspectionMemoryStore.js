/**
 * In-memory store for the road-sign inspection workflow (#2750).
 *
 * Same interface as the Firestore store in `api/_lib/roadSignInspectionStore.js`:
 *
 *   get(collection, id)                         -> document or null
 *   list(collection, { where, limit, cursor })  -> { items, nextCursor }
 *   commit(ops)                                 -> all-or-nothing list of create / replace
 *   create(collection, doc), replace(collection, doc, expectedVersion)
 *
 * Every document has `id`, `version` (an integer that a replace must raise by one)
 * and `updatedAt` (ISO time). Lists are newest `updatedAt` first. Nothing here is
 * persistent: it is for tests, local development and the in-browser demo mode.
 */
import { RoadSignError } from './roadSignInventoryService.js';

export const STORE_COLLECTIONS = Object.freeze(['reports', 'tasks', 'changes', 'assets', 'notifications']);
export const MAX_LIST_LIMIT = 100;

const FIELD_RE = /^[a-zA-Z]{2,32}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

export function storeError(code, message) {
  return new RoadSignError(code, message);
}

export function checkCollection(collection) {
  if (!STORE_COLLECTIONS.includes(collection)) throw storeError('invalid_collection', 'unknown collection');
  return collection;
}

export function clampLimit(limit) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(MAX_LIST_LIMIT, Math.floor(n));
}

export function checkWhere(where = {}) {
  if (!where || typeof where !== 'object' || Array.isArray(where)) throw storeError('invalid_query', 'where must be an object');
  for (const [key, value] of Object.entries(where)) {
    if (!FIELD_RE.test(key)) throw storeError('invalid_query', 'invalid field name');
    if (typeof value !== 'string' || value.length > 128) throw storeError('invalid_query', 'filters must be short strings');
  }
  return where;
}

/** Firestore rejects `undefined`; a JSON round trip removes it and also copies the document. */
export function plainCopy(doc) {
  return JSON.parse(JSON.stringify(doc));
}

export function checkOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > 20) throw storeError('invalid_ops', 'commit needs 1 to 20 operations');
  const seen = new Set();
  return ops.map((op) => {
    if (!op || (op.op !== 'create' && op.op !== 'replace')) throw storeError('invalid_ops', 'op must be create or replace');
    checkCollection(op.collection);
    const doc = op.doc;
    if (!doc || typeof doc.id !== 'string' || !ID_RE.test(doc.id)) throw storeError('invalid_ops', 'document id is missing or invalid');
    if (!Number.isInteger(doc.version) || doc.version < 1) throw storeError('invalid_ops', 'document version must be a positive integer');
    if (typeof doc.updatedAt !== 'string') throw storeError('invalid_ops', 'document updatedAt is required');
    if (op.op === 'replace' && doc.version !== op.expectedVersion + 1) throw storeError('invalid_ops', 'a replace must raise the version by one');
    const key = `${op.collection}/${doc.id}`;
    if (seen.has(key)) throw storeError('invalid_ops', 'the same document appears twice');
    seen.add(key);
    return { ...op, doc: plainCopy(doc) };
  });
}

function toBase64Url(text) {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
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

function newestFirst(a, b) {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

export class MemoryRoadSignInspectionStore {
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

  async commit(ops) {
    const checked = checkOps(ops);
    for (const op of checked) {
      const rows = this.data.get(op.collection);
      const current = rows.get(op.doc.id);
      if (op.op === 'create') {
        if (current) throw storeError('already_exists', 'document already exists');
        if (rows.size >= this.maxDocs) throw storeError('storage_full', 'the in-memory store is full');
      } else {
        if (!current) throw storeError('not_found', 'document not found');
        if (current.version !== op.expectedVersion) throw storeError('version_conflict', 'document changed since it was read');
      }
    }
    for (const op of checked) this.data.get(op.collection).set(op.doc.id, op.doc);
    return checked.map((op) => plainCopy(op.doc));
  }

  async create(collection, doc) {
    return (await this.commit([{ op: 'create', collection, doc }]))[0];
  }

  async replace(collection, doc, expectedVersion) {
    return (await this.commit([{ op: 'replace', collection, doc, expectedVersion }]))[0];
  }
}
