// Electricity billing dispute evidence and Ombudsman preparation workspace (#3132).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
import { daysBetween, formatMoney, formatNumber, roundPaise, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
const EPS = 0.0005;

const readingStates = ['unknown', 'blank', 'unreadable'];
const moneyStates = ['unknown', 'blank', 'na', 'unreadable'];

function sameTariff(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

function billOrder(a, b) {
  const ka = val(a, 'periodTo') || val(a, 'billDate') || '';
  const kb = val(b, 'periodTo') || val(b, 'billDate') || '';
  if (ka === kb) return a.id.localeCompare(b.id, 'en', { numeric: true });
  return ka < kb ? -1 : 1;
}

function label(bill) {
  const from = val(bill, 'periodFrom');
  const to = val(bill, 'periodTo');
  if (from && to) return `bill for ${from} to ${to}`;
  if (val(bill, 'billDate')) return `bill dated ${val(bill, 'billDate')}`;
  return `bill ${bill.id}`;
}

/** Multiplying factor: an entered value, or 1 when the bill marks it not applicable or leaves it blank. */
function multiplier(bill) {
  const st = stateOf(bill, 'multiplier');
  if (st === 'value') return val(bill, 'multiplier');
  if (st === 'na' || st === 'blank') return 1;
  return null;
}

/** Units the readings show: (current - previous) x MF, or null when something is missing. */
export function unitsFromReadings(bill) {
  const prev = val(bill, 'previousReading');
  const curr = val(bill, 'currentReading');
  const mf = multiplier(bill);
  if (prev === null || curr === null || mf === null) return null;
  return Math.round((curr - prev) * mf * 1000) / 1000;
}

/**
 * Energy charge for `units` under a tariff slab table. Returns
 * { paise, lines } with one line per slab, or null when the table is incomplete.
 * Each slab's product is rounded to the paisa before adding, as bills print it.
 */
export function slabCharge(tariff, units) {
  const slabs = [];
  let lower = 0;
  for (const k of [1, 2, 3]) {
    const upto = val(tariff, `upto${k}`);
    const rate = val(tariff, `rate${k}`);
    if (upto === null && rate === null) break;
    if (upto === null || rate === null || upto <= lower) return null;
    slabs.push({ from: lower, to: upto, rate });
    lower = upto;
  }
  const above = val(tariff, 'rateAbove');
  if (above === null) return null;
  slabs.push({ from: lower, to: Infinity, rate: above });
  let left = units;
  let total = 0;
  const lines = [];
  for (const s of slabs) {
    if (left <= 0) break;
    const width = s.to === Infinity ? left : Math.min(left, s.to - s.from);
    if (width <= 0) continue;
    const amount = roundPaise(width * s.rate);
    const range = s.to === Infinity ? `above ${formatNumber(s.from)} kWh` : `${formatNumber(s.from)} to ${formatNumber(s.to)} kWh`;
    lines.push(`${formatNumber(width)} kWh (${range}) x ${formatMoney(s.rate)} = ${formatMoney(amount)}`);
    total += amount;
    left = Math.round((left - width) * 1000) / 1000;
  }
  return { paise: total, lines };
}

const COMPONENTS = [
  ['energyCharge', 'Energy charges'],
  ['fixedCharge', 'Fixed or demand charges'],
  ['duty', 'Electricity duty and taxes'],
  ['otherCharges', 'Other charges'],
  ['adjustment', 'Adjustments'],
  ['deposit', 'Security deposit charged or interest on it credited'],
  ['arrears', 'Arrears or previous balance'],
];

function totalFinding(bill) {
  const missing = [];
  const lines = [];
  let sum = 0;
  for (const [id, name] of COMPONENTS) {
    const st = stateOf(bill, id);
    if (st === 'value') {
      sum += val(bill, id);
      lines.push(`${name}: ${formatMoney(val(bill, id))}`);
    } else if (st === 'na' || st === 'blank') {
      lines.push(`${name}: ${st === 'na' ? 'not applicable' : 'blank on the bill'}, counted as ₹0.00`);
    } else {
      missing.push(name.toLowerCase());
    }
  }
  const total = val(bill, 'totalPayable');
  if (total === null) missing.push('total amount payable');
  if (missing.length) {
    return { id: `${bill.id}-total`, level: 'gap', recordIds: [bill.id], text: `The total of the ${label(bill)} cannot be added up because these values are not known: ${missing.join(', ')}.` };
  }
  const diff = total - sum;
  lines.push(`Sum of the parts = ${formatMoney(sum)}`, `Total printed on the bill = ${formatMoney(total)}`, `Difference = ${formatMoney(diff)}`);
  if (diff === 0) return { id: `${bill.id}-total`, level: 'note', recordIds: [bill.id], text: `The parts of the ${label(bill)} add up to the total printed.`, calculation: lines };
  if (Math.abs(diff) < 100) {
    return { id: `${bill.id}-total`, level: 'note', recordIds: [bill.id], text: `The parts of the ${label(bill)} differ from the total by ${formatMoney(Math.abs(diff))}, less than one rupee. Bills are often rounded to the nearest rupee, which can explain this.`, calculation: lines };
  }
  return { id: `${bill.id}-total`, level: 'check', recordIds: [bill.id], text: `The parts of the ${label(bill)} do not add up to the total printed. Ask the company which charge explains the difference of ${formatMoney(Math.abs(diff))}.`, calculation: lines };
}

function unitsFinding(bill, afterEstimates = false) {
  const billed = val(bill, 'unitsBilled');
  const type = val(bill, 'readingType');
  const fromReadings = unitsFromReadings(bill);
  if (afterEstimates && type !== 'estimated') {
    return { id: `${bill.id}-units`, level: 'note', recordIds: [bill.id], text: `The ${label(bill)} has an actual reading after estimated bills, so its units usually make up the difference for those bills. They are compared across all of those bills below.`, calculation: fromReadings !== null && billed !== null ? [`Readings on this bill: ${formatNumber(fromReadings)} kWh`, `Units billed on this bill: ${formatNumber(billed)} kWh`] : [] };
  }
  if (type === 'estimated') {
    return { id: `${bill.id}-units`, level: 'note', recordIds: [bill.id], text: `The ${label(bill)} is marked as estimated, so its units are not a meter reading. A later bill with an actual reading should settle the difference.`, calculation: billed !== null ? [`Units billed on an estimate = ${formatNumber(billed)} kWh`] : [] };
  }
  if (fromReadings === null) {
    const missing = ['previousReading', 'currentReading', 'multiplier'].filter((f) => stateOf(bill, f) !== 'value' && !(f === 'multiplier' && ['na', 'blank'].includes(stateOf(bill, f))));
    const names = { previousReading: 'previous reading', currentReading: 'current reading', multiplier: 'multiplying factor' };
    return { id: `${bill.id}-units`, level: 'gap', recordIds: [bill.id], text: `Units for the ${label(bill)} cannot be worked out from the readings because the ${missing.map((m) => names[m]).join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not known.` };
  }
  const prev = val(bill, 'previousReading');
  const curr = val(bill, 'currentReading');
  const mf = multiplier(bill);
  const lines = [`(${formatNumber(curr)} - ${formatNumber(prev)}) x ${formatNumber(mf)} = ${formatNumber(fromReadings)} kWh`];
  if (fromReadings < 0) {
    return { id: `${bill.id}-units`, level: 'check', recordIds: [bill.id], text: `On the ${label(bill)} the current reading is lower than the previous one. This happens after a meter is replaced or rolls over, so ask the company which applies and for the meter change record.`, calculation: lines };
  }
  if (billed === null) {
    return { id: `${bill.id}-units`, level: 'gap', recordIds: [bill.id], text: `The readings on the ${label(bill)} show ${formatNumber(fromReadings)} kWh, but the units billed are not known, so they cannot be compared.`, calculation: lines };
  }
  lines.push(`Units billed = ${formatNumber(billed)} kWh`, `Difference = ${formatNumber(billed - fromReadings)} kWh`);
  if (Math.abs(billed - fromReadings) < EPS) {
    return { id: `${bill.id}-units`, level: 'note', recordIds: [bill.id], text: `The units billed on the ${label(bill)} match the readings.`, calculation: lines };
  }
  return { id: `${bill.id}-units`, level: 'check', recordIds: [bill.id], text: `The units billed on the ${label(bill)} do not match the readings printed on it. Ask the company how the units were arrived at.`, calculation: lines };
}

function tariffFor(bill, tariffs) {
  const printed = val(bill, 'tariffVersion');
  const named = tariffs.filter((t) => sameTariff(val(t, 'tariffVersion'), printed));
  if (named.length === 1) return { tariff: named[0], how: 'the tariff named on the bill' };
  const from = val(bill, 'periodFrom');
  if (!from) return { tariff: null };
  const before = tariffs
    .filter((t) => val(t, 'effectiveFrom') && val(t, 'effectiveFrom') <= from)
    .sort((a, b) => (val(a, 'effectiveFrom') < val(b, 'effectiveFrom') ? -1 : 1));
  return before.length ? { tariff: before[before.length - 1], how: 'the latest tariff in force when the period began' } : { tariff: null };
}

function slabFinding(bill, tariffs) {
  if (!tariffs.length) return null;
  const from = val(bill, 'periodFrom');
  const to = val(bill, 'periodTo');
  if (from && to) {
    const changes = tariffs.filter((t) => val(t, 'effectiveFrom') && val(t, 'effectiveFrom') > from && val(t, 'effectiveFrom') <= to);
    if (changes.length) {
      return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id, ...changes.map((t) => t.id)], text: `A tariff you entered (${changes.map((t) => val(t, 'tariffVersion')).join(', ')}) took effect during the ${label(bill)}. Your State commission's order says how a bill period is split between two tariffs, so this workspace does not work out the energy charge for it.` };
    }
  }
  const { tariff, how } = tariffFor(bill, tariffs);
  if (!tariff) return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id], text: `No tariff table you entered applies to the ${label(bill)}. Add the tariff named on the bill, or one with an effective date before the period began.` };
  const units = val(bill, 'unitsBilled');
  if (units === null) return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id], text: `The energy charge of the ${label(bill)} cannot be worked out because the units billed are not known.` };
  const days = from && to ? daysBetween(from, to) + 1 : null;
  if (val(tariff, 'basis') === 'monthly' && (days === null || days > 31)) {
    return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id, tariff.id], text: `The slab limits in ${val(tariff, 'tariffVersion')} are per month, but the ${label(bill)} covers ${days === null ? 'an unknown number of' : days} days. How the limits are spread over a longer period is set by your State commission, so this workspace does not guess.` };
  }
  const result = slabCharge(tariff, units);
  if (!result) return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id, tariff.id], text: `The tariff table ${val(tariff, 'tariffVersion')} is incomplete: every slab needs both its upper limit and its rate, and the rate above the last slab is needed.` };
  const charged = val(bill, 'energyCharge');
  const lines = [`Using ${how}: ${val(tariff, 'tariffVersion')}`, ...result.lines, `Energy charge worked out = ${formatMoney(result.paise)}`];
  if (charged === null) return { id: `${bill.id}-slab`, level: 'gap', recordIds: [bill.id, tariff.id], text: `The energy charge worked out for the ${label(bill)} is ${formatMoney(result.paise)}, but the energy charge on the bill is not known, so they cannot be compared.`, calculation: lines };
  const diff = charged - result.paise;
  lines.push(`Energy charge on the bill = ${formatMoney(charged)}`, `Difference = ${formatMoney(diff)}`);
  if (Math.abs(diff) < 100) {
    return { id: `${bill.id}-slab`, level: 'note', recordIds: [bill.id, tariff.id], text: `The energy charge on the ${label(bill)} matches the slab table you entered${diff ? ' to within one rupee' : ''}.`, calculation: lines };
  }
  return { id: `${bill.id}-slab`, level: 'check', recordIds: [bill.id, tariff.id], text: `The energy charge on the ${label(bill)} differs from the slab table you entered by ${formatMoney(Math.abs(diff))}. Check that the table is the one for your category, then ask the company how the charge was worked out.`, calculation: lines };
}

