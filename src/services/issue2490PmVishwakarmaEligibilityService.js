/**
 * PM Vishwakarma eligibility, registration and toolkit e-voucher guide engine (#2490).
 *
 * A pure, dependency-free service over src/data/issue2490PmVishwakarmaEligibilityData.js. It holds no scheme facts. Fact checks,
 * record status (window, historical, stale, source-age rules), freshness and version diffs come from the #2492, #2535 and #2346
 * engines and are reused, not copied. A fact is shown only with an official https source, a locator, a quote of at most 25 words,
 * valid dates (or an explicit "not printed" basis) and a recent verification. A record with no dated notice of a window is
 * never shown as open.
 *
 * Nothing here sends or stores user data. The self-check takes five fixed choices, never free text or identifiers, and never
 * returns an eligibility decision.
 */

import {
  evaluateFact,
  evaluateRecord as evaluateBaseRecord,
  evaluateRecordStatus,
  evaluateWindow,
  RECORD_STATUS,
  RECORD_STATUS_TEXT,
  MAX_QUOTE_WORDS,
  MAX_SOURCE_AGE_DAYS,
  diffRecords,
  MAX_VERIFICATION_AGE_DAYS,
  TIMEZONE,
} from './issue2492SewingMachineAssistanceService.js';
import { istDay } from './issue2346ResearchFellowshipService.js';
import { BENEFIT_TYPES, SAFETY_WARNINGS } from '../data/issue2490PmVishwakarmaEligibilityData.js';

export {
  evaluateFact, evaluateRecordStatus, evaluateWindow, RECORD_STATUS, RECORD_STATUS_TEXT, MAX_QUOTE_WORDS, MAX_SOURCE_AGE_DAYS,
  diffRecords, MAX_VERIFICATION_AGE_DAYS, TIMEZONE, BENEFIT_TYPES, SAFETY_WARNINGS,
};

/** The #2492 public view, with this guide's own warnings in place of the sewing-machine ones. */
export function evaluateRecord(record, now, options = {}) {
  return { ...evaluateBaseRecord(record, now, options), warnings: SAFETY_WARNINGS };
}

/** Records grouped by what may be said about them. Only `current` may be described as running, and only with its caveats. */
export function listRecords(records, now, options = {}) {
  const groups = { current: [], closed: [], historical: [], unconfirmed: [], needsAttention: [] };
  for (const record of records) {
    const view = evaluateRecord(record, now, options);
    const s = view.status.status;
    if (view.showAsCurrent) groups.current.push(view);
    else if (s === RECORD_STATUS.CLOSED) groups.closed.push(view);
    else if (s === RECORD_STATUS.HISTORICAL) groups.historical.push(view);
    else if (s === RECORD_STATUS.SOURCE_OLD || s === RECORD_STATUS.SOURCE_UNDATED) groups.unconfirmed.push(view);
    else groups.needsAttention.push(view);
  }
  return groups;
}

// ---------------------------------------------------------------- numbered journey

const JOURNEY = Object.freeze([
  { step: 'Check the rules that may rule you out (age, trade, government service, family, earlier loans).', recordId: 'pmv-eligibility-and-registration', fields: ['minimumAge', 'priorLoanRestriction', 'governmentService', 'oneMemberPerFamily'] },
  { step: 'Register. The sources differ on the route, so ask at a Common Service Centre or the helpline which one applies today. Registration is free.', recordId: 'pmv-eligibility-and-registration', fields: ['routeInGuidelines', 'routeInPib2026', 'noFee'] },
  { step: 'Keep your documents ready to show at the Common Service Centre. They are shown there, not uploaded to this service.', recordId: 'pmv-eligibility-and-registration', fields: ['documentsNamed'] },
  { step: 'Wait for the three verification stages: Gram Panchayat or Urban Local Body, District Implementation Committee, Screening Committee.', recordId: 'pmv-eligibility-and-registration', fields: ['localVerification', 'districtVetting', 'finalApproval'] },
  { step: 'Report to the training centre for skill assessment, which comes before Basic Training.', recordId: 'pmv-training-and-toolkit-redemption', fields: ['skillAssessmentFirst'] },
  { step: 'The toolkit e-voucher (up to Rs. 15,000) is issued after skill assessment, at the start of Basic Training.', recordId: 'pmv-training-and-toolkit-redemption', fields: ['toolkitRule', 'notWithoutTraining'] },
  { step: 'Use the e-voucher at a designated centre. A list of designated centres was not found on an official page read, so ask the District Industries Centre or the helpline.', recordId: 'pmv-training-and-toolkit-redemption', fields: ['toolkitRule'] },
  { step: 'Complete Basic Training; the stipend is paid by DBT after completion and certification.', recordId: 'pmv-training-and-toolkit-redemption', fields: ['basicTraining', 'stipend'] },
  { step: 'For a problem, use the helpline, a Common Service Centre, the MSME-DFO or the District Industries Centre.', recordId: 'pmv-help-and-grievance', fields: ['whereToGetHelp', 'helpline', 'grievanceRoute'] },
]);

