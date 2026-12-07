/**
 * Beneficiary selection, merit list and waiting-list explainer engine (#2457).
 *
 * A pure, dependency-free service over versioned records (see src/data/issue2457SelectionMeritListData.js). It holds no scheme facts.
 * Source, locator, quote and freshness checks come from the grievance engine (#2460).
 *
 * What it adds: every scheme is walked through the same canonical stages (application, verification, merit list, cut-off, allotment,
 * draw, waiting list, correction, grievance) and each stage is `documented` (with its source), `not_found_in_sources_read` or `withheld`
 * (stale). A lottery, waiting list or correction window the sources do not mention is never invented. Dated official notices are listed
 * with their age, a printed deadline is compared with today without ever opening a window (that needs an approved review and a notice
 * with both dates), and a list from an earlier session is labelled historical. Nothing is sent or stored.
 */
import { evaluateFact, findIntegrityProblems, diffRecords, istDay, parseDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS } from './issue2460PmayGrievanceService.js';

export { findIntegrityProblems, diffRecords, istDay, checkSourceUrl, MAX_VERIFICATION_AGE_DAYS };

export const SITUATIONS = Object.freeze(['application_pending', 'not_on_list', 'on_list_documents_pending', 'application_rejected']);
const SENSITIVE = [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, /\b[6-9]\d{9}\b/, /[^\s@]+@[^\s@]+\.[^\s@]+/, /\b(otp|password|passcode|pin)\b/i, /\b\d{9,18}\b/];
const DAY_MS = 24 * 60 * 60 * 1000;
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / DAY_MS);

/** The application window. `open` needs both dates, an official notice link, an approved review and fresh verification. */
export function evaluateWindow(record, now, options = {}) {
  const today = istDay(now);
  const app = record.application || {};
  const opens = app.opensOn == null ? null : parseDay(app.opensOn);
  const closes = app.closesOn == null ? null : parseDay(app.closesOn);
  if ((app.opensOn != null && !opens) || (app.closesOn != null && !closes) || (opens && closes && closes < opens)) return { status: 'invalid', showAsOpen: false };
  if (!opens && !closes) return { status: 'not_announced', showAsOpen: false };
  if (!opens) {
    return closes < today
      ? { status: 'deadline_passed', showAsOpen: false, closesOn: closes }
      : { status: 'deadline_noticed_open_date_unread', showAsOpen: false, closesOn: closes, daysToDeadline: dayDiff(today, closes) };
  }
  if (closes < today) return { status: 'closed', showAsOpen: false, closesOn: closes };
  const verified = parseDay(record.lastVerifiedOn);
  const maxAge = options.maxVerificationAgeDays ?? MAX_VERIFICATION_AGE_DAYS;
  if (!app.noticeUrl || !checkSourceUrl(app.noticeUrl, options).ok || record.reviewStatus !== 'approved' || !verified) return { status: 'unverified', showAsOpen: false };
  if (dayDiff(verified, today) > maxAge) return { status: 'stale', showAsOpen: false };
  return opens > today ? { status: 'upcoming', showAsOpen: false } : { status: 'open', showAsOpen: true, closesOn: closes, daysToDeadline: dayDiff(today, closes) };
}

function shownFacts(record, now, options) {
  const facts = [];
  const withheld = [];
  for (const [field, fact] of Object.entries(record.facts || {})) {
    const ev = evaluateFact(fact, now, options);
    if (ev.shown) {
      facts.push({
        field, value: fact.value, sourceUrl: fact.sourceUrl, publishedOn: fact.publishedOn ?? null, publishedBasis: fact.publishedBasis ?? null,
        locator: fact.locator, quote: fact.quote, lastVerifiedOn: fact.lastVerifiedOn, notes: ev.notes,
      });
    } else withheld.push({ field, state: ev.state, notes: ev.notes });
  }
  return { facts, withheld };
}

/** Each canonical stage as documented (with its fact), not found in the sources read, or withheld. */
export function selectionStages(record, stages, now, options = {}) {
  const { facts, withheld } = shownFacts(record, now, options);
  const byField = new Map(facts.map((x) => [x.field, x]));
  const staleFields = new Set(withheld.map((w) => w.field));
  const defs = new Map((record.stages || []).map((s) => [s.id, s]));
  return stages.map((s) => {
    const def = defs.get(s.id);
    if (!def || !def.factKey) return { id: s.id, label: s.label, status: 'not_found_in_sources_read' };
    const fact = byField.get(def.factKey);
    if (fact) return { id: s.id, label: s.label, status: 'documented', value: fact.value, sourceUrl: fact.sourceUrl, locator: fact.locator, publishedOn: fact.publishedOn, lastVerifiedOn: fact.lastVerifiedOn };
    return { id: s.id, label: s.label, status: staleFields.has(def.factKey) ? 'withheld' : 'not_found_in_sources_read' };
  });
}