function continuityFindings(bills) {
  const out = [];
  for (let i = 1; i < bills.length; i += 1) {
    const a = bills[i - 1];
    const b = bills[i];
    const end = val(a, 'currentReading');
    const start = val(b, 'previousReading');
    if (end !== null && start !== null && Math.abs(end - start) > EPS) {
      out.push({ id: `${b.id}-continuity`, level: 'check', recordIds: [a.id, b.id], text: `The previous reading on the ${label(b)} is not the current reading on the ${label(a)}. Ask the company whether the meter was changed or a reading was corrected.`, calculation: [`Current reading on the earlier bill = ${formatNumber(end)}`, `Previous reading on the later bill = ${formatNumber(start)}`, `Difference = ${formatNumber(start - end)}`] });
    }
    const aTo = val(a, 'periodTo');
    const bFrom = val(b, 'periodFrom');
    if (aTo && bFrom) {
      const gap = daysBetween(aTo, bFrom) - 1;
      if (gap > 0) out.push({ id: `${b.id}-gap`, level: 'note', recordIds: [a.id, b.id], text: `${gap} day${gap === 1 ? '' : 's'} between ${aTo} and ${bFrom} ${gap === 1 ? 'is' : 'are'} not covered by the bills you entered. A bill may be missing.` });
      if (gap < 0) out.push({ id: `${b.id}-overlap`, level: 'check', recordIds: [a.id, b.id], text: `The periods of the ${label(a)} and the ${label(b)} overlap by ${-gap} day${gap === -1 ? '' : 's'}. Ask the company whether any days were billed twice.` });
    }
  }
  return out;
}

