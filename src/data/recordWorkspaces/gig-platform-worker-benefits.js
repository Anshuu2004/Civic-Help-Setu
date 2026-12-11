// Gig and platform worker registration and benefit claim navigator (#3155).
// Domain checks are pure functions of the records, so they can be read and tested on their own.
// The workspace never decides eligibility: it shows which rules you recorded are in force,
// which are only proposed, and where nothing operational could be verified.
import { daysBetween, isIsoDay, stateOf, val } from '../../services/recordWorkspaceService.js';

const CHECKED = '2026-12-11';
export const STALE_AFTER_DAYS = 180;

export const STAGES = [
  { id: 'registration', label: 'Registration' },
  { id: 'contribution', label: 'Contribution' },
  { id: 'benefit', label: 'Benefit application' },
  { id: 'appeal', label: 'Appeal or grievance' },
];
const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.id, s.label]));
const OFFICIAL_SOURCES = ['gazette', 'indiaCode', 'department', 'board', 'portal'];
const STATUS_LABEL = { inForce: 'in force', notified: 'notified', draft: 'draft or proposed', announced: 'announced only', withdrawn: 'withdrawn or replaced' };
const OUTCOME_LABEL = { pending: 'Pending', accepted: 'Accepted', rejected: 'Rejected', returned: 'Returned for correction' };

/**
 * Central provisions read on India Code on 2026-12-11. The Code on Social Security,
 * 2020 sections 113 and 114 were brought into force on 21 November 2025
 * (S.O. 5319(E)). Both are enabling: registration needs the prescribed form and
 * portal, and a benefit needs a scheme notified under section 114.
 */
export const CENTRAL_PROVISIONS = [
  { id: 'css113', stage: 'registration', title: 'Code on Social Security, 2020, section 113: registration of unorganised, gig and platform workers', effectiveFrom: '2025-11-21', citation: 'S.O. 5319(E), 21 November 2025, as noted on India Code', enabling: 'The form, the documents and the portal are as prescribed by the Central Government; those rules were not checked here.' },
  { id: 'css114', stage: 'benefit', title: 'Code on Social Security, 2020, section 114: schemes for gig and platform workers', effectiveFrom: '2025-11-21', citation: 'S.O. 5319(E), 21 November 2025, as noted on India Code', enabling: 'A benefit exists only once a scheme is framed and notified under this section.' },
  { id: 'css114c', stage: 'contribution', title: 'Code on Social Security, 2020, section 114(4): aggregator contribution of one to two per cent of annual turnover, capped at five per cent of payments to gig and platform workers', effectiveFrom: '2025-11-21', citation: 'S.O. 5319(E), 21 November 2025, as noted on India Code', enabling: 'The rate applies once notified by the Central Government; no notified rate was checked here.' },
];

