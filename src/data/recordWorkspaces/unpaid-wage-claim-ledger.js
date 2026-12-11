// Unpaid-wage claim ledger and labour-office preparation workspace (#3159).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Every amount is in whole paise; the arithmetic is a preparation aid, not a legal determination.
import { daysBetween, formatMoney, formatNumber, isIsoDay, roundPaise, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
export const STALE_AFTER_DAYS = 180;

const BASIS_LABEL = { daily: 'per day', monthly: 'per month', piece: 'per piece', hourly: 'per hour' };
const DEDUCTION_LABEL = {
  advance: 'Advance recovered', fine: 'Fine', damage: 'Damage or loss', housing: 'Food or housing', socialSecurity: 'Provident fund or insurance share', tax: 'Tax', other: 'Other',
};
const OFFICIAL = ['gazette', 'department', 'clc', 'indiaCode'];

function lastDayOfMonth(iso) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function periodLabel(p) {
  return `work from ${val(p, 'from') || '?'} to ${val(p, 'to') || '?'}`;
}

/** Days to divide a monthly wage by: 26, 30, the calendar days of the month, or null when not stated. */
export function monthlyDivisor(p) {
  const d = val(p, 'divisor');
  if (d === '26') return 26;
  if (d === '30') return 30;
  if (d === 'calendar' && val(p, 'from')) return lastDayOfMonth(val(p, 'from'));
  return null;
}

/** Whole calendar months a period covers exactly, or null when it does not start on the 1st and end on a month's last day. */
export function wholeMonths(from, to) {
  if (!isIsoDay(from) || !isIsoDay(to) || to < from) return null;
  if (!from.endsWith('-01')) return null;
  if (Number(to.slice(8)) !== lastDayOfMonth(to)) return null;
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/**
 * Wages due for one work period, before overtime and deductions.
 * Returns { paise, lines } or { paise: null, gap } naming what is missing.
 */
export function periodDue(p) {
  const basis = val(p, 'basis');
  const rate = val(p, 'rate');
  const from = val(p, 'from');
  const to = val(p, 'to');
  if (!basis) return { paise: null, gap: 'the pay basis is not known' };
  if (rate === null) return { paise: null, gap: 'the agreed rate is not known' };
  if (basis === 'daily' || basis === 'hourly') {
    const n = val(p, basis === 'daily' ? 'daysWorked' : 'hoursWorked');
    if (n === null) return { paise: null, gap: basis === 'daily' ? 'the days worked are not known (no attendance figure)' : 'the hours worked are not known' };
    if (basis === 'daily' && from && to && n > daysBetween(from, to) + 1) return { paise: null, gap: `${formatNumber(n)} days worked is more than the ${daysBetween(from, to) + 1} days in the period` };
    const paise = roundPaise(n * rate);
    return { paise, lines: [`${formatNumber(n)} ${basis === 'daily' ? 'days' : 'hours'} x ${formatMoney(rate)} = ${formatMoney(paise)}`] };
  }
  if (basis === 'piece') {
    const n = val(p, 'pieces');
    if (n === null) return { paise: null, gap: 'the number of pieces is not known' };
    const paise = roundPaise(n * rate);
    return { paise, lines: [`${formatNumber(n)} pieces x ${formatMoney(rate)} = ${formatMoney(paise)}`] };
  }
  // Monthly.
  const full = val(p, 'fullMonth');
  if (full === 'yes') {
    const months = wholeMonths(from, to);
    if (months === null) return { paise: null, gap: 'a whole-month period must start on the 1st and end on the last day of a month' };
    const paise = months * rate;
    return { paise, lines: [`${months} whole month${months === 1 ? '' : 's'} x ${formatMoney(rate)} = ${formatMoney(paise)}`] };
  }
  if (!from || !to || from.slice(0, 7) !== to.slice(0, 7)) return { paise: null, gap: 'for part of a month, enter one record per calendar month' };
  const days = val(p, 'daysWorked');
  if (days === null) return { paise: null, gap: 'the days worked are not known (no attendance figure)' };
  const div = monthlyDivisor(p);
  if (div === null) return { paise: null, gap: 'the number of days a monthly wage is divided by is not stated; it depends on your agreement or the notification' };
  if (days > div) return { paise: null, gap: `${formatNumber(days)} days worked is more than the divisor of ${div}` };
  const paise = roundPaise((rate * days) / div);
  return { paise, lines: [`${formatMoney(rate)} x ${formatNumber(days)} days / ${div} = ${formatMoney(paise)}`] };
}

/** The agreed rate as a daily figure, for comparison with a daily notified rate. */
export function dailyEquivalent(p) {
  const basis = val(p, 'basis');
  const rate = val(p, 'rate');
  if (rate === null) return null;
  if (basis === 'daily') return { paise: rate, lines: [`Agreed daily rate = ${formatMoney(rate)}`] };
  if (basis === 'monthly') {
    const div = monthlyDivisor(p);
    if (div === null) return null;
    const paise = roundPaise(rate / div);
    return { paise, lines: [`${formatMoney(rate)} / ${div} days = ${formatMoney(paise)} a day`] };
  }
  return null;
}

/** Overtime kept apart from ordinary wages: hours x the overtime rate entered. */
export function overtimeDue(p) {
  const hours = val(p, 'overtimeHours');
  if (hours === null || hours === 0) return null;
  const rate = val(p, 'overtimeRate');
  if (rate === null) return { paise: null, hours, gap: true };
  const paise = roundPaise(hours * rate);
  return { paise, hours, lines: [`${formatNumber(hours)} overtime hours x ${formatMoney(rate)} = ${formatMoney(paise)}`] };
}

function rateInForce(rates, day, name) {
  const named = name ? rates.filter((r) => (val(r, 'title') || '').trim().toLowerCase() === name.trim().toLowerCase()) : rates;
  return named.filter((r) => val(r, 'effectiveFrom') && val(r, 'effectiveFrom') <= day && (!val(r, 'effectiveTo') || val(r, 'effectiveTo') >= day));
}

/** Compare a period's agreed daily rate with the notified rate you entered for the same days. */
export function minimumWageFinding(p, rates) {
  const name = val(p, 'notification');
  const from = val(p, 'from');
  const to = val(p, 'to');
  if (!rates.length || !from || !to) return null;
  const atStart = rateInForce(rates, from, name);
  const atEnd = rateInForce(rates, to, name);
  if (!name && (atStart.length > 1 || atEnd.length > 1)) return { id: `${p.id}-minimum`, level: 'gap', recordIds: [p.id], text: `More than one wage notification you entered covers the ${periodLabel(p)}. Name the one for your occupation, skill and area in the work period.` };
  if (!atStart.length || !atEnd.length) return { id: `${p.id}-minimum`, level: 'gap', recordIds: [p.id], text: `No wage notification you entered${name ? ` named "${name}"` : ''} is in force for the whole ${periodLabel(p)}. Add the notification for those dates.` };
  if (atStart[0].id !== atEnd[0].id) return { id: `${p.id}-minimum`, level: 'gap', recordIds: [p.id, atStart[0].id, atEnd[0].id], text: `The notified rate changed during the ${periodLabel(p)} (on ${val(atEnd[0], 'effectiveFrom')}). Split the period at that date so each part is compared with its own rate.` };
  const r = atStart[0];
  const notified = val(r, 'dailyRate');
  const eq = dailyEquivalent(p);
  if (notified === null) return { id: `${p.id}-minimum`, level: 'gap', recordIds: [p.id, r.id], text: `The daily rate in "${val(r, 'title')}" is not entered.` };
  if (!eq) return { id: `${p.id}-minimum`, level: 'gap', recordIds: [p.id, r.id], text: `The agreed rate for the ${periodLabel(p)} cannot be turned into a daily rate${val(p, 'basis') === 'monthly' ? ' because the divisor is not stated' : ' for this pay basis'}, so it is not compared with the notification.` };
  const lines = [...eq.lines, `Rate in "${val(r, 'title')}" (in force from ${val(r, 'effectiveFrom')}) = ${formatMoney(notified)} a day`, `Difference = ${formatMoney(eq.paise - notified)} a day`];
  if (eq.paise < notified) return { id: `${p.id}-minimum`, level: 'check', recordIds: [p.id, r.id], text: `For the ${periodLabel(p)}, the agreed daily rate is lower than the rate in the notification you entered. Ask the labour office whether that notification applies to your occupation, skill and area.`, calculation: lines };
  return { id: `${p.id}-minimum`, level: 'note', recordIds: [p.id, r.id], text: `For the ${periodLabel(p)}, the agreed daily rate is not lower than the rate in the notification you entered.`, calculation: lines };
}

/** The ledger: wages due, overtime, payments and deductions kept apart, and the balance. */
export function ledger(records) {
  const periods = records.filter((r) => r.type === 'period');
  const payments = records.filter((r) => r.type === 'payment');
  const deductions = records.filter((r) => r.type === 'deduction');
  let due = 0;
  let overtime = 0;
  const unknownDue = [];
  const unknownOvertime = [];
  for (const p of periods) {
    const d = periodDue(p);
    if (d.paise === null) unknownDue.push(p.id);
    else due += d.paise;
    const o = overtimeDue(p);
    if (o && o.paise === null) unknownOvertime.push(p.id);
    else if (o) overtime += o.paise;
  }
  const paidList = payments.map((x) => val(x, 'amount'));
  const received = paidList.filter((x) => x !== null).reduce((s, x) => s + x, 0);
  const unknownPaid = payments.filter((x) => val(x, 'amount') === null).map((x) => x.id);
  const dedList = deductions.map((x) => val(x, 'amount'));
  const deducted = dedList.filter((x) => x !== null).reduce((s, x) => s + x, 0);
  const unknownDeducted = deductions.filter((x) => val(x, 'amount') === null).map((x) => x.id);
  return { due, overtime, received, deducted, balance: due + overtime - received, unknownDue, unknownOvertime, unknownPaid, unknownDeducted };
}

function balanceFinding(records) {
  const l = ledger(records);
  const lines = [
    `Ordinary wages due (worked out) = ${formatMoney(l.due)}`,
    `Overtime due (worked out, kept separate) = ${formatMoney(l.overtime)}`,
    `Payments received = ${formatMoney(l.received)}`,
    `Balance = ${formatMoney(l.due)} + ${formatMoney(l.overtime)} - ${formatMoney(l.received)} = ${formatMoney(l.balance)}`,
    `Deductions shown or told to you (kept separate, not subtracted) = ${formatMoney(l.deducted)}`,
  ];
  const missing = [];
  if (l.unknownDue.length) missing.push(`wages for ${l.unknownDue.length} work period${l.unknownDue.length === 1 ? '' : 's'}`);
  if (l.unknownOvertime.length) missing.push(`overtime for ${l.unknownOvertime.length} period${l.unknownOvertime.length === 1 ? '' : 's'} (the overtime rate is not known)`);
  if (l.unknownPaid.length) missing.push(`${l.unknownPaid.length} payment amount${l.unknownPaid.length === 1 ? '' : 's'}`);
  if (l.unknownDeducted.length) missing.push(`${l.unknownDeducted.length} deduction amount${l.unknownDeducted.length === 1 ? '' : 's'}`);
  const text = `Balance worked out from your entries: ${formatMoney(l.balance)}. This is a preparation aid, not a legal determination of what is owed.${l.deducted ? ` Deductions of ${formatMoney(l.deducted)} are listed apart: whether each one is allowed depends on rules this workspace does not decide.` : ''}${missing.length ? ` Not included because they are not known: ${missing.join('; ')}.` : ''}`;
  return { id: 'balance', level: missing.length ? 'gap' : 'note', text, calculation: lines };
}

function periodFindings(p, rates) {
  const out = [];
  const from = val(p, 'from');
  const to = val(p, 'to');
  if (from && to && to < from) out.push({ id: `${p.id}-dates`, level: 'check', recordIds: [p.id], text: `The ${periodLabel(p)} ends before it starts. Check both dates.` });
  const d = periodDue(p);
  if (d.paise === null) out.push({ id: `${p.id}-due`, level: 'gap', recordIds: [p.id], text: `Wages for the ${periodLabel(p)} cannot be worked out: ${d.gap}.` });
  else out.push({ id: `${p.id}-due`, level: 'note', recordIds: [p.id], text: `Wages for the ${periodLabel(p)} at the agreed rate ${BASIS_LABEL[val(p, 'basis')]}: ${formatMoney(d.paise)}.`, calculation: d.lines });
  if (val(p, 'attendance') === 'none') out.push({ id: `${p.id}-attendance`, level: 'note', recordIds: [p.id], text: `There is no attendance record for the ${periodLabel(p)}. A dated diary of the days you worked, kept from now on, and the names of co-workers who can confirm them help.` });
  const o = overtimeDue(p);
  if (o && o.paise === null) out.push({ id: `${p.id}-overtime`, level: 'gap', recordIds: [p.id], text: `${formatNumber(o.hours)} overtime hours are recorded for the ${periodLabel(p)}, but the overtime rate is not known. The rate is set by the wage law, your State's rules or your agreement; ask the labour office instead of guessing.` });
  else if (o) out.push({ id: `${p.id}-overtime`, level: 'note', recordIds: [p.id], text: `Overtime for the ${periodLabel(p)}, kept apart from ordinary wages: ${formatMoney(o.paise)}.`, calculation: o.lines });
  const m = minimumWageFinding(p, rates);
  if (m) out.push(m);
  return out;
}

function overlapFindings(periods) {
  const out = [];
  const dated = periods.filter((p) => val(p, 'from') && val(p, 'to')).sort((a, b) => (val(a, 'from') < val(b, 'from') ? -1 : 1));
  for (let i = 1; i < dated.length; i += 1) {
    if (val(dated[i], 'from') <= val(dated[i - 1], 'to')) {
      out.push({ id: `${dated[i].id}-overlap`, level: 'check', recordIds: [dated[i - 1].id, dated[i].id], text: `The ${periodLabel(dated[i - 1])} and the ${periodLabel(dated[i])} overlap, so some days may be counted twice. Check the dates.` });
    }
  }
  return out;
}

function rateFindings(rates, today) {
  const out = [];
  for (const r of rates) {
    const where = val(r, 'whereRead');
    if (where && !OFFICIAL.includes(where)) out.push({ id: `${r.id}-source`, level: 'check', recordIds: [r.id], text: `"${val(r, 'title')}" was not read on an official page. Find the notification on the State labour department's site or the Chief Labour Commissioner's site.` });
    if (stateOf(r, 'citation') !== 'value') out.push({ id: `${r.id}-citation`, level: 'gap', recordIds: [r.id], text: `"${val(r, 'title')}" has no notification number. Add it so the labour office can find the same rate.` });
    const checked = val(r, 'lastChecked');
    if (checked && isIsoDay(today) && daysBetween(checked, today) > STALE_AFTER_DAYS) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `"${val(r, 'title')}" was last checked ${daysBetween(checked, today)} days ago. Minimum wage rates are often revised during the year; check for a newer notification.` });
  }
  return out;
}