/**
 * When one or more estimated bills are followed by an actual reading, compare
 * the units billed across those bills with what the meter recorded.
 */
function estimateFindings(bills) {
  const out = [];
  let lastActual = null;
  let run = [];
  for (const b of bills) {
    const type = val(b, 'readingType');
    if (type === 'estimated') {
      run.push(b);
      continue;
    }
    if ((type === 'actual' || type === 'corrected') && run.length && lastActual) {
      const startReading = val(lastActual, 'currentReading');
      const endReading = val(b, 'currentReading');
      const mf = multiplier(b);
      const unitsAll = [...run, b].map((x) => val(x, 'unitsBilled'));
      if (startReading !== null && endReading !== null && mf !== null && unitsAll.every((u) => u !== null)) {
        const metered = Math.round((endReading - startReading) * mf * 1000) / 1000;
        const billedSum = Math.round(unitsAll.reduce((s, u) => s + u, 0) * 1000) / 1000;
        const diff = Math.round((billedSum - metered) * 1000) / 1000;
        const lines = [
          `Meter: (${formatNumber(endReading)} - ${formatNumber(startReading)}) x ${formatNumber(mf)} = ${formatNumber(metered)} kWh`,
          `Units billed on these ${run.length + 1} bills: ${unitsAll.map((u) => formatNumber(u)).join(' + ')} = ${formatNumber(billedSum)} kWh`,
          `Difference = ${formatNumber(diff)} kWh`,
        ];
        out.push({
          id: `${b.id}-estimates`,
          level: Math.abs(diff) < EPS ? 'note' : 'check',
          recordIds: [lastActual.id, ...run.map((x) => x.id), b.id],
          text: Math.abs(diff) < EPS
            ? `The units billed across the estimated bills and the ${label(b)} match what the meter recorded.`
            : `Across the ${run.length} estimated bill${run.length === 1 ? '' : 's'} and the ${label(b)}, the units billed differ from what the meter recorded by ${formatNumber(Math.abs(diff))} kWh. Ask the company how the estimated units were adjusted.`,
          calculation: lines,
        });
      } else {
        out.push({ id: `${b.id}-estimates`, level: 'gap', recordIds: [b.id], text: `The ${label(b)} follows estimated bills, but a reading or the units on one of them is not known, so the estimates cannot be reconciled.` });
      }
    }
    if (type === 'actual' || type === 'corrected') lastActual = b;
    run = [];
  }
  return out;
}