/**
 * A numbered journey. A step is included only when every fact it relies on can be shown now; otherwise it is listed as withheld,
 * so stale or unverified wording never leads a step.
 */
export function applicationJourney(records, now, options = {}) {
  const steps = [];
  const withheld = [];
  JOURNEY.forEach((j) => {
    const record = records.find((r) => r.id === j.recordId);
    const states = j.fields.map((f) => (record?.facts?.[f] ? evaluateFact(record.facts[f], now, options) : { shown: false, state: 'missing' }));
    if (states.every((s) => s.shown)) {
      steps.push({ number: steps.length + 1, text: j.step, sources: j.fields.map((f) => ({ recordId: j.recordId, field: f, sourceUrl: record.facts[f].sourceUrl, locator: record.facts[f].locator })) });
    } else {
      withheld.push({ text: j.step, recordId: j.recordId, states: states.map((s) => s.state) });
    }
  });
  return { steps, withheld };
}

// ---------------------------------------------------------------- non-binding self-check

const CHOICES = Object.freeze({
  age18OrMore: ['yes', 'no', 'unsure'],
  tradeIsListed: ['yes', 'no', 'unsure'],
  governmentService: ['yes', 'no', 'unsure'],
  familyMemberAlreadyRegistered: ['yes', 'no', 'unsure'],
  earlierLoan: ['none', 'repaid_mudra_or_svanidhi', 'pmegp_or_other_similar_loan', 'unsure'],
});
export const SELF_CHECK_QUESTIONS = CHOICES;

/**
 * Points to the official rules that may rule a person out. Takes only the five fixed choices above, rejects anything else,
 * and returns `may_not_qualify`, `cannot_tell` or `may_be_relevant`, never "eligible". Answers stay with the caller.
 */
export function selfCheck(answers) {
  const keys = Object.keys(answers || {});
  const extra = keys.filter((k) => !(k in CHOICES));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  for (const [k, allowed] of Object.entries(CHOICES)) {
    if (!allowed.includes(answers?.[k])) throw new Error(`${k} must be one of: ${allowed.join(', ')}`);
  }
  const a = answers;
  const against = [];
  const unknown = [];
  const rule = (cond, unsure, field, text) => {
    if (cond) against.push({ field, text });
    else if (unsure) unknown.push({ field, text });
  };
  rule(a.age18OrMore === 'no', a.age18OrMore === 'unsure', 'minimumAge', 'The minimum age is 18 on the date of registration.');
  rule(a.tradeIsListed === 'no', a.tradeIsListed === 'unsure', 'eligibleApplicant', 'The work must be one of the listed traditional trades.');
  rule(a.governmentService === 'yes', a.governmentService === 'unsure', 'governmentService', 'A person in government service, and family members, are not eligible.');
  rule(a.familyMemberAlreadyRegistered === 'yes', a.familyMemberAlreadyRegistered === 'unsure', 'oneMemberPerFamily', 'Registration and benefits are limited to one member of a family.');
  rule(a.earlierLoan === 'pmegp_or_other_similar_loan', a.earlierLoan === 'unsure', 'priorLoanRestriction', 'Loans under similar self-employment credit schemes in the past 5 years bar registration; fully repaid MUDRA and SVANidhi loans do not.');
  const result = against.length ? 'may_not_qualify' : unknown.length ? 'cannot_tell' : 'may_be_relevant';
  return {
    result,
    rulesThatMayApply: against,
    rulesToCheck: unknown,
    disclaimer: 'Indicative only. This is not an eligibility decision; the Screening Committee decides. Read the official guidelines and ask at a Common Service Centre.',
  };
}

// ---------------------------------------------------------------- printable guide

/** Plain-text lines. Each fact carries its source and dates; a record is called current only when verified as such. */
export function printableGuide(records, now, options = {}) {
  const lines = [`PM Vishwakarma eligibility and toolkit guide as of ${istDay(now)} (${TIMEZONE}). ${SAFETY_WARNINGS[4]}`];
  for (const record of records) {
    const v = evaluateRecord(record, now, options);
    const win = v.applications.state === 'not_announced' ? 'not announced' : `${v.applications.state} (${v.applications.opensOn} to ${v.applications.closesOn})`;
    lines.push(`- ${record.name} (${record.administeringBody}); ${v.benefitType}; ${v.statusText}${v.reviewed ? '' : ' Awaiting maintainer review.'}`);
    lines.push(`    Applications: ${win}; route: ${v.route}. ${v.applicationNote}`);
    for (const f of v.facts) lines.push(`    ${f.field}: ${f.value} [${f.sourceUrl}; ${f.locator}; published ${f.publishedOn ?? 'not printed'}; verified ${f.lastVerifiedOn}]`);
    for (const x of v.withheld) lines.push(`    ${x.field}: withheld (${x.state})`);
  }
  return lines;
}
