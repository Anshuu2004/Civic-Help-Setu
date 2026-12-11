// Election candidate affidavit field explainer and public disclosure comparison workspace (#3182).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Everything in an affidavit is self-declared. The workspace shows arithmetic only and draws no
// conclusion about any candidate.
import { daysBetween, formatMoney, formatNumber, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';

export const GROUPS = {
  movable: { label: 'Movable assets', parts: ['movableSelf', 'movableSpouse', 'movableDependants'], printed: 'movableTotal' },
  immovable: { label: 'Immovable assets', parts: ['immovableSelf', 'immovableSpouse', 'immovableDependants'], printed: 'immovableTotal' },
};
const PART_LABEL = { movableSelf: 'candidate', movableSpouse: 'spouse', movableDependants: 'dependants', immovableSelf: 'candidate', immovableSpouse: 'spouse', immovableDependants: 'dependants' };
const STATE_WORD = { blank: 'left blank', unreadable: 'unreadable', unknown: 'not entered' };

export const nameKey = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

/**
 * Add the self, spouse and dependants columns of one group. A column marked not applicable counts
 * as ₹0.00; a blank, unreadable or unknown column stops the sum, because a blank is not the same as nil.
 * Returns { paise, lines, missing }.
 */
export function groupSum(r, groupId) {
  const g = GROUPS[groupId];
  const lines = [];
  const missing = [];
  let sum = 0;
  for (const p of g.parts) {
    const st = stateOf(r, p);
    if (st === 'value') {
      sum += val(r, p);
      lines.push(`${PART_LABEL[p]}: ${formatMoney(val(r, p))}`);
    } else if (st === 'na') {
      lines.push(`${PART_LABEL[p]}: not applicable, counted as ₹0.00`);
    } else {
      missing.push(`${PART_LABEL[p]} (${STATE_WORD[st] || st})`);
    }
  }
  if (!missing.length) lines.push(`Sum = ${formatMoney(sum)}`);
  return { paise: missing.length ? null : sum, lines, missing };
}

/** The total for a group: the sum of the columns, or the printed total when the columns cannot be added. */
export function groupTotal(r, groupId) {
  const s = groupSum(r, groupId);
  if (s.paise !== null) return s.paise;
  return val(r, GROUPS[groupId].printed);
}

function label(r) {
  return `the affidavit of ${val(r, 'candidateKey')} dated ${val(r, 'filedOn') || '(date not known)'}`;
}

function totalsFindings(r) {
  const out = [];
  for (const [gid, g] of Object.entries(GROUPS)) {
    const s = groupSum(r, gid);
    const printed = val(r, g.printed);
    if (s.paise === null) {
      out.push({ id: `${r.id}-${gid}`, level: 'gap', recordIds: [r.id], text: `${g.label} in ${label(r)} cannot be added up because these columns are not values: ${s.missing.join(', ')}. A blank column is not read as nil.`, calculation: s.lines });
      continue;
    }
    if (printed === null) {
      out.push({ id: `${r.id}-${gid}`, level: 'note', recordIds: [r.id], text: `${g.label} in ${label(r)} add up to ${formatMoney(s.paise)}, as declared.`, calculation: s.lines });
      continue;
    }
    const diff = s.paise - printed;
    out.push({
      id: `${r.id}-${gid}`,
      level: diff === 0 ? 'note' : 'check',
      recordIds: [r.id],
      text: diff === 0
        ? `${g.label} in ${label(r)} add up to the total printed.`
        : `${g.label} you entered from ${label(r)} do not add up to the total printed. This is often a reading or typing slip, especially from a scanned page; re-check the figures against the page${val(r, 'pages') ? ` (${val(r, 'pages')})` : ''}.`,
      calculation: [...s.lines, `Total printed = ${formatMoney(printed)}`, `Difference = ${formatMoney(diff)}`],
    });
  }
  return out;
}

/** The affidavit used for each candidate key and election: the latest dated one. */
export function latestPerElection(affs) {
  const groups = new Map();
  for (const a of affs) {
    const k = `${nameKey(val(a, 'candidateKey'))}|${nameKey(val(a, 'election'))}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const used = [];
  const superseded = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => ((val(a, 'filedOn') || '') < (val(b, 'filedOn') || '') ? -1 : (val(a, 'filedOn') || '') > (val(b, 'filedOn') || '') ? 1 : a.id.localeCompare(b.id, 'en', { numeric: true })));
    used.push(sorted[sorted.length - 1]);
    if (sorted.length > 1) superseded.push({ kept: sorted[sorted.length - 1], older: sorted.slice(0, -1) });
  }
  return { used, superseded };
}

const COMPARE = [
  ['movable', 'Movable assets (all columns)', 'money'],
  ['immovable', 'Immovable assets (all columns)', 'money'],
  ['liabilities', 'Liabilities (total as printed)', 'money'],
  ['income', 'Income in the last return shown (candidate)', 'money'],
  ['pendingCases', 'Pending cases declared (count)', 'count'],
];

function figure(r, key) {
  if (GROUPS[key]) return groupTotal(r, key);
  const field = { liabilities: 'liabilitiesTotal', income: 'incomeSelf', pendingCases: 'pendingCases' }[key];
  return val(r, field);
}
function fieldOf(key) {
  return { liabilities: 'liabilitiesTotal', income: 'incomeSelf', pendingCases: 'pendingCases' }[key];
}

/** Year-to-year comparison of two affidavits of the same candidate key: arithmetic lines only. */
export function compareAffidavits(earlier, later) {
  const lines = [];
  const missing = [];
  for (const [key, name, kind] of COMPARE) {
    const a = figure(earlier, key);
    const b = figure(later, key);
    if (a === null || b === null) {
      const f = fieldOf(key);
      const why = f ? [stateOf(earlier, f), stateOf(later, f)].filter((s) => s !== 'value').map((s) => STATE_WORD[s] || 'not applicable').join(' / ') : 'not all columns are values';
      missing.push(`${name}: ${why}`);
      continue;
    }
    lines.push(kind === 'money' ? `${name}: ${formatMoney(b)} - ${formatMoney(a)} = ${formatMoney(b - a)}` : `${name}: ${formatNumber(b)} - ${formatNumber(a)} = ${formatNumber(b - a)}`);
  }
  return { lines, missing };
}

function comparisonFindings(used) {
  const out = [];
  const byKey = new Map();
  for (const a of used) {
    const k = nameKey(val(a, 'candidateKey'));
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(a);
  }
  for (const list of byKey.values()) {
    const sorted = [...list].filter((a) => val(a, 'filedOn')).sort((a, b) => (val(a, 'filedOn') < val(b, 'filedOn') ? -1 : 1));
    for (let i = 1; i < sorted.length; i += 1) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const { lines, missing } = compareAffidavits(a, b);
      const unofficial = [a, b].some((x) => x.provenance === 'copy');
      out.push({
        id: `${a.id}-${b.id}-compare`,
        level: missing.length ? 'gap' : 'note',
        recordIds: [a.id, b.id],
        text: `Declared figures of ${val(b, 'candidateKey')}: ${val(a, 'election') || 'earlier election'} (${val(a, 'filedOn')}) and ${val(b, 'election') || 'later election'} (${val(b, 'filedOn')}). These are differences between two self-declared statements. Values change for many ordinary reasons, such as valuation dates, market prices, loans, gifts or how the form was filled, and the workspace draws no conclusion from them.${missing.length ? ` Not compared: ${missing.join('; ')}.` : ''}${unofficial ? ' One of the two is not from an official source; compare it with the official copy first.' : ''}`,
        calculation: [...lines, `Days between the two affidavits = ${daysBetween(val(a, 'filedOn'), val(b, 'filedOn'))}`],
      });
    }
    const nameSet = new Set(list.map((a) => nameKey(val(a, 'nameAsPrinted'))).filter(Boolean));
    if (nameSet.size > 1) out.push({ id: `${list[0].id}-names`, level: 'check', recordIds: list.map((a) => a.id), text: `The affidavits under the key ${val(list[0], 'candidateKey')} print the name in ${nameSet.size} different ways. Confirm from the official records that they are of the same person before comparing them.` });
  }
  return out;
}

function collisionFindings(affs) {
  const out = [];
  const byName = new Map();
  for (const a of affs) {
    const n = nameKey(val(a, 'nameAsPrinted'));
    if (!n) continue;
    if (!byName.has(n)) byName.set(n, new Map());
    byName.get(n).set(nameKey(val(a, 'candidateKey')), a);
  }
  for (const keys of byName.values()) {
    if (keys.size < 2) continue;
    const list = [...keys.values()];
    out.push({ id: `${list[0].id}-samename`, level: 'note', recordIds: list.map((a) => a.id), text: `${keys.size} candidate keys share the printed name "${val(list[0], 'nameAsPrinted')}". They are kept apart: a shared name does not show that two affidavits are of the same person.` });
  }
  return out;
}

export function analyseAffidavits(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const affs = records.filter((r) => r.type === 'affidavit');
  const { used, superseded } = latestPerElection(affs);
  const out = [];
  for (const a of affs) {
    out.push(...totalsFindings(a));
    if (a.provenance === 'copy') out.push({ id: `${a.id}-source`, level: 'note', recordIds: [a.id], text: `${label(a).replace(/^./, (c) => c.toUpperCase())} is a copy from someone else. Compare it with the affidavit on the Election Commission's portal or the Chief Electoral Officer's website before relying on it.` });
  }
  for (const s of superseded) {
    out.push({ id: `${s.kept.id}-revised`, level: 'note', recordIds: [s.kept.id, ...s.older.map((o) => o.id)], text: `There is more than one affidavit of ${val(s.kept, 'candidateKey')} for ${val(s.kept, 'election') || 'the same election'}. The latest dated one (${val(s.kept, 'filedOn') || 'date not known'}) is used in comparisons; keep the others.` });
  }
  out.push(...comparisonFindings(used), ...collisionFindings(affs));
  for (const m of records.filter((r) => r.type === 'mismatch' && val(r, 'sentOn'))) {
    const sent = val(m, 'sentOn');
    const reply = val(m, 'replyOn');
    out.push({ id: `${m.id}-reply`, level: 'note', recordIds: [m.id], text: reply ? `A reply to the mismatch report sent on ${sent} came after ${daysBetween(sent, reply)} days.` : `No reply is recorded to the mismatch report sent on ${sent}: ${daysBetween(sent, today)} days so far.`, calculation: [reply ? `${reply} - ${sent} = ${daysBetween(sent, reply)} days` : `${today} - ${sent} = ${daysBetween(sent, today)} days`] });
  }
  return out;
}

const money = (id, lbl, help) => ({ id, label: lbl, kind: 'money', help, states: ['blank', 'na', 'unreadable', 'unknown'] });

export default {
  slug: 'candidate-affidavit-comparison',
  issue: 3182,
  title: 'Election candidate affidavit: field explainer and comparison',
  summary: 'Enter figures from publicly released candidate affidavits with their page citations, keep declared, blank, not applicable and unreadable values apart, add up the columns, and compare successive affidavits of the same candidate as plain arithmetic, without any conclusion about anyone.',
  jurisdiction: 'India. Candidates file affidavits with their nomination papers under the Representation of the People Act, 1951 and the Conduct of Elections Rules, 1961, in the form the Election Commission of India prescribes. Form versions and column layouts change over time and were not checked field by field.',
  reviewNote: 'A qualified person has not reviewed this workspace. Everything in an affidavit is self-declared by the candidate; this workspace does not verify it, does not judge any candidate, and is not a source for any claim about a candidate.',
  intro: [
    'Use only affidavits released on the Election Commission\'s affidavit portal or a Chief Electoral Officer\'s website, or a copy someone gave you that you mark as such. Copy each figure exactly as printed and note the page.',
    'A blank column is entered as "left blank", not as nil. Enter nil (or zero) only where the affidavit writes nil or zero.',
  ],
  persistence: 'device',
  findingsNote: 'Arithmetic on the figures you entered from self-declared statements. A difference or a change is not a finding about any candidate.',
  provenance: [
    { id: 'eci', label: 'Election Commission of India affidavit portal' },
    { id: 'ceo', label: 'Chief Electoral Officer or Returning Officer copy' },
    { id: 'copy', label: 'Copy from someone else, not yet checked against an official copy' },
    { id: 'own', label: 'Your own note' },
  ],
  sections: [
    { id: 'reading', title: 'How to read an affidavit here', paragraphs: ['Each figure is what the candidate declared on the date of the affidavit. Nothing here is a finding of fact about the candidate.'], items: [
      'Declared: a figure or nil written in the affidavit.',
      'Left blank: the column has nothing written in it. It is not read as nil.',
      'Not applicable: the affidavit says the column does not apply, for example where there is no spouse.',
      'Unreadable: the scan or copy cannot be read. Check the official copy.',
    ] },
  ],
  sources: [
    { id: 'portal', label: 'Election Commission of India: candidate affidavit portal', url: 'https://affidavit.eci.gov.in/', checkedOn: CHECKED, covers: 'Official portal where the Election Commission publishes candidates\' affidavits, listed by election, State, constituency and status.' },
    { id: 'eci', label: 'Election Commission of India', url: 'https://www.eci.gov.in/', checkedOn: CHECKED, covers: 'Official website of the Election Commission of India, with its instructions, forms and contacts for Chief Electoral Officers.' },
    { id: 'code', label: 'India Code: the Representation of the People Act, 1951', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including the Representation of the People Act, 1951 under which candidates file nomination papers.' },
  ],
  steps: [
    { title: 'Find the official affidavit', what: 'Open the affidavit portal, choose the election, State and constituency, and download the candidate\'s affidavit. Note the election name exactly as listed.', sources: ['portal'] },
    { title: 'Copy figures with page numbers', what: 'Enter each figure as printed and the pages you took it from. Mark blank, not applicable and unreadable columns as such.', sources: ['portal'] },
    { title: 'Check copies from elsewhere', what: 'Compare any copy you were given with the official one before using it, and mark it as a copy until then.', sources: ['portal', 'eci'] },
    { title: 'Report a document mismatch', what: 'If the portal copy has missing or unreadable pages, or a summary on a page differs from the scanned affidavit, write to the Chief Electoral Officer of the State or the Returning Officer through the official contacts, describing only the document problem.', who: 'Chief Electoral Officer or Returning Officer', sources: ['eci'] },
    { title: 'Know where affidavits come from', what: 'Affidavits are filed with nomination papers under the Representation of the People Act, 1951 and the Conduct of Elections Rules, 1961.', sources: ['code'] },
  ],
  checklists: [
    { id: 'papers', title: 'Keep with your notes', items: ['The affidavit file name and the election, State and constituency as listed on the portal', 'The page numbers you took each figure from', 'Any revised or additional affidavit for the same election', 'Your mismatch reports and replies'] },
    { id: 'neutral', title: 'Before you share the packet', items: ['It shows only declared figures and arithmetic', 'It says plainly that the figures are self-declared', 'It makes no statement about any candidate\'s conduct'] },
  ],
  glossary: [
    { term: 'Affidavit (Form 26)', also: 'शपथ पत्र', meaning: 'The sworn statement a candidate files with the nomination papers, declaring assets, liabilities, education and cases.' },
    { term: 'Movable assets', also: 'चल संपत्ति', meaning: 'Cash, deposits, investments, vehicles, jewellery and similar, as declared.' },
    { term: 'Immovable assets', also: 'अचल संपत्ति', meaning: 'Land and buildings, at the value the candidate declared.' },
    { term: 'Liabilities', also: 'देनदारियाँ', meaning: 'Loans and dues the candidate declared as owed.' },
    { term: 'Dependants', also: 'आश्रित', meaning: 'Family members who depend on the candidate, as the form defines them.' },
    { term: 'Self-declared', also: 'स्व-घोषित', meaning: 'Stated by the candidate. Publishing an affidavit does not mean anyone has checked it.' },
    { term: 'Returning Officer', also: 'निर्वाचन अधिकारी', meaning: 'The officer who receives nominations for a constituency.' },
  ],
  recordTypes: [
    {
      id: 'affidavit',
      label: 'Affidavit',
      plural: 'affidavits',
      description: 'One entry per affidavit. A revised affidavit for the same election is a new entry.',
      provenance: ['eci', 'ceo', 'copy'],
      compare: true,
      compareNote: 'Field by field differences between two self-declared statements, as arithmetic only. A difference is not a finding about the candidate.',
      dates: [{ field: 'filedOn', label: 'Affidavit dated' }],
      summary: (r) => `${val(r, 'candidateKey') || 'Candidate'}: ${val(r, 'election') || 'election not known'}`,
      fields: [
        { id: 'candidateKey', label: 'Candidate key you choose', kind: 'text', required: true, maxLength: 40, help: 'Such as "Candidate 1". Use the same key only after confirming two affidavits are of the same person.' },
        { id: 'nameAsPrinted', label: 'Candidate name as printed', kind: 'text', maxLength: 120, states: ['unknown', 'unreadable'] },
        { id: 'election', label: 'Election as listed', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'constituency', label: 'Constituency as listed', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'party', label: 'Party, or independent, as printed', kind: 'text', maxLength: 120, states: ['unknown', 'blank'] },
        { id: 'filedOn', label: 'Date of the affidavit', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'version', label: 'Version', kind: 'select', states: ['unknown'], options: [{ id: 'original', label: 'Original' }, { id: 'revised', label: 'Revised or additional' }] },
        { id: 'document', label: 'Document title or file name', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'pages', label: 'Pages the figures come from', kind: 'text', maxLength: 60, help: 'For example "pages 8-12".', states: ['unknown'] },
        money('movableSelf', 'Movable assets: candidate'),
        money('movableSpouse', 'Movable assets: spouse'),
        money('movableDependants', 'Movable assets: dependants, all together'),
        money('movableTotal', 'Movable assets: total printed', 'Only if the affidavit prints a total.'),
        money('immovableSelf', 'Immovable assets: candidate (value declared)'),
        money('immovableSpouse', 'Immovable assets: spouse (value declared)'),
        money('immovableDependants', 'Immovable assets: dependants, all together (value declared)'),
        money('immovableTotal', 'Immovable assets: total printed', 'Only if the affidavit prints a total.'),
        money('liabilitiesTotal', 'Liabilities: total as printed'),
        money('incomeSelf', 'Income in the last income tax return shown: candidate'),
        { id: 'pendingCases', label: 'Pending cases declared, as a count', kind: 'number', min: 0, max: 999, states: ['blank', 'na', 'unreadable', 'unknown'] },
        { id: 'education', label: 'Educational qualification as printed', kind: 'text', maxLength: 200, states: ['blank', 'unreadable', 'unknown'] },
      ],
    },
    {
      id: 'mismatch',
      label: 'Document mismatch report',
      plural: 'document mismatch reports',
      description: 'A neutral report about the document itself, such as missing pages or a summary that differs from the scan.',
      provenance: ['own'],
      dates: [{ field: 'sentOn', label: 'Mismatch reported' }],
      summary: (r) => `Mismatch report about ${val(r, 'candidateKey') || 'an affidavit'}`,
      fields: [
        { id: 'candidateKey', label: 'Candidate key', kind: 'text', required: true, maxLength: 40 },
        { id: 'what', label: 'What the mismatch is', kind: 'select', states: ['unknown'], options: [
          { id: 'summary', label: 'A summary differs from the scanned affidavit' },
          { id: 'pages', label: 'Pages missing or unreadable' },
          { id: 'reading', label: 'A figure may have been misread from a scan' },
          { id: 'other', label: 'Something else' },
        ] },
        { id: 'detail', label: 'The document problem, in neutral words', kind: 'longtext', states: ['unknown'] },
        { id: 'sentTo', label: 'Sent to', kind: 'select', states: ['unknown', 'na'], options: [
          { id: 'ro', label: 'Returning Officer' },
          { id: 'ceo', label: 'Chief Electoral Officer' },
          { id: 'eci', label: 'Election Commission of India' },
        ] },
        { id: 'sentOn', label: 'Sent on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'ref', label: 'Reference number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'replyOn', label: 'Reply received on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseAffidavits,
  example: {
    title: 'invented affidavits of two candidates who share a printed name',
    today: '2026-12-11',
    records: [
      { type: 'affidavit', provenance: 'eci', values: { candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', election: 'Assembly general election 2021', constituency: 'Example North', party: 'Independent', filedOn: '2021-03-15', version: 'original', document: 'example-affidavit-2021.pdf', pages: 'pages 6-11', movableSelf: '450000', movableSpouse: '120000', movableDependants: { state: 'na' }, movableTotal: '570000', immovableSelf: '1500000', immovableSpouse: { state: 'na' }, immovableDependants: { state: 'na' }, immovableTotal: '1500000', liabilitiesTotal: '200000', incomeSelf: '360000', pendingCases: '0', education: 'Graduate' } },
      { type: 'affidavit', provenance: 'eci', values: { candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', election: 'Assembly general election 2026', constituency: 'Example North', party: 'Independent', filedOn: '2026-03-20', version: 'original', document: 'example-affidavit-2026.pdf', pages: 'pages 6-12', movableSelf: '520000', movableSpouse: '150000', movableDependants: '25000', movableTotal: '705000', immovableSelf: '1800000', immovableSpouse: { state: 'na' }, immovableDependants: { state: 'na' }, immovableTotal: '1800000', liabilitiesTotal: { state: 'blank' }, incomeSelf: '410000', pendingCases: '0', education: 'Graduate' } },
      { type: 'affidavit', provenance: 'copy', values: { candidateKey: 'Candidate 2', nameAsPrinted: 'Example Candidate A', election: 'Assembly general election 2026', constituency: 'Example South', party: 'Example Party', filedOn: '2026-03-22', version: 'original', document: 'forwarded copy', pages: 'pages 5-9', movableSelf: '300000', movableSpouse: { state: 'unreadable' }, movableDependants: { state: 'na' }, movableTotal: { state: 'blank' }, immovableSelf: { state: 'blank' }, immovableSpouse: { state: 'na' }, immovableDependants: { state: 'na' }, immovableTotal: { state: 'blank' }, liabilitiesTotal: '0', incomeSelf: '240000', pendingCases: '0', education: { state: 'unreadable' } } },
      { type: 'mismatch', provenance: 'own', values: { candidateKey: 'Candidate 2', what: 'pages', detail: 'Page 7 of the copy is cut off at the bottom.', sentTo: { state: 'na' }, sentOn: { state: 'na' }, ref: { state: 'na' }, replyOn: { state: 'na' } } },
    ],
  },
};