export function analyseElectricity(records) {
  const bills = records.filter((r) => r.type === 'bill').sort(billOrder);
  const tariffs = records.filter((r) => r.type === 'tariff');
  const payments = records.filter((r) => r.type === 'payment');
  const out = [];
  bills.forEach((b, i) => {
    const afterEstimates = i > 0 && val(bills[i - 1], 'readingType') === 'estimated';
    out.push(unitsFinding(b, afterEstimates));
    out.push(totalFinding(b));
    const s = slabFinding(b, tariffs);
    if (s) out.push(s);
  });
  out.push(...continuityFindings(bills), ...estimateFindings(bills));
  const paid = payments.map((p) => val(p, 'amount'));
  if (paid.length) {
    const known = paid.filter((x) => x !== null);
    out.push({
      id: 'payments',
      level: known.length === paid.length ? 'note' : 'gap',
      text: known.length === paid.length
        ? `You entered ${paid.length} payment${paid.length === 1 ? '' : 's'} totalling ${formatMoney(known.reduce((s, x) => s + x, 0))}.`
        : `${paid.length - known.length} of the payments you entered has no known amount, so the total paid cannot be added up.`,
      calculation: known.length === paid.length && known.length > 1 ? [`${known.map(formatMoney).join(' + ')} = ${formatMoney(known.reduce((s, x) => s + x, 0))}`] : [],
    });
  }
  return out;
}

