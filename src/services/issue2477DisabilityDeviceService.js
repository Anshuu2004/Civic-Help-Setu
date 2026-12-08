/**
 * Laptop, tablet and assistive-device benefits for students with disabilities (#2477).
 *
 * A pure, dependency-free layer over src/data/issue2477DisabilityDeviceData.js. It reuses the evaluation helpers of the asset-benefit
 * directory (#2439) by import: facts are shown as verified only with an official https source, a quote, a locator and a fresh
 * last-verified date; an application route is never shown as open without a dated official notice and an approved review.
 *
 * What this layer adds on top:
 * - coarse filters (State, study level, disability kind, device) that are a search aid and never an eligibility decision;
 * - a scheme-period check, because a scheme text whose own period has ended must never read as current;
 * - the repeat-benefit rules each source states, side by side, without advising whether benefits can be combined;
 * - a document list that separates what an official form asks for from what this app may hold (nothing sensitive);
 * - a quote and integrity check used by the tests.
 *
 * Dates are calendar days in India Standard Time. Nothing here stores or sends user data.
 */

import {
  evaluateRecord, evaluateFact, coversState, searchRecords, printableGuide, checkSourceUrl, parseDay, istDay,
  FRAUD_WARNING, WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS,
} from './issue2439AssetBenefitService.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import { DEVICE_BENEFIT_RECORDS, COVERAGE_GAPS, SAFETY_NOTES } from '../data/issue2477DisabilityDeviceData.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, FRAUD_WARNING, istDay, searchRecords };

export const QUOTE_MAX_WORDS = 25;

const SENSITIVE_DOCUMENT_WORDS = /\b(aadhaar|aadhar|udid|bank|passbook|ration card|pension card|income certificate|disability certificate)\b/i;

const wordCount = (text) => String(text || '').trim().split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- period

/**
 * Whether the scheme text's own stated period has ended. A record with `schemePeriod.endsOn` before today is `ended`: the text is
 * shown with that warning and the route is never presented as ongoing. No end date means `not_stated`, which says nothing is known.
 */
export function evaluateSchemePeriod(record, now) {
  const today = istDay(now);
  const period = record.schemePeriod;
  if (!period) return { state: 'not_stated', endsOn: null, message: 'The source does not state a scheme period.' };
  const endsOn = parseDay(period.endsOn);
  if (!endsOn) return { state: 'invalid', endsOn: null, message: 'The recorded period end date is not a valid date.' };
  if (endsOn < today) {
    return {
      state: 'ended',
      endsOn,
      message: `The source's own scheme period ended on ${endsOn}. No later continuation notice was read, so this must not be treated as current. Ask the implementing agency or department.`,
    };
  }
  return { state: 'within_period', endsOn, message: `The source's stated scheme period runs to ${endsOn}. Confirm the current position with the implementing agency.` };
}

// ---------------------------------------------------------------- views

/** Public view of one record: the directory view plus the scheme-period check and a corrected route label. */
export function reviewDeviceRecord(record, now, options = {}) {
  const view = evaluateRecord(record, now, options);
  const period = evaluateSchemePeriod(record, now);
  const window = period.state === 'ended' && view.window.showAsOpen
    ? { ...view.window, status: WINDOW_STATUS.STALE, showAsOpen: false, reasons: [...view.window.reasons, 'scheme_period_ended'] }
    : view.window;
  return {
    ...view,
    window,
    period,
    student: record.student ?? null,
    disability: record.disability ?? null,
    showAsCurrent: window.showAsOpen && period.state !== 'ended',
  };
}

const matches = (list, wanted) => !wanted || !Array.isArray(list) || list.includes('any') || list.includes(wanted);

/**
 * Records grouped by the status of their route, after coarse filters. A filter narrows what is listed; it never says a person is
 * eligible. Every returned view repeats that the mandatory rules are in the source text.
 */
