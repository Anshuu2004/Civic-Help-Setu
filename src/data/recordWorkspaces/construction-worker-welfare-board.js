// Building and construction worker welfare-board benefit lifecycle and cess-record workspace (#3156).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// Eligibility output is advisory: every board-rule finding names the rule and citation it used.
import { addDays, daysBetween, formatMoney, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
// Code on Social Security, 2020, section 106 as read on India Code (2026-12-11): a building
// worker aged 18 to 60 with at least ninety days of building work in the preceding twelve
// months is registered as a beneficiary; section 107 ends that at sixty or after a year with
// fewer than ninety days of such work.
export const MIN_WORK_DAYS = 90;
export const MIN_AGE = 18;
export const MAX_AGE = 60;
export const STALE_AFTER_DAYS = 180;

const PATHS = { registration: 'Registration', renewal: 'Renewal', benefit: 'Benefit', appeal: 'Appeal or review' };
const CATEGORY_LABEL = {
  maternity: 'Maternity', education: 'Education of children', marriage: 'Marriage', death: 'Death or funeral', accident: 'Accident or disability',
  medical: 'Medical', pension: 'Pension', housing: 'Housing', tools: 'Tools or skill training', other: 'Other',
};

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

/** Whole calendar months from a to b (b later), counting a month only once its day is reached. */
export function monthsBetween(a, b) {
  if (!isIsoDay(a) || !isIsoDay(b)) return null;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am) - (bd < ad ? 1 : 0);
}

function profileOf(records) {
  return records.find((r) => r.type === 'profile') || null;
}

function ruleName(r) {
  const cite = val(r, 'citation');
  return `"${val(r, 'title') || r.id}"${cite ? ` (${cite})` : ''}`;
}

/**
 * Days of building work certified in the twelve months before `onDay`.
 * A certificate wholly inside the window counts in full; one that crosses
 * the window's edge cannot be split by this workspace, so it is reported.
 */
export function workDaysBefore(certs, onDay) {
  if (!isIsoDay(onDay)) return null;
  const start = addDays(onDay, -365);
  const end = addDays(onDay, -1);
  const lines = [`Window: ${start} to ${end}`];
  let total = 0;
  const unknown = [];
  const straddling = [];
  for (const c of certs) {
    const from = val(c, 'from');
    const to = val(c, 'to');
    const days = val(c, 'days');
    if (!from || !to) {
      unknown.push(c.id);
      continue;
    }
    if (to < start || from > end) continue;
    if (from < start || to > end) {
      straddling.push(c.id);
      continue;
    }
    if (days === null) {
      unknown.push(c.id);
      continue;
    }
    const span = daysBetween(from, to) + 1;
    if (days > span) {
      unknown.push(c.id);
      lines.push(`${from} to ${to}: ${days} days certified, but the period has only ${span} days`);
      continue;
    }
    total += days;
    lines.push(`${from} to ${to}: ${days} days`);
  }
  lines.push(`Total = ${total} days`);
  return { start, end, total, unknown, straddling, lines };
}

function registrationFinding(records, onDay, label) {
  const certs = records.filter((r) => r.type === 'workCert');
  const w = workDaysBefore(certs, onDay);
  if (!w) return { id: `${label}-days`, level: 'gap', text: `The ${label} date is not known, so the days of work in the twelve months before it cannot be added up.` };
  const extra = [];
  if (w.unknown.length) extra.push(`${w.unknown.length} certificate${w.unknown.length === 1 ? ' has' : 's have'} dates or days that are not known or do not fit the period`);
  if (w.straddling.length) extra.push(`${w.straddling.length} certificate${w.straddling.length === 1 ? ' crosses' : 's cross'} the edge of the window and ${w.straddling.length === 1 ? 'is' : 'are'} not counted; ask the issuer for the days inside the window`);
  const text = `For a ${label} on ${onDay}, the certificates you entered show ${w.total} days of building work in the twelve months before it. The Code on Social Security, 2020 asks for at least ${MIN_WORK_DAYS} days in the preceding twelve months; the board decides.${extra.length ? ` ${extra.join('; ')}.` : ''}`;
  let level = w.total >= MIN_WORK_DAYS ? 'note' : 'check';
  if (w.total < MIN_WORK_DAYS && (w.unknown.length || w.straddling.length)) level = 'gap';
  return { id: `${label}-days`, level, text, calculation: [...w.lines, `Needed = ${MIN_WORK_DAYS} days`] };
}

