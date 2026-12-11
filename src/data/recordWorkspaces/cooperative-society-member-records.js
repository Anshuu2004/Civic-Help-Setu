// Cooperative society member rights, AGM notice and election-record workspace (#3171).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
import { addDays, dayNumber, daysBetween, formatNumber, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Online records older than this are shown as worth re-checking. The workspace's own choice, not a legal limit. */
export const FRESH_DAYS = 180;

const ACT_LABEL = {
  stateAct: 'a State Cooperative Societies Act',
  multiState: 'the Multi-State Co-operative Societies Act, 2002',
};
const DOC_LABEL = {
  bylaws: 'bylaws',
  registration: 'registration record',
  agm: 'AGM notice',
  election: 'election notice',
  accounts: 'audited statement',
  minutes: 'minutes of a general meeting',
};
const KIND_LABEL = { agm: 'AGM notice', special: 'special general meeting notice', election: 'election programme', result: 'election result' };

/** Add whole calendar months to an ISO day, keeping the last day of a month when the month is shorter (31 Aug + 6 = 28 or 29 Feb). */
export function addMonths(iso, n) {
  const d = dayNumber(iso);
  if (d === null || !Number.isInteger(n)) return null;
  const [y, m, day] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** Days of notice between the notice date and the meeting: counted plainly, and as clear days (neither day counted). */
export function noticeDays(issuedOn, meetingOn) {
  const plain = daysBetween(issuedOn, meetingOn);
  if (plain === null) return null;
  return { plain, clear: Math.max(0, plain - 1) };
}

/** The day a bylaw version took effect: the Registrar's registration day, or the adoption day for the original bylaws. */
export function bylawEffective(bylaw) {
  const reg = val(bylaw, 'registeredOn');
  if (reg) return reg;
  if (stateOf(bylaw, 'registeredOn') === 'na') return val(bylaw, 'adoptedOn');
  return null;
}

/** The latest bylaw version in force on a day, by its effective date. */
export function bylawInForce(bylaws, day) {
  const inForce = bylaws.filter((b) => bylawEffective(b) && bylawEffective(b) <= day);
  inForce.sort((a, b) => (bylawEffective(a) < bylawEffective(b) ? -1 : bylawEffective(a) > bylawEffective(b) ? 1 : 0));
  return inForce.length ? inForce[inForce.length - 1] : null;
}

function byDate(field) {
  return (a, b) => {
    const x = val(a, field) || '';
    const y = val(b, field) || '';
    if (x === y) return a.id.localeCompare(b.id, 'en', { numeric: true });
    return x < y ? -1 : 1;
  };
}

function registrationFindings(regs, dated) {
  const out = [];
  if (!regs.length) {
    out.push({ id: 'registration-missing', level: 'gap', text: 'No registration record yet. The registration certificate names the Act the society is registered under and the Registrar\'s office, which decides where requests and complaints go.' });
    return out;
  }
  const sorted = [...regs].sort(byDate('from'));
  sorted.forEach((r, i) => {
    if (i === 0) return;
    const prev = sorted[i - 1];
    const from = val(r, 'from');
    if (!from) {
      out.push({ id: `${r.id}-change`, level: 'gap', recordIds: [prev.id, r.id], text: 'A second registration record has no date, so the workspace cannot tell which Registrar\'s office covers which documents.' });
      return;
    }
    const actChanged = val(prev, 'registeredUnder') && val(r, 'registeredUnder') && val(prev, 'registeredUnder') !== val(r, 'registeredUnder');
    const before = dated.filter((d) => d.day < from).length;
    out.push({
      id: `${r.id}-change`,
      level: actChanged ? 'check' : 'note',
      recordIds: [prev.id, r.id],
      text: actChanged
        ? `From ${from} the society's record names ${ACT_LABEL[val(r, 'registeredUnder')]} instead of ${ACT_LABEL[val(prev, 'registeredUnder')]}. Requests about events before and after that day may go to different Registrars, so ask the current Registrar which office holds the earlier records.`
        : `From ${from} the society's record names ${val(r, 'registrar') || 'another Registrar\'s office'}. Documents dated before that day were under ${val(prev, 'registrar') || 'the earlier office'}.`,
      calculation: [`Documents you entered dated before ${from}: ${before}`, `Documents dated on or after ${from}: ${dated.length - before}`],
    });
  });
  const first = val(sorted[0], 'from');
  if (first) {
    const early = dated.filter((d) => d.day < first);
    if (early.length) {
      out.push({ id: 'registration-before', level: 'check', recordIds: early.map((d) => d.id), text: `${early.length} document${early.length === 1 ? ' is' : 's are'} dated before the first registration date you entered (${first}). Check the dates, or add the earlier registration record.` });
    }
  }
  return out;
}

function bylawFindings(bylaws) {
  const out = [];
  for (const b of bylaws) {
    const adopted = val(b, 'adoptedOn');
    const reg = val(b, 'registeredOn');
    const st = stateOf(b, 'registeredOn');
    if (adopted && !reg && st !== 'na') {
      out.push({ id: `${b.id}-unregistered`, level: 'check', recordIds: [b.id], text: `The amendment "${val(b, 'version')}" was adopted on ${adopted}, but you have no date on which the Registrar registered it. In many States an amendment takes effect only once the Registrar registers it; your State Act says. Until a date is known, this workspace keeps using the earlier version.` });
    }
    if (adopted && reg && reg < adopted) {
      out.push({ id: `${b.id}-order`, level: 'check', recordIds: [b.id], text: `For "${val(b, 'version')}" the registration date (${reg}) is before the adoption date (${adopted}). Check both dates on the documents.`, calculation: [`${reg} - ${adopted} = ${daysBetween(adopted, reg)} days`] });
    }
  }
  return out;
}

function noticeFinding(n, bylaws) {
  const issued = val(n, 'issuedOn');
  const meeting = val(n, 'meetingOn');
  const name = `${KIND_LABEL[val(n, 'kind')] || 'notice'} for ${meeting || 'an unknown date'}`;
  if (!issued || !meeting) return { id: `${n.id}-notice`, level: 'gap', recordIds: [n.id], text: `The notice period of the ${name} cannot be counted because the ${!issued ? 'notice date' : 'meeting date'} is not known.` };
  const d = noticeDays(issued, meeting);
  const lines = [`${meeting} - ${issued} = ${d.plain} days`, `Clear days (neither the notice day nor the meeting day counted) = ${d.clear}`];
  if (d.plain < 0) return { id: `${n.id}-notice`, level: 'check', recordIds: [n.id], text: `The ${name} is dated after the meeting. Check both dates on the notice.`, calculation: lines };
  const bylaw = bylawInForce(bylaws, meeting);
  const need = bylaw ? val(bylaw, 'noticeDays') : null;
  if (need === null) {
    return { id: `${n.id}-notice`, level: 'gap', recordIds: [n.id], text: `The ${name} gave ${d.plain} days' notice. No bylaw version in force on ${meeting} with a notice period is in your records, so it cannot be compared.`, calculation: lines };
  }
  const how = val(bylaw, 'noticeCount');
  lines.push(`Bylaws in force on ${meeting}: "${val(bylaw, 'version')}" ask for ${formatNumber(need)} days${how === 'clear' ? ' (clear days)' : how === 'plain' ? ' (counted from the notice date)' : ' (how they are counted is not recorded)'}`);
  const counted = how === 'clear' ? d.clear : how === 'plain' ? d.plain : null;
  if (counted === null) {
    if (d.clear >= need) return { id: `${n.id}-notice`, level: 'note', recordIds: [n.id, bylaw.id], text: `The ${name} gave at least the ${formatNumber(need)} days the bylaws ask for, however the days are counted.`, calculation: lines };
    if (d.plain < need) return { id: `${n.id}-notice`, level: 'check', recordIds: [n.id, bylaw.id], text: `The ${name} gave fewer days than the ${formatNumber(need)} the bylaws ask for, however the days are counted. Ask the society how and when the notice was sent; a notice may also have been sent earlier by another means.`, calculation: lines };
    return { id: `${n.id}-notice`, level: 'gap', recordIds: [n.id, bylaw.id], text: `Whether the ${name} gave the ${formatNumber(need)} days the bylaws ask for depends on whether they count clear days. Record how the bylaws count the days.`, calculation: lines };
  }
  if (counted >= need) return { id: `${n.id}-notice`, level: 'note', recordIds: [n.id, bylaw.id], text: `The ${name} gave ${counted} days counted as the bylaws say, which meets the ${formatNumber(need)} days they ask for.`, calculation: lines };
  return { id: `${n.id}-notice`, level: 'check', recordIds: [n.id, bylaw.id], text: `The ${name} gave ${counted} days counted as the bylaws say, fewer than the ${formatNumber(need)} they ask for. Ask the society how and when the notice was sent; a notice may also have been sent earlier by another means.`, calculation: lines };
}

/** An election programme is counted, not compared: its timetable comes from the State's cooperative election rules or authority. */
export function electionFinding(n) {
  const d = noticeDays(val(n, 'issuedOn'), val(n, 'meetingOn'));
  if (!d) return { id: `${n.id}-notice`, level: 'gap', recordIds: [n.id], text: 'The days between the election programme and the poll cannot be counted because a date is not known.' };
  return { id: `${n.id}-notice`, level: 'note', recordIds: [n.id], text: `The election programme dated ${val(n, 'issuedOn')} came ${d.plain} days before the poll on ${val(n, 'meetingOn')}. Election timetables are set by the State's cooperative election rules or election authority, which this workspace does not hold.`, calculation: [`${val(n, 'meetingOn')} - ${val(n, 'issuedOn')} = ${d.plain} days`] };
}

function agmFindings(statements, notices, bylaws, today) {
  const out = [];
  const agms = notices.filter((n) => val(n, 'kind') === 'agm' && val(n, 'meetingOn'));
  for (const s of statements) {
    const end = val(s, 'yearEnd');
    if (!end) continue;
    const bylaw = bylawInForce(bylaws, addDays(end, 1)) || bylawInForce(bylaws, end);
    const months = bylaw ? val(bylaw, 'agmMonths') : null;
    if (months === null || !Number.isInteger(months)) {
      out.push({ id: `${s.id}-agm`, level: 'gap', recordIds: [s.id], text: `The audited statement for the year ended ${end} is in your records, but no bylaw version gives the number of whole months within which the AGM is held, so the AGM date cannot be compared.` });
      continue;
    }
    const due = addMonths(end, months);
    const lines = [`${end} + ${months} months = ${due}`];
    const after = agms.filter((n) => val(n, 'meetingOn') > end).sort(byDate('meetingOn'));
    if (after.length) {
      const m = val(after[0], 'meetingOn');
      lines.push(`AGM in your records after the year end: ${m}`, `${m} - ${due} = ${daysBetween(due, m)} days`);
      out.push({
        id: `${s.id}-agm`,
        level: m <= due ? 'note' : 'check',
        recordIds: [s.id, after[0].id],
        text: m <= due
          ? `The first AGM in your records after the year ended ${end} was on ${m}, within the ${months} months the bylaws mention.`
          : `The first AGM in your records after the year ended ${end} was on ${m}, after the ${months} months the bylaws mention. Your Act may allow an extension by the Registrar; ask the society whether one was given.`,
        calculation: lines,
      });
    } else if (today > due) {
      out.push({ id: `${s.id}-agm`, level: 'gap', recordIds: [s.id], text: `No AGM notice after the year ended ${end} is in your records, and the ${months} months the bylaws mention ended on ${due}. That is a gap in the papers you hold, not proof that no meeting was held. Ask the society for the notice and minutes.`, calculation: lines });
    } else {
      out.push({ id: `${s.id}-agm`, level: 'note', recordIds: [s.id], text: `For the year ended ${end}, the ${months} months the bylaws mention run until ${due}.`, calculation: [...lines, `${due} - ${today} = ${daysBetween(today, due)} days from today`] });
    }
    const placed = val(s, 'placedOn');
    const audit = val(s, 'auditDate');
    if (placed && audit && placed < audit) {
      out.push({ id: `${s.id}-placed`, level: 'check', recordIds: [s.id], text: `The statement for the year ended ${end} is recorded as placed before the meeting on ${placed}, before the audit report date ${audit}. Check both dates.` });
    }
  }
  return out;
}

const HELD_TYPE = {
  bylaws: (r) => r.type === 'bylaw',
  registration: (r) => r.type === 'registration',
  agm: (r) => r.type === 'notice' && val(r, 'kind') === 'agm',
  election: (r) => r.type === 'notice' && ['election', 'result'].includes(val(r, 'kind')),
  accounts: (r) => r.type === 'statement',
  minutes: () => false,
};

function searchFindings(searches, records) {
  const out = [];
  for (const s of searches) {
    if (val(s, 'found') !== 'notFound' && val(s, 'found') !== 'unclear') continue;
    const what = val(s, 'lookedFor');
    const where = val(s, 'where') || 'the place you looked';
    const held = records.filter((r) => (HELD_TYPE[what] || (() => false))(r));
    if (held.length) {
      out.push({ id: `${s.id}-search`, level: 'note', recordIds: [s.id, ...held.map((r) => r.id)], text: `You did not find the ${DOC_LABEL[what]} at ${where}${val(s, 'on') ? ` on ${val(s, 'on')}` : ''}, but you hold ${held.length === 1 ? 'a copy' : `${held.length} copies`} from another source.` });
    } else {
      out.push({ id: `${s.id}-search`, level: 'gap', recordIds: [s.id], text: `You did not find the ${DOC_LABEL[what]} at ${where}${val(s, 'on') ? ` on ${val(s, 'on')}` : ''}. That shows only that it was not online there on that day. It is not proof that the society did not prepare, file or publish it. Ask the society or the Registrar's office for a copy.` });
    }
  }
  return out;
}

/** Records looked at online more than FRESH_DAYS ago (or dated in the future) are listed for a fresh look. */
export function freshnessFindings(records, today) {
  const out = [];
  for (const r of records) {
    const seen = val(r, 'checkedOn');
    if (!seen) continue;
    const age = daysBetween(seen, today);
    if (age === null) continue;
    if (age < 0) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `A record says you looked at it on ${seen}, which is after today. Check the date.` });
    else if (age > FRESH_DAYS) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `You last looked at this ${r.type === 'bylaw' ? 'bylaw version' : r.type} online ${age} days ago. Look again: a newer version may have been published.`, calculation: [`${today} - ${seen} = ${age} days (re-check after ${FRESH_DAYS})`] });
  }
  return out;
}