export function listDeviceBenefits(records, now, filters = {}, options = {}) {
  const out = { open: [], ongoing: [], institutionMediated: [], closed: [], notAnnounced: [], unverified: [], notAScheme: [], needsAttention: [] };
  for (const record of records) {
    if (filters.state && !coversState(record, filters.state)) continue;
    if (filters.assetType && !record.assetTypes.includes(filters.assetType)) continue;
    if (filters.studyLevel && !matches(record.student?.levels, filters.studyLevel)) continue;
    if (filters.disabilityKind && !matches(record.disability?.kinds, filters.disabilityKind)) continue;
    const view = reviewDeviceRecord(record, now, options);
    const s = view.window.status;
    if (s === WINDOW_STATUS.OPEN) out.open.push(view);
    else if (s === WINDOW_STATUS.ONGOING) out.ongoing.push(view);
    else if (s === WINDOW_STATUS.INSTITUTION_MEDIATED) out.institutionMediated.push(view);
    else if (s === WINDOW_STATUS.CLOSED) out.closed.push(view);
    else if (s === WINDOW_STATUS.NOT_ANNOUNCED) out.notAnnounced.push(view);
    else if (s === WINDOW_STATUS.UNVERIFIED || s === WINDOW_STATUS.STALE) out.unverified.push(view);
    else if (s === WINDOW_STATUS.NOT_A_SCHEME) out.notAScheme.push(view);
    else out.needsAttention.push(view);
  }
  return out;
}

/** The viral "free laptop for everyone" warning, taken from the asset-benefit directory instead of being restated here. */
export function laptopScamNotice(now, options = {}) {
  const record = ASSET_BENEFIT_RECORDS.find((r) => r.id === 'viral-free-laptop-claims');
  if (!record) return { available: false, notes: ['record_missing'] };
  const view = evaluateRecord(record, now, options);
  return { available: true, id: record.id, name: record.name, status: view.window.status, facts: view.facts, safetyNotes: SAFETY_NOTES, fraudWarning: FRAUD_WARNING };
}

// ---------------------------------------------------------------- repeat-benefit rules

const REPEAT_FIELDS = ['repeatBenefit', 'laptopFrequency', 'oneTimeOnly'];

/**
 * The repeat-benefit and frequency rules each record states, with their source. It reports what each text says and does not say
 * whether two benefits can be held together, because none of the texts read answers that.
 */
export function repeatBenefitRules(records, now, options = {}) {
  const rows = [];
  for (const record of records) {
    for (const field of REPEAT_FIELDS) {
      const fact = record.facts?.[field];
      if (!fact) continue;
      const ev = evaluateFact(fact, now, options);
      rows.push({ recordId: record.id, name: record.name, field, shown: ev.shown, rule: ev.shown ? fact.value : null, quote: ev.shown ? fact.quote : null, sourceUrl: fact.sourceUrl, state: ev.state });
    }
  }
  return { rows, note: 'Each row is that source\'s own rule. No source read says whether benefits from different schemes can be combined, so ask the implementing office.' };
}

// ---------------------------------------------------------------- documents

/**
 * The documents a record names, split into what the official route asks for and a fixed rule for this app: nothing is uploaded or
 * stored here. Each line comes from the `items` list of the record's `documents` or identity-documents fact.
 */
export function documentGuide(record, now, options = {}) {
  const sourceFact = record.facts?.documents || record.facts?.identityDocuments || null;
  const ev = sourceFact ? evaluateFact(sourceFact, now, options) : { shown: false, state: 'missing', notes: ['no_document_fact'] };
  const items = ev.shown && Array.isArray(sourceFact.items) ? sourceFact.items : [];
  return {
    id: record.id,
    shown: ev.shown,
    state: ev.state,
    sourceUrl: sourceFact?.sourceUrl ?? null,
    items: items.map((text) => ({ text, sensitive: SENSITIVE_DOCUMENT_WORDS.test(text) })),
    appRule: 'Civic Help Setu does not collect, scan, upload or store any of these. Hand them over only on the official portal or at the office named in the source.',
    notStated: items.length ? [] : ['The source read does not list documents for this route.'],
  };
}

