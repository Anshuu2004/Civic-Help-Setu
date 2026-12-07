/**
 * PMAY-U 2.0 ARH (Affordable Rental Housing) access guide engine (#2444).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2444PmayU2ArhData.js). It holds no scheme facts itself and
 * imports the date, source and freshness rules of the PMAY-U 2.0 overview engine (#2441), so one policy applies: a fact is shown only
 * with an official https source, a short quote, a locator and a fresh last-verified date, and an application window is shown as open
 * only from a dated official notice with an approved review.
 *
 * ARH is renting through an operator, and the sources read give no national tenant registration form. So this engine never produces an
 * application link. `operatorListingGate` decides whether the page of one named ULB, concessionaire or entity may be linked: it must be on
 * an official https host and verified recently, and even then the guide never says homes are available. `maxRentSchedule` shows the
 * ceiling the guidelines allow for rent increases on a rent the caller supplies. Facts about the older ARHC scheme are returned as history
 * with a caveat. Nothing is stored or sent.
 */
import {
  WINDOW_STATUS,
  TIMEZONE,
  MAX_VERIFICATION_AGE_DAYS,
  istDay,
  parseDay,
  checkSourceUrl,
  evaluateRecord,
  evaluateFact,
  diffRecords,
} from './issue2441PmayU2OverviewService.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateFact, diffRecords };

export const SCHEMA_VERSION = 1;
export const OPERATOR_MODELS = Object.freeze(['model1', 'model2']);

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i];
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (from, to) => Math.round((new Date(`${to}T00:00:00+05:30`) - new Date(`${from}T00:00:00+05:30`)) / DAY_MS);
const findFact = (records, id, field) => records.find((r) => r.id === id)?.facts?.[field] ?? null;

/** Guide-level status. ARH is institution-mediated; the guide is never "open". */
export function guideStatus(records, now, options = {}) {
  const views = records.map((r) => evaluateRecord(r, now, options));
  const anyOpen = views.some((v) => v.window.showAsOpen);
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    vertical: 'ARH',
    label: anyOpen ? 'window_open_per_dated_notice' : 'institution_mediated_no_window_announced',
    showAsOpen: anyOpen,
    explanation: anyOpen
      ? 'A dated official notice and an approved review show a window as open; confirm it on the official portal.'
      : 'ARH is rental housing run by ULBs, concessionaires and entities. No source read gives a national tenant registration form or a tenant application window, and no list of operating projects was read, so this guide shows none as open or available.',
    invalidRecords: views.filter((v) => v.window.status === WINDOW_STATUS.INVALID).map((v) => v.id),
  };
}

const ORDER = ['pmay-u2-arh-legacy-vs-current', 'pmay-u2-arh-find-and-apply', 'pmay-u2-arh-tenant-conditions'];

/** The guide view. Facts flagged `historical` (older ARHC scheme) are returned separately with their caveat, never as current rules. */
export function buildGuide(records, now, options = {}) {
  const ranked = [...records].sort((a, b) => {
    const ra = ORDER.indexOf(a.id);
    const rb = ORDER.indexOf(b.id);
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
  });
  return {
    status: guideStatus(records, now, options),
    records: ranked.map((r) => {
      const view = evaluateRecord(r, now, options);
      const historicalFacts = view.facts.filter((f) => r.facts[f.field]?.historical).map((f) => ({ ...f, caveat: r.facts[f.field].caveat }));
      return { ...view, facts: view.facts.filter((f) => !r.facts[f.field]?.historical), historicalFacts, gaps: r.gaps ?? [] };
    }),
    missingRecords: ORDER.filter((id) => !records.some((r) => r.id === id)),
  };
}

/** Ordered journey; a step whose facts are all stale or unsourced is `withheld`. A reference to a missing fact throws. */
export function buildJourney(records, journey, now, options = {}) {
  return [...journey]
    .sort((a, b) => a.order - b.order)
    .map((step) => {
      const facts = [];
      const withheld = [];
      for (const [id, field] of step.refs) {
        const fact = findFact(records, id, field);
        if (!fact) throw new Error(`Journey step ${step.id} refers to a missing fact ${id}.${field}`);
        const ev = evaluateFact(fact, now, options);
        if (ev.shown) facts.push({ recordId: id, field, value: fact.value, locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn });
        else withheld.push({ recordId: id, field, state: ev.state });
      }
      return { order: step.order, id: step.id, title: step.title, where: step.where, state: facts.length ? 'shown' : 'withheld', facts, withheld };
    });
}

/** Topics no source states, so they are never mistaken for "no rule exists" or for a requirement. */
export function listGaps(records) {
  return records.flatMap((r) => (r.gaps ?? []).map((g) => ({ recordId: r.id, ...g })));
}

/** Facts where an older scheme or two texts differ. */
export function supersessionNotes(records) {
  const out = [];
  for (const r of records) for (const [field, f] of Object.entries(r.facts || {})) if (f.caveat) out.push({ recordId: r.id, field, caveat: f.caveat, historical: Boolean(f.historical) });
  return out;
}