/** Registration validity on the card against today and any renewal you applied for. */
export function renewalFinding(profile, applications, today) {
  if (!profile) return null;
  const until = val(profile, 'validUntil');
  if (!until) return { id: 'renewal', level: 'gap', recordIds: [profile.id], text: 'The date your registration is valid until is not known. It is usually printed on the card or the renewal receipt.' };
  if (!isIsoDay(today)) return null;
  const left = daysBetween(today, until);
  const renewals = applications.filter((a) => val(a, 'path') === 'renewal' && val(a, 'appliedOn'));
  const lastRenewal = renewals.map((a) => val(a, 'appliedOn')).sort().pop() || null;
  const lines = [`Valid until = ${until}`, `Today = ${today}`, left >= 0 ? `Days left = ${left}` : `Days since it ended = ${-left}`];
  if (lastRenewal) lines.push(`Last renewal applied on ${lastRenewal}`);
  if (left < 0) {
    return { id: 'renewal', level: 'check', recordIds: [profile.id], text: `The registration shown as valid until ${until} has passed.${lastRenewal ? ` The last renewal you recorded was applied for on ${lastRenewal}; if it extended the registration, enter the new date from its receipt.` : ' No renewal is recorded.'} Ask the board how renewal after that date is handled and whether benefits are affected meanwhile.`, calculation: lines };
  }
  if (left <= 60) return { id: 'renewal', level: 'check', recordIds: [profile.id], text: `The registration is valid for ${left} more day${left === 1 ? '' : 's'}, until ${until}. Ask the board what is needed to renew it in time.`, calculation: lines };
  return { id: 'renewal', level: 'note', recordIds: [profile.id], text: `The registration is valid until ${until}, ${left} days from today.`, calculation: lines };
}

/** Your own contribution receipts: total paid and gaps between periods. */
export function contributionFindings(contributions) {
  const out = [];
  if (!contributions.length) return out;
  const dated = contributions.filter((c) => val(c, 'periodFrom') && val(c, 'periodTo')).sort((a, b) => (val(a, 'periodFrom') < val(b, 'periodFrom') ? -1 : 1));
  for (let i = 1; i < dated.length; i += 1) {
    const prevEnd = val(dated[i - 1], 'periodTo');
    const nextStart = val(dated[i], 'periodFrom');
    const gap = daysBetween(prevEnd, nextStart) - 1;
    if (gap > 0) out.push({ id: `${dated[i].id}-gap`, level: 'check', recordIds: [dated[i - 1].id, dated[i].id], text: `${gap} day${gap === 1 ? ' is' : 's are'} not covered by your contribution receipts, between ${prevEnd} and ${nextStart}. Ask the board whether this counts as a break in membership, and whether a receipt is missing.`, calculation: [`${nextStart} - ${prevEnd} - 1 = ${gap} days`] });
    if (gap < 0) out.push({ id: `${dated[i].id}-overlap`, level: 'note', recordIds: [dated[i - 1].id, dated[i].id], text: `Two contribution receipts overlap by ${-gap} day${gap === -1 ? '' : 's'}. Check whether one was paid twice.` });
  }
  const amounts = contributions.map((c) => val(c, 'amount'));
  const known = amounts.filter((a) => a !== null);
  const total = known.reduce((s, a) => s + a, 0);
  out.push({
    id: 'contributions',
    level: known.length === amounts.length ? 'note' : 'gap',
    text: known.length === amounts.length
      ? `${contributions.length} contribution receipt${contributions.length === 1 ? '' : 's'} recorded, totalling ${formatMoney(total)}.${dated.length ? ` They cover up to ${val(dated[dated.length - 1], 'periodTo')}.` : ''}`
      : `${amounts.length - known.length} contribution receipt${amounts.length - known.length === 1 ? ' has' : 's have'} no amount entered, so the total cannot be added up.`,
    calculation: known.length > 1 ? [`${known.map(formatMoney).join(' + ')} = ${formatMoney(total)}`] : [],
  });
  return out;
}

/** The version of a board rule in force on a day, for one path and benefit category in one State. */
export function ruleVersionOn(rules, { state, path, category }, day) {
  const matching = rules.filter((r) => norm(val(r, 'state')) === norm(state) && val(r, 'path') === path && (path !== 'benefit' || val(r, 'category') === category));
  const live = matching.filter((r) => {
    const from = val(r, 'effectiveFrom');
    const to = val(r, 'effectiveTo');
    return from && from <= day && (!to || to >= day);
  });
  return { matching, live };
}

