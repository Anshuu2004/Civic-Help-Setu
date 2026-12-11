// Consumer Commission jurisdiction and case-document readiness workspace (#3162).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// It never files a case and never concludes who is right: jurisdiction, limitation, fee and
// documents are four separate checks, each showing its arithmetic and its source version.
import { daysBetween, formatMoney, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
const LAKH = 100000 * 100; // paise in one lakh rupees
const CRORE = 100 * LAKH;

/**
 * Pecuniary limits by version, read on official pages on 2026-12-11.
 * - The Consumer Protection Act, 2019, sections 34(1), 47(1)(a)(i) and 58(1)(a)(i) on India Code:
 *   District up to ₹1 crore, State above that up to ₹10 crore, National above ₹10 crore,
 *   unless the Central Government prescribes other values.
 * - The Consumer Protection (Jurisdiction of the District Commission, the State Commission and
 *   the National Commission) Rules, 2021, G.S.R. 912(E), published and in force on 30 December 2021
 *   (Department of Consumer Affairs): District up to ₹50 lakh, State up to ₹2 crore, National above.
 */
export const LIMIT_VERSIONS = [
  { id: 'act2019', title: 'Consumer Protection Act, 2019, sections 34, 47 and 58 as enacted', effectiveFrom: null, effectiveTo: '2021-12-29', districtUpTo: 1 * CRORE, stateUpTo: 10 * CRORE, builtIn: true },
  { id: 'rules2021', title: 'Jurisdiction Rules, 2021 (G.S.R. 912(E))', effectiveFrom: '2021-12-30', effectiveTo: null, districtUpTo: 50 * LAKH, stateUpTo: 2 * CRORE, builtIn: true },
];

/**
 * Fee table in rule 7(2) of the Consumer Protection (Consumer Disputes Redressal Commissions)
 * Rules, 2020, as substituted by G.S.R. 892(E) (Gazette of 21 December 2022, same amounts) and again by
 * G.S.R. 606(E) (Gazette of 17 August 2023) (Department of Consumer Affairs). Upper limits are inclusive.
 */
export const FEE_TABLE_FROM = '2022-12-21';
export const FEE_TABLE = [
  { upTo: 5 * LAKH, fee: 0 },
  { upTo: 10 * LAKH, fee: 20000 },
  { upTo: 20 * LAKH, fee: 40000 },
  { upTo: 50 * LAKH, fee: 100000 },
  { upTo: 1 * CRORE, fee: 200000 },
  { upTo: 2 * CRORE, fee: 250000 },
  { upTo: 4 * CRORE, fee: 300000 },
  { upTo: 6 * CRORE, fee: 400000 },
  { upTo: 8 * CRORE, fee: 500000 },
  { upTo: 10 * CRORE, fee: 600000 },
  { upTo: Infinity, fee: 750000 },
];
// A value within this share of a limit is close enough to ask legal aid how it is counted.
export const NEAR_LIMIT_SHARE = 0.1;

const LEVEL_LABEL = { district: 'District Commission', state: 'State Commission', national: 'National Commission' };
const DOC_LABEL = {
  invoice: 'Invoice or bill', payment: 'Proof of payment', warranty: 'Warranty card', correspondence: 'Letters, e-mails or chat with the other side',
  notice: 'Notice sent to the other side', relief: 'Evidence for the relief sought (photos, estimates, reports)', other: 'Other',
};
const CAUSE_LABEL = {
  purchase: 'Purchase or service date', defect: 'Defect or deficiency noticed', complaint: 'Complaint made to the other side', refusal: 'Refusal or last reply from the other side', other: 'Other',
};

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

/** Add whole calendar years to an ISO day; 29 February becomes 28 February in a common year. */
export function addYears(iso, n) {
  if (!isIsoDay(iso) || !Number.isInteger(n)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const ty = y + n;
  const last = new Date(Date.UTC(ty, m, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Limit versions from the built-in table and any you entered, in force on a day. */
export function limitVersionOn(day, entered = []) {
  const extra = entered
    .filter((r) => val(r, 'effectiveFrom') && val(r, 'districtUpTo') !== null && val(r, 'stateUpTo') !== null)
    .map((r) => ({ id: r.id, title: val(r, 'title') || 'Limits you entered', effectiveFrom: val(r, 'effectiveFrom'), effectiveTo: null, districtUpTo: val(r, 'districtUpTo'), stateUpTo: val(r, 'stateUpTo'), builtIn: false }));
  const all = [...LIMIT_VERSIONS, ...extra];
  const live = all.filter((v) => (!v.effectiveFrom || v.effectiveFrom <= day) && (!v.effectiveTo || v.effectiveTo >= day));
  live.sort((a, b) => ((a.effectiveFrom || '') < (b.effectiveFrom || '') ? 1 : -1));
  return live[0] || null;
}

/** Which commission the value of the goods or services paid as consideration points to. */
export function commissionFor(valuePaise, version, unfairContract = false) {
  if (!Number.isInteger(valuePaise) || !version) return null;
  if (unfairContract) return valuePaise <= 10 * CRORE ? 'state' : 'national';
  if (valuePaise <= version.districtUpTo) return 'district';
  if (valuePaise <= version.stateUpTo) return 'state';
  return 'national';
}

/** The fee band for a value, or null before the table was in force or when the value is unknown. */
export function feeFor(valuePaise, day) {
  if (!Number.isInteger(valuePaise) || !isIsoDay(day) || day < FEE_TABLE_FROM) return null;
  let lower = 0;
  for (const band of FEE_TABLE) {
    if (valuePaise <= band.upTo) return { fee: band.fee, band: band.upTo === Infinity ? `above ${formatMoney(lower)}` : `${lower ? `above ${formatMoney(lower)} and ` : ''}up to ${formatMoney(band.upTo)}` };
    lower = band.upTo;
  }
  return null;
}

function disputeOf(records) {
  return records.find((r) => r.type === 'dispute') || null;
}

function filingDay(dispute, today) {
  return (dispute && val(dispute, 'filingOn')) || today;
}

export function jurisdictionFinding(records, today) {
  const d = disputeOf(records);
  if (!d) return { id: 'pecuniary', level: 'gap', text: 'The dispute details are not entered, so the commission cannot be worked out.' };
  const value = val(d, 'consideration');
  const day = filingDay(d, today);
  const version = limitVersionOn(day, records.filter((r) => r.type === 'limitVersion'));
  if (value === null) return { id: 'pecuniary', level: 'gap', recordIds: [d.id], text: 'The value of the goods or services paid as consideration is not known. The commission is chosen by that value, not by the compensation you ask for.' };
  if (!version) return { id: 'pecuniary', level: 'gap', recordIds: [d.id], text: `No limit version is known for ${day}.` };
  const unfair = val(d, 'unfairContract') === 'yes';
  const level = commissionFor(value, version, unfair);
  const lines = [
    `Value paid as consideration = ${formatMoney(value)}`,
    `Limits used: ${version.title}${version.effectiveFrom ? `, in force from ${version.effectiveFrom}` : ''}${version.builtIn ? '' : ' (entered by you; confirm the source)'}`,
    unfair ? 'Complaint against an unfair contract: State Commission up to ₹10,00,00,000.00, National Commission above' : `District Commission up to ${formatMoney(version.districtUpTo)}; State Commission up to ${formatMoney(version.stateUpTo)}; National Commission above`,
  ];
  const limits = unfair ? [10 * CRORE] : [version.districtUpTo, version.stateUpTo];
  const near = limits.find((l) => Math.abs(value - l) <= l * NEAR_LIMIT_SHARE);
  const chosen = val(d, 'chosenLevel');
  const parts = [`By the value entered, the ${LEVEL_LABEL[level]} is the one these limits point to.`];
  let lvl = 'note';
  if (near !== undefined) {
    parts.push(`The value is within ten per cent of the ${formatMoney(near)} limit, so how the value is counted (for example with taxes or other items) matters. Ask a legal-aid clinic to review it before filing.`);
    lvl = 'gap';
  }
  if (chosen && chosen !== level) {
    parts.push(`You chose the ${LEVEL_LABEL[chosen]}. Check this before filing.`);
    lvl = 'check';
  }
  if (val(d, 'consideration') !== null && val(d, 'valueSure') === 'no') {
    parts.push('You are not sure of the value; legal aid can help work it out.');
    if (lvl === 'note') lvl = 'gap';
  }
  return { id: 'pecuniary', level: lvl, recordIds: [d.id], text: parts.join(' '), calculation: lines };
}

/**
 * Places where a District Commission complaint may be instituted under section 34(2), and whether
 * your choice is one of them. With several opposite parties, a place where only some of them are
 * based needs the District Commission's permission (section 34(2)(b)).
 */
export function territorialFinding(records) {
  const d = disputeOf(records);
  if (!d) return null;
  const parties = records.filter((r) => r.type === 'party');
  const options = [];
  const unknown = [];
  const add = (basis, place, permission = false) => (place ? options.push({ basis, place, key: norm(place), permission }) : unknown.push(basis));
  add('Where you live or personally work for gain', val(d, 'complainantDistrict'));
  add('Where the cause of action arose, wholly or in part', val(d, 'causeDistrict'));
  const partyPlaces = parties.map((p) => val(p, 'place'));
  if (parties.length === 1) add(`Where ${val(parties[0], 'label')} lives, carries on business, has a branch office or personally works for gain`, partyPlaces[0]);
  if (parties.length > 1) {
    const shared = partyPlaces.every((x) => x) && new Set(partyPlaces.map(norm)).size === 1;
    if (shared) add('Where each opposite party lives, carries on business, has a branch office or personally works for gain', partyPlaces[0]);
    else parties.forEach((p, i) => add(`Where ${val(p, 'label')} (one of several opposite parties) is based, with the District Commission's permission`, partyPlaces[i], true));
  }
  const lines = [...options.map((o) => `${o.basis}: ${o.place}`), ...unknown.map((u) => `${u}: not known`)];
  if (!options.length) return { id: 'territorial', level: 'gap', recordIds: [d.id], text: 'No place is known yet, so the District Commissions where a complaint may be filed cannot be listed.', calculation: lines };
  const chosen = val(d, 'chosenDistrict');
  const matches = chosen ? options.filter((o) => o.key === norm(chosen)) : [];
  if (chosen && !matches.length) {
    return { id: 'territorial', level: 'check', recordIds: [d.id], text: `The district you chose (${chosen}) is not one of the places entered below. Check whether it fits one of the grounds in the Act, or choose one that does.`, calculation: lines };
  }
  if (chosen && matches.every((o) => o.permission)) {
    return { id: 'territorial', level: 'check', recordIds: [d.id], text: `The district you chose (${chosen}) is where only some of the opposite parties are based. The Act then needs the District Commission's permission; ask legal aid, or choose a place on another ground.`, calculation: lines };
  }
  const distinct = [];
  for (const o of options) if (!distinct.some((x) => norm(x) === o.key)) distinct.push(o.place);
  return {
    id: 'territorial',
    level: unknown.length ? 'gap' : 'note',
    text: `For a District Commission, the places you entered that fit a ground in the Act are: ${distinct.join('; ')}.${unknown.length ? ` ${unknown.length} place${unknown.length === 1 ? ' is' : 's are'} not known, so the list may be incomplete.` : ''} State and National Commission filings were not checked for place; ask legal aid.`,
    calculation: lines,
  };
}

/** Two years from each candidate cause-of-action date, and whether they agree. */
export function limitationFinding(records, today) {
  const d = disputeOf(records);
  const day = filingDay(d, today);
  const causes = records.filter((r) => r.type === 'causeDate');
  const dated = causes.filter((c) => val(c, 'on'));
  if (!dated.length) return { id: 'limitation', level: 'gap', text: 'No date for the cause of action is entered, so the two-year period cannot be counted. Add the dates that may matter: the purchase, when the defect was noticed, your complaint to the other side and their refusal.' };
  if (!isIsoDay(day)) return { id: 'limitation', level: 'gap', text: 'The filing date is not known.' };
  const rows = dated.map((c) => ({ c, end: addYears(val(c, 'on'), 2) })).sort((a, b) => (a.end < b.end ? -1 : 1));
  const lines = rows.map(({ c, end }) => `${CAUSE_LABEL[val(c, 'kind')] || 'Date'} ${val(c, 'on')} + 2 years = ${end}${end < day ? ` (passed by ${daysBetween(end, day)} days on ${day})` : ` (${daysBetween(day, end)} days left on ${day})`}`);
  const passed = rows.filter((r) => r.end < day);
  const allPassed = passed.length === rows.length;
  const condone = 'A commission may admit a complaint after two years if it is satisfied there was sufficient cause, and records its reasons.';
  if (!passed.length) return { id: 'limitation', level: 'note', text: `Counted from every date you entered, the complaint would be filed within two years. The earliest end date is ${rows[0].end}.`, calculation: lines };
  if (allPassed) return { id: 'limitation', level: 'check', text: `Counted from every date you entered, two years have passed by ${day}. ${condone} Ask legal aid before filing.`, calculation: lines };
  return { id: 'limitation', level: 'gap', text: `Two years have passed from some of the dates you entered but not from others, so it depends on which date the cause of action arose. That is a legal question; ask legal aid. ${condone}`, calculation: lines };
}

export function feeFinding(records, today) {
  const d = disputeOf(records);
  if (!d) return null;
  const value = val(d, 'consideration');
  const day = filingDay(d, today);
  if (value === null) return { id: 'fee', level: 'gap', recordIds: [d.id], text: 'The fee cannot be found until the value paid as consideration is known.' };
  if (!isIsoDay(day) || day < FEE_TABLE_FROM) return { id: 'fee', level: 'gap', recordIds: [d.id], text: `The fee table checked here applies from ${FEE_TABLE_FROM}; for an earlier filing date the older table applies and was not checked.` };
  const f = feeFor(value, day);
  return { id: 'fee', level: 'note', recordIds: [d.id], text: `By the fee table in the commission rules, a value ${f.band} has a fee of ${f.fee ? formatMoney(f.fee) : 'nil'}. Confirm the fee and how to pay it on the filing platform before filing.`, calculation: [`Value = ${formatMoney(value)}`, `Band: ${f.band}`, `Fee = ${formatMoney(f.fee)}`] };
}

/** The indexed evidence list and the categories not yet listed. */
export function documentFindings(records) {
  const d = disputeOf(records);
  const docs = records.filter((r) => r.type === 'document');
  const out = [];
  if (docs.length) {
    out.push({ id: 'document-index', level: 'note', recordIds: docs.map((x) => x.id), text: `Evidence index: ${docs.length} document${docs.length === 1 ? '' : 's'} listed. Number the copies to match.`, calculation: docs.map((x, i) => `E${i + 1}. ${val(x, 'title')} (${DOC_LABEL[val(x, 'category')] || 'Other'}; dated ${val(x, 'dated') || 'not known'}; ${({ original: 'original held', copy: 'copy held', none: 'not held' })[val(x, 'held')] || 'holding not known'})`) });
  }
  const have = new Set(docs.filter((x) => val(x, 'held') !== 'none').map((x) => val(x, 'category')));
  const need = ['invoice', 'correspondence', 'relief'];
  if (d && val(d, 'kind') === 'goods') need.push('warranty');
  const lacking = need.filter((k) => !have.has(k));
  if (lacking.includes('invoice')) {
    out.push({ id: 'missing-invoice', level: 'gap', text: `No invoice or bill is held.${have.has('payment') ? ' A proof of payment is listed, which may help show what was paid.' : ''} Ask the seller for a copy in writing, and ask legal aid what other proof of purchase can be used.` });
  }
  const rest = lacking.filter((k) => k !== 'invoice');
  if (rest.length) out.push({ id: 'missing-documents', level: 'gap', text: `Not yet listed: ${rest.map((k) => DOC_LABEL[k].toLowerCase()).join('; ')}.` });
  if (d && val(d, 'consideration') !== null) {
    const invoices = docs.filter((x) => val(x, 'category') === 'invoice' && val(x, 'amount') !== null);
    if (invoices.length) {
      const sum = invoices.reduce((s, x) => s + val(x, 'amount'), 0);
      if (sum !== val(d, 'consideration')) out.push({ id: 'invoice-value', level: 'check', recordIds: [d.id, ...invoices.map((x) => x.id)], text: 'The invoice amounts do not add up to the value paid you entered. Check which figure is the value paid as consideration.', calculation: [`Invoices: ${invoices.map((x) => formatMoney(val(x, 'amount'))).join(' + ')} = ${formatMoney(sum)}`, `Value entered = ${formatMoney(val(d, 'consideration'))}`, `Difference = ${formatMoney(val(d, 'consideration') - sum)}`] });
    }
  }
  return out;
}

function objectionFindings(records, today) {
  return records.filter((r) => r.type === 'objection').map((o) => {
    const status = val(o, 'status');
    const kind = { fee: 'fee', jurisdiction: 'jurisdiction', limitation: 'limitation', document: 'missing document', format: 'format or pages', other: 'other' }[val(o, 'kind')] || 'other';
    if (status === 'cured') return { id: `${o.id}-objection`, level: 'note', recordIds: [o.id], text: `The ${kind} objection raised on ${val(o, 'on') || 'an unknown date'} is marked as answered.` };
    const since = val(o, 'on') && isIsoDay(today) ? daysBetween(val(o, 'on'), today) : null;
    return { id: `${o.id}-objection`, level: 'check', recordIds: [o.id], text: `A ${kind} objection raised${val(o, 'on') ? ` on ${val(o, 'on')}` : ''} is still open${since !== null ? ` after ${since} days` : ''}. Read the objection on the portal and answer it, or ask legal aid how to.` };
  });
}

export function analyseConsumerCase(records, ctx = {}) {
  const today = ctx.today;
  const out = [jurisdictionFinding(records, today)];
  const t = territorialFinding(records);
  if (t) out.push(t);
  out.push(limitationFinding(records, today));
  const f = feeFinding(records, today);
  if (f) out.push(f);
  out.push(...documentFindings(records));
  out.push(...objectionFindings(records, today));
  for (const v of records.filter((r) => r.type === 'limitVersion')) {
    out.push({ id: `${v.id}-version`, level: 'check', recordIds: [v.id], text: `You entered limits "${val(v, 'title') || v.id}"${val(v, 'effectiveFrom') ? ` from ${val(v, 'effectiveFrom')}` : ''}. They are used for filing dates from then on, in place of the built-in ones; confirm them on the Department of Consumer Affairs page.` });
  }
  return out;
}

export default {
  slug: 'consumer-commission-filing',
  issue: 3162,
  title: 'Consumer Commission jurisdiction and case-document readiness',
  summary: 'Work out which Consumer Commission the value paid points to, where a District Commission complaint may be filed, how the two-year limitation counts from each date, the fee band, and which documents are ready, each as a separate check with its source version, and print an indexed packet for legal aid or e-filing.',
  jurisdiction: 'India. The Consumer Protection Act, 2019 was read on India Code, and the 2021 Jurisdiction Rules and the 2023 fee table on the Department of Consumer Affairs site, on 2026-12-11. State Commission practice, e-filing portal rules and any later change were not checked.',
  reviewNote: 'This workspace does not file a case and does not decide whether a complaint will succeed. A qualified person has not reviewed it. Values near a limit, unclear cause-of-action dates and anything you are unsure of should go to a legal-aid clinic first.',
  intro: [
    'A consumer complaint goes to the District, State or National Commission by the value of the goods or services paid as consideration, not by the compensation you ask for. The place, the time limit, the fee and the papers are separate questions, so this workspace checks them one by one.',
    'Enter the dispute, the other side by a short label, every date that might be when the cause of action arose, and the documents you hold. Nothing is filed or sent anywhere.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the values you entered. They are preparation aids, not legal conclusions and not a finding against the other side.',
  sections: [
    { id: 'checks', title: 'Four separate checks', paragraphs: ['Each check below shows the source version it used.'], items: ['Jurisdiction: which commission by value, and which places for a District Commission.', 'Limitation: two years from the date the cause of action arose, with the dates you entered.', 'Fee: the band from the fee table in the commission rules.', 'Documents: invoice, warranty, correspondence and evidence for the relief you ask for.'] },
  ],
  provenance: [
    { id: 'document', label: 'Invoice, receipt or written paper' },
    { id: 'message', label: 'Message or e-mail from the other side' },
    { id: 'portal', label: 'E-filing portal or commission' },
    { id: 'own', label: 'Your own note' },
  ],
  sources: [
    { id: 'act', label: 'India Code: the Consumer Protection Act, 2019', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. Its text of the Act includes the pecuniary limits and place of filing for the District Commission (section 34), the State Commission (section 47) and the National Commission (section 58), and the two-year limitation with condonation of delay (section 69).' },
    { id: 'doca', label: 'Department of Consumer Affairs: Consumer Protection Acts and rules', url: 'https://consumeraffairs.gov.in/pages/consumer-protection-acts', checkedOn: CHECKED, covers: 'Publishes the Jurisdiction Rules, 2021 (G.S.R. 912(E), limits of ₹50 lakh and ₹2 crore) and the commission rules with the fee table as substituted in 2022 and 2023; the department\'s site also links to the e-filing portals.' },
    { id: 'nch', label: 'National Consumer Helpline', url: 'https://consumerhelpline.gov.in/', checkedOn: CHECKED, covers: 'The Department of Consumer Affairs helpline (1915) for consumer grievances before or instead of a commission complaint.' },
    { id: 'ejagriti', label: 'e-Jagriti platform, Ministry of Consumer Affairs', url: 'https://e-jagriti.gov.in/', checkedOn: CHECKED, covers: 'The Ministry\'s online platform for consumer commission cases, linked from the Department of Consumer Affairs and National Consumer Helpline sites. Only its page title could be read from this server, so its filing steps are not described here.' },
    { id: 'ncdrc', label: 'National Consumer Disputes Redressal Commission', url: 'https://ncdrc.nic.in/', checkedOn: CHECKED, covers: 'The National Commission\'s website.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'Try the helpline first', what: 'The National Consumer Helpline can take up a grievance with the company before a complaint is filed. Note the docket number.', who: 'National Consumer Helpline (1915)', sources: ['nch'] },
    { title: 'Work out the commission', what: 'Use the value paid as consideration and the limits in force on the filing date. Near a limit, ask legal aid.', who: 'District, State or National Commission', sources: ['act', 'doca'] },
    { title: 'Check the place, the time and the fee', what: 'Choose a place the Act allows, count two years from the cause of action, and find the fee band.', sources: ['act', 'doca'] },
    { title: 'Get free legal help', what: 'A Legal Services Authority can review valuation, jurisdiction and limitation questions before you file.', who: 'District Legal Services Authority', sources: ['nalsa'] },
    { title: 'File and answer objections', what: 'File through the online platform linked from the Department of Consumer Affairs site. Record any objection raised at scrutiny and answer it.', who: 'e-Jagriti', sources: ['ejagriti', 'doca'] },
    { title: 'National Commission', what: 'For a value above the State Commission\'s limit, the National Commission\'s site has its notices.', who: 'National Commission', sources: ['ncdrc'] },
  ],
  checklists: [
    { id: 'evidence', title: 'Evidence index', note: 'Number each copy to match the index (E1, E2 and so on).', items: ['Invoice or bill', 'Proof of payment', 'Warranty card (for goods)', 'Letters, e-mails or chats with the other side, in date order', 'Any notice you sent and its proof of delivery', 'Evidence for the relief you ask for: photos, repair estimates, expert reports'] },
    { id: 'relief', title: 'Relief sought, written plainly', items: ['What you ask for: repair, replacement, refund, service, compensation or costs', 'The amount for each item asked for, with how it is worked out', 'The value paid as consideration, kept apart from the compensation asked for'] },
  ],
  glossary: [
    { term: 'Value paid as consideration', also: 'प्रतिफल के रूप में चुकाया गया मूल्य', meaning: 'What was paid for the goods or services. It decides the commission, not the compensation asked for.' },
    { term: 'Cause of action', also: 'वाद हेतुक', meaning: 'The facts that give rise to the complaint. The two-year period counts from the date it arose, which can be a legal question.' },
    { term: 'Opposite party', also: 'विरोधी पक्ष', meaning: 'The seller, manufacturer or service provider the complaint is against.' },
    { term: 'Condonation of delay', also: 'विलंब की माफ़ी', meaning: 'A commission admitting a complaint filed after two years because there was sufficient cause.' },
    { term: 'Pecuniary jurisdiction', also: 'आर्थिक क्षेत्राधिकार', meaning: 'The range of values a commission can hear.' },
    { term: 'Territorial jurisdiction', also: 'क्षेत्रीय क्षेत्राधिकार', meaning: 'The places where a complaint can be filed.' },
  ],
  recordTypes: [
    {
      id: 'dispute',
      label: 'Dispute details',
      plural: 'dispute details',
      article: 'the',
      description: 'One entry. Use plain words; no names or identity numbers are needed.',
      provenance: ['document', 'own'],
      dates: [{ field: 'filingOn', label: 'Planned filing' }],
      summary: (r) => `Dispute about ${val(r, 'kind') === 'services' ? 'services' : 'goods'}${val(r, 'consideration') !== null ? ` worth ${formatMoney(val(r, 'consideration'))}` : ''}`,
      fields: [
        { id: 'kind', label: 'Goods or services', kind: 'select', states: ['unknown'], options: [
          { id: 'goods', label: 'Goods' },
          { id: 'services', label: 'Services' },
        ] },
        { id: 'consideration', label: 'Value of the goods or services paid as consideration', kind: 'money', states: ['unknown'] },
        { id: 'valueSure', label: 'Are you sure of that value?', kind: 'yesno', states: ['unknown'] },
        { id: 'unfairContract', label: 'Is the complaint against an unfair contract term?', kind: 'yesno', states: ['unknown'] },
        { id: 'relief', label: 'Relief you ask for, in a line', kind: 'text', maxLength: 200, states: ['unknown'] },
        { id: 'complainantDistrict', label: 'District where you live or personally work for gain', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'causeDistrict', label: 'District where the cause of action arose (for example where you bought it or the service was given)', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'chosenLevel', label: 'Commission you plan to file in', kind: 'select', states: ['unknown'], options: Object.entries(LEVEL_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'chosenDistrict', label: 'District of the commission you plan to file in', kind: 'text', maxLength: 80, states: ['unknown', 'na'] },
        { id: 'filingOn', label: 'Planned filing date', kind: 'date', states: ['unknown'], help: 'Leave as not known to use today.' },
      ],
    },
    {
      id: 'party',
      label: 'Opposite party',
      plural: 'opposite parties',
      article: 'an',
      provenance: ['document', 'message', 'own'],
      summary: (r) => val(r, 'label') || 'Opposite party',
      fields: [
        { id: 'label', label: 'Short label (for example "Seller" or "Manufacturer")', kind: 'text', required: true, maxLength: 60 },
        { id: 'role', label: 'Role', kind: 'select', states: ['unknown'], options: [
          { id: 'seller', label: 'Seller or shop' },
          { id: 'manufacturer', label: 'Manufacturer' },
          { id: 'service', label: 'Service provider' },
          { id: 'platform', label: 'Online platform' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'place', label: 'District where it carries on business or has a branch office', kind: 'text', maxLength: 80, states: ['unknown'] },
      ],
    },
    {
      id: 'causeDate',
      label: 'Date that may start the time limit',
      plural: 'dates that may start the time limit',
      provenance: ['document', 'message', 'own'],
      dates: [{ field: 'on', label: 'Possible cause-of-action date' }],
      summary: (r) => CAUSE_LABEL[val(r, 'kind')] || 'Date',
      fields: [
        { id: 'kind', label: 'What happened on that date', kind: 'select', options: Object.entries(CAUSE_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown', 'unreadable'] },
      ],
    },
    {
      id: 'document',
      label: 'Document',
      plural: 'documents',
      description: 'The evidence index for the packet. List what you hold; never upload it here.',
      provenance: ['document', 'message', 'portal', 'own'],
      dates: [{ field: 'dated', label: 'Document dated' }],
      summary: (r) => val(r, 'title') || 'Document',
      fields: [
        { id: 'title', label: 'What the document is', kind: 'text', required: true, maxLength: 120 },
        { id: 'category', label: 'Category', kind: 'select', options: Object.entries(DOC_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'dated', label: 'Date on the document', kind: 'date', states: ['unknown', 'na', 'unreadable'] },
        { id: 'held', label: 'What you hold', kind: 'select', states: ['unknown'], options: [
          { id: 'original', label: 'Original' },
          { id: 'copy', label: 'Copy' },
          { id: 'none', label: 'Not held' },
        ] },
        { id: 'amount', label: 'Amount shown (for an invoice)', kind: 'money', states: ['na', 'unknown', 'unreadable'] },
      ],
    },
    {
      id: 'objection',
      label: 'Filing objection',
      plural: 'filing objections',
      description: 'An objection raised when the complaint was scrutinised, for example on the portal.',
      provenance: ['portal', 'own'],
      dates: [{ field: 'on', label: 'Objection raised' }],
      summary: (r) => `Objection: ${val(r, 'kind') || 'other'}`,
      fields: [
        { id: 'on', label: 'Raised on', kind: 'date', states: ['unknown'] },
        { id: 'kind', label: 'About', kind: 'select', states: ['unknown'], options: [
          { id: 'fee', label: 'Fee' },
          { id: 'jurisdiction', label: 'Jurisdiction' },
          { id: 'limitation', label: 'Limitation or delay' },
          { id: 'document', label: 'A missing document' },
          { id: 'format', label: 'Format, pages or signatures' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'text', label: 'Objection as written', kind: 'text', maxLength: 300, states: ['unknown'] },
        { id: 'status', label: 'Status', kind: 'select', states: ['unknown'], options: [
          { id: 'open', label: 'Open' },
          { id: 'cured', label: 'Answered' },
        ] },
      ],
    },
    {
      id: 'limitVersion',
      label: 'Newer limit notification',
      plural: 'newer limit notifications',
      description: 'Only if the Department of Consumer Affairs publishes new limits after this workspace was checked.',
      provenance: ['document', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'New limits in force' }],
      summary: (r) => val(r, 'title') || 'Limit notification',
      fields: [
        { id: 'title', label: 'Title and number of the notification', kind: 'text', required: true, maxLength: 160 },
        { id: 'effectiveFrom', label: 'In force from', kind: 'date', states: ['unknown'] },
        { id: 'districtUpTo', label: 'District Commission limit', kind: 'money', states: ['unknown'] },
        { id: 'stateUpTo', label: 'State Commission limit', kind: 'money', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseConsumerCase,
  example: {
    title: 'an invented appliance dispute with two possible start dates and an open objection',
    today: '2026-12-11',
    records: [
      { type: 'dispute', provenance: 'own', values: { kind: 'goods', consideration: '48,500.00', valueSure: 'yes', unfairContract: 'no', relief: 'Replacement or refund, and costs', complainantDistrict: 'Example District', causeDistrict: 'Example District', chosenLevel: 'district', chosenDistrict: 'Sample District', filingOn: { state: 'unknown' } } },
      { type: 'party', provenance: 'document', values: { label: 'Seller', role: 'seller', place: 'Example District' } },
      { type: 'party', provenance: 'document', values: { label: 'Manufacturer', role: 'manufacturer', place: { state: 'unknown' } } },
      { type: 'causeDate', provenance: 'document', values: { kind: 'purchase', on: '2024-11-20' } },
      { type: 'causeDate', provenance: 'message', values: { kind: 'refusal', on: '2025-06-02' } },
      { type: 'document', provenance: 'document', values: { title: 'Tax invoice', category: 'invoice', dated: '2024-11-20', held: 'original', amount: '45,000.00' } },
      { type: 'document', provenance: 'document', values: { title: 'Warranty card', category: 'warranty', dated: '2024-11-20', held: 'copy', amount: { state: 'na' } } },
      { type: 'document', provenance: 'message', values: { title: 'E-mail refusing replacement', category: 'correspondence', dated: '2025-06-02', held: 'copy', amount: { state: 'na' } } },
      { type: 'objection', provenance: 'portal', values: { on: '2026-11-28', kind: 'document', text: 'Index of documents not attached', status: 'open' } },
    ],
  },
};
