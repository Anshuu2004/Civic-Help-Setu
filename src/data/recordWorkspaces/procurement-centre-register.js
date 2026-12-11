// Procurement-centre token, weighment and quality-rejection register (#3167).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Quantities are worked in whole grams and money in whole paise, so sums and differences are exact.
// Records never hold staff names: every finding is about records and figures, never about a person.
import { daysBetween, formatMoney, formatNumber, isIsoDay, roundPaise, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
export const STALE_AFTER_DAYS = 180;
const GRAMS = { kg: 1000, quintal: 100000, tonne: 1000000 };
const UNIT_LABEL = { kg: 'kg', quintal: 'quintals', tonne: 'tonnes', bags: 'bags' };
const AGENCY_LABEL = { fci: 'Food Corporation of India', state: 'a State procurement agency', cooperative: 'a cooperative society or PACS', other: 'another agency' };
const OFFICIAL = ['order', 'portal', 'notice'];
const SPEC_UNIT_LABEL = { percent: 'Per cent', grams: 'Grams', none: 'No unit' };
const SPEC_UNIT_SUFFIX = { percent: '%', grams: ' g', none: '' };
const STAGES = [
  ['weighment', 'weighment'],
  ['qualityTest', 'quality test'],
  ['purchase', 'purchase or rejection record'],
  ['payment', 'payment'],
];

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/[\s-]+/g, '') : '';
}

/**
 * Convert a quantity to whole grams. Bags need the weight of one bag in kg.
 * Returns null when the unit or the bag weight is not known.
 */
export function toGrams(qty, unit, bagKg = null) {
  if (typeof qty !== 'number' || !Number.isFinite(qty)) return null;
  if (unit === 'bags') return typeof bagKg === 'number' && Number.isFinite(bagKg) ? Math.round(qty * bagKg * 1000) : null;
  if (!GRAMS[unit]) return null;
  return Math.round(qty * GRAMS[unit]);
}

/** Grams shown as quintals and kg, for example "12.345 quintals (1,234.5 kg)". */
export function showWeight(g) {
  if (g === null || g === undefined) return 'not known';
  return `${formatNumber(g / 100000)} quintals (${formatNumber(g / 1000)} kg)`;
}

function grams(r, qtyField, unitField = 'unit', bagField = 'bagKg') {
  return toGrams(val(r, qtyField), val(r, unitField), val(r, bagField));
}

function lotLabel(lot) {
  return `token ${val(lot, 'token') || '?'}`;
}

/** Lots by token, the duplicate tokens, and stage records whose token matches no lot. */
export function groupByToken(records) {
  const lots = records.filter((r) => r.type === 'lot');
  const byToken = new Map();
  for (const lot of lots) {
    const key = norm(val(lot, 'token'));
    if (!byToken.has(key)) byToken.set(key, []);
    byToken.get(key).push(lot);
  }
  const duplicates = [...byToken.values()].filter((l) => l.length > 1);
  const stages = records.filter((r) => ['weighment', 'qualityTest', 'purchase', 'payment', 'dispute'].includes(r.type));
  const orphans = stages.filter((s) => !byToken.has(norm(val(s, 'token'))));
  return { lots, byToken, duplicates, orphans, stages };
}

/** The procurement window and price for a lot's crop and season. */
export function windowFor(windows, lot) {
  return windows.filter((w) => norm(val(w, 'crop')) === norm(val(lot, 'crop')) && norm(val(w, 'season')) === norm(val(lot, 'season')));
}

/** The quality limit for a parameter in force on a day: the latest version from on or before it. */
export function specFor(specs, crop, season, parameter, day) {
  const list = specs
    .filter((s) => norm(val(s, 'crop')) === norm(crop) && norm(val(s, 'season')) === norm(season) && norm(val(s, 'parameter')) === norm(parameter))
    .sort((a, b) => ((val(a, 'effectiveFrom') || '') < (val(b, 'effectiveFrom') || '') ? -1 : 1));
  const inForce = list.filter((s) => !val(s, 'effectiveFrom') || !day || val(s, 'effectiveFrom') <= day);
  return { spec: inForce[inForce.length - 1] || null, versions: list, later: list.filter((s) => day && val(s, 'effectiveFrom') && val(s, 'effectiveFrom') > day) };
}