function applicationFindingsFor(app, profile, rules, today, appeals) {
  const out = [];
  const path = val(app, 'path');
  const category = val(app, 'category');
  const day = val(app, 'appliedOn');
  const state = profile ? val(profile, 'state') : null;
  const what = path === 'benefit' ? `${(CATEGORY_LABEL[category] || 'benefit').toLowerCase()} benefit application` : `${(PATHS[path] || 'application').toLowerCase()} application`;
  if (!day) {
    out.push({ id: `${app.id}-date`, level: 'gap', recordIds: [app.id], text: `The date of the ${what} is not known, so the rule in force that day cannot be found.` });
    return out;
  }
  if (path === 'benefit' || path === 'appeal') {
    const { matching, live } = ruleVersionOn(rules, { state, path, category }, day);
    if (!matching.length) {
      out.push({ id: `${app.id}-rule`, level: 'gap', recordIds: [app.id], text: `No ${state || 'board'} rule for the ${what} is recorded, so the evidence needed and the conditions cannot be shown. Add the board's notice or form with its dates.` });
    } else if (!live.length) {
      out.push({ id: `${app.id}-rule`, level: 'gap', recordIds: [app.id, ...matching.map((r) => r.id)], text: `None of the versions you recorded for the ${what} was in force on ${day}. Find the version in force that day.`, calculation: matching.map((r) => `${ruleName(r)}: from ${val(r, 'effectiveFrom') || 'not known'}${val(r, 'effectiveTo') ? ` to ${val(r, 'effectiveTo')}` : ''}`) });
    } else if (live.length > 1) {
      out.push({ id: `${app.id}-rule`, level: 'check', recordIds: [app.id, ...live.map((r) => r.id)], text: `${live.length} versions you recorded for the ${what} were in force on ${day}. Ask the board which one applies, and enter the end date of the one it replaced.`, calculation: live.map((r) => ruleName(r)) });
    } else {
      const r = live[0];
      const lines = [`Version in force on ${day}: ${ruleName(r)}, from ${val(r, 'effectiveFrom')}${val(r, 'effectiveTo') ? ` to ${val(r, 'effectiveTo')}` : ''}`];
      if (val(r, 'evidence')) lines.push(`Evidence the rule asks for: ${val(r, 'evidence')}`);
      if (val(r, 'amount') !== null) lines.push(`Amount printed in the rule: ${formatMoney(val(r, 'amount'))}`);
      let level = 'note';
      const notes = [];
      const minMonths = val(r, 'minMonths');
      const registered = profile ? val(profile, 'registeredOn') : null;
      if (minMonths !== null) {
        const m = registered ? monthsBetween(registered, day) : null;
        if (m === null) {
          notes.push('the months of membership cannot be counted because the registration date is not known');
          if (level === 'note') level = 'gap';
        } else {
          lines.push(`Membership: ${registered} to ${day} = ${m} whole months; the rule asks for ${minMonths}`);
          if (m < minMonths) {
            notes.push(`the membership counted is ${m} months, fewer than the ${minMonths} the rule asks for`);
            level = 'check';
          }
        }
      }
      const window = val(r, 'windowDays');
      const eventOn = val(app, 'eventOn');
      if (window !== null) {
        if (!eventOn) {
          notes.push('the date of the event is not known, so the time allowed to apply cannot be counted');
          if (level === 'note') level = 'gap';
        } else {
          const taken = daysBetween(eventOn, day);
          lines.push(`Applied ${taken} days after the event on ${eventOn}; the rule allows ${window} days`);
          if (taken > window) {
            notes.push(`it was made ${taken} days after the event, more than the ${window} days in the rule`);
            level = 'check';
          }
        }
      }
      out.push({ id: `${app.id}-rule`, level, recordIds: [app.id, r.id], text: `The ${what} on ${day} is matched with ${ruleName(r)}.${notes.length ? ` By your entries, ${notes.join(', and ')}. Ask the board how it applies this.` : ' This is advisory: the board decides.'}`, calculation: lines });
    }
  }
  const status = val(app, 'status');
  if (status === 'rejected') {
    const appealRules = rules.filter((r) => val(r, 'path') === 'appeal' && norm(val(r, 'state')) === norm(state));
    const later = appeals.filter((x) => val(x, 'appliedOn') && val(x, 'appliedOn') >= day && x.id !== app.id);
    if (later.length) out.push({ id: `${app.id}-rejected`, level: 'note', recordIds: [app.id, ...later.map((x) => x.id)], text: `The ${what} was rejected; an appeal or review is recorded after it.` });
    else if (!appealRules.length) out.push({ id: `${app.id}-rejected`, level: 'gap', recordIds: [app.id], text: `The ${what} was rejected${val(app, 'reason') ? ` with the reason "${val(app, 'reason')}"` : ''}, and no appeal or review route for ${state || 'your board'} is recorded. Ask the board or the State labour department for the route and its time limit in writing.` });
    else out.push({ id: `${app.id}-rejected`, level: 'check', recordIds: [app.id, ...appealRules.map((r) => r.id)], text: `The ${what} was rejected${val(app, 'reason') ? ` with the reason "${val(app, 'reason')}"` : ''}. The appeal or review route you recorded: ${appealRules.map(ruleName).join('; ')}. Check its time limit.` });
  }
  if (status === 'pending' && isIsoDay(today)) {
    const waited = daysBetween(day, today);
    if (waited > 60) out.push({ id: `${app.id}-pending`, level: 'note', recordIds: [app.id], text: `The ${what} has been pending for ${waited} days. Ask the board for its status with the receipt reference.`, calculation: [`${today} - ${day} = ${waited} days`] });
  }
  return out;
}

