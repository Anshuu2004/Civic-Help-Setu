/* global process */
/**
 * api/_lib/handlers/office-service-hours.js
 *
 * Serverless API for the municipal office service hours and holiday calendar (#2843):
 *   GET  /api/office-service-hours                                        health
 *   GET  /api/office-service-hours/offices?q=&jurisdiction=               public list
 *   GET  /api/office-service-hours/offices/:id                            public record + change history
 *   POST /api/office-service-hours/offices                                admin: create
 *   PUT  /api/office-service-hours/offices/:id                            admin: update
 *   POST /api/office-service-hours/offices/:id/corrections                signed-in: report a wrong entry
 *   GET  /api/office-service-hours/corrections                            admin: review queue
 *   POST /api/office-service-hours/corrections/:cid/resolve               admin: accept or reject
 *   GET  /api/office-service-hours/audit-log                              admin
 */

import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  OFFICE_HOURS_SCHEMA_VERSION,
  OfficeHoursError,
  createOffice,
  resolveCorrection,
  searchOffices,
  submitCorrection,
  toPublicOffice,
  updateOffice,
} from '../../../src/services/officeServiceHoursService.js';
import { getProductionOfficeHoursStore } from '../officeServiceHoursStore.js';

const ID_SEGMENT = /^[a-z0-9][a-z0-9_-]{1,127}$/i;
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  CONFLICT: 409,
  NO_CHANGE: 409,
  INVALID_INPUT: 400,
  LIMIT: 429,
};

function parseBody(body) {
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return body && typeof body === 'object' ? body : null;
}

