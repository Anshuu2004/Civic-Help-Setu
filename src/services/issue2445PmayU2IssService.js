/**
 * PMAY-U 2.0 ISS (Interest Subsidy Scheme) home-loan checklist engine (#2445).
 *
 * A pure, dependency-free service over versioned records and rule parameters (see src/data/issue2445PmayU2IssData.js). It imports the
 * date, source and freshness rules of the PMAY-U 2.0 overview engine (#2441). It holds NO scheme figures: the income bands, loan and
 * house-value limits, carpet area, minimum tenure, cut-off date and the 20-year rule are read from `rules`, and each rule points to a
 * sourced fact whose text must contain the figure (`verifyRules` reports any drift). A rule whose source fact is stale or unsourced is
 * withheld, never applied, so an old figure cannot silently decide a result.
 *
 * `checkIssConditions` compares a household's coarse answers with those rules and returns, per condition, matches / conflicts /
 * check_with_lender / not_answered / withheld. It never returns "eligible", does not compute a subsidy (the official calculator does that)
 * and accepts no identifier. Nothing is stored or sent.
 */
import {
  WINDOW_STATUS,
  TIMEZONE,
  MAX_VERIFICATION_AGE_DAYS,
  istDay,
  parseDay,
  evaluateRecord,
  evaluateFact,
  diffRecords,
} from './issue2441PmayU2OverviewService.js';

export { WINDOW_STATUS, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, istDay, evaluateFact, diffRecords };

export const SCHEMA_VERSION = 1;
export const TRI = Object.freeze(['yes', 'no', 'unsure']);
export const PURPOSES = Object.freeze(['purchase', 'repurchase', 'construction', 'land_plus_construction', 'land_only', 'repair_extension']);
export const CALCULATOR_URL = 'https://pmaymis.gov.in/PMAYMIS2_2024/Content/html/Subsidy-Calculator.html';

const ANSWER_KEYS = ['annualIncomeRupees', 'loanSanctionDate', 'loanDisbursalDate', 'loanAmountRupees', 'propertyValueRupees', 'carpetAreaSqm', 'tenureYears', 'ownsOtherPuccaHouse', 'housingBenefitLast20Years', 'purpose', 'lenderHasMoU'];
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (from, to) => Math.round((new Date(`${to}T00:00:00+05:30`) - new Date(`${from}T00:00:00+05:30`)) / DAY_MS);
const addDays = (day, n) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
const findFact = (records, id, field) => records.find((r) => r.id === id)?.facts?.[field] ?? null;
const rupees = (n) => `Rs ${Number(n).toLocaleString('en-IN')}`;

/** Guide-level status. ISS is institution-mediated and the guide is never "open". */
export function guideStatus(records, now, options = {}) {
  const views = records.filter((r) => r.vertical === 'ISS').map((r) => evaluateRecord(r, now, options));
  const anyOpen = views.some((v) => v.window.showAsOpen);
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    vertical: 'ISS',
    label: anyOpen ? 'window_open_per_dated_notice' : 'institution_mediated_no_window_announced',
    showAsOpen: anyOpen,
    explanation: anyOpen
      ? 'A dated official notice and an approved review show a window as open; confirm it on the official portal.'
      : 'ISS is processed by lenders after the family registers its demand on the portal. The sources read give a loan cut-off date but no application window or deadline, so none is shown as open.',
    invalidRecords: views.filter((v) => v.window.status === WINDOW_STATUS.INVALID).map((v) => v.id),
  };
}

const ORDER = ['pmay-u2-iss-eligibility-extra', 'pmay-u2-iss-lender-route', 'pmay-u2-iss-after-subsidy', 'pmay-u2-iss-calculator'];

export function buildGuide(records, now, options = {}) {
  const mine = records.filter((r) => ORDER.includes(r.id));
  const ranked = [...mine].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  return {
    status: guideStatus(records, now, options),
    records: ranked.map((r) => ({ ...evaluateRecord(r, now, options), gaps: r.gaps ?? [] })),
    missingRecords: ORDER.filter((id) => !records.some((r) => r.id === id)),
  };
}

/** Ordered journey over facts in any of the supplied records. A step with no shown fact is withheld; a missing reference throws. */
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
        if (ev.shown) facts.push({ recordId: id, field, value: fact.value, caveat: fact.caveat ?? null, locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn });
        else withheld.push({ recordId: id, field, state: ev.state });
      }
      return { order: step.order, id: step.id, title: step.title, where: step.where, state: facts.length ? 'shown' : 'withheld', facts, withheld };
    });
}

