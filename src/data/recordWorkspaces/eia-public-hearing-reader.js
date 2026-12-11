// Environmental-clearance public-hearing notice and EIA document plain-language explorer (#3185).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// The workspace never writes summaries itself; a person's own summary is always marked as such and
// points back to the original page.
import { daysBetween, formatNumber, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Online records older than this are shown as worth re-checking (the workspace's own choice). */
export const FRESH_DAYS = 180;

export const DOC_KIND = {
  notice: 'public hearing notice',
  draftEia: 'draft EIA report',
  summary: 'executive summary',
  emp: 'environmental management plan',
  finalEia: 'final EIA report',
  corrigendum: 'corrigendum or addendum',
  minutes: 'minutes of the public hearing',
  tor: 'terms of reference letter',
  ec: 'environmental clearance letter',
  other: 'other document',
};
export const ITEM = {
  project: 'Project',
  proponent: 'Project proponent',
  location: 'Location',
  hearingDate: 'Hearing date',
  hearingVenue: 'Hearing venue',
  authority: 'Authority holding the hearing',
  procedure: 'How and where to send comments',
  deadline: 'Last date for written comments',
  impact: 'Stated impact',
  mitigation: 'Stated mitigation',
  other: 'Other',
};
const SPEAKER = { applicant: 'applicant\'s claim', consultant: 'consultant\'s finding', authority: 'authority\'s decision or direction', public: 'said by the public at the hearing', unclear: 'not clear who says it' };
const PUBLISHER = { proponent: 'project proponent', consultant: 'consultant', spcb: 'State pollution control board', ministry: 'ministry or State authority' };
/** Items a hearing notice should let a reader find, each with a page. */
export const NOTICE_ITEMS = ['project', 'location', 'hearingDate', 'hearingVenue', 'procedure'];

export const docKey = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

/** The document an extract cites, matched on the document's title or version label. */
export function docFor(extract, docs) {
  const k = docKey(val(extract, 'docLabel'));
  if (!k) return null;
  return docs.find((d) => docKey(val(d, 'title')) === k || docKey(val(d, 'versionLabel')) === k) || null;
}

function docName(d) {
  return `${DOC_KIND[val(d, 'kind')] || 'document'} "${val(d, 'title') || val(d, 'versionLabel') || d.id}"`;
}

function extractFindings(x, docs) {
  const out = [];
  const d = docFor(x, docs);
  const item = ITEM[val(x, 'item')] || 'Extract';
  const page = val(x, 'page');
  const where = `${item} (${val(x, 'docLabel') || 'document not named'}${page !== null ? `, page ${formatNumber(page)}` : ''})`;
  if (!d) out.push({ id: `${x.id}-doc`, level: 'gap', recordIds: [x.id], text: `${where}: no document with that title or version label is in your list, so the citation cannot be checked. Add the document or use the same words.` });
  if (page === null) out.push({ id: `${x.id}-page`, level: 'gap', recordIds: [x.id], text: `${where} has no page number${stateOf(x, 'page') === 'unreadable' ? ' (the page number is unreadable)' : ''}. Every extract needs one so that readers can find the original words.` });
  else if (d && val(d, 'totalPages') !== null && page > val(d, 'totalPages')) out.push({ id: `${x.id}-page`, level: 'check', recordIds: [x.id, d.id], text: `${where} cites a page after the last page of the document. Check the page number.`, calculation: [`Page cited ${formatNumber(page)} > ${formatNumber(val(d, 'totalPages'))} pages`] });
  const conf = val(x, 'confidence');
  if (conf === 'summary') out.push({ id: `${x.id}-summary`, level: 'note', recordIds: [x.id], text: `${where} is your own summary, not the original words. The original page decides; read it before relying on the summary.` });
  else if (conf === 'typed' && val(x, 'reviewed') !== 'yes') out.push({ id: `${x.id}-typed`, level: 'note', recordIds: [x.id], text: `${where} was typed from a scanned page and has not been checked against the page by a second person. Typing from a scan can change words and figures.` });
  if (d && val(x, 'speaker') === 'authority' && ['proponent', 'consultant'].includes(val(d, 'publishedBy'))) {
    out.push({ id: `${x.id}-speaker`, level: 'check', recordIds: [x.id, d.id], text: `${where} is marked as an authority's decision, but it comes from a document published by the ${PUBLISHER[val(d, 'publishedBy')]}. Find the decision in the authority's own notice, minutes or letter.` });
  }
  return out;
}

/** For a dated item (hearing date or comment deadline): the value from the latest issued document, with the history. */
export function datedItem(extracts, docs, item) {
  const rows = extracts.filter((x) => val(x, 'item') === item && val(x, 'dateValue')).map((x) => ({ x, d: docFor(x, docs) }));
  if (!rows.length) return null;
  const undated = rows.filter((r) => !r.d || !val(r.d, 'issuedOn'));
  const dated = rows.filter((r) => r.d && val(r.d, 'issuedOn')).sort((a, b) => (val(a.d, 'issuedOn') < val(b.d, 'issuedOn') ? -1 : val(a.d, 'issuedOn') > val(b.d, 'issuedOn') ? 1 : 0));
  const values = new Set(rows.map((r) => val(r.x, 'dateValue')));
  const sameDay = dated.length > 1 && val(dated[dated.length - 1].d, 'issuedOn') === val(dated[dated.length - 2].d, 'issuedOn') && val(dated[dated.length - 1].x, 'dateValue') !== val(dated[dated.length - 2].x, 'dateValue');
  const settled = values.size === 1 || (!undated.length && !sameDay);
  const current = settled ? (dated.length ? dated[dated.length - 1] : rows[0]) : null;
  return { rows: [...undated, ...dated], current, values: [...values], settled };
}

function dateFindings(extracts, docs, today) {
  const out = [];
  for (const item of ['hearingDate', 'deadline']) {
    const r = datedItem(extracts, docs, item);
    if (!r) continue;
    const history = r.rows.map(({ x, d }) => `${val(x, 'dateValue')} in ${d ? docName(d) : val(x, 'docLabel')}${d && val(d, 'issuedOn') ? ` issued ${val(d, 'issuedOn')}` : ' (issue date not known)'}${val(x, 'page') !== null ? `, page ${formatNumber(val(x, 'page'))}` : ''}`);
    if (!r.settled) {
      out.push({ id: `${item}-conflict`, level: 'gap', recordIds: r.rows.map((y) => y.x.id), text: `The documents give different ${ITEM[item].toLowerCase()}s, and which one is latest cannot be told from the issue dates. Ask the authority named in the notice.`, calculation: history });
      continue;
    }
    const day = val(r.current.x, 'dateValue');
    if (r.values.length > 1) out.push({ id: `${item}-changed`, level: 'note', recordIds: r.rows.map((y) => y.x.id), text: `The ${ITEM[item].toLowerCase()} changed between documents. The one in the latest issued document, ${day}, is used.`, calculation: history });
    const left = daysBetween(today, day);
    const lines = [`${day} - ${today} = ${left} days`];
    if (item === 'hearingDate') {
      const notice = r.current.d && val(r.current.d, 'issuedOn');
      if (notice) lines.push(`Days from the document issued ${notice} to the hearing = ${daysBetween(notice, day)}`);
      out.push({ id: `${item}-when`, level: 'note', recordIds: [r.current.x.id], text: left >= 0 ? `The hearing is on ${day}, ${left} day${left === 1 ? '' : 's'} from today, as the latest document says.` : `The hearing date in the latest document, ${day}, has passed. Look for the minutes of the hearing.`, calculation: lines });
    } else {
      out.push({ id: `${item}-when`, level: left >= 0 && left <= 2 ? 'check' : 'note', recordIds: [r.current.x.id], text: left >= 0 ? `${left === 0 ? 'Today is' : `${left} day${left === 1 ? '' : 's'} left until`} the last date for written comments in the latest document (${day}). Send comments by the procedure the notice gives.` : `The last date for written comments in the latest document (${day}) has passed.`, calculation: lines });
    }
  }
  return out;
}

function documentFindings(docs, extracts, today) {
  const out = [];
  const corr = docs.filter((d) => val(d, 'kind') === 'corrigendum');
  if (corr.length) out.push({ id: 'corrigenda', level: 'note', recordIds: corr.map((d) => d.id), text: `${corr.length} corrigend${corr.length === 1 ? 'um or addendum is' : 'a or addenda are'} in your list. Read each with the document it changes; the chronology shows them in order.` });
  for (const d of docs.filter((x) => val(x, 'kind') === 'notice')) {
    const cited = new Set(extracts.filter((x) => docFor(x, docs) === d && val(x, 'page') !== null).map((x) => val(x, 'item')));
    const missing = NOTICE_ITEMS.filter((i) => !cited.has(i));
    if (missing.length) out.push({ id: `${d.id}-items`, level: 'gap', recordIds: [d.id], text: `Not yet extracted with a page from the ${docName(d)}: ${missing.map((i) => ITEM[i].toLowerCase()).join(', ')}.` });
  }
  for (const d of docs) {
    const seen = val(d, 'checkedOn');
    const age = seen ? daysBetween(seen, today) : null;
    if (age !== null && age > FRESH_DAYS) out.push({ id: `${d.id}-fresh`, level: 'check', recordIds: [d.id], text: `You last looked at the ${docName(d)} online ${age} days ago. Look again for a newer version or corrigendum.`, calculation: [`${today} - ${seen} = ${age} days (re-check after ${FRESH_DAYS})`] });
  }
  if (extracts.length) {
    const counts = Object.keys(SPEAKER).map((s) => [s, extracts.filter((x) => val(x, 'speaker') === s).length]).filter(([, n]) => n);
    out.push({ id: 'speakers', level: 'note', text: 'Your extracts by who says it. Applicant claims, consultant findings and authority decisions are kept apart.', calculation: counts.map(([s, n]) => `${SPEAKER[s].replace(/^./, (c) => c.toUpperCase())}: ${n}`) });
  }
  return out;
}

export function analyseEia(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const docs = records.filter((r) => r.type === 'document');
  const extracts = records.filter((r) => r.type === 'extract');
  const out = [];
  if (!docs.length) out.push({ id: 'docs-missing', level: 'gap', text: 'No documents are listed yet. Start with the public hearing notice and the draft EIA report or its summary.' });
  return [
    ...out,
    ...extracts.flatMap((x) => extractFindings(x, docs)),
    ...dateFindings(extracts, docs, today),
    ...documentFindings(docs, extracts, today),
  ];
}

export default {
  slug: 'eia-public-hearing-reader',
  issue: 3185,
  title: 'Environmental clearance public hearing and EIA document reader',
  summary: 'List the hearing notice, EIA report, management plan, corrigenda and minutes in order, copy the project, proponent, location, hearing date, authority and comment procedure with page citations, keep applicant claims, consultant findings and authority decisions apart, and prepare questions for the hearing.',
  jurisdiction: 'India. Environmental clearance and public consultation follow the Environment Impact Assessment Notification, 2006 made under the Environment (Protection) Act, 1986, as amended. Amendments, sector rules, exemptions and State practice were not checked.',
  reviewNote: 'A qualified person has not reviewed this workspace. It does not summarise any report: it keeps your page-cited extracts and your own marked summaries, and the original report always decides. Check the notice for the hearing and comment procedure.',
  intro: [
    'Add each document you have, with its issue date and number of pages. Then copy what you need from it, with the page, and say who is speaking: the applicant, the consultant, the authority or the public.',
    'Mark your own summaries as summaries. They help you prepare, but they never replace the original words on the page.',
  ],
  persistence: 'device',
  evidence: true,
  evidenceNote: 'Photos of a notice board, a newspaper notice or the project site can be kept, with hidden details such as location removed.',
  findingsNote: 'Worked out only from the documents and extracts you entered. They help you find and check pages; they are not a view on the project.',
  provenance: [
    { id: 'portal', label: 'Official portal or authority website' },
    { id: 'office', label: 'Copy from the authority\'s or the collector\'s office' },
    { id: 'newspaper', label: 'Newspaper notice' },
    { id: 'own', label: 'Your own note' },
  ],
  sections: [
    { id: 'worksheet', title: 'Question-preparation worksheet', paragraphs: ['For each question, note the document and page it comes from, so the panel can find it. Add each question as a "question to prepare" record below.'], items: [
      'What does the project say it will do, and where exactly (page)?',
      'Which villages, water sources or forests does the report say are in the study area (page)?',
      'What impact does the report state, and who states it: the applicant, the consultant or an authority (page)?',
      'What mitigation is promised in the management plan, by whom and by when (page)?',
      'How and by when can written comments be sent, as the notice says (page)?',
    ] },
  ],
  sources: [
    { id: 'parivesh', label: 'PARIVESH portal', url: 'https://parivesh.nic.in/', checkedOn: CHECKED, covers: 'Portal of the Ministry of Environment, Forest and Climate Change where proposals for environmental, forest and wildlife clearances and their documents are submitted and tracked.' },
    { id: 'moef', label: 'Ministry of Environment, Forest and Climate Change', url: 'https://moef.gov.in/', checkedOn: CHECKED, covers: 'Publishes the Environment Impact Assessment Notification, 2006 and its amendments, which set out the clearance process, including public consultation.' },
    { id: 'code', label: 'India Code: the Environment (Protection) Act, 1986', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including the Environment (Protection) Act, 1986, under which the EIA Notification is made.' },
    { id: 'ngt', label: 'National Green Tribunal', url: 'https://greentribunal.gov.in/', checkedOn: CHECKED, covers: 'Tribunal that hears appeals and applications on environmental matters, including appeals against environmental clearance orders.' },
  ],
  steps: [
    { title: 'Find the notice and the documents', what: 'Look up the proposal on PARIVESH and note the hearing notice, the draft EIA report, its executive summary and the management plan, with their issue dates.', sources: ['parivesh', 'moef'] },
    { title: 'Copy from the original pages', what: 'Copy the project, proponent, location, hearing date and venue, authority and comment procedure with page numbers. Mark typed-from-scan extracts and your own summaries.', sources: ['parivesh'] },
    { title: 'Watch for corrigenda', what: 'Check for a corrigendum or a changed hearing date before the hearing, and keep each version.', sources: ['parivesh', 'moef'] },
    { title: 'Take part in the hearing or send comments', what: 'Attend the public hearing, or send written comments by the procedure and date in the notice. Keep a dated copy and the acknowledgement.', who: 'Authority named in the notice, usually the State pollution control board', sources: ['moef'] },
    { title: 'Follow the decision', what: 'Check the minutes of the hearing and the proposal\'s status and any clearance letter on PARIVESH.', sources: ['parivesh'] },
    { title: 'Appeal routes', what: 'Appeals against environmental clearance orders go to the National Green Tribunal within the time the law allows.', who: 'National Green Tribunal', sources: ['ngt', 'code'] },
  ],
  checklists: [
    { id: 'papers', title: 'Documents to keep', items: ['Public hearing notice and any newspaper notice', 'Draft EIA report and executive summary, in your language where available', 'Environmental management plan', 'Every corrigendum or addendum', 'Your written comments and the acknowledgement', 'Minutes of the hearing'] },
  ],
  glossary: [
    { term: 'EIA (Environment Impact Assessment)', also: 'पर्यावरण प्रभाव आकलन', meaning: 'A study of a project\'s likely effects on the environment, prepared for the clearance process.' },
    { term: 'EMP (Environmental Management Plan)', also: 'पर्यावरण प्रबंधन योजना', meaning: 'The measures the project proposes to reduce or manage its effects.' },
    { term: 'Public hearing', also: 'जन सुनवाई', meaning: 'A meeting near the project site where people can give their views, recorded in minutes.' },
    { term: 'Project proponent', also: 'परियोजना प्रस्तावक', meaning: 'The company or body that wants to carry out the project.' },
    { term: 'Terms of reference (ToR)', also: 'संदर्भ की शर्तें', meaning: 'The list of matters the EIA study must cover.' },
    { term: 'Environmental clearance (EC)', also: 'पर्यावरण स्वीकृति', meaning: 'The decision letter that allows or refuses a project, often with conditions.' },
    { term: 'Baseline data', also: 'आधार आँकड़े', meaning: 'Measurements of air, water, soil, noise and so on before the project starts.' },
    { term: 'Study area', also: 'अध्ययन क्षेत्र', meaning: 'The area around the project that the report studied.' },
    { term: 'Corrigendum', also: 'शुद्धिपत्र', meaning: 'A published correction to an earlier notice or document.' },
  ],
  recordTypes: [
    {
      id: 'document',
      label: 'Document version',
      plural: 'document versions',
      description: 'One entry per document or version, with its issue date. A corrigendum is its own entry.',
      provenance: ['portal', 'office', 'newspaper', 'own'],
      compare: true,
      dates: [{ field: 'issuedOn', label: 'Document issued' }],
      summary: (r) => `${(DOC_KIND[val(r, 'kind')] || 'Document').replace(/^./, (c) => c.toUpperCase())}: ${val(r, 'title') || val(r, 'versionLabel') || r.id}`,
      fields: [
        { id: 'kind', label: 'What it is', kind: 'select', required: true, options: Object.entries(DOC_KIND).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'title', label: 'Title as printed', kind: 'text', maxLength: 200, states: ['unknown', 'unreadable'] },
        { id: 'versionLabel', label: 'Version label you use', kind: 'text', maxLength: 60, help: 'Short words to cite it by, such as "Notice v1".', states: ['na', 'unknown'] },
        { id: 'issuedOn', label: 'Issued or dated on', kind: 'date', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'publishedBy', label: 'Published by', kind: 'select', states: ['unknown'], options: Object.entries(PUBLISHER).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'scanned', label: 'Scanned pages (text cannot be selected)', kind: 'yesno', states: ['unknown'] },
        { id: 'totalPages', label: 'Number of pages', kind: 'number', min: 1, max: 20000, states: ['unknown'] },
        { id: 'language', label: 'Language', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'checkedOn', label: 'When you last looked at it online', kind: 'date', help: 'Choose "Not applicable" for a paper copy.', states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'extract',
      label: 'Extract with page citation',
      plural: 'extracts',
      description: 'One item copied from one page. Copy the words exactly where you can.',
      provenance: ['portal', 'office', 'newspaper', 'own'],
      dates: [{ field: 'dateValue', label: 'Date in an extract' }],
      summary: (r) => `${ITEM[val(r, 'item')] || 'Extract'}, ${val(r, 'docLabel') || '?'} p. ${val(r, 'page') !== null ? formatNumber(val(r, 'page')) : '?'}`,
      fields: [
        { id: 'docLabel', label: 'Document (its title or your version label)', kind: 'text', required: true, maxLength: 200 },
        { id: 'item', label: 'What it is about', kind: 'select', required: true, options: Object.entries(ITEM).map(([id, label]) => ({ id, label })) },
        { id: 'page', label: 'Page number', kind: 'number', min: 1, max: 20000, states: ['unknown', 'unreadable'] },
        { id: 'words', label: 'Original words, copied', kind: 'longtext', states: ['unknown', 'unreadable'] },
        { id: 'dateValue', label: 'Date given here (for a hearing date or comment deadline)', kind: 'date', states: ['na', 'unknown', 'unreadable'] },
        { id: 'speaker', label: 'Who says it', kind: 'select', required: true, options: Object.entries(SPEAKER).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'confidence', label: 'How it was taken', kind: 'select', required: true, options: [
          { id: 'exact', label: 'Copied exactly from selectable text' },
          { id: 'typed', label: 'Typed from a scanned page; may contain errors' },
          { id: 'summary', label: 'Your own summary, not the original words' },
        ] },
        { id: 'reviewed', label: 'Checked against the page by a second person', kind: 'yesno', states: ['unknown'] },
      ],
    },
    {
      id: 'question',
      label: 'Question to prepare',
      plural: 'questions to prepare',
      provenance: ['own'],
      summary: (r) => `Question: ${val(r, 'topic') || 'topic not known'}`,
      fields: [
        { id: 'topic', label: 'Topic', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'question', label: 'Question', kind: 'longtext', states: ['unknown'] },
        { id: 'docLabel', label: 'Document it comes from', kind: 'text', maxLength: 200, states: ['unknown', 'na'] },
        { id: 'page', label: 'Page number', kind: 'number', min: 1, max: 20000, states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseEia,
  example: {
    title: 'an invented quarry expansion with a corrigendum that moved the hearing',
    today: '2026-11-12',
    records: [
      { type: 'document', provenance: 'newspaper', values: { kind: 'notice', title: 'Public hearing notice', versionLabel: 'Notice v1', issuedOn: '2026-10-01', publishedBy: 'spcb', scanned: 'no', totalPages: '2', language: 'English and Hindi', checkedOn: { state: 'na' } } },
      { type: 'document', provenance: 'portal', values: { kind: 'corrigendum', title: 'Corrigendum to the hearing notice', versionLabel: 'Corrigendum 1', issuedOn: '2026-10-20', publishedBy: 'spcb', scanned: 'no', totalPages: '1', language: 'English', checkedOn: '2026-10-21' } },
      { type: 'document', provenance: 'portal', values: { kind: 'draftEia', title: 'Draft EIA report, example quarry expansion', versionLabel: 'Draft EIA', issuedOn: '2026-09-15', publishedBy: 'consultant', scanned: 'yes', totalPages: '320', language: 'English', checkedOn: '2026-04-02' } },
      { type: 'extract', provenance: 'newspaper', values: { docLabel: 'Notice v1', item: 'hearingDate', page: '1', words: 'The public hearing will be held on 05.11.2026.', dateValue: '2026-11-05', speaker: 'authority', confidence: 'exact', reviewed: 'yes' } },
      { type: 'extract', provenance: 'portal', values: { docLabel: 'Corrigendum 1', item: 'hearingDate', page: '1', words: 'The hearing is rescheduled to 20.11.2026.', dateValue: '2026-11-20', speaker: 'authority', confidence: 'exact', reviewed: 'yes' } },
      { type: 'extract', provenance: 'newspaper', values: { docLabel: 'Notice v1', item: 'location', page: '1', words: 'Example village, Example tehsil.', dateValue: { state: 'na' }, speaker: 'authority', confidence: 'exact', reviewed: 'yes' } },
      { type: 'extract', provenance: 'portal', values: { docLabel: 'Draft EIA', item: 'impact', page: '145', words: 'Dust levels near the haul road are expected to rise during operation.', dateValue: { state: 'na' }, speaker: 'consultant', confidence: 'typed', reviewed: 'no' } },
      { type: 'extract', provenance: 'portal', values: { docLabel: 'Draft EIA', item: 'mitigation', page: '212', words: 'Water sprinkling twice a day on haul roads.', dateValue: { state: 'na' }, speaker: 'authority', confidence: 'summary', reviewed: 'no' } },
      { type: 'question', provenance: 'own', values: { topic: 'Dust', question: 'How will dust near the school on the haul road be measured, and how often?', docLabel: 'Draft EIA', page: '145' } },
    ],
  },
};
