// Workplace sexual-harassment Internal Committee and Local Committee navigator (#3158).
// The slug is kept neutral on purpose, for people who share a device.
// Privacy first: nothing is saved, there is a quick exit, and no allegation is ever asked for.
// The routing follows the Sexual Harassment of Women at Workplace (Prevention, Prohibition and
// Redressal) Act, 2013 as read on India Code on 2026-12-11; it is general information only.
import { addDays, daysBetween, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
export const CONTACT_STALE_DAYS = 90;
export const APPEAL_DAYS = 90;
export const INQUIRY_DAYS = 90;

const CONTACT_LABEL = {
  ic: 'Internal Committee of the employer',
  lc: 'Local Committee of the district',
  nodal: 'Nodal officer for a block, taluka, tehsil, ward or municipality',
  districtOfficer: 'District Officer',
  legalAid: 'Legal Services Authority',
  other: 'Other official contact',
};
const OFFICIAL_WHERE = ['districtSite', 'order', 'employerPolicy', 'portal'];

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

const QUESTIONS = [
  { id: 'workplace', text: 'Where is the work done?', options: [
    { id: 'organisation', label: 'An office, factory, shop, school, hospital or other organisation' },
    { id: 'household', label: 'In a home, as a domestic worker' },
    { id: 'informal', label: 'Informal work with no organisation, such as own-account work' },
    { id: 'unsure', label: 'Not sure' },
  ] },
  { id: 'size', text: 'How many workers does the employer have there?', help: 'Count everyone who works there, not only women.', options: [
    { id: 'tenOrMore', label: 'Ten or more' },
    { id: 'underTen', label: 'Fewer than ten' },
    { id: 'unsure', label: 'Not sure' },
  ] },
  { id: 'respondent', text: 'Is the person concerned the employer themselves (the owner or head of the organisation)?', options: [
    { id: 'employer', label: 'Yes, the employer themselves' },
    { id: 'other', label: 'No, someone else' },
    { id: 'unsure', label: 'Not sure' },
  ] },
  { id: 'icExists', text: 'Has the employer set up an Internal Committee?', help: 'Employers usually display its members on a notice board or in a written policy.', options: [
    { id: 'yes', label: 'Yes' },
    { id: 'no', label: 'No' },
    { id: 'unsure', label: 'Not sure' },
  ] },
];

const LC = 'Local Committee of the district';
const IC = 'Internal Committee of the employer';

/**
 * General routing under the Act. It never decides a case: it names the committee
 * the Act points to for the answers given, and says when that is not settled.
 */
export function routeCommittee(answers = {}) {
  const { workplace, size, respondent, icExists } = answers;
  const confirm = 'Confirm the contact with the District Officer\'s office or a Legal Services Authority.';
  if (!workplace || workplace === 'unsure') {
    return { title: 'Not settled yet', committee: null, text: `The committee depends on where the work is done. Either committee, or a nodal officer for your block or ward, can tell you where a complaint goes. ${confirm}`, uncertain: true };
  }
  if (workplace === 'household') {
    return { title: LC, committee: 'lc', text: `For a domestic worker, the Act gives the Local Committee the role of receiving the complaint. A nodal officer for the block, taluka, tehsil, ward or municipality can also receive it and forward it to the Local Committee. ${confirm}`, uncertain: false, reasons: ['Work is done in a home as a domestic worker'] };
  }
  if (workplace === 'informal') {
    return { title: LC, committee: 'lc', text: `With no organisation and no Internal Committee, the Local Committee of the district is the committee to ask. A nodal officer for your area can receive a complaint and forward it. ${confirm}`, uncertain: true, reasons: ['No organisation with an Internal Committee'] };
  }
  if (respondent === 'employer') {
    return { title: LC, committee: 'lc', text: `The Act says the Local Committee receives complaints against the employer themselves. ${confirm}`, uncertain: false, reasons: ['The person concerned is the employer'] };
  }
  if (size === 'underTen') {
    return { title: LC, committee: 'lc', text: `The Act says the Local Committee receives complaints from establishments that have no Internal Committee because they have fewer than ten workers. ${confirm}`, uncertain: respondent === 'unsure' || !respondent, reasons: ['Fewer than ten workers'] };
  }
  if (size === 'tenOrMore' && icExists === 'yes') {
    return { title: IC, committee: 'ic', text: `Every employer is required to set up an Internal Committee, at each office or unit, and a complaint goes to it if it is constituted. Its members are usually listed on a notice board or in the employer's policy.`, uncertain: respondent === 'unsure' || !respondent, reasons: ['Ten or more workers', 'An Internal Committee exists'] };
  }
  if (size === 'tenOrMore' && icExists === 'no') {
    return { title: LC, committee: 'lc', text: `The Act requires every employer to set up an Internal Committee. Where one is not constituted, the Act lets the complaint go to the Local Committee. ${confirm}`, uncertain: respondent === 'unsure' || !respondent, reasons: ['Ten or more workers', 'No Internal Committee set up'] };
  }
  return { title: 'Not settled yet', committee: null, text: `With ten or more workers and an Internal Committee, the Internal Committee is the usual route; otherwise the Local Committee. Find out how many work there and whether a committee is set up. ${confirm}`, uncertain: true };
}

/** How fresh a contact you checked is, and whether it came from an official place. */
export function contactFinding(contact, today) {
  const kind = CONTACT_LABEL[val(contact, 'kind')] || 'Contact';
  const where = val(contact, 'where');
  const area = val(contact, 'area');
  const name = `${kind}${area ? ` (${area})` : ''}`;
  if (where && !OFFICIAL_WHERE.includes(where)) {
    return { id: `${contact.id}-contact`, level: 'check', recordIds: [contact.id], text: `${name} was found through someone's word or another unofficial place. Confirm it on the district website, an official order or the employer's written policy.` };
  }
  const checked = val(contact, 'checkedOn');
  if (!checked) return { id: `${contact.id}-contact`, level: 'gap', recordIds: [contact.id], text: `When ${name} was last checked is not known. Committees are reconstituted from time to time; check it again before relying on it.` };
  if (!isIsoDay(today)) return null;
  const age = daysBetween(checked, today);
  if (age < 0) return { id: `${contact.id}-contact`, level: 'check', recordIds: [contact.id], text: `The check date for ${name} (${checked}) is after today. Check the date.` };
  const lines = [`Last checked ${checked}`, `${today} - ${checked} = ${age} days`, `Check again after ${CONTACT_STALE_DAYS} days`];
  if (age > CONTACT_STALE_DAYS) return { id: `${contact.id}-contact`, level: 'check', recordIds: [contact.id], text: `${name} was last checked ${age} days ago. Committee members and nodal officers change; check it again on the official page before relying on it.`, calculation: lines };
  return { id: `${contact.id}-contact`, level: 'note', recordIds: [contact.id], text: `${name} was checked ${age} day${age === 1 ? '' : 's'} ago, from an official place.`, calculation: lines };
}

/**
 * Broad time pointers from the Act, never a decision on a case. `kind` is
 * 'lastIncident', 'complaintGiven' or 'recommendations'.
 */
export function timeFinding(item, today) {
  const kind = val(item, 'kind');
  const on = val(item, 'on');
  if (!on) return { id: `${item.id}-time`, level: 'gap', recordIds: [item.id], text: 'This date is not known, so no time can be counted from it.' };
  if (isIsoDay(today) && on > today) return { id: `${item.id}-time`, level: 'check', recordIds: [item.id], text: `The date ${on} is after today. Check the date.` };
  const since = isIsoDay(today) ? daysBetween(on, today) : null;
  if (kind === 'lastIncident') {
    const three = addMonths(on, 3);
    const six = addMonths(on, 6);
    const lines = [`Date entered = ${on}`, `Three calendar months later = ${three}`, `Up to three more months, if extended = ${six}`];
    if (since !== null) lines.push(`Today = ${today}`);
    const text = `As a broad pointer: the Act asks for a complaint within three months of the incident, or of the last one in a series, which is about ${three} here. The committee may extend this by up to three more months, to about ${six}, if it finds that circumstances prevented a complaint, and records its reasons. Only the committee decides this.`;
    return { id: `${item.id}-time`, level: isIsoDay(today) && today > three ? 'check' : 'note', recordIds: [item.id], text, calculation: lines };
  }
  if (kind === 'complaintGiven') {
    const lines = [`Complaint given on ${on}`];
    if (since !== null) lines.push(`Days since then = ${since}`);
    return { id: `${item.id}-time`, level: 'note', recordIds: [item.id], text: `The Act says the inquiry is to be completed within ${INQUIRY_DAYS} days. Ask the committee for its timeline, and ask in writing for any interim relief you need during the inquiry.`, calculation: lines };
  }
  if (kind === 'recommendations') {
    const last = addDays(on, APPEAL_DAYS);
    const lines = [`Recommendations dated ${on}`, `${on} + ${APPEAL_DAYS} days = ${last}`];
    let level = 'note';
    if (since !== null) {
      const left = daysBetween(today, last);
      lines.push(left >= 0 ? `Days left = ${left}` : `Days since = ${-left}`);
      if (left <= 14) level = 'check';
    }
    return { id: `${item.id}-time`, level, recordIds: [item.id], text: `The Act says an appeal against the committee's recommendations is made within ${APPEAL_DAYS} days of them, to the court or tribunal under the service rules or as the rules prescribe. That is about ${last} here. A Legal Services Authority can help with the appeal.`, calculation: lines };
  }
  return { id: `${item.id}-time`, level: 'note', recordIds: [item.id], text: `Date recorded: ${on}.` };
}

export function analyseCommittee(records, ctx = {}) {
  const today = ctx.today;
  const contacts = records.filter((r) => r.type === 'contact');
  const dates = records.filter((r) => r.type === 'keyDate');
  const out = [];
  if (records.length && !contacts.some((c) => ['lc', 'nodal', 'districtOfficer'].includes(val(c, 'kind')))) {
    out.push({ id: 'district-contact', level: 'gap', text: 'No Local Committee, nodal officer or District Officer contact is recorded. The State notifies a District Officer for each district, who sets up the Local Committee and names a nodal officer for every block, taluka, tehsil, ward or municipality. The district\'s official website or the District Officer\'s office lists them.' });
  }
  for (const c of contacts) {
    const f = contactFinding(c, today);
    if (f) out.push(f);
  }
  for (const d of dates) out.push(timeFinding(d, today));
  return out;
}

export default {
  slug: 'workplace-complaints-committee',
  issue: 3158,
  title: 'Workplace sexual harassment: which committee, and its official contact',
  summary: 'Answer a few questions to see whether the Act points to the employer\'s Internal Committee or the district\'s Local Committee, note the official contacts you checked with the date, and see broad time limits and support. Nothing is saved, and you can leave quickly at any time.',
  jurisdiction: 'India. The Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 was read on India Code on 2026-12-11. State rules, district contacts, service rules and employer policies were not checked for any State or district.',
  reviewNote: 'This is general information about the Act, not advice on any situation. A qualified person has not reviewed it. A Legal Services Authority can give free, confidential legal help.',
  urgentNote: 'If you are in danger now, call 112. Free legal help: your District Legal Services Authority or the NALSA helpline 15100.',
  intro: [
    'This page does not ask what happened and does not file anything. It helps you find which committee the Act points to, and keeps a short list of the official contacts you checked.',
    'Nothing you choose or type is saved or sent. "Erase everything" clears the page, and "Leave this page quickly" erases it and opens another site.',
  ],
  persistence: 'none',
  quickExit: true,
  questionsTitle: 'Which committee the Act points to',
  questionsNote: 'Your answers stay on this page only. They are never saved or sent, and leaving the page erases them.',
  questions: QUESTIONS,
  route: routeCommittee,
  findingsNote: 'Worked out only from the contacts and dates you entered. These are general pointers from the Act, not a decision about any complaint.',
  exportNote: 'Print or save it only on a device you trust.',
  sections: [
    { id: 'which', title: 'Internal Committee or Local Committee', paragraphs: ['The Act requires every employer to set up an Internal Committee, at each office or unit where it works from different places. A complaint goes to the Internal Committee if it is constituted.', 'Each district has a Local Committee, set up by the District Officer. It receives complaints from establishments with no Internal Committee because they have fewer than ten workers, complaints against the employer themselves, and complaints from domestic workers. A nodal officer named for every block, taluka, tehsil, ward or municipality receives complaints and forwards them to the Local Committee within seven days.'] },
    { id: 'protections', title: 'Basic process protections in the Act', paragraphs: ['These are general points from the Act. How they apply is for the committee to decide.'], items: ['A complaint is made in writing; committee members are to help if it cannot be written.', 'If the woman cannot complain because of physical or mental incapacity or death, her legal heir or another person the rules allow may complain.', 'Before an inquiry, and only at the woman\'s request, the committee may try conciliation. Money cannot be the basis of a settlement.', 'During the inquiry, on a written request, the committee may recommend a transfer, leave of up to three months, or other relief the rules allow.', 'The contents of the complaint, the identities and addresses of the people involved and the proceedings are not to be published or made known.'] },
    { id: 'support', title: 'Support', paragraphs: ['In an emergency call 112. For free legal help, contact the District Legal Services Authority or the NALSA helpline 15100. A person you trust can go with you to the committee.'] },
  ],
  provenance: [
    { id: 'district', label: 'District website or official order' },
    { id: 'employer', label: 'Employer\'s notice board or written policy' },
    { id: 'own', label: 'Your own note' },
  ],
  sources: [
    { id: 'act', label: 'India Code: the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. Its text of the Act includes the Internal Committee (section 4), the District Officer (section 5), the Local Committee and nodal officers (section 6), the complaint and its time limit (section 9), conciliation (section 10), the inquiry and its ninety days (section 11), interim relief (section 12), confidentiality (section 16) and appeal within ninety days (section 18).' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
    { id: 'erss', label: 'Emergency Response Support System (112)', url: 'https://112.gov.in/', checkedOn: CHECKED, covers: 'The single emergency number 112 for police, fire and ambulance help.' },
    { id: 'shebox', label: 'Chief Labour Commissioner (Central): SHe-Box page', url: 'https://clc.gov.in/?page_id=415', checkedOn: CHECKED, covers: 'A central labour office\'s page on SHe-Box, with its orders naming a nodal officer for SHe-Box.' },
  ],
  steps: [
    { title: 'If you are in danger', what: 'Call 112.', who: 'Emergency services', sources: ['erss'] },
    { title: 'Find the committee', what: 'Use the questions above. The employer\'s Internal Committee is usually listed on a notice board or in its policy; the Local Committee and nodal officers are named by the District Officer.', who: 'Internal Committee, Local Committee or nodal officer', sources: ['act'] },
    { title: 'Check the contact is current', what: 'Confirm the committee or nodal officer on the district website, an official order or the employer\'s written policy, and note the date you checked.', who: 'District Officer\'s office or the employer', sources: ['act'] },
    { title: 'Get free legal help', what: 'A Legal Services Authority can explain the process, help write a complaint and help with an appeal, in confidence.', who: 'District Legal Services Authority', sources: ['nalsa'] },
    { title: 'Online complaint box', what: 'The Government runs SHe-Box, an online complaint box for sexual harassment at the workplace; ask the committee or legal aid whether to use it.', who: 'SHe-Box', sources: ['shebox'] },
  ],
  checklists: [
    { id: 'contact', title: 'Before you go to a committee', note: 'These stay on this page only.', items: ['The committee or nodal officer you will approach', 'The date you last checked that contact', 'A person you trust who can go with you', 'Free legal help contacted, if you want it', 'A safe place to keep your own copies'] },
  ],
  glossary: [
    { term: 'Internal Committee', also: 'आंतरिक समिति', meaning: 'The committee every employer is required to set up to receive and inquire into complaints of sexual harassment at the workplace.' },
    { term: 'Local Committee', also: 'स्थानीय समिति', meaning: 'The district committee set up by the District Officer for complaints that do not go to an Internal Committee.' },
    { term: 'District Officer', also: 'जिला अधिकारी', meaning: 'A District Magistrate, Additional District Magistrate, Collector or Deputy Collector notified by the State to carry out the Act in the district.' },
    { term: 'Nodal officer', also: 'नोडल अधिकारी', meaning: 'An officer named for each block, taluka, tehsil, ward or municipality to receive complaints and forward them to the Local Committee within seven days.' },
    { term: 'Conciliation', also: 'सुलह', meaning: 'A settlement the committee may try before an inquiry, only at the woman\'s request, never based on money.' },
    { term: 'Interim relief', also: 'अंतरिम राहत', meaning: 'Steps the committee may recommend during an inquiry on a written request, such as a transfer or leave.' },
    { term: 'SHe-Box', meaning: 'The Government\'s online complaint box for sexual harassment at the workplace.' },
  ],
  recordTypes: [
    {
      id: 'contact',
      label: 'Official contact you checked',
      plural: 'official contacts you checked',
      article: 'an',
      description: 'An office or committee, not a person\'s phone number or e-mail. Write the office or designation only.',
      provenance: ['district', 'employer', 'own'],
      dates: [{ field: 'checkedOn', label: 'Contact checked' }],
      summary: (r) => `${CONTACT_LABEL[val(r, 'kind')] || 'Contact'}${val(r, 'area') ? ` (${val(r, 'area')})` : ''}`,
      fields: [
        { id: 'kind', label: 'Which office or committee', kind: 'select', options: Object.entries(CONTACT_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'area', label: 'District, block, ward or workplace unit', kind: 'text', maxLength: 80, states: ['unknown', 'na'] },
        { id: 'office', label: 'Office or designation to approach (no names or numbers)', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'where', label: 'Where you found it', kind: 'select', states: ['unknown'], options: [
          { id: 'districtSite', label: 'The district\'s official website' },
          { id: 'order', label: 'An official order or notice' },
          { id: 'employerPolicy', label: 'The employer\'s notice board or written policy' },
          { id: 'portal', label: 'A government portal' },
          { id: 'word', label: 'Someone told me, or another unofficial place' },
        ] },
        { id: 'checkedOn', label: 'Date you checked it', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'keyDate',
      label: 'Date for a time limit',
      plural: 'dates for time limits',
      description: 'Only a date and what it is. Never write what happened here.',
      provenance: ['own', 'district', 'employer'],
      dates: [{ field: 'on', label: 'Date' }],
      summary: (r) => ({ lastIncident: 'Date of the last incident', complaintGiven: 'Complaint given to a committee', recommendations: 'Committee recommendations received' })[val(r, 'kind')] || 'Date',
      fields: [
        { id: 'kind', label: 'What the date is', kind: 'select', options: [
          { id: 'lastIncident', label: 'Date of the last incident (date only)' },
          { id: 'complaintGiven', label: 'Complaint given to a committee' },
          { id: 'recommendations', label: 'Committee recommendations received' },
        ] },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseCommittee,
  example: {
    title: 'invented contacts, one checked long ago, and one date',
    today: '2026-12-11',
    records: [
      { type: 'contact', provenance: 'district', values: { kind: 'lc', area: 'Example District', office: 'Local Committee, office of the District Officer', where: 'districtSite', checkedOn: '2026-11-25' } },
      { type: 'contact', provenance: 'employer', values: { kind: 'ic', area: 'Example office, unit 2', office: 'Presiding Officer, Internal Committee', where: 'employerPolicy', checkedOn: '2026-05-02' } },
      { type: 'keyDate', provenance: 'own', values: { kind: 'lastIncident', on: '2026-10-20' } },
    ],
  },
};