function windowFindings(lot, windows) {
  const out = [];
  const list = windowFor(windows, lot);
  if (!list.length) return [{ id: `${lot.id}-window`, level: 'gap', recordIds: [lot.id], text: `No procurement window is entered for ${val(lot, 'crop') || 'the crop'} in ${val(lot, 'season') || 'this season'}, so the dates and the price for ${lotLabel(lot)} cannot be checked. Add it from the State or agency notice.` }];
  const w = list[list.length - 1];
  const arrived = val(lot, 'arrivedOn') || val(lot, 'tokenOn');
  const opens = val(w, 'opensOn');
  const closes = val(w, 'closesOn');
  if (arrived && opens && arrived < opens) out.push({ id: `${lot.id}-window`, level: 'check', recordIds: [lot.id, w.id], text: `Token ${val(lot, 'token') || '?'} arrived on ${arrived}, before the procurement window you entered opens (${opens}).`, calculation: [`${opens} - ${arrived} = ${daysBetween(arrived, opens)} days early`] });
  else if (arrived && closes && arrived > closes) out.push({ id: `${lot.id}-window`, level: 'check', recordIds: [lot.id, w.id], text: `Token ${val(lot, 'token') || '?'} arrived on ${arrived}, after the procurement window you entered closes (${closes}). Check whether the window was extended.`, calculation: [`${arrived} - ${closes} = ${daysBetween(closes, arrived)} days after`] });
  else if (arrived && opens && closes) out.push({ id: `${lot.id}-window`, level: 'note', recordIds: [lot.id, w.id], text: `Token ${val(lot, 'token') || '?'} arrived on ${arrived}, inside the procurement window you entered (${opens} to ${closes}).` });
  return out;
}

function weighmentFindings(lot, weighments) {
  const out = [];
  const centre = weighments.filter((w) => val(w, 'by') === 'centre');
  const own = weighments.filter((w) => val(w, 'by') === 'own');
  for (const w of weighments) {
    if (grams(w, 'net') === null) out.push({ id: `${w.id}-unit`, level: 'gap', recordIds: [w.id], text: `The weight recorded on ${val(w, 'on') || 'an unknown date'} cannot be converted: ${val(w, 'unit') === 'bags' ? 'the weight of one bag is not known' : 'the quantity or unit is not known'}.` });
  }
  const c = centre.find((w) => grams(w, 'net') !== null);
  const o = own.find((w) => grams(w, 'net') !== null);
  if (c && o) {
    const gc = grams(c, 'net');
    const go = grams(o, 'net');
    const diff = go - gc;
    const lines = [`Centre weighment = ${showWeight(gc)}`, `Your own weighing = ${showWeight(go)}`, `Difference = ${formatNumber(diff / 1000)} kg${gc ? ` (${formatNumber((diff / gc) * 100, 2)} per cent of the centre weight)` : ''}`];
    out.push({ id: `${lot.id}-weight`, level: diff === 0 ? 'note' : 'check', recordIds: [c.id, o.id], text: diff === 0 ? `For ${lotLabel(lot)}, the centre weighment and your own weighing agree.` : `For ${lotLabel(lot)}, the centre weighment and your own weighing differ. Keep both slips and ask in writing for a re-weighment on the centre scale, noting the date.`, calculation: lines });
  }
  return out;
}

