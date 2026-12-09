/* global process */
/**
 * api/_lib/handlers/civic-issue-category-guide.js
 *
 * Serverless API for the civic issue category guide (#2849):
 *   GET    /api/civic-issue-category-guide?q=            public: official entries only
 *   GET    /api/civic-issue-category-guide/admin         admin: every entry with its audit trail
 *   POST   /api/civic-issue-category-guide               admin: create a draft
 *   PUT    /api/civic-issue-category-guide/:id           admin: edit a draft (expectedVersion optional)
 *   POST   /api/civic-issue-category-guide/:id/submit    admin
 *   POST   /api/civic-issue-category-guide/:id/approve   a different admin than the submitter
 *   POST   /api/civic-issue-category-guide/:id/return    admin (body.reason required)
 *   POST   /api/civic-issue-category-guide/:id/withdraw  admin (body.reason required)
 *   DELETE /api/civic-issue-category-guide/:id           admin, drafts only
 *
 * The role and actor id come from the verified Clerk token, never from the body.
 * The default store is in memory per serverless instance.
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  GUIDE_SCHEMA_VERSION,
  GuideError,
  changeGuideStatus,
  createGuide,
  createSeedState,
  deleteGuide,
  listEditorGuides,
  listOfficialGuides,
  migrateGuideState,
  updateGuide,
} from '../../../src/services/civicIssueCategoryGuideService.js';
import { PermissionDeniedError } from '../../../src/services/accessControl.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9-]{1,80}$/i;
const MAX_BODY = 16 * 1024;
const readLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });
const writeLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 1000 });

let defaultState = null;
export const getDefaultCategoryGuideStore = () => ({
  async getState() {
    if (!defaultState) defaultState = createSeedState();
    return defaultState;
  },
  async setState(next) {
    defaultState = { ...migrateGuideState(next), deletions: next.deletions || [] };
    return defaultState;
  },
});
export const resetDefaultCategoryGuideStoreForTests = () => {
  defaultState = null;
};

function parseBody(body) {
  let parsed = body;
  if (typeof body === 'string') {
    if (body.length > MAX_BODY) return null;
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

export async function defaultVerifyGuideEditor(req) {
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
  ERR_NO_CHANGE: 400,
  ERR_NOT_FOUND: 404,
  ERR_DUPLICATE: 409,
  ERR_CONFLICT: 409,
  ERR_STATE: 409,
  ERR_LIMIT: 409,
  ERR_SELF_APPROVAL: 403,
  ERR_STORAGE: 503,
};

export function createCategoryGuideHandler({
  verifyActor = defaultVerifyGuideEditor,
  getStore = getDefaultCategoryGuideStore,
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

    const rate = (method === 'GET' ? readRateLimiter : writeRateLimiter).take(clientKey(req));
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
      return res.status(503).json({ error: 'The guide is unavailable. Please retry.', code: 'ERR_STORE' });
    }

    if (method === 'GET' && rest.length === 0) {
      return res.status(200).json({ schemaVersion: GUIDE_SCHEMA_VERSION, categories: listOfficialGuides(state, { query: String(query.q || '').slice(0, 80) }) });
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.' });
    const actor = auth.actor;
    if (actor?.role !== 'admin') return res.status(403).json({ error: 'Admin role required.', code: 'ERR_FORBIDDEN' });

    try {
      if (method === 'GET' && rest.length === 1 && rest[0] === 'admin') {
        return res.status(200).json({ schemaVersion: GUIDE_SCHEMA_VERSION, categories: listEditorGuides(state, actor) });
      }
      if (method === 'GET') return res.status(404).json({ error: 'Category guide endpoint not found.' });

      if (method === 'DELETE' && rest.length === 1 && ID_SEGMENT.test(rest[0])) {
        const result = deleteGuide(state, rest[0], { actor, now: now() });
        await store.setState(result.state);
        return res.status(200).json({ deleted: rest[0] });
      }
      if (method === 'DELETE') return res.status(404).json({ error: 'Category guide endpoint not found.' });

      const body = parseBody(req.body);
      if (!body) return res.status(400).json({ error: 'Request body must be a JSON object under 16 KB.', code: 'ERR_VALIDATION' });

      if (method === 'POST' && rest.length === 0) {
        const result = createGuide(state, body, { actor, now: now() });
        await store.setState(result.state);
        return res.status(201).json({ category: result.entry });
      }

      if (rest.length >= 1 && !ID_SEGMENT.test(rest[0])) return res.status(400).json({ error: 'Invalid category id.', code: 'ERR_VALIDATION' });

      if (method === 'PUT' && rest.length === 1) {
        const { expectedVersion, ...fields } = body;
        const result = updateGuide(state, rest[0], fields, { actor, now: now(), expectedVersion: Number.isInteger(expectedVersion) ? expectedVersion : undefined });
        await store.setState(result.state);
        return res.status(200).json({ category: result.entry });
      }

      if (method === 'POST' && rest.length === 2 && ['submit', 'approve', 'return', 'withdraw'].includes(rest[1])) {
        const result = changeGuideStatus(state, rest[0], rest[1], { actor, now: now(), reason: body.reason });
        await store.setState(result.state);
        return res.status(200).json({ category: result.entry });
      }
    } catch (err) {
      if (err instanceof PermissionDeniedError) return res.status(403).json({ error: 'Admin role required.', code: 'ERR_FORBIDDEN' });
      if (err instanceof GuideError) return res.status(STATUS_BY_CODE[err.code] || 400).json({ error: err.message, code: err.code, details: err.details });
      return res.status(500).json({ error: 'Unexpected error.', code: 'ERR_INTERNAL' });
    }

    return res.status(404).json({ error: 'Category guide endpoint not found.' });
  };
}

export default createCategoryGuideHandler();
