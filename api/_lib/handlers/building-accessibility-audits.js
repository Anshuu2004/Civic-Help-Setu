/* global process */
/**
 * api/_lib/handlers/building-accessibility-audits.js
 *
 * Public-building accessibility audit API (#2751). Thin HTTP adapter over
 * src/services/buildingAccessibilityAuditWorkflow.js, which runs the rules of the merged
 * core (src/services/buildingAccessibilityWalkthroughService.js, #2731).
 *
 *   GET  /api/building-accessibility-audits                         health (public, no records)
 *   GET  /api/building-accessibility-audits/me                      role, jurisdiction, permissions, storage
 *   GET  /api/building-accessibility-audits/standards               packs the caller can use, with citations
 *   GET  /api/building-accessibility-audits/buildings               buildings in jurisdiction with audit status
 *   GET  /api/building-accessibility-audits/buildings/:id/history   audits of one building
 *   GET  /api/building-accessibility-audits/audits                  ?status=&buildingId=&limit=
 *   POST /api/building-accessibility-audits/audits                  start an audit (surveyor, auditor)
 *   GET  /api/building-accessibility-audits/audits/:id              record, evaluation, blockers, integrity
 *   POST /api/building-accessibility-audits/audits/:id/answers      save one guided step
 *   POST /api/building-accessibility-audits/audits/:id/observations record a manual observation
 *   POST /api/building-accessibility-audits/audits/:id/observations/:obsId/resolve   confirm or reject (auditor)
 *   POST /api/building-accessibility-audits/audits/:id/submit       submit for sign-off
 *   POST /api/building-accessibility-audits/audits/:id/return       back to draft with a reason (auditor)
 *   POST /api/building-accessibility-audits/audits/:id/sign-off     independent sign-off (auditor)
 *   GET  /api/building-accessibility-audits/audits/:id/report       remediation report, text and HTML export
 *   GET  /api/building-accessibility-audits/notifications           in-app notifications for the caller
 *   GET  /api/building-accessibility-audits/audit-log               latest entries + chain check (auditor, coordinator)
 *
 * Mutations reach this handler only through api/[...path].js, which applies the CSRF,
 * Origin and CORS policy (api/_lib/requestSecurity.js).
 */
import { createHmac } from 'node:crypto';
import { createRateLimiter, clientKey } from '../abuseGuard.js';
import { bearerToken } from '../firebaseToken.js';
import { resolveRole } from '../../../src/services/roleService.js';
import {
  AUDIT_SCHEMA,
  DEMO_BUILDINGS,
  GUIDED_STEPS,
  createBuildingAccessibilityAuditWorkflow,
  findPersonalKeys,
  parseBuildingsJson,
  resolveAuditJurisdiction,
  resolveAuditRole,
  resolveAuditorCredential,
} from '../../../src/services/buildingAccessibilityAuditWorkflow.js';
import { SYNTHETIC_PACK_CONFIG, parsePackConfigsJson } from '../../../src/services/buildingAccessibilityStandardsConfig.js';
import { CONFIGURED_STANDARD_PACKS } from '../../../src/data/buildingAccessibilityStandardPacks.js';
import { getProductionBuildingAuditStore, isDeployedEnv } from '../buildingAccessibilityAuditStore.js';

const ROUTE = 'building-accessibility-audits';
const ID_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_BODY_CHARS = 16000;
const MIN_PEPPER_LENGTH = 16;
const DEV_PEPPER = 'development-only-pepper-for-building-audits';
const defaultRateLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 1000 });

const STATUS_BY_CODE = Object.freeze({
  forbidden: 403,
  wrong_jurisdiction: 403,
  staff_role_required: 403,
  four_eyes: 403,
  not_independent: 403,
  credential_required: 403,
  human_required: 403,
  not_found: 404,
  unknown_observation: 404,
  conflict: 409,
  stale: 409,
  not_draft: 409,
  not_submitted: 409,
  invalid_transition: 409,
  already_resolved: 409,
  observations_unresolved: 409,
  unresolved_observations: 409,
  invalid_answers: 409,
  nothing_recorded: 409,
  standard_unavailable: 409,
  standard_changed: 409,
  too_many_observations: 409,
  media_not_masked: 409,
  record_invalid: 409,
  standards_config_invalid: 503,
  buildings_config_invalid: 503,
  pseudonymisation_not_configured: 503,
  storage_unavailable: 503,
});