function qualityFindings(lot, tests, specs) {
  const out = [];
  for (const t of tests) {
    const p = val(t, 'parameter');
    const value = val(t, 'value');
    const { spec, later } = specFor(specs, val(lot, 'crop'), val(lot, 'season'), p, val(t, 'on'));
    if (!spec) {
      out.push({ id: `${t.id}-spec`, level: 'gap', recordIds: [t.id], text: `No published limit for "${p}" for ${val(lot, 'crop')} in ${val(lot, 'season')} is entered, so the test result cannot be compared. Add it from the quality specification order for the season.` });
      continue;
    }
    if (value === null) {
      out.push({ id: `${t.id}-value`, level: 'gap', recordIds: [t.id], text: `The measured value for "${p}" on ${val(t, 'on') || 'an unknown date'} is not recorded. Ask for the test slip.` });
      continue;
    }
    const max = val(spec, 'maxValue');
    const unit = SPEC_UNIT_SUFFIX[val(spec, 'unit')] || '';
    const lines = [`Measured ${p} = ${formatNumber(value)}${unit}`, `Limit in ${val(spec, 'citation') || 'the specification you entered'} (from ${val(spec, 'effectiveFrom') || 'an unknown date'}) = up to ${formatNumber(max)}${unit}`, `Measured - limit = ${formatNumber(value - max)}${unit}`];
    const above = value > max;
    const rejected = val(t, 'result') === 'rejected';
    let level = 'note';
    let text = `For ${lotLabel(lot)}, the measured ${p} is ${above ? 'above' : 'within'} the limit in the specification you entered.`;
    if (!above && rejected) {
      level = 'check';
      text = `For ${lotLabel(lot)}, the measured ${p} is within the limit in the specification you entered, but the result is recorded as rejected. Ask for the written reason and whether a re-test is possible.`;
    }
    if (above && !rejected && val(t, 'result') === 'accepted') text += ' The result is recorded as accepted; there may be a relaxation or a value cut. Ask for it in writing.';
    if (stateOf(t, 'value') === 'value' && t.provenance === 'verbal') {
      text += ' The value was only told to you; ask for the test slip.';
      if (level === 'note') level = 'gap';
    }
    if (later.length) lines.push(`A later version of this limit starts ${val(later[0], 'effectiveFrom')}; it does not apply to a test on ${val(t, 'on')}.`);
    out.push({ id: `${t.id}-quality`, level, recordIds: [t.id, spec.id], text, calculation: lines });
  }
  return out;
}

function purchaseFindings(lot, purchases, weighments) {
  const out = [];
  const p = purchases[purchases.length - 1];
  if (!p) return out;
  const accepted = grams(p, 'accepted');
  const rejected = grams(p, 'rejected');
  const centre = weighments.find((w) => val(w, 'by') === 'centre' && grams(w, 'net') !== null);
  const offered = centre ? grams(centre, 'net') : grams(lot, 'offered', 'offeredUnit', 'bagKg');
  if (accepted === null) {
    out.push({ id: `${lot.id}-accepted`, level: 'gap', recordIds: [p.id], text: `The quantity bought for ${lotLabel(lot)} is not known. The purchase receipt shows it.` });
    return out;
  }
  const lines = [`Weighed or offered = ${showWeight(offered)}`, `Bought = ${showWeight(accepted)}`, `Not bought = ${showWeight(rejected)}`];
  if (offered !== null && rejected !== null) {
    const gap = offered - accepted - rejected;
    lines.push(`Weighed - bought - not bought = ${formatNumber(gap / 1000)} kg`);
    if (gap !== 0) out.push({ id: `${lot.id}-reconcile`, level: 'check', recordIds: [lot.id, p.id, ...(centre ? [centre.id] : [])], text: `For ${lotLabel(lot)}, the quantity bought and the quantity not bought do not add up to the quantity weighed. Ask for the purchase record to show the remainder.`, calculation: lines });
  }
  if (offered !== null && accepted < offered) {
    out.push({ id: `${lot.id}-partial`, level: stateOf(p, 'reason') === 'value' ? 'note' : 'gap', recordIds: [lot.id, p.id], text: `Part of ${lotLabel(lot)} was bought: ${showWeight(accepted)} of ${showWeight(offered)}.${stateOf(p, 'reason') === 'value' ? ` Reason recorded: ${val(p, 'reason')}.` : ' No reason is recorded for the rest; ask for it in writing.'}`, calculation: lines });
  }
  return out;
}

/** Amount due for the quantity bought at the price you entered, against the payments recorded. */
export function paymentReconciliation(lot, purchases, payments, windows) {
  const p = purchases[purchases.length - 1];
  const accepted = p ? grams(p, 'accepted') : null;
  const w = windowFor(windows, lot).slice(-1)[0];
  const price = w ? val(w, 'pricePerQuintal') : null;
  const paid = payments.filter((x) => val(x, 'amount') !== null).reduce((s, x) => s + val(x, 'amount'), 0);
  if (accepted === null || price === null) return { due: null, paid, missing: accepted === null ? 'the quantity bought' : 'the price per quintal' };
  const due = roundPaise((accepted / 100000) * price);
  return { due, paid, difference: due - paid, lines: [`${showWeight(accepted)} x ${formatMoney(price)} a quintal = ${formatMoney(due)}`, `Payments recorded = ${payments.length ? payments.map((x) => formatMoney(val(x, 'amount') ?? 0)).join(' + ') : '₹0.00'} = ${formatMoney(paid)}`, `Due - paid = ${formatMoney(due - paid)}`] };
}

