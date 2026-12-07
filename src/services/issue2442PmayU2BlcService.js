/**
 * PMAY-U 2.0 BLC (Beneficiary Led Construction) guide engine (#2442).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2442PmayU2BlcData.js). It holds no scheme facts itself and
 * imports the date, source and freshness rules of the PMAY-U 2.0 overview engine (#2441), so the BLC guide and the overview apply one
 * policy: a fact is shown only with an official https source, a short quote, a locator and a fresh last-verified date, and an
 * application window is shown as open only from a dated official notice with an approved review.
 *
 * Two helpers are specific to BLC. `releaseEligibility` reproduces the arithmetic of guideline para 9.7.8 (each house is paid on its own
 * geo-tagged progress). `readinessCheck` compares coarse yes/no answers with the Annexure-2A declaration clauses; it never returns
 * "eligible" and accepts no identifier. Nothing is stored or sent.
 */
import { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateRecord, evaluateFact, diffRecords } from './issue2441PmayU2OverviewService.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateFact, diffRecords };

export const SCHEMA_VERSION = 1;
export const ANSWERS = Object.freeze(['yes', 'no', 'unsure']);

const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];

const findFact = (records, id, field) => records.find((r) => r.id === id)?.facts?.[field] ?? null;

/** Guide-level status: never "open" without a dated notice; BLC selection follows city proposals sanctioned every 3 or 6 months. */
export function guideStatus(records, now, options = {}) {
  const views = records.map((r) => evaluateRecord(r, now, options));
  const anyOpen = views.some((v) => v.window.showAsOpen);
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    vertical: 'BLC',
    label: anyOpen ? 'window_open_per_dated_notice' : 'no_open_window_announced',
    showAsOpen: anyOpen,
    explanation: anyOpen
      ? 'A dated official notice and an approved review show a window as open; confirm it on the official portal.'
      : 'No source states an application window or deadline for BLC. Applications are verified by the ULB and sanctioned in city proposals every 3 or 6 months, so no individual date or selection is promised.',
    invalidRecords: views.filter((v) => v.window.status === WINDOW_STATUS.INVALID).map((v) => v.id),
  };
}

const ORDER = ['pmay-u2-blc-online-application', 'pmay-u2-blc-declaration', 'pmay-u2-blc-pipeline', 'pmay-u2-blc-construction', 'pmay-u2-blc-milestones'];

export function buildGuide(records, now, options = {}) {
  const ranked = [...records].sort((a, b) => {
    const ra = ORDER.indexOf(a.id);
    const rb = ORDER.indexOf(b.id);
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
  });
  return {
    status: guideStatus(records, now, options),
    records: ranked.map((r) => evaluateRecord(r, now, options)),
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

const isCount = (n) => Number.isInteger(n) && n >= 0;

/**
 * Para 9.7.8 arithmetic. Given a project's beneficiary count and how many houses are geo-tagged at lintel and at completed, returns how
 * many beneficiaries meet the trigger for each instalment. It does not promise a payment: every release is also subject to the State's
 * other compliances and no date is stated. Completed houses must have passed lintel.
 */
export function releaseEligibility({ total, atLintelOrBeyond, completed }) {
  if (![total, atLintelOrBeyond, completed].every(isCount)) throw new Error('total, atLintelOrBeyond and completed must be whole numbers of at least 0');
  if (atLintelOrBeyond > total) throw new Error('atLintelOrBeyond cannot exceed total');
  if (completed > atLintelOrBeyond) throw new Error('completed cannot exceed atLintelOrBeyond');
  return {
    firstInstalment: { share: 40, beneficiaries: total, trigger: 'CSMC sanction (para 9.7.2)' },
    secondInstalment: { share: 40, beneficiaries: atLintelOrBeyond, trigger: 'geo-tagged at lintel stage (para 9.7.3)' },
    thirdInstalment: { share: 20, beneficiaries: completed, trigger: 'geo-tagged as completed (para 9.7.4)' },
    independentOfOtherHouses: true,
    paymentDatePromised: false,
    notice: 'Each release is also subject to the State\'s compliances (para 9.7.5); no payment date is stated in the guidelines.',
  };
}

/**
 * Non-binding readiness list against the Annexure-2A clauses. Answers are yes/no/unsure per clause. A "no" means the answer conflicts
 * with a declaration the applicant must sign; "unsure" means check with the ULB. The result is never an eligibility decision.
 */
export function readinessCheck(records, items, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !items.some((i) => i.key === k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const results = items.map((item) => {
    const a = answers?.[item.key];
    if (!ANSWERS.includes(a)) throw new Error(`${item.key} must be one of: ${ANSWERS.join(', ')}`);
    if (SENSITIVE.some((re) => re.test(String(a)))) throw new Error('Answers must not contain identifiers');
    const [id, field] = item.clause;
    const fact = findFact(records, id, field);
    if (!fact) throw new Error(`Readiness item ${item.key} refers to a missing fact ${id}.${field}`);
    const ev = evaluateFact(fact, now, options);
    const status = a === 'yes' ? 'matches_declaration' : a === 'no' ? 'conflicts_with_declaration' : 'check_with_ulb';
    return {
      key: item.key,
      ask: item.ask,
      answer: a,
      status,
      clause: ev.shown ? { value: fact.value, locator: fact.locator, sourceUrl: fact.sourceUrl } : null,
      clauseState: ev.shown ? 'sourced' : ev.state,
    };
  });
  const conflicts = results.filter((r) => r.status === 'conflicts_with_declaration').length;
  const unsure = results.filter((r) => r.status === 'check_with_ulb').length;
  return {
    results,
    summary: conflicts ? 'conflicts_found' : unsure ? 'some_to_confirm' : 'no_conflicts_with_stated_answers',
    notice: 'Indicative only. This is not an eligibility decision or an approval. The ULB verifies each point on the ground and the State and Centre sanction projects.',
  };
}

/** Plain-text sheet; every fact line carries locator, source and dates. */
export function printableGuide(records, now, fraudWarning, options = {}) {
  const guide = buildGuide(records, now, options);
  const lines = [
    `PMAY-U 2.0 BLC guide as of ${guide.status.asOf} (${TIMEZONE}). This is a guide, not an approval or an application.`,
    fraudWarning,
    `Status: ${guide.status.label.replace(/_/g, ' ')}. ${guide.status.explanation}`,
  ];
  for (const r of guide.records) {
    lines.push(`- ${r.name}${r.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of r.facts) lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]`);
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}
