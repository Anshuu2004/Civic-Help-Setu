// Government-school meal menu, serving-day and social-audit record (#3172).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Children's details are never collected: the workspace counts days, not children.
import { addDays, dayNumber, daysBetween, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Menus or calendars last looked at more than this many days ago are shown as worth re-checking (the workspace's own choice). */
export const FRESH_DAYS = 180;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_LABEL = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', all: 'Every serving day' };
const SERVING = { monSat: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], monFri: ['mon', 'tue', 'wed', 'thu', 'fri'] };
const SOURCE_LABEL = { department: 'department-published', school: 'school-reported', community: 'community-observed' };
const SERVED_LABEL = { served: 'meal served', notServed: 'no meal served', partial: 'partly served' };

/** Weekday id ('mon' ...) of an ISO day, or null. */
export function weekdayOf(iso) {
  const d = dayNumber(iso);
  return d === null ? null : WEEKDAYS[(((d + 4) % 7) + 7) % 7];
}

/** Every ISO day from `from` to `to`, both included (at most 400 days). */
export function eachDay(from, to) {
  const n = daysBetween(from, to);
  if (n === null || n < 0 || n > 400) return null;
  return Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
}

/** Days covered by holiday records (a holiday with no end date is one day). Overlapping holidays are counted once. */
export function holidayDays(holidays) {
  const set = new Set();
  for (const h of holidays) {
    const from = val(h, 'from');
    if (!from) continue;
    const days = eachDay(from, val(h, 'to') || from) || [from];
    for (const d of days) set.add(d);
  }
  return set;
}

/**
 * Serving days in a period: days on the serving weekdays, less the holidays entered.
 * Returns { days, lines } or null when the period or the serving weekdays are not known.
 */
export function servingDays(period, holidays) {
  const from = val(period, 'from');
  const to = val(period, 'to');
  const pattern = SERVING[val(period, 'servingDays')];
  const all = from && to ? eachDay(from, to) : null;
  if (!all || !pattern) return null;
  const onWeekdays = all.filter((d) => pattern.includes(weekdayOf(d)));
  const off = holidayDays(holidays);
  const days = onWeekdays.filter((d) => !off.has(d));
  return {
    days,
    lines: [
      `Calendar days from ${from} to ${to} = ${all.length}`,
      `Of these on ${val(period, 'servingDays') === 'monSat' ? 'Monday to Saturday' : 'Monday to Friday'} = ${onWeekdays.length}`,
      `Holidays you entered that fall on those days = ${onWeekdays.length - days.length}`,
      `Serving days expected = ${onWeekdays.length} - ${onWeekdays.length - days.length} = ${days.length}`,
    ],
  };
}

/** For one day: the reports grouped by where they came from, and whether they agree. */
export function dayOutcome(reports) {
  const known = reports.filter((r) => val(r, 'served'));
  const values = [...new Set(known.map((r) => val(r, 'served')))];
  if (!known.length) return { outcome: 'none', reports };
  if (values.length > 1) return { outcome: 'conflict', reports: known };
  return { outcome: values[0], reports: known };
}

function periodFindings(periods, holidays, days) {
  const out = [];
  for (const p of periods) {
    const label = `${val(p, 'from') || '?'} to ${val(p, 'to') || '?'}${val(p, 'schoolLabel') ? ` at ${val(p, 'schoolLabel')}` : ''}`;
    const s = servingDays(p, holidays);
    if (!s) {
      out.push({ id: `${p.id}-days`, level: 'gap', recordIds: [p.id], text: `Serving days for ${label} cannot be counted: the dates or the serving weekdays are not known. The State's school calendar says which weekdays meals are served.` });
      continue;
    }
    const tally = { served: 0, notServed: 0, partial: 0, conflict: 0, none: 0 };
    const conflicts = [];
    for (const d of s.days) {
      const res = dayOutcome(days.filter((r) => val(r, 'date') === d));
      tally[res.outcome] += 1;
      if (res.outcome === 'conflict') conflicts.push({ d, res });
    }
    const lines = [...s.lines,
      `Reported as served = ${tally.served}`,
      `Reported as not served = ${tally.notServed}`,
      `Reported as partly served = ${tally.partial}`,
      `Reports that differ = ${tally.conflict}`,
      `No report entered = ${tally.none}`,
    ];
    const short = tally.notServed + tally.partial;
    out.push({
      id: `${p.id}-days`,
      level: short || tally.conflict ? 'check' : tally.none ? 'gap' : 'note',
      recordIds: [p.id],
      text: short || tally.conflict
        ? `For ${label}, ${short} of ${s.days.length} serving days are reported as not or partly served, and ${tally.conflict} day${tally.conflict === 1 ? ' has' : 's have'} reports that differ. These are counts of days only. Ask the school, then the cluster or block office, what happened on those days.`
        : tally.none
          ? `For ${label}, ${tally.none} of ${s.days.length} serving days have no report yet, so the count is not complete.`
          : `For ${label}, every one of the ${s.days.length} serving days is reported as served.`,
      calculation: lines,
    });
    for (const { d, res } of conflicts) {
      out.push({
        id: `${p.id}-${d}-conflict`,
        level: 'check',
        recordIds: res.reports.map((r) => r.id),
        text: `Reports for ${d} differ. Both are kept and neither is treated as settled; the school's register and the department's record for that day can be asked for.`,
        calculation: res.reports.map((r) => `${SOURCE_LABEL[r.provenance] || r.provenance}: ${SERVED_LABEL[val(r, 'served')]}`),
      });
    }
    const off = holidayDays(holidays);
    for (const r of days) {
      const d = val(r, 'date');
      if (!d || d < val(p, 'from') || d > val(p, 'to')) continue;
      if (off.has(d) && val(r, 'served') === 'served') {
        out.push({ id: `${r.id}-holiday`, level: 'note', recordIds: [r.id], text: `A meal is reported as served on ${d}, which you entered as a holiday. Holiday lists are sometimes revised; check the latest calendar.` });
      } else if (!off.has(d) && !s.days.includes(d)) {
        out.push({ id: `${r.id}-weekday`, level: 'note', recordIds: [r.id], text: `${d} is a ${WEEKDAY_LABEL[weekdayOf(d)]}, outside the serving weekdays you entered, so it is not counted above.` });
      }
    }
  }
  return out;
}

/** The menu in force for a weekday on a day: the latest one with an effective date on or before it. */
export function menuFor(menus, day) {
  const wd = weekdayOf(day);
  const fits = menus.filter((m) => [wd, 'all'].includes(val(m, 'weekday')) && (!val(m, 'effectiveFrom') || val(m, 'effectiveFrom') <= day));
  fits.sort((a, b) => ((val(a, 'effectiveFrom') || '') < (val(b, 'effectiveFrom') || '') ? -1 : 1));
  return fits.length ? fits[fits.length - 1] : null;
}

function menuFindings(menus, days, today) {
  const out = [];
  if (!menus.length) {
    out.push({ id: 'menu-missing', level: 'gap', text: 'No published menu is entered yet. Ask the school for the menu on its notice board, or find the one published by the State or district.' });
  }
  for (const m of menus) {
    const seen = val(m, 'checkedOn');
    const age = seen ? daysBetween(seen, today) : null;
    if (age !== null && age > FRESH_DAYS) {
      out.push({ id: `${m.id}-fresh`, level: 'check', recordIds: [m.id], text: `You last looked at the ${WEEKDAY_LABEL[val(m, 'weekday')] || ''} menu ${age} days ago. Menus are revised; look for a newer one before comparing.`, calculation: [`${today} - ${seen} = ${age} days (re-check after ${FRESH_DAYS})`] });
    }
  }
  for (const r of days) {
    const d = val(r, 'date');
    if (!d || !['no', 'partly'].includes(val(r, 'menuFollowed'))) continue;
    const m = menuFor(menus, d);
    out.push({
      id: `${r.id}-menu`,
      level: m ? 'check' : 'gap',
      recordIds: m ? [r.id, m.id] : [r.id],
      text: m
        ? `On ${d} the ${SOURCE_LABEL[r.provenance] || ''} report says the menu was ${val(r, 'menuFollowed') === 'no' ? 'not' : 'only partly'} followed. Ask the school what was served and why.`
        : `On ${d} the menu is reported as not followed, but no menu in force on that day is entered, so it cannot be compared.`,
      calculation: m ? [`Menu in force for ${WEEKDAY_LABEL[weekdayOf(d)]}: ${val(m, 'items') || 'items not known'}`, `Reported as served: ${val(r, 'whatServed') || 'not known'}`] : [],
    });
  }
  return out;
}

function followUpFindings(inspections, complaints, today) {
  const out = [];
  for (const i of inspections) {
    const due = val(i, 'followUpOn');
    if (due && due < today) out.push({ id: `${i.id}-follow`, level: 'note', recordIds: [i.id], text: `The record dated ${val(i, 'on') || 'unknown'} mentions a follow-up by ${due}. Ask the school or office what was recorded since.`, calculation: [`${today} - ${due} = ${daysBetween(due, today)} days since that date`] });
  }
  for (const c of complaints) {
    const sent = val(c, 'sentOn');
    if (!sent) continue;
    const reply = val(c, 'replyOn');
    out.push(reply
      ? { id: `${c.id}-reply`, level: 'note', recordIds: [c.id], text: `A reply came ${daysBetween(sent, reply)} days after the report sent on ${sent}.`, calculation: [`${reply} - ${sent} = ${daysBetween(sent, reply)} days`] }
      : { id: `${c.id}-reply`, level: 'note', recordIds: [c.id], text: `No reply is recorded for the report sent on ${sent}: ${daysBetween(sent, today)} days so far.`, calculation: [`${today} - ${sent} = ${daysBetween(sent, today)} days`] });
  }
  return out;
}

export function analyseSchoolMeals(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const of = (t) => records.filter((r) => r.type === t);
  const periods = of('period');
  const out = [];
  if (!periods.length && of('day').length) out.push({ id: 'period-missing', level: 'gap', text: 'Add an observation period with its serving weekdays, so the day reports can be counted against the serving days.' });
  return [
    ...out,
    ...periodFindings(periods, of('holiday'), of('day')),
    ...menuFindings(of('menu'), of('day'), today),
    ...followUpFindings(of('inspection'), of('complaint'), today),
  ];
}

export function routeSchoolMeals(a = {}) {
  const reasons = [];
  let uncertain = false;
  let title;
  let text;
  if (a.school === 'govt' || a.school === 'aided') {
    title = 'PM POSHAN, run with the State government';
    text = 'Government and government-aided schools serve the midday meal under PM POSHAN, which the State runs with the central government. The State or district publishes the menu and the serving calendar.';
  } else if (a.school === 'private') {
    title = 'Usually outside PM POSHAN';
    text = 'PM POSHAN covers government and government-aided schools. A private unaided school\'s meals are its own arrangement, so ask the school, or the education office if the school says it is covered.';
  } else if (a.school === 'other') {
    title = 'Ask the block education office';
    text = 'Some special training centres and other institutions are covered and some are not. The block education office can say which scheme, if any, applies.';
    uncertain = true;
  } else {
    title = 'The scheme is not settled yet';
    text = 'The school\'s entry in the UDISE+ directory shows whether it is a government, aided or private school.';
    uncertain = true;
  }
  if (a.scheme === 'state') reasons.push('Some States run their own meal, such as a breakfast or an extra item, with their own menu and rules. Find the State\'s notice for it.');
  else if (a.scheme !== 'lunch') uncertain = true;
  const concern = {
    missed: 'Record each serving day below with where the report came from. A count of days is enough; no child\'s details are needed.',
    menu: 'Enter the published menu and the day\'s report; the workspace shows the menu in force for that weekday next to what was reported.',
    quality: 'Keep a dated note of what was seen. A food safety concern can also go to the district food safety office.',
    info: 'Ask the head teacher for the menu and calendar on the notice board, and note the date printed on them.',
  };
  if (concern[a.concern]) reasons.push(concern[a.concern]);
  else uncertain = true;
  return { title, text, reasons, uncertain };
}

const sources3 = ['department', 'school', 'community'];

export default {
  slug: 'school-meal-service-record',
  issue: 3172,
  title: 'School meal menu, serving days and social-audit record',
  summary: 'Keep the published school meal menu and calendar with their source dates, record serving days as department-published, school-reported or community-observed, count missed days without any child\'s details, and prepare a neutral note for the school, cluster, block or district.',
  jurisdiction: 'India. PM POSHAN is run by each State and Union Territory with the central government. Menus, serving weekdays, holiday calendars, office names and escalation steps are set by each State and were not checked for any State.',
  reviewNote: 'A qualified person has not reviewed this workspace. The PM POSHAN portal could not be opened for checking, so the scheme description and the escalation route are general; confirm them with your State\'s education department.',
  intro: [
    'Enter the menu and calendar exactly as published, and one report per day with where it came from. Reports from the school, the department and people in the community are kept side by side; none of them overrules another.',
    'This page never asks for any child\'s name, class, health, caste, identity or attendance. It counts days, not children. Nothing is saved: closing the page erases it.',
  ],
  persistence: 'none',
  findingsNote: 'Counts of days worked out from the reports you entered. A day reported as missed is a question to ask the school, not a finding against anyone.',
  provenance: [
    { id: 'department', label: 'Department-published (State, district or block record or portal)' },
    { id: 'school', label: 'School-reported (notice board, register shown, or what the school said)' },
    { id: 'community', label: 'Community-observed (a parent, SMC member or your own observation)' },
  ],
  questions: [
    { id: 'school', text: 'What kind of school is it?', options: [
      { id: 'govt', label: 'Government school' },
      { id: 'aided', label: 'Government-aided school' },
      { id: 'private', label: 'Private unaided school' },
      { id: 'other', label: 'Special training centre or another institution' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'scheme', text: 'Which meal is this about?', options: [
      { id: 'lunch', label: 'The midday meal (PM POSHAN)' },
      { id: 'state', label: 'A State\'s own meal, such as breakfast' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'concern', text: 'What do you want to record?', options: [
      { id: 'missed', label: 'Days when no meal was served' },
      { id: 'menu', label: 'The menu was not followed' },
      { id: 'quality', label: 'A quality or hygiene concern' },
      { id: 'info', label: 'I only want the menu and calendar' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which meal programme may apply',
  route: routeSchoolMeals,
  sources: [
    { id: 'nfsa', label: 'National Food Security Act portal', url: 'https://nfsa.gov.in/', checkedOn: CHECKED, covers: 'Department of Food and Public Distribution portal on the National Food Security Act, 2013, with the text of the Act, which also provides for meals for school children.' },
    { id: 'udise', label: 'UDISE+ school directory', url: 'https://udiseplus.gov.in/', checkedOn: CHECKED, covers: 'Official school directory and school data system. A school\'s entry shows its management, such as government, aided or private.' },
    { id: 'fssai', label: 'Food Safety and Standards Authority of India', url: 'https://www.fssai.gov.in/', checkedOn: CHECKED, covers: 'National food safety authority. It sets food safety standards and publishes food safety guidance and contacts.' },
    { id: 'ncpcr', label: 'National Commission for Protection of Child Rights', url: 'https://ncpcr.gov.in/', checkedOn: CHECKED, covers: 'National commission on children\'s rights. It takes complaints online and publishes the Acts and guidelines it works under.' },
    { id: 'pg', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'Central portal for grievances to ministries and departments of the Government of India.' },
  ],
  steps: [
    { title: 'Check which meal programme applies', what: 'Look up the school in the UDISE+ directory to see whether it is a government, aided or private school.', sources: ['udise'] },
    { title: 'Get the menu and calendar', what: 'Copy the menu and the holiday calendar from the school notice board or the State or district notice, with the date printed on it.', who: 'Head teacher', sources: ['nfsa'] },
    { title: 'Raise it with the school and its committee', what: 'Share the count of missed days, not any child\'s details, with the head teacher and the School Management Committee, and ask what the school recorded.', who: 'Head teacher, School Management Committee', sources: ['nfsa'] },
    { title: 'Cluster and block', what: 'If it is not settled, take the packet to the cluster resource centre or the block education office, which oversee the scheme in schools. The office names differ by State.', who: 'Cluster resource centre, block education office', sources: ['nfsa'] },
    { title: 'District', what: 'The district education office or the district\'s midday meal cell can be approached next. Ask whether a social audit is planned and how to take part.', who: 'District education office', sources: ['nfsa', 'pg'] },
    { title: 'Food safety concern', what: 'For spoiled food or hygiene concerns, the district food safety office can be told as well.', who: 'District food safety office', sources: ['fssai'] },
    { title: 'Child rights commission', what: 'A concern about children going without meals can be taken to the State commission for protection of child rights or the national commission.', who: 'NCPCR or the State commission', sources: ['ncpcr'] },
  ],
  checklists: [
    { id: 'papers', title: 'Papers to keep together', items: ['Published menu with its date', 'School holiday calendar for the term', 'Your day reports with where each came from', 'Copies of any inspection, social audit or SMC meeting record you were given', 'Your reports to the school or offices, with dates and replies'] },
    { id: 'privacy', title: 'Before you share the packet', items: ['No child\'s name, class, photo, health, caste or attendance is in it', 'Day reports say only whether a meal was served', 'Private notes are left out'] },
  ],
  glossary: [
    { term: 'PM POSHAN', also: 'पीएम पोषण', meaning: 'The central scheme for hot cooked meals in government and government-aided schools, earlier called the midday meal scheme.' },
    { term: 'Midday meal', also: 'मध्याह्न भोजन', meaning: 'The cooked meal served to children at school on school days.' },
    { term: 'Menu', also: 'भोजन सूची / मेन्यू', meaning: 'The list of dishes for each weekday, published by the State, district or school.' },
    { term: 'Serving day', also: 'भोजन दिवस', meaning: 'A school day on which a meal is to be served under the calendar.' },
    { term: 'School Management Committee (SMC)', also: 'विद्यालय प्रबंधन समिति', meaning: 'A committee of parents, teachers and local members that oversees the school.' },
    { term: 'Social audit', also: 'सामाजिक अंकेक्षण', meaning: 'A public review of a scheme\'s records and services, with the community taking part.' },
    { term: 'Cluster resource centre', also: 'संकुल संसाधन केंद्र', meaning: 'The education office that supports a group of nearby schools.' },
  ],
  recordTypes: [
    {
      id: 'menu',
      label: 'Published menu',
      plural: 'published menus',
      description: 'One entry per weekday, or one for the whole week. Copy the items as published.',
      provenance: ['department', 'school'],
      compare: true,
      dates: [{ field: 'effectiveFrom', label: 'Menu in force' }],
      summary: (r) => `Menu for ${WEEKDAY_LABEL[val(r, 'weekday')] || 'a day'}${val(r, 'effectiveFrom') ? ` from ${val(r, 'effectiveFrom')}` : ''}`,
      fields: [
        { id: 'programme', label: 'Meal programme', kind: 'select', states: ['unknown', 'unreadable'], options: [
          { id: 'pmPoshan', label: 'PM POSHAN midday meal' },
          { id: 'stateMeal', label: 'State\'s own meal scheme' },
          { id: 'other', label: 'Other' },
        ] },
        { id: 'weekday', label: 'Weekday', kind: 'select', required: true, options: Object.entries(WEEKDAY_LABEL).filter(([k]) => k !== 'sun').map(([id, label]) => ({ id, label })) },
        { id: 'items', label: 'Menu items as published', kind: 'text', maxLength: 300, states: ['unknown', 'blank', 'unreadable'] },
        { id: 'effectiveFrom', label: 'Menu in force from', kind: 'date', states: ['unknown', 'blank'] },
        { id: 'sourceDate', label: 'Date printed on the menu or notice', kind: 'date', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'checkedOn', label: 'When you looked at it', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'period',
      label: 'Observation period',
      plural: 'observation periods',
      description: 'The days you are keeping a record for, and the weekdays on which meals are served.',
      provenance: sources3,
      dates: [{ field: 'from', label: 'Observation period starts' }],
      summary: (r) => `Period ${val(r, 'from') || '?'} to ${val(r, 'to') || '?'}`,
      fields: [
        { id: 'schoolLabel', label: 'School (a label you choose, such as School A)', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'from', label: 'From', kind: 'date', states: ['unknown'] },
        { id: 'to', label: 'To', kind: 'date', states: ['unknown'] },
        { id: 'servingDays', label: 'Meals are served on', kind: 'select', states: ['unknown'], options: [
          { id: 'monSat', label: 'Monday to Saturday' },
          { id: 'monFri', label: 'Monday to Friday' },
        ] },
      ],
    },
    {
      id: 'holiday',
      label: 'Holiday or no-meal day',
      plural: 'holidays and no-meal days',
      provenance: sources3,
      dates: [{ field: 'from', label: 'Holiday' }],
      summary: (r) => `Holiday ${val(r, 'from') || '?'}${val(r, 'to') && val(r, 'to') !== val(r, 'from') ? ` to ${val(r, 'to')}` : ''}`,
      fields: [
        { id: 'from', label: 'From', kind: 'date', states: ['unknown'] },
        { id: 'to', label: 'To', kind: 'date', help: 'Choose "Not applicable" for a single day.', states: ['na', 'unknown'] },
        { id: 'reason', label: 'Reason as given', kind: 'select', states: ['unknown'], options: [
          { id: 'vacation', label: 'Vacation' },
          { id: 'public', label: 'Public holiday' },
          { id: 'local', label: 'Local holiday or closure' },
          { id: 'exam', label: 'Exam day without meals' },
          { id: 'other', label: 'Other' },
        ] },
      ],
    },
    {
      id: 'day',
      label: 'Day report',
      plural: 'day reports',
      description: 'One entry per report for a day. If the school and a parent say different things, add both.',
      provenance: sources3,
      dates: [{ field: 'date', label: 'Day report' }],
      summary: (r) => `${val(r, 'date') || 'Unknown day'}: ${SERVED_LABEL[val(r, 'served')] || 'not known'} (${SOURCE_LABEL[r.provenance] || r.provenance})`,
      fields: [
        { id: 'date', label: 'Day', kind: 'date', required: true },
        { id: 'served', label: 'Meal', kind: 'select', states: ['unknown'], options: [
          { id: 'served', label: 'Served' },
          { id: 'notServed', label: 'Not served' },
          { id: 'partial', label: 'Partly served' },
        ] },
        { id: 'menuFollowed', label: 'Menu followed', kind: 'select', states: ['unknown', 'na'], options: [
          { id: 'yes', label: 'Yes' },
          { id: 'partly', label: 'Partly' },
          { id: 'no', label: 'No' },
        ] },
        { id: 'whatServed', label: 'What was served, as reported', kind: 'text', maxLength: 200, states: ['unknown', 'blank', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet. Do not write any child\'s details.' },
      ],
    },
    {
      id: 'inspection',
      label: 'Inspection or social audit record',
      plural: 'inspection and social audit records',
      provenance: sources3,
      dates: [{ field: 'on', label: 'Inspection or audit' }],
      summary: (r) => ({ inspection: 'Inspection', audit: 'Social audit', smc: 'SMC meeting', test: 'Food sample test' }[val(r, 'kind')] || 'Record'),
      fields: [
        { id: 'kind', label: 'What it was', kind: 'select', required: true, options: [
          { id: 'inspection', label: 'Inspection' },
          { id: 'audit', label: 'Social audit' },
          { id: 'smc', label: 'School Management Committee meeting' },
          { id: 'test', label: 'Food sample test report' },
        ] },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'by', label: 'By (office or body, not a person\'s name)', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'summary', label: 'What the record says, in its own words', kind: 'longtext', states: ['unknown', 'blank'] },
        { id: 'followUpOn', label: 'Follow-up date mentioned', kind: 'date', states: ['na', 'unknown'] },
      ],
    },
    {
      id: 'complaint',
      label: 'Report to the school or an office',
      plural: 'reports to the school or offices',
      provenance: ['community', 'school', 'department'],
      dates: [{ field: 'sentOn', label: 'Report sent' }, { field: 'replyOn', label: 'Reply received' }],
      summary: (r) => `Report to the ${({ school: 'school', cluster: 'cluster', block: 'block office', district: 'district office', state: 'State office', online: 'online portal' })[val(r, 'level')] || 'office'}`,
      fields: [
        { id: 'level', label: 'Sent to', kind: 'select', states: ['unknown'], options: [
          { id: 'school', label: 'School or SMC' },
          { id: 'cluster', label: 'Cluster resource centre' },
          { id: 'block', label: 'Block education office' },
          { id: 'district', label: 'District office' },
          { id: 'state', label: 'State office or helpline' },
          { id: 'online', label: 'Online grievance portal' },
        ] },
        { id: 'sentOn', label: 'Sent on', kind: 'date', states: ['unknown'] },
        { id: 'ref', label: 'Reference number', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'daysReported', label: 'Number of days reported', kind: 'number', min: 0, max: 400, states: ['unknown', 'na'] },
        { id: 'replyOn', label: 'Reply received on', kind: 'date', states: ['unknown', 'na'] },
      ],
    },
  ],
  analyse: analyseSchoolMeals,
  example: {
    title: 'two invented school weeks with one local holiday and reports that differ',
    today: '2026-12-11',
    records: [
      { type: 'menu', provenance: 'department', values: { programme: 'pmPoshan', weekday: 'wed', items: 'Rice, dal, seasonal vegetable, egg or banana', effectiveFrom: '2025-04-01', sourceDate: '2025-03-20', checkedOn: '2026-04-10' } },
      { type: 'period', provenance: 'community', values: { schoolLabel: 'School A', from: '2026-11-02', to: '2026-11-14', servingDays: 'monSat' } },
      { type: 'holiday', provenance: 'school', values: { from: '2026-11-09', to: { state: 'na' }, reason: 'local' } },
      ...['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06', '2026-11-07', '2026-11-10', '2026-11-12', '2026-11-13', '2026-11-14'].map((date) => ({ type: 'day', provenance: 'school', values: { date, served: 'served', menuFollowed: 'yes', whatServed: { state: 'na' } } })),
      { type: 'day', provenance: 'school', values: { date: '2026-11-05', served: 'served', menuFollowed: 'yes', whatServed: { state: 'na' } } },
      { type: 'day', provenance: 'community', values: { date: '2026-11-05', served: 'notServed', menuFollowed: { state: 'na' }, whatServed: { state: 'na' } } },
      { type: 'day', provenance: 'community', values: { date: '2026-11-11', served: 'partial', menuFollowed: 'partly', whatServed: 'Rice and dal only' } },
      { type: 'complaint', provenance: 'community', values: { level: 'school', sentOn: '2026-11-16', ref: { state: 'na' }, daysReported: '2', replyOn: { state: 'unknown' } } },
    ],
  },
};
