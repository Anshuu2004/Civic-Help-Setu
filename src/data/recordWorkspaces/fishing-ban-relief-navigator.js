// Coastal fishing-ban calendar, vessel eligibility and livelihood-relief claim navigator (#3187).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// The workspace never says that fishing is permitted: outside the dates entered it only says
// that those dates do not cover the day, and points to the fisheries office.
import { daysBetween, formatMoney, isIsoDay, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
/** Notifications and circulars older than this, while still relevant, are shown as worth re-checking. */
export const FRESH_DAYS = 30;
/** A ban starting within this many days is shown as a point to check. */
export const SOON_DAYS = 7;

const LEVEL = { central: 'central (Government of India)', state: 'State or Union Territory' };
const VESSEL = { traditional: 'non-motorised traditional craft', motorised: 'motorised craft with an outboard engine', mechanised: 'mechanised boat with an inboard engine' };
const COVER_FIELD = { traditional: 'coversTraditional', motorised: 'coversMotorised', mechanised: 'coversMechanised' };
export const NOT_PERMITTED = 'This is not a statement that fishing is permitted: confirm with the fisheries office, and check gear, area and weather rules.';

export const zoneKey = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '');

/** Days in a ban, counting both the first and the last day. */
export function banDays(n) {
  const from = val(n, 'from');
  const to = val(n, 'to');
  const d = from && to ? daysBetween(from, to) : null;
  if (d === null || d < 0) return null;
  return { days: d + 1, line: `${to} - ${from} + 1 = ${d + 1} days (both days counted)` };
}

function name(n) {
  return `the ${LEVEL[val(n, 'level')] || ''} notification${val(n, 'ref') ? ` ${val(n, 'ref')}` : ''} for ${val(n, 'zone') || 'an unnamed zone'}`.replace(/\s+/g, ' ');
}

/**
 * Split notifications into current and replaced ones. A notification is replaced when a later one says it
 * supersedes it. Two notifications for the same level, zone and year with different dates, where neither says
 * so, are a conflict and both stay current.
 */
export function resolveNotifications(list) {
  const replaced = new Map();
  for (const n of list) {
    const target = zoneKey(val(n, 'supersedes'));
    if (!target) continue;
    for (const old of list) if (old !== n && zoneKey(val(old, 'ref')) === target) replaced.set(old.id, n);
  }
  const current = list.filter((n) => !replaced.has(n.id));
  const conflicts = [];
  for (let i = 0; i < current.length; i += 1) {
    for (let j = i + 1; j < current.length; j += 1) {
      const a = current[i];
      const b = current[j];
      const sameYear = val(a, 'from') && val(b, 'from') && val(a, 'from').slice(0, 4) === val(b, 'from').slice(0, 4);
      if (val(a, 'level') === val(b, 'level') && zoneKey(val(a, 'zone')) === zoneKey(val(b, 'zone')) && sameYear && (val(a, 'from') !== val(b, 'from') || val(a, 'to') !== val(b, 'to'))) conflicts.push([a, b]);
    }
  }
  return { current, replaced, conflicts };
}

function supersessionFindings(list, replaced, conflicts) {
  const out = [];
  for (const [oldId, n] of replaced) {
    const old = list.find((x) => x.id === oldId);
    out.push({ id: `${oldId}-replaced`, level: 'note', recordIds: [oldId, n.id], text: `${name(n).replace(/^./, (c) => c.toUpperCase())}${val(n, 'issuedOn') ? `, issued ${val(n, 'issuedOn')},` : ''} says it replaces ${val(old, 'ref')}. Only the newer dates are used.`, calculation: [`Earlier: ${val(old, 'from') || '?'} to ${val(old, 'to') || '?'}`, `Newer: ${val(n, 'from') || '?'} to ${val(n, 'to') || '?'}`] });
  }
  for (const [a, b] of conflicts) {
    out.push({ id: `${a.id}-${b.id}-conflict`, level: 'check', recordIds: [a.id, b.id], text: `Two ${LEVEL[val(a, 'level')] || ''} notifications for ${val(a, 'zone')} give different dates, and neither says it replaces the other. Ask the fisheries office which one is current; until then both are shown.`.replace(/\s+/g, ' '), calculation: [a, b].map((n) => `${val(n, 'ref') || n.id} (issued ${val(n, 'issuedOn') || 'date not known'}): ${val(n, 'from') || '?'} to ${val(n, 'to') || '?'}`) });
  }
  return out;
}