function norm(text) {
  return typeof text === 'string' ? text.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function ruleName(r) {
  return val(r, 'title') || r.id;
}

function scopeOf(r) {
  return val(r, 'level') === 'central' ? 'central' : `State: ${val(r, 'stateName') || 'State not given'}`;
}

/**
 * Where a recorded rule stands on a day: 'inForce', 'notYet', 'ended',
 * 'notOperational' (draft, proposed or announced) or 'unknown'.
 */
export function ruleStatusOn(rule, today) {
  const status = val(rule, 'status');
  if (status === 'draft' || status === 'announced') return 'notOperational';
  if (status === 'withdrawn') return 'ended';
  if (status !== 'inForce' && status !== 'notified') return 'unknown';
  const from = val(rule, 'effectiveFrom');
  const to = val(rule, 'effectiveTo');
  if (!from || !isIsoDay(today)) return 'unknown';
  if (from > today) return 'notYet';
  if (to && to < today) return 'ended';
  return 'inForce';
}

const STATUS_TEXT = {
  inForce: 'in force',
  notYet: 'not yet in force',
  ended: 'no longer in force',
  notOperational: 'only proposed or announced, not in force',
  unknown: 'of unknown status',
};

/** Freshness of the check you made of a rule's official page. */
export function freshnessFinding(rule, today) {
  const checked = val(rule, 'lastChecked');
  const from = val(rule, 'whereRead');
  if (from && !OFFICIAL_SOURCES.includes(from)) {
    return { id: `${rule.id}-source`, level: 'check', recordIds: [rule.id], text: `"${ruleName(rule)}" was read in a news report, a message or another unofficial place. Find it in the Gazette, on India Code or on the department's own site before relying on it.` };
  }
  if (!checked) return { id: `${rule.id}-fresh`, level: 'gap', recordIds: [rule.id], text: `When "${ruleName(rule)}" was last checked on its official page is not known. Open the page again and enter the date.` };
  if (!isIsoDay(today)) return null;
  const age = daysBetween(checked, today);
  if (age > STALE_AFTER_DAYS) {
    return { id: `${rule.id}-fresh`, level: 'check', recordIds: [rule.id], text: `"${ruleName(rule)}" was last checked ${age} days ago. Pages move and rules change; open the official page again before relying on it.`, calculation: [`${today} - ${checked} = ${age} days`, `Re-check after ${STALE_AFTER_DAYS} days`] };
  }
  return null;
}

/** Two rules for the same stage and the same government both in force on one day. */
export function conflictFindings(rules, today) {
  const live = rules.filter((r) => ruleStatusOn(r, today) === 'inForce' && val(r, 'stage'));
  const groups = new Map();
  for (const r of live) {
    const key = `${val(r, 'level')}|${norm(val(r, 'stateName'))}|${val(r, 'stage')}`;
    groups.set(key, [...(groups.get(key) || []), r]);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => (val(a, 'effectiveFrom') < val(b, 'effectiveFrom') ? -1 : 1));
    out.push({
      id: `conflict-${sorted.map((r) => r.id).join('-')}`,
      level: 'check',
      recordIds: sorted.map((r) => r.id),
      text: `${sorted.length} rules you recorded for ${STAGE_LABEL[val(sorted[0], 'stage')].toLowerCase()} (${scopeOf(sorted[0])}) are ${sorted.length === 2 ? 'both' : 'all'} in force on ${today}: ${sorted.map((r) => `"${ruleName(r)}"`).join(' and ')}. A later notification may replace or change an earlier one; ask the department which one applies, and enter an end date for any that was replaced.`,
      calculation: sorted.map((r) => `${ruleName(r)}: in force from ${val(r, 'effectiveFrom')}${val(r, 'effectiveTo') ? ` to ${val(r, 'effectiveTo')}` : ', no end date entered'}`),
    });
  }
  return out;
}

/** For each stage, whether any operational rule from an official source is recorded. */
export function stageCoverage(rules, today) {
  return STAGES.map((s) => {
    const forStage = rules.filter((r) => val(r, 'stage') === s.id);
    const live = forStage.filter((r) => ruleStatusOn(r, today) === 'inForce' && OFFICIAL_SOURCES.includes(val(r, 'whereRead')));
    return { stage: s.id, label: s.label, recorded: forStage.length, live };
  });
}

function coverageFindings(rules, today) {
  const out = [];
  for (const c of stageCoverage(rules, today)) {
    const builtIn = CENTRAL_PROVISIONS.filter((p) => p.stage === c.stage);
    const lines = [
      ...builtIn.map((p) => `Built in: ${p.title}, in force from ${p.effectiveFrom}. ${p.enabling}`),
      ...rules.filter((r) => val(r, 'stage') === c.stage).map((r) => `${ruleName(r)} (${scopeOf(r)}): ${STATUS_TEXT[ruleStatusOn(r, today)]}`),
    ];
    if (c.live.length) {
      out.push({ id: `stage-${c.stage}`, level: 'note', recordIds: c.live.map((r) => r.id), text: `${c.label}: ${c.live.length} rule${c.live.length === 1 ? '' : 's'} you recorded from an official source ${c.live.length === 1 ? 'is' : 'are'} in force on ${today}. Whether ${c.live.length === 1 ? 'it covers' : 'they cover'} you is for the department or board to decide.`, calculation: lines });
    } else {
      const what = c.stage === 'benefit' ? 'notified benefit scheme' : `operational ${c.label.toLowerCase()} rule`;
      out.push({ id: `stage-${c.stage}`, level: 'gap', text: `${c.label}: no ${what} in force on ${today} could be verified from the records you entered${c.recorded ? ' (the ones recorded are not in force, are only proposed, or come from an unofficial place)' : ''}. Do not assume one exists; ask the State labour department or the board.`, calculation: lines });
    }
  }
  return out;
}

