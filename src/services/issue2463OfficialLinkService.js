/**
 * Official application-link verification and broken-link monitor (#2463).
 *
 * Pure functions decide whether a URL may be called official (domain allowlist, look-alike, shortener, https and redirect-chain
 * rules). A link-health record model keeps the last observed state (ok, broken, moved, unverified), a form purpose, an optional
 * form expiry, and a human review step. Any network check goes through an injected `fetcher`; this module never touches the
 * network itself, so tests use mocks.
 *
 * A direct "apply" link is shown only for a registration-form record that is approved by a person, last checked recently, in state
 * `ok`, https, on an official host and not expired. Otherwise the caller is told to state that applications are office-mediated or
 * not open. The service never collects Aadhaar, bank or OTP details, and refuses notes that look like them.
 *
 * Date handling, sensitive-identifier detection and the shared constants are reused from the scholarship alert service (#2356).
 */

import { DEFAULT_OFFICIAL_DOMAINS, MAX_VERIFICATION_AGE_DAYS, findSensitiveIdentifiers, istDay, parseDay } from './issue2356ScholarshipAlertService.js';

export { istDay, parseDay };

export const LINK_SCHEMA_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Domains accepted without an exception. gov.in and nic.in cover ministry portals; ac.in and edu.in are not accepted here. */
export const OFFICIAL_LINK_DOMAINS = Object.freeze(['gov.in', 'nic.in']);
/** Maximum redirect hops followed or accepted. */
export const MAX_REDIRECTS = 5;
/** A link whose last check is older than this many days is shown as unverified. */
export const MAX_CHECK_AGE_DAYS = MAX_VERIFICATION_AGE_DAYS;
/** Consecutive failed checks before a link is called broken instead of unverified. */
export const BROKEN_AFTER_FAILURES = 2;

export const LINK_STATE = Object.freeze({ OK: 'ok', BROKEN: 'broken', MOVED: 'moved', UNVERIFIED: 'unverified' });
export const LINK_PURPOSES = Object.freeze(['registration_form', 'guidelines', 'notice', 'portal_home', 'status_tracking', 'grievance', 'other']);
export const URL_VERDICT = Object.freeze({ OFFICIAL: 'official', AUTHORISED_PENDING: 'authorised_pending', NOT_OFFICIAL: 'not_official', BLOCKED: 'blocked' });

export const SHORTENER_HOSTS = Object.freeze([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly', 'buff.ly', 'shorturl.at', 't.ly', 'rebrand.ly', 'lnkd.in', 'tiny.cc', 'bl.ink', 'v.gd', 'x.co', 'wa.me', 'youtu.be',
]);

/** Well-known official hosts that look-alikes imitate. This is a heuristic seed list, not a complete registry. */
export const KNOWN_OFFICIAL_HOSTS = Object.freeze([
  'scholarships.gov.in', 'nsp.gov.in', 'myscheme.gov.in', 'india.gov.in', 'digitalindia.gov.in', 'umang.gov.in', 'digilocker.gov.in', 'ugc.gov.in', 'aicte-india.org', 'nic.in', 'gov.in',
]);

// ---------------------------------------------------------------- url classification

const HOMOGLYPHS = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

const squash = (host) => host.replace(/[0134578]/g, (d) => HOMOGLYPHS[d]).replace(/[^a-z]/g, '');

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length][b.length];
}

const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/**
 * Describes a URL: parts, flags, and a verdict. Flags carry a code and a severity (`high` blocks, `medium` needs review).
 * `authorisedHosts` is an explicit list of non-gov.in hosts a maintainer has accepted as authorised agencies; a host on it is
 * `authorised_pending` (still needs a person to confirm) and never `official`.
 */