export function analyseWages(records, ctx = {}) {
  const today = ctx.today;
  const periods = records.filter((r) => r.type === 'period');
  const rates = records.filter((r) => r.type === 'wageRate');
  const out = [];
  for (const p of periods) out.push(...periodFindings(p, rates));
  out.push(...overlapFindings(periods));
  if (periods.length || records.some((r) => r.type === 'payment')) out.push(balanceFinding(records));
  const firstWork = periods.map((p) => val(p, 'from')).filter(Boolean).sort()[0];
  for (const pay of records.filter((r) => r.type === 'payment')) {
    if (firstWork && val(pay, 'paidOn') && val(pay, 'paidOn') < firstWork) out.push({ id: `${pay.id}-early`, level: 'note', recordIds: [pay.id], text: `A payment on ${val(pay, 'paidOn')} is before the first work period you entered (${firstWork}). If it was an advance, note that, and add any earlier work period.` });
  }
  for (const d of records.filter((r) => r.type === 'deduction')) {
    if (val(d, 'documented') === 'no') out.push({ id: `${d.id}-undocumented`, level: 'note', recordIds: [d.id], text: `The ${(DEDUCTION_LABEL[val(d, 'kind')] || 'deduction').toLowerCase()} on ${val(d, 'on') || 'an unknown date'} has no slip or written note. Write down when and how you were told about it.` });
  }
  out.push(...rateFindings(rates, today));
  return out;
}

