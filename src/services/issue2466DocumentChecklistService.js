/**
 * Reusable, data-driven document checklist generator for asset-benefit applications (#2466).
 *
 * The service holds no scheme facts. It takes scheme records (see issue2466DocumentChecklistData.js), checks that every fact has a
 * source, a locator, a quote and a verification date, decides whether the record may be shown as current, and turns it into a
 * checklist. The same input always gives the same output: items are ordered by document category, then catalogue order.
 *
 * The checklist asks only yes/no questions about conditions a source names (for example "is the applicant disabled"). It never
 * accepts or prints a document number, a scan, an Aadhaar or bank detail, an OTP or a password: answers must be booleans, and
 * any other value is refused. An issuing authority is printed only where the source states one; otherwise the output says the
 * source does not state it.
 *
 * Reused from #2356: the strict date parser, India-date helper, the 30-day freshness limit and the official-domain list.
 */
import {
  DEFAULT_OFFICIAL_DOMAINS,
  MAX_VERIFICATION_AGE_DAYS,
  istDay,
  parseDay,
} from './issue2356ScholarshipAlertService.js';
import { DOCUMENT_CATALOGUE, DOCUMENT_CATEGORIES, SCHEME_RECORDS } from '../data/issue2466DocumentChecklistData.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A source published or last updated longer ago than this is not shown as current. */
export const SOURCE_OLD_DAYS = 365;

export const SCHEME_STATUS = Object.freeze({
  CURRENT: 'current',
  PERIOD_ENDED: 'period_ended',
  CYCLE_ENDED: 'cycle_ended',
  SOURCE_OLD: 'source_old',
  STALE: 'stale',
  INVALID: 'invalid',
});

const NECESSITY = Object.freeze(['mandatory', 'conditional']);
const dayNumber = (day) => Math.round(new Date(`${day}T00:00:00Z`).getTime() / DAY_MS);
const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

const hostOf = (value) => {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};
const isOfficialHttps = (url, domains) => {
  const host = hostOf(url);
  return Boolean(host) && domains.some((d) => host === d || host.endsWith(`.${d}`));
};

const CATEGORY_ORDER = Object.fromEntries(DOCUMENT_CATEGORIES.map((c, i) => [c.id, i]));
const CATALOGUE_ORDER = Object.fromEntries(DOCUMENT_CATALOGUE.map((d, i) => [d.id, i]));
const CATALOGUE_BY_ID = Object.fromEntries(DOCUMENT_CATALOGUE.map((d) => [d.id, d]));

// ---------------------------------------------------------------- catalogue and scheme lookup

export const listDocumentCategories = () => DOCUMENT_CATEGORIES.map((c) => ({ ...c }));
export const listCatalogue = () => DOCUMENT_CATALOGUE.map((d) => ({ ...d }));
export const getScheme = (id, schemes = SCHEME_RECORDS) => schemes.find((s) => s.id === id) || null;

// ---------------------------------------------------------------- validation

/**
 * Returns a list of problems with a scheme record; an empty list means every fact is sourced. Used by evaluateScheme and by the
 * generator, so a malformed record is refused instead of printed.
 */