function ruleFindings(rules, profile, today) {
  const out = [];
  const state = profile ? val(profile, 'state') : null;
  for (const r of rules) {
    if (state && val(r, 'state') && norm(val(r, 'state')) !== norm(state)) {
      out.push({ id: `${r.id}-other-state`, level: 'note', recordIds: [r.id], text: `${ruleName(r)} is a rule of the ${val(r, 'state')} board. You are registered with the ${state} board, so it is not used in the checks above.` });
      continue;
    }
    if (stateOf(r, 'citation') !== 'value') out.push({ id: `${r.id}-citation`, level: 'gap', recordIds: [r.id], text: `${ruleName(r)} has no notice number or citation. Add it, so the advice above can be traced to the board's own words.` });
    const checked = val(r, 'lastChecked');
    if (!checked) out.push({ id: `${r.id}-fresh`, level: 'gap', recordIds: [r.id], text: `When ${ruleName(r)} was last checked with the board is not known.` });
    else if (isIsoDay(today) && daysBetween(checked, today) > STALE_AFTER_DAYS) out.push({ id: `${r.id}-fresh`, level: 'check', recordIds: [r.id], text: `${ruleName(r)} was last checked ${daysBetween(checked, today)} days ago. Boards revise benefits; check the current notice.` });
  }
  return out;
}

function cessFindings(queries, today) {
  return queries.map((q) => {
    const asked = val(q, 'askedOn');
    const reply = val(q, 'reply');
    if (reply) return { id: `${q.id}-cess`, level: 'note', recordIds: [q.id], text: `Your question about cess for ${val(q, 'site') || 'a work site'} has a reply recorded.` };
    if (!asked) return { id: `${q.id}-cess`, level: 'gap', recordIds: [q.id], text: `The date you asked about cess for ${val(q, 'site') || 'a work site'} is not known.` };
    const waited = isIsoDay(today) ? daysBetween(asked, today) : null;
    return { id: `${q.id}-cess`, level: 'note', recordIds: [q.id], text: `You asked ${val(q, 'askedWhom') || 'an office'} about cess for ${val(q, 'site') || 'a work site'} on ${asked}${waited !== null ? `, ${waited} days ago,` : ''} and no reply is recorded. A written question with its date helps if you need to follow up.` };
  });
}

export function analyseConstructionWorker(records, ctx = {}) {
  const today = ctx.today;
  const profile = profileOf(records);
  const rules = records.filter((r) => r.type === 'boardRule');
  const apps = records.filter((r) => r.type === 'application');
  const own = rules.filter((r) => !profile || !val(profile, 'state') || !val(r, 'state') || norm(val(r, 'state')) === norm(val(profile, 'state')));
  const out = [];
  if (!profile) out.push({ id: 'profile', level: 'gap', text: 'Your registration details are not entered yet, so the board, renewal date and membership months are not known.' });
  else {
    if (!val(profile, 'state')) out.push({ id: 'profile-state', level: 'gap', recordIds: [profile.id], text: 'The State of your board is not entered, so rules from different States cannot be told apart.' });
    const age = val(profile, 'age');
    if (age !== null && (age < MIN_AGE || age >= MAX_AGE)) out.push({ id: 'profile-age', level: 'check', recordIds: [profile.id], text: `The age entered (${age}) is outside the range of ${MIN_AGE} to under ${MAX_AGE} that the Code uses for registration. A person who was a beneficiary for at least three years before turning sixty may get other benefits; ask the board.` });
  }
  const regApps = apps.filter((a) => ['registration', 'renewal'].includes(val(a, 'path')));
  for (const a of regApps) {
    const f = registrationFinding(records, val(a, 'appliedOn'), val(a, 'path'));
    out.push({ ...f, id: `${a.id}-days`, recordIds: [a.id] });
  }
  const r = renewalFinding(profile, apps, today);
  if (r) out.push(r);
  out.push(...contributionFindings(records.filter((x) => x.type === 'contribution')));
  const appeals = apps.filter((a) => val(a, 'path') === 'appeal');
  for (const a of apps) out.push(...applicationFindingsFor(a, profile, own, today, appeals));
  out.push(...ruleFindings(rules, profile, today));
  out.push(...cessFindings(records.filter((x) => x.type === 'cessQuery'), today));
  return out;
}

