/**
 * Offline and Common Service Centre (CSC) application assistance locator model (#2467).
 *
 * A pure, dependency-free service over verified-source records (see src/data/issue2467AssistanceLocatorData.js). It holds no
 * office, address, phone or hours of its own. It decides what may be shown: a fact is shown only with an official https source, a
 * short quote, a locator, a valid last-verified date that is not stale, and, for a phone number or e-mail, a value that actually
 * appears in the quote. A physical centre is shown only when its address (and phone, if any) appear in its source quote. Test
 * data is never returned unless the caller asks for it explicitly. Stale, unverified or unreviewed records are labelled and never
 * shown as current.
 *
 * Date, source and staleness helpers are reused from the research-fellowship engine (#2346). Dates are calendar days in India
 * Standard Time. The lookup accepts only State, route and need from closed lists, so it collects no personal data; Aadhaar,
 * phone numbers, e-mail addresses, OTPs, passwords and bank details are rejected.
 */

import { MAX_VERIFICATION_AGE_DAYS, checkSourceUrl, istDay, parseDay } from './issue2346ResearchFellowshipService.js';
import {
  ASSISTANCE_RECORDS,
  EXTRA_OFFICIAL_HOSTS,
  NEEDS,
  NEED_KINDS,
  OFFICIAL_CENTRES,
  ROUTES,
  ROUTE_GAPS,
  STATES,
} from '../data/issue2467AssistanceLocatorData.js';

export { MAX_VERIFICATION_AGE_DAYS };

export const DISPLAY_STATE = Object.freeze({
  CURRENT: 'current',
  UNREVIEWED: 'verified_awaiting_review',
  STALE: 'stale',
  UNVERIFIED: 'unverified',
});

export const SAFETY_WARNING =
  'Assistance at a centre or counter should only use the official service. Never pay anyone to "get approval" faster, and never share an OTP, password, Aadhaar number or bank details with someone who contacts you. This tool does not ask for them. Confirm contact details on the official page before relying on them.';

const FACT_TYPES = Object.freeze(['text', 'url', 'phone', 'email']);
const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const hostOptions = { extraHosts: Object.keys(EXTRA_OFFICIAL_HOSTS) };
const squash = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const compact = (s) => String(s).replace(/[\s-]/g, '').toLowerCase();
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

// ---------------------------------------------------------------- provenance

/**
 * Checks the provenance of one fact or centre. A missing publication date is allowed only with an explicit `publishedBasis`.
 * `notes` carries `publication_date_not_printed` in that case so the caller can say so.
 */
export function evaluateProvenance(item, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const notes = [];
  const src = checkSourceUrl(item?.sourceUrl, hostOptions);
  if (!src.ok) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: [src.reason] };
  if (typeof item.quote !== 'string' || !item.quote.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_quote'] };
  if (typeof item.locator !== 'string' || !item.locator.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_locator'] };
  const verified = parseDay(item.lastVerifiedOn);
  if (!verified) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_or_invalid_last_verified_date'] };
  if (verified > today) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['verified_in_future'] };
  if (item.publishedOn == null) {
    if (typeof item.publishedBasis !== 'string' || !item.publishedBasis.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['publication_date_missing_without_basis'] };
    notes.push('publication_date_not_printed');
  } else {
    const published = parseDay(item.publishedOn);
    if (!published) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['invalid_published_date'] };
    if (published > today) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['published_in_future'] };
    if (verified < published) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['verified_before_published'] };
  }
  if (dayDiff(verified, today) > maxAge) return { usable: false, state: DISPLAY_STATE.STALE, notes: [...notes, 'verification_too_old'] };
  return { usable: true, state: 'verified', notes };
}

/** A fact is shown only if provenance holds and its typed value is consistent with its quote (no invented contacts or links). */
export function evaluateFact(fact, now, options = {}) {
  if (!fact || !FACT_TYPES.includes(fact.type)) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['unknown_fact_type'] };
  if (typeof fact.value !== 'string' || !fact.value.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_value'] };
  const base = evaluateProvenance(fact, now, options);
  if (!base.usable) return base;
  if (fact.type === 'phone') {
    if (!/^[0-9+\-\s()]{3,20}$/.test(fact.value) || !/\d{3,}/.test(compact(fact.value))) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['invalid_phone_format'] };
    if (!compact(fact.quote).includes(compact(fact.value))) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['phone_not_in_quote'] };
  }
  if (fact.type === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fact.value)) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['invalid_email_format'] };
    if (!compact(fact.quote).includes(compact(fact.value))) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['email_not_in_quote'] };
  }
  if (fact.type === 'url') {
    const link = checkSourceUrl(fact.value, hostOptions);
    if (!link.ok) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: [`link_${link.reason}`] };
  }
  return base;
}