export function validateScheme(scheme, { officialDomains = DEFAULT_OFFICIAL_DOMAINS, catalogue = CATALOGUE_BY_ID } = {}) {
  const problems = [];
  const add = (p) => problems.push(p);
  if (!scheme || typeof scheme !== 'object') return ['not_an_object'];
  if (!scheme.id) add('missing_id');
  if (!scheme.name) add('missing_name');
  if (!scheme.implementingBody) add('missing_implementing_body');
  if (!isOfficialHttps(scheme.sourceUrl, officialDomains)) add('source_not_official_https');
  if (!parseDay(scheme.lastVerifiedOn)) add('missing_or_invalid_last_verified_date');
  if (scheme.publishedOn == null) {
    if (!scheme.publishedBasis) add('missing_published_date_and_basis');
  } else if (!parseDay(scheme.publishedOn)) add('invalid_published_date');
  if (scheme.validThrough != null && !parseDay(scheme.validThrough)) add('invalid_valid_through');
  if (scheme.validThrough != null && !(scheme.validThroughFact?.quote && scheme.validThroughFact?.locator)) add('valid_through_without_quote');
  for (const key of ['targetGroup', 'applicationRoute']) {
    const f = scheme[key];
    if (f != null && !(f.value && f.quote && f.locator)) add(`${key}_missing_quote_or_locator`);
  }
  const conditions = scheme.conditions || {};
  if (!Array.isArray(scheme.requirements) || !scheme.requirements.length) add('no_requirements');
  const seen = new Set();
  for (const r of scheme.requirements || []) {
    const tag = `requirement:${r?.documentId}`;
    if (!r || !catalogue[r.documentId]) add(`${tag}:unknown_document`);
    if (!r || !NECESSITY.includes(r.necessity)) add(`${tag}:bad_necessity`);
    if (!r?.quote) add(`${tag}:missing_quote`);
    if (!r?.locator) add(`${tag}:missing_locator`);
    if (r?.necessity === 'conditional') {
      if (!r.conditionKey || !r.conditionText) add(`${tag}:conditional_without_condition`);
      else if (!conditions[r.conditionKey]) add(`${tag}:condition_not_declared`);
    }
    if (r?.issuer && !(r.issuerQuote && r.issuerLocator)) add(`${tag}:issuer_without_quote`);
    const dup = `${r?.documentId}|${r?.conditionKey}`;
    if (seen.has(dup)) add(`${tag}:duplicate`);
    seen.add(dup);
  }
  return problems;
}

/** An academic year such as "2025-26" is treated as ended on 31 March of the second year. This is an assumption, stated in output. */
export function academicYearEnd(academicYear) {
  const m = /^(\d{4})-(\d{2})$/.exec(academicYear || '');
  if (!m) return null;
  const endYear = Number(m[1]) + 1;
  if (endYear % 100 !== Number(m[2])) return null;
  return parseDay(`${endYear}-03-31`);
}

/**
 * How one scheme record may be shown on `now`. Only `current` has showAsCurrent. Order: invalid, stale (verification over 30 days
 * old), period ended, academic year ended, source old (published or updated over a year ago), else current. `caveats` list what
 * the source does not say; they do not change the status.
 */
export function evaluateScheme(scheme, now, options = {}) {
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const reasons = validateScheme(scheme, options);
  const caveats = [];
  const out = (status) => ({ id: scheme?.id, status, reasons, caveats, showAsCurrent: status === SCHEME_STATUS.CURRENT });
  if (reasons.length) return out(SCHEME_STATUS.INVALID);

  if (scheme.lastVerifiedOn > today) {
    reasons.push('verified_in_future');
    return out(SCHEME_STATUS.INVALID);
  }
  if (scheme.publishedOn == null) caveats.push('publication_date_not_printed');
  if (!scheme.applicationRoute) caveats.push('application_route_not_stated');
  if (!scheme.academicYear && !scheme.validThrough) caveats.push('cycle_not_stated');

  if (daysBetween(scheme.lastVerifiedOn, today) > maxAge) {
    reasons.push('verification_too_old');
    return out(SCHEME_STATUS.STALE);
  }
  if (scheme.validThrough && scheme.validThrough < today) {
    reasons.push('scheme_period_ended');
    return out(SCHEME_STATUS.PERIOD_ENDED);
  }
  const ayEnd = scheme.validThrough ? null : academicYearEnd(scheme.academicYear);
  if (ayEnd && ayEnd < today) {
    reasons.push('academic_year_ended_assumed_31_march');
    return out(SCHEME_STATUS.CYCLE_ENDED);
  }
  if (scheme.publishedOn && daysBetween(scheme.publishedOn, today) > SOURCE_OLD_DAYS) {
    reasons.push('source_older_than_one_year');
    return out(SCHEME_STATUS.SOURCE_OLD);
  }
  return out(SCHEME_STATUS.CURRENT);
}

export function listSchemes(now, { schemes = SCHEME_RECORDS } = {}, options = {}) {
  return schemes.map((scheme) => ({ scheme, evaluation: evaluateScheme(scheme, now, options) }));
}

// ---------------------------------------------------------------- answers

