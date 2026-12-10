/**
 * Browser client for /api/public-asset-damage (#2749).
 *
 * Same request pattern as the other API-backed pages: same-origin credentials, the
 * double-submit CSRF header from src/utils/csrf.js, and a Clerk session token as a
 * Bearer header when the person is signed in.
 */

import { withCsrfHeaders } from '../utils/csrf.js';

const BASE = '/api/public-asset-damage';

export class PublicAssetApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'PublicAssetApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }
}

function toQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function padRequest(path, { method = 'GET', body, query, getToken, signal } = {}) {
  let token = null;
  if (typeof getToken === 'function') {
    try {
      token = await getToken();
    } catch {
      token = null;
    }
  }
  const headers = withCsrfHeaders({
    Accept: 'application/json',
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  let response;
  try {
    response = await fetch(`${BASE}${path}${toQuery(query)}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new PublicAssetApiError(0, 'ERR_NETWORK', 'The network request failed.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new PublicAssetApiError(response.status, (data && data.code) || 'ERR_HTTP', (data && data.error) || 'Request failed.', data && data.details);
  }
  return data;
}

const enc = encodeURIComponent;

export const publicAssetDamageApi = {
  registry: ({ assetClass, jurisdiction } = {}, opts = {}) => padRequest('/registry', { ...opts, query: { assetClass, jurisdiction, limit: 50 } }),
  submit: (payload, opts = {}) => padRequest('/reports', { ...opts, method: 'POST', body: payload }),
  myReports: (opts = {}) => padRequest('/my-reports', opts),
  citizenAction: (reportId, type, payload, opts = {}) => padRequest(`/reports/${enc(reportId)}/${type === 'appeal' ? 'appeal' : 'reopen'}`, { ...opts, method: 'POST', body: payload }),
  staffQueue: ({ status, cursor } = {}, opts = {}) => padRequest('/reports', { ...opts, query: { status, cursor, limit: 20 } }),
  staffReport: (reportId, opts = {}) => padRequest(`/reports/${enc(reportId)}`, opts),
  staffAction: (reportId, payload, opts = {}) => padRequest(`/reports/${enc(reportId)}/actions`, { ...opts, method: 'POST', body: payload }),
  merge: (reportId, payload, opts = {}) => padRequest(`/reports/${enc(reportId)}/merge`, { ...opts, method: 'POST', body: payload }),
  staffNotifications: (opts = {}) => padRequest('/notifications', { ...opts, query: { limit: 10 } }),
};

/** Maps an API error to a text key in publicAssetDamageI18n.js. */
export function errorTextKey(err) {
  if (!(err instanceof PublicAssetApiError)) return 'error';
  if (err.code === 'ERR_PERSONAL_DATA') return 'errPersonal';
  if (err.code === 'ERR_VERSION_CONFLICT') return 'conflict';
  if (err.code === 'ERR_VALIDATION') return 'errInvalid';
  if (err.status === 401) return 'errAuth';
  if (err.status === 403) return 'errForbidden';
  if (err.status === 429) return 'errRate';
  if (err.status === 503 || err.status === 0) return 'errUnavailable';
  return 'error';
}

/** Id for an idempotent retry of the same form submission. */
export function newClientRequestId() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
