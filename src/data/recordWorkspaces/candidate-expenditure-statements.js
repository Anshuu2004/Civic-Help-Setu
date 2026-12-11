// Election candidate expenditure statement and constituency disclosure explorer (#3183).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Categories are kept exactly as printed; the person's own mapping is shown next to them,
// never in their place. The workspace draws no conclusion about any candidate or party.
import { daysBetween, formatMoney, formatNumber, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Online records older than this are shown as worth re-checking (the workspace's own choice). */
export const FRESH_DAYS = 180;

export const MAPPED = {
  meetings: 'Public meetings and rallies',
  material: 'Campaign material',
  media: 'Media and advertisements',
  vehicles: 'Vehicles',
  workers: 'Campaign workers and agents',
  other: 'Other',
  notMapped: 'Not mapped yet',
};
const STATUS_LABEL = { filed: 'filed', revised: 'revised', unavailable: 'not available', unverified: 'unverified copy' };
const STATE_WORD = { blank: 'left blank', unreadable: 'unreadable', unknown: 'not entered' };

export const key = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

function byFiled(a, b) {
  const x = val(a, 'filedOn') || '';
  const y = val(b, 'filedOn') || '';
  if (x === y) return a.id.localeCompare(b.id, 'en', { numeric: true });
  return x < y ? -1 : 1;
}

function name(s) {
  return `the ${STATUS_LABEL[val(s, 'status')] || ''} statement of ${val(s, 'candidateKey')}${val(s, 'version') ? ` (${val(s, 'version')})` : ''}`.replace('the  ', 'the ');
}

/** Category lines that belong to a statement: same candidate key and version. */
export function linesOf(statement, lines) {
  return lines.filter((l) => key(val(l, 'candidateKey')) === key(val(statement, 'candidateKey')) && key(val(l, 'version')) === key(val(statement, 'version')));
}

/**
 * Add a statement's category lines. Not applicable counts as nil; a blank, unreadable or unknown amount stops the sum.
 * Returns { paise, lines, missing }.
 */
export function sumLines(lines) {
  const out = [];
  const missing = [];
  let sum = 0;
  for (const l of lines) {
    const st = stateOf(l, 'amount');
    const printed = val(l, 'printedCategory');
    if (st === 'value') {
      sum += val(l, 'amount');
      out.push(`"${printed}" (${MAPPED[val(l, 'mappedTo')] || 'not mapped'}): ${formatMoney(val(l, 'amount'))}`);
    } else if (st === 'na') {
      out.push(`"${printed}": not applicable, counted as ₹0.00`);
    } else {
      missing.push(`"${printed}" (${STATE_WORD[st] || st})`);
    }
  }
  if (!missing.length) out.push(`Sum of the lines = ${formatMoney(sum)}`);
  return { paise: missing.length ? null : sum, lines: out, missing };
}

/** Totals by the person's own mapping, each listing the printed category names it gathers. */
export function mappedTotals(lines) {
  const groups = new Map();
  for (const l of lines) {
    if (val(l, 'amount') === null) continue;
    const m = val(l, 'mappedTo') || 'notMapped';
    if (!groups.has(m)) groups.set(m, { paise: 0, printed: [] });
    const g = groups.get(m);
    g.paise += val(l, 'amount');
    g.printed.push(val(l, 'printedCategory'));
  }
  return Object.keys(MAPPED).filter((m) => groups.has(m)).map((m) => ({ id: m, label: MAPPED[m], ...groups.get(m) }));
}

function statementFindings(s, lines, today) {
  const out = [];
  const mine = linesOf(s, lines);
  const status = val(s, 'status');
  if (status === 'unavailable') {
    out.push({ id: `${s.id}-unavailable`, level: 'gap', recordIds: [s.id], text: `You could not get the statement of ${val(s, 'candidateKey')}${val(s, 'election') ? ` for ${val(s, 'election')}` : ''}. That is not a finding that none was filed. Ask the District Election Officer's office for a copy.` });
    return out;
  }
  if (status === 'unverified') out.push({ id: `${s.id}-unverified`, level: 'note', recordIds: [s.id], text: `${name(s).replace(/^./, (c) => c.toUpperCase())} has not been checked against an official copy. Compare it with the copy from the District Election Officer or the Chief Electoral Officer before relying on it.` });
  const printed = val(s, 'totalPrinted');
  if (!mine.length) {
    out.push({ id: `${s.id}-lines`, level: 'gap', recordIds: [s.id], text: `No category lines are entered for ${name(s)}, so its total cannot be added up.` });
  } else {
    const sum = sumLines(mine);
    if (sum.paise === null) {
      out.push({ id: `${s.id}-lines`, level: 'gap', recordIds: [s.id, ...mine.map((l) => l.id)], text: `The lines of ${name(s)} cannot be added up because these amounts are not values: ${sum.missing.join(', ')}.`, calculation: sum.lines });
    } else if (printed === null) {
      out.push({ id: `${s.id}-lines`, level: 'note', recordIds: [s.id], text: `The lines you entered for ${name(s)} add up to ${formatMoney(sum.paise)}. No printed total is entered to compare with.`, calculation: sum.lines });
    } else {
      const diff = sum.paise - printed;
      out.push({
        id: `${s.id}-lines`,
        level: diff === 0 ? 'note' : 'check',
        recordIds: [s.id, ...mine.map((l) => l.id)],
        text: diff === 0 ? `The lines you entered for ${name(s)} add up to the printed total.` : `The lines you entered for ${name(s)} differ from the printed total by ${formatMoney(Math.abs(diff))}. A line may be missing from your entries or a figure misread; check the schedules of the statement.`,
        calculation: [...sum.lines, `Total printed = ${formatMoney(printed)}`, `Difference = ${formatMoney(diff)}`],
      });
    }
    const groups = mappedTotals(mine);
    out.push({ id: `${s.id}-mapped`, level: groups.some((g) => g.id === 'notMapped') ? 'gap' : 'note', recordIds: [s.id], text: `Totals by your own mapping for ${name(s)}. The printed category names are kept and listed; the mapping is yours, not the statement's.`, calculation: groups.map((g) => `${g.label}: ${formatMoney(g.paise)} (printed as: ${g.printed.map((p) => `"${p}"`).join(', ')})`) });
  }
  const limit = val(s, 'limit');
  const total = printed !== null ? printed : (mine.length ? sumLines(mine).paise : null);
  if (limit !== null && limit > 0 && total !== null) {
    const pct = (total / limit) * 100;
    const lines = [`${formatMoney(total)} / ${formatMoney(limit)} = ${formatNumber(pct, 1)}%`];
    out.push(total > limit
      ? { id: `${s.id}-limit`, level: 'check', recordIds: [s.id], text: `The total of ${name(s)} is above the limit you entered. Check both figures first: the limit must be the one notified for this election, and the statement's schedules show what is counted. Questions go to the District Election Officer or the expenditure observer; this workspace does not decide them.`, calculation: lines }
      : { id: `${s.id}-limit`, level: 'note', recordIds: [s.id], text: `The total of ${name(s)} is ${formatNumber(pct, 1)}% of the limit you entered.`, calculation: lines });
  }
  const filed = val(s, 'filedOn');
  const result = val(s, 'resultOn');
  if (filed && result) out.push({ id: `${s.id}-filed`, level: 'note', recordIds: [s.id], text: `${name(s).replace(/^./, (c) => c.toUpperCase())} is dated ${daysBetween(result, filed)} days after the result date you entered. The time allowed is set by law; check it with the District Election Officer.`, calculation: [`${filed} - ${result} = ${daysBetween(result, filed)} days`] });
  const seen = val(s, 'checkedOn');
  const age = seen ? daysBetween(seen, today) : null;
  if (age !== null && age > FRESH_DAYS) out.push({ id: `${s.id}-fresh`, level: 'check', recordIds: [s.id], text: `You last looked at ${name(s)} online ${age} days ago. Look again: a revised statement may have been published.`, calculation: [`${today} - ${seen} = ${age} days (re-check after ${FRESH_DAYS})`] });
  return out;
}

/** Compare the two latest available versions for each candidate key and election. */
function revisionFindings(statements, lines) {
  const out = [];
  const groups = new Map();
  for (const s of statements.filter((x) => val(x, 'status') !== 'unavailable')) {
    const k = `${key(val(s, 'candidateKey'))}|${key(val(s, 'election'))}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(byFiled);
    const a = sorted[sorted.length - 2];
    const b = sorted[sorted.length - 1];
    const ta = val(a, 'totalPrinted') ?? sumLines(linesOf(a, lines)).paise;
    const tb = val(b, 'totalPrinted') ?? sumLines(linesOf(b, lines)).paise;
    const calc = [];
    if (ta !== null && tb !== null) calc.push(`Total: ${formatMoney(tb)} - ${formatMoney(ta)} = ${formatMoney(tb - ta)}`);
    const ga = new Map(mappedTotals(linesOf(a, lines)).map((g) => [g.id, g.paise]));
    const gb = new Map(mappedTotals(linesOf(b, lines)).map((g) => [g.id, g.paise]));
    for (const m of Object.keys(MAPPED)) {
      if (!ga.has(m) && !gb.has(m)) continue;
      const x = ga.get(m) || 0;
      const y = gb.get(m) || 0;
      if (x !== y) calc.push(`${MAPPED[m]}: ${formatMoney(y)} - ${formatMoney(x)} = ${formatMoney(y - x)}`);
    }
    out.push({ id: `${b.id}-revision`, level: 'note', recordIds: sorted.map((s) => s.id), text: `There are ${sorted.length} versions of the statement of ${val(b, 'candidateKey')}${val(b, 'election') ? ` for ${val(b, 'election')}` : ''}. The latest dated one (${val(b, 'version') || val(b, 'filedOn') || b.id}) is treated as current and the earlier one is kept. Differences are shown by your own mapping.`, calculation: calc });
  }
  return out;
}

function identityFindings(statements) {
  const out = [];
  const byName = new Map();
  for (const s of statements) {
    const n = key(val(s, 'nameAsPrinted'));
    if (!n) continue;
    if (!byName.has(n)) byName.set(n, new Map());
    byName.get(n).set(key(val(s, 'candidateKey')), s);
  }
  for (const keys of byName.values()) {
    if (keys.size < 2) continue;
    const list = [...keys.values()];
    out.push({ id: `${list[0].id}-samename`, level: 'note', recordIds: list.map((s) => s.id), text: `${keys.size} candidate keys share the printed name "${val(list[0], 'nameAsPrinted')}". They are kept apart; a shared name does not show that two statements are of the same candidate.` });
  }
  const byKey = new Map();
  for (const s of statements) {
    const k = `${key(val(s, 'candidateKey'))}|${key(val(s, 'election'))}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(s);
  }
  for (const list of byKey.values()) {
    const seats = new Set(list.map((s) => key(val(s, 'constituency'))).filter(Boolean));
    if (seats.size > 1) out.push({ id: `${list[0].id}-seats`, level: 'check', recordIds: list.map((s) => s.id), text: `Statements under the key ${val(list[0], 'candidateKey')} for one election name ${seats.size} constituencies. A candidate may contest more than one seat, or two candidates may have been put under one key; confirm from the official list.` });
  }
  return out;
}

export function analyseExpenditure(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const statements = records.filter((r) => r.type === 'statement');
  const lines = records.filter((r) => r.type === 'line');
  const orphans = lines.filter((l) => !statements.some((s) => linesOf(s, [l]).length));
  const out = [];
  if (orphans.length) out.push({ id: 'line-orphans', level: 'gap', recordIds: orphans.map((l) => l.id), text: `${orphans.length} category line${orphans.length === 1 ? ' does' : 's do'} not match any statement's candidate key and version.` });
  for (const r of records.filter((x) => x.type === 'report' && val(x, 'sentOn'))) {
    const sent = val(r, 'sentOn');
    const reply = val(r, 'replyOn');
    out.push({ id: `${r.id}-reply`, level: 'note', recordIds: [r.id], text: reply ? `A reply came ${daysBetween(sent, reply)} days after the report sent on ${sent}.` : `No reply is recorded to the report sent on ${sent}: ${daysBetween(sent, today)} days so far.`, calculation: [reply ? `${reply} - ${sent} = ${daysBetween(sent, reply)} days` : `${today} - ${sent} = ${daysBetween(sent, today)} days`] });
  }
  return [
    ...statements.flatMap((s) => statementFindings(s, lines, today)),
    ...revisionFindings(statements, lines),
    ...identityFindings(statements),
    ...out,
  ];
}

const moneyStates = ['blank', 'na', 'unreadable', 'unknown'];

export default {
  slug: 'candidate-expenditure-statements',
  issue: 3183,
  title: 'Election candidate expenditure statements explorer',
  summary: 'Enter candidate or party expenditure statements by election, constituency, candidate and filing date, keep each category exactly as printed next to your own mapping, add up the lines against the printed total, compare revised versions, and keep filed, revised, unavailable and unverified records apart.',
  jurisdiction: 'India. Candidates keep and lodge accounts of election expenses under the Representation of the People Act, 1951 and the Election Commission of India\'s instructions. Formats, limits, time allowed and where statements are published differ by election and were not checked for any election.',
  reviewNote: 'A qualified person has not reviewed this workspace. It shows arithmetic on the figures you typed from the statements, keeps the printed categories unchanged, and does not decide any question about a candidate\'s or party\'s accounts; those go to the Election Commission\'s officers.',
  intro: [
    'Enter each statement you found, with where you got it and its status: filed (an official copy), revised, not available, or a copy not yet checked against an official one. Then enter each category line exactly as printed, with its page or schedule.',
    'Map each printed category to a broad group of your own if you like. The printed names are always kept and shown next to your mapping.',
  ],
  persistence: 'device',
  findingsNote: 'Arithmetic on the figures you entered. A difference is a question to check against the statement, not a finding about any candidate or party.',
  provenance: [
    { id: 'deo', label: 'District Election Officer or Chief Electoral Officer copy or website' },
    { id: 'eci', label: 'Election Commission of India website' },
    { id: 'copy', label: 'Copy from someone else, not yet checked against an official copy' },
    { id: 'own', label: 'Your own note' },
  ],
  sources: [
    { id: 'eci', label: 'Election Commission of India', url: 'https://www.eci.gov.in/', checkedOn: CHECKED, covers: 'Official website of the Election Commission of India, with its instructions on election expenditure and contacts for Chief Electoral Officers.' },
    { id: 'code', label: 'India Code: the Representation of the People Act, 1951', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including the Representation of the People Act, 1951, which provides for candidates\' accounts of election expenses.' },
  ],
  steps: [
    { title: 'Find the statement', what: 'Look for the candidate\'s expenditure statement with the District Election Officer or on the Chief Electoral Officer\'s or the Election Commission\'s website for that election. Note where you found it and the date.', who: 'District Election Officer', sources: ['eci'] },
    { title: 'Copy categories as printed', what: 'Enter each category line exactly as printed, with the page or schedule number. Mark blank, not applicable and unreadable amounts as such.', sources: ['eci'] },
    { title: 'Look for revised versions', what: 'Ask whether a revised or corrected statement was lodged later, and keep every version you get.', who: 'District Election Officer', sources: ['eci'] },
    { title: 'Ask the competent officer', what: 'Questions about a statement or about expenditure in a campaign go to the District Election Officer or the expenditure observer for the election, through the contacts published by the Election Commission. Describe only the documents and figures.', who: 'District Election Officer or expenditure observer', sources: ['eci'] },
    { title: 'Know where the statements come from', what: 'The Representation of the People Act, 1951 provides for candidates\' accounts of election expenses.', sources: ['code'] },
  ],
  checklists: [
    { id: 'papers', title: 'Keep with your notes', items: ['Where each statement came from and the date you got it', 'The page or schedule of every line', 'Every revised version', 'The limit notified for the election, with its source', 'Your reports to officers and their replies'] },
    { id: 'neutral', title: 'Before you share the packet', items: ['It shows only the printed figures and arithmetic', 'Printed category names are unchanged', 'It makes no statement about anyone\'s conduct'] },
  ],
  glossary: [
    { term: 'Expenditure statement', also: 'व्यय विवरण', meaning: 'The account of election expenses a candidate lodges after the election.' },
    { term: 'Expenditure limit', also: 'व्यय सीमा', meaning: 'The most a candidate may spend in an election, as notified for that election.' },
    { term: 'District Election Officer', also: 'जिला निर्वाचन अधिकारी', meaning: 'The officer with whom candidates lodge their accounts in a district.' },
    { term: 'Expenditure observer', also: 'व्यय प्रेक्षक', meaning: 'An officer the Election Commission appoints to watch election expenditure in a constituency.' },
    { term: 'Category mapping', meaning: 'Your own grouping of printed category names, shown next to them and never in their place.' },
  ],
  recordTypes: [
    {
      id: 'statement',
      label: 'Expenditure statement',
      plural: 'expenditure statements',
      description: 'One entry per version of a statement, or one entry marked "not available" when you could not get it.',
      provenance: ['deo', 'eci', 'copy'],
      compare: true,
      compareNote: 'Differences between two versions as arithmetic only. A difference is not a finding about anyone.',
      dates: [{ field: 'filedOn', label: 'Statement dated' }, { field: 'resultOn', label: 'Result declared' }],
      summary: (r) => `${val(r, 'candidateKey') || 'Candidate'}: ${STATUS_LABEL[val(r, 'status')] || 'statement'}${val(r, 'version') ? ` (${val(r, 'version')})` : ''}`,
      fields: [
        { id: 'candidateKey', label: 'Candidate key you choose', kind: 'text', required: true, maxLength: 40, help: 'Such as "Candidate 1". Use one key per person, after checking the official candidate list.' },
        { id: 'nameAsPrinted', label: 'Candidate or party name as printed', kind: 'text', maxLength: 120, states: ['unknown', 'unreadable'] },
        { id: 'filer', label: 'Filed by', kind: 'select', states: ['unknown'], options: [{ id: 'candidate', label: 'Candidate' }, { id: 'party', label: 'Political party' }] },
        { id: 'election', label: 'Election as listed', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'constituency', label: 'Constituency as listed', kind: 'text', maxLength: 120, states: ['unknown', 'na'] },
        { id: 'status', label: 'Status of this record', kind: 'select', required: true, options: [
          { id: 'filed', label: 'Filed (official copy)' },
          { id: 'revised', label: 'Revised or corrected statement' },
          { id: 'unavailable', label: 'Not available: you looked and could not get it' },
          { id: 'unverified', label: 'Copy not checked against an official source' },
        ] },
        { id: 'version', label: 'Version or document reference', kind: 'ref', maxLength: 60, help: 'Use the same words on each category line of this statement.', states: ['unknown', 'na'] },
        { id: 'filedOn', label: 'Statement dated or lodged on', kind: 'date', states: ['unknown', 'unreadable', 'na'] },
        { id: 'resultOn', label: 'Result declared on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'totalPrinted', label: 'Total expenditure printed', kind: 'money', states: moneyStates },
        { id: 'limit', label: 'Expenditure limit for this election, as notified', kind: 'money', help: 'Copy it from the Election Commission\'s notification for this election, or leave it not known.', states: ['unknown', 'na'] },
        { id: 'checkedOn', label: 'When you last looked at it online', kind: 'date', states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'line',
      label: 'Category line',
      plural: 'category lines',
      description: 'One entry per category line, exactly as printed. Your mapping sits next to it.',
      provenance: ['deo', 'eci', 'copy'],
      summary: (r) => `${val(r, 'candidateKey') || '?'}: "${val(r, 'printedCategory') || 'category'}"`,
      fields: [
        { id: 'candidateKey', label: 'Candidate key', kind: 'text', required: true, maxLength: 40 },
        { id: 'version', label: 'Statement version or reference', kind: 'ref', required: true, maxLength: 60, help: 'The same words as in the statement entry.' },
        { id: 'printedCategory', label: 'Category as printed', kind: 'text', required: true, maxLength: 160 },
        { id: 'mappedTo', label: 'Your mapping', kind: 'select', states: ['unknown'], options: Object.entries(MAPPED).map(([id, label]) => ({ id, label })) },
        { id: 'amount', label: 'Amount as printed', kind: 'money', states: moneyStates },
        { id: 'page', label: 'Page or schedule', kind: 'ref', maxLength: 30, states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'report',
      label: 'Report to an officer',
      plural: 'reports to officers',
      provenance: ['own'],
      dates: [{ field: 'sentOn', label: 'Report sent' }, { field: 'replyOn', label: 'Reply received' }],
      summary: (r) => `Report to the ${({ deo: 'District Election Officer', observer: 'expenditure observer', ceo: 'Chief Electoral Officer', eci: 'Election Commission' })[val(r, 'sentTo')] || 'officer'}`,
      fields: [
        { id: 'sentTo', label: 'Sent to', kind: 'select', states: ['unknown'], options: [
          { id: 'deo', label: 'District Election Officer' },
          { id: 'observer', label: 'Expenditure observer' },
          { id: 'ceo', label: 'Chief Electoral Officer' },
          { id: 'eci', label: 'Election Commission of India' },
        ] },
        { id: 'about', label: 'The document or figures it is about, in neutral words', kind: 'longtext', states: ['unknown'] },
        { id: 'sentOn', label: 'Sent on', kind: 'date', states: ['unknown'] },
        { id: 'ref', label: 'Reference number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'replyOn', label: 'Reply received on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseExpenditure,
  example: {
    title: 'invented statements: one candidate with a revised statement, another not available',
    today: '2026-12-11',
    records: [
      { type: 'statement', provenance: 'deo', values: { candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', filer: 'candidate', election: 'Assembly general election 2026', constituency: 'Example North', status: 'filed', version: 'v1', filedOn: '2026-05-25', resultOn: '2026-05-04', totalPrinted: '18,50,000', limit: '40,00,000', checkedOn: '2026-06-01' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v1', printedCategory: 'Public meeting, pandal and stage', mappedTo: 'meetings', amount: '6,00,000', page: 'Schedule 1' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v1', printedCategory: 'Posters, banners and pamphlets', mappedTo: 'material', amount: '4,50,000', page: 'Schedule 2' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v1', printedCategory: 'Newspaper advertisement', mappedTo: 'media', amount: '3,00,000', page: 'Schedule 3' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v1', printedCategory: 'Hiring of vehicles', mappedTo: 'vehicles', amount: '4,00,000', page: 'Schedule 4' } },
      { type: 'statement', provenance: 'deo', values: { candidateKey: 'Candidate 1', nameAsPrinted: 'Example Candidate A', filer: 'candidate', election: 'Assembly general election 2026', constituency: 'Example North', status: 'revised', version: 'v2', filedOn: '2026-06-10', resultOn: '2026-05-04', totalPrinted: '19,00,000', limit: '40,00,000', checkedOn: '2026-11-20' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v2', printedCategory: 'Public meeting, pandal and stage', mappedTo: 'meetings', amount: '6,00,000', page: 'Schedule 1' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v2', printedCategory: 'Posters, banners and pamphlets', mappedTo: 'material', amount: '4,50,000', page: 'Schedule 2' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v2', printedCategory: 'Newspaper advertisement', mappedTo: 'media', amount: '3,00,000', page: 'Schedule 3' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v2', printedCategory: 'Hiring of vehicles', mappedTo: 'vehicles', amount: '4,00,000', page: 'Schedule 4' } },
      { type: 'line', provenance: 'deo', values: { candidateKey: 'Candidate 1', version: 'v2', printedCategory: 'Polling agents and workers', mappedTo: 'workers', amount: '1,50,000', page: 'Schedule 5' } },
      { type: 'statement', provenance: 'deo', values: { candidateKey: 'Candidate 2', nameAsPrinted: 'Example Candidate B', filer: 'candidate', election: 'Assembly general election 2026', constituency: 'Example North', status: 'unavailable', version: { state: 'na' }, filedOn: { state: 'na' }, resultOn: '2026-05-04', totalPrinted: { state: 'na' }, limit: { state: 'unknown' }, checkedOn: '2026-11-20' } },
    ],
  },
};
