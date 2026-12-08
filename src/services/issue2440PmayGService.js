/**
 * PMAY-G rural house assistance guide engine (#2440).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2440PmayGData.js). It holds no scheme facts itself and
 * reuses the date, source and fact rules of the PMAY-U 2.0 engine (#2441) by import, so both guides apply one freshness policy: a fact is
 * shown only with an https official-domain source, a short quote, a locator and a fresh last-verified date; an application window is
 * shown as open only from a dated official notice. PMAY-G is a list-and-survey scheme, so the guide never presents a first-come
 * application, and a fact that the Ministry has since revised (the 2022 exclusion list) is returned as history, not as the current rule.
 *
 * Nothing here sends or stores user data. The help router accepts only a topic name and rejects anything that looks like an identifier.
 */
import {
  WINDOW_STATUS,
  TIMEZONE,
  MAX_VERIFICATION_AGE_DAYS,
  istDay,
  evaluateRecord,
  evaluateFact,
  diffRecords,
} from './issue2441PmayU2OverviewService.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateFact, diffRecords };

export const SCHEMA_VERSION = 1;
export const HELP_TOPICS = Object.freeze([
  'not_in_list',
  'wrongly_deleted',
  'survey_ekyc_problem',
  'sanction_not_received',
  'instalment_not_received',
  'contractor_or_payment_demand',
  'grievance_unresolved',
]);

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

/** The guide-level status label. It never says "open": no dated official notice exists, and selection is by verified list. */
export function guideStatus(records, now, options = {}) {
  const views = records.map((r) => evaluateRecord(r, now, options));
  const anyOpen = views.some((v) => v.window.showAsOpen);
  const invalid = views.filter((v) => v.window.status === WINDOW_STATUS.INVALID).map((v) => v.id);
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    label: anyOpen ? 'window_open_per_dated_notice' : 'no_open_window_announced',
    showAsOpen: anyOpen,
    selectionModel: 'verified_list_and_survey',
    explanation: anyOpen
      ? 'A dated official notice and an approved review show a window as open; check it on the official portal.'
      : 'No source states an application window or deadline. PMAY-G selects households from verified lists (SECC 2011, Awaas+ 2018 and the Awaas+ 2024 survey), not first-come. Ask your Gram Panchayat or Block office whether your State\'s survey is running.',
    invalidRecords: invalid,
  };
}

/** Full public view: scheme record first, then the process records in fixed order. */
export function buildGuide(records, now, options = {}) {
  const order = ['pmay-g-scheme', 'pmay-g-selection', 'pmay-g-construction', 'pmay-g-help'];
  const ranked = [...records].sort((a, b) => {
    const ra = order.indexOf(a.id);
    const rb = order.indexOf(b.id);
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
  });
  return {
    status: guideStatus(records, now, options),
    records: ranked.map((r) => {
      const view = evaluateRecord(r, now, options);
      // Facts flagged historical are returned separately so a caller cannot mistake them for the current rule.
      const historical = view.facts.filter((f) => r.facts[f.field]?.historical).map((f) => ({ ...f, caveat: r.facts[f.field].caveat }));
      const current = view.facts.filter((f) => !r.facts[f.field]?.historical);
      return { ...view, facts: current, historicalFacts: historical };
    }),
    missingRecords: order.filter((id) => !records.some((r) => r.id === id)),
  };
}

const findFact = (records, id, field) => {
  const rec = records.find((r) => r.id === id);
  const fact = rec?.facts?.[field];
  return { rec, fact };
};

/**
 * Resolves the ordered journey. A step lists its sourced facts; a fact that is stale or unsourced is withheld, and a step with no
 * shown fact is returned as `withheld`, never as a step the citizen can rely on. A journey reference that points at a missing fact
 * throws, so a data typo cannot silently drop guidance.
 */
