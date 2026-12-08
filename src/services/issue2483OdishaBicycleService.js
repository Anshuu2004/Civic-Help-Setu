/**
 * Odisha Class IX bicycle incentive guide logic (#2483).
 *
 * A pure, dependency-free layer over src/data/issue2483OdishaBicycleData.js. It reuses the fact checks, freshness rules,
 * route-status rules, integrity check and quote check of the disability-device engine (#2477, built on the #2439 directory engine)
 * by import, and adds only what is specific to this scheme:
 *
 * - a status label that keeps an audit-period record from reading as a current open scheme;
 * - the audit's own shares worked from its counts and checked against the percentages the audit prints, labelled as 2018-23 figures;
 * - a readiness check against the failure points the audit names (invalid or dormant bank account, particulars not given to the
 *   school, late admission, purchase bill not kept). It never says a person will be paid.
 *
 * Nothing here stores or sends user data. Inputs are fixed choices only: no account number, name or document is accepted.
 */

import {
  reviewDeviceRecord, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
} from './issue2477DisabilityDeviceService.js';
import { BICYCLE_RECORDS, AUDIT_FIGURES, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED } from '../data/issue2483OdishaBicycleData.js';

export {
  reviewDeviceRecord, findIntegrityProblems, checkQuotesAgainstText, documentGuide, listDeviceBenefits,
  FRAUD_WARNING, WINDOW_STATUS, QUOTE_MAX_WORDS, istDay,
  BICYCLE_RECORDS, AUDIT_FIGURES, COVERAGE_GAPS, SAFETY_NOTES, FETCH_EVIDENCE, LAST_VERIFIED,
};

export const BICYCLE_STATUS = Object.freeze({
  AUDIT_PERIOD_CURRENT_UNCONFIRMED: 'audit_period_current_year_unconfirmed',
  UNVERIFIED: 'unverified',
});

const shownFields = (record, now, options) => new Set(reviewDeviceRecord(record, now, options).facts.map((f) => f.field));
const pct = (part, whole) => Math.round((part / whole) * 1000) / 10;

// ---------------------------------------------------------------- status

/**
 * `audit_period_current_year_unconfirmed` when the record is flagged historical and the facts about the scheme's rules are
 * currently verified: the rules are as audited for 2018-23, and nothing official read says whether they apply this year. It is never
 * open. With no shown fact the status is `unverified`.
 */
export function bicycleStatus(record, now, options = {}) {
  const view = reviewDeviceRecord(record, now, options);
  const shown = shownFields(record, now, options);
  const hasRules = shown.has('entitlementTable') && shown.has('fundFlow');
  return {
    id: record.id,
    status: hasRules ? BICYCLE_STATUS.AUDIT_PERIOD_CURRENT_UNCONFIRMED : BICYCLE_STATUS.UNVERIFIED,
    showAsOpen: false,
    windowStatus: view.window.status,
    auditPeriod: record.auditPeriod ?? null,
    message: hasRules
      ? `These rules are as the official audit describes them for ${record.auditPeriod?.from ?? 'an earlier year'} to ${record.auditPeriod?.to ?? 'a later year'}, with a Department reply of October 2024. No 2025-26 or 2026-27 circular, amount or list was found, so it is not stated whether the scheme runs this year. Ask your school headmaster.`
      : 'The scheme facts are not currently verified, so nothing is stated about this scheme.',
  };
}

// ---------------------------------------------------------------- audit shares

/**
 * The audit's shares worked from its own counts, with the percentage the audit prints beside each so a reader can see they agree.
 * These are 2018-23 audit figures (and a 2022-23 student feedback sample), not today's rate and not a forecast.
 */
export function auditShares(record, now, options = {}) {
  const shown = shownFields(record, now, options);
  const f = AUDIT_FIGURES;
  const out = {};
  if (shown.has(f.state.factField)) {
    out.state = { label: 'All eligible students in the State, 2018-23', paidPercent: pct(f.state.paidLakh, f.state.eligibleLakh), deprivedPercent: pct(f.state.deprivedLakh, f.state.eligibleLakh), printedPercentDeprived: f.state.printedPercentDeprived };
  }
  if (shown.has(f.sampledSchools.factField)) {
    out.sixDistricts = { label: 'Six sampled districts, 2018-23', paidPercent: pct(f.sixDistricts.paidLakh, f.sixDistricts.eligibleLakh), deprivedPercent: pct(f.sixDistricts.deprivedLakh, f.sixDistricts.eligibleLakh), printedPercentDeprived: f.sixDistricts.printedPercentDeprived };
    out.sampledSchools = { label: '42 of 46 sampled secondary schools, 2018-23', paidPercent: pct(f.sampledSchools.paid, f.sampledSchools.eligible), deprivedPercent: pct(f.sampledSchools.deprived, f.sampledSchools.eligible), printedPercentDeprived: f.sampledSchools.printedPercentDeprived };
  }
  if (shown.has(f.feedback.factField)) {
    out.feedback = {
      label: 'Class IX students who received assistance in sampled schools, 2022-23',
      asked: f.feedback.asked,
      notPurchasedPercent: pct(f.feedback.notPurchased, f.feedback.asked),
      insufficientPercent: pct(f.feedback.insufficient, f.feedback.asked),
      note: 'The audit\'s table counts overlap, so the percentages are not meant to add to 100.',
    };
  }
  return {
    available: Object.keys(out).length > 0,
    shares: out,
    derived: true,
    caveat: 'These are the audit\'s figures for 2018-23 worked as shares. They are not the current rate and they say nothing about any one student.',
  };
}

