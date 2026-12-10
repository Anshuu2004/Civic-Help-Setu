/**
 * Browser client for /api/tree-health-reports (#2747). Same request pattern as
 * src/services/bottleneckFeedbackApi.js: same-origin credentials, the double-submit CSRF header
 * and, when signed in, the Clerk session token as a Bearer header.
 */
import { withCsrfHeaders } from '../utils/csrf.js';
import { REPORTABLE_ISSUES, REPORT_EXPOSURES } from './treeHealthReportWorkflow.js';

export const TREE_HEALTH_API = '/api/tree-health-reports';

export class TreeHealthApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'TreeHealthApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }
}

const buildQuery = (query) => {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
};

/**
 * @param {string} path e.g. '', 'public', 'reports', `cases/${id}/actions`
 * @param {{ method?: string, body?: object, query?: object, getToken?: Function|null, signal?: AbortSignal, fetchImpl?: Function }} [options]
 */
export async function treeHealthRequest(path = '', { method = 'GET', body, query, getToken, signal, fetchImpl } = {}) {
  let token = null;
  if (typeof getToken === 'function') {
    try {
      token = await getToken();
    } catch {
      token = null;
    }
  }
  const doFetch = fetchImpl || globalThis.fetch;
  let response;
  try {
    response = await doFetch(`${TREE_HEALTH_API}${path ? `/${path}` : ''}${buildQuery(query)}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: withCsrfHeaders({
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new TreeHealthApiError(0, 'network', 'Network error');
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new TreeHealthApiError(response.status, payload?.code || `http_${response.status}`, payload?.error || 'Request failed', payload?.details);
  }
  return payload;
}

/** Message-catalog key for an error, so the page can show it in the reader's language. */
export function errorMessageKey(err) {
  if (!err) return 'error.generic';
  if (err.code === 'personal_data_rejected') return 'error.personalData';
  if (err.code === 'storage_unavailable' || err.code === 'storage_full') return 'error.storage';
  if (err.code === 'auth_unavailable') return 'error.authUnavailable';
  if (err.code === 'stale_case' || err.code === 'conflict') return 'error.stale';
  if (err.code === 'four_eyes_required') return 'error.fourEyes';
  if (err.code === 'network') return 'error.network';
  if (err.status === 401) return 'error.signIn';
  if (err.status === 403) return 'error.forbidden';
  if (err.status === 409) return 'error.conflict';
  if (err.status === 429) return 'error.rateLimited';
  if (err.status === 400) return 'error.invalid';
  return 'error.generic';
}

/**
 * Report id for one submission. Letters only: the server rejects runs of ten digits as possible
 * phone numbers. Generated when the person presses Send, never during render.
 */
export function newReportId(randomValues = (arr) => globalThis.crypto.getRandomValues(arr)) {
  const bytes = randomValues(new Uint8Array(20));
  return `rep-${Array.from(bytes, (b) => String.fromCharCode(97 + (b % 26))).join('')}`;
}

/** OpenStreetMap link for a position (opens in a new tab; no map library is bundled). */
export function osmLink(location, zoom = 18) {
  if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lon)) return null;
  return `https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lon}#map=${zoom}/${location.lat}/${location.lon}`;
}

/** Client-side checks mirror the server so people get fast, specific messages. Returns error keys by field. */
export function checkTreeReportForm(values) {
  const errors = {};
  if (!REPORTABLE_ISSUES.includes(values.issue)) errors.issue = 'form.err.issue';
  if (!REPORT_EXPOSURES.includes(values.exposure)) errors.exposure = 'form.err.exposure';
  const hasLat = String(values.lat).trim() !== '';
  const hasLon = String(values.lon).trim() !== '';
  if (hasLat || hasLon) {
    const lat = Number(values.lat);
    const lon = Number(values.lon);
    if (!hasLat || !hasLon || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      errors.location = 'form.err.coordinates';
    }
  } else if (!values.treeCode) {
    errors.location = 'form.err.location';
  }
  if (values.safety !== true) errors.safety = 'form.err.safety';
  return errors;
}

export function buildTreeReportBody(values, { jurisdictionId, reportId }) {
  const hasLocation = String(values.lat).trim() !== '' && String(values.lon).trim() !== '';
  return {
    reportId,
    jurisdictionId,
    declaredIssue: values.issue,
    exposure: values.exposure,
    safetyAcknowledged: true,
    ...(values.treeCode ? { treeCode: values.treeCode } : {}),
    ...(hasLocation ? { location: { lat: Number(values.lat), lon: Number(values.lon) } } : {}),
    ...(values.ward ? { ward: values.ward } : {}),
    ...(values.signs.length ? { observedSigns: [...values.signs] } : {}),
  };
}