const reviewApproved = (record) => record.reviewStatus === 'approved';

/** Presents a record: facts that pass, facts withheld with the reason, and one overall display state. */
export function evaluateRecord(record, now, options = {}) {
  const facts = [];
  const withheld = [];
  let worst = null; // stale or unverified
  for (const fact of record.facts || []) {
    const ev = evaluateFact(fact, now, options);
    if (ev.usable) {
      facts.push({
        field: fact.field, type: fact.type, value: fact.value, sourceUrl: fact.sourceUrl, locator: fact.locator, quote: fact.quote,
        publishedOn: fact.publishedOn ?? null, publishedBasis: fact.publishedOn == null ? fact.publishedBasis : null,
        lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
      });
    } else {
      withheld.push({ field: fact.field, state: ev.state, notes: ev.notes });
      if (ev.state === DISPLAY_STATE.UNVERIFIED || !worst) worst = ev.state;
    }
  }
  let state;
  if (!record.facts?.length) state = DISPLAY_STATE.UNVERIFIED;
  else if (worst) state = worst;
  else state = reviewApproved(record) ? DISPLAY_STATE.CURRENT : DISPLAY_STATE.UNREVIEWED;
  return {
    id: record.id, kind: record.kind, route: record.route, title: record.title, operator: record.operator,
    audience: record.audience, audienceNote: record.audienceNote ?? null, jurisdiction: record.jurisdiction,
    state, facts, withheld, reviewed: reviewApproved(record),
  };
}

// ---------------------------------------------------------------- centres

/**
 * A physical centre is shown only when its provenance holds and its address (and phone, when given) appear in the source quote.
 * Test data is refused unless `options.allowTestData` is true, and a record flagged as test data must be named "TEST DATA ...".
 */
export function evaluateCentre(centre, now, options = {}) {
  if (centre?.testData === true) {
    if (!options.allowTestData) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['test_data_not_shown'] };
    if (!/^TEST DATA/.test(centre.name || '')) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['test_data_must_be_labelled'] };
  } else if (/test data/i.test(centre?.name || '')) {
    return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['test_name_without_test_flag'] };
  }
  if (!centre || typeof centre.name !== 'string' || !centre.name.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_name'] };
  if (typeof centre.address !== 'string' || !centre.address.trim()) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['missing_address'] };
  if (!STATES.includes(centre.state)) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['unknown_state'] };
  const base = evaluateProvenance(centre, now, options);
  if (!base.usable) return base;
  if (!squash(centre.quote).includes(squash(centre.address))) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['address_not_in_quote'] };
  if (centre.phone != null) {
    if (!compact(centre.quote).includes(compact(centre.phone))) return { usable: false, state: DISPLAY_STATE.UNVERIFIED, notes: ['phone_not_in_quote'] };
  }
  return base;
}

// ---------------------------------------------------------------- lookup

/** Validates the lookup query against the closed lists. Unknown keys, unknown values and identifier-like text throw. */
export function validateQuery(query) {
  if (query == null || typeof query !== 'object' || Array.isArray(query)) throw new Error('Query must be an object');
  const lists = { state: STATES, route: ROUTES, need: NEEDS };
  const clean = {};
  for (const [key, value] of Object.entries(query).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (value === undefined) continue;
    if (!lists[key]) throw new Error(`Query field not accepted: ${key}`);
    if (typeof value !== 'string') throw new Error(`${key} must be one of the listed options`);
    if (SENSITIVE.some((re) => re.test(value))) throw new Error('Query must not contain identifiers');
    if (!lists[key].includes(value)) throw new Error(`${key} must be one of: ${lists[key].join(', ')}`);
    clean[key] = value;
  }
  return clean;
}

const STATE_RANK = { [DISPLAY_STATE.CURRENT]: 0, [DISPLAY_STATE.UNREVIEWED]: 1, [DISPLAY_STATE.STALE]: 2, [DISPLAY_STATE.UNVERIFIED]: 3 };

