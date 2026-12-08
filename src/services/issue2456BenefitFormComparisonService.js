/**
 * Scheme benefit comparison engine: grant, subsidy, loan, loan-linked subsidy, reimbursement or in-kind asset (#2456).
 *
 * A pure, dependency-free service over versioned comparison profiles (see src/data/issue2456BenefitFormComparisonData.js). It holds no
 * scheme facts. Source, locator, quote and freshness checks come from the grievance engine (#2460).
 *
 * What it adds: one standard label per profile (shown only while its backing fact is verified); five comparison questions (who pays
 * whom, what you contribute, what is repaid, vendor restriction, conditions) answered only from verified facts and otherwise "not
 * stated"; a "free?" check that never says an item is free (a loan or loan-linked subsidy is "repayable", a subsidy "partly paid by you",
 * and a grant or in-kind benefit is at most "not confirmed free"); and a programme-period check so a document whose printed period has
 * ended is not shown as current. Nothing is sent or stored.
 */
import { evaluateFact, findIntegrityProblems, diffRecords, istDay, parseDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS } from './issue2460PmayGrievanceService.js';

export { findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS };

export const LABELS = Object.freeze(['grant', 'subsidy', 'loan', 'loan_linked_subsidy', 'reimbursement', 'in_kind']);
export const DIMENSION_QUESTIONS = Object.freeze({
  whoPaysWhom: 'Who pays whom?',
  contribution: 'What do you contribute?',
  repayment: 'What is repaid?',
  vendor: 'Is a vendor or supplier restricted?',
  conditions: 'What conditions apply?',
});

function viewFact(fact, now, options) {
  const ev = evaluateFact(fact, now, options);
  if (!ev.shown) return { status: 'withheld', reason: ev.state };
  return { status: 'stated', value: fact.value, sourceUrl: fact.sourceUrl, locator: fact.locator, publishedOn: fact.publishedOn ?? null, publishedBasis: fact.publishedBasis ?? null, lastVerifiedOn: fact.lastVerifiedOn };
}

/** `current` unless the printed programme period has ended with no verified continuation. */
export function programmeStatus(record, now) {
  const end = record.programme?.endsOn ? parseDay(record.programme.endsOn) : null;
  if (!end) return { status: 'no_end_date_printed', showAsCurrent: true };
  if (end < istDay(now)) {
    return record.programme?.continuation
      ? { status: 'continued_by_order', showAsCurrent: false, note: 'A continuation is recorded; confirm it before relying on it.' }
      : { status: 'period_ended', showAsCurrent: false, note: 'The printed period has ended and no continuation order was read.' };
  }
  return { status: 'within_printed_period', showAsCurrent: true };
}

/** The public view of one profile. The label is shown only while its fact is verified; each question is stated or "not stated". */
export function evaluateRecord(record, labels, now, options = {}) {
  const labelFact = evaluateFact(record.facts?.[record.labelFactKey], now, options);
  const label = labelFact.shown ? record.label : 'unverified';
  const dimensions = {};
  for (const [key, question] of Object.entries(DIMENSION_QUESTIONS)) {
    const spec = record.dimensions?.[key];
    if (!spec || !spec.factKey) dimensions[key] = { question, status: 'not_stated' };
    else dimensions[key] = { question, ...viewFact(record.facts[spec.factKey], now, options) };
  }
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const v = viewFact(fact, now, options);
    if (v.status === 'stated') facts.push({ field, ...v, quote: fact.quote });
    else withheld.push({ field, state: v.reason });
  }
  return {
    id: record.id,
    name: record.name,
    label,
    labelMeaning: labels[label]?.meaning ?? null,
    implementingBody: record.implementingBody,
    coverage: record.coverage,
    programme: programmeStatus(record, now),
    dimensions,
    facts,
    withheld,
    gaps: (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn })),
    reviewed: record.reviewStatus === 'approved',
  };
}

/**
 * "Is it free?" without ever saying yes. `repayable` for a loan or loan-linked subsidy, `partly_paid_by_you` for a subsidy or a stated
 * contribution, `not_confirmed_free` for a grant or in-kind benefit whose source states no contribution, `unverified` otherwise.
 */
export function freeCheck(record, labels, now, options = {}) {
  const v = evaluateRecord(record, labels, now, options);
  if (v.label === 'unverified') return { id: record.id, answer: 'unverified', free: false, why: 'The label could not be verified.' };
  const contributionStated = v.dimensions.contribution.status === 'stated';
  let answer;
  if (v.label === 'loan' || v.label === 'loan_linked_subsidy') answer = 'repayable';
  else if (v.label === 'subsidy' || contributionStated) answer = 'partly_paid_by_you';
  else answer = 'not_confirmed_free';
  const why = {
    repayable: 'A loan, or the cost of a loan, is involved; the borrower repays it.',
    partly_paid_by_you: 'The source describes a part payment or a stated beneficiary share.',
    not_confirmed_free: 'The source states no beneficiary contribution, but it also does not promise the item is free or that you will be approved.',
  }[answer];
  return { id: record.id, label: v.label, answer, free: false, why };
}

/** Side-by-side rows for the chosen profiles (all when `ids` is omitted). A profile whose printed period has ended is kept apart. */
export function compare(records, labels, ids, now, options = {}) {
  const picked = ids ? ids.map((id) => {
    const r = records.find((x) => x.id === id);
    if (!r) throw new Error(`Unknown profile: ${id}`);
    return r;
  }) : records;
  const rows = picked.map((r) => ({ ...evaluateRecord(r, labels, now, options), freeCheck: freeCheck(r, labels, now, options).answer }));
  return { current: rows.filter((r) => r.programme.showAsCurrent), notCurrent: rows.filter((r) => !r.programme.showAsCurrent) };
}

/** All profiles carrying one standard label. */
export function byLabel(records, labels, label, now, options = {}) {
  if (!LABELS.includes(label)) throw new Error('label must be one of: ' + LABELS.join(', '));
  return records.filter((r) => r.label === label).map((r) => evaluateRecord(r, labels, now, options));
}

/** The meaning of a label, and which profiles here carry it. `reimbursement` has none for a citizen: see the note. */
export function explainLabel(records, labels, label, now, options = {}) {
  if (!LABELS.includes(label)) throw new Error('label must be one of: ' + LABELS.join(', '));
  const examples = byLabel(records, labels, label, now, options).map((v) => ({ id: v.id, name: v.name }));
  return {
    label,
    ...labels[label],
    examples,
    note: label === 'reimbursement' && !examples.length
      ? 'No scheme profile here pays a citizen back for an item already bought. In the sources read, "reimbursed" appears for payments to banks (interest subvention) or to organisations.'
      : null,
  };
}

/** Plain-text comparison with provenance on every stated answer and "not stated" for the rest. */
export function printableComparison(records, labels, now, safetyNotes = [], options = {}) {
  const lines = [`Scheme benefit comparison as of ${istDay(now)} (Asia/Kolkata). Confirm everything with the official office.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, labels, now, options);
    lines.push(`- ${v.name} [${v.label}]; ${v.programme.status.replace(/_/g, ' ')}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const d of Object.values(v.dimensions)) {
      if (d.status === 'stated') lines.push(`    ${d.question} ${d.value} [${d.locator}; published ${d.publishedOn ?? d.publishedBasis ?? 'date not printed'}; verified ${d.lastVerifiedOn}]`);
      else lines.push(`    ${d.question} ${d.status === 'withheld' ? `withheld (${d.reason})` : 'not stated in the sources read'}`);
    }
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  return lines;
}