/** Your own applications and their outcomes, stage by stage. */
export function applicationFindings(steps, rules, today) {
  const out = [];
  const sorted = [...steps].sort((a, b) => (val(a, 'on') || '9999') < (val(b, 'on') || '9999') ? -1 : 1);
  for (const s of sorted) {
    const stage = val(s, 'stage');
    const on = val(s, 'on');
    if (!on) out.push({ id: `${s.id}-date`, level: 'gap', recordIds: [s.id], text: `The date of your ${STAGE_LABEL[stage] ? STAGE_LABEL[stage].toLowerCase() : 'application'} step is not known, so it cannot be matched with the rule in force then.` });
    const named = val(s, 'underRule');
    const rule = named ? rules.find((r) => norm(val(r, 'title')) === norm(named)) : null;
    if (named && !rule) out.push({ id: `${s.id}-rule`, level: 'gap', recordIds: [s.id], text: `Your step names "${named}", but no rule with that title is recorded. Add it with its dates so the step can be checked against it.` });
    if (rule && on) {
      const st = ruleStatusOn(rule, on);
      if (st !== 'inForce') out.push({ id: `${s.id}-rule`, level: 'check', recordIds: [s.id, rule.id], text: `On ${on}, the day of your step, "${ruleName(rule)}" was ${STATUS_TEXT[st]} according to the dates you entered. Ask the office which rule it applied.`, calculation: [`Step on ${on}`, `Rule in force from ${val(rule, 'effectiveFrom') || 'not known'}${val(rule, 'effectiveTo') ? ` to ${val(rule, 'effectiveTo')}` : ''}`] });
    }
    const outcome = val(s, 'outcome');
    if (outcome === 'rejected') {
      const later = sorted.filter((x) => val(x, 'stage') === 'appeal' && val(x, 'on') && on && val(x, 'on') >= on);
      const reason = val(s, 'reason');
      out.push({
        id: `${s.id}-rejected`,
        level: later.length ? 'note' : 'check',
        recordIds: [s.id, ...later.map((x) => x.id)],
        text: later.length
          ? `Your ${STAGE_LABEL[stage].toLowerCase()} on ${on} was rejected and an appeal or grievance step is recorded after it.`
          : `Your ${STAGE_LABEL[stage] ? STAGE_LABEL[stage].toLowerCase() : 'application'}${on ? ` on ${on}` : ''} was rejected${reason ? ` with the reason "${reason}"` : ' and no written reason is recorded'}. Ask for the reason in writing if you do not have it, and check the appeal or grievance route in the rule that applies.`,
      });
    }
    if (outcome === 'pending' && on && isIsoDay(today)) {
      const waited = daysBetween(on, today);
      if (waited > 30) out.push({ id: `${s.id}-pending`, level: 'note', recordIds: [s.id], text: `Your ${STAGE_LABEL[stage] ? STAGE_LABEL[stage].toLowerCase() : 'application'} has been pending for ${waited} days. Ask the office for its status and write down the reply.`, calculation: [`${today} - ${on} = ${waited} days`] });
    }
  }
  return out;
}

export function analyseGigWorker(records, ctx = {}) {
  const today = ctx.today;
  const rules = records.filter((r) => r.type === 'rule');
  const steps = records.filter((r) => r.type === 'step');
  const out = [];
  out.push(...coverageFindings(rules, today));
  out.push(...conflictFindings(rules, today));
  for (const r of rules) {
    const f = freshnessFinding(r, today);
    if (f) out.push(f);
    if (stateOf(r, 'citation') !== 'value') out.push({ id: `${r.id}-citation`, level: 'gap', recordIds: [r.id], text: `"${ruleName(r)}" has no notification number or other citation. Add it, so anyone can find the same text.` });
    if (val(r, 'level') === 'state' && !val(r, 'stateName')) out.push({ id: `${r.id}-state`, level: 'gap', recordIds: [r.id], text: `"${ruleName(r)}" is a State rule, but the State is not entered.` });
    const from = val(r, 'effectiveFrom');
    const to = val(r, 'effectiveTo');
    if (from && to && to < from) out.push({ id: `${r.id}-dates`, level: 'check', recordIds: [r.id], text: `"${ruleName(r)}" ends (${to}) before it starts (${from}). Check both dates.` });
  }
  out.push(...applicationFindings(steps, rules, today));
  return out;
}

