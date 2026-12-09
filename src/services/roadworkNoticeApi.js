/**
 * Browser client for /api/roadwork-notices (#2841). `fetchImpl` is injectable for tests.
 * Every failure becomes a NoticeApiError with a message the page can show as is.
 */

const BASE = '/api/roadwork-notices';

export class NoticeApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK', details = null } = {}) {
    super(message);
    this.name = 'NoticeApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, headers = {}, fetchImpl, signal } = {}) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new NoticeApiError('This browser cannot reach the server.');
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
    throw new NoticeApiError('Could not reach the server. Check your connection and retry.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new NoticeApiError((data && data.error) || `The server answered with status ${response.status}.`, {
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
  if (filters.status) params.set('status', filters.status);
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Parse "Road | from | to" lines into segments. Blank lines are skipped. */
export function parseSegments(textValue) {
  return String(textValue || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [road = '', from = '', to = ''] = l.split('|').map((p) => p.trim());
      return { road, from, to };
    });
}

export const listNotices = (filters, opts) => request(`/notices${buildQuery(filters)}`, opts);
export const suggestNotice = (body, opts) => request('/notices', { ...opts, method: 'POST', body });
export const getQueue = (opts) => request('/moderation/queue', opts);
export const moderateNoticeRequest = (id, body, opts) => request(`/notices/${encodeURIComponent(id)}/moderation`, { ...opts, method: 'POST', body });