export default {
  slug: 'electricity-bill-dispute',
  issue: 3132,
  title: 'Electricity bill dispute evidence and Ombudsman preparation',
  summary: 'Compare consecutive electricity bills, check the units, slabs and totals with the arithmetic shown, keep meter photos with hidden details removed, and print a neutral chronology for the company, its grievance forum or the Electricity Ombudsman.',
  jurisdiction: 'India. Tariffs, slab limits, forms and time limits are set by each State Electricity Regulatory Commission and were not checked for any State.',
  reviewNote: 'The steps follow the Electricity Act, 2003 and the Electricity (Rights of Consumers) Rules, 2020 as published. A qualified person has not reviewed this workspace, and State rules differ, so have it checked before relying on it.',
  intro: [
    'Enter the figures printed on your bills, the slab table from your State commission\'s tariff order, your payments and your contacts with the company. Mark a value as not known, left blank or unreadable instead of guessing.',
    'The workspace never connects to your electricity account and never asks for a password, your account number or any identity number.',
  ],
  persistence: 'device',
  evidence: true,
  evidenceNote: 'Photos of the meter display, with the date you took them, help when a reading is disputed.',
  findingsNote: 'Worked out only from the values you entered. A difference is a question to ask the company, not a finding that the bill is wrong.',
  provenance: [
    { id: 'bill', label: 'Printed bill or e-bill from the company' },
    { id: 'tariff', label: 'State commission tariff order' },
    { id: 'letter', label: 'Letter, SMS or e-mail from the company' },
    { id: 'own', label: 'Your own reading or note' },
  ],
  sources: [
    { id: 'act', label: 'India Code: the Electricity Act, 2003', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. Section 42(5) of the Electricity Act, 2003 requires each distribution licensee to set up a forum for consumer grievances, and section 42(6) provides for the Electricity Ombudsman.' },
    { id: 'rules', label: 'Ministry of Power: Electricity (Rights of Consumers) Rules, 2020', url: 'https://powermin.gov.in/', checkedOn: CHECKED, covers: 'Publishes the Electricity (Rights of Consumers) Rules, 2020 and their amendments, which cover metering, billing and complaint handling by distribution licensees.' },
    { id: 'meters', label: 'Central Electricity Authority: metering regulations', url: 'https://cea.nic.in/?lang=en', checkedOn: CHECKED, covers: 'Publishes the Central Electricity Authority (Installation and Operation of Meters) Regulations, which cover consumer meters and their testing.' },
    { id: 'regulators', label: 'Forum of Regulators', url: 'https://forumofregulators.gov.in/', checkedOn: CHECKED, covers: 'Forum of the central and State electricity regulatory commissions. Your State commission publishes the tariff order with the slabs, and the regulations for the grievance forum and the Ombudsman in your State.' },
  ],
  steps: [
    { title: 'Read the bill and your meter', what: 'Compare the readings on the bill with your meter display and note whether the bill says the reading is actual or estimated. Photograph the display with the date.', sources: ['rules', 'meters'] },
    { title: 'Ask the company', what: 'Raise a billing complaint with the distribution company\'s customer care or local office and write down the complaint number and date.', who: 'Distribution company', sources: ['rules'] },
    { title: 'Ask for a meter test if the readings do not add up', what: 'You can ask the company to test the meter. Ask for the test result in writing.', who: 'Distribution company', sources: ['meters', 'rules'] },
    { title: 'Consumer grievance forum', what: 'If the reply does not settle it, complain to the company\'s Consumer Grievance Redressal Forum. Your State commission\'s regulations give the form and the time limits.', who: 'Consumer Grievance Redressal Forum', sources: ['act', 'regulators'] },
    { title: 'Electricity Ombudsman', what: 'If the forum\'s order does not settle it, a representation can be made to the Electricity Ombudsman for your State, within the time your State regulations set.', who: 'Electricity Ombudsman', sources: ['act', 'regulators'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep together', items: ['The disputed bill and at least the two bills before it', 'Receipts for the payments you made', 'Dated photos of the meter display', 'Letters, SMS or e-mails from the company with complaint numbers', 'The tariff order page you compared the bill with', 'Any meter replacement or meter test record'] },
  ],
  glossary: [
    { term: 'kWh (unit)', meaning: 'A kilowatt-hour, the unit in which the meter counts electricity. Bills call it a unit.' },
    { term: 'Multiplying factor (MF)', meaning: 'A number the reading difference is multiplied by on some meters. For most homes it is 1.' },
    { term: 'Estimated or average bill', meaning: 'A bill worked out without reading the meter, for example when the meter could not be reached. A later actual reading settles the difference.' },
    { term: 'Slab', meaning: 'A band of units charged at one rate. The first units are charged at the first rate, the next units at the next rate, and so on.' },
    { term: 'Fixed or demand charge', meaning: 'A charge that does not depend on the units used, often based on the connected load.' },
    { term: 'Security deposit', meaning: 'Money the company holds against your connection. Interest on it is usually credited in a bill, and an additional deposit may be charged.' },
    { term: 'Arrears', meaning: 'An amount carried over from earlier bills. An advance or excess payment carried over is shown as a credit.' },
    { term: 'CGRF', meaning: 'Consumer Grievance Redressal Forum, set up by the distribution company to hear consumer complaints.' },
    { term: 'Electricity Ombudsman', meaning: 'An authority appointed or designated by the State commission to hear representations against the forum\'s orders.' },
  ],
  recordTypes: [
    {
      id: 'bill',
      label: 'Bill',
      plural: 'bills',
      description: 'One entry per bill. Enter the figures exactly as printed, and use a minus sign for a credit.',
      provenance: ['bill', 'own'],
      compare: true,
      compareNote: 'Shows how two bills differ, field by field, with the arithmetic. A difference is not a finding that either bill is wrong.',
      dates: [{ field: 'billDate', label: 'Bill issued' }],
      summary: (r) => `Bill ${val(r, 'periodFrom') || '?'} to ${val(r, 'periodTo') || '?'}${val(r, 'readingType') === 'estimated' ? ' (estimated)' : ''}`,
      fields: [
        { id: 'periodFrom', label: 'Billing period from', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'periodTo', label: 'Billing period to', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'billDate', label: 'Bill date', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'readingType', label: 'Reading type printed on the bill', kind: 'select', states: ['unknown', 'unreadable'], options: [
          { id: 'actual', label: 'Actual meter reading' },
          { id: 'estimated', label: 'Estimated or average' },
          { id: 'corrected', label: 'Corrected or revised reading' },
        ] },
        { id: 'previousReading', label: 'Previous reading', kind: 'number', unit: 'kWh', min: 0, states: readingStates },
        { id: 'currentReading', label: 'Current reading', kind: 'number', unit: 'kWh', min: 0, states: readingStates },
        { id: 'multiplier', label: 'Multiplying factor (MF)', kind: 'number', min: 0, help: 'Choose "Not applicable" if the bill has no MF; it is then taken as 1.', states: ['unknown', 'blank', 'na', 'unreadable'] },
        { id: 'unitsBilled', label: 'Units billed', kind: 'number', unit: 'kWh', min: 0, states: readingStates },
        { id: 'tariffVersion', label: 'Tariff category or order printed on the bill', kind: 'text', maxLength: 120, help: 'For example "LT-1 Domestic, tariff order 2025-26".', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'energyCharge', label: 'Energy charges', kind: 'money', states: moneyStates },
        { id: 'fixedCharge', label: 'Fixed or demand charges', kind: 'money', states: moneyStates },
        { id: 'duty', label: 'Electricity duty and taxes', kind: 'money', states: moneyStates },
        { id: 'otherCharges', label: 'Other charges (meter rent, fuel cost adjustment and so on)', kind: 'money', allowNegative: true, states: moneyStates },
        { id: 'adjustment', label: 'Adjustments (enter a credit with a minus sign)', kind: 'money', allowNegative: true, states: moneyStates },
        { id: 'deposit', label: 'Security deposit charged, or interest on the deposit credited (enter a credit with a minus sign)', kind: 'money', allowNegative: true, help: 'Choose "Not applicable" if the bill shows neither.', states: moneyStates },
        { id: 'arrears', label: 'Arrears or previous balance (an advance is negative)', kind: 'money', allowNegative: true, states: moneyStates },
        { id: 'totalPayable', label: 'Total amount payable', kind: 'money', allowNegative: true, states: ['unknown', 'unreadable'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'tariff',
      label: 'Tariff slab table',
      plural: 'tariff slab tables',
      description: 'Copy the slabs for your category from your State commission\'s tariff order. Leave later slabs empty if your category has fewer.',
      provenance: ['tariff', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'Tariff in force' }],
      summary: (r) => `Tariff ${val(r, 'tariffVersion') || r.id}`,
      fields: [
        { id: 'tariffVersion', label: 'Tariff category and order', kind: 'text', required: true, maxLength: 120, help: 'Use the same words as on your bill so the workspace can match them.' },
        { id: 'effectiveFrom', label: 'In force from', kind: 'date', states: ['unknown'] },
        { id: 'basis', label: 'Slab limits are given', kind: 'select', states: ['unknown'], options: [
          { id: 'period', label: 'Per billing period' },
          { id: 'monthly', label: 'Per month' },
        ] },
        { id: 'upto1', label: 'First slab ends at', kind: 'number', unit: 'kWh', min: 0, states: ['unknown', 'na'] },
        { id: 'rate1', label: 'Rate in the first slab, per unit', kind: 'money', states: ['unknown', 'na'] },
        { id: 'upto2', label: 'Second slab ends at', kind: 'number', unit: 'kWh', min: 0, states: ['unknown', 'na'] },
        { id: 'rate2', label: 'Rate in the second slab, per unit', kind: 'money', states: ['unknown', 'na'] },
        { id: 'upto3', label: 'Third slab ends at', kind: 'number', unit: 'kWh', min: 0, states: ['unknown', 'na'] },
        { id: 'rate3', label: 'Rate in the third slab, per unit', kind: 'money', states: ['unknown', 'na'] },
        { id: 'rateAbove', label: 'Rate above the last slab, per unit', kind: 'money', states: ['unknown'] },
      ],
    },
    {
      id: 'payment',
      label: 'Payment',
      plural: 'payments',
      provenance: ['own', 'bill'],
      dates: [{ field: 'paidOn', label: 'Paid' }],
      summary: (r) => `Payment of ${val(r, 'amount') !== null ? formatMoney(val(r, 'amount')) : 'an unknown amount'}`,
      fields: [
        { id: 'paidOn', label: 'Paid on', kind: 'date', states: ['unknown'] },
        { id: 'amount', label: 'Amount paid', kind: 'money', states: ['unknown'] },
        { id: 'reference', label: 'Receipt or transaction reference', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'forBill', label: 'Which bill it was for', kind: 'text', maxLength: 120, states: ['unknown'] },
      ],
    },
    {
      id: 'contact',
      label: 'Contact with the company or forum',
      plural: 'contacts',
      provenance: ['own', 'letter'],
      dates: [{ field: 'on', label: 'Contact' }],
      summary: (r) => {
        const kinds = { complaint: 'Complaint to the company', reply: 'Reply from the company', meterTest: 'Meter test request or result', forum: 'Complaint to the grievance forum', ombudsman: 'Representation to the Ombudsman' };
        return kinds[val(r, 'kind')] || 'Contact';
      },
      fields: [
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'kind', label: 'What it was', kind: 'select', options: [
          { id: 'complaint', label: 'Complaint to the company' },
          { id: 'reply', label: 'Reply from the company' },
          { id: 'meterTest', label: 'Meter test request or result' },
          { id: 'forum', label: 'Complaint to the grievance forum' },
          { id: 'ombudsman', label: 'Representation to the Ombudsman' },
        ] },
        { id: 'reference', label: 'Complaint or reference number', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'note', label: 'What was said or decided', kind: 'longtext', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseElectricity,
  example: {
    title: 'three invented bills for a home, the middle one estimated',
    records: [
      { type: 'tariff', provenance: 'tariff', values: { tariffVersion: 'LT-1 Domestic 2025-26', effectiveFrom: '2025-04-01', basis: 'period', upto1: '100', rate1: '3.50', upto2: '200', rate2: '5.00', upto3: { state: 'na' }, rate3: { state: 'na' }, rateAbove: '6.80' } },
      { type: 'bill', provenance: 'bill', values: { periodFrom: '2025-06-01', periodTo: '2025-06-30', billDate: '2025-07-03', readingType: 'actual', previousReading: '4210', currentReading: '4360', multiplier: { state: 'na' }, unitsBilled: '150', tariffVersion: 'LT-1 Domestic 2025-26', energyCharge: '600.00', fixedCharge: '60.00', duty: '33.00', otherCharges: '0', adjustment: { state: 'blank' }, deposit: { state: 'na' }, arrears: '0', totalPayable: '693.00' } },
      { type: 'bill', provenance: 'bill', values: { periodFrom: '2025-07-01', periodTo: '2025-07-31', billDate: '2025-08-04', readingType: 'estimated', previousReading: '4360', currentReading: { state: 'blank' }, multiplier: { state: 'na' }, unitsBilled: '180', tariffVersion: 'LT-1 Domestic 2025-26', energyCharge: '750.00', fixedCharge: '60.00', duty: '40.50', otherCharges: '0', adjustment: { state: 'blank' }, deposit: { state: 'na' }, arrears: '0', totalPayable: '850.50' } },
      { type: 'bill', provenance: 'bill', values: { periodFrom: '2025-08-01', periodTo: '2025-08-31', billDate: '2025-09-03', readingType: 'actual', previousReading: '4360', currentReading: '4650', multiplier: { state: 'na' }, unitsBilled: '110', tariffVersion: 'LT-1 Domestic 2025-26', energyCharge: '400.00', fixedCharge: '60.00', duty: '23.00', otherCharges: '0', adjustment: '-120.00', deposit: '-2.00', arrears: '0', totalPayable: '363.00' } },
      { type: 'payment', provenance: 'own', values: { paidOn: '2025-08-10', amount: '850.50', reference: 'TXN-EXAMPLE-01', forBill: 'July 2025 bill' } },
      { type: 'contact', provenance: 'own', values: { on: '2025-09-05', kind: 'complaint', reference: 'CMP-EXAMPLE-77', note: 'Asked how the estimated July units were adjusted.' } },
    ],
  },
};
