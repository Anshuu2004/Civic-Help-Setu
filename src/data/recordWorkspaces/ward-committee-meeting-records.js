// Ward-committee meeting agenda, minutes and citizen representation record explorer (#3181).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// A forwarded or answered resolution is never read as work done.
import { addDays, daysBetween, formatNumber, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Online records older than this are shown as worth re-checking (the workspace's own choice). */
export const FRESH_DAYS = 180;

const DOC_LABEL = { notice: 'meeting notice', agenda: 'agenda', attendance: 'attendance record', minutes: 'minutes', resolutions: 'list of resolutions', corrigendum: 'corrigendum' };
const SOURCE_LABEL = { official: 'official record', office: 'letter from the office', community: 'community note', own: 'your own note' };

export const wardKey = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

function byDay(field) {
  return (a, b) => {
    const x = val(a, field) || '';
    const y = val(b, field) || '';
    if (x === y) return a.id.localeCompare(b.id, 'en', { numeric: true });
    return x < y ? -1 : 1;
  };
}

/** The ward record in force for a ward on a day: validFrom on or before it and validTo (if any) on or after it. */
export function wardOn(wards, ward, day) {
  return wards.filter((w) => wardKey(val(w, 'wardName')) === wardKey(ward))
    .filter((w) => (!val(w, 'validFrom') || val(w, 'validFrom') <= day) && (!val(w, 'validTo') || day <= val(w, 'validTo')))
    .sort(byDay('validFrom')).pop() || null;
}

function wardFindings(wards, docs) {
  const out = [];
  const groups = new Map();
  for (const w of wards) {
    const k = wardKey(val(w, 'wardName'));
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(w);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(byDay('validFrom'));
    const later = sorted[sorted.length - 1];
    out.push({ id: `${later.id}-boundary`, level: 'note', recordIds: sorted.map((w) => w.id), text: `${val(later, 'wardName')} has ${sorted.length} ward records. From ${val(later, 'validFrom') || 'an unknown date'} the later one applies; documents before that belong to the earlier ward.`, calculation: sorted.map((w) => `${val(w, 'validFrom') || '?'} to ${val(w, 'validTo') || 'now'}${val(w, 'lgdCode') ? ` (LGD code ${val(w, 'lgdCode')})` : ''}`) });
  }
  for (const d of docs) {
    const day = val(d, 'meetingOn');
    if (!day || !groups.has(wardKey(val(d, 'ward')))) continue;
    if (!wardOn(wards, val(d, 'ward'), day)) {
      out.push({ id: `${d.id}-outside`, level: 'check', recordIds: [d.id], text: `The ${DOC_LABEL[val(d, 'kind')] || 'document'} for the meeting on ${day} falls outside the periods of the ward records you entered for ${val(d, 'ward')}. The ward may have been redrawn, so check which ward it belongs to.` });
    }
  }
  return out;
}

/** Meetings: documents grouped by ward and meeting date. */
export function meetings(docs) {
  const m = new Map();
  for (const d of docs) {
    if (!val(d, 'meetingOn')) continue;
    const k = `${wardKey(val(d, 'ward'))}|${val(d, 'meetingOn')}`;
    if (!m.has(k)) m.set(k, { ward: val(d, 'ward'), day: val(d, 'meetingOn'), docs: [] });
    m.get(k).docs.push(d);
  }
  return [...m.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

/** Latest version of each kind of document for one meeting. Undated duplicates make the latest unknown. */
export function latestVersions(docs) {
  const byKind = new Map();
  for (const d of docs) {
    const k = val(d, 'kind');
    if (!byKind.has(k)) byKind.set(k, []);
    byKind.get(k).push(d);
  }
  const result = {};
  for (const [k, list] of byKind) {
    const undated = list.filter((d) => !val(d, 'issuedOn'));
    const dated = list.filter((d) => val(d, 'issuedOn')).sort(byDay('issuedOn'));
    result[k] = { list, latest: list.length > 1 && undated.length ? null : [...undated, ...dated].pop() };
  }
  return result;
}

function meetingFindings(docs, wards, today) {
  const out = [];
  for (const m of meetings(docs)) {
    const v = latestVersions(m.docs);
    const name = `the meeting of ${m.ward || 'the ward'} on ${m.day}`;
    for (const [kind, { list, latest }] of Object.entries(v)) {
      if (list.length < 2) continue;
      out.push(latest
        ? { id: `${latest.id}-amended`, level: 'note', recordIds: list.map((d) => d.id), text: `There are ${list.length} versions of the ${DOC_LABEL[kind]} for ${name}. The one issued ${val(latest, 'issuedOn')} is used; keep all of them.`, calculation: list.map((d) => `${val(d, 'issuedOn') || 'issue date not known'}: ${val(d, 'version') === 'amended' ? 'amended' : 'original'} (${SOURCE_LABEL[d.provenance]})`) }
        : { id: `${list[0].id}-amended`, level: 'gap', recordIds: list.map((d) => d.id), text: `There are ${list.length} versions of the ${DOC_LABEL[kind]} for ${name}, but not all have an issue date, so the latest cannot be told.` });
    }
    if (v.corrigendum) out.push({ id: `${v.corrigendum.list[0].id}-corrigendum`, level: 'note', recordIds: v.corrigendum.list.map((d) => d.id), text: `A corrigendum is entered for ${name}. Read it together with the document it corrects.` });
    const hasMinutes = Boolean(v.minutes || v.resolutions);
    const announced = Boolean(v.notice || v.agenda);
    if (announced && !hasMinutes && m.day < today) {
      out.push({ id: `${m.docs[0].id}-nominutes`, level: 'gap', recordIds: m.docs.map((d) => d.id), text: `No minutes or resolutions are entered for ${name}. That means you have not found or entered them yet, not that they were not written. Ask the ward office for a copy.` });
    }
    if (hasMinutes && !announced) out.push({ id: `${m.docs[0].id}-nonotice`, level: 'note', recordIds: m.docs.map((d) => d.id), text: `Minutes are entered for ${name}, but no notice or agenda. Add them if you find them.` });
    const officialMinutes = (v.minutes ? v.minutes.list : []).some((d) => d.provenance === 'official' || d.provenance === 'office');
    if (v.minutes && !officialMinutes) out.push({ id: `${v.minutes.list[0].id}-unofficial`, level: 'note', recordIds: v.minutes.list.map((d) => d.id), text: `The minutes for ${name} come only from a community or personal note. Keep them apart from the official minutes, and ask for the official copy.` });
    const notice = v.notice && v.notice.latest;
    if (notice && val(notice, 'issuedOn')) {
      const days = daysBetween(val(notice, 'issuedOn'), m.day);
      const ward = wardOn(wards, m.ward, m.day);
      const need = ward ? val(ward, 'noticeDays') : null;
      const lines = [`${m.day} - ${val(notice, 'issuedOn')} = ${days} days`];
      if (need !== null) lines.push(`Notice the rules you entered mention = ${formatNumber(need)} days`);
      out.push({
        id: `${notice.id}-notice`,
        level: need !== null && days < need ? 'check' : 'note',
        recordIds: [notice.id],
        text: need === null
          ? `The notice for ${name} was issued ${days} days before it.`
          : days < need
            ? `The notice for ${name} was issued ${days} days before it, fewer than the ${formatNumber(need)} days in the rules you entered. Ask the office how and when the notice was given; how the days are counted can differ.`
            : `The notice for ${name} was issued ${days} days before it, at least the ${formatNumber(need)} days in the rules you entered.`,
        calculation: lines,
      });
    }
    const att = (v.attendance && v.attendance.latest) || (v.minutes && v.minutes.latest);
    if (att && val(att, 'attendanceTotal') !== null && val(att, 'membersTotal') !== null) {
      const a = val(att, 'attendanceTotal');
      const t = val(att, 'membersTotal');
      out.push({ id: `${att.id}-attendance`, level: a > t ? 'check' : 'note', recordIds: [att.id], text: a > t ? `The attendance total for ${name} is more than the number of members published. Check both numbers.` : `Attendance as published for ${name}: ${formatNumber(a)} of ${formatNumber(t)} members. Whether that meets a quorum depends on the State rules.`, calculation: [`${formatNumber(a)} / ${formatNumber(t)} = ${formatNumber((a / t) * 100, 1)}%`] });
    }
  }
  return out;
}

function frequencyFindings(wards, docs, today) {
  const out = [];
  const from = addDays(today, -364);
  for (const w of wards) {
    const per = val(w, 'meetingsPerYear');
    if (per === null || (val(w, 'validTo') && val(w, 'validTo') < today)) continue;
    const held = meetings(docs).filter((m) => wardKey(m.ward) === wardKey(val(w, 'wardName')) && m.day >= from && m.day <= today);
    out.push({
      id: `${w.id}-frequency`,
      level: held.length < per ? 'check' : 'note',
      recordIds: [w.id],
      text: held.length < per
        ? `Your records show ${held.length} meeting${held.length === 1 ? '' : 's'} of ${val(w, 'wardName')} in the last year, and the rules you entered mention ${formatNumber(per)} a year. Some meetings may be missing from your records; ask the ward office for its list of meetings.`
        : `Your records show ${held.length} meetings of ${val(w, 'wardName')} in the last year; the rules you entered mention ${formatNumber(per)}.`,
      calculation: [`Meetings with a document dated ${from} to ${today}: ${held.length}`],
    });
  }
  return out;
}

function resolutionFindings(resolutions, today) {
  return resolutions.map((r) => {
    const name = `Resolution ${val(r, 'number') || r.id}${val(r, 'subject') ? ` (${val(r, 'subject')})` : ''}`;
    const sent = val(r, 'forwardedOn');
    const resp = val(r, 'response');
    const lines = [];
    const prefix = r.provenance === 'community' || r.provenance === 'own' ? 'This entry comes from a community or personal note, not an official record. ' : '';
    if (!sent) return { id: `${r.id}-status`, level: 'gap', recordIds: [r.id], text: `${prefix}Whether ${name} was forwarded is not recorded. The minutes or the office can say.` };
    if (val(r, 'meetingOn')) lines.push(`Passed on ${val(r, 'meetingOn')}, forwarded on ${sent}: ${daysBetween(val(r, 'meetingOn'), sent)} days`);
    const on = val(r, 'responseOn');
    if (on && resp && resp !== 'none') {
      lines.push(`Response recorded on ${on}: ${daysBetween(sent, on)} days after forwarding`);
      const words = { acknowledged: 'an acknowledgement', replied: 'a reply', actionReported: 'a reply reporting action', declined: 'a reply saying it was not taken up' };
      return { id: `${r.id}-status`, level: 'note', recordIds: [r.id], text: `${prefix}${name} was forwarded to ${val(r, 'forwardedTo') || 'an office'} and ${words[resp] || 'a response'} is recorded. A recorded response is the office's statement; it is not checked here and is not the same as work done on the ground.`, calculation: lines };
    }
    lines.push(`${today} - ${sent} = ${daysBetween(sent, today)} days since forwarding`);
    return { id: `${r.id}-status`, level: 'note', recordIds: [r.id], text: `${prefix}${name} was forwarded to ${val(r, 'forwardedTo') || 'an office'} on ${sent}. No response is recorded yet.`, calculation: lines };
  });
}

/** Records looked at online more than FRESH_DAYS ago are listed for a fresh look. */
export function freshnessFindings(records, today) {
  return records.filter((r) => val(r, 'checkedOn')).flatMap((r) => {
    const age = daysBetween(val(r, 'checkedOn'), today);
    if (age === null || age <= FRESH_DAYS) return [];
    return [{ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `You last looked at this record online ${age} days ago. Look again: an amended version may have been published.`, calculation: [`${today} - ${val(r, 'checkedOn')} = ${age} days (re-check after ${FRESH_DAYS})`] }];
  });
}

export function analyseWardCommittee(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const of = (t) => records.filter((r) => r.type === t);
  const wards = of('ward');
  const docs = of('document');
  const subs = of('submission').filter((s) => val(s, 'sentOn') && !['listed', 'notListed'].includes(val(s, 'outcome'))).map((s) => ({ id: `${s.id}-pending`, level: 'note', recordIds: [s.id], text: `The agenda suggestion sent on ${val(s, 'sentOn')} has no recorded outcome yet.`, calculation: [`${today} - ${val(s, 'sentOn')} = ${daysBetween(val(s, 'sentOn'), today)} days`] }));
  const out = [];
  if (!wards.length) out.push({ id: 'ward-missing', level: 'gap', text: 'No ward record yet. Add the ward as published, with the dates its boundaries are in force, so documents can be matched to it.' });
  return [
    ...out,
    ...wardFindings(wards, docs),
    ...meetingFindings(docs, wards, today),
    ...frequencyFindings(wards, docs, today),
    ...resolutionFindings(of('resolution'), today),
    ...subs,
    ...freshnessFindings(records, today),
  ];
}

export function routeWardCommittee(a = {}) {
  const bodies = {
    wardCommittee: ['Ward committee', 'The Constitution provides for wards committees in larger municipalities. Each State\'s municipal law and rules set their area, members, meetings and powers.'],
    areaSabha: ['Area sabha', 'Area sabhas exist only where a State\'s municipal law or rules create them. That law says who the members are and how often they meet.'],
    other: ['Another local committee', 'Find the order or rule that set the committee up; it says what the committee may discuss and how it records decisions.'],
  };
  const [title, text] = bodies[a.body] || ['The body is not settled yet', 'Ask the ward office which committee covers your area and under which State law.'];
  let uncertain = !bodies[a.body];
  const reasons = [];
  if (a.stateLaw === 'no') reasons.push('Look for the State municipal Act and its rules on India Code or the State\'s website. The municipal body\'s own website may publish the ward committee rules.');
  else if (a.stateLaw !== 'yes') uncertain = true;
  const aims = {
    track: 'Enter the resolution with where it was forwarded. Forwarded or answered is not the same as done; the workspace tracks only what is recorded.',
    submit: 'Use the agenda suggestion template only where the rules let residents propose items. Send it to the office the rules name and keep a dated copy.',
    records: 'Note where and when you looked for each notice and minutes. A document not found online may still exist at the ward office.',
  };
  if (aims[a.aim]) reasons.push(aims[a.aim]);
  else uncertain = true;
  return { title, text, reasons, uncertain };
}

const fresh = { id: 'checkedOn', label: 'When you last looked at this online', kind: 'date', help: 'Choose "Not applicable" for a paper copy.', states: ['na', 'unknown'] };

export default {
  slug: 'ward-committee-meeting-records',
  issue: 3181,
  title: 'Ward committee meeting agenda, minutes and representation records',
  summary: 'Keep ward committee or area sabha notices, agendas, minutes, attendance totals and resolutions with where each came from, follow a resolution\'s published referral and response without reading it as work done, and prepare an agenda suggestion where the rules allow it.',
  jurisdiction: 'India. Wards committees and area sabhas are set up under each State\'s municipal law and rules. No State law, rule, meeting frequency, notice period or quorum was checked.',
  reviewNote: 'A qualified person has not reviewed this workspace. Which committee covers a ward, what it may discuss, how often it meets and whether residents may propose agenda items depend on State law and local rules that this workspace does not hold.',
  intro: [
    'Enter the ward as published, then each meeting document with where it came from: an official record, a letter from the office, a community note or your own note. Official records and community notes are kept apart.',
    'Do not enter residents\' names, house numbers or phone numbers. Use the agenda template only where the rules let residents propose items.',
  ],
  persistence: 'device',
  evidence: true,
  evidenceNote: 'Photos of a notice board or a public site can be kept. Avoid faces, vehicle numbers and house numbers.',
  findingsNote: 'Worked out only from the records you entered. A missing record or a pending response is a question for the ward office, not a finding about anyone.',
  provenance: [
    { id: 'official', label: 'Official notice, minutes or website of the municipal body' },
    { id: 'office', label: 'Letter or reply from the office' },
    { id: 'community', label: 'Community note or report' },
    { id: 'own', label: 'Your own note' },
  ],
  questions: [
    { id: 'body', text: 'Which body is it?', options: [
      { id: 'wardCommittee', label: 'Ward committee of a municipal corporation or municipality' },
      { id: 'areaSabha', label: 'Area sabha or mohalla sabha' },
      { id: 'other', label: 'Another local committee' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'stateLaw', text: 'Have you found the State law or rules that set it up?', options: [
      { id: 'yes', label: 'Yes' },
      { id: 'no', label: 'Not yet' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'aim', text: 'What do you want to do?', options: [
      { id: 'track', label: 'Follow a resolution' },
      { id: 'submit', label: 'Suggest an agenda item' },
      { id: 'records', label: 'Find notices and minutes' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which body and rules may apply',
  route: routeWardCommittee,
  sections: [
    { id: 'template', title: 'Agenda suggestion template (where the rules allow it)', paragraphs: ['Write one suggestion per local issue. Keep it short and factual, and leave out anyone\'s personal details.'], items: [
      'Ward name or number, as in the published ward list',
      'Topic, in one line',
      'Where exactly: a street, landmark or public place, not a person\'s home',
      'Since when, and what you have seen, with dates',
      'What you ask the committee to consider',
      'Documents or photos attached, with hidden details removed',
      'Sent to (office named in the rules) and the date',
    ] },
  ],
  sources: [
    { id: 'lgd', label: 'Local Government Directory (LGD)', url: 'https://lgdirectory.gov.in/', checkedOn: CHECKED, covers: 'Official directory of local governments, with codes for urban local bodies and their wards and reports of changes to them.' },
    { id: 'code', label: 'India Code', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including State Acts where the State has added them, such as municipal Acts.' },
  ],
  steps: [
    { title: 'Find your ward and its code', what: 'Look up the municipal body and the ward in the Local Government Directory, and note the ward code and any change in its boundaries.', sources: ['lgd'] },
    { title: 'Find the law and rules', what: 'Find the State municipal Act and the rules on wards committees or area sabhas: who the members are, how often they meet and what they record.', sources: ['code'] },
    { title: 'Collect notices and minutes', what: 'Ask the ward office for the meeting notices, agendas, minutes and resolutions, or copy them from the notice board or website, with the date you saw them.', who: 'Ward office of the municipal body', sources: ['code'] },
    { title: 'Follow a resolution', what: 'Ask the ward office where a resolution was forwarded and for the reply. Record the dates; a reply is not proof that work was done.', who: 'Ward office or the department it was forwarded to', sources: ['code'] },
    { title: 'Suggest an agenda item', what: 'Where the rules allow it, send a short suggestion using the template to the office the rules name, and keep a dated copy.', who: 'Ward committee secretary or ward office', sources: ['code'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep together', items: ['Ward list or map with its date', 'Meeting notices and agendas', 'Minutes and lists of resolutions, with every amended version', 'Forwarding letters and replies', 'Your agenda suggestions with dates'] },
    { id: 'privacy', title: 'Before you share the packet', items: ['No resident\'s name, house number or phone number is in it', 'Community notes are marked as community notes', 'Photos have hidden details removed and show no faces'] },
  ],
  glossary: [
    { term: 'Ward committee', also: 'वार्ड समिति', meaning: 'A committee for one or more wards of a municipality, set up under State municipal law.' },
    { term: 'Area sabha', also: 'क्षेत्र सभा', meaning: 'A meeting of voters of a smaller area within a ward, in States whose law creates it.' },
    { term: 'Minutes', also: 'कार्यवृत्त', meaning: 'The written record of what was discussed and decided at a meeting.' },
    { term: 'Resolution', also: 'प्रस्ताव', meaning: 'A decision or recommendation recorded by the committee.' },
    { term: 'Quorum', also: 'गणपूर्ति', meaning: 'The least number of members who must be present for a meeting to go ahead, as the rules set it.' },
    { term: 'Delimitation', also: 'परिसीमन', meaning: 'Redrawing ward boundaries, which can change which ward an address falls in.' },
  ],
  recordTypes: [
    {
      id: 'ward',
      label: 'Ward record',
      plural: 'ward records',
      description: 'One entry per ward boundary period. A redrawn ward is a new entry.',
      provenance: ['official', 'office', 'own'],
      dates: [{ field: 'validFrom', label: 'Ward boundary in force' }],
      summary: (r) => `${val(r, 'wardName') || 'Ward'} from ${val(r, 'validFrom') || '?'}`,
      fields: [
        { id: 'kind', label: 'Body', kind: 'select', states: ['unknown'], options: [
          { id: 'wardCommittee', label: 'Ward committee' },
          { id: 'areaSabha', label: 'Area sabha' },
          { id: 'other', label: 'Another committee' },
        ] },
        { id: 'state', label: 'State', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'body', label: 'Municipal body', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'wardName', label: 'Ward name or number as published', kind: 'text', required: true, maxLength: 80 },
        { id: 'lgdCode', label: 'LGD ward code', kind: 'ref', maxLength: 20, states: ['unknown', 'na'] },
        { id: 'validFrom', label: 'Boundary in force from', kind: 'date', states: ['unknown'] },
        { id: 'validTo', label: 'Boundary in force until', kind: 'date', help: 'Choose "Not applicable" if it is still in force.', states: ['na', 'unknown'] },
        { id: 'rule', label: 'Rule or section that sets it up, as written', kind: 'text', maxLength: 200, states: ['unknown', 'blank'] },
        { id: 'meetingsPerYear', label: 'Meetings a year the rules mention', kind: 'number', min: 0, max: 366, states: ['unknown', 'blank', 'na'] },
        { id: 'noticeDays', label: 'Days of notice the rules mention', kind: 'number', min: 0, max: 90, states: ['unknown', 'blank', 'na'] },
        fresh,
      ],
    },
    {
      id: 'document',
      label: 'Meeting document',
      plural: 'meeting documents',
      description: 'One entry per document. An amended version is a new entry.',
      provenance: ['official', 'office', 'community', 'own'],
      compare: true,
      dates: [{ field: 'issuedOn', label: 'Document issued' }, { field: 'meetingOn', label: 'Meeting' }],
      summary: (r) => `${(DOC_LABEL[val(r, 'kind')] || 'Document').replace(/^./, (c) => c.toUpperCase())}${val(r, 'meetingOn') ? ` for ${val(r, 'meetingOn')}` : ''}`,
      fields: [
        { id: 'kind', label: 'What it is', kind: 'select', required: true, options: Object.entries(DOC_LABEL).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'ward', label: 'Ward, as in your ward record', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'meetingOn', label: 'Meeting date', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'issuedOn', label: 'Issued or signed on', kind: 'date', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'version', label: 'Version', kind: 'select', states: ['unknown'], options: [{ id: 'original', label: 'Original' }, { id: 'amended', label: 'Amended' }] },
        { id: 'attendanceTotal', label: 'Members present, as a total', kind: 'number', min: 0, help: 'A number only, never names.', states: ['na', 'unknown', 'blank'] },
        { id: 'membersTotal', label: 'Members on the committee, as published', kind: 'number', min: 0, states: ['na', 'unknown', 'blank'] },
        { id: 'where', label: 'Where it was published or got', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'page', label: 'Page or item number', kind: 'ref', maxLength: 30, states: ['na', 'unknown'] },
        fresh,
      ],
    },
    {
      id: 'resolution',
      label: 'Resolution',
      plural: 'resolutions',
      provenance: ['official', 'office', 'community', 'own'],
      dates: [{ field: 'meetingOn', label: 'Resolution passed' }, { field: 'forwardedOn', label: 'Resolution forwarded' }, { field: 'responseOn', label: 'Response recorded' }],
      summary: (r) => `Resolution ${val(r, 'number') || r.id}`,
      fields: [
        { id: 'number', label: 'Resolution number', kind: 'ref', maxLength: 30, states: ['unknown', 'blank'] },
        { id: 'meetingOn', label: 'Passed at the meeting on', kind: 'date', states: ['unknown'] },
        { id: 'subject', label: 'Subject, in a few words', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'forwardedTo', label: 'Forwarded to (office or department)', kind: 'text', maxLength: 120, states: ['unknown', 'na'] },
        { id: 'forwardedOn', label: 'Forwarded on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'forwardRef', label: 'Forwarding letter number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'response', label: 'Response recorded', kind: 'select', states: ['unknown'], options: [
          { id: 'none', label: 'None yet' },
          { id: 'acknowledged', label: 'Acknowledged' },
          { id: 'replied', label: 'Replied' },
          { id: 'actionReported', label: 'Reply reports action taken' },
          { id: 'declined', label: 'Reply says it was not taken up' },
        ] },
        { id: 'responseOn', label: 'Response dated', kind: 'date', states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'submission',
      label: 'Agenda suggestion',
      plural: 'agenda suggestions',
      provenance: ['own', 'community'],
      dates: [{ field: 'sentOn', label: 'Agenda suggestion sent' }],
      summary: (r) => `Suggestion: ${val(r, 'topic') || 'topic not known'}`,
      fields: [
        { id: 'topic', label: 'Topic, in one line', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'sentTo', label: 'Sent to (office)', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'sentOn', label: 'Sent on', kind: 'date', states: ['unknown'] },
        { id: 'ref', label: 'Acknowledgement number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'outcome', label: 'Outcome', kind: 'select', states: ['unknown'], options: [
          { id: 'notYet', label: 'Not known yet' },
          { id: 'listed', label: 'Listed on the agenda' },
          { id: 'notListed', label: 'Not listed' },
        ] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'communityNote',
      label: 'Community note',
      plural: 'community notes',
      description: 'What residents saw or said at a meeting. It is kept apart from official records.',
      provenance: ['community', 'own'],
      dates: [{ field: 'on', label: 'Community note' }],
      summary: (r) => `Community note ${val(r, 'on') || ''}`.trim(),
      fields: [
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'about', label: 'About', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'observed', label: 'What was seen or said', kind: 'longtext', help: 'Leave out names, house numbers and phone numbers.', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseWardCommittee,
  example: {
    title: 'an invented ward redrawn in 2026, with two meetings',
    today: '2026-12-11',
    records: [
      { type: 'ward', provenance: 'official', values: { kind: 'wardCommittee', state: 'Example State', body: 'Example Municipal Corporation', wardName: 'Ward 12 Example Nagar', lgdCode: 'EX-W-12', validFrom: '2015-01-01', validTo: '2025-12-31', rule: 'Ward committee rules, rule 4 (example)', meetingsPerYear: '12', noticeDays: '7', checkedOn: { state: 'na' } } },
      { type: 'ward', provenance: 'official', values: { kind: 'wardCommittee', state: 'Example State', body: 'Example Municipal Corporation', wardName: 'Ward 12 Example Nagar', lgdCode: 'EX-W-12A', validFrom: '2026-01-01', validTo: { state: 'na' }, rule: 'Ward committee rules, rule 4 (example)', meetingsPerYear: '12', noticeDays: '7', checkedOn: '2026-03-01' } },
      { type: 'document', provenance: 'official', values: { kind: 'notice', ward: 'Ward 12 Example Nagar', meetingOn: '2026-08-10', issuedOn: '2026-08-05', version: 'original', attendanceTotal: { state: 'na' }, membersTotal: { state: 'na' }, where: 'Ward office notice board', page: { state: 'na' }, checkedOn: { state: 'na' } } },
      { type: 'document', provenance: 'official', values: { kind: 'minutes', ward: 'Ward 12 Example Nagar', meetingOn: '2026-08-10', issuedOn: '2026-08-20', version: 'original', attendanceTotal: '9', membersTotal: '15', where: 'Corporation website', page: '1', checkedOn: '2026-08-25' } },
      { type: 'document', provenance: 'official', values: { kind: 'minutes', ward: 'Ward 12 Example Nagar', meetingOn: '2026-08-10', issuedOn: '2026-09-02', version: 'amended', attendanceTotal: '9', membersTotal: '15', where: 'Corporation website', page: '1', checkedOn: '2026-09-05' } },
      { type: 'document', provenance: 'official', values: { kind: 'notice', ward: 'Ward 12 Example Nagar', meetingOn: '2026-11-10', issuedOn: '2026-11-01', version: 'original', attendanceTotal: { state: 'na' }, membersTotal: { state: 'na' }, where: 'Ward office notice board', page: { state: 'na' }, checkedOn: { state: 'na' } } },
      { type: 'resolution', provenance: 'official', values: { number: 'R-7', meetingOn: '2026-08-10', subject: 'Streetlights on the market road', forwardedTo: 'Electrical department', forwardedOn: '2026-08-25', forwardRef: 'FWD-EXAMPLE-7', response: 'none', responseOn: { state: 'na' } } },
      { type: 'submission', provenance: 'own', values: { topic: 'Drain cleaning near the bus stop', sentTo: 'Ward committee secretary', sentOn: '2026-11-20', ref: { state: 'na' }, outcome: 'notYet' } },
    ],
  },
};