function parseUrlQuery(url) {
  const q = {};
  const idx = (url || '').indexOf('?');
  if (idx === -1) return q;
  for (const pair of url.slice(idx + 1).split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    try {
      if (eq === -1) q[decodeURIComponent(pair)] = '';
      else q[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    } catch {
      // Ignore malformed escape sequences.
    }
  }
  return q;
}

export async function defaultVerifyOfficeActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'Authentication required.' };

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'Authentication service is not configured.' };

  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    const clerk = createClerkClient({ secretKey });
    const user = await clerk.users.getUser(claims.sub);
    const role = resolveRole(user?.publicMetadata);
    const jurisdiction =
      typeof user?.publicMetadata?.jurisdiction === 'string' && user.publicMetadata.jurisdiction.trim()
        ? user.publicMetadata.jurisdiction.trim()
        : '*';
    return { ok: true, actorId: claims.sub, role, jurisdiction };
  } catch {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

function isJurisdictionAuthorized(operatorJurisdiction, targetJurisdiction) {
  if (!operatorJurisdiction || operatorJurisdiction === '*') return true;
  if (!targetJurisdiction) return false;
  return operatorJurisdiction.toLowerCase() === String(targetJurisdiction).trim().toLowerCase();
}

function sendError(res, err) {
  if (err instanceof OfficeHoursError) {
    return res
      .status(STATUS_BY_CODE[err.code] || 400)
      .json({ error: err.message, code: err.code, details: err.details });
  }
  return res.status(500).json({ error: 'Unexpected error.' });
}

export function createOfficeServiceHoursHandler({
  verifyActor = defaultVerifyOfficeActor,
  getStore = getProductionOfficeHoursStore,
  rateLimiter = defaultRateLimiter,
  now = () => new Date().toISOString(),
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    const method = (req.method || 'GET').toUpperCase();
    const url = req.url || '';
    const query = { ...parseUrlQuery(url), ...(req.query || {}) };
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const rest = segments[0] === 'api' ? segments.slice(2) : segments.slice(1);

    const rate = rateLimiter.take(clientKey(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Rate limit exceeded.', code: 'ERR_RATE_LIMIT' });
    }

    let store;
    try {
      store = await getStore();
    } catch {
      return res.status(503).json({ error: 'Office hours store unavailable.' });
    }

    if (method === 'GET' && rest.length === 0) {
      return res.status(200).json({
        schemaVersion: OFFICE_HOURS_SCHEMA_VERSION,
        service: 'office-service-hours',
        status: 'healthy',
      });
    }

    if (method === 'GET' && rest[0] === 'offices') {
      const state = await store.getState();
      if (rest.length === 1) {
        const offices = searchOffices(state, { query: query.q, jurisdiction: query.jurisdiction }).map(toPublicOffice);
        return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, offices });
      }
      if (rest.length === 2) {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid office id.' });
        const office = state.offices.find((o) => o.officeId === rest[1]);
        if (!office) return res.status(404).json({ error: 'Office not found.' });
        return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, office: toPublicOffice(office) });
      }
    }

    const auth = await verifyActor(req);
    if (!auth?.ok) {
      return res.status(auth?.status || 401).json({ error: auth?.error || 'Authentication required.' });
    }
    const role = auth.role === 'admin' ? 'admin' : 'citizen';
    const actor = { actorId: auth.actorId, role };

    if (method === 'GET' && (rest[0] === 'audit-log' || rest[0] === 'corrections') && rest.length === 1) {
      if (role !== 'admin') return res.status(403).json({ error: 'Admin role required.' });
      if (rest[0] === 'audit-log') {
        const entries = await store.listAuditLog({ limit: query.limit });
        return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, entries });
      }
      const state = await store.getState();
      return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, corrections: state.corrections });
    }

    if (method !== 'POST' && method !== 'PUT') {
      return res.status(404).json({ error: 'Office service hours endpoint not found.' });
    }
    const body = parseBody(req.body);
    if (!body) return res.status(400).json({ error: 'Request body must be valid JSON.' });

    try {
      const state = await store.getState();

      if (method === 'POST' && rest[0] === 'offices' && rest.length === 1) {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required to publish office records.' });
        if (!isJurisdictionAuthorized(auth.jurisdiction, body.jurisdiction)) {
          return res.status(403).json({ error: `Operator jurisdiction '${auth.jurisdiction}' cannot publish for '${body.jurisdiction}'.` });
        }
        const result = createOffice(state, body, actor, { now: now() });
        await store.setState(result.state);
        await store.appendAuditLog({ action: 'CREATE_OFFICE', actorId: auth.actorId, role, targetId: result.office.officeId, summary: 'Published office record.' });
        return res.status(201).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, office: toPublicOffice(result.office) });
      }

      if (method === 'PUT' && rest[0] === 'offices' && rest.length === 2) {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required to edit office records.' });
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid office id.' });
        const existing = state.offices.find((o) => o.officeId === rest[1]);
        if (!existing) return res.status(404).json({ error: 'Office not found.' });
        if (!isJurisdictionAuthorized(auth.jurisdiction, existing.jurisdiction)) {
          return res.status(403).json({ error: `Operator jurisdiction '${auth.jurisdiction}' cannot edit '${existing.jurisdiction}'.` });
        }
        const result = updateOffice(state, rest[1], body, actor, { now: now() });
        await store.setState(result.state);
        await store.appendAuditLog({ action: 'UPDATE_OFFICE', actorId: auth.actorId, role, targetId: result.office.officeId, summary: `Changed ${result.changedFields.join(', ')}.` });
        return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, office: toPublicOffice(result.office) });
      }

      if (method === 'POST' && rest[0] === 'offices' && rest.length === 3 && rest[2] === 'corrections') {
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid office id.' });
        const result = submitCorrection(state, rest[1], body, { now: now(), reporterId: auth.actorId });
        await store.setState(result.state);
        await store.appendAuditLog({ action: 'SUBMIT_CORRECTION', actorId: auth.actorId, role, targetId: result.correction.correctionId, summary: `Correction about ${result.correction.field}.` });
        return res.status(201).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, correction: { correctionId: result.correction.correctionId, status: result.correction.status } });
      }

      if (method === 'POST' && rest[0] === 'corrections' && rest.length === 3 && rest[2] === 'resolve') {
        if (role !== 'admin') return res.status(403).json({ error: 'Admin role required to resolve corrections.' });
        if (!ID_SEGMENT.test(rest[1])) return res.status(400).json({ error: 'Invalid correction id.' });
        const target = state.corrections.find((c) => c.correctionId === rest[1]);
        const office = target && state.offices.find((o) => o.officeId === target.officeId);
        if (office && !isJurisdictionAuthorized(auth.jurisdiction, office.jurisdiction)) {
          return res.status(403).json({ error: 'Operator jurisdiction cannot resolve this correction.' });
        }
        const result = resolveCorrection(state, rest[1], body.decision, body.note, actor, { now: now() });
        await store.setState(result.state);
        await store.appendAuditLog({ action: 'RESOLVE_CORRECTION', actorId: auth.actorId, role, targetId: rest[1], summary: `Correction ${body.decision}.` });
        return res.status(200).json({ schemaVersion: OFFICE_HOURS_SCHEMA_VERSION, correction: { correctionId: result.correction.correctionId, status: result.correction.status } });
      }
    } catch (err) {
      return sendError(res, err);
    }

    return res.status(404).json({ error: 'Office service hours endpoint not found.' });
  };
}

export default createOfficeServiceHoursHandler();