/** Only booleans for conditions the scheme declares. Anything else (numbers, text, ids, files) is refused. */
function checkAnswers(scheme, answers) {
  if (answers == null) return {};
  if (typeof answers !== 'object' || Array.isArray(answers)) throw new TypeError('Answers must be an object of yes/no values');
  const declared = scheme.conditions || {};
  for (const [key, value] of Object.entries(answers)) {
    if (!Object.prototype.hasOwnProperty.call(declared, key)) throw new Error(`Unknown condition: ${key}`);
    if (typeof value !== 'boolean') throw new TypeError(`Answer for ${key} must be true or false; no other value is accepted`);
  }
  return answers;
}

// ---------------------------------------------------------------- generator

const SAFETY_NOTES = Object.freeze([
  'This list names the kinds of document to gather. Do not write document numbers on it, and do not send scans or photos of documents to anyone who contacts you.',
  'Be careful of anyone who asks you for a payment, an OTP, a password, or documents outside the application route printed on this list.',
  'Confirm the list with the implementing office before you apply: rules and cycles change.',
]);

const statusBanner = (evaluation) => {
  switch (evaluation.status) {
    case SCHEME_STATUS.CURRENT: return 'Based on a source verified recently. Confirm with the implementing office before applying.';
    case SCHEME_STATUS.PERIOD_ENDED: return 'REFERENCE ONLY: the scheme period printed in the source has ended. Do not treat this as an open application.';
    case SCHEME_STATUS.CYCLE_ENDED: return 'REFERENCE ONLY: the academic year in the source has ended (a year is treated as ending on 31 March of its second year). Do not treat this as an open application.';
    case SCHEME_STATUS.SOURCE_OLD: return 'REFERENCE ONLY: the source was published or last updated over a year ago. Rules may have changed.';
    case SCHEME_STATUS.STALE: return 'REFERENCE ONLY: this record was last verified more than 30 days ago.';
    default: return 'NOT SHOWN: the record failed its checks.';
  }
};

/**
 * Builds the checklist for one scheme. `scheme` may be a record or an id from the bundled data. `answers` maps declared condition
 * keys to true or false. A conditional document whose answer is true is required, false is moved to `notNeeded`, and not answered
 * stays in the list marked "check if this applies".
 */