/** Dated official notices, newest first, each with its age. A printed deadline is compared with today; a list is labelled historical when its session is not the latest. */
export function datedNotices(record, now, options = {}) {
  const today = istDay(now);
  const { facts } = shownFacts(record, now, options);
  const shown = new Set(facts.map((x) => x.field));
  const sessions = (record.notices || []).map((n) => n.session).sort();
  const latest = sessions[sessions.length - 1] ?? null;
  return (record.notices || [])
    .filter((n) => shown.has(n.factKey) && parseDay(n.date))
    .map((n) => {
      const out = { id: n.id, kind: n.kind, date: n.date, ageDays: dayDiff(n.date, today), session: n.session, historicalSession: latest !== null && n.session !== latest, source: record.facts[n.factKey].sourceUrl };
      if (n.deadline) out.deadline = { date: n.deadline, status: n.deadline < today ? 'passed' : 'in_future', daysLeft: Math.max(0, dayDiff(today, n.deadline)), showAsOpen: false };
      return out;
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** The public view of one scheme: stages, notices, window, facts with provenance, withheld facts and the unanswered gaps. */
export function evaluateRecord(record, stages, now, options = {}) {
  const { facts, withheld } = shownFacts(record, now, options);
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    implementingBody: record.implementingBody,
    stages: selectionStages(record, stages, now, options),
    notices: datedNotices(record, now, options),
    window: evaluateWindow(record, now, options),
    facts,
    withheld,
    gaps: (record.gaps || []).map((g) => ({ topic: g.topic, status: 'unverified', note: g.note, checkedOn: g.checkedOn })),
    reviewed: record.reviewStatus === 'approved',
  };
}

/** For each canonical stage, which schemes document it. Shows at a glance that, for example, PMAY-U selects by verification and committee, not by marks. */
export function compareSchemes(records, stages, now, options = {}) {
  const views = records.map((r) => evaluateRecord(r, stages, now, options));
  return stages.map((s) => ({
    stage: s.id,
    label: s.label,
    schemes: views.map((v) => ({ id: v.id, status: v.stages.find((x) => x.id === s.id).status })),
  }));
}

/**
 * What to do next for one situation in one scheme. Accepts `schemeId` and `situation` only. The steps are taken from documented stages;
 * where the sources do not document a correction window or waiting list the answer says so and sends the citizen to the named office.
 * It never says a person will be selected.
 */
export function whatNext(records, stages, answers, now, options = {}) {
  const extra = Object.keys(answers || {}).filter((k) => !['schemeId', 'situation'].includes(k));
  if (extra.length) throw new Error(`Answers not accepted: ${extra.join(', ')}`);
  const { schemeId, situation } = answers || {};
  if (typeof schemeId !== 'string' || SENSITIVE.some((re) => re.test(schemeId))) throw new Error('schemeId must be a scheme id');
  if (!SITUATIONS.includes(situation)) throw new Error('situation must be one of: ' + SITUATIONS.join(', '));
  const record = records.find((r) => r.id === schemeId);
  if (!record) throw new Error(`Unknown scheme: ${schemeId}`);
  const v = evaluateRecord(record, stages, now, options);
  const st = Object.fromEntries(v.stages.map((s) => [s.id, s]));
  const steps = [];
  const unverified = [];
  const addStep = (id, intro) => {
    if (st[id].status === 'documented') steps.push({ stage: id, text: `${intro} ${st[id].value}`, sourceUrl: st[id].sourceUrl, locator: st[id].locator });
    else unverified.push({ stage: id, note: `${st[id].label}: ${st[id].status === 'withheld' ? 'withheld because the verification is too old' : 'not found in the sources read; ask the office that runs the scheme.'}` });
  };
  if (situation === 'application_pending') { addStep('application', 'Route:'); addStep('verification', 'Verification:'); }
  if (situation === 'not_on_list') { addStep('merit_list', 'Lists:'); addStep('cut_off', 'Cut-off:'); addStep('correction', 'After selection:'); addStep('waiting_list', 'Waiting list:'); }
  if (situation === 'on_list_documents_pending') { addStep('correction', 'Documents:'); addStep('verification', 'Verification:'); }
  if (situation === 'application_rejected') { addStep('correction', 'Rejected applications:'); addStep('grievance', 'Grievance:'); }
  return {
    schemeId,
    situation,
    steps,
    unverified,
    window: v.window,
    decision: 'none',
    disclaimer: 'Indicative only. Being on a list, or having documents verified, does not guarantee a benefit; the scheme office decides.',
  };
}

/** Plain-text explainer with provenance on every documented stage and every missing stage listed as not found. */
export function printableExplainer(records, stages, now, safetyNotes = [], options = {}) {
  const lines = [`Beneficiary selection explainer as of ${istDay(now)} (Asia/Kolkata). Confirm everything with the scheme office.`];
  for (const n of safetyNotes) lines.push(`Safety: ${n}`);
  for (const r of records) {
    const v = evaluateRecord(r, stages, now, options);
    lines.push(`- ${v.name}; application window ${v.window.status.replace(/_/g, ' ')}${v.reviewed ? '' : '; awaiting maintainer review'}`);
    for (const s of v.stages) {
      if (s.status === 'documented') lines.push(`    ${s.label}: ${s.value} [${s.locator}; published ${s.publishedOn ?? 'date not printed'}; verified ${s.lastVerifiedOn}]`);
      else lines.push(`    ${s.label}: ${s.status.replace(/_/g, ' ')}`);
    }
    for (const n of v.notices) lines.push(`    Notice ${n.date} (${n.kind}, session ${n.session}${n.historicalSession ? ', earlier session' : ''}${n.deadline ? `, deadline ${n.deadline.date} ${n.deadline.status.replace('_', ' ')}` : ''})`);
    for (const g of v.gaps) lines.push(`    UNVERIFIED - ${g.topic}: ${g.note}`);
  }
  return lines;
}