function requestFindings(requests, today) {
  return requests.filter((r) => val(r, 'sentOn')).map((r) => {
    const sent = val(r, 'sentOn');
    const reply = val(r, 'replyOn');
    if (reply) return { id: `${r.id}-reply`, level: 'note', recordIds: [r.id], text: `A reply came ${daysBetween(sent, reply)} days after the request sent on ${sent}.`, calculation: [`${reply} - ${sent} = ${daysBetween(sent, reply)} days`] };
    const waited = daysBetween(sent, today);
    return { id: `${r.id}-reply`, level: 'note', recordIds: [r.id], text: `No reply is recorded for the request sent on ${sent}: ${waited} days so far. The Act, the bylaws or the RTI Act may set a time for a reply; check the one that applies before following up.`, calculation: [`${today} - ${sent} = ${waited} days`] };
  });
}

export function analyseCooperative(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const regs = records.filter((r) => r.type === 'registration');
  const bylaws = records.filter((r) => r.type === 'bylaw');
  const notices = records.filter((r) => r.type === 'notice');
  const statements = records.filter((r) => r.type === 'statement');
  const searches = records.filter((r) => r.type === 'search');
  const requests = records.filter((r) => r.type === 'request');
  const dated = [
    ...notices.map((n) => ({ id: n.id, day: val(n, 'issuedOn') || val(n, 'meetingOn') })),
    ...statements.map((s) => ({ id: s.id, day: val(s, 'yearEnd') })),
    ...requests.map((q) => ({ id: q.id, day: val(q, 'sentOn') })),
  ].filter((d) => d.day);
  return [
    ...registrationFindings(regs, dated),
    ...bylawFindings(bylaws),
    ...notices.filter((n) => ['agm', 'special'].includes(val(n, 'kind'))).map((n) => noticeFinding(n, bylaws)),
    ...notices.filter((n) => val(n, 'kind') === 'election').map(electionFinding),
    ...agmFindings(statements, notices, bylaws, today),
    ...searchFindings(searches, records),
    ...freshnessFindings(records, today),
    ...requestFindings(requests, today),
  ];
}