export default {
  slug: 'unpaid-wage-claim-ledger',
  issue: 3159,
  title: 'Unpaid wage claim ledger and labour office preparation',
  summary: 'Record work periods, the agreed pay, what you received and any deductions, see the wages due and the balance with every step of the arithmetic, compare the agreed rate with the wage notification you found, and print a factual ledger for the labour office. Nothing is sent to your employer.',
  jurisdiction: 'India. Minimum wage rates are notified by the Central Government for the central sphere and by each State for its areas, occupations and skill levels, and are revised during the year. No State notification, overtime rule, deduction rule or claim time limit was checked.',
  reviewNote: 'The calculations are preparation aids, not a legal determination of what is owed. A qualified person has not reviewed this workspace. The labour office or a legal-aid clinic can say which rules apply.',
  intro: [
    'Enter each work period with the pay you agreed (per day, per month, per piece or per hour), the days or pieces worked, the payments you received and any deductions you were told about. Overtime, deductions and the notified minimum rate are kept apart and never mixed into one figure.',
    'This workspace never contacts your employer and never asks for bank details, identity numbers or phone numbers. Mark a value as not known instead of guessing.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the values you entered. They are preparation aids, not a legal determination and not a finding that anyone owes anything.',
  provenance: [
    { id: 'slip', label: 'Pay slip, register or written agreement' },
    { id: 'notification', label: 'Official wage notification' },
    { id: 'message', label: 'Message or note from the employer' },
    { id: 'own', label: 'Your own diary or memory' },
  ],
  sources: [
    { id: 'code', label: 'India Code: the Code on Wages, 2019', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts, including the Code on Wages, 2019.' },
    { id: 'clcWages', label: 'Chief Labour Commissioner (Central): minimum wages', url: 'https://clc.gov.in/?page_id=144', checkedOn: CHECKED, covers: 'Lists the central-sphere minimum wage orders on variable dearness allowance, revised twice a year (for example the April 2026 and October 2026 orders).' },
    { id: 'states', label: 'Chief Labour Commissioner (Central): State labour departments', url: 'https://clc.gov.in/state-labour-departments/', checkedOn: CHECKED, covers: 'Links to the labour departments of the States, which notify State minimum wage rates and run the State labour offices.' },
    { id: 'cpgrams', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'The Government\'s portal for public grievances to ministries and departments.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'Find the wage notification', what: 'Find the minimum wage notification for your occupation, skill level and area, with its date. For most workplaces it is the State\'s; for establishments in the central sphere it is the Chief Labour Commissioner\'s.', who: 'State labour department or Chief Labour Commissioner (Central)', sources: ['states', 'clcWages'] },
    { title: 'Keep your own record', what: 'Write down the days you work, each payment and each deduction, with dates, starting now. Keep slips and messages.', sources: ['code'] },
    { title: 'Go to the labour office', what: 'Take this packet to the labour office for the area where you work. It can explain the claim route, the form and any time limit.', who: 'Labour office for your area', sources: ['states'] },
    { title: 'Free legal help', what: 'A District Legal Services Authority can help with a wage claim.', who: 'District Legal Services Authority', sources: ['nalsa'] },
    { title: 'If the office does not respond', what: 'A grievance about a government office can be filed on CPGRAMS.', who: 'CPGRAMS', sources: ['cpgrams'] },
  ],
  checklists: [
    { id: 'evidence', title: 'Evidence to keep together', note: 'Keep copies with you. This workspace never needs them uploaded.', items: ['Appointment letter, written agreement or anything stating the rate', 'Attendance register copies, gate passes or your own dated diary', 'Pay slips, payment messages or receipts', 'Notes of deductions: date, amount and reason given', 'The wage notification page you compared with', 'Names of co-workers who can confirm your work days (keep these off this page)'] },
  ],
  glossary: [
    { term: 'Minimum wage notification', also: 'न्यूनतम मज़दूरी अधिसूचना', meaning: 'An order fixing the lowest rates for occupations, skill levels and areas, from a given date.' },
    { term: 'Variable dearness allowance (VDA)', also: 'परिवर्तनशील महंगाई भत्ता', meaning: 'A part of the minimum wage revised with prices, usually twice a year.' },
    { term: 'Pay basis', meaning: 'How the pay was agreed: per day, per month, per piece or per hour.' },
    { term: 'Divisor', meaning: 'The number of days a monthly wage is divided by to get a daily figure, such as 26 or 30. It depends on the agreement or the notification.' },
    { term: 'Overtime', also: 'ओवरटाइम', meaning: 'Hours worked beyond the normal working hours. Its rate is set by law, rules or the agreement, and is kept apart here.' },
    { term: 'Deduction', also: 'कटौती', meaning: 'An amount kept back from wages, such as an advance recovered. Whether a deduction is allowed depends on the rules.' },
  ],
  recordTypes: [
    {
      id: 'period',
      label: 'Work period',
      plural: 'work periods',
      description: 'One entry per stretch of work at one agreed rate. For a monthly wage, use one entry per calendar month unless you worked whole months.',
      provenance: ['slip', 'message', 'own'],
      dates: [{ field: 'from', label: 'Work began' }, { field: 'to', label: 'Work ended' }],
      compare: true,
      compareNote: 'Shows how two work periods differ, field by field. A difference is not a finding that either is wrong.',
      summary: (r) => `Work ${val(r, 'from') || '?'} to ${val(r, 'to') || '?'}${val(r, 'basis') ? `, ${BASIS_LABEL[val(r, 'basis')]}` : ''}`,
      fields: [
        { id: 'from', label: 'From', kind: 'date', states: ['unknown'] },
        { id: 'to', label: 'To', kind: 'date', states: ['unknown'] },
        { id: 'basis', label: 'Pay basis', kind: 'select', states: ['unknown'], options: [
          { id: 'daily', label: 'Per day' },
          { id: 'monthly', label: 'Per month' },
          { id: 'piece', label: 'Per piece' },
          { id: 'hourly', label: 'Per hour' },
        ] },
        { id: 'rate', label: 'Agreed rate', kind: 'money', states: ['unknown'] },
        { id: 'daysWorked', label: 'Days worked', kind: 'number', min: 0, max: 400, states: ['unknown', 'na'] },
        { id: 'fullMonth', label: 'For a monthly wage: whole months worked with no unpaid leave?', kind: 'yesno', states: ['na', 'unknown'] },
        { id: 'divisor', label: 'For a monthly wage: days it is divided by', kind: 'select', states: ['na', 'unknown'], options: [
          { id: '26', label: '26 days' },
          { id: '30', label: '30 days' },
          { id: 'calendar', label: 'The days in that calendar month' },
        ] },
        { id: 'pieces', label: 'Pieces done', kind: 'number', min: 0, states: ['na', 'unknown'] },
        { id: 'hoursWorked', label: 'Hours worked (for an hourly wage)', kind: 'number', min: 0, states: ['na', 'unknown'] },
        { id: 'attendance', label: 'Attendance record you have', kind: 'select', states: ['unknown'], options: [
          { id: 'register', label: 'Employer\'s register or card' },
          { id: 'diary', label: 'Your own dated diary' },
          { id: 'none', label: 'None' },
        ] },
        { id: 'overtimeHours', label: 'Overtime hours in this period', kind: 'number', min: 0, states: ['na', 'unknown'] },
        { id: 'overtimeRate', label: 'Overtime rate per hour, if you know the rule', kind: 'money', states: ['unknown', 'na'] },
        { id: 'notification', label: 'Wage notification that applies (same title as below)', kind: 'text', maxLength: 160, states: ['unknown', 'na'] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'payment',
      label: 'Payment received',
      plural: 'payments received',
      provenance: ['slip', 'message', 'own'],
      dates: [{ field: 'paidOn', label: 'Payment received' }],
      summary: (r) => `Payment of ${val(r, 'amount') !== null ? formatMoney(val(r, 'amount')) : 'an unknown amount'}`,
      fields: [
        { id: 'paidOn', label: 'Received on', kind: 'date', states: ['unknown'] },
        { id: 'amount', label: 'Amount received', kind: 'money', states: ['unknown'] },
        { id: 'mode', label: 'How it was paid', kind: 'select', states: ['unknown'], options: [
          { id: 'cash', label: 'Cash' },
          { id: 'transfer', label: 'Bank transfer or UPI' },
          { id: 'cheque', label: 'Cheque' },
          { id: 'kind', label: 'In kind' },
        ] },
        { id: 'forWhat', label: 'What it was said to be for', kind: 'text', maxLength: 120, states: ['unknown', 'na'] },
        { id: 'proof', label: 'Proof you hold', kind: 'select', states: ['unknown'], options: [
          { id: 'slip', label: 'Slip or receipt' },
          { id: 'message', label: 'Payment message' },
          { id: 'none', label: 'None' },
        ] },
      ],
    },
    {
      id: 'deduction',
      label: 'Deduction',
      plural: 'deductions',
      provenance: ['slip', 'message', 'own'],
      dates: [{ field: 'on', label: 'Deduction' }],
      summary: (r) => `${DEDUCTION_LABEL[val(r, 'kind')] || 'Deduction'}${val(r, 'amount') !== null ? ` of ${formatMoney(val(r, 'amount'))}` : ''}`,
      fields: [
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'kind', label: 'Kind of deduction', kind: 'select', states: ['unknown'], options: Object.entries(DEDUCTION_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'amount', label: 'Amount', kind: 'money', states: ['unknown'] },
        { id: 'documented', label: 'Shown on a slip or in writing?', kind: 'yesno', states: ['unknown'] },
      ],
    },
    {
      id: 'wageRate',
      label: 'Wage notification',
      plural: 'wage notifications',
      description: 'The minimum rate for your occupation, skill level and area, copied from the official notification, with its dates.',
      provenance: ['notification', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'Wage rate in force' }],
      compare: true,
      summary: (r) => val(r, 'title') || 'Wage notification',
      fields: [
        { id: 'title', label: 'Short title (occupation, skill and area)', kind: 'text', required: true, maxLength: 160 },
        { id: 'state', label: 'State, or "central sphere"', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'dailyRate', label: 'Rate per day, including any allowance the notification adds', kind: 'money', states: ['unknown'] },
        { id: 'effectiveFrom', label: 'In force from', kind: 'date', states: ['unknown'] },
        { id: 'effectiveTo', label: 'In force until (if replaced)', kind: 'date', states: ['na', 'unknown'] },
        { id: 'citation', label: 'Notification number', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'whereRead', label: 'Where you read it', kind: 'select', states: ['unknown'], options: [
          { id: 'gazette', label: 'The Gazette' },
          { id: 'department', label: 'State labour department website' },
          { id: 'clc', label: 'Chief Labour Commissioner website' },
          { id: 'indiaCode', label: 'India Code' },
          { id: 'unofficial', label: 'News, a poster or someone\'s word' },
        ] },
        { id: 'lastChecked', label: 'Last checked on', kind: 'date', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseWages,
  example: {
    title: 'invented work periods with a rate change, a missing attendance count and unknown overtime',
    today: '2026-12-11',
    records: [
      { type: 'wageRate', provenance: 'notification', values: { title: 'Example State unskilled, zone B', state: 'Example State', dailyRate: '450.00', effectiveFrom: '2026-04-01', effectiveTo: '2026-09-30', citation: 'EX-LAB-12/2026', whereRead: 'department', lastChecked: '2026-11-30' } },
      { type: 'wageRate', provenance: 'notification', values: { title: 'Example State unskilled, zone B (October)', state: 'Example State', dailyRate: '462.00', effectiveFrom: '2026-10-01', effectiveTo: { state: 'na' }, citation: 'EX-LAB-19/2026', whereRead: 'department', lastChecked: '2026-11-30' } },
      { type: 'period', provenance: 'own', values: { from: '2026-08-01', to: '2026-08-31', basis: 'daily', rate: '420.00', daysWorked: '26', fullMonth: { state: 'na' }, divisor: { state: 'na' }, pieces: { state: 'na' }, hoursWorked: { state: 'na' }, attendance: 'diary', overtimeHours: '10', overtimeRate: { state: 'unknown' }, notification: 'Example State unskilled, zone B' } },
      { type: 'period', provenance: 'slip', values: { from: '2026-09-01', to: '2026-09-30', basis: 'monthly', rate: '12,000.00', daysWorked: '20', fullMonth: 'no', divisor: '26', pieces: { state: 'na' }, hoursWorked: { state: 'na' }, attendance: 'register', overtimeHours: { state: 'na' }, overtimeRate: { state: 'na' }, notification: 'Example State unskilled, zone B' } },
      { type: 'period', provenance: 'own', values: { from: '2026-10-01', to: '2026-10-15', basis: 'daily', rate: '420.00', daysWorked: { state: 'unknown' }, fullMonth: { state: 'na' }, divisor: { state: 'na' }, pieces: { state: 'na' }, hoursWorked: { state: 'na' }, attendance: 'none', overtimeHours: { state: 'na' }, overtimeRate: { state: 'na' }, notification: 'Example State unskilled, zone B (October)' } },
      { type: 'payment', provenance: 'message', values: { paidOn: '2026-09-05', amount: '6,000.00', mode: 'transfer', forWhat: 'August wages', proof: 'message' } },
      { type: 'payment', provenance: 'own', values: { paidOn: '2026-10-07', amount: '5,000.00', mode: 'cash', forWhat: 'Part of September', proof: 'none' } },
      { type: 'deduction', provenance: 'own', values: { on: '2026-09-05', kind: 'advance', amount: '500.00', documented: 'no' } },
    ],
  },
};