export function generateChecklist(scheme, { answers, now, schemes = SCHEME_RECORDS } = {}, options = {}) {
  const record = typeof scheme === 'string' ? getScheme(scheme, schemes) : scheme;
  if (!record) throw new Error('Unknown scheme');
  if (now === undefined) throw new Error('A date is required to decide whether the record is current');
  const evaluation = evaluateScheme(record, now, options);
  if (evaluation.status === SCHEME_STATUS.INVALID) throw new Error(`Scheme record failed validation: ${evaluation.reasons.join(', ')}`);
  const given = checkAnswers(record, answers);

  const items = [];
  const notNeeded = [];
  for (const r of record.requirements) {
    const doc = CATALOGUE_BY_ID[r.documentId];
    const answer = r.necessity === 'conditional' ? given[r.conditionKey] : undefined;
    const item = {
      documentId: r.documentId,
      name: doc.name,
      category: doc.category,
      necessity: r.necessity === 'mandatory' ? 'required' : answer === true ? 'required_because_condition_met' : answer === false ? 'not_needed' : 'check_if_this_applies',
      condition: r.conditionText ? `Only ${r.conditionText}` : null,
      issuer: r.issuer || null,
      issuerNote: r.issuer ? null : 'The source does not state who issues this.',
      issuerIsParaphrase: Boolean(r.issuer) && r.issuerQuoteBasis === 'paraphrase_per_page_reader',
      source: {
        url: record.sourceUrl,
        publishedOn: record.publishedOn,
        publishedBasis: record.publishedOn ? null : record.publishedBasis,
        locator: r.locator,
        quote: r.quote,
        quoteBasis: r.quoteBasis,
        issuerLocator: r.issuerLocator || null,
        issuerQuote: r.issuerQuote || null,
        lastVerifiedOn: record.lastVerifiedOn,
      },
    };
    (item.necessity === 'not_needed' ? notNeeded : items).push(item);
  }
  const order = (a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || CATALOGUE_ORDER[a.documentId] - CATALOGUE_ORDER[b.documentId] || a.condition?.localeCompare(b.condition || '') || 0;
  items.sort(order);
  notNeeded.sort(order);

  const sections = [];
  const emptyCategories = [];
  for (const c of DOCUMENT_CATEGORIES) {
    const inCategory = items.filter((i) => i.category === c.id);
    if (inCategory.length) sections.push({ category: c.id, label: c.label, items: inCategory });
    else emptyCategories.push({ category: c.id, label: c.label, note: 'This source lists no document in this group.' });
  }

  return {
    schemeId: record.id,
    schemeName: record.name,
    implementingBody: record.implementingBody,
    academicYear: record.academicYear,
    status: evaluation.status,
    showAsCurrent: evaluation.showAsCurrent,
    statusReasons: evaluation.reasons,
    caveats: evaluation.caveats,
    banner: statusBanner(evaluation),
    targetGroup: record.targetGroup || null,
    applicationRoute: record.applicationRoute || { value: null, note: 'The source read does not state the application route. Ask the implementing office; do not use a link from a message or an agent.' },
    source: { url: record.sourceUrl, title: record.sourceTitle, publishedOn: record.publishedOn, publishedBasis: record.publishedOn ? null : record.publishedBasis, lastVerifiedOn: record.lastVerifiedOn },
    sections,
    emptyCategories,
    notNeeded,
    safety: [...SAFETY_NOTES],
    notes: [...(record.notes || [])],
  };
}

/** Documents that appear in every one of the given schemes (reusable across applications). Ids only; no scheme is judged current here. */
export function commonDocuments(schemeIds, { schemes = SCHEME_RECORDS } = {}) {
  if (!Array.isArray(schemeIds) || !schemeIds.length) return [];
  const sets = schemeIds.map((id) => {
    const s = getScheme(id, schemes);
    if (!s) throw new Error(`Unknown scheme: ${id}`);
    return new Set(s.requirements.map((r) => r.documentId));
  });
  return [...sets[0]].filter((d) => sets.every((s) => s.has(d))).sort((a, b) => CATALOGUE_ORDER[a] - CATALOGUE_ORDER[b]);
}

// ---------------------------------------------------------------- printable text

const NECESSITY_LABEL = Object.freeze({
  required: 'Required',
  required_because_condition_met: 'Required (your answer: condition applies)',
  check_if_this_applies: 'Check if this applies to you',
});

/** Plain, print-friendly text. Checkboxes only; there is no place to write a number. */
export function printableChecklist(checklist) {
  const L = [];
  L.push(`DOCUMENT CHECKLIST: ${checklist.schemeName}`);
  if (checklist.academicYear) L.push(`Year in source: ${checklist.academicYear}`);
  L.push(`Implementing body: ${checklist.implementingBody}`);
  L.push(`Status: ${checklist.banner}`);
  L.push(`Source: ${checklist.source.url}`);
  L.push(`Source date: ${checklist.source.publishedOn || `not printed (${checklist.source.publishedBasis})`}. Last verified: ${checklist.source.lastVerifiedOn}`);
  if (checklist.caveats.length) L.push(`The source does not give: ${checklist.caveats.map((c) => c.replace(/_/g, ' ')).join('; ')}`);
  L.push('');
  if (checklist.targetGroup) L.push(`Who it is for (from the source): ${checklist.targetGroup.value}`, '');
  L.push(checklist.applicationRoute.value ? `How to apply (from the source): ${checklist.applicationRoute.value}` : `How to apply: ${checklist.applicationRoute.note}`, '');
  for (const section of checklist.sections) {
    L.push(section.label.toUpperCase());
    for (const item of section.items) {
      L.push(`[ ] ${item.name}  (${NECESSITY_LABEL[item.necessity]})`);
      if (item.condition) L.push(`      ${item.condition}`);
      L.push(`      Issued by: ${item.issuer ? `${item.issuer}${item.issuerIsParaphrase ? ' (wording paraphrased)' : ''}` : item.issuerNote}`);
    }
    L.push('');
  }
  if (checklist.notNeeded.length) {
    L.push('NOT NEEDED FOR YOU (by your answers)', ...checklist.notNeeded.map((i) => `- ${i.name}`), '');
  }
  if (checklist.emptyCategories.length) {
    L.push('NOT LISTED BY THIS SOURCE', ...checklist.emptyCategories.map((c) => `- ${c.label}`), '');
  }
  L.push('SAFETY', ...checklist.safety.map((s) => `- ${s}`));
  return L.join('\n');
}