function paymentFindings(lot, purchases, payments, windows) {
  if (!purchases.length) return [];
  const r = paymentReconciliation(lot, purchases, payments, windows);
  if (r.due === null) return [{ id: `${lot.id}-payment`, level: 'gap', recordIds: [lot.id], text: `The amount due for ${lotLabel(lot)} cannot be worked out: ${r.missing} is not known.` }];
  if (!payments.length) return [{ id: `${lot.id}-payment`, level: 'gap', recordIds: [lot.id], text: `No payment is recorded for ${lotLabel(lot)}. Worked out at the price you entered, ${formatMoney(r.due)} is due for the quantity bought.`, calculation: r.lines }];
  if (r.difference === 0) return [{ id: `${lot.id}-payment`, level: 'note', recordIds: [lot.id, ...payments.map((x) => x.id)], text: `The payments for ${lotLabel(lot)} match the amount worked out at the price you entered.`, calculation: r.lines }];
  return [{ id: `${lot.id}-payment`, level: 'check', recordIds: [lot.id, ...payments.map((x) => x.id)], text: `The payments for ${lotLabel(lot)} ${r.difference > 0 ? 'are less' : 'are more'} than the amount worked out at the price you entered. Ask for the payment statement, which shows any deduction or addition.`, calculation: r.lines }];
}

function sourceFindings(windows, specs, today) {
  const out = [];
  for (const r of [...windows, ...specs]) {
    const what = r.type === 'window' ? `the procurement window for ${val(r, 'crop')} in ${val(r, 'season')}` : `the "${val(r, 'parameter')}" limit for ${val(r, 'crop')} in ${val(r, 'season')}`;
    if (val(r, 'whereRead') && !OFFICIAL.includes(val(r, 'whereRead'))) out.push({ id: `${r.id}-source`, level: 'gap', recordIds: [r.id], text: `The source of ${what} is not an official order, portal or notice, so it cannot be relied on. Find the published version.` });
    if (stateOf(r, 'citation') !== 'value') out.push({ id: `${r.id}-citation`, level: 'gap', recordIds: [r.id], text: `${what[0].toUpperCase()}${what.slice(1)} has no order number.` });
    const checked = val(r, 'lastChecked');
    if (checked && isIsoDay(today) && daysBetween(checked, today) > STALE_AFTER_DAYS) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `${what[0].toUpperCase()}${what.slice(1)} was last checked ${daysBetween(checked, today)} days ago. Check for a newer order.` });
  }
  return out;
}

export function analyseProcurement(records, ctx = {}) {
  const today = ctx.today;
  const windows = records.filter((r) => r.type === 'window');
  const specs = records.filter((r) => r.type === 'spec');
  const { lots, byToken, duplicates, orphans, stages } = groupByToken(records);
  const out = [];
  for (const d of duplicates) {
    const crops = new Set(d.map((l) => norm(val(l, 'crop'))));
    out.push({ id: `${d[0].id}-duplicate`, level: 'check', recordIds: d.map((l) => l.id), text: `Token ${val(d[0], 'token')} is entered for ${d.length} lots${crops.size > 1 ? ' of different crops' : ''}. If it is one delivery, keep one lot; if the centre gave the same number twice, ask for the token record.` });
  }
  for (const s of orphans) out.push({ id: `${s.id}-orphan`, level: 'gap', recordIds: [s.id], text: `A ${s.type === 'qualityTest' ? 'quality test' : s.type} record has token ${val(s, 'token') || '(none)'}, which matches no lot. Check the token number.` });
  for (const lot of lots) {
    const mine = stages.filter((s) => norm(val(s, 'token')) === norm(val(lot, 'token')));
    if (byToken.get(norm(val(lot, 'token'))).length > 1 && byToken.get(norm(val(lot, 'token')))[0] !== lot) continue;
    const of = (type) => mine.filter((s) => s.type === type).sort((a, b) => ((val(a, 'on') || '') < (val(b, 'on') || '') ? -1 : 1));
    out.push(...windowFindings(lot, windows));
    out.push(...weighmentFindings(lot, of('weighment')));
    out.push(...qualityFindings(lot, of('qualityTest'), specs));
    out.push(...purchaseFindings(lot, of('purchase'), of('weighment')));
    out.push(...paymentFindings(lot, of('purchase'), of('payment'), windows));
    const missing = STAGES.filter(([type]) => !of(type).length).map(([, label]) => label);
    if (missing.length && missing.length < STAGES.length) out.push({ id: `${lot.id}-stages`, level: 'gap', recordIds: [lot.id], text: `For ${lotLabel(lot)}, no ${missing.join(', ')} is recorded yet.` });
    const verbal = mine.filter((s) => s.provenance === 'verbal' && s.type !== 'qualityTest');
    if (verbal.length) out.push({ id: `${lot.id}-verbal`, level: 'note', recordIds: verbal.map((s) => s.id), text: `${verbal.length} value${verbal.length === 1 ? ' for' : 's for'} ${lotLabel(lot)} ${verbal.length === 1 ? 'was' : 'were'} only told to you. Ask for a slip or receipt for ${verbal.length === 1 ? 'it' : 'them'}.` });
  }
  out.push(...sourceFindings(windows, specs, today));
  return out;
}