const covers = (record, state) => record.jurisdiction.scope === 'national' || !state || record.jurisdiction.states.includes(state);

/**
 * Looks up assistance information. Returns matching records (National ones always; State ones only for that State, or all State
 * records when no State is given), matching physical centres that pass validation, and explicit `gaps` that say what is NOT
 * known. Ordering is by display state, then national before State, then id, so output is deterministic. Records that are stale or
 * unverified are returned labelled as such and are never counted as current. Centre results are empty unless a validated centre
 * exists; no centre is ever invented.
 */
export function lookupAssistance(query, now, options = {}) {
  const clean = validateQuery(query);
  const records = options.records ?? ASSISTANCE_RECORDS;
  const centres = options.centres ?? OFFICIAL_CENTRES;
  const kinds = clean.need ? NEED_KINDS[clean.need] : null;
  const views = records
    .filter((r) => (!kinds || kinds.includes(r.kind)) && (!clean.route || r.route === clean.route) && covers(r, clean.state))
    .map((r) => evaluateRecord(r, now, options))
    .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]
      || (a.jurisdiction.scope === b.jurisdiction.scope ? 0 : a.jurisdiction.scope === 'national' ? -1 : 1)
      || (a.id < b.id ? -1 : 1));

  const centreViews = [];
  const rejectedCentres = [];
  if (!kinds || kinds.includes('locator_tool')) {
    for (const c of centres) {
      if (clean.state && c.state !== clean.state) continue;
      if (clean.route && c.route && c.route !== clean.route) continue;
      const ev = evaluateCentre(c, now, options);
      if (ev.usable) {
        centreViews.push({
          id: c.id, name: c.name, address: c.address, state: c.state, district: c.district ?? null, phone: c.phone ?? null, hours: c.hours ?? null,
          sourceUrl: c.sourceUrl, locator: c.locator, quote: c.quote, publishedOn: c.publishedOn ?? null,
          publishedBasis: c.publishedOn == null ? c.publishedBasis : null, lastVerifiedOn: c.lastVerifiedOn,
          testData: c.testData === true, reviewed: c.reviewStatus === 'approved',
        });
      } else rejectedCentres.push({ id: c.id, state: ev.state, notes: ev.notes });
    }
    centreViews.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  const gaps = [];
  if (clean.route && ROUTE_GAPS[clean.route]) gaps.push(ROUTE_GAPS[clean.route]);
  if (!clean.route) for (const route of Object.keys(ROUTE_GAPS)) gaps.push(ROUTE_GAPS[route]);
  if ((!kinds || kinds.includes('locator_tool')) && !centreViews.length) {
    gaps.push('No verified centre address list is held. No official downloadable dataset was found, so use the official locator link to search; no address, phone number or hours are invented here.');
  }
  if (clean.state && !views.some((v) => v.jurisdiction.scope === 'state')) {
    gaps.push(`No verified State-run counter record is held for ${clean.state}. Only national CSC records apply.`);
  }
  if (!views.length) gaps.push('No record matches this query.');
  gaps.push('No official page on accessibility support at centres was read, so none is described here.');

  return {
    asOf: istDay(now),
    timezone: 'Asia/Kolkata',
    query: clean,
    records: views,
    centres: centreViews,
    rejectedCentres,
    gaps,
    warning: SAFETY_WARNING,
    anyCurrent: views.some((v) => v.state === DISPLAY_STATE.CURRENT),
  };
}

/** Plain-text lines. Every contact line carries its source and verification date; a non-current record says so. */
export function printableGuide(result) {
  const lines = [`Assistance locator as of ${result.asOf} (${result.timezone}). ${result.warning}`];
  for (const v of result.records) {
    const label = v.state === DISPLAY_STATE.CURRENT ? '' : ` [${v.state.replace(/_/g, ' ')}]`;
    lines.push(`- ${v.title} (${v.operator})${label}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const w of v.withheld) lines.push(`    ${w.field}: withheld (${w.state})`);
  }
  for (const c of result.centres) lines.push(`- ${c.name}${c.testData ? ' [TEST DATA]' : ''}: ${c.address} [${c.sourceUrl}; verified ${c.lastVerifiedOn}]`);
  for (const g of result.gaps) lines.push(`- Not covered: ${g}`);
  return lines;
}