// ---------------------------------------------------------------- readiness

export const ACCOUNT_STATES = Object.freeze(['active_in_my_name', 'none', 'dormant_or_not_sure']);
export const SCHOOL_TYPES = Object.freeze(['government', 'government_aided', 'other', 'unsure']);
const YN = new Set(['yes', 'no', 'unsure']);

/**
 * Compares fixed answers with the points where the audit says students were left out or the incentive was not used for a bicycle.
 * `class_ix` and the three yes/no answers are `yes`, `no` or `unsure`; the bank account is one of three fixed states and no account
 * number is accepted. The result lists the points that may need attention, each with its source field. It does not say a student
 * will be paid or is eligible.
 */
export function readinessCheck(record, answers = {}, now, options = {}) {
  const { class_ix: classIx, schoolType, bankAccount, particularsGivenToSchool: particulars, admittedLate, willKeepPurchaseBill: keepBill } = answers;
  if (!YN.has(classIx) || !SCHOOL_TYPES.includes(schoolType) || !ACCOUNT_STATES.includes(bankAccount)
      || ![particulars, admittedLate, keepBill].every((v) => YN.has(v))) return { valid: false, error: 'invalid_answers' };
  const shown = shownFields(record, now, options);
  const points = [];
  const add = (id, text, field) => { if (shown.has(field)) points.push({ id, text, field }); };

  if (classIx !== 'yes') add('class', 'The audit describes the incentive for Class IX students (from 2016-17). It does not describe it for other classes.', 'schemeHistory');
  if (schoolType === 'other') add('school', 'The audit describes the scheme for Government and Government-aided schools only.', 'schemeHistory');
  if (bankAccount !== 'active_in_my_name') add('bank_account', 'Invalid, dormant or missing bank accounts were the main reason students were not paid. Ask the headmaster how to get a valid account.', 'coverage2018_23');
  if (particulars !== 'yes') add('particulars', 'Non-submission of detailed bank particulars to the school was a reason headmasters left students out. Give them to your own school only.', 'recommendationGaps');
  if (admittedLate === 'yes') add('late_admission', 'Late admission was named as a reason students were left out. Tell the headmaster and ask whether you can still be recommended.', 'recommendationGaps');
  if (keepBill !== 'yes') add('purchase_bill', 'Headmasters are required to collect purchase bills. Keep the bill for the bicycle you buy.', 'purchaseBills');

  return {
    valid: true,
    pointsToCheck: points,
    allClear: points.length === 0,
    status: bicycleStatus(record, now, options),
    caveat: 'This only compares your answers with failure points the audit names for 2018-23. It does not say you are eligible or will be paid. The scheme\'s status this year is not confirmed. Ask your school headmaster.',
    fraudWarning: FRAUD_WARNING,
  };
}

// ---------------------------------------------------------------- printable

/** Plain-text lines for a printed or offline hand-out. Each line carries its source; none says the scheme is open. */
export function printableBicycleGuide(records, now, options = {}) {
  const lines = [];
  for (const record of records) {
    const st = bicycleStatus(record, now, options);
    const view = reviewDeviceRecord(record, now, options);
    lines.push(`${record.name}`);
    lines.push(`  Status: ${st.status}. ${st.message}`);
    for (const f of view.facts) lines.push(`  - ${f.value} (source: ${f.sourceUrl}; ${f.locator}; last checked ${f.lastVerifiedOn})`);
    for (const w of view.withheld) lines.push(`  - [withheld: ${w.field} is ${w.state}]`);
    for (const n of record.notRead) lines.push(`  Not read: ${n}`);
  }
  lines.push(...SAFETY_NOTES.map((n) => `Note: ${n}`));
  lines.push(...COVERAGE_GAPS.map((g) => `Not covered: ${g}`));
  lines.push('Offline help: ask your school headmaster or the District Education Officer\'s office. Do not give bank details or documents to an agent.');
  return lines;
}