const QUESTIONS = [
  { id: 'arrangement', text: 'How does your work usually come to you?', options: [
    { id: 'app', label: 'Through an app or website that connects me with customers or tasks' },
    { id: 'gigOther', label: 'Short jobs or tasks, not through an app, and not as anyone\'s employee' },
    { id: 'employee', label: 'From one employer who pays me wages as an employee' },
    { id: 'selfEmployed', label: 'My own small business, not through an app' },
    { id: 'unsure', label: 'Not sure' },
  ] },
  { id: 'calledAs', text: 'What does the app or your agreement call you?', options: [
    { id: 'partner', label: 'Partner, independent contractor or similar' },
    { id: 'employee', label: 'Employee' },
    { id: 'none', label: 'There is no app or written agreement' },
    { id: 'unsure', label: 'Not sure' },
  ] },
];

/** Which worker description in the Code may fit. Advisory only. */
export function routeGigWorker(answers = {}) {
  const a = answers.arrangement;
  const c = answers.calledAs;
  if (!a || a === 'unsure') {
    return { title: 'Category not settled', text: 'Without knowing how your work is arranged, the workspace cannot say which description in the Code may fit. Read the definitions in the glossary or ask the State labour department.', uncertain: true };
  }
  if (a === 'app' && c === 'employee') {
    return { title: 'Two descriptions may apply', text: 'You find work through an app, but the agreement calls you an employee. Platform work is defined as work outside a traditional employer-employee relationship, so the employee routes may apply instead. Ask the labour department which applies.', uncertain: true, reasons: ['Work comes through an app', 'The agreement says employee'] };
  }
  if (a === 'app') {
    return { title: 'Platform worker may fit', text: 'The Code describes a platform worker as someone doing work through an online platform, outside a traditional employer-employee relationship, for payment. Registration and any notified scheme for platform workers may be the routes to look at.', uncertain: !c || c === 'unsure', reasons: ['Work comes through an app or website'] };
  }
  if (a === 'gigOther') {
    return { title: 'Gig worker may fit', text: 'The Code describes a gig worker as someone who earns from work outside a traditional employer-employee relationship. Registration and any notified scheme for gig workers may be the routes to look at.', uncertain: c === 'employee' || c === 'unsure' || !c };
  }
  if (a === 'employee') {
    return { title: 'Employee routes may apply instead', text: 'Work for one employer who pays wages as an employee is usually outside the gig and platform worker descriptions. The employer\'s social security coverage may be the route to ask about.', uncertain: c === 'partner' || c === 'unsure' || !c };
  }
  return { title: 'Unorganised worker may fit', text: 'The Code describes self-employed workers in the unorganised sector as unorganised workers, who may register and use schemes for unorganised workers.', uncertain: c === 'unsure' || !c };
}