function todayFindings(current, today) {
  return current.map((n) => {
    const d = banDays(n);
    if (!d) return { id: `${n.id}-today`, level: 'gap', recordIds: [n.id], text: `The ban dates of ${name(n)} are not both known, or the end is before the start, so the days cannot be counted.` };
    const from = val(n, 'from');
    const to = val(n, 'to');
    const lines = [d.line];
    if (today < from) {
      const until = daysBetween(today, from);
      lines.push(`${from} - ${today} = ${until} days until it starts`);
      return { id: `${n.id}-today`, level: until <= SOON_DAYS ? 'check' : 'note', recordIds: [n.id], text: `The ban in ${name(n)} starts on ${from} and runs to ${to} as entered.`, calculation: lines };
    }
    if (today <= to) {
      lines.push(`Day ${daysBetween(from, today) + 1} of ${d.days} on ${today}`);
      return { id: `${n.id}-today`, level: 'note', recordIds: [n.id], text: `On ${today} the ban in ${name(n)} is in force as entered, until ${to}.`, calculation: lines };
    }
    return { id: `${n.id}-today`, level: 'note', recordIds: [n.id], text: `The ban dates entered for ${name(n)} ended on ${to}. ${NOT_PERMITTED} Look for a newer notification.`, calculation: lines };
  });
}

/** Overlap of two date ranges: { from, to, days } or null. */
export function overlap(a, b) {
  const from = [val(a, 'from'), val(b, 'from')].sort()[1];
  const to = [val(a, 'to'), val(b, 'to')].sort()[0];
  if (!from || !to || !val(a, 'from') || !val(b, 'from') || !val(a, 'to') || !val(b, 'to') || to < from) return null;
  return { from, to, days: daysBetween(from, to) + 1 };
}

function overlapFindings(current, conflicts) {
  const out = [];
  const inConflict = new Set(conflicts.map(([a, b]) => `${a.id}|${b.id}`));
  for (let i = 0; i < current.length; i += 1) {
    for (let j = i + 1; j < current.length; j += 1) {
      const a = current[i];
      const b = current[j];
      if (inConflict.has(`${a.id}|${b.id}`)) continue;
      const o = overlap(a, b);
      if (!o) continue;
      const differentLevels = val(a, 'level') !== val(b, 'level');
      out.push({
        id: `${a.id}-${b.id}-overlap`,
        level: 'note',
        recordIds: [a.id, b.id],
        text: differentLevels
          ? `A central and a State notification overlap from ${o.from} to ${o.to}. Each applies in its own waters: the State's within territorial waters and the central one beyond them.`
          : `Two ${LEVEL[val(a, 'level')] || ''} notifications for different zones (${val(a, 'zone')}; ${val(b, 'zone')}) overlap from ${o.from} to ${o.to}. Check which zone your fishing area falls in.`.replace(/\s+/g, ' '),
        calculation: [`${o.to} - ${o.from} + 1 = ${o.days} days in both`],
      });
    }
  }
  return out;
}

function vesselFindings(vessels, current) {
  const out = [];
  for (const v of vessels) {
    const type = val(v, 'type');
    const zone = zoneKey(val(v, 'zone'));
    const relevant = current.filter((n) => !zone || zoneKey(val(n, 'zone')).includes(zone) || zone.includes(zoneKey(val(n, 'zone'))));
    if (!relevant.length) {
      out.push({ id: `${v.id}-none`, level: 'gap', recordIds: [v.id], text: `No current notification you entered matches the zone of ${val(v, 'label')}. Add the State and central notifications for its waters. ${NOT_PERMITTED}` });
      continue;
    }
    for (const n of relevant) {
      const cover = type ? val(n, COVER_FIELD[type]) : null;
      const id = `${v.id}-${n.id}-vessel`;
      if (!type) out.push({ id, level: 'gap', recordIds: [v.id, n.id], text: `The type of ${val(v, 'label')} is not entered, so it cannot be matched with the vessel categories in ${name(n)}.` });
      else if (cover === 'yes') out.push({ id, level: 'note', recordIds: [v.id, n.id], text: `As you read ${name(n)}, it covers ${VESSEL[type]} such as ${val(v, 'label')}, from ${val(n, 'from') || '?'} to ${val(n, 'to') || '?'}.` });
      else if (cover === 'no') out.push({ id, level: 'note', recordIds: [v.id, n.id], text: `As you read ${name(n)}, it does not list ${VESSEL[type]} such as ${val(v, 'label')}. ${NOT_PERMITTED}` });
      else out.push({ id, level: 'gap', recordIds: [v.id, n.id], text: `It is not clear from your reading of ${name(n)} whether it covers ${VESSEL[type]} such as ${val(v, 'label')}. Ask the fisheries office, and treat the ban as possibly applying until they say. ${NOT_PERMITTED}` });
    }
  }
  return out;
}

