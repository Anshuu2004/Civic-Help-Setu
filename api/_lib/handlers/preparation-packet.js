import {
  buildApplicationPreparationPacket,
  formatPrintablePacketText,
  publishOfficialPacketTemplate,
  getPacketAuditLog,
} from '../../../src/services/applicationPreparationPacketService.js';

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
  const action = url.pathname.replace(/^\/api\/preparation-packet\/?/, '').replace(/^\/+/, '');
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
      const entries = getPacketAuditLog({ actor });
      return res.status(200).json({ ok: true, count: entries.length, entries });
    }

    if (method === 'GET') {
      const serviceId = searchParams.get('serviceId') || '';
      const packet = buildApplicationPreparationPacket({ serviceId });
      return res.status(200).json({ ok: true, packet, printableText: formatPrintablePacketText(packet) });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (method === 'POST' && (action === 'generate' || action === '')) {
      const packet = buildApplicationPreparationPacket({
        serviceId: body.serviceId || '',
        checkedDocuments: body.checkedDocuments || [],
        citizenNotes: body.citizenNotes || '',
      });
      return res.status(200).json({ ok: true, packet, printableText: formatPrintablePacketText(packet) });
    }

    if (method === 'POST' && action === 'template') {
      const result = publishOfficialPacketTemplate({
        serviceId: body.serviceId,
        officialGuidanceNote: body.officialGuidanceNote || '',
        actor,
      });
      return res.status(200).json({ ok: true, ...result });
    }

    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    const status = err.status || 400;
    return res.status(status).json({
      error: err.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'bad_request'),
      message: err.message || 'Preparation packet request failed.',
    });
  }
}