export default {
  slug: 'construction-worker-welfare-board',
  issue: 3156,
  title: 'Construction worker welfare-board benefits and cess records',
  summary: 'Keep your welfare-board registration, renewal, work-day certificates, contribution receipts, benefit applications and appeals in order, match each application with the board rule in force that day, and see where to ask about an employer\'s cess through official channels.',
  jurisdiction: 'India. The Code on Social Security, 2020 was read on India Code on 2026-12-11. Each State has its own Building Workers\' Welfare Board, forms, benefits, amounts and time limits; none was checked for any State.',
  reviewNote: 'Eligibility shown here is advisory only and every finding names the board rule it used. A qualified person has not reviewed this workspace. The board decides; confirm with it or the State labour department before relying on this.',
  intro: [
    'Construction workers registered with a State welfare board renew their registration, keep proof of work and contributions, and apply for benefits such as maternity, education or accident assistance. Each board publishes its own forms and benefit notices, and they change over time.',
    'Enter your registration details, work-day certificates, contribution receipts, the board rules you found (with dates and notice numbers) and your applications. Never enter your Aadhaar number, bank details or any password here.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the values and board rules you entered. Each point is advisory, names its rule, and is not a decision on any benefit.',
  sections: [
    { id: 'paths', title: 'Four separate paths', paragraphs: ['Keep each path apart: each has its own form, evidence and dates.'], items: ['Registration: becoming a beneficiary of the board. The Code asks for building work on at least ninety days in the preceding twelve months and an age from eighteen to sixty.', 'Renewal: keeping the registration valid, usually with a contribution and fresh proof of work, by the date on your card.', 'Benefit: an application for one benefit category, under the board\'s notice in force on the day you apply.', 'Appeal or review: asking the board or the authority named in its rules to look again at a rejection.'] },
    { id: 'cess', title: 'Asking about an employer\'s cess', paragraphs: ['The welfare cess is paid by employers, not by workers. The Code says it is between one and two per cent of the cost of construction as the Central Government notifies, collected from the employer, deducted at source on government works, or collected in advance through the local authority that approves a building.', 'A worker can ask the State welfare board or the State labour department in writing whether cess was paid for a site, or ask the local authority that approved the building. Record the date you asked and the reply. This is a question, not an allegation against anyone.'] },
  ],
  provenance: [
    { id: 'card', label: 'Registration card or board receipt' },
    { id: 'notice', label: 'Board notice, form or circular' },
    { id: 'certificate', label: 'Work certificate from an employer, contractor or union' },
    { id: 'letter', label: 'Letter or message from the board or an office' },
    { id: 'own', label: 'Your own note' },
  ],
  sources: [
    { id: 'code', label: 'India Code: the Code on Social Security, 2020', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. The Code provides for the building workers\' cess (section 100), registration of building workers as beneficiaries (section 106) and cessation (section 107), and repeals the Building and Other Construction Workers\' Welfare Cess Act, 1996 while saving notifications and schemes made under it (section 164).' },
    { id: 'states', label: 'Chief Labour Commissioner (Central): State labour departments', url: 'https://clc.gov.in/state-labour-departments/', checkedOn: CHECKED, covers: 'Links to the labour departments of the States, through which State welfare boards, their notices and forms can be found.' },
    { id: 'cpgrams', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'The Government\'s portal for public grievances to ministries and departments.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'Find your board\'s notices', what: 'Find your State\'s Building Workers\' Welfare Board through the State labour department, and note each form and benefit notice with its date and number.', who: 'State labour department or welfare board', sources: ['states'] },
    { title: 'Register or renew', what: 'Keep proof of work days for the twelve months before you apply and the renewal date on your card.', who: 'Welfare board office', sources: ['code', 'states'] },
    { title: 'Apply for a benefit', what: 'Use the board\'s current form and attach the evidence its notice lists. Keep the receipt and its reference.', who: 'Welfare board office', sources: ['states'] },
    { title: 'Ask about cess', what: 'Ask the board, the State labour department or the local authority that approved the building, in writing, whether cess was paid for a site.', who: 'Welfare board, labour department or local authority', sources: ['code', 'states'] },
    { title: 'If an application is rejected', what: 'Ask for the reason in writing and follow the board\'s appeal or review route. A grievance about a department can also go through CPGRAMS.', who: 'Welfare board, then CPGRAMS', sources: ['states', 'cpgrams'] },
    { title: 'Free legal help', what: 'A District Legal Services Authority can help with a rejection or a dispute.', who: 'District Legal Services Authority', sources: ['nalsa'] },
  ],
  checklists: [
    { id: 'registration', title: 'Registration and renewal', items: ['Proof of age the board accepts', 'Work certificates covering at least ninety days in the last twelve months', 'Photographs, if the form asks', 'Previous registration card (for renewal)', 'Contribution receipts'] },
    { id: 'benefit', title: 'Benefit application', note: 'The board\'s notice lists the exact evidence. Never enter identity or bank numbers here.', items: ['The board\'s current form for that benefit', 'Registration card valid on the day of the event', 'Proof of the event (for example a birth, admission or death certificate)', 'Contribution receipts showing membership', 'Copy of the board notice you applied under'] },
    { id: 'appeal', title: 'Appeal or review', items: ['The rejection letter with its date and reason', 'Your application and its receipt', 'Evidence that answers the reason given'] },
  ],
  glossary: [
    { term: 'Building Workers\' Welfare Board', also: 'भवन एवं सन्निर्माण कर्मकार कल्याण बोर्ड', meaning: 'The State board that registers construction workers and pays benefits from the cess fund.' },
    { term: 'Beneficiary', also: 'लाभार्थी', meaning: 'A worker registered with the board.' },
    { term: 'Cess', also: 'उपकर', meaning: 'A levy paid by employers on the cost of construction, used for the welfare of building workers.' },
    { term: 'Renewal', also: 'नवीनीकरण', meaning: 'Keeping a registration valid after the date printed on the card.' },
    { term: 'Work certificate', also: 'कार्य प्रमाण पत्र', meaning: 'A paper from an employer, contractor, union or officer saying on how many days you did building work.' },
    { term: 'Notice or circular', also: 'अधिसूचना या परिपत्र', meaning: 'A board document announcing a benefit, its amount, conditions, evidence and start date. A newer one may replace an older one.' },
  ],
  recordTypes: [
    {
      id: 'profile',
      label: 'Registration details',
      plural: 'registration details',
      article: 'your',
      description: 'One entry, copied from your registration card. No card number is needed.',
      provenance: ['card', 'own'],
      dates: [{ field: 'registeredOn', label: 'Registered' }, { field: 'validUntil', label: 'Registration valid until' }],
      summary: (r) => `Registered with the ${val(r, 'state') || 'State'} board`,
      fields: [
        { id: 'state', label: 'State of your welfare board', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'registeredOn', label: 'First registered on', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'validUntil', label: 'Valid until (as printed on the card or last receipt)', kind: 'date', states: ['unknown', 'blank', 'unreadable'] },
        { id: 'age', label: 'Your age in years (only to check the 18 to 60 range)', kind: 'number', min: 0, max: 120, states: ['unknown'] },
      ],
    },
    {
      id: 'workCert',
      label: 'Work certificate',
      plural: 'work certificates',
      provenance: ['certificate', 'own'],
      dates: [{ field: 'to', label: 'Work certified up to' }],
      summary: (r) => `Work ${val(r, 'from') || '?'} to ${val(r, 'to') || '?'}: ${val(r, 'days') ?? '?'} days`,
      fields: [
        { id: 'from', label: 'Work period from', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'to', label: 'Work period to', kind: 'date', states: ['unknown', 'unreadable'] },
        { id: 'days', label: 'Days of work certified', kind: 'number', min: 0, max: 366, states: ['unknown', 'unreadable'] },
        { id: 'issuer', label: 'Issued by', kind: 'select', states: ['unknown'], options: [
          { id: 'employer', label: 'Employer or builder' },
          { id: 'contractor', label: 'Contractor' },
          { id: 'union', label: 'Registered trade union' },
          { id: 'officer', label: 'Officer named by the board' },
          { id: 'other', label: 'Other' },
        ] },
      ],
    },
    {
      id: 'contribution',
      label: 'Contribution receipt',
      plural: 'contribution receipts',
      provenance: ['card', 'own'],
      dates: [{ field: 'paidOn', label: 'Contribution paid' }],
      summary: (r) => `Contribution ${val(r, 'periodFrom') || '?'} to ${val(r, 'periodTo') || '?'}`,
      fields: [
        { id: 'paidOn', label: 'Paid on', kind: 'date', states: ['unknown'] },
        { id: 'periodFrom', label: 'Covers from', kind: 'date', states: ['unknown', 'blank'] },
        { id: 'periodTo', label: 'Covers to', kind: 'date', states: ['unknown', 'blank'] },
        { id: 'amount', label: 'Amount', kind: 'money', states: ['unknown', 'unreadable'] },
        { id: 'receipt', label: 'Receipt reference', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
      ],
    },
    {
      id: 'boardRule',
      label: 'Board rule or notice',
      plural: 'board rules and notices',
      description: 'One entry per version of a board rule: a new notice for the same benefit is a new entry with its own dates.',
      provenance: ['notice', 'letter', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'Board rule in force' }],
      compare: true,
      compareNote: 'Shows how two versions of a board rule differ, field by field. A difference is not a finding that either is wrong.',
      summary: (r) => `${val(r, 'title') || 'Board rule'}${val(r, 'state') ? ` (${val(r, 'state')})` : ''}`,
      fields: [
        { id: 'title', label: 'Title as printed', kind: 'text', required: true, maxLength: 160 },
        { id: 'state', label: 'State of the board', kind: 'text', maxLength: 60, states: ['unknown'] },
        { id: 'path', label: 'Path', kind: 'select', options: Object.entries(PATHS).map(([id, label]) => ({ id, label })) },
        { id: 'category', label: 'Benefit category', kind: 'select', states: ['na', 'unknown'], options: Object.entries(CATEGORY_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'effectiveFrom', label: 'In force from', kind: 'date', states: ['unknown', 'blank'] },
        { id: 'effectiveTo', label: 'In force until (if replaced)', kind: 'date', states: ['na', 'unknown'] },
        { id: 'citation', label: 'Notice or circular number', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'evidence', label: 'Evidence it asks for', kind: 'text', maxLength: 300, states: ['unknown', 'na'] },
        { id: 'amount', label: 'Amount printed (if any)', kind: 'money', states: ['na', 'unknown'] },
        { id: 'minMonths', label: 'Months of membership it asks for (if any)', kind: 'number', min: 0, max: 600, states: ['na', 'unknown'] },
        { id: 'windowDays', label: 'Days allowed to apply after the event (if any)', kind: 'number', min: 0, max: 3650, states: ['na', 'unknown'] },
        { id: 'lastChecked', label: 'Last checked with the board on', kind: 'date', states: ['unknown'] },
      ],
    },
    {
      id: 'application',
      label: 'Application',
      plural: 'applications',
      article: 'an',
      description: 'Registration, renewal, benefit and appeal applications, each with its receipt reference.',
      provenance: ['card', 'letter', 'own'],
      dates: [{ field: 'appliedOn', label: 'Applied' }, { field: 'decidedOn', label: 'Decided' }],
      summary: (r) => `${PATHS[val(r, 'path')] || 'Application'}${val(r, 'path') === 'benefit' && val(r, 'category') ? `: ${CATEGORY_LABEL[val(r, 'category')]}` : ''}`,
      fields: [
        { id: 'path', label: 'Path', kind: 'select', options: Object.entries(PATHS).map(([id, label]) => ({ id, label })) },
        { id: 'category', label: 'Benefit category', kind: 'select', states: ['na', 'unknown'], options: Object.entries(CATEGORY_LABEL).map(([id, label]) => ({ id, label })) },
        { id: 'eventOn', label: 'Date of the event (birth, admission, death and so on)', kind: 'date', states: ['na', 'unknown'] },
        { id: 'appliedOn', label: 'Applied on', kind: 'date', states: ['unknown'] },
        { id: 'receipt', label: 'Receipt or acknowledgement reference', kind: 'ref', maxLength: 60, states: ['unknown', 'blank'] },
        { id: 'status', label: 'Status', kind: 'select', states: ['unknown'], options: [
          { id: 'pending', label: 'Pending' },
          { id: 'approved', label: 'Approved' },
          { id: 'rejected', label: 'Rejected' },
          { id: 'returned', label: 'Returned for correction' },
        ] },
        { id: 'decidedOn', label: 'Decided on', kind: 'date', states: ['na', 'unknown'] },
        { id: 'reason', label: 'Reason given, as written', kind: 'text', maxLength: 200, states: ['na', 'unknown', 'blank'] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
    {
      id: 'cessQuery',
      label: 'Cess question',
      plural: 'cess questions',
      description: 'A question you asked an official channel about cess for a work site. Use a site label, not an address.',
      provenance: ['letter', 'own'],
      dates: [{ field: 'askedOn', label: 'Asked about cess' }],
      summary: (r) => `Cess question about ${val(r, 'site') || 'a site'}`,
      fields: [
        { id: 'site', label: 'Site label (for example "Site B")', kind: 'text', required: true, maxLength: 60 },
        { id: 'askedWhom', label: 'Office asked', kind: 'text', maxLength: 120, states: ['unknown'] },
        { id: 'askedOn', label: 'Asked on', kind: 'date', states: ['unknown'] },
        { id: 'reply', label: 'Reply received, in a line', kind: 'text', maxLength: 200, states: ['unknown', 'blank'] },
      ],
    },
  ],
  analyse: analyseConstructionWorker,
  example: {
    title: 'an invented worker with an expired registration, a contribution gap and a rejected benefit',
    today: '2026-12-11',
    records: [
      { type: 'profile', provenance: 'card', values: { state: 'Example State', registeredOn: '2024-01-15', validUntil: '2026-11-30', age: '34' } },
      { type: 'workCert', provenance: 'certificate', values: { from: '2025-02-01', to: '2025-05-31', days: '70', issuer: 'contractor' } },
      { type: 'workCert', provenance: 'certificate', values: { from: '2025-09-01', to: '2025-10-31', days: '25', issuer: 'union' } },
      { type: 'contribution', provenance: 'card', values: { paidOn: '2024-01-15', periodFrom: '2024-01-15', periodTo: '2025-01-14', amount: '120.00', receipt: 'RCPT-EX-01' } },
      { type: 'contribution', provenance: 'card', values: { paidOn: '2025-03-01', periodFrom: '2025-03-01', periodTo: '2026-02-28', amount: '120.00', receipt: 'RCPT-EX-02' } },
      { type: 'boardRule', provenance: 'notice', values: { title: 'Example Board education assistance notice', state: 'Example State', path: 'benefit', category: 'education', effectiveFrom: '2023-04-01', effectiveTo: '2025-03-31', citation: 'EX-BOARD-7/2023', evidence: 'School certificate, registration card', amount: '5,000.00', minMonths: '12', windowDays: '90', lastChecked: '2026-11-15' } },
      { type: 'boardRule', provenance: 'notice', values: { title: 'Example Board education assistance notice (revised)', state: 'Example State', path: 'benefit', category: 'education', effectiveFrom: '2025-04-01', effectiveTo: { state: 'na' }, citation: 'EX-BOARD-2/2025', evidence: 'School certificate, registration card, contribution receipts', amount: '6,000.00', minMonths: '12', windowDays: '90', lastChecked: '2026-11-15' } },
      { type: 'boardRule', provenance: 'notice', values: { title: 'Sample State maternity notice', state: 'Sample State', path: 'benefit', category: 'maternity', effectiveFrom: '2024-01-01', effectiveTo: { state: 'na' }, citation: 'SAMPLE-4/2024', evidence: { state: 'unknown' }, amount: { state: 'unknown' }, minMonths: { state: 'na' }, windowDays: { state: 'na' }, lastChecked: '2026-11-15' } },
      { type: 'application', provenance: 'card', values: { path: 'renewal', category: { state: 'na' }, eventOn: { state: 'na' }, appliedOn: '2026-01-10', receipt: 'REN-EX-03', status: 'approved', decidedOn: '2026-02-01', reason: { state: 'na' } } },
      { type: 'application', provenance: 'letter', values: { path: 'benefit', category: 'education', eventOn: '2025-06-01', appliedOn: '2025-09-15', receipt: 'BEN-EX-11', status: 'rejected', decidedOn: '2025-11-02', reason: 'Applied after the time allowed' } },
      { type: 'cessQuery', provenance: 'own', values: { site: 'Site B', askedWhom: 'District labour office', askedOn: '2026-10-01', reply: { state: 'unknown' } } },
    ],
  },
};