export function classifyUrl(input, { officialDomains = OFFICIAL_LINK_DOMAINS, authorisedHosts = [], knownHosts = KNOWN_OFFICIAL_HOSTS } = {}) {
  const flags = [];
  const add = (code, severity, reason) => flags.push({ code, severity, reason });
  const out = (verdict, host = null, url = null) => ({ verdict, host, url, flags, official: verdict === URL_VERDICT.OFFICIAL });

  if (typeof input !== 'string' || !input.trim() || /\s/.test(input.trim())) {
    add('invalid_url', 'high', 'Not a usable URL.');
    return out(URL_VERDICT.BLOCKED);
  }
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    add('invalid_url', 'high', 'Not a valid absolute URL.');
    return out(URL_VERDICT.BLOCKED);
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    add('unsafe_scheme', 'high', `Scheme ${url.protocol} is not allowed.`);
    return out(URL_VERDICT.BLOCKED, host, url.href);
  }
  if (url.protocol === 'http:') add('not_https', 'medium', 'Link is not https.');
  if (url.username || url.password) add('credentials_in_url', 'high', 'Link embeds a user name or password, a common way to disguise the real host.');
  if (url.port && url.port !== '443' && url.port !== '80') add('unusual_port', 'medium', `Link uses port ${url.port}.`);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) add('ip_address_host', 'high', 'Link uses an IP address instead of a name.');
  if (SHORTENER_HOSTS.some((s) => hostMatches(host, s))) add('url_shortener', 'high', `Link hides its destination behind ${host}.`);
  if (host.split('.').some((l) => l.startsWith('xn--'))) add('punycode_host', 'high', 'Host uses internationalised (punycode) characters that can imitate a real name.');
  if (/[^ -~]/.test(input.split('/')[2] || '')) add('non_ascii_host', 'high', 'Host contains non-ASCII characters.');
  if (/(^|[?&;])(otp|password|passwd|pin|aadhaar|aadhar|cvv)=/i.test(url.search)) add('sensitive_query', 'high', 'Link query asks for an OTP, password or identity number.');

  const official = officialDomains.some((d) => hostMatches(host, d));
  const authorised = authorisedHosts.some((d) => hostMatches(host, d));
  if (!official) {
    const labels = host.split('.');
    const tokenAbused = labels.slice(0, -2).some((l) => /^(gov|nic)$/.test(l)) || /(^|[.-])(gov|nic)-?in([.-]|$)/.test(host);
    const squashed = squash(host);
    const mimic = knownHosts.some((k) => {
      const sk = squash(k);
      return sk.length >= 8 && (squashed.includes(sk) || levenshtein(squashed, sk) <= 2);
    });
    const odd = /(^|[.-])(g0v|gv|n1c)([.-]|$)/.test(host);
    if (tokenAbused || mimic || odd) add('lookalike_domain', 'high', `Host ${host} imitates a government domain.`);
  }
  if (!official && !authorised) add('non_official_domain', 'medium', `Host ${host} is not on the official domain list.`);

  if (flags.some((f) => f.severity === 'high')) return out(URL_VERDICT.BLOCKED, host, url.href);
  if (official) return out(URL_VERDICT.OFFICIAL, host, url.href);
  if (authorised) return out(URL_VERDICT.AUTHORISED_PENDING, host, url.href);
  return out(URL_VERDICT.NOT_OFFICIAL, host, url.href);
}

// ---------------------------------------------------------------- redirect chain