export default {
  slug: 'procurement-centre-register',
  issue: 3167,
  title: 'Procurement centre token, weighment and quality-rejection register',
  summary: 'Keep your own record of selling produce at a procurement centre: the token, arrival, weighment, quality test, the quantity bought or not bought, and payment, with where each value came from. Compare test results with the published limits for the season, reconcile quantities and payments exactly, and print a factual packet for the procuring agency.',
  jurisdiction: 'India, procurement at minimum support price by the Food Corporation of India and State agencies. The procurement window, price and quality limits differ by crop, season and State and are entered by you from the published orders; none were checked here. The appeal route shown is the general administrative route, not a procedure read in an official document.',
  reviewNote: 'This register does not decide whether a weighment or a quality result was right. It never names or blames anyone at the centre: records hold roles, not names. A qualified person has not reviewed it.',
  intro: [
    'At the centre, ask for a slip at each stage: token, weighment, quality test, purchase or rejection, and payment. Enter what each slip says and mark where the value came from, so a value you were only told is kept apart from one on paper.',
    'Quantities can be entered in kg, quintals, tonnes or bags (with the weight of one bag); they are converted exactly. No bank account, identity or phone numbers are needed.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the values you entered and the limits you copied from published orders. A difference is a question to ask, not a finding against anyone.',
  sections: [
    { id: 'authority', title: 'Who is responsible, and where to take a dispute', paragraphs: ['The Food Corporation of India says procurement at minimum support price is open ended: grain offered within the procurement period that meets the quality specifications of the Government of India is bought at the support price by FCI and State agencies, at mandis, purchase centres and aggregation points opened by or with the State government.'], items: [
      'The agency on your token or receipt runs the purchase: the Food Corporation of India, a State agency or a cooperative working for one.',
      'Start at the centre: ask in writing for the reason, a re-weighment or a re-test, and note the date and the role of the person you asked.',
      'Then the agency\'s district office (for a State agency, usually the district food and supplies office), then the State food department.',
      'CPGRAMS takes grievances about central government bodies, including the Food Corporation of India.',
      'This route was not read in an official procedure; confirm it with the agency, and ask a District Legal Services Authority if it is not settled.',
    ] },
  ],
  provenance: [
    { id: 'slip', label: 'Token, slip or receipt from the centre' },
    { id: 'portal', label: 'Procurement portal or SMS' },
    { id: 'order', label: 'Published order or notice' },
    { id: 'own', label: 'Your own weighing or note' },
    { id: 'verbal', label: 'Told to you, not written' },
  ],
  sources: [
    { id: 'fci', label: 'Food Corporation of India', url: 'https://fci.gov.in/', checkedOn: CHECKED, covers: 'Its procurement page (read from the site\'s own script) says procurement at MSP is open ended within the procurement period for grain meeting the Government of India\'s quality specifications, by FCI and State agencies, at centres opened by or with the State government.' },
    { id: 'dfpd', label: 'Department of Food and Public Distribution', url: 'https://dfpd.gov.in/', checkedOn: CHECKED, covers: 'The central department for food procurement and distribution. Its pages load by script; only its title and toll-free number 1967 could be read.' },
    { id: 'cacp', label: 'Commission for Agricultural Costs and Prices', url: 'https://cacp.da.gov.in/', checkedOn: CHECKED, covers: 'Publishes price policy reports and crop-wise and year-wise minimum support prices.' },
    { id: 'cpgrams', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'The Government\'s portal for public grievances to ministries, departments and their organisations.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'Find the season\'s orders', what: 'Find the procurement window, the support price and the quality specification for your crop and season, with their order numbers and dates.', who: 'State food department, the procuring agency, or the Commission\'s price list', sources: ['fci', 'cacp', 'dfpd'] },
    { title: 'Keep a slip for every stage', what: 'Token, weighment, quality test, purchase or rejection, and payment. Note which values you were only told.', who: 'Procurement centre', sources: ['fci'] },
    { title: 'Raise a dispute in writing', what: 'Ask at the centre for the reason, a re-weighment or a re-test, then the agency\'s district office.', who: 'Procuring agency', sources: ['fci'] },
    { title: 'If it is not settled', what: 'File a grievance on CPGRAMS for a central body, or ask the District Legal Services Authority for help.', who: 'CPGRAMS or DLSA', sources: ['cpgrams', 'nalsa'] },
  ],
  checklists: [
    { id: 'dispute', title: 'Factual evidence for a weight or quality dispute', note: 'Facts only: dates, figures and documents. No names.', items: ['Token slip and arrival date', 'Centre weighment slip, and your own weighing with where it was done', 'Quality test slip with each measured value', 'Purchase or rejection receipt with the reason written', 'Photos of the lot with the date', 'The order or notice with the quality limits and window you compared with', 'Your written request for a re-weighment or re-test, with its date'] },
  ],
  glossary: [
    { term: 'Minimum support price (MSP)', also: 'न्यूनतम समर्थन मूल्य', meaning: 'The price at which government agencies buy notified crops that meet the quality specification.' },
    { term: 'Token', also: 'टोकन', meaning: 'The number given to your lot at the centre; every slip should carry it.' },
    { term: 'Quality specification', also: 'गुणवत्ता मानक', meaning: 'Published limits for things like moisture or damaged grains, for a crop and season.' },
    { term: 'Quintal', also: 'क्विंटल', meaning: '100 kg.' },
    { term: 'Re-weighment or re-test', meaning: 'Weighing or testing the lot again, on request.' },
  ],
  recordTypes: [
    {
      id: 'window',
      label: 'Procurement window and price',
      plural: 'procurement windows and prices',
      description: 'From the published order for the crop and season.',
      provenance: ['order', 'portal', 'own'],
      dates: [{ field: 'opensOn', label: 'Procurement opens' }, { field: 'closesOn', label: 'Procurement closes' }],
      summary: (r) => `${val(r, 'crop') || '?'}, ${val(r, 'season') || '?'}`,
      fields: [
        { id: 'crop', label: 'Crop', kind: 'text', required: true, maxLength: 60 },
        { id: 'season', label: 'Season as written (for example KMS 2026-27)', kind: 'text', required: true, maxLength: 40 },
        { id: 'area', label: 'State or area', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'opensOn', label: 'Opens on', kind: 'date', states: ['unknown'] },
        { id: 'closesOn', label: 'Closes on', kind: 'date', states: ['unknown'] },
        { id: 'pricePerQuintal', label: 'Price per quintal, including any bonus in the order', kind: 'money', states: ['unknown'] },
        { id: 'citation', label: 'Order number', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'whereRead', label: 'Where you read it', kind: 'select', states: ['unknown'], options: [
          { id: 'order', label: 'The order itself' },
          { id: 'portal', label: 'Official procurement portal' },
          { id: 'notice', label: 'Notice at the centre' },
          { id: 'unofficial', label: 'News or someone\'s word' },
        ] },
        { id: 'lastChecked', label: 'Last checked on', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'spec',
      label: 'Quality limit',
      plural: 'quality limits',
      description: 'One published limit, for example moisture up to a percentage. A revised limit is a new entry with its own start date.',
      provenance: ['order', 'portal', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'Quality limit in force' }],
      compare: true,
      compareNote: 'Shows how two versions of a limit differ.',
      summary: (r) => `${val(r, 'parameter') || '?'} for ${val(r, 'crop') || '?'}`,
      fields: [
        { id: 'crop', label: 'Crop', kind: 'text', required: true, maxLength: 60 },
        { id: 'season', label: 'Season as written', kind: 'text', required: true, maxLength: 40 },
        { id: 'parameter', label: 'What is measured (for example moisture)', kind: 'text', required: true, maxLength: 80 },
        { id: 'maxValue', label: 'Upper limit', kind: 'number', min: 0 },
        { id: 'unit', label: 'Unit', kind: 'select', options: Object.entries(SPEC_UNIT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'effectiveFrom', label: 'In force from', kind: 'date', states: ['unknown'] },
        { id: 'citation', label: 'Order number', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'whereRead', label: 'Where you read it', kind: 'select', states: ['unknown'], options: [
          { id: 'order', label: 'The order itself' },
          { id: 'portal', label: 'Official procurement portal' },
          { id: 'notice', label: 'Notice at the centre' },
          { id: 'unofficial', label: 'News or someone\'s word' },
        ] },
        { id: 'lastChecked', label: 'Last checked on', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'lot',
      label: 'Lot and token',
      plural: 'lots and tokens',
      description: 'One delivery to the centre, by its token number.',
      provenance: ['slip', 'portal', 'own', 'verbal'],
      dates: [{ field: 'tokenOn', label: 'Token issued' }, { field: 'arrivedOn', label: 'Arrived at the centre' }],
      summary: (r) => `Token ${val(r, 'token') || '?'}: ${val(r, 'crop') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'crop', label: 'Crop', kind: 'text', required: true, maxLength: 60 },
        { id: 'season', label: 'Season as written', kind: 'text', required: true, maxLength: 40 },
        { id: 'centre', label: 'Centre name or code as on the token', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'agency', label: 'Procuring agency on the token or receipt', kind: 'select', states: ['unknown'], options: Object.entries(AGENCY_LABEL).map(([id, label]) => ({ id, label: label[0].toUpperCase() + label.slice(1) })) },
        { id: 'tokenOn', label: 'Token issued on', kind: 'date', states: ['unknown'] },
        { id: 'arrivedOn', label: 'Arrived on', kind: 'date', states: ['unknown'] },
        { id: 'offered', label: 'Quantity brought', kind: 'number', min: 0, states: ['unknown'] },
        { id: 'offeredUnit', label: 'Unit of the quantity brought', kind: 'select', states: ['unknown'], options: Object.entries(UNIT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'bagKg', label: 'Weight of one bag in kg (for bags)', kind: 'number', min: 0, states: ['na', 'unknown'] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'weighment',
      label: 'Weighment',
      plural: 'weighments',
      provenance: ['slip', 'portal', 'own', 'verbal'],
      dates: [{ field: 'on', label: 'Weighed' }],
      summary: (r) => `Weighment for token ${val(r, 'token') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'by', label: 'Weighed by', kind: 'select', options: [{ id: 'centre', label: 'The centre' }, { id: 'own', label: 'You, elsewhere' }] },
        { id: 'net', label: 'Net weight', kind: 'number', min: 0, states: ['unknown', 'unreadable'] },
        { id: 'unit', label: 'Unit', kind: 'select', states: ['unknown'], options: Object.entries(UNIT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'bagKg', label: 'Weight of one bag in kg (for bags)', kind: 'number', min: 0, states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'qualityTest',
      label: 'Quality test',
      plural: 'quality tests',
      provenance: ['slip', 'portal', 'own', 'verbal'],
      dates: [{ field: 'on', label: 'Quality tested' }],
      summary: (r) => `${val(r, 'parameter') || 'Test'} for token ${val(r, 'token') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'parameter', label: 'What was measured (same words as the limit)', kind: 'text', required: true, maxLength: 80 },
        { id: 'value', label: 'Measured value', kind: 'number', min: 0, states: ['unknown', 'unreadable'] },
        { id: 'result', label: 'Result recorded', kind: 'select', states: ['unknown'], options: [{ id: 'accepted', label: 'Accepted' }, { id: 'rejected', label: 'Rejected' }, { id: 'pending', label: 'Pending' }] },
      ],
    },
    {
      id: 'purchase',
      label: 'Purchase or rejection record',
      plural: 'purchase or rejection records',
      provenance: ['slip', 'portal', 'verbal'],
      dates: [{ field: 'on', label: 'Purchase or rejection' }],
      summary: (r) => `Purchase record for token ${val(r, 'token') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'accepted', label: 'Quantity bought', kind: 'number', min: 0, states: ['unknown'] },
        { id: 'rejected', label: 'Quantity not bought', kind: 'number', min: 0, states: ['unknown'] },
        { id: 'unit', label: 'Unit', kind: 'select', states: ['unknown'], options: Object.entries(UNIT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'bagKg', label: 'Weight of one bag in kg (for bags)', kind: 'number', min: 0, states: ['na', 'unknown'] },
        { id: 'reason', label: 'Reason written for any quantity not bought', kind: 'text', maxLength: 200, states: ['unknown', 'na', 'blank'] },
        { id: 'receipt', label: 'Receipt number', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
      ],
    },
    {
      id: 'payment',
      label: 'Payment',
      plural: 'payments',
      provenance: ['slip', 'portal', 'verbal'],
      dates: [{ field: 'on', label: 'Payment received' }],
      summary: (r) => `Payment for token ${val(r, 'token') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'on', label: 'Received on', kind: 'date', states: ['unknown'] },
        { id: 'amount', label: 'Amount received', kind: 'money', states: ['unknown'] },
        { id: 'ref', label: 'Payment reference (not an account number)', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
      ],
    },
    {
      id: 'dispute',
      label: 'Dispute raised',
      plural: 'disputes raised',
      provenance: ['slip', 'portal', 'own'],
      dates: [{ field: 'on', label: 'Dispute raised' }],
      summary: (r) => `Dispute for token ${val(r, 'token') || '?'}`,
      fields: [
        { id: 'token', label: 'Token number', kind: 'ref', required: true, maxLength: 40 },
        { id: 'on', label: 'Raised on', kind: 'date', states: ['unknown'] },
        { id: 'about', label: 'About', kind: 'select', options: [{ id: 'weight', label: 'Weight' }, { id: 'quality', label: 'Quality result' }, { id: 'rejection', label: 'Rejection' }, { id: 'payment', label: 'Payment' }, { id: 'delay', label: 'Delay' }] },
        { id: 'withRole', label: 'Raised with (role or office, not a name)', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'ref', label: 'Reference number', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
        { id: 'status', label: 'Status', kind: 'select', states: ['unknown'], options: [{ id: 'open', label: 'Open' }, { id: 'answered', label: 'Answered' }] },
      ],
    },
  ],
  analyse: analyseProcurement,
  example: {
    title: 'an invented paddy lot with a weight difference, a partial purchase and a short payment',
    today: '2026-12-11',
    records: [
      { type: 'window', provenance: 'order', values: { crop: 'Paddy', season: 'KMS 2026-27', area: 'Example State', opensOn: '2026-10-01', closesOn: '2026-12-31', pricePerQuintal: '2,400.00', citation: 'EX-FOOD-11/2026', whereRead: 'order', lastChecked: '2026-11-15' } },
      { type: 'spec', provenance: 'order', values: { crop: 'Paddy', season: 'KMS 2026-27', parameter: 'Moisture', maxValue: '17', unit: 'percent', effectiveFrom: '2026-10-01', citation: 'EX-QC-3/2026', whereRead: 'order', lastChecked: '2026-11-15' } },
      { type: 'lot', provenance: 'slip', values: { token: 'EX-T-0457', crop: 'Paddy', season: 'KMS 2026-27', centre: 'Example purchase centre', agency: 'state', tokenOn: '2026-11-02', arrivedOn: '2026-11-04', offered: '80', offeredUnit: 'bags', bagKg: '50' } },
      { type: 'weighment', provenance: 'slip', values: { token: 'EX-T-0457', on: '2026-11-05', by: 'centre', net: '39.2', unit: 'quintal', bagKg: { state: 'na' } } },
      { type: 'weighment', provenance: 'own', values: { token: 'EX-T-0457', on: '2026-11-03', by: 'own', net: '3,985', unit: 'kg', bagKg: { state: 'na' } } },
      { type: 'qualityTest', provenance: 'verbal', values: { token: 'EX-T-0457', on: '2026-11-05', parameter: 'Moisture', value: '16.5', result: 'rejected' } },
      { type: 'purchase', provenance: 'slip', values: { token: 'EX-T-0457', on: '2026-11-06', accepted: '30', rejected: '9.2', unit: 'quintal', bagKg: { state: 'na' }, reason: { state: 'blank' }, receipt: 'EX-R-2210' } },
      { type: 'payment', provenance: 'portal', values: { token: 'EX-T-0457', on: '2026-11-20', amount: '70,000.00', ref: 'EX-PAY-88' } },
    ],
  },
};