export function routeCooperative(a = {}) {
  const reasons = [];
  let uncertain = false;
  let title;
  let text;
  if (a.area === 'many') {
    title = 'Central Registrar of Cooperative Societies';
    text = 'A society registered as a multi-State society comes under the Multi-State Co-operative Societies Act, 2002 and the Central Registrar. Its registration certificate confirms this.';
  } else if (a.area === 'one') {
    title = 'Registrar of Cooperative Societies of your State';
    text = 'A society working in one State is usually registered under that State\'s Cooperative Societies Act. Its Registrar often works through a district or assistant registrar\'s office for the society\'s area; the registration certificate names it.';
  } else {
    uncertain = true;
    title = 'The Registrar is not settled yet';
    text = 'Look at the registration certificate or the society\'s letterhead: it names the Act the society is registered under and the Registrar\'s office.';
  }
  const cat = {
    housing: 'Many States have separate rules or model bylaws for housing societies. Check which ones your society adopted.',
    credit: 'If the society is a cooperative bank, the Reserve Bank of India also regulates its banking business, so questions about deposits or loans may have a separate route.',
    dairy: 'Dairy and other producers\' societies are often members of a district union or State federation, but the Registrar still keeps the society\'s registration.',
    other: 'The category in the registration certificate decides which part of the Act, rules and model bylaws applies.',
  };
  if (cat[a.category]) reasons.push(cat[a.category]);
  else uncertain = true;
  const concern = {
    inspect: 'Ask the society in writing first. The Act and the bylaws say which records a member may inspect or copy, and any fee.',
    meeting: 'Add the notice and the bylaw version below: the workspace counts the notice days and compares them with the bylaws.',
    complaint: 'A complaint about how the society is run usually goes to the Registrar\'s office. Disputes between members and the society may go to the arbitration or tribunal route your Act sets.',
  };
  if (concern[a.concern]) reasons.push(concern[a.concern]);
  else uncertain = true;
  return { title, text, reasons, uncertain };
}