/** Topics no source states. */
export function listGaps(records) {
  return records.flatMap((r) => (r.gaps ?? []).map((g) => ({ recordId: r.id, ...g })));
}

/** Facts where two official texts differ. */
export function supersessionNotes(records) {
  const out = [];
  for (const r of records) for (const [field, f] of Object.entries(r.facts || {})) if (f.caveat) out.push({ recordId: r.id, field, caveat: f.caveat });
  return out;
}

/**
 * Checks that every rule is still backed by its source fact: the fact must exist and its text must contain every `mustContain` string.
 * Returns the rules that no longer match, so a change in the sourced fact is noticed before the figure is used.
 */
export function verifyRules(rules, records) {
  const drift = [];
  for (const rule of rules) {
    const fact = findFact(records, rule.factRef[0], rule.factRef[1]);
    if (!fact) {
      drift.push({ id: rule.id, problem: 'source_fact_missing' });
      continue;
    }
    const missing = (rule.mustContain || []).filter((t) => !String(fact.value).includes(t));
    if (missing.length) drift.push({ id: rule.id, problem: 'source_text_changed', missing });
  }
  return drift;
}

function validateAnswers(a) {
  const extra = Object.keys(a || {}).filter((k) => !ANSWER_KEYS.includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const x = a || {};
  const num = (k, max) => {
    if (x[k] == null) return null;
    if (typeof x[k] !== 'number' || !Number.isFinite(x[k]) || x[k] < 0 || x[k] > max) throw new Error(`${k} must be a number from 0 to ${max}`);
    return x[k];
  };
  const day = (k) => {
    if (x[k] == null) return null;
    const d = parseDay(x[k]);
    if (!d) throw new Error(`${k} must be a calendar day YYYY-MM-DD`);
    return d;
  };
  const tri = (k) => {
    if (x[k] == null) return null;
    if (!TRI.includes(x[k])) throw new Error(`${k} must be one of: ${TRI.join(', ')}`);
    return x[k];
  };
  const purpose = x.purpose == null ? null : x.purpose;
  if (purpose != null && !PURPOSES.includes(purpose)) throw new Error(`purpose must be one of: ${PURPOSES.join(', ')}`);
  return {
    annualIncomeRupees: num('annualIncomeRupees', 1e9),
    loanSanctionDate: day('loanSanctionDate'),
    loanDisbursalDate: day('loanDisbursalDate'),
    loanAmountRupees: num('loanAmountRupees', 1e10),
    propertyValueRupees: num('propertyValueRupees', 1e11),
    carpetAreaSqm: num('carpetAreaSqm', 100000),
    tenureYears: num('tenureYears', 100),
    ownsOtherPuccaHouse: tri('ownsOtherPuccaHouse'),
    housingBenefitLast20Years: tri('housingBenefitLast20Years'),
    purpose,
    lenderHasMoU: tri('lenderHasMoU'),
  };
}

const ruleOf = (rules, id) => {
  const r = rules.find((x) => x.id === id);
  if (!r) throw new Error(`Rule ${id} is missing`);
  return r;
};

/**
 * Compares answers with the rules. `records` must include the records the rules point to (the #2441 ISS record and the #2445 records).
 * Every condition carries its source locator and URL; a condition whose rule source is stale is `withheld` and never decides the summary.
 */
export function checkIssConditions(answers, rules, records, now, options = {}) {
  const a = validateAnswers(answers);
  const answered = Object.values(a).some((v) => v != null);
  const conditions = [];
  const note = (rule, status, detail, extra = {}) => {
    const fact = findFact(records, rule.factRef[0], rule.factRef[1]);
    const ev = fact ? evaluateFact(fact, now, options) : { shown: false, state: 'missing' };
    if (!ev.shown) {
      conditions.push({ id: rule.id, label: rule.label, status: 'withheld', detail: `The source for this condition is ${ev.state}; it is not applied.`, source: null });
      return;
    }
    conditions.push({ id: rule.id, label: rule.label, status, detail, source: { locator: fact.locator, sourceUrl: fact.sourceUrl, lastVerifiedOn: fact.lastVerifiedOn }, ...extra });
  };

  // loan cut-off
  {
    const rule = ruleOf(rules, 'loanCutoff');
    const cut = rule.value;
    const { loanSanctionDate: s, loanDisbursalDate: d } = a;
    if (s == null && d == null) note(rule, 'not_answered', 'Give the sanction and disbursal dates of the loan.');
    else if ((s && s < cut) || (d && d < cut)) note(rule, 'conflicts', `The loan must be sanctioned and disbursed on or after ${cut}; an earlier date conflicts.`);
    else if (s && d) note(rule, 'matches', `Both dates are on or after ${cut}.`);
    else note(rule, 'check_with_lender', `One date is missing; both sanction and disbursal must be on or after ${cut}.`);
  }
  // income
  {
    const rule = ruleOf(rules, 'incomeBands');
    const bands = rule.value;
    const top = Math.max(...Object.values(bands));
    if (a.annualIncomeRupees == null) note(rule, 'not_answered', 'Give the gross annual household income.');
    else if (a.annualIncomeRupees > top) note(rule, 'conflicts', `Income above ${rupees(top)} a year is above the highest band.`, { band: null });
    else {
      const band = Object.entries(bands).sort((x, y) => x[1] - y[1]).find(([, cap]) => a.annualIncomeRupees <= cap)[0];
      note(rule, 'matches', `Within the ${band} band (gross household income; the lender's appraisal is final).`, { band });
    }
  }
  // loan and property caps
  for (const [id, key, label] of [['loanCap', 'loanAmountRupees', 'loan'], ['propertyCap', 'propertyValueRupees', 'house value']]) {
    const rule = ruleOf(rules, id);
    if (a[key] == null) note(rule, 'not_answered', `Give the ${label} in rupees.`);
    else if (a[key] > rule.value) note(rule, 'conflicts', `The ${label} is above ${rupees(rule.value)}; the loan is then not eligible for subsidy.`);
    else note(rule, 'matches', `The ${label} is within ${rupees(rule.value)}.`);
  }
  // part of loan that earns subsidy (information only)
  {
    const rule = ruleOf(rules, 'subsidisedLoanPortion');
    if (a.loanAmountRupees != null && a.loanAmountRupees > rule.value) note(rule, 'matches', `Only the first ${rupees(rule.value)} of the loan earns subsidy; the part above it earns none.`);
  }
  // carpet area
  {
    const rule = ruleOf(rules, 'carpetCap');
    if (a.carpetAreaSqm == null) note(rule, 'not_answered', 'Give the carpet area in sqm.');
    else if (a.carpetAreaSqm > rule.value) note(rule, 'conflicts', `Carpet area above ${rule.value} sqm conflicts.`);
    else if (a.carpetAreaSqm === rule.value && (a.purpose === 'construction' || a.purpose === 'land_plus_construction')) note(rule, 'check_with_lender', `Exactly ${rule.value} sqm for own-land construction: one FAQ answer says "less than 120 sqm", so confirm with the lender.`);
    else note(rule, 'matches', `Within ${rule.value} sqm.`);
  }
  // tenure
  {
    const rule = ruleOf(rules, 'minTenure');
    if (a.tenureYears == null) note(rule, 'not_answered', 'Give the loan tenure in years.');
    else if (a.tenureYears < rule.value) note(rule, 'conflicts', `A tenure below ${rule.value} years conflicts.`);
    else if (a.tenureYears === rule.value) note(rule, 'check_with_lender', `Exactly ${rule.value} years: the guidelines say "more than five years" and the FAQ says "at least 5 years", so confirm with the lender.`);
    else note(rule, 'matches', `Tenure is above ${rule.value} years.`);
  }
  // yes means conflict
  for (const [id, key, label] of [['noPuccaElsewhere', 'ownsOtherPuccaHouse', 'owning another pucca house'], ['noPriorBenefit', 'housingBenefitLast20Years', 'a housing-scheme benefit in the last 20 years']]) {
    const rule = ruleOf(rules, id);
    if (a[key] == null) note(rule, 'not_answered', `Answer whether the family has ${label}.`);
    else if (a[key] === 'yes') note(rule, 'conflicts', `Having ${label} conflicts with the scheme.`);
    else if (a[key] === 'no') note(rule, 'matches', `No ${label}.`);
    else note(rule, 'check_with_lender', `Not sure about ${label}: the lender and the portal check this.`);
  }
  // purpose
  for (const id of ['landOnlyExcluded', 'repairExcluded']) {
    const rule = ruleOf(rules, id);
    if (a.purpose == null) note(rule, 'not_answered', 'Say what the loan is for.');
    else if (a.purpose === rule.value) note(rule, 'conflicts', `A loan for ${rule.value.replace('_', ' ')} is not covered.`);
    else note(rule, 'matches', 'The stated purpose is not excluded here.');
  }
  // lender
  {
    const rule = ruleOf(rules, 'lenderMoU');
    if (a.lenderHasMoU == null) note(rule, 'not_answered', 'Ask the lender whether it has an MoU with a Central Nodal Agency.');
    else if (a.lenderHasMoU === 'no') note(rule, 'conflicts', 'A lender without such an MoU does not take part.');
    else if (a.lenderHasMoU === 'yes') note(rule, 'matches', 'The lender says it has an MoU; ask for the confirmation in writing or check the portal.');
    else note(rule, 'check_with_lender', 'Ask the lender and check the portal.');
  }

  const applied = conditions.filter((c) => c.status !== 'withheld');
  const conflicts = applied.filter((c) => c.status === 'conflicts').length;
  const check = applied.filter((c) => c.status === 'check_with_lender' || c.status === 'not_answered').length;
  let summary = 'no_conflicts_with_stated_answers';
  if (!answered) summary = 'nothing_answered';
  else if (applied.length === 0) summary = 'rules_withheld_stale';
  else if (conflicts) summary = 'conflicts_found';
  else if (check) summary = 'some_to_confirm';
  return {
    asOf: istDay(now),
    timezone: TIMEZONE,
    conditions,
    summary,
    calculatorUrl: CALCULATOR_URL,
    subsidyComputed: false,
    notice: 'Indicative only. This is not an eligibility decision or an approval, and no subsidy amount is computed here: use the official ISS Subsidy Calculator and confirm with the lender and the portal.',
  };
}

/** The date by which the lender must claim the first subsidy, from the claim-window rule (a duty of the lender, not the borrower). */
export function claimDueBy(loanDisbursalDate, rules, records, now, options = {}) {
  const day = parseDay(loanDisbursalDate);
  if (!day) throw new Error('loanDisbursalDate must be a calendar day YYYY-MM-DD');
  const rule = ruleOf(rules, 'claimWindow');
  const fact = findFact(records, rule.factRef[0], rule.factRef[1]);
  const ev = fact ? evaluateFact(fact, now, options) : { shown: false, state: 'missing' };
  if (!ev.shown) return { status: 'withheld', reason: `The source for the claim window is ${ev.state}.` };
  const due = addDays(day, rule.value);
  const today = istDay(now);
  return {
    status: due < today ? 'claim_window_passed' : 'claim_window_open',
    disbursedOn: day,
    claimDueBy: due,
    daysLeft: due < today ? 0 : dayDiff(today, due),
    source: { locator: fact.locator, sourceUrl: fact.sourceUrl },
    notice: 'The lender (PLI) makes the claim on the portal. If it misses the window the FAQ says the responsibility is the lender\'s; keep your Application ID and ask the lender for the claim date.',
  };
}

/** Plain-text sheet; every fact line carries locator, source and dates; caveats and gaps are printed. */
export function printableGuide(records, now, fraudWarning, options = {}) {
  const guide = buildGuide(records, now, options);
  const lines = [
    `PMAY-U 2.0 ISS checklist as of ${guide.status.asOf} (${TIMEZONE}). This is a guide, not an approval or an application.`,
    fraudWarning,
    `Status: ${guide.status.label.replace(/_/g, ' ')}. ${guide.status.explanation}`,
  ];
  for (const r of guide.records) {
    lines.push(`- ${r.name}${r.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const f of r.facts) {
      const cav = records.find((x) => x.id === r.id)?.facts?.[f.field]?.caveat;
      lines.push(`    ${f.field}: ${f.value} [${f.locator}; ${f.sourceUrl}; published ${f.publishedOn ?? 'date not shown on source'}; verified ${f.lastVerifiedOn}]${cav ? ` CAVEAT: ${cav}` : ''}`);
    }
    for (const x of r.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
    for (const g of r.gaps) lines.push(`    NOT STATED (${g.topic}): ${g.note}`);
  }
  return lines;
}
