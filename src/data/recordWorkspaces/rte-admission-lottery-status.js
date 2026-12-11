// RTE reserved-seat admission lottery, school allotment and appeal status explainer (#3177).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// It never predicts selection and never collects a child's name, address or category documents.
import { daysBetween, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Statuses from different sources within this many days are compared with each other. */
export const NEAR_DAYS = 7;

export const STAGES = ['application', 'lottery', 'allotment', 'verification', 'admission', 'appeal'];
const STAGE_LABEL = { application: 'Application', lottery: 'Lottery', allotment: 'School allotment', verification: 'Document verification', admission: 'Admission at the school', appeal: 'Appeal or grievance' };

export const STATUS = {
  submitted: ['application', 'Application submitted'],
  correctionAsked: ['application', 'Asked to correct the application'],
  selected: ['lottery', 'Selected in the lottery'],
  waitlisted: ['lottery', 'Waitlisted'],
  notSelected: ['lottery', 'Not selected in this round'],
  allotted: ['allotment', 'School allotted'],
  docsVerified: ['verification', 'Documents verified'],
  docsQuery: ['verification', 'Documents queried at verification'],
  admitted: ['admission', 'Admitted'],
  refused: ['admission', 'Admission refused by the school'],
  appealFiled: ['appeal', 'Appeal or grievance filed'],
  appealDecided: ['appeal', 'Appeal or grievance decided'],
};
const SOURCE_LABEL = { portal: 'published on the official portal or list', office: 'told or written by the education office', school: 'told or written by the school', own: 'your own note' };

export function stageOf(status) {
  const s = STATUS[val(status, 'status')];
  return s ? s[0] : null;
}
function statusLabel(r) {
  const s = STATUS[val(r, 'status')];
  return s ? s[1] : 'Status not known';
}
const norm = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

function byDay(field) {
  return (a, b) => {
    const x = val(a, field) || '';
    const y = val(b, field) || '';
    if (x === y) return a.id.localeCompare(b.id, 'en', { numeric: true });
    return x < y ? -1 : 1;
  };
}

/** Schedules for one State, year, stage and round, newest notice last. */
export function scheduleVersions(schedules, s) {
  const key = (x) => [norm(val(x, 'state')), norm(val(x, 'year')), val(x, 'stage'), val(x, 'round') ?? ''].join('|');
  const k = key(s);
  const list = schedules.filter((x) => key(x) === k);
  const undated = list.filter((x) => !val(x, 'issuedOn'));
  const dated = list.filter((x) => val(x, 'issuedOn')).sort(byDay('issuedOn'));
  return { list: [...undated, ...dated], undated, current: [...undated, ...dated].pop() };
}

function scheduleFindings(schedules, today) {
  const out = [];
  const done = new Set();
  for (const s of schedules) {
    const v = scheduleVersions(schedules, s);
    if (done.has(v.current.id)) continue;
    done.add(v.current.id);
    const c = v.current;
    const name = `${STAGE_LABEL[val(c, 'stage')] || 'Stage'}${val(c, 'round') ? ` (round ${val(c, 'round')})` : ''} for ${val(c, 'year') || 'the year'}`;
    if (v.list.length > 1) {
      if (v.undated.length) {
        out.push({ id: `${c.id}-revised`, level: 'gap', recordIds: v.list.map((x) => x.id), text: `There are ${v.list.length} schedules for the ${name}, and not all have an issue date, so the workspace cannot tell which is the latest.` });
      } else {
        const prev = v.list[v.list.length - 2];
        out.push({ id: `${c.id}-revised`, level: 'note', recordIds: v.list.map((x) => x.id), text: `The schedule for the ${name} was revised. The notice issued ${val(c, 'issuedOn')} is used; keep both.`, calculation: [`Earlier (issued ${val(prev, 'issuedOn')}): ${val(prev, 'opensOn') || '?'} to ${val(prev, 'closesOn') || '?'}`, `Latest (issued ${val(c, 'issuedOn')}): ${val(c, 'opensOn') || '?'} to ${val(c, 'closesOn') || '?'}`] });
      }
    }
    const opens = val(c, 'opensOn');
    const closes = val(c, 'closesOn');
    if (!closes) {
      out.push({ id: `${c.id}-window`, level: 'gap', recordIds: [c.id], text: `The closing date of the ${name} is not known.` });
    } else if (opens && today < opens) {
      out.push({ id: `${c.id}-window`, level: 'note', recordIds: [c.id], text: `The ${name} opens on ${opens}, as published.`, calculation: [`${opens} - ${today} = ${daysBetween(today, opens)} days`] });
    } else if (today <= closes) {
      const left = daysBetween(today, closes);
      out.push({ id: `${c.id}-window`, level: left <= 2 ? 'check' : 'note', recordIds: [c.id], text: left === 0 ? `Today is the last published date for the ${name}.` : `${left} day${left === 1 ? '' : 's'} left in the ${name}, counting the closing date as open.`, calculation: [`${closes} - ${today} = ${left} days`] });
    } else {
      out.push({ id: `${c.id}-window`, level: 'note', recordIds: [c.id], text: `The ${name} closed on ${closes}, as published. Look for a revised schedule or a later round.`, calculation: [`${today} - ${closes} = ${daysBetween(closes, today)} days ago`] });
    }
  }
  const years = new Map();
  for (const s of schedules) {
    const y = norm(val(s, 'year'));
    if (!y) continue;
    if (!years.has(y)) years.set(y, new Set());
    if (norm(val(s, 'state'))) years.get(y).add(norm(val(s, 'state')));
  }
  for (const [y, states] of years) {
    if (states.size > 1) out.push({ id: `states-${y.replace(/ /g, '-')}`, level: 'check', text: `Schedules from ${states.size} different States are entered for ${y}. Each State sets its own process; use the schedule of the State where you applied.` });
  }
  return out;
}

function duplicateFindings(apps) {
  const out = [];
  const groups = new Map();
  for (const a of apps) {
    const k = `${norm(val(a, 'state'))}|${norm(val(a, 'year'))}`;
    if (!norm(val(a, 'year'))) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    out.push({ id: `${list[0].id}-duplicate`, level: 'check', recordIds: list.map((a) => a.id), text: `${list.length} applications (${list.map((a) => val(a, 'label')).join(', ')}) are entered for the same State and year. If they are for the same child, some States treat more than one application as a duplicate. Check the State notification, and ask the office which one stands.` });
  }
  return out;
}

function statusFindings(app, statuses, schedules, today) {
  const out = [];
  const label = val(app, 'label');
  const mine = statuses.filter((s) => norm(val(s, 'app')) === norm(label)).sort(byDay('seenOn'));
  if (!mine.length) {
    out.push({ id: `${app.id}-status`, level: 'gap', recordIds: [app.id], text: `No status is recorded yet for application ${label}.` });
    return out;
  }
  const last = mine[mine.length - 1];
  out.push({ id: `${app.id}-status`, level: 'note', recordIds: mine.map((s) => s.id), text: `Last status recorded for application ${label}: ${statusLabel(last)} (${SOURCE_LABEL[last.provenance]}, ${val(last, 'seenOn') || 'date not known'}). This is what was shown or said that day, not a prediction.`, calculation: mine.map((s) => `${val(s, 'seenOn') || '?'}: ${statusLabel(s)} (${SOURCE_LABEL[s.provenance]})`) });
  const seen = new Set(mine.map(stageOf));
  if ((seen.has('verification') || seen.has('admission')) && !seen.has('allotment')) {
    out.push({ id: `${app.id}-order`, level: 'check', recordIds: [app.id], text: `Application ${label} has a verification or admission status but no school allotment recorded. Ask for the allotment letter and keep it.` });
  } else if (seen.has('allotment') && !seen.has('lottery')) {
    out.push({ id: `${app.id}-order`, level: 'note', recordIds: [app.id], text: `Application ${label} has an allotment but no lottery status recorded. Some States publish the lottery and the allotment together.` });
  }
  const notSel = mine.find((s) => val(s, 'status') === 'notSelected');
  const allot = mine.find((s) => val(s, 'status') === 'allotted');
  if (notSel && allot && val(allot, 'seenOn') > val(notSel, 'seenOn')) {
    out.push({ id: `${app.id}-later`, level: 'note', recordIds: [notSel.id, allot.id], text: `Application ${label} was recorded as not selected and later as allotted, which can happen in a later round or from a waitlist.` });
  }
  for (let i = 0; i < mine.length; i += 1) {
    for (let j = i + 1; j < mine.length; j += 1) {
      const a = mine[i];
      const b = mine[j];
      const gap = val(a, 'seenOn') && val(b, 'seenOn') ? daysBetween(val(a, 'seenOn'), val(b, 'seenOn')) : null;
      if (gap === null || gap > NEAR_DAYS || stageOf(a) !== stageOf(b) || val(a, 'status') === val(b, 'status')) continue;
      if (a.provenance !== 'portal' && b.provenance !== 'portal') continue;
      if (a.provenance === b.provenance) continue;
      out.push({ id: `${a.id}-${b.id}-differ`, level: 'check', recordIds: [a.id, b.id], text: `For application ${label}, the published status and what you were told differ at the ${STAGE_LABEL[stageOf(a)].toLowerCase()} stage. The published status is kept as published; ask the office named in the notification which one stands.`, calculation: [`${val(a, 'seenOn')}: ${statusLabel(a)} (${SOURCE_LABEL[a.provenance]})`, `${val(b, 'seenOn')}: ${statusLabel(b)} (${SOURCE_LABEL[b.provenance]})`] });
    }
  }
  if (['notSelected', 'refused', 'docsQuery'].includes(val(last, 'status'))) {
    const appeal = schedules.filter((s) => val(s, 'stage') === 'appeal' && norm(val(s, 'year')) === norm(val(app, 'year'))).map((s) => scheduleVersions(schedules, s).current);
    if (!appeal.length) {
      out.push({ id: `${app.id}-appeal`, level: 'gap', recordIds: [app.id], text: `No appeal or grievance schedule is entered for ${val(app, 'year') || 'this year'}. The State notification says whether there is one, where it goes and by when.` });
    } else {
      const c = appeal[appeal.length - 1];
      const closes = val(c, 'closesOn');
      out.push(closes && today <= closes
        ? { id: `${app.id}-appeal`, level: 'check', recordIds: [app.id, c.id], text: `The appeal or grievance window you entered closes on ${closes}.`, calculation: [`${closes} - ${today} = ${daysBetween(today, closes)} days`] }
        : { id: `${app.id}-appeal`, level: 'note', recordIds: [app.id, c.id], text: closes ? `The appeal or grievance window you entered closed on ${closes}. Ask the office whether a later round or another route is open.` : 'The closing date of the appeal window is not known.' });
    }
  }
  return out;
}

function correctionFindings(corrections, today) {
  return corrections.filter((c) => val(c, 'raisedOn')).map((c) => {
    const raised = val(c, 'raisedOn');
    const done = val(c, 'resolvedOn');
    return done
      ? { id: `${c.id}-fix`, level: 'note', recordIds: [c.id], text: `The correction raised on ${raised} was recorded as settled after ${daysBetween(raised, done)} days.`, calculation: [`${done} - ${raised} = ${daysBetween(raised, done)} days`] }
      : { id: `${c.id}-fix`, level: 'note', recordIds: [c.id], text: `The correction raised on ${raised} has no settled date yet: ${daysBetween(raised, today)} days so far. Keep the acknowledgement and check the portal again before each stage closes.`, calculation: [`${today} - ${raised} = ${daysBetween(raised, today)} days`] };
  });
}

export function analyseRte(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const of = (t) => records.filter((r) => r.type === t);
  const schedules = of('schedule');
  const apps = of('application');
  const statuses = of('status');
  const out = [];
  const known = new Set(apps.map((a) => norm(val(a, 'label'))));
  const orphans = statuses.filter((s) => !known.has(norm(val(s, 'app'))));
  if (orphans.length) out.push({ id: 'status-orphans', level: 'gap', recordIds: orphans.map((s) => s.id), text: `${orphans.length} status record${orphans.length === 1 ? ' does' : 's do'} not match any application label you entered.` });
  return [
    ...out,
    ...scheduleFindings(schedules, today),
    ...duplicateFindings(apps),
    ...apps.flatMap((a) => statusFindings(a, statuses, schedules, today)),
    ...correctionFindings(of('correction'), today),
  ];
}

export function routeRte(a = {}) {
  const stages = {
    notApplied: ['Application stage', 'Find your State\'s notification for the year: the dates, who may apply, the documents asked for and how schools are chosen. Apply only once for a child unless the notification says otherwise.'],
    applied: ['Waiting for the lottery', 'The lottery or selection list is published by the State or district on the dates in the notification. This workspace cannot say whether a child will be selected.'],
    selected: ['Allotment and verification', 'Check the allotment letter for the dates to report to the school and for document verification, and keep every receipt.'],
    waitlisted: ['Waitlist', 'A waitlist position depends on seats falling vacant, so it is not a seat. Watch for the published rounds and their dates.'],
    notSelected: ['Not selected in this round', 'Check whether the State has further rounds or a grievance route, and their dates.'],
    refused: ['A problem at the school', 'Write down what the school said and the date, and take the allotment letter to the education office or the grievance route named in the notification.'],
  };
  const [title, text] = stages[a.stage] || ['The stage is not settled yet', 'The State notification lists the stages in order: application, lottery, allotment, verification, admission and any appeal or grievance.'];
  let uncertain = !stages[a.stage];
  const reasons = [];
  if (a.portal === 'yes') reasons.push('A status on the official portal is published data. Enter it with the source "published on the official portal" and the date you saw it.');
  else if (a.portal === 'no') reasons.push('Keep the stamped acknowledgement for every paper you hand in, with the date.');
  else uncertain = true;
  reasons.push('Never send a child\'s documents through unofficial channels or messaging groups.');
  return { title, text, reasons, uncertain };
}

const appLabel = { id: 'app', label: 'Application label', kind: 'text', required: true, maxLength: 20, help: 'The same label you gave the application, such as A.' };

export default {
  slug: 'rte-admission-lottery-status',
  issue: 3177,
  title: 'RTE reserved-seat admission: lottery, allotment and appeal status',
  summary: 'Follow an RTE entry-level admission through application, lottery, allotment, verification, admission and appeal, keep each State schedule and its revisions, keep published status apart from what you were told, and prepare a neutral note, without predicting selection or collecting a child\'s details.',
  jurisdiction: 'India. Each State and Union Territory notifies its own RTE admission process, dates, criteria, distance rules and grievance route under the Right of Children to Free and Compulsory Education Act, 2009. None was checked for any State.',
  reviewNote: 'A qualified person has not reviewed this workspace. Stages, rounds, appeal routes and documents differ by State and year; always follow the current notification of your State.',
  intro: [
    'Give each application a label such as A, and enter the schedules you found, the statuses you saw and who showed them, corrections you asked for and receipts you hold. Mark a value as not known instead of guessing.',
    'Never enter a child\'s name, date of birth, address, category, income or any document number. Nothing is saved: closing the page erases it.',
  ],
  persistence: 'none',
  findingsNote: 'Worked out only from what you entered. They describe dates and statuses; they do not say whether a child will be selected or admitted.',
  provenance: [
    { id: 'portal', label: 'Published on the official portal or list' },
    { id: 'office', label: 'Told or written by the education office' },
    { id: 'school', label: 'Told or written by the school' },
    { id: 'own', label: 'Your own note' },
  ],
  questions: [
    { id: 'stage', text: 'Where is the application now?', options: [
      { id: 'notApplied', label: 'Not applied yet' },
      { id: 'applied', label: 'Applied; the lottery has not been held' },
      { id: 'selected', label: 'Selected or allotted a school' },
      { id: 'waitlisted', label: 'Waitlisted' },
      { id: 'notSelected', label: 'Not selected' },
      { id: 'refused', label: 'The school refused admission or asked for something unexpected' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'portal', text: 'Does your State run the process on an online portal?', options: [
      { id: 'yes', label: 'Yes' },
      { id: 'no', label: 'No, on paper or at an office' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which stage you are at',
  route: routeRte,
  sections: [
    { id: 'stages', title: 'The stages, in general', paragraphs: ['The order below is common, but each State names and combines the stages in its own way. A published list is the record; what someone tells you is a note until it is published or written.'], items: STAGES.map((s) => STAGE_LABEL[s]) },
  ],
  sources: [
    { id: 'code', label: 'India Code: the Right of Children to Free and Compulsory Education Act, 2009', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including the Right of Children to Free and Compulsory Education Act, 2009, which provides for admission of children from weaker sections and disadvantaged groups to entry-level seats in private schools.' },
    { id: 'ncpcr', label: 'National Commission for Protection of Child Rights', url: 'https://ncpcr.gov.in/', checkedOn: CHECKED, covers: 'National commission that monitors children\'s rights under Acts including the RTE Act, and takes complaints online.' },
    { id: 'udise', label: 'UDISE+ school directory', url: 'https://udiseplus.gov.in/', checkedOn: CHECKED, covers: 'Official school directory and school data system, where the details of an allotted school can be looked up.' },
  ],
  steps: [
    { title: 'Read the State notification', what: 'Find the State\'s RTE admission notification for the year: stages, dates, who may apply, documents and how schools are chosen. Save it with the date.', who: 'State school education department', sources: ['code'] },
    { title: 'Apply once and keep the acknowledgement', what: 'Apply through the channel in the notification and keep the acknowledgement. Write the application number on paper; this page leaves it out.', sources: ['code'] },
    { title: 'Check the published lists', what: 'Look for the lottery, allotment and waitlist lists on the dates in the notification, and note the date and the source of every status.', sources: ['code'] },
    { title: 'Correct a portal mismatch', what: 'If the portal shows a detail that differs from your form, write to the helpdesk or nodal office named in the notification, keep a screenshot and the acknowledgement, and check again before the next stage closes.', who: 'Helpdesk or nodal office named in the notification', sources: ['code'] },
    { title: 'Report to the allotted school', what: 'Take the allotment letter to the school within the dates given and keep the verification and admission receipts. Check the school\'s details in UDISE+.', who: 'Allotted school', sources: ['udise', 'code'] },
    { title: 'Refusal or a problem at the school', what: 'Write down what was said and the date, and go to the block or district education office or the grievance route in the notification.', who: 'Block or district education office', sources: ['code'] },
    { title: 'Child rights commission', what: 'The State commission for protection of child rights or the national commission can also be approached.', who: 'NCPCR or the State commission', sources: ['ncpcr'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep (on paper, not here)', items: ['State notification and any revised schedule', 'Application acknowledgement', 'Lottery or allotment list page with its date', 'Allotment letter', 'Verification and admission receipts', 'Correction request and its acknowledgement', 'Appeal or grievance acknowledgement'] },
    { id: 'privacy', title: 'Before you share the packet', items: ['No child\'s name, date of birth or address is in it', 'No category, income or identity document details are in it', 'Application numbers are written by hand only where an office asks for them'] },
  ],
  glossary: [
    { term: 'RTE Act', also: 'शिक्षा का अधिकार अधिनियम', meaning: 'The Right of Children to Free and Compulsory Education Act, 2009.' },
    { term: 'Lottery', also: 'लॉटरी', meaning: 'A random draw used to pick applications when there are more applicants than seats.' },
    { term: 'Allotment', also: 'आवंटन', meaning: 'The school given to a selected application.' },
    { term: 'Waitlist', also: 'प्रतीक्षा सूची', meaning: 'A published order of applications that may get a seat if one falls vacant.' },
    { term: 'Document verification', also: 'दस्तावेज़ सत्यापन', meaning: 'The check of documents by the school or office before admission.' },
    { term: 'Entry level', also: 'प्रवेश स्तर', meaning: 'The first class a school admits children to, such as pre-primary or class 1.' },
  ],
  recordTypes: [
    {
      id: 'schedule',
      label: 'Schedule notice',
      plural: 'schedule notices',
      description: 'One entry per stage and round from a State notification. A revised schedule is a new entry.',
      provenance: ['portal', 'office'],
      compare: true,
      dates: [{ field: 'opensOn', label: 'Stage opens' }, { field: 'closesOn', label: 'Stage closes' }],
      summary: (r) => `${STAGE_LABEL[val(r, 'stage')] || 'Stage'} ${val(r, 'year') || ''}${val(r, 'issuedOn') ? ` (issued ${val(r, 'issuedOn')})` : ''}`.trim(),
      fields: [
        { id: 'state', label: 'State or Union Territory', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'year', label: 'Academic year', kind: 'text', maxLength: 20, help: 'For example 2027-28.', states: ['unknown'] },
        { id: 'stage', label: 'Stage', kind: 'select', required: true, options: STAGES.map((id) => ({ id, label: STAGE_LABEL[id] })) },
        { id: 'round', label: 'Round', kind: 'number', min: 1, max: 20, states: ['na', 'unknown'] },
        { id: 'opensOn', label: 'Opens on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'closesOn', label: 'Closes on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'issuedOn', label: 'Notice issued on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'version', label: 'Version', kind: 'select', states: ['unknown'], options: [{ id: 'original', label: 'Original' }, { id: 'revised', label: 'Revised or extended' }] },
        { id: 'checkedOn', label: 'When you looked at it', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'application',
      label: 'Application',
      plural: 'applications',
      description: 'Use a label such as A, never the child\'s name.',
      provenance: ['own', 'portal', 'office'],
      dates: [{ field: 'submittedOn', label: 'Applied' }],
      summary: (r) => `Application ${val(r, 'label') || r.id}`,
      fields: [
        { id: 'label', label: 'Application label', kind: 'text', required: true, maxLength: 20, help: 'A letter or word you choose, such as A.' },
        { id: 'state', label: 'State or Union Territory', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'year', label: 'Academic year', kind: 'text', maxLength: 20, states: ['unknown'] },
        { id: 'submittedOn', label: 'Submitted on', kind: 'date', states: ['unknown'] },
        { id: 'schoolsChosen', label: 'Number of schools chosen', kind: 'number', min: 0, max: 50, states: ['unknown', 'na'] },
        { id: 'applicationRef', label: 'Application number', kind: 'ref', maxLength: 40, private: true, help: 'Kept on this page only and left out of the packet.', states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'status',
      label: 'Status seen',
      plural: 'statuses seen',
      description: 'One entry each time you saw or were told a status. Choose the source carefully: a published list and what someone said are kept apart.',
      provenance: ['portal', 'office', 'school', 'own'],
      dates: [{ field: 'seenOn', label: 'Status seen' }],
      summary: (r) => `${val(r, 'app') || '?'}: ${statusLabel(r)}`,
      fields: [
        appLabel,
        { id: 'seenOn', label: 'Seen or told on', kind: 'date', states: ['unknown'] },
        { id: 'status', label: 'Status', kind: 'select', required: true, options: Object.entries(STATUS).map(([id, [, label]]) => ({ id, label })) },
        { id: 'round', label: 'Round', kind: 'number', min: 1, max: 20, states: ['na', 'unknown'] },
        { id: 'waitlistNo', label: 'Waitlist position as published', kind: 'number', min: 1, states: ['na', 'unknown', 'blank'] },
        { id: 'school', label: 'Allotted school as published', kind: 'text', maxLength: 160, states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'correction',
      label: 'Correction request',
      plural: 'correction requests',
      provenance: ['own', 'office', 'portal'],
      dates: [{ field: 'raisedOn', label: 'Correction asked for' }, { field: 'resolvedOn', label: 'Correction settled' }],
      summary: (r) => `Correction for ${val(r, 'app') || '?'}`,
      fields: [
        appLabel,
        { id: 'what', label: 'What did not match', kind: 'select', states: ['unknown'], options: [
          { id: 'spelling', label: 'Spelling of a name' },
          { id: 'dob', label: 'Date of birth' },
          { id: 'distance', label: 'Address or distance' },
          { id: 'category', label: 'Category or income detail' },
          { id: 'school', label: 'School choice' },
          { id: 'other', label: 'Something else' },
        ] },
        { id: 'raisedOn', label: 'Asked for on', kind: 'date', states: ['unknown'] },
        { id: 'to', label: 'Sent to (office or helpdesk)', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'ref', label: 'Acknowledgement number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'resolvedOn', label: 'Settled on', kind: 'date', states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'receipt',
      label: 'Receipt or acknowledgement',
      plural: 'receipts and acknowledgements',
      provenance: ['portal', 'office', 'school'],
      dates: [{ field: 'on', label: 'Receipt' }],
      summary: (r) => `Receipt for ${val(r, 'app') || '?'}`,
      fields: [
        appLabel,
        { id: 'kind', label: 'What it is', kind: 'select', states: ['unknown'], options: [
          { id: 'application', label: 'Application acknowledgement' },
          { id: 'allotment', label: 'Allotment letter' },
          { id: 'verification', label: 'Verification receipt' },
          { id: 'admission', label: 'Admission receipt' },
          { id: 'appeal', label: 'Appeal or grievance acknowledgement' },
        ] },
        { id: 'on', label: 'Dated', kind: 'date', states: ['unknown'] },
      ],
    },
  ],
  analyse: analyseRte,
  example: {
    title: 'an invented family with two applications and a revised schedule',
    today: '2026-05-20',
    records: [
      { type: 'schedule', provenance: 'portal', values: { state: 'Example State', year: '2026-27', stage: 'application', round: { state: 'na' }, opensOn: '2026-02-01', closesOn: '2026-02-20', issuedOn: '2026-01-25', version: 'original', checkedOn: '2026-01-26' } },
      { type: 'schedule', provenance: 'portal', values: { state: 'Example State', year: '2026-27', stage: 'application', round: { state: 'na' }, opensOn: '2026-02-01', closesOn: '2026-02-28', issuedOn: '2026-02-18', version: 'revised', checkedOn: '2026-02-18' } },
      { type: 'schedule', provenance: 'portal', values: { state: 'Example State', year: '2026-27', stage: 'appeal', round: { state: 'na' }, opensOn: '2026-03-21', closesOn: '2026-04-05', issuedOn: '2026-01-25', version: 'original', checkedOn: '2026-01-26' } },
      { type: 'application', provenance: 'own', values: { label: 'A', state: 'Example State', year: '2026-27', submittedOn: '2026-02-10', schoolsChosen: '3', applicationRef: 'EX-APP-1001' } },
      { type: 'application', provenance: 'own', values: { label: 'B', state: 'Example State', year: '2026-27', submittedOn: '2026-02-25', schoolsChosen: '2', applicationRef: { state: 'unknown' } } },
      { type: 'status', provenance: 'portal', values: { app: 'A', seenOn: '2026-03-15', status: 'selected', round: '1', waitlistNo: { state: 'na' }, school: { state: 'na' } } },
      { type: 'status', provenance: 'portal', values: { app: 'A', seenOn: '2026-03-15', status: 'allotted', round: '1', waitlistNo: { state: 'na' }, school: 'Example Public School' } },
      { type: 'status', provenance: 'school', values: { app: 'A', seenOn: '2026-03-20', status: 'refused', round: '1', waitlistNo: { state: 'na' }, school: 'Example Public School' } },
      { type: 'correction', provenance: 'own', values: { app: 'B', what: 'distance', raisedOn: '2026-03-01', to: 'District helpdesk', ref: 'ACK-EXAMPLE-55', resolvedOn: { state: 'unknown' } } },
    ],
  },
};