const keyOf = (u) => {
  try {
    const x = new URL(u);
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`;
  } catch {
    return String(u);
  }
};

/**
 * Judges an observed chain of hops: `[{ url, status }]`, in order, the last being where the check ended. Rules: at most
 * MAX_REDIRECTS redirects, no loop, no hop that downgrades to http or leaves the official domains, no shortener, and a final
 * 2xx response. Returns the outcome (`ok`, `moved`, `broken`, `unverified`), the final URL and the reasons.
 */
export function evaluateRedirectChain(chain, options = {}) {
  const reasons = [];
  if (!Array.isArray(chain) || chain.length === 0) return { outcome: 'unverified', finalUrl: null, hops: 0, reasons: ['empty_chain'], permanent: false };
  const seen = new Set();
  let loop = false;
  chain.forEach((hop) => {
    const k = keyOf(hop.url);
    if (seen.has(k)) loop = true;
    seen.add(k);
  });
  const last = chain[chain.length - 1];
  const hops = chain.length - 1;
  const first = classifyUrl(chain[0].url, options);
  if (loop) reasons.push('redirect_loop');
  if (hops > MAX_REDIRECTS) reasons.push('too_many_redirects');
  chain.forEach((hop, i) => {
    const c = classifyUrl(hop.url, options);
    if (c.flags.some((f) => f.code === 'url_shortener')) reasons.push('shortener_in_chain');
    if (i > 0 && c.verdict !== URL_VERDICT.OFFICIAL && !(c.verdict === URL_VERDICT.AUTHORISED_PENDING && first.host === c.host)) reasons.push('redirect_leaves_official_domain');
    if (i > 0 && !c.flags.some((f) => f.code === 'invalid_url') && new URL(hop.url).protocol !== 'https:' && new URL(chain[i - 1].url).protocol === 'https:') reasons.push('https_downgrade');
    if (c.flags.some((f) => f.code === 'sensitive_query')) reasons.push('sensitive_query_in_chain');
  });
  const finalUrl = last.url;
  const permanent = chain.slice(0, -1).length > 0 && chain.slice(0, -1).every((h) => h.status === 301 || h.status === 308);
  const bad = reasons.length > 0;
  const status = last.status;
  if (bad) return { outcome: 'unverified', finalUrl, hops, reasons: [...new Set(reasons)], permanent: false, needsReview: true };
  if (status >= 200 && status < 300) {
    const moved = hops > 0 && keyOf(chain[0].url) !== keyOf(finalUrl);
    return { outcome: moved && permanent ? 'moved' : 'ok', finalUrl, hops, reasons: moved && !permanent ? ['temporary_redirect'] : [], permanent: moved && permanent };
  }
  if (status === 404 || status === 410) return { outcome: 'broken', finalUrl, hops, reasons: [`http_${status}`], permanent: false };
  if (status >= 300 && status < 400) return { outcome: 'unverified', finalUrl, hops, reasons: ['chain_did_not_end'], permanent: false };
  return { outcome: 'unverified', finalUrl, hops, reasons: [`http_${status}`], permanent: false };
}

/**
 * Checks one URL with an injected `fetcher(url) -> Promise<{ status, location? }>` that must NOT follow redirects itself. This
 * module follows them hop by hop so every hop can be judged and loops stopped. A thrown error is an unverified `check_failed`.
 */
export async function checkLink(url, { fetcher, now, maxRedirects = MAX_REDIRECTS, ...options } = {}) {
  if (typeof fetcher !== 'function') throw new TypeError('A fetcher function must be injected; this module never uses the network itself');
  const checkedOn = istDay(now);
  const chain = [];
  let current = url;
  const seen = new Set();
  for (let i = 0; i <= maxRedirects + 1; i += 1) {
    const c = classifyUrl(current, options);
    if (c.verdict === URL_VERDICT.BLOCKED && i > 0) {
      chain.push({ url: current, status: 0 });
      break;
    }
    if (seen.has(keyOf(current))) {
      chain.push({ url: current, status: 0 });
      break;
    }
    seen.add(keyOf(current));
    let res;
    try {
      res = await fetcher(current);
    } catch {
      return { checkedOn, chain, outcome: 'unverified', finalUrl: null, hops: chain.length, reasons: ['check_failed'], permanent: false };
    }
    const status = Number(res && res.status);
    chain.push({ url: current, status });
    if (status >= 300 && status < 400 && res.location) {
      try {
        current = new URL(res.location, current).href;
      } catch {
        break;
      }
      continue;
    }
    break;
  }
  return { checkedOn, chain, ...evaluateRedirectChain(chain, options) };
}

// ---------------------------------------------------------------- link-health records

const DAY = (day) => new Date(`${day}T00:00:00.000+05:30`).getTime();
const dayDiff = (a, b) => Math.round((DAY(b) - DAY(a)) / DAY_MS);

/**
 * Decides how a link record may be shown on `now`. `showAsApplyLink` is true only for an approved, recently checked, `ok`,
 * official, https, unexpired registration form. Everything else carries a reason and, for forms, tells the caller to say that the
 * application is office-mediated or not open instead of linking.
 */
export function evaluateLinkRecord(record, now, options = {}) {
  const maxAge = options.maxCheckAgeDays ?? MAX_CHECK_AGE_DAYS;
  const today = istDay(now);
  const reasons = [];
  const cls = classifyUrl(record.url, options);
  const checked = record.lastCheckedOn == null ? null : parseDay(record.lastCheckedOn);
  const expires = record.formExpiresOn == null ? null : parseDay(record.formExpiresOn);
  let state = record.state;
  if (!Object.values(LINK_STATE).includes(state)) {
    state = LINK_STATE.UNVERIFIED;
    reasons.push('unknown_state');
  }
  if (!LINK_PURPOSES.includes(record.purpose)) reasons.push('unknown_purpose');
  if (record.formExpiresOn != null && !expires) reasons.push('invalid_form_expiry');
  if (record.lastCheckedOn != null && !checked) reasons.push('invalid_checked_date');
  if (checked && checked > today) reasons.push('checked_in_future');
  if (!checked) reasons.push('never_checked');
  else if (dayDiff(checked, today) > maxAge) {
    reasons.push('check_too_old');
    if (state === LINK_STATE.OK) state = LINK_STATE.UNVERIFIED;
  }
  if (cls.verdict !== URL_VERDICT.OFFICIAL) reasons.push(...cls.flags.map((f) => f.code));
  if (cls.verdict === URL_VERDICT.AUTHORISED_PENDING) reasons.push('authorised_agency_needs_confirmation');
  const expired = Boolean(expires && expires < today);
  if (expired) reasons.push('form_expired');
  if (record.reviewStatus !== 'approved') reasons.push('not_reviewed');
  if (state === LINK_STATE.BROKEN) reasons.push('link_broken');
  if (state === LINK_STATE.MOVED) reasons.push('link_moved');
  if (state === LINK_STATE.UNVERIFIED) reasons.push('link_unverified');
  const needsHumanReview = state !== LINK_STATE.OK || cls.verdict !== URL_VERDICT.OFFICIAL || expired || record.reviewStatus !== 'approved' || Boolean(record.pendingReview);
  const showAsApplyLink = record.purpose === 'registration_form' && state === LINK_STATE.OK && cls.verdict === URL_VERDICT.OFFICIAL && cls.url.startsWith('https://') && !expired && record.reviewStatus === 'approved' && !reasons.some((r) => ['unknown_purpose', 'invalid_checked_date', 'checked_in_future', 'never_checked', 'invalid_form_expiry'].includes(r));
  const fallback = record.purpose === 'registration_form' && !showAsApplyLink ? 'Do not link to a form. Say that applications are office/institution-mediated or not open, and point to the official notice.' : null;
  return { id: record.id, state, displayState: expired ? 'expired_form' : state, host: cls.host, verdict: cls.verdict, flags: cls.flags, reasons: [...new Set(reasons)], needsHumanReview, showAsApplyLink, fallback };
}

/** Lists records needing a person: not ok, off-allowlist, expired, unreviewed or with a pending proposed URL. */
export function reviewQueue(records, now, options = {}) {
  return records.map((r) => ({ record: r, ...evaluateLinkRecord(r, now, options) })).filter((r) => r.needsHumanReview);
}

/** Printable plain-text lines. Only links that pass every rule are printed as links. */
export function printableLinks(records, now, options = {}) {
  const lines = [`Official links as of ${istDay(now)}. Only open links from this list or from the official site you typed yourself. Never pay an agent or share an OTP, Aadhaar number or bank details.`];
  for (const r of records) {
    const ev = evaluateLinkRecord(r, now, options);
    const label = ev.showAsApplyLink || (ev.state === LINK_STATE.OK && ev.verdict === URL_VERDICT.OFFICIAL && r.reviewStatus === 'approved' && ev.displayState === 'ok')
      ? `${r.url} (checked ${r.lastCheckedOn})`
      : `link withheld: ${ev.displayState}${ev.reasons.length ? ` (${ev.reasons.slice(0, 3).join(', ')})` : ''}`;
    lines.push(`- ${r.title} [${r.purpose}] ${r.department}: ${label}`);
  }
  return lines;
}

// ---------------------------------------------------------------- store, observations, human review, audit log

export function createLinkStore(records = [], { actor = 'seed', now } = {}) {
  let store = { schemaVersion: LINK_SCHEMA_VERSION, links: {}, queue: [], auditLog: [] };
  for (const r of records) {
    if (store.links[r.id]) throw new Error(`Duplicate link id ${r.id}`);
    store = { ...store, links: { ...store.links, [r.id]: { consecutiveFailures: 0, pendingReview: null, history: [], ...r } } };
    store = audit(store, { at: new Date(now ?? 0).toISOString(), action: 'seeded', actor, linkId: r.id, detail: r.state });
  }
  return store;
}

const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

function audit(store, entry) {
  const prev = store.auditLog[store.auditLog.length - 1];
  const body = { seq: store.auditLog.length + 1, ...entry, prevHash: prev ? prev.hash : null };
  return { ...store, auditLog: [...store.auditLog, { ...body, hash: fnv(JSON.stringify(body)) }] };
}

/** Verifies the audit log: sequence numbers run 1..n and each hash matches its entry and its predecessor. */
export function verifyLinkAudit(store) {
  let prevHash = null;
  for (let i = 0; i < store.auditLog.length; i += 1) {
    const { hash, ...body } = store.auditLog[i];
    if (body.seq !== i + 1 || body.prevHash !== prevHash || fnv(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i + 1 };
    prevHash = hash;
  }
  return { ok: true, brokenAt: null };
}

const need = (v, name) => {
  if (!v || !String(v).trim()) throw new Error(`${name} is required`);
};

/**
 * Records one observation from `checkLink`. The monitor may set the state and last-checked day, but never approves a link and
 * never changes its URL: a permanent redirect only stores a *proposed* new URL for a person to review. One failed check makes a
 * link unverified; BROKEN_AFTER_FAILURES in a row make it broken. Any state change or off-allowlist result opens a review item.
 */
export function recordObservation(store, linkId, observation, { now, actor = 'link-monitor' } = {}) {
  const link = store.links[linkId];
  if (!link) throw new Error('Unknown link');
  const at = new Date(now).toISOString();
  const failed = observation.outcome === 'broken' || (observation.outcome === 'unverified' && observation.reasons.includes('check_failed'));
  const failures = failed ? link.consecutiveFailures + 1 : 0;
  let state = observation.outcome;
  if (state === 'broken' && failures < BROKEN_AFTER_FAILURES) state = LINK_STATE.UNVERIFIED;
  if (observation.reasons.includes('check_failed') && failures >= BROKEN_AFTER_FAILURES) state = LINK_STATE.BROKEN;
  const proposed = state === LINK_STATE.MOVED ? { url: observation.finalUrl, proposedAt: at } : link.pendingReview && link.pendingReview.url ? link.pendingReview : null;
  const updated = { ...link, state, lastCheckedOn: istDay(now), consecutiveFailures: failures, pendingReview: proposed, lastObservation: { reasons: observation.reasons, hops: observation.hops, finalUrl: observation.finalUrl ?? null } };
  let next = { ...store, links: { ...store.links, [linkId]: updated } };
  next = audit(next, { at, action: 'observed', actor, linkId, detail: `${link.state} -> ${state}`, reasons: observation.reasons });
  const changed = state !== link.state;
  if (changed || observation.needsReview || state === LINK_STATE.MOVED) {
    const open = next.queue.some((q) => q.linkId === linkId && q.status === 'open');
    if (!open) next = { ...next, queue: [...next.queue, { id: `lreview-${next.queue.length + 1}`, linkId, kind: changed ? 'state_changed' : 'needs_review', from: link.state, to: state, createdAt: at, status: 'open' }] };
  }
  return next;
}

/**
 * A person decides on a link. `approve` marks it reviewed; for a moved link with a proposed URL it also replaces the URL, but only
 * if the new URL classifies as official. `retire` marks it broken and unapproved. `reject` leaves the URL and clears the proposal.
 */
export function reviewLink(store, linkId, { reviewer, decision, note, now }, options = {}) {
  const link = store.links[linkId];
  if (!link) throw new Error('Unknown link');
  need(reviewer, 'reviewer');
  need(note, 'note');
  if (!['approve', 'reject', 'retire'].includes(decision)) throw new Error('decision must be approve, reject or retire');
  const found = findSensitiveIdentifiers(note);
  if (found.length) throw new Error(`Note looks like a sensitive identifier (${found.join(', ')})`);
  const at = new Date(now).toISOString();
  let updated;
  if (decision === 'approve') {
    let url = link.url;
    if (link.pendingReview && link.pendingReview.url) {
      const c = classifyUrl(link.pendingReview.url, options);
      if (c.verdict !== URL_VERDICT.OFFICIAL) throw new Error('The proposed URL is not an official URL and cannot be approved');
      url = link.pendingReview.url;
    }
    const cur = classifyUrl(url, options);
    if (cur.verdict === URL_VERDICT.BLOCKED) throw new Error('A blocked URL cannot be approved');
    updated = { ...link, url, reviewStatus: 'approved', reviewedBy: reviewer, reviewedOn: istDay(now), pendingReview: null, state: link.pendingReview ? LINK_STATE.UNVERIFIED : link.state, history: [...link.history, { at, reviewer, decision, from: link.url, to: url, note }] };
  } else if (decision === 'retire') {
    updated = { ...link, reviewStatus: 'rejected', state: LINK_STATE.BROKEN, pendingReview: null, history: [...link.history, { at, reviewer, decision, from: link.url, to: link.url, note }] };
  } else {
    updated = { ...link, reviewStatus: 'rejected', pendingReview: null, history: [...link.history, { at, reviewer, decision, from: link.url, to: link.url, note }] };
  }
  let next = { ...store, links: { ...store.links, [linkId]: updated }, queue: store.queue.map((q) => (q.linkId === linkId && q.status === 'open' ? { ...q, status: 'resolved', resolvedBy: reviewer, resolvedAt: at } : q)) };
  next = audit(next, { at, action: `review_${decision}`, actor: reviewer, linkId, detail: note });
  return next;
}

/** Runs `checkLink` for every link with an injected fetcher and records the results. Sequential, so a mock fetcher sees a stable order. */
export async function monitorAll(store, { fetcher, now, ...options }) {
  let next = store;
  for (const id of Object.keys(store.links)) {
    const obs = await checkLink(store.links[id].url, { fetcher, now, ...options });
    next = recordObservation(next, id, obs, { now });
  }
  return next;
}

export { DEFAULT_OFFICIAL_DOMAINS };