// ---------------------------------------------------------------- integrity

/** Problems a maintainer must fix before a record can be approved. Empty means the record is internally consistent, not that it is correct. */
export function findIntegrityProblems(records, now, options = {}) {
  const problems = [];
  const ids = new Set();
  for (const record of records) {
    const add = (code, detail) => problems.push({ recordId: record.id, code, detail });
    if (ids.has(record.id)) add('duplicate_id');
    ids.add(record.id);
    if (record.reviewStatus !== 'pending_review') add('not_pending_review', record.reviewStatus);
    if (!checkSourceUrl(record.sourceUrl, options).ok) add('record_source_not_official', record.sourceUrl);
    if (!parseDay(record.lastVerifiedOn)) add('missing_last_verified');
    if (!record.facts || Object.keys(record.facts).length === 0) add('no_facts');
    if (record.application?.mode === 'window' || record.application?.opensOn || record.application?.closesOn) {
      if (!record.application.noticeUrl || !parseDay(record.application.noticeDate)) add('dates_without_dated_notice');
    }
    for (const [field, fact] of Object.entries(record.facts || {})) {
      if (wordCount(fact.quote) > QUOTE_MAX_WORDS) add('quote_too_long', field);
      if (!fact.quote || !String(fact.quote).trim()) add('quote_missing', field);
      if (!fact.locator) add('locator_missing', field);
      if (fact.publishedOn == null && !fact.publishedNote) add('no_date_and_no_basis', field);
      if (fact.publishedOn != null && !parseDay(fact.publishedOn)) add('invalid_published_date', field);
      if (!checkSourceUrl(fact.sourceUrl, options).ok) add('fact_source_not_official', field);
    }
    for (const step of record.journey || []) {
      if (!record.facts?.[step.field]) add('journey_step_without_fact', `${step.n}:${step.field}`);
    }
    if (!Array.isArray(record.notRead) || record.notRead.length === 0) add('not_read_list_missing');
  }
  return problems;
}

/**
 * Checks each quote against supplied source text (a map of source URL to extracted text). Whitespace and quote marks are
 * normalised. Returns misses so a maintainer can re-read the source; an unreadable source is reported, not assumed correct.
 */
export function checkQuotesAgainstText(records, textByUrl) {
  const norm = (s) => String(s).replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
  const prepared = Object.fromEntries(Object.entries(textByUrl).map(([k, v]) => [k, norm(v)]));
  const results = [];
  for (const record of records) {
    for (const [field, fact] of Object.entries(record.facts || {})) {
      const text = prepared[fact.sourceUrl];
      if (text == null) results.push({ recordId: record.id, field, ok: false, reason: 'source_text_not_supplied' });
      else results.push({ recordId: record.id, field, ok: text.includes(norm(fact.quote)), reason: text.includes(norm(fact.quote)) ? null : 'quote_not_found' });
    }
  }
  return results;
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out: every line carries its source, and nothing says an application is open unless verified. */
export function printableDeviceGuide(records, now, options = {}) {
  const lines = printableGuide(records, now, options);
  for (const record of records) {
    const period = evaluateSchemePeriod(record, now);
    if (period.state === 'ended') lines.push(`  ${record.name}: ${period.message}`);
  }
  lines.push(...SAFETY_NOTES.map((n) => `Note: ${n}`));
  lines.push(...COVERAGE_GAPS.map((g) => `Not covered: ${g}`));
  lines.push('Offline help: ask at the District Social Welfare / Disability office, the college or school office, or a Common Service Centre. Take the documents with you; do not give them to an agent.');
  return lines;
}

export { DEVICE_BENEFIT_RECORDS, COVERAGE_GAPS, SAFETY_NOTES };
