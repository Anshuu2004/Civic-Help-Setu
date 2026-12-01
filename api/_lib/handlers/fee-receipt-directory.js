import {
  listFeeReceiptDirectory,
  reportFeeOrReceiptDiscrepancy,
  listFeeDiscrepancyReports,
  moderateFeeDiscrepancyReport,
  getFeeDirectoryAuditLog,
} from '../../../src/services/feeReceiptDirectoryService.js';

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
  const jurisdiction = req.headers?.['x-actor-jurisdiction'] || req.body?.actor?.jurisdiction;
  return role ? { role: String(role), jurisdiction: jurisdiction ? String(jurisdiction) : undefined } : null;
}

function getActionPath(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const action = url.pathname.replace(/^\/api\/fee-receipt-directory\/?/, '').replace(/^\/+/, '');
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
      const entries = getFeeDirectoryAuditLog({ actor });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    if (method === 'GET' && action === 'reports') {
      const serviceId = searchParams.get('serviceId') || '';
      const status = searchParams.get('status') || 'all';
      const reports = listFeeDiscrepancyReports({ serviceId, status });
      return res.status(200).json({ ok: true, count: reports.length, reports });
    }

    if (method === 'GET') {
      const search = searchParams.get('search') || '';
      const jurisdiction = searchParams.get('jurisdiction') || 'all';
      const entries = listFeeReceiptDirectory({ search, jurisdiction });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (method === 'POST' && (action === 'report' || action === '')) {
      const report = reportFeeOrReceiptDiscrepancy({
        serviceId: body.serviceId,
        jurisdiction: body.jurisdiction || 'National',
        discrepancyType: body.discrepancyType,
        reportedAmountInr: body.reportedAmountInr ?? null,
        paymentChannel: body.paymentChannel || '',
        description: body.description,
      });
      return res.status(200).json({ ok: true, report });
    }

    if (method === 'POST' && action === 'moderate') {
      const report = moderateFeeDiscrepancyReport({
        reportId: body.reportId,
        status: body.status,
        moderatorNote: body.moderatorNote || '',
        actor,
      });
      return res.status(200).json({ ok: true, report });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'bad_request'),
      message: err.message || 'Fee receipt directory request failed.',
    });
  }
}
