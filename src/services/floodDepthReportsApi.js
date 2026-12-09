/**
 * Browser client for /api/flood-depth-reports (#2748).
 *
 * Every call is same-origin and sends the CSRF header when a CSRF cookie exists
 * (src/utils/csrf.js). Signed-in calls add the Clerk session token as a Bearer token.
 * Errors are thrown as FloodApiError with the HTTP status and the API's error code, so
 * the page can show a translated message. Nothing is retried automatically.
 */

import { withCsrfHeaders } from '../utils/csrf.js';

const BASE = '/api/flood-depth-reports';

export class FloodApiError extends Error {
  constructor(status, code, details) {
    super(code || `http_${status}`);
    this.name = 'FloodApiError';
    this.status = status;
    this.code = code || null;
    this.details = Array.isArray(details) ? details : [];
  }
}

/** Translation key for an API failure (see floodReportingI18n.js `api.*`). */
export function floodApiErrorKey(error) {
  if (!error || typeof error.status !== 'number' || error.status === 0) return 'api.unavailable';
  if (['correction_exceeds_evidence', 'correction_to_none_use_reject'].includes(error.code)) return `api.${error.code}`;
  if (error.status === 401) return 'api.unauthenticated';
  if (error.status === 403) return 'api.forbidden';
  if (error.status === 404) return 'api.not_found';
  if (error.status === 409) return 'api.conflict';
  if (error.status === 429) return 'api.rate_limited';
  if (error.status === 400 || error.status === 422) return 'api.invalid';
  return 'api.unavailable';
}

export function newIdempotencyKey() {
  const rnd = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `flood-${rnd}`;
}

export function createFloodDepthReportsClient({ getToken = null, fetchImpl = null } = {}) {
  const doFetch = (...args) => (fetchImpl || globalThis.fetch)(...args);

  async function request(path, { method = 'GET', body, auth = false, locale, idempotencyKey, query } = {}) {
    const params = new URLSearchParams();
    if (locale) params.set('locale', locale);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    const qs = params.toString();
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    if (auth) {
      const token = typeof getToken === 'function' ? await getToken() : null;
      if (!token) throw new FloodApiError(401, 'unauthenticated');
      headers.Authorization = `Bearer ${token}`;
    }
    let response;
    try {
      response = await doFetch(`${BASE}${path}${qs ? `?${qs}` : ''}`, {
        method,
        credentials: 'same-origin',
        headers: method === 'GET' ? headers : withCsrfHeaders(headers),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new FloodApiError(0, 'network_error');
    }
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) throw new FloodApiError(response.status, data && data.error, data && data.details);
    return data;
  }

  return {
    getMeta: (locale) => request('', { locale }),
    listAdvisories: (locale) => request('/advisories', { locale }),
    listNotifications: (locale, areaId) => request('/notifications', { locale, query: { areaId } }),
    getReportStatus: (id, locale) => request(`/reports/${encodeURIComponent(id)}/status`, { locale }),
    submitReport: (report, { locale, idempotencyKey } = {}) =>
      request('/reports', { method: 'POST', body: report, auth: true, locale, idempotencyKey }),
    getDashboard: (locale, { areaId, cursor } = {}) => request('/dashboard', { auth: true, locale, query: { areaId, cursor } }),
    decide: (id, body, locale) => request(`/assessments/${encodeURIComponent(id)}/decision`, { method: 'POST', body, auth: true, locale }),
    correct: (id, body, locale) => request(`/assessments/${encodeURIComponent(id)}/correction`, { method: 'POST', body, auth: true, locale }),
    addReading: (body, locale) => request('/readings', { method: 'POST', body, auth: true, locale }),
    reassess: (areaId, locale) => request(`/areas/${encodeURIComponent(areaId)}/reassess`, { method: 'POST', body: {}, auth: true, locale }),
  };
}