/** Verified Clerk session plus server-side metadata. UI role selectors are never trusted. */
export async function defaultVerifyBuildingAuditActor(req) {
  const token = bearerToken(req.headers || {});
  if (!token) return { ok: false, status: 401, error: 'authentication_required' };
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) return { ok: false, status: 503, error: 'authentication_not_configured' };
  try {
    const { verifyToken, createClerkClient } = await import('@clerk/backend');
    const claims = await verifyToken(token, { secretKey });
    if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false, status: 401, error: 'invalid_token' };
    const user = await createClerkClient({ secretKey }).users.getUser(claims.sub);
    const appRole = resolveRole(user?.publicMetadata);
    return {
      ok: true,
      actorId: claims.sub,
      auditRole: resolveAuditRole(user?.publicMetadata, appRole),
      jurisdiction: resolveAuditJurisdiction(user?.publicMetadata, appRole),
      credentialRef: resolveAuditorCredential(user?.publicMetadata),
    };
  } catch {
    return { ok: false, status: 401, error: 'invalid_token' };
  }
}

/**
 * Pepper for pseudonymous staff references. Fails closed in production and preview:
 * missing or shorter than 16 characters means 503. Local development uses a fixed pepper.
 */
export function resolveActorPepper(env = process.env || {}) {
  const value = env.ACCESSIBILITY_AUDIT_ACTOR_PEPPER;
  if (typeof value === 'string' && value.length >= MIN_PEPPER_LENGTH) return value;
  return isDeployedEnv(env) ? null : DEV_PEPPER;
}

/** HMAC-SHA256 of the account id, written in letters only. The account id is never stored. */
export function pseudonymousStaffRef(actorId, pepper) {
  if (typeof actorId !== 'string' || !actorId || typeof pepper !== 'string' || pepper.length < MIN_PEPPER_LENGTH) throw new Error('actorId and pepper required');
  const hex = createHmac('sha256', pepper).update(`building-accessibility-audit-staff:${actorId}`).digest('hex').slice(0, 24);
  return `stf-${hex.replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))}`;
}

/**
 * Buildings: ACCESSIBILITY_AUDIT_BUILDINGS_JSON, plus the synthetic demo buildings outside
 * production and preview. An invalid setting fails closed (503 buildings_config_invalid).
 */
export function resolveBuildings(env = process.env || {}) {
  const parsed = parseBuildingsJson(env.ACCESSIBILITY_AUDIT_BUILDINGS_JSON);
  if (!parsed.ok) return parsed;
  const configured = new Set(parsed.buildings.map((b) => b.id));
  const demo = isDeployedEnv(env) ? [] : DEMO_BUILDINGS.filter((b) => !configured.has(b.id));
  return { ok: true, buildings: [...demo, ...parsed.buildings] };
}

/** Synthetic pack (development only) + bundled packs + ACCESSIBILITY_AUDIT_STANDARDS_JSON. */
export function resolvePackConfigs(env = process.env || {}) {
  const parsed = parsePackConfigsJson(env.ACCESSIBILITY_AUDIT_STANDARDS_JSON);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  return { ok: true, configs: [SYNTHETIC_PACK_CONFIG, ...CONFIGURED_STANDARD_PACKS, ...parsed.configs] };
}

function parseBody(body) {
  if (body === undefined || body === null || body === '') return {};
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_CHARS) return null;
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  return JSON.stringify(body).length > MAX_BODY_CHARS ? null : body;
}

function parseUrl(req) {
  const url = String(req.url || '');
  const [pathname, search = ''] = url.split('?');
  const segments = pathname.split('/').filter(Boolean);
  const start = segments.indexOf(ROUTE);
  const rest = start === -1 ? [] : segments.slice(start + 1);
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'path' && typeof v === 'string') query[k] = v;
  return { rest, query };
}

const fail = (res, status, code) => res.status(status).json({ ok: false, code, error: code });

function send(res, result, okStatus = 200) {
  if (result && result.ok) return res.status(okStatus).json(result);
  const code = (result && result.code) || 'request_failed';
  const status = STATUS_BY_CODE[code] || 400;
  return res.status(status).json({ ok: false, code, error: code, ...(Array.isArray(result?.errors) ? { errors: result.errors.slice(0, 20) } : {}) });
}