function reliefFindings(reliefs, claims, today) {
  const out = [];
  for (const r of reliefs) {
    const scheme = val(r, 'scheme');
    const op = val(r, 'operational');
    if (op !== 'yes') {
      out.push({ id: `${r.id}-open`, level: op === 'no' ? 'note' : 'gap', recordIds: [r.id], text: op === 'no' ? `The circular for ${scheme} says it is not open for this season.` : `It is not clear whether ${scheme} is open for this season. Ask the fisheries office before collecting documents.` });
      continue;
    }
    const from = val(r, 'applyFrom');
    const to = val(r, 'applyTo');
    if (to) {
      const left = daysBetween(today, to);
      out.push({ id: `${r.id}-window`, level: left >= 0 && left <= 2 ? 'check' : 'note', recordIds: [r.id], text: today < (from || today) ? `Applications for ${scheme} open on ${from} and close on ${to}, as entered.` : left >= 0 ? `${left} day${left === 1 ? '' : 's'} left to apply for ${scheme}, counting the last date as open.` : `The application window for ${scheme} closed on ${to}, as entered.`, calculation: [`${to} - ${today} = ${left} days`] });
    } else {
      out.push({ id: `${r.id}-window`, level: 'gap', recordIds: [r.id], text: `The last date to apply for ${scheme} is not known.` });
    }
    const stated = val(r, 'amount');
    for (const c of claims.filter((x) => zoneKey(val(x, 'scheme')) === zoneKey(scheme))) {
      const got = val(c, 'amountReceived');
      if (got !== null && stated !== null) {
        const diff = got - stated;
        out.push({ id: `${c.id}-amount`, level: diff === 0 ? 'note' : 'check', recordIds: [c.id, r.id], text: diff === 0 ? `The amount received for ${scheme} matches the circular.` : `The amount received for ${scheme} differs from the amount in the circular by ${formatMoney(Math.abs(diff))}. Ask the office how it was worked out; it may be paid in parts.`, calculation: [`Received ${formatMoney(got)} - stated ${formatMoney(stated)} = ${formatMoney(diff)}`] });
      } else if (val(c, 'appliedOn') && !val(c, 'receivedOn')) {
        out.push({ id: `${c.id}-amount`, level: 'note', recordIds: [c.id], text: `No payment is recorded yet for the application to ${scheme} made on ${val(c, 'appliedOn')}.`, calculation: [`${today} - ${val(c, 'appliedOn')} = ${daysBetween(val(c, 'appliedOn'), today)} days`] });
      }
    }
  }
  return out;
}

function freshnessFindings(current, reliefs, today) {
  const out = [];
  const stillRelevant = (r) => (r.type === 'notification' ? !val(r, 'to') || today <= val(r, 'to') : !val(r, 'applyTo') || today <= val(r, 'applyTo'));
  for (const r of [...current, ...reliefs]) {
    const seen = val(r, 'checkedOn');
    const age = seen ? daysBetween(seen, today) : null;
    if (age !== null && age > FRESH_DAYS && stillRelevant(r)) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `You last looked for a newer version of this ${r.type === 'notification' ? 'notification' : 'circular'} ${age} days ago. Ban dates and relief circulars can be revised; look again.`, calculation: [`${today} - ${seen} = ${age} days (re-check after ${FRESH_DAYS})`] });
  }
  return out;
}

export function analyseFishingBan(records, ctx = {}) {
  const today = isIsoDay(ctx.today) ? ctx.today : CHECKED;
  const of = (t) => records.filter((r) => r.type === t);
  const notes = of('notification');
  const { current, replaced, conflicts } = resolveNotifications(notes);
  const out = [];
  if (!notes.length) out.push({ id: 'notifications-missing', level: 'gap', text: `No ban notification is entered yet. Add the State notification for territorial waters and the central one for waters beyond. ${NOT_PERMITTED}` });
  return [
    ...out,
    ...supersessionFindings(notes, replaced, conflicts),
    ...todayFindings(current, today),
    ...overlapFindings(current, conflicts),
    ...vesselFindings(of('vessel'), current),
    ...reliefFindings(of('relief'), of('claim'), today),
    ...freshnessFindings(current, of('relief'), today),
  ];
}