export default {
  slug: 'gig-platform-worker-benefits',
  issue: 3155,
  title: 'Gig and platform worker registration and benefit claim navigator',
  summary: 'Record the central and State rules for gig and platform workers with their dates and citations, see which are in force, which are only proposed and where nothing operational could be verified, keep your own registration, benefit and appeal steps in order, and print a neutral packet.',
  jurisdiction: 'India. The Code on Social Security, 2020 was read on India Code on 2026-12-11. No State law, board, scheme, form or notified contribution rate was checked; you enter those from official pages.',
  reviewNote: 'Eligibility shown here is advisory only. Rules for gig and platform workers are new and change often, and State laws differ. A qualified person has not reviewed this workspace; confirm with the State labour department, the board or a legal-aid clinic before relying on it.',
  intro: [
    'Gig and platform workers can be covered by the Code on Social Security, 2020 and, in some States, by a State law or board. Many provisions only enable a scheme; a benefit exists once a scheme is notified. This workspace keeps that difference visible.',
    'Add each rule you find with its dates, where you read it and when you last checked it. Add your own steps: registration, contribution notices, benefit applications and appeals. Never enter your Aadhaar number, bank details or your app login here.',
  ],
  persistence: 'device',
  findingsNote: 'Worked out only from the rules and dates you entered. "In force" means by the dates you typed; it is not a finding that a benefit is due to you.',
  questionsTitle: 'Which worker description may fit',
  questions: QUESTIONS,
  route: routeGigWorker,
  provenance: [
    { id: 'official', label: 'Official page or Gazette' },
    { id: 'office', label: 'Letter, receipt or message from a department or board' },
    { id: 'platform', label: 'Message or statement from the platform' },
    { id: 'own', label: 'Your own note' },
  ],
  sources: [
    { id: 'code', label: 'India Code: the Code on Social Security, 2020', url: 'https://indiacode.gov.in/', checkedOn: CHECKED, covers: 'Official database of central Acts. The Code defines gig worker, platform work, platform worker and aggregator (section 2), provides for registration (section 113) and schemes for gig and platform workers (section 114), and its commencement note records sections 17 to 141 in force from 21 November 2025.' },
    { id: 'eshram', label: 'e-Shram portal', url: 'https://eshram.gov.in/', checkedOn: CHECKED, covers: 'The Ministry of Labour and Employment\'s registration portal for unorganised workers.' },
    { id: 'states', label: 'Chief Labour Commissioner (Central): State labour departments', url: 'https://clc.gov.in/state-labour-departments/', checkedOn: CHECKED, covers: 'Links to the labour departments of the States, which publish State laws, boards and schemes.' },
    { id: 'cpgrams', label: 'CPGRAMS public grievance portal', url: 'https://pgportal.gov.in/', checkedOn: CHECKED, covers: 'The Government\'s portal for public grievances to ministries and departments.' },
    { id: 'nalsa', label: 'National Legal Services Authority', url: 'https://nalsa.gov.in/', checkedOn: CHECKED, covers: 'Free legal aid through State and District Legal Services Authorities, with the helpline 15100.' },
  ],
  steps: [
    { title: 'See which description may fit you', what: 'Answer the two questions above and read the definitions in the glossary. The Code\'s definitions decide whether you are a gig, platform or unorganised worker.', sources: ['code'] },
    { title: 'Register', what: 'Registration needs the form and documents the Central Government prescribes. The e-Shram portal registers unorganised workers; ask whether your State also runs its own registration for platform workers.', who: 'e-Shram portal or State labour department', sources: ['eshram', 'code'] },
    { title: 'Find the State rule', what: 'Some States have their own law, board or scheme. Find it through the State labour department and record it here with its notification number and dates.', who: 'State labour department', sources: ['states'] },
    { title: 'Apply for a benefit only under a notified scheme', what: 'Ask which notified scheme covers the benefit, and keep the application receipt and its reference.', who: 'Department or board named in the scheme', sources: ['code', 'states'] },
    { title: 'If it is rejected', what: 'Ask for the reason in writing and follow the appeal route in the scheme. A grievance about a department can also go through CPGRAMS.', who: 'Office named in the scheme, then CPGRAMS', sources: ['cpgrams', 'states'] },
    { title: 'Free legal help', what: 'A District Legal Services Authority can help with a rejected claim or a dispute.', who: 'District Legal Services Authority', sources: ['nalsa'] },
  ],
  checklists: [
    { id: 'keepAtHome', title: 'Documents to keep at home (never enter their numbers here)', note: 'Offices may ask to see these. This workspace never needs their numbers, and never needs your app login or bank details.', items: ['Identity document the registration form asks for', 'Registration card or acknowledgement', 'Recent statements of earnings from the app', 'Bank passbook for receiving a benefit, kept with you', 'Application receipts and references', 'Letters or messages about a rejection'] },
    { id: 'rule', title: 'Before relying on a rule', items: ['Found on an official page, India Code or in the Gazette', 'Notification number or citation written down', 'Date it takes effect, and any end date', 'Whether it is final, draft or only announced', 'The date you last opened the official page'] },
  ],
  glossary: [
    { term: 'Gig worker', also: 'गिग कामगार', meaning: 'Under the Code, a person who earns from work outside a traditional employer-employee relationship.' },
    { term: 'Platform work', also: 'प्लेटफ़ॉर्म कार्य', meaning: 'Work arranged through an online platform, outside a traditional employer-employee relationship, to provide services for payment.' },
    { term: 'Platform worker', also: 'प्लेटफ़ॉर्म कामगार', meaning: 'A person doing platform work.' },
    { term: 'Aggregator', also: 'एग्रीगेटर', meaning: 'A digital intermediary or market place that connects a buyer or user of a service with the person providing it, such as a delivery or ride app.' },
    { term: 'Unorganised worker', also: 'असंगठित कामगार', meaning: 'A home-based, self-employed or wage worker in the unorganised sector, as the Code defines it.' },
    { term: 'Registration', also: 'पंजीकरण', meaning: 'Being entered in the government\'s list of workers, which a scheme may require before you can apply for a benefit.' },
    { term: 'Contribution', also: 'अंशदान', meaning: 'Money paid into a fund, for example by aggregators at a rate the Central Government notifies.' },
    { term: 'Notified scheme', also: 'अधिसूचित योजना', meaning: 'A scheme published officially, usually in the Gazette, with a start date. A proposed or announced scheme is not yet in force.' },
    { term: 'Welfare board', also: 'कल्याण बोर्ड', meaning: 'A body set up under a law to register workers and pay benefits.' },
    { term: 'Grievance and appeal', also: 'शिकायत और अपील', meaning: 'Ways to ask an office to look again at a decision, such as a rejected application.' },
  ],
  recordTypes: [
    {
      id: 'rule',
      label: 'Rule or scheme',
      plural: 'rules and schemes',
      description: 'One entry per Act, rule, scheme or notification you found, with the dates printed on it. Mark a draft or an announcement as such.',
      provenance: ['official', 'office', 'platform', 'own'],
      dates: [{ field: 'effectiveFrom', label: 'Takes effect' }],
      compare: true,
      compareNote: 'Shows how two versions of a rule differ, field by field. A difference is not a finding that either is wrong.',
      summary: (r) => `${val(r, 'title') || 'Rule'} (${STATUS_LABEL[val(r, 'status')] || 'status not known'})`,
      fields: [
        { id: 'title', label: 'Title as printed', kind: 'text', required: true, maxLength: 160 },
        { id: 'level', label: 'Made by', kind: 'select', states: ['unknown'], options: [
          { id: 'central', label: 'Central Government' },
          { id: 'state', label: 'A State Government or State board' },
        ] },
        { id: 'stateName', label: 'State', kind: 'text', maxLength: 60, states: ['na', 'unknown'] },
        { id: 'stage', label: 'Stage it is about', kind: 'select', states: ['unknown'], options: STAGES.map((s) => ({ id: s.id, label: s.label })) },
        { id: 'status', label: 'Status printed or shown', kind: 'select', states: ['unknown'], options: [
          { id: 'inForce', label: 'In force' },
          { id: 'notified', label: 'Notified with a start date' },
          { id: 'draft', label: 'Draft or proposed' },
          { id: 'announced', label: 'Announced only (for example in a speech or press note)' },
          { id: 'withdrawn', label: 'Withdrawn or replaced' },
        ] },
        { id: 'effectiveFrom', label: 'Takes effect from', kind: 'date', states: ['unknown', 'blank', 'na'] },
        { id: 'effectiveTo', label: 'Ends or replaced on', kind: 'date', states: ['unknown', 'na'] },
        { id: 'citation', label: 'Notification number or citation', kind: 'ref', maxLength: 100, states: ['unknown', 'blank'] },
        { id: 'whereRead', label: 'Where you read it', kind: 'select', states: ['unknown'], options: [
          { id: 'gazette', label: 'The Gazette' },
          { id: 'indiaCode', label: 'India Code' },
          { id: 'department', label: 'A ministry or department website' },
          { id: 'board', label: 'A welfare board website' },
          { id: 'portal', label: 'A government portal' },
          { id: 'unofficial', label: 'News, social media, a platform message or someone\'s word' },
        ] },
        { id: 'lastChecked', label: 'Last checked on the official page', kind: 'date', states: ['unknown'] },
        { id: 'benefitNote', label: 'What it provides, in a line', kind: 'text', maxLength: 200, states: ['unknown', 'na'] },
      ],
    },
    {
      id: 'step',
      label: 'Your step',
      plural: 'your steps',
      description: 'Registration, a contribution notice, a benefit application or an appeal you made, with its outcome.',
      provenance: ['office', 'platform', 'own'],
      dates: [{ field: 'on', label: 'Step' }],
      summary: (r) => `${STAGE_LABEL[val(r, 'stage')] || 'Step'}${val(r, 'outcome') ? `: ${OUTCOME_LABEL[val(r, 'outcome')].toLowerCase()}` : ''}`,
      fields: [
        { id: 'stage', label: 'Stage', kind: 'select', options: STAGES.map((s) => ({ id: s.id, label: s.label })) },
        { id: 'on', label: 'Date', kind: 'date', states: ['unknown'] },
        { id: 'underRule', label: 'Rule or scheme it was under (same title as above)', kind: 'text', maxLength: 160, states: ['unknown'] },
        { id: 'reference', label: 'Application or receipt reference', kind: 'ref', maxLength: 60, states: ['unknown', 'na'] },
        { id: 'outcome', label: 'Outcome so far', kind: 'select', states: ['unknown'], options: [
          { id: 'pending', label: 'Pending' },
          { id: 'accepted', label: 'Accepted' },
          { id: 'rejected', label: 'Rejected' },
          { id: 'returned', label: 'Returned for correction' },
        ] },
        { id: 'reason', label: 'Reason given, as written', kind: 'text', maxLength: 200, states: ['unknown', 'na', 'blank'] },
        { id: 'note', label: 'Your private note', kind: 'longtext', private: true, help: 'Kept on this page only and left out of the packet.' },
      ],
    },
  ],
  analyse: analyseGigWorker,
  example: {
    title: 'invented State rules, one only proposed, and a rejected benefit application',
    today: '2026-12-11',
    records: [
      { type: 'rule', provenance: 'official', values: { title: 'Example State Platform Workers Welfare Act', level: 'state', stateName: 'Example State', stage: 'registration', status: 'inForce', effectiveFrom: '2025-06-01', effectiveTo: { state: 'na' }, citation: 'Example notification 12 of 2025', whereRead: 'gazette', lastChecked: '2026-11-20', benefitNote: 'Registration of platform workers with the State board' } },
      { type: 'rule', provenance: 'official', values: { title: 'Example State registration notification', level: 'state', stateName: 'Example State', stage: 'registration', status: 'notified', effectiveFrom: '2026-02-01', effectiveTo: { state: 'na' }, citation: 'Example notification 3 of 2026', whereRead: 'department', lastChecked: '2026-11-20', benefitNote: 'Revised registration form' } },
      { type: 'rule', provenance: 'own', values: { title: 'Example State accident cover scheme', level: 'state', stateName: 'Example State', stage: 'benefit', status: 'draft', effectiveFrom: { state: 'unknown' }, effectiveTo: { state: 'na' }, citation: { state: 'blank' }, whereRead: 'unofficial', lastChecked: '2026-01-10', benefitNote: 'Accident cover for registered workers' } },
      { type: 'step', provenance: 'office', values: { stage: 'registration', on: '2026-03-05', underRule: 'Example State registration notification', reference: 'REG-EXAMPLE-04', outcome: 'accepted', reason: { state: 'na' } } },
      { type: 'step', provenance: 'office', values: { stage: 'benefit', on: '2026-08-10', underRule: 'Example State accident cover scheme', reference: 'BEN-EXAMPLE-09', outcome: 'rejected', reason: 'Scheme not yet in operation' } },
    ],
  },
};
