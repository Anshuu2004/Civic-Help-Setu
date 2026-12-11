// Road-accident compensation claim evidence and Claims Tribunal preparation workspace (#3152).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// It never estimates an award: it keeps dates, roles, expenses and documents in order.
import { daysBetween, formatMoney, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';

// Motor Vehicles Act, 1988, section 166(3) as shown on India Code (checked 2026-12-11):
// the six-month limit was inserted by Act 32 of 2019 with effect from 1 April 2022, and a
// proviso allowing a further period of up to twelve months for sufficient cause was inserted
// by Act 8 of 2026 with effect from 15 August 2026.
export const SIX_MONTH_LIMIT_FROM = '2022-04-01';
export const LATE_PROVISO_FROM = '2026-08-15';

const CLAIMANT_ROLES = ['injured', 'legalRep', 'agent'];

const EVENT_LABEL = {
  admission: 'Hospital admission',
  discharge: 'Discharge from hospital',
  treatment: 'Later treatment or check-up',
  disabilityCert: 'Disability certificate issued',
  death: 'Death',
  policeReport: 'Police report or FIR',
  insurerLetter: 'Letter or message from an insurer',
  insurerOffer: 'Offer from an insurer',
  tribunalFiling: 'Claim application filed at a Claims Tribunal',
  tribunalHearing: 'Tribunal hearing',
  tribunalOrder: 'Tribunal order or award',
  legalAid: 'Meeting with legal aid or a lawyer',
  other: 'Other event',
};
const CHANNEL = {
  admission: 'medical', discharge: 'medical', treatment: 'medical', disabilityCert: 'medical', death: 'medical',
  policeReport: 'police', insurerLetter: 'insurer', insurerOffer: 'insurer',
  tribunalFiling: 'tribunal', tribunalHearing: 'tribunal', tribunalOrder: 'tribunal', legalAid: 'legal aid', other: 'other',
};
const CATEGORY_LABEL = {
  hospital: 'Hospital and doctor', medicines: 'Medicines', tests: 'Tests and scans', transport: 'Travel for treatment',
  attendant: 'Attendant or nursing', aids: 'Aids and equipment', funeral: 'Funeral and last rites', property: 'Vehicle or property repair', other: 'Other',
};
const GROUP_LABEL = {
  police: 'Police', medical: 'Medical', disability: 'Disability', death: 'Death', income: 'Income', expense: 'Expense',
  insurance: 'Insurer', vehicle: 'Vehicle', relationship: 'Relationship or legal heir', authority: 'Written authority', tribunal: 'Tribunal', other: 'Other',
};

/** Add whole calendar months to an ISO day, keeping the day or using the month's last day. */
export function addMonths(iso, n) {
  if (!isIsoDay(iso) || !Number.isInteger(n)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = total % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

function byType(records, type) {
  return records.filter((r) => r.type === type);
}

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function partyName(p) {
  return val(p, 'shortLabel') || p.id;
}

/** The one accident record, and a finding if there is none or more than one. */
export function accidentOf(records) {
  const list = byType(records, 'accident');
  if (list.length === 0) return { accident: null, finding: { id: 'accident-missing', level: 'gap', text: 'No accident details are entered yet, so dates, time limits and the places where a claim may be filed cannot be worked out.' } };
  if (list.length > 1) return { accident: list[0], finding: { id: 'accident-many', level: 'check', recordIds: list.map((r) => r.id), text: `${list.length} accident records are entered. Keep one workspace per accident; the first one (${list[0].id}) is used below.` } };
  return { accident: list[0], finding: null };
}

/** Dated items that cannot be earlier than the accident, with what they are. */
function datedItems(records) {
  const out = [];
  for (const r of records) {
    if (r.type === 'event' && val(r, 'on')) out.push({ id: r.id, date: val(r, 'on'), what: EVENT_LABEL[val(r, 'kind')] || 'Event' });
    if (r.type === 'expense' && val(r, 'paidOn')) out.push({ id: r.id, date: val(r, 'paidOn'), what: `Expense (${CATEGORY_LABEL[val(r, 'category')] || 'other'})` });
    if (r.type === 'party' && val(r, 'dateOfDeath')) out.push({ id: r.id, date: val(r, 'dateOfDeath'), what: `Date of death of ${partyName(r)}` });
  }
  return out;
}

/** Missing, contradictory and future dates. */
export function dateFindings(records, today) {
  const out = [];
  const { accident } = accidentOf(records);
  const day = accident ? val(accident, 'accidentDate') : null;
  if (accident && !day) {
    out.push({ id: 'date-accident', level: 'gap', recordIds: [accident.id], text: `The accident date is ${stateOf(accident, 'accidentDate') === 'unreadable' ? 'unreadable in the papers' : 'not known'}. Check it against the police report: every time limit and the order of events depend on it.` });
  }
  const items = datedItems(records);
  if (day) {
    for (const it of items) {
      if (it.date < day) {
        out.push({ id: `${it.id}-before-accident`, level: 'check', recordIds: [accident.id, it.id], text: `${it.what} is dated ${it.date}, before the accident date ${day}. One of the two dates may be mistyped or wrong in a paper; confirm both.`, calculation: [`${it.date} is ${daysBetween(it.date, day)} day${daysBetween(it.date, day) === 1 ? '' : 's'} before ${day}`] });
      }
    }
  }
  for (const it of items) {
    if (today && it.date > today) out.push({ id: `${it.id}-future`, level: 'check', recordIds: [it.id], text: `${it.what} is dated ${it.date}, which is after today (${today}). Check the date.` });
  }
  // Discharge before the first admission.
  const events = byType(records, 'event');
  const admissions = events.filter((e) => val(e, 'kind') === 'admission' && val(e, 'on')).map((e) => val(e, 'on')).sort();
  for (const e of events.filter((x) => val(x, 'kind') === 'discharge' && val(x, 'on'))) {
    if (admissions.length && val(e, 'on') < admissions[0]) {
      out.push({ id: `${e.id}-discharge-order`, level: 'check', recordIds: [e.id], text: `A discharge on ${val(e, 'on')} is earlier than the first admission you entered (${admissions[0]}). Confirm the dates on the discharge summary.` });
    }
  }
  // Two different dates of death.
  const deaths = [
    ...events.filter((e) => val(e, 'kind') === 'death' && val(e, 'on')).map((e) => ({ id: e.id, date: val(e, 'on') })),
    ...byType(records, 'party').filter((p) => val(p, 'dateOfDeath')).map((p) => ({ id: p.id, date: val(p, 'dateOfDeath') })),
  ];
  const deathDays = [...new Set(deaths.map((d) => d.date))].sort();
  if (deathDays.length > 1) {
    out.push({ id: 'death-dates', level: 'check', recordIds: deaths.map((d) => d.id), text: `Different dates of death are recorded: ${deathDays.join(', ')}. The death certificate and the post-mortem report should agree; confirm which date is correct.` });
  }
  // A tribunal order before the filing.
  const filed = events.filter((e) => val(e, 'kind') === 'tribunalFiling' && val(e, 'on')).map((e) => val(e, 'on')).sort();
  for (const e of events.filter((x) => val(x, 'kind') === 'tribunalOrder' && val(x, 'on'))) {
    if (filed.length && val(e, 'on') < filed[0]) out.push({ id: `${e.id}-order-order`, level: 'check', recordIds: [e.id], text: `A tribunal order dated ${val(e, 'on')} is earlier than the filing date ${filed[0]}. Check both papers.` });
  }
  return out;
}

/**
 * The time to apply to a Claims Tribunal, as the Act's text reads on India Code.
 * It shows the dates only; whether a late application is accepted is for the tribunal.
 */
export function timeLimitFinding(accidentDate, today, filedOn = null) {
  if (!isIsoDay(accidentDate)) return { id: 'time-limit', level: 'gap', text: 'The time to apply to a Claims Tribunal cannot be worked out until the accident date is known.' };
  if (accidentDate < SIX_MONTH_LIMIT_FROM) {
    return { id: 'time-limit', level: 'gap', text: `The accident (${accidentDate}) was before 1 April 2022, when the six-month time limit was added to the Act. How a time limit applies to an earlier accident is a legal question; ask a legal-aid clinic.` };
  }
  const end = addMonths(accidentDate, 6);
  const outer = addMonths(end, 12);
  const lines = [`Accident date = ${accidentDate}`, `Six calendar months later = ${end}`];
  const proviso = `A proviso in force from 15 August 2026 lets the tribunal accept an application up to twelve months after that (to about ${outer}) if it is satisfied there was sufficient cause; whether it applies to your dates is for the tribunal and a legal-aid clinic to say.`;
  if (isIsoDay(filedOn)) {
    const late = daysBetween(end, filedOn);
    lines.push(`Filed on ${filedOn}: ${late > 0 ? `${late} days after` : `${-late} days before`} ${end}`);
    if (late <= 0) return { id: 'time-limit', level: 'note', text: `The claim application you recorded was filed within six calendar months of the accident.`, calculation: lines };
    return { id: 'time-limit', level: 'check', text: `The claim application you recorded was filed more than six calendar months after the accident. ${proviso}`, calculation: lines };
  }
  if (!isIsoDay(today)) return { id: 'time-limit', level: 'gap', text: 'Today\'s date is not known, so the time left cannot be counted.' };
  const left = daysBetween(today, end);
  lines.push(`Today = ${today}`, left >= 0 ? `Days left = ${left}` : `Days since ${end} = ${-left}`);
  const police = 'The Act also says the tribunal treats the police accident report forwarded to it as an application, so ask the tribunal or legal aid whether a claim is already registered from that report.';
  if (left > 30) return { id: 'time-limit', level: 'note', text: `About ${left} days are left before six calendar months from the accident end on ${end}. Confirm with legal aid how the last day is counted. ${police}`, calculation: lines };
  if (left >= 0) return { id: 'time-limit', level: 'check', text: `Only ${left} day${left === 1 ? ' is' : 's are'} left before six calendar months from the accident end on ${end}. Contact legal aid or the tribunal soon. ${police}`, calculation: lines };
  return { id: 'time-limit', level: 'check', text: `Six calendar months from the accident ended on ${end} and no tribunal filing is recorded. ${proviso} ${police}`, calculation: lines };
}

/** Who can make the claim, as recorded, against the claim context. */
export function roleFindings(records) {
  const out = [];
  const { accident } = accidentOf(records);
  const context = accident ? val(accident, 'claimContext') : null;
  const parties = byType(records, 'party');
  const role = (r) => parties.filter((p) => val(p, 'role') === r);
  const claimants = parties.filter((p) => CLAIMANT_ROLES.includes(val(p, 'role')));
  const deceased = role('deceased');
  const deathRecorded = deceased.length > 0 || byType(records, 'event').some((e) => val(e, 'kind') === 'death');
  if (!context) out.push({ id: 'role-context', level: 'gap', text: 'The claim context (injury, disability, death or property damage) is not entered, so the roles cannot be checked.' });
  if (!claimants.length) out.push({ id: 'role-claimant', level: 'gap', text: 'No claimant is recorded. Add the injured person, the legal representatives of a person who died, or an authorised agent.' });
  if (context === 'death') {
    const reps = role('legalRep');
    if (!reps.length) out.push({ id: 'role-legal-rep', level: 'gap', text: 'For a death, the application is made by all or any of the legal representatives of the person who died. None is recorded yet.' });
    else out.push({ id: 'role-legal-rep', level: 'note', recordIds: reps.map((r) => r.id), text: `${reps.length} legal representative${reps.length === 1 ? ' is' : 's are'} recorded (${reps.map(partyName).join(', ')}). The Act says legal representatives who do not join the application are made respondents to it, so list every one of them.` });
    if (!deathRecorded) out.push({ id: 'role-death-record', level: 'gap', text: 'The context is a death, but no person who died and no death event is recorded.' });
  }
  if ((context === 'injury' || context === 'disability') && role('legalRep').length) {
    out.push({ id: 'role-mismatch', level: 'check', recordIds: role('legalRep').map((r) => r.id), text: `A legal representative is recorded for an ${context} claim. Legal representatives claim when the person has died; if the injured person is alive, they claim themselves or through an authorised agent. Confirm the roles${deathRecorded ? ', and the claim context, since a death is also recorded' : ''}.` });
  }
  if (role('agent').length) out.push({ id: 'role-agent', level: 'note', recordIds: role('agent').map((r) => r.id), text: 'An agent claims only when duly authorised by the injured person or the legal representatives. Keep the written authority with the papers.' });
  const unknownRole = parties.filter((p) => stateOf(p, 'role') !== 'value');
  if (unknownRole.length) out.push({ id: 'role-unknown', level: 'gap', recordIds: unknownRole.map((p) => p.id), text: `The role of ${unknownRole.map(partyName).join(', ')} is not known.` });
  return out;
}

/**
 * Places where an application may be made under the Act: where the accident
 * happened, where a claimant lives or carries on business, or where a respondent
 * lives. It never names a tribunal: which tribunal covers a place is set by State notification.
 */
export function jurisdictionOptions(records) {
  const { accident } = accidentOf(records);
  const parties = byType(records, 'party');
  const pick = (roles) => parties.filter((p) => roles.includes(val(p, 'role')));
  const places = [];
  const unknown = [];
  const add = (basis, place, who) => {
    if (place) places.push({ basis, place, key: norm(place) });
    else unknown.push(`${basis}${who ? ` (${who})` : ''}`);
  };
  add('Where the accident happened', accident ? val(accident, 'accidentDistrict') : null);
  for (const p of pick(['injured', 'legalRep'])) add('Where a claimant lives or carries on business', val(p, 'residenceDistrict'), partyName(p));
  for (const p of pick(['owner', 'driver'])) add('Where a respondent lives', val(p, 'residenceDistrict'), partyName(p));
  const seen = new Map();
  for (const p of places) if (!seen.has(p.key)) seen.set(p.key, p.place);
  const distinct = [...seen.values()];
  return { places, unknown, distinct };
}

export function jurisdictionFinding(records) {
  const { places, unknown, distinct } = jurisdictionOptions(records);
  const lines = places.map((p) => `${p.basis}: ${p.place}`);
  for (const u of unknown) lines.push(`${u}: not known`);
  const confirm = 'Which Claims Tribunal covers each place is set by the State Government\'s notification, so confirm it with the district court or the District Legal Services Authority before filing.';
  if (!distinct.length) return { id: 'jurisdiction', level: 'gap', text: `No place is known yet, so the tribunals where a claim may be filed cannot be listed. ${confirm}`, calculation: lines };
  return {
    id: 'jurisdiction',
    level: unknown.length ? 'gap' : 'note',
    text: `The Act lets the claimant choose among these places: ${distinct.join('; ')}.${unknown.length ? ` ${unknown.length} place${unknown.length === 1 ? ' is' : 's are'} not known yet, so the list may be incomplete.` : ''} ${confirm}`,
    calculation: lines,
  };
}

/** Expenses by category in whole paise, kept apart from what was reimbursed. */
export function expenseTotals(records) {
  const list = byType(records, 'expense');
  const byCat = {};
  let total = 0;
  let reimbursed = 0;
  const unknown = [];
  const noPaper = [];
  for (const e of list) {
    const amt = val(e, 'amount');
    if (amt === null) {
      unknown.push(e.id);
      continue;
    }
    const cat = val(e, 'category') || 'other';
    byCat[cat] = (byCat[cat] || 0) + amt;
    total += amt;
    const back = val(e, 'reimbursed');
    if (back === 'fully') reimbursed += amt;
    else if (back === 'partly') {
      const part = val(e, 'reimbursedAmount');
      if (part === null) unknown.push(e.id);
      else reimbursed += part;
    }
    if (val(e, 'paper') === 'none') noPaper.push(e.id);
  }
  return { count: list.length, byCat, total, reimbursed, unknown, noPaper };
}

function expenseFinding(records) {
  const t = expenseTotals(records);
  if (!t.count) return null;
  const lines = Object.entries(t.byCat).map(([k, v]) => `${CATEGORY_LABEL[k] || k}: ${formatMoney(v)}`);
  lines.push(`Total of known expenses = ${formatMoney(t.total)}`, `Reimbursed by anyone = ${formatMoney(t.reimbursed)}`, `Not reimbursed = ${formatMoney(t.total)} - ${formatMoney(t.reimbursed)} = ${formatMoney(t.total - t.reimbursed)}`);
  const extra = [];
  if (t.unknown.length) extra.push(`${t.unknown.length} expense${t.unknown.length === 1 ? ' has' : 's have'} an amount not known and ${t.unknown.length === 1 ? 'is' : 'are'} left out of the totals`);
  if (t.noPaper.length) extra.push(`${t.noPaper.length} expense${t.noPaper.length === 1 ? ' has' : 's have'} no bill or receipt yet`);
  return {
    id: 'expenses',
    level: t.unknown.length ? 'gap' : 'note',
    text: `Expenses you recorded, added up by category. This is a record of what was spent, not an estimate of any award.${extra.length ? ` ${extra.join('; ')}.` : ''}`,
    calculation: lines,
  };
}

function incomeFinding(records, context) {
  if (!['injury', 'disability', 'death'].includes(context)) return null;
  const list = byType(records, 'income');
  if (!list.length) return { id: 'income', level: 'gap', text: 'No income evidence is listed. If the injured person or the person who died was earning, records of that income may be relevant; if there was no income, add an entry marked "none available" so the packet says so.' };
  const missing = list.filter((r) => val(r, 'held') !== 'yes' && val(r, 'kind') !== 'none');
  if (missing.length) return { id: 'income', level: 'check', recordIds: missing.map((r) => r.id), text: `${missing.length} income record${missing.length === 1 ? ' is' : 's are'} listed but not yet in hand. Ask the employer or office that issues ${missing.length === 1 ? 'it' : 'them'}.` };
  return null;
}

const CONTEXT_GROUPS = {
  injury: ['police', 'medical'],
  disability: ['police', 'medical', 'disability'],
  death: ['police', 'death', 'relationship'],
  property: ['police', 'vehicle'],
};

/** The indexed document inventory, documents to mask before sharing, and groups not yet listed. */
export function documentFindings(records, context) {
  const docs = byType(records, 'document');
  const out = [];
  if (docs.length) {
    out.push({
      id: 'document-index',
      level: 'note',
      recordIds: docs.map((d) => d.id),
      text: `Document index: ${docs.length} document${docs.length === 1 ? '' : 's'} listed. Use the numbers below on the copies you hand over.`,
      calculation: docs.map((d, i) => `D${i + 1}. ${val(d, 'title')} (${GROUP_LABEL[val(d, 'group')] || 'Other'}; dated ${val(d, 'dated') || 'not known'}; ${({ original: 'original held', copy: 'copy held', notYet: 'not yet obtained' })[val(d, 'held')] || 'holding not known'})`),
    });
  }
  for (const d of docs) {
    if (val(d, 'extraDetails') === 'yes' && val(d, 'covered') !== 'yes') {
      out.push({ id: `${d.id}-mask`, level: 'check', recordIds: [d.id], text: `"${val(d, 'title')}" shows details the claim may not need (such as other people's details or unrelated medical history). Ask the legal-aid lawyer whether to cover them on the copy before you share it.` });
    }
  }
  const need = CONTEXT_GROUPS[context] || [];
  const have = new Set(docs.map((d) => val(d, 'group')));
  const lacking = need.filter((g) => !have.has(g));
  if (lacking.length) out.push({ id: 'document-groups', level: 'gap', text: `No ${lacking.map((g) => GROUP_LABEL[g].toLowerCase()).join(', ')} document is listed yet. The checklist for this kind of claim names the usual ones.` });
  return out;
}

/** Insurer letters and offers are not tribunal filings: keep the two channels apart. */
export function channelFinding(records) {
  const events = byType(records, 'event');
  const insurer = events.filter((e) => CHANNEL[val(e, 'kind')] === 'insurer');
  const tribunal = events.filter((e) => CHANNEL[val(e, 'kind')] === 'tribunal');
  if (!insurer.length) return null;
  const lines = [`Insurer letters or offers: ${insurer.length}`, `Tribunal papers: ${tribunal.length}`];
  if (!tribunal.some((e) => val(e, 'kind') === 'tribunalFiling')) {
    return { id: 'channels', level: 'check', recordIds: insurer.map((e) => e.id), text: 'You recorded letters or offers from an insurer but no claim filed at a Claims Tribunal. A letter or offer from an insurer is not a tribunal filing; ask legal aid before accepting or signing anything.', calculation: lines };
  }
  return { id: 'channels', level: 'note', recordIds: [...insurer, ...tribunal].map((e) => e.id), text: 'Insurer letters and tribunal papers are both recorded. They are listed separately in the chronology by what they are.', calculation: lines };
}

export function analyseAccidentClaim(records, ctx = {}) {
  const today = ctx.today;
  const out = [];
  const { accident, finding } = accidentOf(records);
  if (finding) out.push(finding);
  const context = accident ? val(accident, 'claimContext') : null;
  out.push(...dateFindings(records, today));
  if (accident) {
    const filed = byType(records, 'event').filter((e) => val(e, 'kind') === 'tribunalFiling' && val(e, 'on')).map((e) => val(e, 'on')).sort()[0] || null;
    out.push(timeLimitFinding(val(accident, 'accidentDate'), today, filed));
    if (val(accident, 'vehicle') === 'notTraced') out.push({ id: 'hit-and-run', level: 'note', recordIds: [accident.id], text: 'The vehicle was not identified. The Act has special provisions and a central scheme for hit-and-run accidents; ask the District Legal Services Authority or the tribunal which route applies.' });
  }
  out.push(...roleFindings(records));
  if (accident) out.push(jurisdictionFinding(records));
  const ex = expenseFinding(records);
  if (ex) out.push(ex);
  const inc = incomeFinding(records, context);
  if (inc) out.push(inc);
  out.push(...documentFindings(records, context));
  const ch = channelFinding(records);
  if (ch) out.push(ch);
  return out;
}

export default {
  slug: 'road-accident-compensation-claim',
  issue: 3152,
  title: 'Road-accident compensation claim evidence and Claims Tribunal preparation',
  summary: 'Keep the dates, the people involved, expenses, income evidence and an indexed document list for a motor-accident compensation claim in order, see which places the Act allows a claim to be filed in and how much time is left, and print a neutral chronology for legal aid or the Claims Tribunal.',
  jurisdiction: 'India. The Motor Vehicles Act, 1988 was read on India Code on 2026-12-11. Which Claims Tribunal covers a district, the claim forms, court fees and local practice are set by each State and were not checked for any State.',
  reviewNote: 'This workspace does not estimate compensation and does not replace a lawyer. A qualified person has not reviewed it. Ask the District Legal Services Authority for free legal aid before filing or accepting any offer.',
  urgentNote: 'If someone is hurt now, call 112 for an ambulance and police. For free legal aid, contact your District Legal Services Authority or the NALSA helpline 15100.',
  intro: [
    'Use this after an accident involving a motor vehicle that caused an injury, a disability, a death or damage to property. Enter dates from the police and hospital papers, the people involved by a short label of your choice, what was spent, and the documents you hold.',
    'You never need to upload medical records here, and the workspace never asks for names, phone numbers or identity numbers. Mark a value as not known or unreadable instead of guessing.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the values you entered. They are preparation aids, not a decision about the claim or anyone\'s fault.',
  provenance: [
    { id: 'police', label: 'Police report, FIR or accident report' },
    { id: 'hospital', label: 'Hospital or medical paper' },
    { id: 'insurer', label: 'Letter or message from an insurer' },
    { id: 'tribunal', label: 'Tribunal or court paper' },
    { id: 'receipt', label: 'Bill or receipt' },
    { id: 'own', label: 'Your own note or memory' },
  ],
  sources: [
    { id: 'act', label: 'India Code: the Motor Vehicles Act, 1988', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. Its text of the Motor Vehicles Act, 1988 includes section 159 (police accident information report sent to the Claims Tribunal), section 161 (hit-and-run compensation scheme), section 165 (Claims Tribunals set up by State notification) and section 166 (who may apply, where, and within what time).' },
    { id: 'morth', label: 'Ministry of Road Transport and Highways', url: 'https://morth.nic.in/', checkedOn: CHECKED, covers: 'The ministry that administers the Motor Vehicles Act, 1988 and publishes its notifications and rules.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the national legal aid helpline 15100.' },
    { id: 'insurer', label: 'IRDAI Bima Bharosa', url: 'https://bimabharosa.irdai.gov.in/', checkedOn: CHECKED, covers: 'The insurance regulator\'s grievance portal for complaints about how an insurer handled a matter.' },
    { id: 'ecourts', label: 'eCourts services', url: 'https://ecourts.gov.in/', checkedOn: CHECKED, covers: 'Case status, hearing dates and orders of district courts and tribunals that are on the eCourts system.' },
    { id: 'erss', label: 'Emergency Response Support System (112)', url: 'https://112.gov.in/', checkedOn: CHECKED, covers: 'The single emergency number 112 for police, fire and ambulance help.' },
  ],
  steps: [
    { title: 'Get help first', what: 'In an emergency call 112. Medical care comes before any paperwork.', who: 'Emergency services', sources: ['erss'] },
    { title: 'Police report', what: 'Note the police station and the report or FIR reference. The Act requires the police to prepare an accident information report and send it to the Claims Tribunal; ask the police station whether it has been sent.', who: 'Police station', sources: ['act'] },
    { title: 'Free legal aid', what: 'Ask the District Legal Services Authority for a lawyer before filing or before accepting any offer. Bring this packet.', who: 'District Legal Services Authority', sources: ['nalsa'] },
    { title: 'Claims Tribunal', what: 'A claim is made by the injured person, the legal representatives of a person who died, or an authorised agent, at the Motor Accidents Claims Tribunal for the place of the accident, where the claimant lives or carries on business, or where the respondent lives. Check the time limit in the Act with legal aid.', who: 'Motor Accidents Claims Tribunal', sources: ['act'] },
    { title: 'Insurer letters', what: 'Keep letters and offers from an insurer apart from tribunal papers. A complaint about how an insurer dealt with you goes to the insurer first and then to the regulator\'s portal.', who: 'Insurer, then IRDAI Bima Bharosa', sources: ['insurer'] },
    { title: 'Follow the case', what: 'Track hearing dates and orders with the case number on eCourts, and add them here as dated events.', who: 'eCourts services', sources: ['ecourts'] },
    { title: 'Rules and notifications', what: 'Amendments and rules under the Act are published by the ministry. Ask legal aid which ones apply to your dates.', who: 'Ministry of Road Transport and Highways', sources: ['morth', 'act'] },
  ],
  checklists: [
    { id: 'injury', title: 'Injury claim: records that may be relevant', note: 'Collect copies for your own file. You do not need to upload any of them here.', items: ['Police report, FIR or accident information report', 'Hospital admission and discharge papers', 'Bills and receipts for treatment, medicines, tests and travel', 'Proof of income or work before the accident, if any', 'Vehicle and insurer details as given in the police papers', 'Letters from any insurer, kept apart from tribunal papers'] },
    { id: 'disability', title: 'Disability claim: records that may be relevant', note: 'Collect copies for your own file. You do not need to upload any of them here.', items: ['Police report, FIR or accident information report', 'Disability certificate from the medical authority your State uses', 'Treatment papers showing the course of treatment', 'Bills for aids, equipment and attendants', 'Proof of income or work before the accident and any change after it', 'Letters from any insurer, kept apart from tribunal papers'] },
    { id: 'fatal', title: 'Fatal-accident claim: records that may be relevant', note: 'Collect copies for your own file. You do not need to upload any of them here.', items: ['Police report, FIR or accident information report', 'Death certificate', 'Post-mortem report, if one was done', 'Proof of relationship for each legal representative', 'Proof of income of the person who died, if any', 'Funeral and other expense receipts'] },
    { id: 'sharing', title: 'Before sharing copies', items: ['Number each copy to match the document index (D1, D2 and so on)', 'Ask whether details the claim does not need should be covered on the copy', 'Keep originals with you and hand over copies', 'Write down to whom and when each copy was given'] },
  ],
  glossary: [
    { term: 'Claims Tribunal (MACT)', also: 'मोटर दुर्घटना दावा अधिकरण', meaning: 'The Motor Accidents Claims Tribunal that hears claims for compensation for death, injury or property damage from motor accidents. The State Government sets up tribunals by notification for specified areas.' },
    { term: 'Claimant', also: 'दावेदार', meaning: 'The person making the claim: the injured person, the legal representatives of a person who died, or an authorised agent.' },
    { term: 'Legal representative', also: 'विधिक प्रतिनिधि', meaning: 'A person who represents the estate of the person who died, usually a close family member. All of them join the claim or are made respondents to it.' },
    { term: 'Respondent', meaning: 'The other side in a claim, usually the owner and driver of the vehicle and its insurer.' },
    { term: 'Accident information report', meaning: 'A report the police prepare during investigation and send to the Claims Tribunal. The tribunal treats it as an application for compensation.' },
    { term: 'Legal Services Authority', also: 'विधिक सेवा प्राधिकरण', meaning: 'The body that arranges free legal aid. Every district has one.' },
  ],
  recordTypes: [
    {
      id: 'accident',
      label: 'Accident details',
      plural: 'accident details',
      article: 'the',
      description: 'One entry per accident. Copy the date and place from the police papers.',
      provenance: ['police', 'own'],
      dates: [{ field: 'accidentDate', label: 'Accident' }],
      summary: (r) => `Accident on ${val(r, 'accidentDate') || 'an unknown date'}`,
      fields: [
        { id: 'accidentDate', label: 'Date of the accident', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'accidentDistrict', label: 'District and State where it happened', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'claimContext', label: 'What the claim is about', kind: 'select', states: ['unknown'], options: [
          { id: 'injury', label: 'Injury' },
          { id: 'disability', label: 'Injury with lasting disability' },
          { id: 'death', label: 'A death' },
          { id: 'property', label: 'Damage to a vehicle or property only' },
        ] },
        { id: 'policeReport', label: 'Was a police report or FIR made?', kind: 'yesno', states: ['unknown'] },
        { id: 'policeRef', label: 'Police station and report or FIR reference', kind: 'ref', maxLength: 80, states: ['unknown', 'na'] },
        { id: 'vehicle', label: 'The vehicle that caused it', kind: 'select', states: ['unknown'], options: [
          { id: 'identified', label: 'Identified, insurer known' },
          { id: 'noInsurer', label: 'Identified, insurer not known' },
          { id: 'notTraced', label: 'Not identified (hit and run)' },
        ] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'party',
      label: 'Person or party',
      plural: 'people and parties',
      description: 'Use a short label you choose, such as "Claimant A" or "Driver of vehicle 2", never a full name.',
      provenance: ['police', 'insurer', 'tribunal', 'own'],
      summary: (r) => `${val(r, 'shortLabel') || 'Person'}`,
      fields: [
        { id: 'shortLabel', label: 'Short label (not a full name)', kind: 'text', required: true, maxLength: 40 },
        { id: 'role', label: 'Role in the claim', kind: 'select', states: ['unknown'], options: [
          { id: 'injured', label: 'Injured person making the claim' },
          { id: 'deceased', label: 'Person who died' },
          { id: 'legalRep', label: 'Legal representative of the person who died' },
          { id: 'agent', label: 'Agent authorised by a claimant' },
          { id: 'owner', label: 'Owner of a vehicle' },
          { id: 'driver', label: 'Driver of a vehicle' },
          { id: 'insurer', label: 'Insurer of a vehicle' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'relation', label: 'Relationship to the person who died', kind: 'select', states: ['unknown', 'na'], options: [
          { id: 'spouse', label: 'Spouse' },
          { id: 'child', label: 'Child' },
          { id: 'parent', label: 'Parent' },
          { id: 'other', label: 'Other family member or dependant' },
        ] },
        { id: 'residenceDistrict', label: 'District and State where they live or carry on business', kind: 'text', maxLength: 120, states: ['unknown', 'na'] },
        { id: 'dateOfDeath', label: 'Date of death', kind: 'date', states: ['na', 'unknown', 'unreadable'], help: 'Only for the person who died; choose "Not applicable" for everyone else.' },
      ],
    },
    {
      id: 'event',
      label: 'Dated event',
      plural: 'dated events',
      description: 'Hospital, police, insurer and tribunal events. Insurer letters and tribunal papers are kept apart by what they are.',
      provenance: ['police', 'hospital', 'insurer', 'tribunal', 'own'],
      dates: [{ field: 'on', label: 'Event' }],
      summary: (r) => EVENT_LABEL[val(r, 'kind')] || 'Event',
      fields: [
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'kind', label: 'What happened', kind: 'select', options: Object.entries(EVENT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'reference', label: 'Reference or case number', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'detail', label: 'What the paper says, in a line (no medical details needed)', kind: 'text', maxLength: 200, states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'expense',
      label: 'Expense',
      plural: 'expenses',
      provenance: ['receipt', 'hospital', 'own'],
      dates: [{ field: 'paidOn', label: 'Paid' }],
      summary: (r) => `${CATEGORY_LABEL[val(r, 'category')] || 'Expense'}: ${val(r, 'amount') !== null ? formatMoney(val(r, 'amount')) : 'amount not known'}`,
      fields: [
        { id: 'category', label: 'Kind of expense', kind: 'select', options: Object.entries(CATEGORY_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'paidOn', label: 'Paid on', kind: 'date', states: ['unknown'] },
        { id: 'amount', label: 'Amount paid', kind: 'money', states: ['unknown', 'unreadable'] },
        { id: 'paper', label: 'Bill or receipt held', kind: 'select', states: ['unknown'], options: [
          { id: 'original', label: 'Original' },
          { id: 'copy', label: 'Copy only' },
          { id: 'none', label: 'None yet' },
        ] },
        { id: 'reimbursed', label: 'Paid back by an insurer, employer or scheme', kind: 'select', states: ['unknown'], options: [
          { id: 'no', label: 'No' },
          { id: 'partly', label: 'Partly' },
          { id: 'fully', label: 'Fully' },
        ] },
        { id: 'reimbursedAmount', label: 'Amount paid back, if partly', kind: 'money', states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'income',
      label: 'Income record',
      plural: 'income records',
      provenance: ['own', 'receipt'],
      summary: (r) => `Income evidence for ${val(r, 'person') || 'a person'}`,
      fields: [
        { id: 'person', label: 'Whose income (short label)', kind: 'text', required: true, maxLength: 40 },
        { id: 'kind', label: 'Kind of record', kind: 'select', options: [
          { id: 'salarySlip', label: 'Salary slips' },
          { id: 'employerLetter', label: 'Employer certificate or letter' },
          { id: 'taxReturn', label: 'Income tax return' },
          { id: 'business', label: 'Business or farm records' },
          { id: 'wageRecord', label: 'Wage register or receipts' },
          { id: 'other', label: 'Other' },
          { id: 'none', label: 'None available' },
        ] },
        { id: 'periodFrom', label: 'Covers the period from', kind: 'date', states: ['unknown', 'na'] },
        { id: 'periodTo', label: 'Covers the period to', kind: 'date', states: ['unknown', 'na'] },
        { id: 'monthly', label: 'Monthly amount it shows', kind: 'money', states: ['unknown', 'na', 'unreadable'] },
        { id: 'held', label: 'Do you hold it now?', kind: 'yesno', states: ['unknown'] },
      ],
    },
    {
      id: 'document',
      label: 'Document',
      plural: 'documents',
      description: 'The document index for the packet. List what you hold; never upload it here.',
      provenance: ['police', 'hospital', 'insurer', 'tribunal', 'receipt', 'own'],
      dates: [{ field: 'dated', label: 'Document dated' }],
      summary: (r) => val(r, 'title') || 'Document',
      fields: [
        { id: 'title', label: 'What the document is', kind: 'text', required: true, maxLength: 120, help: 'For example "Discharge summary" or "Post-mortem report".' },
        { id: 'group', label: 'Group', kind: 'select', options: Object.entries(GROUP_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'dated', label: 'Date on the document', kind: 'date', states: ['unknown', 'na', 'unreadable'] },
        { id: 'held', label: 'What you hold', kind: 'select', states: ['unknown'], options: [
          { id: 'original', label: 'Original' },
          { id: 'copy', label: 'Copy' },
          { id: 'notYet', label: 'Not yet obtained' },
        ] },
        { id: 'extraDetails', label: 'Does it show details the claim may not need (other people\'s details, unrelated medical history)?', kind: 'yesno', states: ['unknown'] },
        { id: 'covered', label: 'Are those details covered on the copy you will share?', kind: 'yesno', states: ['na', 'unknown'] },
      ],
    },
  ],
  analyse: analyseAccidentClaim,
  example: {
    title: 'an invented injury claim with one date typed in the wrong year',
    today: '2026-12-11',
    records: [
      { type: 'accident', provenance: 'police', values: { accidentDate: '2026-03-14', accidentDistrict: 'Example District, Example State', claimContext: 'injury', policeReport: 'yes', policeRef: 'PS Example, report EX-0001', vehicle: 'identified' } },
      { type: 'party', provenance: 'own', values: { shortLabel: 'Claimant A', role: 'injured', relation: { state: 'na' }, residenceDistrict: 'Sample District, Example State', dateOfDeath: { state: 'na' } } },
      { type: 'party', provenance: 'police', values: { shortLabel: 'Owner of vehicle 2', role: 'owner', relation: { state: 'na' }, residenceDistrict: { state: 'unknown' }, dateOfDeath: { state: 'na' } } },
      { type: 'party', provenance: 'police', values: { shortLabel: 'Insurer of vehicle 2', role: 'insurer', relation: { state: 'na' }, residenceDistrict: { state: 'na' }, dateOfDeath: { state: 'na' } } },
      { type: 'event', provenance: 'hospital', values: { on: '2026-03-14', kind: 'admission', reference: { state: 'na' }, detail: 'Admitted to the district hospital' } },
      { type: 'event', provenance: 'hospital', values: { on: '2026-03-20', kind: 'discharge', reference: { state: 'na' }, detail: 'Discharged, follow-up advised' } },
      { type: 'event', provenance: 'insurer', values: { on: '2026-05-02', kind: 'insurerOffer', reference: 'INS-EXAMPLE-12', detail: 'Offer letter received' } },
      { type: 'expense', provenance: 'receipt', values: { category: 'hospital', paidOn: '2026-03-20', amount: '18,450.00', paper: 'original', reimbursed: 'no', reimbursedAmount: { state: 'na' } } },
      { type: 'expense', provenance: 'receipt', values: { category: 'medicines', paidOn: '2025-03-25', amount: '2,310.50', paper: 'copy', reimbursed: 'partly', reimbursedAmount: '1,000.00' } },
      { type: 'income', provenance: 'own', values: { person: 'Claimant A', kind: 'employerLetter', periodFrom: '2025-04-01', periodTo: '2026-02-28', monthly: '15,000.00', held: 'no' } },
      { type: 'document', provenance: 'police', values: { title: 'Police accident report (copy)', group: 'police', dated: '2026-03-15', held: 'copy', extraDetails: 'no', covered: { state: 'na' } } },
      { type: 'document', provenance: 'hospital', values: { title: 'Discharge summary', group: 'medical', dated: '2026-03-20', held: 'original', extraDetails: 'yes', covered: 'no' } },
    ],
  },
};