export function routeFishingBan(a = {}) {
  const waters = {
    territorial: ['State or Union Territory notification', 'Within territorial waters, fishing is regulated under the coastal State\'s or Union Territory\'s marine fishing law, and its fisheries department notifies the seasonal ban.'],
    beyond: ['Central notification', 'Beyond territorial waters, in the exclusive economic zone, the seasonal ban is notified by the Department of Fisheries, Government of India.'],
    both: ['Both notifications may apply', 'The State or Union Territory notification covers territorial waters and the central notification covers the waters beyond. Enter both.'],
  };
  const [title, text] = waters[a.waters] || ['Which notification applies is not settled yet', 'Ask the fisheries office whether you fish within territorial waters, beyond them, or both.'];
  let uncertain = !waters[a.waters];
  const reasons = [];
  const coast = {
    east: 'East coast States and Union Territories notify their own dates for their waters; the central notification may give separate dates for the east coast.',
    west: 'West coast States and Union Territories notify their own dates for their waters; the central notification may give separate dates for the west coast.',
    islands: 'Island Union Territories notify their own rules; check with the Union Territory\'s fisheries department.',
  };
  if (coast[a.coast]) reasons.push(coast[a.coast]);
  else uncertain = true;
  if (VESSEL[a.vessel]) reasons.push(`Check whether the current notification lists ${VESSEL[a.vessel]}. Do not assume a vessel type is left out.`);
  else uncertain = true;
  reasons.push('This page never says that fishing is permitted on a day. Only the current notification and the fisheries office can say that.');
  return { title, text, reasons, uncertain };
}

const coverStates = { kind: 'select', states: ['unknown'], options: [{ id: 'yes', label: 'Yes, it is listed' }, { id: 'no', label: 'No, it is not listed' }, { id: 'unclear', label: 'Unclear' }] };

