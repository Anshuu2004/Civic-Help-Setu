import { requirePermission, actorLabel } from './accessControl';
import { safeHttpUrl } from '../utils/safeContent';

/**
 * Official application-link health check (admin only).
 *
 * What it can and cannot do: this app is a browser-only Vite frontend with no server-side
 * capability for fetching other sites. A browser can read the status and final address of another
 * site only when that site allows it (CORS). Most government portals do not, so for them the honest
 * result is "unable to verify", never "down". The check sends one plain GET, with no cookies, no
 * credentials and no form data, and never signs in.
 *
 * Statuses:
 *   reachable   the portal answered with a success status at the same address
 *   redirected  the portal answered but the final address differs; needs an admin decision
 *   unavailable the portal answered with a clear error status (404, 410, 5xx ...)
 *   unverified  the browser could not tell (CORS, network error, timeout). The admin can open the
 *               link and record what they saw by hand.
 *   invalid     not an http(s) address; never checked
 *
 * A redirect is never written back to the service record. It stays "needs review" until an admin
 * records a decision.
 */

const STORAGE_KEY = 'civicbridge_link_health_v1';
export const DEFAULT_TIMEOUT_MS = 8000;
export const MAX_RETRY_ATTEMPTS = 3;
export const MAX_REVIEW_HISTORY = 50;

export const LINK_STATUS = {
  reachable: { label: 'Reachable', tone: 'ok', note: 'The portal responded normally. Responding alone does not confirm official authority—verify the page manually.' },
  redirected: { label: 'Moved - needs review', tone: 'warn', note: 'The link now leads to a different address. Check it before changing the guide.' },
  unavailable: { label: 'Not working', tone: 'bad', note: 'The portal answered with an error. Open it yourself to confirm.' },
  unverified: { label: 'Unable to verify', tone: 'neutral', note: 'This browser cannot check this portal. That does not mean it is down. Open the link and record what you see.' },
  invalid: { label: 'Not a web link', tone: 'bad', note: 'Only http and https addresses can be checked.' },
};

export const LINK_REVIEW_STATUS = {
  unreviewed: { label: 'Unreviewed', tone: 'neutral', note: 'Not yet reviewed by a maintainer.' },
  'needs-review': { label: 'Needs review', tone: 'warn', note: 'Flagged for manual maintainer verification before relying on this link.' },
  verified: { label: 'Verified', tone: 'ok', note: 'Manually verified by a maintainer. Periodic re-checks are still required.' },
};

export const VALID_REVIEW_STATUSES = ['needs-review', 'verified'];
export const MANUAL_OUTCOMES = ['reachable', 'redirected', 'unavailable'];

/** Statuses worth trying again later (a temporary problem, not an answer about the portal). */
export const isRetryable = (status) => status === 'unverified';

const getStorage = (customStorage) => {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    return null;
  }
  return null;
};

const stripFragment = (value) => value.split('#')[0];

/** Compares two addresses ignoring a trailing slash, the #fragment and upper/lower case of the host. */
export const sameDestination = (a, b) => {
  try {
    const x = new URL(stripFragment(a));
    const y = new URL(stripFragment(b));
    const path = (u) => (u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '');
    return x.protocol === y.protocol && x.host === y.host && path(x) === path(y) && x.search === y.search;
  } catch {
    return false;
  }
};

const record = (url, status, extra = {}, now = new Date()) => {
  const iso = now.toISOString();
  return {
    url,
    originalUrl: extra.originalUrl ?? url,
    status,
    checkedAt: iso,
    lastCheckedAt: iso,
    redirectedTo: null,
    httpStatus: null,
    reviewed: false,
    reviewStatus: 'needs-review',
    manualOutcome: null,
    method: 'automatic',
    ...extra,
  };
};

/**
 * Runs one check. Never throws and never claims "unavailable" without a readable error status.
 * @param {string} rawUrl
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, now?: Date }} [options]
 */
