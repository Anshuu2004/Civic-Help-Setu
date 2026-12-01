import {
  JURISDICTION_SLA_RULES,
  listGrievanceSlaPlans,
  createGrievanceSlaPlan,
  confirmGrievanceResolution,
  updateOfficialSlaRule,
  getGrievanceSlaAuditLog,
} from '../../../src/services/grievanceSlaBreachPlannerService.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 40;
const rateBuckets = new Map();

function getClientKey(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

function isRateLimited(req) {
  const now = Date.now();
  const key = getClientKey(req);
  const bucket = rateBuckets.get(key) || { count: 0, resetAt: now + RATE_WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_WINDOW_MS;
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  return bucket.count > RATE_MAX;
}

function getActor(req) {
  const role = req.headers?.['x-actor-role'] || req.body?.actor?.role;
  return role ? { role: String(role) } : null;
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const action = url.pathname.replace(/^\/api\/grievance-sla-planner\/?/, '').replace(/^\/+/, '');
  return { action, searchParams: url.searchParams };
}

export default async function handler(req, res) {
  if (isRateLimited(req)) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: 'Too many requests.' });
  }

  const method = (req.method || 'GET').toUpperCase();
  const { action, searchParams } = getActionPath(req);
  const actor = getActor(req);

  try {
    if (method === 'GET' && action === 'audit-log') {
      const entries = getGrievanceSlaAuditLog({ actor });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    if (method === 'GET') {
      const grievanceId = searchParams.get('grievanceId') || '';
      const plans = listGrievanceSlaPlans({ grievanceId });
      return res.status(200).json({
        ok: true,
        rules: JURISDICTION_SLA_RULES,
        count: plans.length,
        plans,
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (method === 'POST' && (action === 'plan' || action === '')) {
      const plan = createGrievanceSlaPlan({
        grievanceId: body.grievanceId,
        serviceKey: body.serviceKey || '',
        jurisdiction: body.jurisdiction || 'National (CPGRAMS)',
        filingDate: body.filingDate,
        acknowledgementDate: body.acknowledgementDate || '',
        responseDate: body.responseDate || '',
        pausedDays: body.pausedDays ?? 0,
        pauseReason: body.pauseReason || '',
        citizenNotes: body.citizenNotes || '',
        nowMs: body.nowMs || Date.now(),
      });
      return res.status(200).json({ ok: true, plan });
    }

    if (method === 'POST' && action === 'resolve') {
      const plan = confirmGrievanceResolution({
        grievanceId: body.grievanceId,
        userConfirmed: body.userConfirmed,
        resolutionNote: body.resolutionNote || '',
      });
      return res.status(200).json({ ok: true, plan });
    }

    if (method === 'POST' && action === 'rule') {
      const rule = updateOfficialSlaRule({
        jurisdiction: body.jurisdiction,
        slaDays: body.slaDays,
        escalationAuthority: body.escalationAuthority,
        officialSourceUrl: body.officialSourceUrl || '',
        effectiveDate: body.effectiveDate,
        actor,
      });
      return res.status(200).json({ ok: true, rule });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'bad_request'),
      message: err.message || 'Grievance SLA planner request failed.',
    });
  }
}