export default {
  slug: 'fishing-ban-relief-navigator',
  issue: 3187,
  title: 'Coastal fishing-ban calendar, vessel categories and relief claims',
  summary: 'Keep the central and State fishing-ban notifications for your coast and zone with their dates, see which one replaces which, count ban days and overlaps, read the vessel categories against your boat, and prepare a livelihood-relief claim with its receipts where a scheme is open.',
  jurisdiction: 'India. Coastal States and Union Territories regulate fishing in their territorial waters under their own marine fishing laws; the Government of India notifies the ban beyond territorial waters. No current notification, vessel category, gear rule or relief scheme was checked for any State.',
  reviewNote: 'A qualified person has not reviewed this workspace. It holds only the dates and categories you enter from notifications, never decides that fishing is permitted, and cannot tell you about a notification you have not entered. Confirm with your fisheries office.',
  urgentNote: 'For weather warnings and sea conditions, follow the official forecasts and the fisheries department\'s instructions, whatever this page shows.',
  intro: [
    'Enter each ban notification you have, central or State, with its zone, dates, the vessel types it lists and, if it says so, the notification it replaces. Then add your vessel, any relief circular and your application.',
    'Never enter your vessel registration number, Aadhaar, bank account or phone number here. The workspace does not need them.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the notifications you entered. Outside the dates you entered, the workspace does not say fishing is permitted.',
  provenance: [
    { id: 'gazette', label: 'Notification or order from the fisheries department or Government' },
    { id: 'office', label: 'Fisheries office notice board or letter' },
    { id: 'news', label: 'Newspaper or radio announcement' },
    { id: 'own', label: 'Your own note' },
  ],
  questions: [
    { id: 'coast', text: 'Which coast do you fish on?', options: [
      { id: 'east', label: 'East coast' },
      { id: 'west', label: 'West coast' },
      { id: 'islands', label: 'Andaman and Nicobar Islands or Lakshadweep' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'waters', text: 'Where do you fish?', options: [
      { id: 'territorial', label: 'Near shore, within territorial waters' },
      { id: 'beyond', label: 'Beyond territorial waters' },
      { id: 'both', label: 'Both' },
      { id: 'unsure', label: 'Not sure' },
    ] },
    { id: 'vessel', text: 'What kind of vessel?', options: [
      { id: 'traditional', label: 'Non-motorised traditional craft' },
      { id: 'motorised', label: 'Motorised craft with an outboard engine' },
      { id: 'mechanised', label: 'Mechanised boat with an inboard engine' },
      { id: 'unsure', label: 'Not sure' },
    ] },
  ],
  questionsTitle: 'Which notification may apply',
  route: routeFishingBan,
  sources: [
    { id: 'tn', label: 'Fisheries Department, Government of Tamil Nadu', url: 'https://www.fisheries.tn.gov.in/', checkedOn: CHECKED, covers: 'An east coast State fisheries department. Its site lists welfare schemes, including ban-period relief, as an example of where State notices are published.' },
    { id: 'odisha', label: 'Directorate of Fisheries, Odisha', url: 'https://fisheries.odisha.gov.in/', checkedOn: CHECKED, covers: 'An east coast State fisheries directorate\'s website, where State notices and schemes are published.' },
    { id: 'maharashtra', label: 'Fisheries Department, Maharashtra', url: 'https://fisheries.maharashtra.gov.in/', checkedOn: CHECKED, covers: 'A west coast State fisheries department\'s website, mainly in Marathi, where State notices and schemes are published.' },
    { id: 'goa', label: 'Directorate of Fisheries, Government of Goa', url: 'https://fisheries.goa.gov.in/', checkedOn: CHECKED, covers: 'A west coast State fisheries directorate\'s website, where State notices and schemes are published.' },
    { id: 'incois', label: 'Indian National Centre for Ocean Information Services', url: 'https://incois.gov.in/', checkedOn: CHECKED, covers: 'National centre that publishes ocean information for fishers, such as ocean state forecasts and advisories.' },
    { id: 'code', label: 'India Code', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of Indian Acts, including State Acts where the State has added them, such as State marine fishing regulation Acts.' },
  ],
  steps: [
    { title: 'Find your State\'s notification', what: 'Get the current ban notification for territorial waters from your State or Union Territory fisheries department, office or notice board, with its number and date.', who: 'State fisheries department or local fisheries office', sources: ['tn', 'odisha', 'maharashtra', 'goa'] },
    { title: 'Find the central notification', what: 'For fishing beyond territorial waters, ask the fisheries office for the Government of India\'s ban notification for your coast.', who: 'Fisheries office', sources: ['tn', 'odisha'] },
    { title: 'Check the law behind it', what: 'The State\'s marine fishing regulation Act and rules say which vessels and gear are covered. Find them on India Code or ask the fisheries office.', sources: ['code'] },
    { title: 'Ask about relief only when a scheme is open', what: 'Ask the fisheries office whether a ban-period relief or livelihood support scheme is open this season, which documents it asks for and the last date.', who: 'Fisheries office', sources: ['tn', 'maharashtra', 'goa'] },
    { title: 'Keep receipts', what: 'Keep the application acknowledgement and record any payment received, with the date and amount.', sources: ['tn'] },
    { title: 'Watch the weather', what: 'Follow official ocean and weather advisories before going out, whatever the ban dates.', sources: ['incois'] },
  ],
  checklists: [
    { id: 'relief', title: 'For a relief application, where a scheme is open', note: 'The circular decides what is needed. This is a reminder list, not the scheme\'s list.', items: ['The circular or notice for this season, with its date', 'Proof of being a registered fisher, as the circular asks', 'Membership of a fishers\' society, if the circular asks', 'Vessel documents, if the circular asks', 'Application acknowledgement', 'Record of any payment received'] },
    { id: 'notices', title: 'Notifications to keep', items: ['State notification for territorial waters, with any revision', 'Central notification for waters beyond, with any revision', 'Any order on gear or area restrictions'] },
  ],
  glossary: [
    { term: 'Fishing ban period', also: 'मत्स्यन प्रतिबंध अवधि', meaning: 'Days on which fishing by the vessels a notification lists is not allowed, usually during the breeding season.' },
    { term: 'Territorial waters', also: 'प्रादेशिक जल', meaning: 'The sea up to 12 nautical miles from the coast\'s baseline. Coastal States and Union Territories regulate fishing here.' },
    { term: 'Exclusive economic zone (EEZ)', also: 'अनन्य आर्थिक क्षेत्र', meaning: 'The sea beyond territorial waters, out to 200 nautical miles, where the Government of India regulates fishing.' },
    { term: 'Mechanised boat', also: 'यंत्रीकृत नाव', meaning: 'A boat with an inboard engine, such as a trawler.' },
    { term: 'Motorised craft', also: 'मोटर चालित नाव', meaning: 'A traditional craft fitted with an outboard engine.' },
    { term: 'Supersede', also: 'अधिक्रमण', meaning: 'When a newer notification says it replaces an older one.' },
    { term: 'Relief or livelihood support', also: 'राहत सहायता', meaning: 'Money or food support some States give fishers during the ban, under a scheme open for that season.' },
  ],
  recordTypes: [
    {
      id: 'notification',
      label: 'Ban notification',
      plural: 'ban notifications',
      description: 'One entry per notification or revision. Copy the zone, dates and vessel lists as written.',
      provenance: ['gazette', 'office', 'news', 'own'],
      compare: true,
      dates: [{ field: 'issuedOn', label: 'Notification issued' }, { field: 'from', label: 'Ban starts' }, { field: 'to', label: 'Ban ends' }],
      summary: (r) => `${val(r, 'level') === 'central' ? 'Central' : 'State'} ban ${val(r, 'ref') || ''}: ${val(r, 'zone') || '?'}`.replace(/\s+/g, ' '),
      fields: [
        { id: 'level', label: 'Issued by', kind: 'select', required: true, options: [{ id: 'central', label: 'Government of India' }, { id: 'state', label: 'State or Union Territory' }] },
        { id: 'issuer', label: 'Department as printed', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'ref', label: 'Notification number', kind: 'ref', maxLength: 60, states: ['unknown', 'unreadable'] },
        { id: 'issuedOn', label: 'Issued on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'zone', label: 'Coast or zone as written', kind: 'text', required: true, maxLength: 160, help: 'For example "East coast, beyond territorial waters" or "State waters".' },
        { id: 'waters', label: 'Waters', kind: 'select', states: ['unknown'], options: [{ id: 'territorial', label: 'Territorial waters' }, { id: 'beyond', label: 'Beyond territorial waters' }, { id: 'both', label: 'Both' }] },
        { id: 'from', label: 'Ban from (first day)', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'to', label: 'Ban until (last day)', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'supersedes', label: 'Notification it says it replaces', kind: 'ref', maxLength: 60, states: ['na', 'unknown'] },
        { id: 'coversMechanised', label: 'Lists mechanised boats', ...coverStates },
        { id: 'coversMotorised', label: 'Lists motorised craft', ...coverStates },
        { id: 'coversTraditional', label: 'Lists non-motorised traditional craft', ...coverStates },
        { id: 'activities', label: 'Prohibited activities, gear or areas as written', kind: 'longtext', states: ['unknown', 'blank'] },
        { id: 'checkedOn', label: 'When you last looked for a newer version', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'vessel',
      label: 'Vessel',
      plural: 'vessels',
      description: 'Your boat, without its registration number.',
      provenance: ['own'],
      summary: (r) => val(r, 'label') || 'Vessel',
      fields: [
        { id: 'label', label: 'Name you use for it', kind: 'text', required: true, maxLength: 40, help: 'Such as "Boat 1".' },
        { id: 'type', label: 'Type', kind: 'select', states: ['unknown'], options: Object.entries(VESSEL).map(([id, label]) => ({ id, label: label.replace(/^./, (c) => c.toUpperCase()) })) },
        { id: 'lengthM', label: 'Length overall', kind: 'number', unit: 'm', min: 0, max: 200, states: ['unknown', 'na'] },
        { id: 'engineHp', label: 'Engine power', kind: 'number', unit: 'HP', min: 0, max: 10000, states: ['unknown', 'na'] },
        { id: 'gear', label: 'Main fishing gear', kind: 'text', maxLength: 80, states: ['unknown'] },
        { id: 'zone', label: 'Where it fishes (zone as in the notifications)', kind: 'text', maxLength: 160, states: ['unknown'] },
      ],
    },
    {
      id: 'relief',
      label: 'Relief circular',
      plural: 'relief circulars',
      provenance: ['gazette', 'office', 'news'],
      dates: [{ field: 'applyFrom', label: 'Relief applications open' }, { field: 'applyTo', label: 'Relief applications close' }],
      summary: (r) => `Relief: ${val(r, 'scheme') || '?'}`,
      fields: [
        { id: 'scheme', label: 'Scheme name as written', kind: 'text', required: true, maxLength: 160 },
        { id: 'issuedBy', label: 'Issued by', kind: 'select', states: ['unknown'], options: [{ id: 'central', label: 'Government of India' }, { id: 'state', label: 'State or Union Territory' }, { id: 'joint', label: 'Both together' }] },
        { id: 'issuedOn', label: 'Issued on', kind: 'date', states: ['unknown'] },
        { id: 'season', label: 'Season or year it covers', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'operational', label: 'Open for this season', kind: 'select', states: ['unknown'], options: [{ id: 'yes', label: 'Yes, the circular says it is open' }, { id: 'no', label: 'No, it says it is not open' }, { id: 'unclear', label: 'Unclear' }] },
        { id: 'amount', label: 'Amount per beneficiary as stated', kind: 'money', states: ['unknown', 'na', 'blank'] },
        { id: 'applyFrom', label: 'Applications from', kind: 'date', states: ['unknown', 'na'] },
        { id: 'applyTo', label: 'Applications until', kind: 'date', states: ['unknown', 'na'] },
        { id: 'documents', label: 'Documents asked for, as written', kind: 'longtext', states: ['unknown', 'blank'] },
        { id: 'checkedOn', label: 'When you last looked for a newer version', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'claim',
      label: 'Relief application',
      plural: 'relief applications',
      provenance: ['own', 'office'],
      dates: [{ field: 'appliedOn', label: 'Applied for relief' }, { field: 'receivedOn', label: 'Relief received' }],
      summary: (r) => `Application: ${val(r, 'scheme') || '?'}`,
      fields: [
        { id: 'scheme', label: 'Scheme name, as in the circular entry', kind: 'text', required: true, maxLength: 160 },
        { id: 'appliedOn', label: 'Applied on', kind: 'date', states: ['unknown'] },
        { id: 'ref', label: 'Acknowledgement number', kind: 'ref', maxLength: 40, states: ['unknown', 'na'] },
        { id: 'receivedOn', label: 'Payment received on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'amountReceived', label: 'Amount received', kind: 'money', states: ['unknown', 'na'] },
        { id: 'note', label: 'Your note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseFishingBan,
  example: {
    title: 'an invented east coast season with a revised State notification',
    today: '2026-05-01',
    records: [
      { type: 'notification', provenance: 'office', values: { level: 'central', issuer: 'Example central fisheries order', ref: 'CEN-EX-1', issuedOn: '2026-03-01', zone: 'East coast', waters: 'beyond', from: '2026-04-12', to: '2026-06-11', supersedes: { state: 'na' }, coversMechanised: 'yes', coversMotorised: 'yes', coversTraditional: 'no', activities: { state: 'blank' }, checkedOn: '2026-03-01' } },
      { type: 'notification', provenance: 'gazette', values: { level: 'state', issuer: 'Example State fisheries department', ref: 'ST-EX-1', issuedOn: '2026-03-05', zone: 'East coast', waters: 'territorial', from: '2026-04-12', to: '2026-06-11', supersedes: { state: 'na' }, coversMechanised: 'yes', coversMotorised: 'unclear', coversTraditional: 'no', checkedOn: '2026-03-05' } },
      { type: 'notification', provenance: 'gazette', values: { level: 'state', issuer: 'Example State fisheries department', ref: 'ST-EX-2', issuedOn: '2026-04-05', zone: 'East coast', waters: 'territorial', from: '2026-04-15', to: '2026-06-14', supersedes: 'ST-EX-1', coversMechanised: 'yes', coversMotorised: 'unclear', coversTraditional: 'no', checkedOn: '2026-04-28' } },
      { type: 'vessel', provenance: 'own', values: { label: 'Boat 1', type: 'motorised', lengthM: '9', engineHp: '25', gear: 'Gill net', zone: 'East coast' } },
      { type: 'relief', provenance: 'office', values: { scheme: 'Example ban-period relief', issuedBy: 'state', issuedOn: '2026-04-20', season: '2026', operational: 'yes', amount: '5,000', applyFrom: '2026-04-21', applyTo: '2026-05-20', documents: 'Fisher identity card and society membership, as the circular lists.', checkedOn: '2026-04-21' } },
      { type: 'claim', provenance: 'own', values: { scheme: 'Example ban-period relief', appliedOn: '2026-04-25', ref: 'ACK-EX-9', receivedOn: { state: 'unknown' }, amountReceived: { state: 'unknown' } } },
    ],
  },
};