export const checkLink = async (rawUrl, { fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS, now = new Date() } = {}) => {
  const rawSlice = typeof rawUrl === 'string' ? rawUrl.trim().slice(0, 200) : '';
  const url = safeHttpUrl(rawUrl);
  if (!url) return record('', 'invalid', { originalUrl: rawSlice }, now);

  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return record(url, 'unverified', { reason: 'no-fetch', originalUrl: url }, now);

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      resolve('timeout');
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([
      doFetch(url, {
        method: 'GET',
        mode: 'cors',
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller ? controller.signal : undefined,
      }),
      timeout,
    ]);
    if (response === 'timeout') return record(url, 'unverified', { reason: 'timeout', originalUrl: url }, now);
    if (!response || typeof response.status !== 'number' || response.type === 'opaque' || response.status === 0) {
      return record(url, 'unverified', { reason: 'opaque', originalUrl: url }, now);
    }
    const httpStatus = response.status;
    const finalUrl = safeHttpUrl(response.url || '');
    if (httpStatus >= 400) {
      // 401/403/407/429 mean the portal wants a login or is limiting requests: not evidence it is gone.
      if ([401, 403, 407, 429].includes(httpStatus)) {
        return record(url, 'unverified', { httpStatus, reason: 'restricted', originalUrl: url }, now);
      }
      return record(url, 'unavailable', { httpStatus, originalUrl: url }, now);
    }
    if (httpStatus >= 300) return record(url, 'unverified', { httpStatus, reason: 'unexpected', originalUrl: url }, now);
    if (finalUrl && !sameDestination(url, finalUrl)) {
      return record(url, 'redirected', { httpStatus, redirectedTo: finalUrl, originalUrl: url }, now);
    }
    return record(url, 'reachable', { httpStatus, originalUrl: url }, now);
  } catch {
    // CORS refusals, DNS and offline errors all look the same to a browser, so none proves the portal is down.
    return record(url, 'unverified', { reason: 'blocked-or-network', originalUrl: url }, now);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Retries only temporary "unable to verify" outcomes, capped at MAX_RETRY_ATTEMPTS
 * to avoid high-volume automated probing against official portals.
 */
export const checkLinkWithRetry = async (rawUrl, options = {}, attempts = 2) => {
  const maxAttempts = Math.min(Math.max(1, Number(attempts) || 1), MAX_RETRY_ATTEMPTS);
  let result = await checkLink(rawUrl, options);
  for (let i = 1; i < maxAttempts && isRetryable(result.status); i += 1) {
    result = await checkLink(rawUrl, options);
  }
  return result;
};

export const getLinkHealthRecords = (customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const persist = (storage, all) => {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the result is still returned to the caller */
  }
};

const cleanNote = (note) => (typeof note === 'string' ? note.trim().slice(0, 300) : '');

const appendHistory = (existing, entry) => {
  const prev = Array.isArray(existing?.reviewHistory) ? existing.reviewHistory : [];
  return [...prev, entry].slice(-MAX_REVIEW_HISTORY);
};

const resolveReviewStatusForSave = (result, existing) => {
  if (result.reviewStatus && VALID_REVIEW_STATUSES.includes(result.reviewStatus)) {
    return result.reviewStatus;
  }
  if (result.method === 'manual') {
    return result.status === 'reachable' ? 'verified' : 'needs-review';
  }
  if (result.status === 'redirected' || result.status === 'unavailable' || result.status === 'invalid') {
    return 'needs-review';
  }
  // Automatic reachability (HTTP 200) or CORS-unverified must never promote a link to "verified".
  return existing?.reviewStatus === 'verified' ? 'verified' : 'needs-review';
};

/** Saves a check result against a service. Admin only. Redirects and automated checks never auto-verify an unreviewed link. */
export const saveLinkCheck = (serviceId, result, customStorage) => {
  requirePermission('links.check');
  if (!serviceId || !result) throw new Error('A service and a result are required.');
  const storage = getStorage(customStorage);
  const all = getLinkHealthRecords(storage);
  const key = String(serviceId);
  const existing = all[key];
  const checkedAt = result.checkedAt || new Date().toISOString();
  const originalUrl =
    existing?.originalUrl ||
    safeHttpUrl(result.originalUrl || result.url) ||
    (typeof (result.originalUrl ?? result.url) === 'string' ? String(result.originalUrl ?? result.url).trim().slice(0, 200) : '');
  const reviewStatus = resolveReviewStatusForSave(result, existing);
  const actor = actorLabel();
  const note = cleanNote(result.reviewNote);
  const reviewed = result.status === 'redirected' ? reviewStatus === 'verified' && result.reviewed !== false : reviewStatus === 'verified';

  const historyEntry = {
    timestamp: result.reviewedAt || checkedAt,
    action: result.action || (result.method === 'manual' ? 'manual-check' : 'automatic-check'),
    linkStatus: result.status || null,
    reviewStatus,
    manualOutcome: result.manualOutcome ?? (result.method === 'manual' ? result.status : null),
    originalUrl,
    redirectedTo: result.redirectedTo || null,
    actor,
    note,
  };

  const entry = {
    ...result,
    originalUrl,
    checkedAt,
    lastCheckedAt: checkedAt,
    checkedBy: actor,
    reviewStatus,
    reviewed,
    manualOutcome: result.manualOutcome ?? existing?.manualOutcome ?? null,
    reviewNote: note || existing?.reviewNote || '',
    reviewedBy: result.reviewedBy ?? (reviewStatus === 'verified' ? existing?.reviewedBy || actor : existing?.reviewedBy || null),
    reviewedAt: result.reviewedAt ?? (reviewStatus === 'verified' ? existing?.reviewedAt || checkedAt : existing?.reviewedAt || null),
    lastReviewedAt: result.reviewedAt ?? (reviewStatus === 'verified' ? existing?.lastReviewedAt || checkedAt : existing?.lastReviewedAt || null),
    reviewHistory: appendHistory(existing, historyEntry),
  };

  all[key] = entry;
  persist(storage, all);
  return entry;
};

/**
 * Records what an admin saw after opening the link themselves. `outcome` is one of
 * reachable | redirected | unavailable. For "redirected", the address they ended up on is required.
 */
export const recordManualCheck = (
  serviceId,
  url,
  outcome,
  { destination = '', note = '', reviewStatus, now = new Date() } = {},
  customStorage,
) => {
  requirePermission('links.check');
  const safe = safeHttpUrl(url);
  if (!safe) throw new Error('Only http and https links can be checked.');
  if (!MANUAL_OUTCOMES.includes(outcome)) throw new Error('Choose what you saw.');
  if (reviewStatus !== undefined && !VALID_REVIEW_STATUSES.includes(reviewStatus)) {
    throw new Error('Review status must be needs-review or verified.');
  }
  if (reviewStatus === 'verified' && outcome === 'unavailable') {
    throw new Error('An unavailable link cannot be marked as verified.');
  }

  let redirectedTo = null;
  if (outcome === 'redirected') {
    redirectedTo = safeHttpUrl(destination);
    if (!redirectedTo) throw new Error('Enter the web address you ended up on.');
  }

  const nextReviewStatus = reviewStatus ?? (outcome === 'reachable' ? 'verified' : 'needs-review');
  const iso = now.toISOString();
  const actor = actorLabel();

  return saveLinkCheck(
    serviceId,
    record(
      safe,
      outcome,
      {
        originalUrl: safe,
        redirectedTo,
        method: 'manual',
        manualOutcome: outcome,
        reviewStatus: nextReviewStatus,
        reviewNote: cleanNote(note),
        reviewed: outcome === 'redirected' ? false : nextReviewStatus === 'verified',
        reviewedAt: nextReviewStatus === 'verified' ? iso : null,
        reviewedBy: nextReviewStatus === 'verified' ? actor : null,
        action: 'manual-check',
      },
      now,
    ),
    customStorage,
  );
};

/**
 * Explicitly marks a link's maintainer review status (`needs-review` or `verified`),
 * preserving the original source URL and appending to reviewHistory.
 */
export const markLinkReviewStatus = (
  serviceId,
  rawUrl,
  reviewStatus,
  { manualOutcome = null, destination = '', note = '', now = new Date() } = {},
  customStorage,
) => {
  requirePermission('links.check');
  if (!serviceId) throw new Error('A service link key is required.');
  if (!VALID_REVIEW_STATUSES.includes(reviewStatus)) {
    throw new Error('Review status must be needs-review or verified.');
  }
  if (manualOutcome !== null && manualOutcome !== undefined && !MANUAL_OUTCOMES.includes(manualOutcome)) {
    throw new Error('Manual outcome must be reachable, redirected, or unavailable.');
  }

  const storage = getStorage(customStorage);
  const all = getLinkHealthRecords(storage);
  const key = String(serviceId);
  const existing = all[key];
  const iso = now.toISOString();
  const actor = actorLabel();
  const trimmedRaw = typeof rawUrl === 'string' ? rawUrl.trim().slice(0, 200) : '';
  const safe = safeHttpUrl(rawUrl);

  if (!safe) {
    if (reviewStatus === 'verified') {
      throw new Error('Only valid http and https links can be marked as verified.');
    }
    const originalUrl = existing?.originalUrl || trimmedRaw;
    const entry = {
      ...(existing || {}),
      url: '',
      originalUrl,
      status: 'invalid',
      checkedAt: existing?.checkedAt || iso,
      lastCheckedAt: existing?.lastCheckedAt || iso,
      checkedBy: existing?.checkedBy || actor,
      redirectedTo: null,
      httpStatus: null,
      method: existing?.method || 'manual',
      manualOutcome: null,
      reviewStatus: 'needs-review',
      reviewed: false,
      reviewedBy: actor,
      reviewedAt: iso,
      lastReviewedAt: iso,
      reviewNote: cleanNote(note) || existing?.reviewNote || '',
      reviewHistory: appendHistory(existing, {
        timestamp: iso,
        action: 'status-change',
        linkStatus: 'invalid',
        reviewStatus: 'needs-review',
        manualOutcome: null,
        originalUrl,
        redirectedTo: null,
        actor,
        note: cleanNote(note),
      }),
    };
    all[key] = entry;
    persist(storage, all);
    return entry;
  }

  const effectiveOutcome = manualOutcome ?? existing?.manualOutcome ?? null;
  const effectiveStatus = manualOutcome || existing?.status || 'unverified';
  if (reviewStatus === 'verified' && (effectiveOutcome === 'unavailable' || effectiveStatus === 'unavailable' || effectiveStatus === 'invalid')) {
    throw new Error('An unavailable or invalid link cannot be marked as verified.');
  }

  let redirectedTo = existing?.redirectedTo || null;
  if (effectiveOutcome === 'redirected') {
    redirectedTo = safeHttpUrl(destination || existing?.redirectedTo);
    if (!redirectedTo) {
      throw new Error('Enter the web address you ended up on.');
    }
  }

  const originalUrl = existing?.originalUrl || safe;
  const entry = {
    ...(existing || {}),
    url: safe,
    originalUrl,
    status: effectiveStatus,
    checkedAt: existing?.checkedAt || iso,
    lastCheckedAt: existing?.lastCheckedAt || iso,
    checkedBy: existing?.checkedBy || actor,
    redirectedTo,
    httpStatus: existing?.httpStatus ?? null,
    method: existing?.method || 'manual',
    manualOutcome: effectiveOutcome,
    reviewStatus,
    reviewed: reviewStatus === 'verified',
    reviewedBy: actor,
    reviewedAt: iso,
    lastReviewedAt: iso,
    reviewNote: cleanNote(note) || existing?.reviewNote || '',
    reviewHistory: appendHistory(existing, {
      timestamp: iso,
      action: 'status-change',
      linkStatus: effectiveStatus,
      reviewStatus,
      manualOutcome: effectiveOutcome,
      originalUrl,
      redirectedTo,
      actor,
      note: cleanNote(note),
    }),
  };

  all[key] = entry;
  persist(storage, all);
  return entry;
};

/**
 * An admin's explicit decision about a redirect. It only marks the finding as reviewed; the
 * service record is not changed.
 */
export const reviewRedirect = (serviceId, customStorage) => {
  requirePermission('links.check');
  const storage = getStorage(customStorage);
  const all = getLinkHealthRecords(storage);
  const key = String(serviceId);
  const entry = all[key];
  if (!entry || entry.status !== 'redirected') throw new Error('There is no redirect to review.');
  const nowIso = new Date().toISOString();
  const actor = actorLabel();
  const originalUrl = entry.originalUrl || entry.url || '';
  const updated = {
    ...entry,
    originalUrl,
    reviewed: true,
    reviewStatus: 'verified',
    reviewedBy: actor,
    reviewedAt: nowIso,
    lastReviewedAt: nowIso,
    reviewHistory: appendHistory(entry, {
      timestamp: nowIso,
      action: 'redirect-reviewed',
      linkStatus: entry.status,
      reviewStatus: 'verified',
      manualOutcome: entry.manualOutcome || null,
      originalUrl,
      redirectedTo: entry.redirectedTo || null,
      actor,
      note: entry.reviewNote || '',
    }),
  };
  all[key] = updated;
  persist(storage, all);
  return updated;
};

/** The official source links of a service. `url` is '' when the stored value is not an http(s) address. */
export const getApplicationLinks = (service) => {
  const sources = Array.isArray(service?.officialSources) ? service.officialSources : [];
  return sources
    .filter((s) => typeof s?.url === 'string' && s.url.trim())
    .map((s) => ({ name: typeof s.name === 'string' ? s.name : 'Official portal', raw: s.url, url: safeHttpUrl(s.url) }));
};

export const needsAttention = (rec) =>
  !!rec && (rec.reviewStatus === 'needs-review' || rec.status === 'unavailable' || rec.status === 'invalid' || (rec.status === 'redirected' && !rec.reviewed));

/** Storage key for a link: the service plus the link's address, never its position, so edits and reordering cannot reuse an old result. */
export const linkRecordKey = (serviceId, link) => `${serviceId}:${String(link?.raw ?? '').trim()}`;

/** Result saved for this exact address, or undefined. */
export const getLinkRecord = (records, serviceId, link) => records?.[linkRecordKey(serviceId, link)];

/** Chronological review history for a service link. */
export const getLinkReviewHistory = (records, serviceId, link) => {
  const rec = getLinkRecord(records, serviceId, link);
  return Array.isArray(rec?.reviewHistory) ? rec.reviewHistory : [];
};

/**
 * Summarizes link health & review status across all official sources of a service record
 * for maintainer-facing indicators in the admin directory.
 */
export const getServiceLinkReviewSummary = (service, records = {}) => {
  const links = getApplicationLinks(service);
  const totalLinks = links.length;
  if (totalLinks === 0) {
    return {
      totalLinks: 0,
      verifiedCount: 0,
      needsReviewCount: 0,
      unreviewedCount: 0,
      invalidCount: 0,
      overallStatus: 'none',
      lastCheckedAt: null,
      lastReviewedAt: null,
    };
  }

  let verifiedCount = 0;
  let needsReviewCount = 0;
  let unreviewedCount = 0;
  let invalidCount = 0;
  let lastCheckedAt = null;
  let lastReviewedAt = null;

  for (const link of links) {
    const rec = getLinkRecord(records, service.id, link);
    if (!link.url) invalidCount += 1;

    if (!rec) {
      if (!link.url) needsReviewCount += 1;
      else unreviewedCount += 1;
      continue;
    }

    if (rec.lastCheckedAt || rec.checkedAt) {
      const ts = rec.lastCheckedAt || rec.checkedAt;
      if (!lastCheckedAt || ts > lastCheckedAt) lastCheckedAt = ts;
    }
    if (rec.lastReviewedAt || rec.reviewedAt) {
      const rts = rec.lastReviewedAt || rec.reviewedAt;
      if (!lastReviewedAt || rts > lastReviewedAt) lastReviewedAt = rts;
    }

    if (needsAttention(rec)) {
      needsReviewCount += 1;
    } else if (rec.reviewStatus === 'verified' || (rec.reviewed && rec.status !== 'unavailable' && rec.status !== 'invalid')) {
      verifiedCount += 1;
    } else {
      unreviewedCount += 1;
    }
  }

  let overallStatus = 'unreviewed';
  if (needsReviewCount > 0) overallStatus = 'needs-review';
  else if (verifiedCount === totalLinks) overallStatus = 'verified';
  else if (verifiedCount > 0) overallStatus = 'partial';

  return {
    totalLinks,
    verifiedCount,
    needsReviewCount,
    unreviewedCount,
    invalidCount,
    overallStatus,
    lastCheckedAt,
    lastReviewedAt,
  };
};