export function buildJourney(records, journey, now, options = {}) {
  return [...journey]
    .sort((a, b) => a.order - b.order)
    .map((step) => {
      const facts = [];
      const withheld = [];
      for (const [id, field] of step.refs) {
        const { fact } = findFact(records, id, field);
        if (!fact) throw new Error(`Journey step ${step.id} refers to a missing fact ${id}.${field}`);
        const ev = evaluateFact(fact, now, options);
        if (ev.shown) facts.push({ recordId: id, field, value: fact.value, locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn });
        else withheld.push({ recordId: id, field, state: ev.state });
      }
      return { order: step.order, id: step.id, title: step.title, where: step.where, state: facts.length ? 'shown' : 'withheld', facts, withheld };
    });
}

/** Document list: items a source names, and items no source names (unverified, never shown as required). */
export function buildDocumentList(documents, records, now, options = {}) {
  const make = (d) => {
    let sourceState = 'no_source_names_this_item';
    let fact = null;
    if (d.ref) {
      const [id, field] = d.ref.split(':');
      const found = findFact(records, id, field).fact;
      if (!found) throw new Error(`Document ${d.item} refers to a missing fact ${d.ref}`);
      const ev = evaluateFact(found, now, options);
      sourceState = ev.shown ? 'sourced' : ev.state;
      if (ev.shown) fact = { locator: found.locator, sourceUrl: found.sourceUrl };
    }
    const required = d.status === 'named_in_source' && sourceState === 'sourced';
    return {
      item: d.item,
      stage: d.stage,
      enterOnlyIn: d.onlyIn,
      note: d.note,
      sourceState,
      source: fact,
      showAsRequired: required,
      label: required ? 'named in an official source' : 'unverified: no current official source names this; ask the Block office',
    };
  };
  const items = documents.map(make);
  return { collectsNothing: true, items, notice: 'Civic Help Setu does not collect or store any of these items. Enter them only in the official app or portal.' };
}

/** Routes a help topic to its sourced steps. Accepts a topic name only; nothing is stored or sent. */
export function helpRoute(records, routes, topic, now, options = {}) {
  if (typeof topic !== 'string' || !HELP_TOPICS.includes(topic)) throw new Error(`topic must be one of: ${HELP_TOPICS.join(', ')}`);
  if (SENSITIVE.some((re) => re.test(topic))) throw new Error('Topic must not contain identifiers');
  const steps = [];
  const withheld = [];
  for (const ref of routes[topic] || []) {
    const [id, field] = ref.split(':');
    const { fact } = findFact(records, id, field);
    if (!fact) throw new Error(`Route ${topic} refers to a missing fact ${ref}`);
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) steps.push({ recordId: id, field, value: fact.value, locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn });
    else withheld.push({ recordId: id, field, state: ev.state });
  }
  return {
    topic,
    steps,
    withheld,
    notice: 'This is a navigation aid. It does not file a complaint, change a list or approve anything. A timeline applies only where a step quotes one.',
  };
}

/** Facts whose current value differs from an older official text. Returned so a reviewer sees what a reader could confuse. */
export function supersessionNotes(records) {
  const out = [];
  for (const r of records) {
    for (const [field, f] of Object.entries(r.facts || {})) {
      if (f.caveat) out.push({ recordId: r.id, field, caveat: f.caveat, historical: Boolean(f.historical) });
    }
  }
  return out;
}

/** Plain-text sheet. Every fact line carries locator, source and dates; historical facts are marked and never listed as current. */
export function printableGuide(records, now, fraudWarning, options = {}) {
  const guide = buildGuide(records, now, options);
  const lines = [
    `PMAY-G guide as of ${guide.status.asOf} (${TIMEZONE}). This is a guide, not an approval or an application.`,
    fraudWarning,
    `Status: ${guide.status.label.replace(/_/g, ' ')}. ${guide.status.explanation}`,
  ];
  for (const r of guide.records) {
    lines.push(`- ${r.name}${r.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of r.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    for (const f of r.historicalFacts) lines.push(`    HISTORY ONLY ${f.field}: ${f.value} [${f.locator}] CAVEAT: ${f.caveat}`);
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}
