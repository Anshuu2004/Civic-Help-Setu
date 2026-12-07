/**
 * State and UT coverage map engine for physical-asset welfare schemes (#2468).
 *
 * A pure, dependency-free service over the model in src/data/issue2468StateUtCoverageData.js. It holds no scheme facts. It decides
 * what each state/UT x scheme cell may be shown as:
 *
 *   covered    only when the cell has official-source evidence that was read (https official host, locator, quote, valid dates,
 *              verified within the freshness limit) and the quote itself shows the state/UT and a count above zero.
 *   not_found  the official source was read and the state/UT is absent from it or listed with zero. Not proof that no support exists.
 *   unverified everything else: no cell, no evidence, a non-official or stale source, or evidence that does not match the claim.
 *
 * A stale cell is never shown as covered; it is shown as unverified with the reason `stale`. Source checks, date parsing and
 * freshness come from the #2346 engine and are reused, not copied. Nothing here stores or sends user data.
 */

import { evaluateFact, istDay, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2346ResearchFellowshipService.js';
import { COVERAGE_MODEL } from '../data/issue2468StateUtCoverageData.js';

export { MAX_VERIFICATION_AGE_DAYS, TIMEZONE };

export const COVERAGE_STATUS = Object.freeze({
  COVERED: 'covered',
  NOT_FOUND: 'not_found',
  UNVERIFIED: 'unverified',
});

/** Plain-language meaning of each status. None of them says a person is eligible or that a benefit is open now. */
export const STATUS_MEANING = Object.freeze({
  covered: 'An official source read for this map shows this support was delivered here in the period stated. It does not mean it is open now or that you qualify.',
  not_found: 'The official source read for this map has no delivery for this state/UT in the period stated. Support may still exist elsewhere; ask the state office.',
  unverified: 'No official source has been read for this state/UT and scheme, or the earlier reading is too old. Do not assume anything.',
});

export const DISCLAIMER = 'Never pay an agent or share OTP, Aadhaar or bank details to get a benefit. Check the official page and visit the state office yourself.';

const MAX_QUOTE_LENGTH = 300;
const REASONS = Object.freeze(['units_delivered_in_period', 'zero_in_period', 'absent_from_table']);

// ---------------------------------------------------------------- model checks

/** Returns a list of problems with a model (empty when it is well-formed). Used by tests and before a maintainer approves data. */
export function validateModel(model = COVERAGE_MODEL) {
  const problems = [];
  const places = model.statesAndUts || [];
  const states = places.filter((p) => p.type === 'state').length;
  const uts = places.filter((p) => p.type === 'ut').length;
  if (states !== 28 || uts !== 8) problems.push(`expected 28 states and 8 UTs, found ${states} and ${uts}`);
  const codes = new Set(places.map((p) => p.code));
  if (codes.size !== places.length) problems.push('duplicate state/UT code');
  const schemeIds = new Set((model.schemes || []).map((s) => s.id));
  const seen = new Set();
  for (const cell of model.cells || []) {
    const key = `${cell.stateCode}:${cell.schemeId}`;
    if (!codes.has(cell.stateCode)) problems.push(`unknown state/UT code in ${key}`);
    if (!schemeIds.has(cell.schemeId)) problems.push(`unknown scheme in ${key}`);
    if (seen.has(key)) problems.push(`duplicate cell ${key}`);
    seen.add(key);
  }
  return problems;
}

// ---------------------------------------------------------------- one cell

function checkEvidence(cell, now, options) {
  if (!cell.locator || !String(cell.locator).trim()) return 'missing_locator';
  if (!cell.quote || !String(cell.quote).trim()) return 'missing_quote';
  if (String(cell.quote).length > MAX_QUOTE_LENGTH) return 'quote_too_long';
  const fact = evaluateFact(
    { value: cell.quote, sourceUrl: cell.sourceUrl, publishedOn: cell.publishedOn ?? null, lastVerifiedOn: cell.lastVerifiedOn },
    now,
    options,
  );
  if (!fact.shown) return fact.state === 'stale' ? 'stale' : fact.notes[0] || 'evidence_not_valid';
  if (!cell.publishedOn && !cell.publicationBasis) return 'publication_date_basis_missing';
  const declared = cell.declaredStatus;
  if (declared === COVERAGE_STATUS.COVERED) {
    if (!(Number.isInteger(cell.units) && cell.units > 0)) return 'covered_without_positive_count';
    if (!cell.sourceLabel || !cell.quote.includes(cell.sourceLabel)) return 'quote_does_not_name_state';
    if (!cell.quote.includes(String(cell.units))) return 'quote_does_not_show_count';
    if (cell.reason !== 'units_delivered_in_period') return 'reason_mismatch';
  } else if (declared === COVERAGE_STATUS.NOT_FOUND) {
    if (!REASONS.includes(cell.reason)) return 'unknown_reason';
    if (cell.reason === 'zero_in_period') {
      if (cell.units !== 0) return 'zero_reason_needs_zero_count';
      if (!cell.sourceLabel || !cell.quote.includes(cell.sourceLabel)) return 'quote_does_not_name_state';
    }
    if (cell.reason === 'units_delivered_in_period') return 'reason_mismatch';
  } else {
    return 'declared_status_not_supported';
  }
  return null;
}

/** The public view of one cell on `now`. `status` is what may be shown; `declared` is what the data claims. */
export function evaluateCell(cell, place, now, options = {}) {
  const base = { stateCode: place.code, schemeId: cell?.schemeId ?? null };
  if (!cell) return { ...base, status: COVERAGE_STATUS.UNVERIFIED, declared: null, reasons: ['no_cell'], evidence: null };
  const problem = checkEvidence(cell, now, options);
  if (problem) {
    return { ...base, status: COVERAGE_STATUS.UNVERIFIED, declared: cell.declaredStatus ?? null, reasons: [problem], evidence: null };
  }
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  return {
    ...base,
    status: cell.declaredStatus,
    declared: cell.declaredStatus,
    reasons: [cell.reason],
    units: cell.units,
    reviewed: cell.reviewStatus === 'approved',
    evidence: {
      sourceUrl: cell.sourceUrl,
      publishedOn: cell.publishedOn ?? null,
      publicationBasis: cell.publicationBasis ?? null,
      lastVerifiedOn: cell.lastVerifiedOn,
      locator: cell.locator,
      quote: cell.quote,
      periodLabel: cell.periodLabel ?? null,
      reverifyBy: addDays(cell.lastVerifiedOn, maxAge),
    },
  };
}

function addDays(day, n) {
  const t = new Date(`${day}T00:00:00.000+05:30`).getTime() + n * 24 * 60 * 60 * 1000;
  return istDay(new Date(t));
}

// ---------------------------------------------------------------- the whole map

/** Every state/UT x scheme pair, in the order of the official list. A pair with no cell is `unverified`. */
export function buildCoverageMap(model = COVERAGE_MODEL, now = new Date(), options = {}) {
  const cellOf = new Map((model.cells || []).map((c) => [`${c.stateCode}:${c.schemeId}`, c]));
  const rows = model.statesAndUts.map((place) => {
    const bySchemes = {};
    for (const scheme of model.schemes) {
      const cell = cellOf.get(`${place.code}:${scheme.id}`);
      const view = evaluateCell(cell ? { ...cell, schemeId: scheme.id } : null, place, now, options);
      bySchemes[scheme.id] = { ...view, schemeId: scheme.id };
    }
    return { code: place.code, name: place.name, type: place.type, schemes: bySchemes };
  });
  return { asOf: istDay(now), timezone: TIMEZONE, schemeIds: model.schemes.map((s) => s.id), rows };
}

const tally = () => ({ covered: 0, not_found: 0, unverified: 0 });

/**
 * Counts of how many of the 36 states/UTs are covered. `anyScheme` counts a place once if at least one tracked scheme is covered.
 * `headline` is plain text that always states the denominator and that coverage is a past delivery, not current availability.
 */
export function summarizeCoverage(map) {
  const total = map.rows.length;
  const byScheme = {};
  for (const id of map.schemeIds) byScheme[id] = tally();
  const anyScheme = tally();
  for (const row of map.rows) {
    const statuses = map.schemeIds.map((id) => row.schemes[id].status);
    for (const id of map.schemeIds) byScheme[id][row.schemes[id].status] += 1;
    if (statuses.includes(COVERAGE_STATUS.COVERED)) anyScheme.covered += 1;
    else if (statuses.includes(COVERAGE_STATUS.NOT_FOUND)) anyScheme.not_found += 1;
    else anyScheme.unverified += 1;
  }
  const headline = `${anyScheme.covered} of ${total} states/UTs show delivery for at least one tracked scheme in the official source read (as of ${map.asOf}); ${anyScheme.not_found} have none found there and ${anyScheme.unverified} are unverified. This is past delivery, not a promise that a benefit is open now.`;
  return { total, byScheme, anyScheme, headline };
}

/** Codes of the states/UTs with a given status for one scheme. */
export function placesWithStatus(map, schemeId, status) {
  if (!map.schemeIds.includes(schemeId)) throw new Error(`Unknown scheme: ${schemeId}`);
  return map.rows.filter((r) => r.schemes[schemeId].status === status).map((r) => r.code);
}

/** One state/UT with every scheme, for a citizen page. Throws on an unknown code instead of guessing. */
export function lookupPlace(map, code) {
  const row = map.rows.find((r) => r.code === String(code).toUpperCase());
  if (!row) throw new Error(`Unknown state/UT code: ${code}`);
  return { ...row, meaning: STATUS_MEANING, disclaimer: DISCLAIMER };
}

/** Plain-text lines for print or low-bandwidth use. Every covered or not-found line shows its source and dates. */
export function printableCoverage(map, schemes = []) {
  const names = Object.fromEntries(schemes.map((s) => [s.id, s.name]));
  const lines = [`Coverage map as of ${map.asOf} (${map.timezone}). ${summarizeCoverage(map).headline}`, DISCLAIMER];
  for (const row of map.rows) {
    for (const id of map.schemeIds) {
      const c = row.schemes[id];
      const label = names[id] || id;
      if (c.status === COVERAGE_STATUS.UNVERIFIED) {
        lines.push(`${row.name} | ${label} | unverified (${c.reasons.join(', ')})`);
      } else {
        const e = c.evidence;
        lines.push(`${row.name} | ${label} | ${c.status} | ${e.periodLabel ?? ''} | ${e.sourceUrl} | published ${e.publishedOn ?? e.publicationBasis} | verified ${e.lastVerifiedOn} | ${e.locator}`);
      }
    }
  }
  return lines;
}
