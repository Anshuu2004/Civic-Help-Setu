/**
 * src/services/signalOutageApi.js
 *
 * Browser client for /api/signal-outage-reports (#2743). Sends the Clerk session token
 * as a Bearer header and the double-submit CSRF header, like the other workspace clients.
 * In production the API error contract replaces handler messages with generic ones, so
 * the page also validates locally and maps status codes to plain-language messages.
 */

import { withCsrfHeaders } from '../utils/csrf.js';

export const SIGNAL_OUTAGE_API = '/api/signal-outage-reports';

const STATUS_MESSAGES = Object.freeze({
  0: 'Could not reach the report service. Check your connection and try again.',
  401: 'Sign in to use this service.',
  403: 'You do not have access to this.',
  404: 'Not found. Refresh and try again.',
  409: 'This changed since you loaded it. Refresh and try again.',
  413: 'The request is too large.',
  422: 'Remove names, phone numbers, e-mail addresses, vehicle numbers and other personal details.',
  429: 'Too many requests. Wait a minute and try again.',
  503: 'The report service is not available right now. Nothing was changed; try again later.',
});

export class SignalOutageApiError extends Error {
  constructor(message, { status = 0, code = null, details = [] } = {}) {
    super(message);
    this.name = 'SignalOutageApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function signalOutageRequest(path = '', { method = 'GET', body, getToken, signal, fetchImpl = globalThis.fetch } = {}) {
  const token = typeof getToken === 'function' ? await getToken() : null;
  let response;
  try {
    response = await fetchImpl(`${SIGNAL_OUTAGE_API}${path}`, {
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
    throw new SignalOutageApiError(STATUS_MESSAGES[0], { status: 0, code: 'ERR_NETWORK' });
  }
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const details = data && Array.isArray(data.details) ? data.details.filter((d) => typeof d === 'string') : [];
    const handlerMessage = data && typeof data.error === 'string' && data.error && data.errorVersion === undefined ? data.error : null;
    const message = handlerMessage || STATUS_MESSAGES[response.status] || (data && typeof data.message === 'string' ? data.message : 'The request failed. Try again.');
    throw new SignalOutageApiError(message, { status: response.status, code: data && typeof data.code === 'string' ? data.code : null, details });
  }
  return data;
}

/** 32 hex characters; the server derives the report id from it, so a retry is not a duplicate. */
export function newClientRequestId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID().replace(/-/g, '');
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, '0').slice(0, 32);
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Value for <input type="datetime-local"> in the device's local time. */
export function toLocalInputValue(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Local datetime-local value to a UTC ISO string without milliseconds, or null. */
export function localInputToUtcIso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
}
