/* global process */
/**
 * api/_lib/handlers/public-contact-directory.js
 *
 * Serverless API for the public-service contact directory (#2848):
 *   GET    /api/public-contact-directory?q=&category=   public: published entries only
 *   GET    /api/public-contact-directory/admin           editor: every entry with change history
 *   POST   /api/public-contact-directory                 editor: create a draft entry
 *   PUT    /api/public-contact-directory/:id             editor: edit (body may carry expectedVersion)
 *   POST   /api/public-contact-directory/:id/publish     editor
 *   POST   /api/public-contact-directory/:id/withdraw    editor
 *   DELETE /api/public-contact-directory/:id             editor: drafts and withdrawn entries only
 *
 * The role comes from the verified Clerk token (publicMetadata.role), never from the request body.
 * The default store is in memory and per serverless instance; swap getStore for a durable one.
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  CONTACT_DIRECTORY_SCHEMA_VERSION,
  CONTACT_CATEGORIES,
  ContactDirectoryError,
  changeContactState,
  createContact,
  createSeedState,
  deleteContact,
  listEditorContacts,
  listPublicContacts,
  migrateContactDirectoryState,
  updateContact,
} from '../../../src/services/publicContactDirectoryService.js';
import { PermissionDeniedError } from '../../../src/services/accessControl.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9_-]{1,127}$/i;
const MAX_BODY_BYTES = 16 * 1024;
const readLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });
const writeLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });

let defaultState = null;
export const getDefaultContactDirectoryStore = () => ({
  async getState() {
    if (!defaultState) defaultState = createSeedState();
    return defaultState;
  },
  async setState(next) {
    defaultState = migrateContactDirectoryState(next);
    return defaultState;
  },
});
export const resetDefaultContactDirectoryStoreForTests = () => {
  defaultState = null;
};

function parseBody(body) {
  let parsed = body;
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_BYTES) return null;
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

function parseQuery(url) {
  const out = {};
  const idx = (url || '').indexOf('?');
  if (idx === -1) return out;
  for (const pair of url.slice(idx + 1).split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    try {
      if (eq === -1) out[decodeURIComponent(pair)] = '';
      else out[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    } catch {
      // ignore malformed escapes
    }
  }
  return out;
}

export async function defaultVerifyContactEditor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Authentication required.' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    return { ok: true, actor: { id: claims.sub, username: user?.username || claims.sub, role: resolveRole(user?.publicMetadata) } };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

const STATUS_BY_CODE = {
  ERR_VALIDATION: 400,
  ERR_DUPLICATE: 409,
  ERR_CONFLICT: 409,
  ERR_STATE: 409,
  ERR_STALE: 422,
  ERR_NO_CHANGE: 400,
  ERR_NOT_FOUND: 404,
  ERR_LIMIT: 409,
  ERR_STORAGE: 503,
};

export function createPublicContactDirectoryHandler({
  verifyActor = defaultVerifyContactEditor,
  getStore = getDefaultContactDirectoryStore,
  readRateLimiter = readLimiter,
  writeRateLimiter = writeLimiter,
  now = () => new Date(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);

    const limiter = method === 'GET' ? readRateLimiter : writeRateLimiter;
    const rate = limiter.take(clientKey(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Rate limit exceeded.', code: 'ERR_RATE_LIMIT' });
    }

    let store;
    let state;
    try {
      store = await getStore();
      state = await store.getState();
    } catch {
      return res.status(503).json({ error: 'Contact directory is unavailable. Please retry.', code: 'ERR_STORE' });
    }

    if (method === 'GET' && rest.length === 0) {
      const category = CONTACT_CATEGORIES.some((c) => c.id === query.category) ? query.category : '';
      const contacts = listPublicContacts(state, { query: String(query.q || '').slice(0, 80), category, now: now() });
      return res.status(200).json({ schemaVersion: CONTACT_DIRECTORY_SCHEMA_VERSION, contacts });
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.' });
    const actor = auth.actor;
    if (actor?.role !== 'admin') return res.status(403).json({ error: 'Editor role required.', code: 'ERR_FORBIDDEN' });

    try {
      if (method === 'GET' && rest.length === 1 && rest[0] === 'admin') {
        return res.status(200).json({ schemaVersion: CONTACT_DIRECTORY_SCHEMA_VERSION, contacts: listEditorContacts(state, actor) });
      }

      if (method === 'DELETE' && rest.length === 1 && ID_SEGMENT.test(rest[0])) {
        const result = deleteContact(state, rest[0], { actor });
        await store.setState(result.state);
        return res.status(200).json({ deleted: rest[0] });
      }

      if (method === 'GET' || method === 'DELETE') {
        return res.status(404).json({ error: 'Public contact directory endpoint not found.' });
      }

      const body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be a JSON object under 16 KB.', code: 'ERR_VALIDATION' });

      if (method === 'POST' && rest.length === 0) {
        const result = createContact(state, body, { actor, now: now() });
        await store.setState(result.state);
        return res.status(201).json({ contact: result.record });
      }

      if (rest.length >= 1 && !ID_SEGMENT.test(rest[0])) return res.status(400).json({ error: 'Invalid contact id.', code: 'ERR_VALIDATION' });

      if (method === 'PUT' && rest.length === 1) {
        const { expectedVersion, ...fields } = body;
        const result = updateContact(state, rest[0], fields, {
          actor,
          now: now(),
          expectedVersion: Number.isInteger(expectedVersion) ? expectedVersion : undefined,
        });
        await store.setState(result.state);
        return res.status(200).json({ contact: result.record });
      }

      if (method === 'POST' && rest.length === 2 && (rest[1] === 'publish' || rest[1] === 'withdraw')) {
        const result = changeContactState(state, rest[0], rest[1], { actor, now: now() });
        await store.setState(result.state);
        return res.status(200).json({ contact: result.record });
      }
    } catch (err) {
      if (err instanceof PermissionDeniedError) return res.status(403).json({ error: 'Editor role required.', code: 'ERR_FORBIDDEN' });
      if (err instanceof ContactDirectoryError) {
        return res.status(STATUS_BY_CODE[err.code] || 400).json({ error: err.message, code: err.code, details: err.details });
      }
      return res.status(500).json({ error: 'Unexpected error.', code: 'ERR_INTERNAL' });
    }

    return res.status(404).json({ error: 'Public contact directory endpoint not found.' });
  };
}

export default createPublicContactDirectoryHandler();