export function createBuildingAccessibilityAuditsHandler({
  verifyActor = defaultVerifyBuildingAuditActor,
  getStore = getProductionBuildingAuditStore,
  rateLimiter = defaultRateLimiter,
  buildings = null,
  packConfigs = null,
  env = null,
  now,
  nowMs,
} = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const environment = env || process.env || {};
    const method = String(req.method || 'GET').toUpperCase();
    const { rest, query } = parseUrl(req);

    const rate = rateLimiter.take(clientKey(req.headers || {}) || 'unknown');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return fail(res, 429, 'rate_limited');
    }
    if (method !== 'GET' && method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return fail(res, 405, 'method_not_allowed');
    }
    if (rest.some((s) => !ID_SEGMENT.test(s))) return fail(res, 400, 'invalid_path');

    const packs = packConfigs ? { ok: true, configs: packConfigs } : resolvePackConfigs(environment);
    const allowSynthetic = !isDeployedEnv(environment);
    const registry = buildings ? { ok: true, buildings } : resolveBuildings(environment);

    if (method === 'GET' && rest.length === 0) {
      // Health only: no records, no auth needed.
      const realPacks = packs.ok ? packs.configs.filter((c) => c.status !== 'synthetic').length : 0;
      return res.status(200).json({
        ok: true, service: ROUTE, status: 'healthy', schema: AUDIT_SCHEMA, elements: [...GUIDED_STEPS],
        standardsConfig: packs.ok ? 'ok' : 'invalid', realPacks, syntheticPackAllowed: allowSynthetic,
        buildingsConfig: registry.ok ? 'ok' : 'invalid', buildings: registry.ok ? registry.buildings.length : 0,
      });
    }

    const auth = await verifyActor(req);
    if (!auth || !auth.ok) return fail(res, (auth && auth.status) || 401, (auth && auth.error) || 'authentication_required');
    if (!auth.auditRole) return fail(res, 403, 'staff_role_required');
    const pepper = resolveActorPepper(environment);
    if (!pepper) return fail(res, 503, 'pseudonymisation_not_configured');
    const actor = {
      ref: pseudonymousStaffRef(auth.actorId, pepper),
      role: auth.auditRole,
      jurisdiction: auth.jurisdiction || '',
      ...(auth.credentialRef ? { credentialRef: auth.credentialRef } : {}),
    };

    let body = {};
    if (method === 'POST') {
      body = parseBody(req.body);
      if (!body) return fail(res, 400, 'invalid_body');
      const keys = findPersonalKeys(body);
      if (keys.length) return fail(res, 400, keys.some((p) => /(photo|image|picture|video|media|camera|upload|file|frame)/i.test(p.split('.').pop())) ? 'media_not_accepted' : 'personal_data_rejected');
    }

    if (!packs.ok) return fail(res, 503, 'standards_config_invalid');
    if (!registry.ok) return fail(res, 503, 'buildings_config_invalid');
    let store;
    try {
      store = await getStore();
    } catch {
      return fail(res, 503, 'storage_unavailable');
    }
    let workflow;
    try {
      workflow = createBuildingAccessibilityAuditWorkflow({
        store, buildings: registry.buildings, packConfigs: packs.configs, allowSynthetic, ...(now ? { now } : {}), ...(nowMs ? { nowMs } : {}),
      });
    } catch (err) {
      return fail(res, 503, err && err.code === 'standards_config_invalid' ? 'standards_config_invalid' : 'storage_unavailable');
    }
    const [a, b, c, d, e] = rest;

    try {
      if (method === 'GET') {
        if (a === 'me' && rest.length === 1) return send(res, await workflow.whoami(actor));
        if (a === 'standards' && rest.length === 1) return send(res, await workflow.listStandards(actor));
        if (a === 'buildings' && rest.length === 1) return send(res, await workflow.listBuildings(actor));
        if (a === 'buildings' && rest.length === 3 && c === 'history') return send(res, await workflow.buildingHistory(actor, b));
        if (a === 'audits' && rest.length === 1) return send(res, await workflow.listAudits(actor, query));
        if (a === 'audits' && rest.length === 2) return send(res, await workflow.getAudit(actor, b));
        if (a === 'audits' && rest.length === 3 && c === 'report') return send(res, await workflow.report(actor, b));
        if (a === 'notifications' && rest.length === 1) return send(res, await workflow.listNotifications(actor, query));
        if (a === 'audit-log' && rest.length === 1) return send(res, await workflow.auditLog(actor, query));
      } else {
        if (a === 'audits' && rest.length === 1) {
          const result = await workflow.createAudit(actor, body);
          return send(res, result, result.duplicate ? 200 : 201);
        }
        if (a === 'audits' && rest.length === 3) {
          if (c === 'answers') return send(res, await workflow.saveAnswers(actor, b, body));
          if (c === 'observations') {
            const result = await workflow.addObservation(actor, b, body);
            return send(res, result, result.duplicate ? 200 : 201);
          }
          if (c === 'submit') return send(res, await workflow.submit(actor, b, body));
          if (c === 'return') return send(res, await workflow.returnToDraft(actor, b, body));
          if (c === 'sign-off') return send(res, await workflow.signOff(actor, b, body));
        }
        if (a === 'audits' && rest.length === 5 && c === 'observations' && e === 'resolve') {
          return send(res, await workflow.resolveObservation(actor, b, d, body));
        }
      }
    } catch {
      return fail(res, 503, 'storage_unavailable');
    }
    return fail(res, 404, 'not_found');
  };
}

export default createBuildingAccessibilityAuditsHandler();
