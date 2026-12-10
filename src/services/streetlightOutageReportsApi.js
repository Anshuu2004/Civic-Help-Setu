/**
 * Browser client for /api/streetlight-outage-reports (#2744). Same request pattern as
 * the other API clients: same-origin credentials, CSRF header from the cookie when one
 * exists, and a Clerk bearer token for signed-in calls.
 *
 * The browser keeps only tracking codes (no personal data) in localStorage so a citizen
 * can check status later and see what changed since the last check.
 */
import { withCsrfHeaders } from '../utils/csrf.js';

export const STREETLIGHT_API_BASE = '/api/streetlight-outage-reports';
export const TRACKING_STORAGE_KEY = 'civic.streetlightOutageTracking.v1';
const MAX_TRACKED = 20;
const TRACKING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // letters only, no I, L or O
const TRACKING_CODE_RE = /^SL-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}$/;

const STATUS_MESSAGES = {
  401: 'Sign in to continue. Nothing was saved.',
  403: 'Your account does not have permission for this action.',
  404: 'Not found. Check the tracking code and try again.',
  409: 'This outage changed or the action does not fit its current status. Reload and try again.',
  429: 'Too many requests. Wait a minute and try again.',
  503: 'The streetlight service is not available right now. Nothing was saved.',
};

export class StreetlightApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'StreetlightApiError';
    this.status = status;
    this.code = code || null;
  }
}

/** Calls the API and returns parsed JSON, or throws StreetlightApiError with a plain-language message. */
export async function streetlightRequest(path = '', { method = 'GET', body, getToken, signal } = {}) {
  const token = typeof getToken === 'function' ? await getToken() : null;
  let response;
  try {
    response = await fetch(`${STREETLIGHT_API_BASE}${path}`, {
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
    throw new StreetlightApiError('Could not reach the streetlight service. Check your connection and try again.', 0, 'network');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const serverText = data && typeof data.error === 'string' ? data.error : '';
    const message = (response.status === 400 || response.status === 409) && serverText ? serverText : STATUS_MESSAGES[response.status] || serverText || 'The streetlight service returned an error.';
    throw new StreetlightApiError(message, response.status, data && data.code);
  }
  if (!data || typeof data !== 'object') throw new StreetlightApiError('The streetlight service sent an unreadable answer.', response.status, 'bad_response');
  return data;
}

/** New random tracking code such as SL-ABCD-EFGH-JKMN-PQRS. */
export function createTrackingCode(randomValues = (arr) => globalThis.crypto.getRandomValues(arr)) {
  const bytes = randomValues(new Uint8Array(16));
  const letters = Array.from(bytes, (b) => TRACKING_ALPHABET[b % TRACKING_ALPHABET.length]).join('');
  return `SL-${letters.slice(0, 4)}-${letters.slice(4, 8)}-${letters.slice(8, 12)}-${letters.slice(12, 16)}`;
}

export function normaliseTrackingCode(value) {
  const code = String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  return TRACKING_CODE_RE.test(code) ? code : null;
}

/** Value for <input type="datetime-local"> in the browser's local time. */
export function toLocalInputValue(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Converts a datetime-local value (local time) to a UTC ISO string, or null. */
export function localInputToUtcIso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Saved tracking codes: [{ code, seenEvents }]. Never throws. */
export function loadTrackedReports(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(TRACKING_STORAGE_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((t) => t && normaliseTrackingCode(t.code)).map((t) => ({ code: t.code, seenEvents: Number.isInteger(t.seenEvents) ? t.seenEvents : 0 })).slice(0, MAX_TRACKED)
      : [];
  } catch {
    return [];
  }
}

export function saveTrackedReports(list, storage = globalThis.localStorage) {
  const clean = list.filter((t) => normaliseTrackingCode(t.code)).slice(0, MAX_TRACKED).map((t) => ({ code: t.code, seenEvents: t.seenEvents || 0 }));
  try {
    storage.setItem(TRACKING_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // storage full or blocked: the list still works for this visit
  }
  return clean;
}

export const STATUS_LABELS = Object.freeze({
  open_unconfirmed: 'Waiting for verification',
  confirmed: 'Verified outage',
  dismissed: 'Closed without repair',
  resolved: 'Repaired',
});
export const STAGE_LABELS = Object.freeze({
  awaiting_crew: 'Waiting for a repair crew',
  crew_assigned: 'Crew assigned',
  repair_in_progress: 'Repair in progress',
});
export const BAND_LABELS = Object.freeze({
  urgent: 'Urgent',
  high: 'High',
  elevated: 'Critical location',
  normal: 'Normal',
  closed: 'Closed',
});
export const STATE_LABELS = Object.freeze({ off: 'Off', flickering: 'Flickering', dim: 'Dim' });

export const humanise = (value) => String(value || '').replace(/_/g, ' ');