const fresh = { id: 'checkedOn', label: 'When you last looked at this online', kind: 'date', help: 'Choose "Not applicable" for a paper copy.', states: ['na', 'unknown'] };

export default {
  slug: 'cooperative-society-member-records',
  issue: 3171,
  title: 'Cooperative society member records, AGM notices and election records',
  summary: 'Keep a member\'s own chronology of a housing, credit, dairy or other cooperative society: registration, bylaw versions, AGM and election notices, audited statements and requests. It works out notice days and AGM timing, tracks changes of Registrar, and keeps "not found online" apart from "not prepared".',
  jurisdiction: 'India. Most societies come under a State Cooperative Societies Act and its rules; multi-State societies come under the Multi-State Co-operative Societies Act, 2002. No State Act, rule, model bylaw, fee or time limit was checked.',
  reviewNote: 'A qualified person has not reviewed this workspace. Member rights to inspect records, notice periods, AGM timing and complaint routes are set by each State Act, its rules and the society\'s bylaws, which this workspace does not hold. Have the routes checked before relying on them.',
  intro: [
    'Enter what the documents you hold say: the registration certificate, each bylaw version, meeting and election notices, audited statements and the requests you sent. Mark a value as not known, blank or unreadable instead of guessing.',
    'Never enter other members\' names, the member register or anyone\'s contact details. Attendance is kept as a total only.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the documents you entered. A short notice or a missing copy is a question to ask the society or the Registrar, not a finding that anyone did wrong.',
  provenance: [
    { id: 'registrar', label: 'Registrar\'s certificate, register extract or order' },
    { id: 'portal', label: 'Official online portal or website' },
    { id: 'society', label: 'Notice or document from the society' },
    { id: 'own', label: 'Your own note' },
  ],
  questions: [
    { id: 'area', text: 'Where does the society work?', options: [
      { id: 'one', label: 'Only in one State' },
      { id: 'many', label: 'In more than one State (a multi-State society)' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'category', text: 'What kind of society is it?', options: [
      { id: 'housing', label: 'Housing' },
      { id: 'credit', label: 'Credit society or cooperative bank' },
      { id: 'dairy', label: 'Dairy or other producers\' society' },
      { id: 'other', label: 'Another kind' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'concern', text: 'What do you want to do first?', options: [
      { id: 'inspect', label: 'See a document such as the bylaws, accounts or minutes' },
      { id: 'meeting', label: 'Understand an AGM or election notice' },
      { id: 'complaint', label: 'Complain about how the society is run' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which Registrar and route may apply',
  route: routeCooperative,
  sources: [
    { id: 'code', label: 'India Code', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts. It publishes the Multi-State Co-operative Societies Act, 2002, and State Acts, including State Cooperative Societies Acts, where the State has added them.' },
    { id: 'rti', label: 'RTI Online', url: 'https://rtionline.gov.in/', checkedOn: CHECKED, covers: 'Portal for Right to Information requests and first appeals to central public authorities. A State Registrar\'s office takes RTI requests through the State\'s own arrangements.' },
    { id: 'cic', label: 'Central Information Commission', url: 'https://cic.gov.in/', checkedOn: CHECKED, covers: 'Hears second appeals and complaints under the Right to Information Act about central public authorities, and publishes guidance on filing them.' },
    { id: 'pg', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'Central portal for grievances to ministries and departments of the Government of India.' },
  ],
  steps: [
    { title: 'Find the Act and the Registrar', what: 'Read the registration certificate: it names the Act the society is registered under and the Registrar\'s office. Find that Act, its rules and your bylaws.', sources: ['code'] },
    { title: 'Ask the society in writing', what: 'Write to the secretary or managing committee asking to inspect or get copies of the records you need, such as the bylaws, the AGM notice and minutes, or the audited statement. Keep a dated copy of your letter.', who: 'Society secretary or managing committee', sources: ['code'] },
    { title: 'Ask the Registrar\'s office for records it holds', what: 'Registration details, registered bylaw amendments and filed statements are often held by the Registrar\'s office, which is a public authority. For the Central Registrar use RTI Online; for a State Registrar use the State\'s RTI arrangements.', who: 'Public information officer of the Registrar\'s office', sources: ['rti', 'cic'] },
    { title: 'Complain to the Registrar', what: 'A complaint about how the society is run, its meetings or its elections usually goes to the Registrar\'s office named in the certificate. Attach the packet from this page.', who: 'Registrar, district or assistant registrar', sources: ['code'] },
    { title: 'Disputes and appeals under the Act', what: 'Disputes between members and the society, and appeals against the Registrar\'s orders, follow the arbitration, appeal or tribunal route your Act sets, within its time limits.', who: 'Authority named in the Act', sources: ['code'] },
    { title: 'Central grievance portal', what: 'For a multi-State society, a grievance about the Central Registrar\'s handling of a matter can be raised on CPGRAMS.', who: 'Government of India', sources: ['pg'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep together', items: ['Registration certificate or registration details', 'Every bylaw version you have, with the amendment registration letters', 'AGM and special meeting notices with the envelope, message or notice-board photo that shows when they came', 'Election programme and result notices', 'Audited statements and audit reports for recent years', 'Your requests to the society or Registrar, with replies and reference numbers'] },
    { id: 'privacy', title: 'Before you share the packet', items: ['No other member\'s name, flat number or contact details are in your notes', 'Attendance is written only as a total', 'Private notes are marked private and left out of the packet'] },
  ],
  glossary: [
    { term: 'Bylaws', also: 'उपविधि', meaning: 'The society\'s own rules, registered with the Registrar. An amendment adopted by the general body usually needs the Registrar\'s registration.' },
    { term: 'Annual general meeting (AGM)', also: 'वार्षिक आम सभा', meaning: 'The yearly meeting of all members, where the audited accounts are usually placed.' },
    { term: 'Registrar of Cooperative Societies', also: 'सहकारी समितियों के रजिस्ट्रार', meaning: 'The government officer who registers societies and their bylaws and hears many complaints about them.' },
    { term: 'Multi-State cooperative society', meaning: 'A society whose area covers more than one State, registered with the Central Registrar.' },
    { term: 'Audited statement', also: 'अंकेक्षित लेखा', meaning: 'The yearly accounts checked by an auditor, with the audit report.' },
    { term: 'Managing committee', also: 'प्रबंध समिति', meaning: 'The elected body that runs the society between general meetings.' },
    { term: 'Clear days', meaning: 'A way of counting notice in which neither the day the notice is given nor the meeting day is counted.' },
  ],
  recordTypes: [
    {
      id: 'registration',
      label: 'Registration record',
      plural: 'registration records',
      description: 'One entry for the first registration and one for each later change of Registrar, Act or area.',
      provenance: ['registrar', 'portal', 'society', 'own'],
      dates: [{ field: 'from', label: 'Registration in force' }],
      summary: (r) => `Registration from ${val(r, 'from') || 'an unknown date'}${val(r, 'registrar') ? ` (${val(r, 'registrar')})` : ''}`,
      fields: [
        { id: 'society', label: 'Society name as registered', kind: 'text', maxLength: 160, states: ['unknown', 'unreadable'] },
        { id: 'registeredUnder', label: 'Registered under', kind: 'select', states: ['unknown', 'unreadable'], options: [
          { id: 'stateAct', label: 'A State Cooperative Societies Act' },
          { id: 'multiState', label: 'Multi-State Co-operative Societies Act, 2002' },
        ] },
        { id: 'category', label: 'Category in the certificate', kind: 'select', states: ['unknown', 'unreadable'], options: [
          { id: 'housing', label: 'Housing' },
          { id: 'credit', label: 'Credit or banking' },
          { id: 'dairy', label: 'Dairy or producers' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'registrar', label: 'Registrar\'s office named', kind: 'text', maxLength: 160, help: 'For example "Deputy Registrar, North district". An office, not a person\'s name.', states: ['unknown', 'blank'] },
        { id: 'regRef', label: 'Registration number of the society', kind: 'ref', maxLength: 60, states: ['unknown', 'unreadable'] },
        { id: 'from', label: 'In force from (registration date, or the date of the change)', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'change', label: 'What this record shows', kind: 'select', states: ['unknown'], options: [
          { id: 'registered', label: 'First registration' },
          { id: 'transfer', label: 'Change of Registrar office or area' },
          { id: 'conversion', label: 'Change to or from a multi-State society' },
          { id: 'merger', label: 'Amalgamation or division' },
          { id: 'other', label: 'Other change' },
        ] },
        fresh,
      ],
    },
    {
      id: 'bylaw',
      label: 'Bylaw version',
      plural: 'bylaw versions',
      description: 'One entry for the original bylaws and one for each amendment. Copy the numbers exactly as the bylaws or the Act give them.',
      provenance: ['registrar', 'portal', 'society', 'own'],
      compare: true,
      dates: [{ field: 'adoptedOn', label: 'Bylaws adopted' }, { field: 'registeredOn', label: 'Bylaw amendment registered' }],
      summary: (r) => `Bylaws: ${val(r, 'version') || r.id}`,
      fields: [
        { id: 'version', label: 'Version or amendment name', kind: 'text', required: true, maxLength: 120, help: 'For example "Original bylaws" or "Amendment adopted at the 2024 AGM".' },
        { id: 'adoptedOn', label: 'Adopted by the general body on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'registeredOn', label: 'Registered by the Registrar on', kind: 'date', help: 'Choose "Not applicable" for the original bylaws registered with the society.', states: ['unknown', 'blank', 'na'] },
        { id: 'noticeDays', label: 'Notice for a general meeting, in days', kind: 'number', min: 0, max: 365, states: ['unknown', 'blank'] },
        { id: 'noticeCount', label: 'How the bylaws count those days', kind: 'select', states: ['unknown', 'blank'], options: [
          { id: 'clear', label: 'Clear days (the notice day and meeting day are not counted)' },
          { id: 'plain', label: 'Counted from the notice date' },
        ] },
        { id: 'agmMonths', label: 'AGM held within this many months after the year ends', kind: 'number', min: 0, max: 24, help: 'As the Act or bylaws state it, in whole months.', states: ['unknown', 'blank'] },
        { id: 'inspection', label: 'What the bylaws say about members inspecting records', kind: 'longtext', help: 'Copy the words, with the bylaw number.', states: ['unknown', 'blank'] },
        fresh,
      ],
    },
    {
      id: 'notice',
      label: 'Meeting or election notice',
      plural: 'meeting and election notices',
      provenance: ['society', 'portal', 'registrar', 'own'],
      dates: [{ field: 'issuedOn', label: 'Notice issued' }, { field: 'meetingOn', label: 'Meeting, poll or result' }],
      summary: (r) => `${(KIND_LABEL[val(r, 'kind')] || 'Notice').replace(/^./, (c) => c.toUpperCase())}${val(r, 'meetingOn') ? ` for ${val(r, 'meetingOn')}` : ''}`,
      fields: [
        { id: 'kind', label: 'What it is', kind: 'select', required: true, options: [
          { id: 'agm', label: 'AGM notice' },
          { id: 'special', label: 'Special general meeting notice' },
          { id: 'election', label: 'Election programme or schedule' },
          { id: 'result', label: 'Election result' },
        ] },
        { id: 'issuedOn', label: 'Notice dated or sent on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'meetingOn', label: 'Meeting, poll or result date', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'agendaAccounts', label: 'Agenda includes the audited accounts', kind: 'yesno', states: ['unknown', 'na'] },
        { id: 'attendance', label: 'Members present, as a total from the minutes', kind: 'number', min: 0, help: 'A number only. Never copy names from the attendance sheet.', states: ['unknown', 'blank', 'na'] },
        { id: 'ref', label: 'Notice reference', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
        fresh,
      ],
    },
    {
      id: 'statement',
      label: 'Audited statement',
      plural: 'audited statements',
      provenance: ['society', 'registrar', 'portal', 'own'],
      dates: [{ field: 'yearEnd', label: 'Financial year ended' }, { field: 'auditDate', label: 'Audit report signed' }],
      summary: (r) => `Audited statement, year ended ${val(r, 'yearEnd') || 'unknown'}`,
      fields: [
        { id: 'yearEnd', label: 'Financial year ended on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'auditDate', label: 'Audit report signed on', kind: 'date', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'auditClass', label: 'Audit class or grade, if printed', kind: 'text', maxLength: 40, states: ['unknown', 'blank', 'na'] },
        { id: 'placedOn', label: 'Placed before the general meeting on', kind: 'date', states: ['unknown', 'na'] },
        fresh,
      ],
    },
    {
      id: 'search',
      label: 'Online search',
      plural: 'online searches',
      description: 'Where and when you looked for a document online. "Not found" is kept apart from "not prepared".',
      provenance: ['own'],
      dates: [{ field: 'on', label: 'Searched online' }],
      summary: (r) => `Looked for the ${DOC_LABEL[val(r, 'lookedFor')] || 'document'}: ${val(r, 'found') === 'found' ? 'found' : val(r, 'found') === 'notFound' ? 'not found' : 'unclear'}`,
      fields: [
        { id: 'lookedFor', label: 'Document you looked for', kind: 'select', required: true, options: Object.entries(DOC_LABEL).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'where', label: 'Where you looked (portal or page name)', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'on', label: 'Searched on', kind: 'date', states: ['unknown'] },
        { id: 'found', label: 'Result', kind: 'select', required: true, options: [
          { id: 'found', label: 'Found' },
          { id: 'notFound', label: 'Not found' },
          { id: 'unclear', label: 'The page did not load or was unclear' },
        ] },
      ],
    },
    {
      id: 'request',
      label: 'Request or complaint',
      plural: 'requests and complaints',
      provenance: ['own', 'society', 'registrar'],
      dates: [{ field: 'sentOn', label: 'Request sent' }, { field: 'replyOn', label: 'Reply received' }],
      summary: (r) => ({ inspect: 'Request to inspect or copy records', rti: 'RTI request', complaint: 'Complaint to the Registrar', dispute: 'Dispute or appeal', other: 'Request' }[val(r, 'kind')] || 'Request'),
      fields: [
        { id: 'kind', label: 'What it was', kind: 'select', required: true, options: [
          { id: 'inspect', label: 'Request to the society to inspect or copy records' },
          { id: 'rti', label: 'RTI request to the Registrar\'s office' },
          { id: 'complaint', label: 'Complaint to the Registrar' },
          { id: 'dispute', label: 'Dispute or appeal under the Act' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'to', label: 'Sent to (office or post, not a person\'s name)', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'sentOn', label: 'Sent on', kind: 'date', states: ['unknown'] },
        { id: 'ref', label: 'Reference number', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'replyOn', label: 'Reply received on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseCooperative,
  example: {
    title: 'an invented housing society that moved to a new registrar office',
    today: '2026-12-11',
    records: [
      { type: 'registration', provenance: 'registrar', values: { society: 'Example Nagar Cooperative Housing Society', registeredUnder: 'stateAct', category: 'housing', registrar: 'Assistant Registrar, Old Ward office', regRef: 'EXAMPLE-HSG-0001', from: '2001-06-15', change: 'registered', checkedOn: { state: 'na' } } },
      { type: 'registration', provenance: 'portal', values: { society: 'Example Nagar Cooperative Housing Society', registeredUnder: 'stateAct', category: 'housing', registrar: 'Deputy Registrar, New District office', regRef: 'EXAMPLE-HSG-0001', from: '2024-04-01', change: 'transfer', checkedOn: '2025-01-10' } },
      { type: 'bylaw', provenance: 'society', values: { version: 'Original bylaws', adoptedOn: '2001-06-15', registeredOn: { state: 'na' }, noticeDays: '14', noticeCount: 'clear', agmMonths: '6', inspection: 'Bylaw 12: a member may inspect the bylaws, minutes and audited accounts at the office.', checkedOn: { state: 'na' } } },
      { type: 'bylaw', provenance: 'society', values: { version: 'Amendment adopted at the 2024 AGM', adoptedOn: '2024-09-29', registeredOn: { state: 'unknown' }, noticeDays: '7', noticeCount: 'clear', agmMonths: '6', checkedOn: { state: 'na' } } },
      { type: 'statement', provenance: 'society', values: { yearEnd: '2025-03-31', auditDate: '2025-08-10', auditClass: 'B', placedOn: '2025-09-28', checkedOn: { state: 'na' } } },
      { type: 'notice', provenance: 'society', values: { kind: 'agm', issuedOn: '2025-09-16', meetingOn: '2025-09-28', agendaAccounts: 'yes', attendance: '64', ref: 'AGM-EXAMPLE-2025', checkedOn: { state: 'na' } } },
      { type: 'search', provenance: 'own', values: { lookedFor: 'minutes', where: 'the State cooperative department website', on: '2026-10-01', found: 'notFound' } },
      { type: 'request', provenance: 'own', values: { kind: 'inspect', to: 'Society secretary', sentOn: '2026-10-05', ref: 'LETTER-EXAMPLE-1', replyOn: { state: 'na' } } },
    ],
  },
};
