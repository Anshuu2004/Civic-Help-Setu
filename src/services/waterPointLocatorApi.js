/**
 * Browser client for /api/water-point-locator (#2839). `fetchImpl` is injectable for tests.
 * Every failure becomes a LocatorApiError with a message the page can show as is.
 */

const BASE = '/api/water-point-locator';

export class LocatorApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK', details = null } = {}) {
    super(message);
    this.name = 'LocatorApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, headers = {}, fetchImpl, signal } = {}) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new LocatorApiError('This browser cannot reach the server.');
  let response;
  try {
    response = await doFetch(`${BASE}${path}`, {
      method,
      signal,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new LocatorApiError('Could not reach the server. Check your connection and retry.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new LocatorApiError((data && data.error) || `The server answered with status ${response.status}.`, {
      status: response.status,
      code: (data && data.code) || 'HTTP_ERROR',
      details: data && data.details,
    });
  }
  return data;
}

export function buildQuery(filters = {}) {
  const params = new URLSearchParams();
  if (filters.ward) params.set('ward', filters.ward);
  if (filters.query) params.set('q', filters.query);
  if (filters.type) params.set('type', filters.type);
  if (filters.openNow) params.set('openNow', '1');
  if (filters.accessibleOnly) params.set('accessible', '1');
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const listPoints = (filters, opts) => request(`/points${buildQuery(filters)}`, opts);
export const suggestPoint = (body, opts) => request('/points', { ...opts, method: 'POST', body });
export const reportStatus = (id, body, opts) => request(`/points/${encodeURIComponent(id)}/reports`, { ...opts, method: 'POST', body });
export const getQueue = (opts) => request('/moderation/queue', opts);
export const moderatePointRequest = (id, body, opts) => request(`/points/${encodeURIComponent(id)}/moderation`, { ...opts, method: 'POST', body });
export const moderateReportRequest = (id, reportId, body, opts) =>
  request(`/points/${encodeURIComponent(id)}/reports/${encodeURIComponent(reportId)}/moderation`, { ...opts, method: 'POST', body });