/**
 * May the page of one named ULB, concessionaire or entity be linked from the guide? Inputs describe the page, never a person. The page
 * must be on an official https host, verified on a valid day not in the future and not older than the freshness limit. Even then the
 * result says availability is not asserted: stock and occupancy are read live on that page.
 */
export function operatorListingGate(listing, now, options = {}) {
  const allowed = ['name', 'model', 'operatorName', 'pageUrl', 'verifiedOn', 'showsStock', 'showsRent', 'showsOccupancy'];
  const extra = Object.keys(listing || {}).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`Fields not accepted: ${extra.join(', ')}`);
  for (const v of Object.values(listing || {})) if (typeof v === 'string' && SENSITIVE.some((re) => re.test(v))) throw new Error('Listing fields must not contain identifiers');

  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  const today = istDay(now);
  const l = listing || {};
  const reasons = [];
  if (!l.name || typeof l.name !== 'string') reasons.push('missing_name');
  if (!OPERATOR_MODELS.includes(l.model)) reasons.push('model_must_be_model1_or_model2');
  if (!l.operatorName || typeof l.operatorName !== 'string') reasons.push('missing_operator_name');
  const src = checkSourceUrl(l.pageUrl, options);
  if (!src.ok) reasons.push(`page_${src.reason}`);
  const verified = parseDay(l.verifiedOn);
  if (!verified) reasons.push('verified_on_missing_or_invalid');
  else if (verified > today) reasons.push('verified_in_future');
  else if (dayDiff(verified, today) > maxAge) reasons.push('verification_too_old');
  for (const k of ['showsStock', 'showsRent', 'showsOccupancy']) if (typeof l[k] !== 'boolean') reasons.push(`${k}_must_be_true_or_false`);
  const detailGaps = ['showsStock', 'showsRent', 'showsOccupancy'].filter((k) => l[k] === false).map((k) => `${k}_false`);
  const link = reasons.length === 0;
  return {
    asOf: today,
    timezone: TIMEZONE,
    linkable: link,
    status: link ? 'linkable_official_page' : reasons.includes('verification_too_old') ? 'stale' : 'not_linkable',
    reasons,
    pageGaps: link ? detailGaps : [],
    availabilityAsserted: false,
    notice: 'Linking a page does not mean homes are available. Stock, rent and occupancy are read on that page; renting is by a written agreement with the operator or ULB, not through this guide.',
  };
}

/**
 * Ceiling on rent increases for a monthly rent the caller supplies. Model-1: 8% every two years, at most 20% in aggregate over 5 years.
 * Model-2: at most 8% every two years, with no aggregate cap in the sources read. The guidelines do not say whether the 8% compounds, so
 * both readings are returned and the higher is the ceiling. The initial rent is set locally and is never stated nationally.
 */
export function maxRentSchedule(initialMonthlyRent, model) {
  const n = initialMonthlyRent;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 1000000) throw new Error('initialMonthlyRent must be a number above 0 and at most 1000000');
  if (!OPERATOR_MODELS.includes(model)) throw new Error(`model must be one of: ${OPERATOR_MODELS.join(', ')}`);
  const years = model === 'model1' ? [0, 2, 4] : [0, 2, 4, 6];
  const rows = years.map((fromYear, step) => {
    const compounded = n * 1.08 ** step;
    const simple = n * (1 + 0.08 * step);
    let ceiling = Math.max(compounded, simple);
    if (model === 'model1') ceiling = Math.min(ceiling, n * 1.2);
    return { fromYear, toYear: model === 'model1' && fromYear === 4 ? 5 : fromYear + 2, compoundedMonthlyRent: Math.round(compounded), simpleMonthlyRent: Math.round(simple), ceilingMonthlyRent: Math.round(ceiling) };
  });
  return {
    model,
    initialMonthlyRent: n,
    rows,
    aggregateCapPercent: model === 'model1' ? 20 : null,
    notice: 'Indicative ceiling only (guidelines para 5.3.6 and FAQ). The rent agreement decides what you pay; the initial rent is fixed locally from a survey.',
  };
}

/** Plain-text sheet; every fact line carries locator, source and dates; history, caveats and gaps are printed. */
export function printableGuide(records, now, fraudWarning, options = {}) {
  const guide = buildGuide(records, now, options);
  const lines = [
    `PMAY-U 2.0 ARH guide as of ${guide.status.asOf} (${TIMEZONE}). This is a guide, not an application, a booking or an offer of a home.`,
    fraudWarning,
    `Status: ${guide.status.label.replace(/_/g, ' ')}. ${guide.status.explanation}`,
  ];
  for (const r of guide.records) {
    lines.push(`- ${r.name}${r.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of r.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    for (const f of r.historicalFacts) lines.push(`    HISTORY ONLY ${f.field}: ${f.value} [${f.locator}] CAVEAT: ${f.caveat}`);
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of r.gaps) lines.push(`    NOT STATED (${g.topic}): ${g.note}`);
  }
  return lines;
}
