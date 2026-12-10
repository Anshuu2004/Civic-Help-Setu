/**
 * Browser client for /api/illegal-dumping-hotspots (#2745). Sends the Clerk session token as a
 * bearer token and the double-submit CSRF header (src/utils/csrf.js), like the other API clients.
 */
import { withCsrfHeaders } from '../utils/csrf.js';

export const DUMPING_API_BASE = '/api/illegal-dumping-hotspots';

export class DumpingApiError extends Error {
  constructor(message, { status = 0, code = null, details = [] } = {}) {
    super(message);
    this.name = 'DumpingApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }
}

const FALLBACK = {
  0: 'The service could not be reached. Check your connection and try again. Nothing was sent.',
  401: 'Sign in to send a report or to open the staff dashboard.',
  403: 'Your account cannot do this.',
  404: 'Not found.',
  409: 'This item changed. Refresh and try again.',
  429: 'Too many requests. Wait a minute and try again.',
  503: 'The service is not available right now. Nothing was saved.',
};

export async function dumpingRequest(path = '', { method = 'GET', body, getToken, signal, fetchImpl } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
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
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  let response;
  try {
    response = await doFetch(`${DUMPING_API_BASE}${path}`, {
      method, signal, credentials: 'same-origin', headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new DumpingApiError(FALLBACK[0], { status: 0 });
  }
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = (data && typeof data.error === 'string' && data.error) || FALLBACK[response.status] || 'The request failed.';
    throw new DumpingApiError(message, { status: response.status, code: data && data.code, details: data && data.details });
  }
  return data || {};
}

/** A random id for one form submission, so a retried send is stored once. */
export function newSubmissionId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
