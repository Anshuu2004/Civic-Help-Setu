/**
 * Application status and grievance tracker for device and vehicle benefits (#2469).
 *
 * A pure, dependency-free engine for a record that lives only on the person's own device. It holds no scheme facts. The person
 * records what they were told (a status and a date); the engine checks that each move is a legal step in the lifecycle, that dates
 * are real days in India Standard Time and not in the future, and that nothing identifying is stored. It never claims to know the
 * live status of an application: only the official portal or office can.
 *
 * Privacy: a record is keyed by a short nickname chosen by the person (an opaque local reference). Aadhaar-, phone-, e-mail-, account-,
 * IFSC- and OTP-like text is refused everywhere, so are long digit runs, which is how official application numbers look. Notes are
 * short, optional and checked the same way. The audit log keeps action names and nicknames only, never notes.
 *
 * Grievance levels 3 and 4 are the CPGRAMS records researched in #2460, evaluated by that service: they are labelled "Official source",
 * and an official time limit is shown only when the fact that carries it is verified and fresh. Levels 1 and 2 are generic, are labelled
 * as not official, and carry no time limit. CPGRAMS covers Government of India schemes; for a State scheme the engine says its own State
 * portal was not verified instead of sending the person to CPGRAMS as if it applied.
 *
 * The audit log is a hash chain (FNV-1a, copied from the deadline tracker #2462 where it is not exported). It detects accidental or
 * casual edits to a stored record; it is not a cryptographic seal, and the engine says so.
 *
 * Dates are calendar days (YYYY-MM-DD) in India Standard Time. Nothing here sends or stores data anywhere; persistence is the caller's.
 */

import { findSensitiveIdentifiers, istDay, parseDay } from './issue2356ScholarshipAlertService.js';
import { checkSourceUrl, evaluateFact, evaluateRecord, MAX_VERIFICATION_AGE_DAYS, TIMEZONE } from './issue2460PmayGrievanceService.js';
import { GRIEVANCE_RECORDS } from '../data/issue2460PmayGrievanceData.js';
import {
  GRIEVANCE_CATEGORIES, GRIEVANCE_LEVELS, GUIDANCE_BASIS, JURISDICTIONS, OFFICIAL_LABEL, RECHECK_AFTER_DAYS, RECHECK_BASIS,
  SAFETY_NOTES, SCHEME_KINDS, STATUSES, STATUS_CHECK_STEPS, TRANSITIONS, UNOFFICIAL_LABEL,
} from '../data/issue2469TrackerData.js';

export { istDay, parseDay, TIMEZONE, MAX_VERIFICATION_AGE_DAYS, STATUSES, TRANSITIONS, SAFETY_NOTES, OFFICIAL_LABEL, UNOFFICIAL_LABEL, RECHECK_AFTER_DAYS };

export const TRACKER_SCHEMA_VERSION = 1;
export const MAX_APPLICATIONS = 100;
export const MAX_NOTE_LENGTH = 80;

const AUDIT_ACTIONS = ['application_added', 'status_recorded', 'application_removed', 'grievance_filed', 'grievance_escalated', 'grievance_closed'];
const LOCAL_REF_RE = /^[A-Za-z][A-Za-z0-9 _-]{2,23}$/;
const MAX_REF_DIGITS = 4;
const FORBIDDEN_WORDS = /\b(otp|password|passcode|pin|aadhaar|aadhar|bank|account|ifsc|cvv)\b/i;

// ---------------------------------------------------------------- helpers

const dayNumber = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
const dayDiff = (fromDay, toDay) => dayNumber(toDay) - dayNumber(fromDay);

const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

const refuseSensitive = (text, label) => {
  const codes = findSensitiveIdentifiers(text);
  if (codes.length) throw new Error(`${label} must not contain identifiers or credentials (${codes.join(', ')})`);
  if (FORBIDDEN_WORDS.test(text)) throw new Error(`${label} must not mention identifiers or credentials`);
  if (/\d{6,}/.test(text.replace(/[\s-]/g, ''))) throw new Error(`${label} must not contain long numbers`);
};

/** A nickname: 3 to 24 characters, starting with a letter, at most 4 digits in all, nothing that looks like an identifier. */
export function validateLocalRef(ref) {
  if (typeof ref !== 'string' || !LOCAL_REF_RE.test(ref)) throw new Error('Reference must be a nickname of 3 to 24 letters, digits, spaces, hyphens or underscores, starting with a letter');
  if ((ref.match(/\d/g) || []).length > MAX_REF_DIGITS) throw new Error('Reference must not contain a number that could identify you; use a nickname');
  refuseSensitive(ref, 'Reference');
  return ref;
}

function cleanNote(note) {
  if (note == null || note === '') return null;
  if (typeof note !== 'string') throw new Error('Note must be text');
  if (note.length > MAX_NOTE_LENGTH) throw new Error(`Note must be at most ${MAX_NOTE_LENGTH} characters`);
  refuseSensitive(note, 'Note');
  return note.trim();
}

function requireDay(day, label, now) {
  const ok = parseDay(day);
  if (!ok) throw new Error(`${label} must be a real calendar day (YYYY-MM-DD)`);
  if (ok > istDay(now)) throw new Error(`${label} cannot be in the future`);
  return ok;
}

const keyOf = (ref) => ref.toLowerCase();

// ---------------------------------------------------------------- audit log (hash chain, local)

function audit(store, now, action, ref, detail = null) {
  const prev = store.auditLog[store.auditLog.length - 1];
  const body = { seq: store.auditLog.length + 1, at: new Date(now).toISOString(), action, ref, detail, prevHash: prev ? prev.hash : null };
  return { ...store, auditLog: [...store.auditLog, { ...body, hash: fnv(JSON.stringify(body)) }] };
}

/** Checks sequence numbers and each hash against its entry and its predecessor. This detects edits; it is not a cryptographic seal. */
export function verifyAudit(store) {
  let prevHash = null;
  for (let i = 0; i < store.auditLog.length; i += 1) {
    const { hash, ...body } = store.auditLog[i];
    if (body.seq !== i + 1 || body.prevHash !== prevHash || fnv(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i + 1, sealed: false };
    prevHash = hash;
  }
  return { ok: true, brokenAt: null, sealed: false };
}

// ---------------------------------------------------------------- lifecycle

/** Whether `from` may move to `to`. Returns the allowed next states so a screen can offer only those. */
export function validateTransition(from, to) {
  if (!Object.hasOwn(TRANSITIONS, from)) return { ok: false, reason: 'unknown_from_status', allowed: [] };
  if (!Object.hasOwn(TRANSITIONS, to)) return { ok: false, reason: 'unknown_to_status', allowed: TRANSITIONS[from] };
  if (TRANSITIONS[from].includes(to)) return { ok: true, reason: null, allowed: TRANSITIONS[from] };
  return { ok: false, reason: from === 'closed' ? 'closed_is_final' : 'transition_not_allowed', allowed: TRANSITIONS[from] };
}

export function createTracker() {
  return { schemaVersion: TRACKER_SCHEMA_VERSION, applications: {}, grievances: [], auditLog: [], nextGrievance: 1 };
}

/** Adds an application as `submitted` on the day the person says it was submitted. Only a nickname is stored. */
export function addApplication(store, { localRef, kind, schemeLabel = null, jurisdiction = 'unknown', submittedOn }, now) {
  validateLocalRef(localRef);
  if (!Object.hasOwn(SCHEME_KINDS, kind)) throw new Error('kind must be one of: ' + Object.keys(SCHEME_KINDS).join(', '));
  if (!Object.hasOwn(JURISDICTIONS, jurisdiction)) throw new Error('jurisdiction must be one of: ' + Object.keys(JURISDICTIONS).join(', '));
  const label = cleanNote(schemeLabel);
  const day = requireDay(submittedOn, 'submittedOn', now);
  const key = keyOf(localRef);
  if (store.applications[key]) throw new Error('That nickname is already used');
  if (Object.keys(store.applications).length >= MAX_APPLICATIONS) throw new Error(`At most ${MAX_APPLICATIONS} applications are kept`);
  const record = { localRef, kind, schemeLabel: label, jurisdiction, submittedOn: day, status: 'submitted', history: [{ status: 'submitted', on: day, note: null }] };
  return audit({ ...store, applications: { ...store.applications, [key]: record } }, now, 'application_added', localRef, 'submitted');
}

const need = (store, localRef) => {
  const rec = store.applications[keyOf(String(localRef))];
  if (!rec) throw new Error('No such application');
  return rec;
};

/** Records that the person was told the application moved to `to` on day `on`. Illegal moves, earlier dates and future dates are refused. */
export function recordStatus(store, localRef, { to, on, note = null }, now) {
  const rec = need(store, localRef);
  const check = validateTransition(rec.status, to);
  if (!check.ok) throw new Error(`Cannot move from ${rec.status} to ${to}: ${check.reason}`);
  const day = requireDay(on, 'on', now);
  const last = rec.history[rec.history.length - 1].on;
  if (day < last) throw new Error(`Date cannot be before the previous update (${last})`);
  const next = { ...rec, status: to, history: [...rec.history, { status: to, on: day, note: cleanNote(note) }] };
  return audit({ ...store, applications: { ...store.applications, [keyOf(rec.localRef)]: next } }, now, 'status_recorded', rec.localRef, to);
}

/** Removes an application and its grievances from the device. The audit log keeps only the fact that it was removed. */
export function removeApplication(store, localRef, now) {
  const rec = need(store, localRef);
  const rest = Object.fromEntries(Object.entries(store.applications).filter(([k]) => k !== keyOf(rec.localRef)));
  const grievances = store.grievances.filter((g) => keyOf(g.localRef) !== keyOf(rec.localRef));
  return audit({ ...store, applications: rest, grievances }, now, 'application_removed', rec.localRef);
}

// ---------------------------------------------------------------- grievances

/** Files a grievance record against an application. Some categories only make sense for certain statuses and are refused otherwise. */
export function addGrievance(store, localRef, { category, level, filedOn, note = null }, now) {
  const rec = need(store, localRef);
  if (!Object.hasOwn(GRIEVANCE_CATEGORIES, category)) throw new Error('category must be one of: ' + Object.keys(GRIEVANCE_CATEGORIES).join(', '));
  if (!Number.isInteger(level) || level < 1 || level > GRIEVANCE_LEVELS.length) throw new Error('level must be a whole number from 1 to ' + GRIEVANCE_LEVELS.length);
  const day = requireDay(filedOn, 'filedOn', now);
  if (day < rec.submittedOn) throw new Error(`filedOn cannot be before the submission day (${rec.submittedOn})`);
  const req = GRIEVANCE_CATEGORIES[category].requires;
  if (req?.statusIn && !req.statusIn.includes(rec.status)) throw new Error(`This complaint needs the status to be ${req.statusIn.join(' or ')}; the recorded status is ${rec.status}`);
  if (req?.everRecorded && !rec.history.some((h) => h.status === req.everRecorded)) throw new Error(`This complaint needs a recorded ${req.everRecorded} status`);
  const id = `G${store.nextGrievance}`;
  const grievance = { id, localRef: rec.localRef, category, level, filedOn: day, closedOn: null, note: cleanNote(note), levelHistory: [{ level, on: day }] };
  return audit({ ...store, grievances: [...store.grievances, grievance], nextGrievance: store.nextGrievance + 1 }, now, 'grievance_filed', rec.localRef, `${id}:level${level}`);
}

function needGrievance(store, id) {
  const g = store.grievances.find((x) => x.id === id);
  if (!g) throw new Error('No such grievance');
  return g;
}

/** Moves a grievance to a higher level on the given day. It cannot go down, stay put, or move once closed. */
export function escalateGrievance(store, id, { toLevel, on }, now) {
  const g = needGrievance(store, id);
  if (g.closedOn) throw new Error('A closed grievance cannot be escalated');
  if (!Number.isInteger(toLevel) || toLevel <= g.level || toLevel > GRIEVANCE_LEVELS.length) throw new Error('toLevel must be a higher level, up to ' + GRIEVANCE_LEVELS.length);
  const day = requireDay(on, 'on', now);
  const last = g.levelHistory[g.levelHistory.length - 1].on;
  if (day < last) throw new Error(`Date cannot be before the previous step (${last})`);
  const next = { ...g, level: toLevel, levelHistory: [...g.levelHistory, { level: toLevel, on: day }] };
  return audit({ ...store, grievances: store.grievances.map((x) => (x.id === id ? next : x)) }, now, 'grievance_escalated', g.localRef, `${id}:level${toLevel}`);
}

export function closeGrievance(store, id, { on }, now) {
  const g = needGrievance(store, id);
  if (g.closedOn) throw new Error('Grievance is already closed');
  const day = requireDay(on, 'on', now);
  const last = g.levelHistory[g.levelHistory.length - 1].on;
  if (day < last) throw new Error(`Date cannot be before the previous step (${last})`);
  return audit({ ...store, grievances: store.grievances.map((x) => (x.id === id ? { ...g, closedOn: day } : x)) }, now, 'grievance_closed', g.localRef, id);
}

// ---------------------------------------------------------------- official channels

const recordById = (id) => GRIEVANCE_RECORDS.find((r) => r.id === id);

/**
 * The four levels as public views. Levels 3 and 4 come from the #2460 CPGRAMS records, evaluated for the date given: they show
 * "Official source" with their source URL and facts only while those facts are verified and fresh; otherwise they are withheld and
 * labelled unverified. Levels 1 and 2 are generic guidance and say plainly that they are not official sources.
 */
export function listGrievanceLevels(now, options = {}) {
  return GRIEVANCE_LEVELS.map((lv) => {
    if (!lv.official) {
      return { level: lv.level, id: lv.id, name: lv.name, label: UNOFFICIAL_LABEL, official: false, plain: lv.plain, sourceUrl: null, timelines: {}, facts: [], status: 'not_verified', note: lv.unverifiedNote, reviewed: false };
    }
    const record = recordById(lv.sourceRecordId);
    if (!record) return { level: lv.level, id: lv.id, name: lv.name, label: UNOFFICIAL_LABEL, official: false, plain: lv.plain, sourceUrl: null, timelines: {}, facts: [], status: 'not_verified', note: 'The researched record is missing.', reviewed: false };
    const view = evaluateRecord(record, now, options);
    const shown = view.status === 'verified' || view.status === 'partly_verified';
    return {
      level: lv.level,
      id: lv.id,
      name: lv.name,
      label: shown ? OFFICIAL_LABEL : UNOFFICIAL_LABEL,
      official: shown,
      plain: lv.plain,
      sourceUrl: shown ? record.sourceUrl : null,
      implementingBody: record.implementingBody,
      timelines: shown ? view.timelines : {},
      facts: shown ? view.facts : [],
      status: view.status,
      gaps: view.gaps,
      note: shown ? null : 'The official facts are stale or unverified, so nothing is presented as current. Open the official portal directly.',
      reviewed: view.reviewed,
    };
  });
}

/**
 * Guidance for one grievance: its current level, how many days have passed (calendar days, IST), the official time limit where one is
 * verified, and the next level. It never says what the outcome will be, and for a State scheme it says the CPGRAMS levels cover
 * Government of India schemes and that this engine has not verified a State portal.
 */
export function escalationGuidance(store, grievanceId, now, options = {}) {
  const g = needGrievance(store, grievanceId);
  const app = need(store, g.localRef);
  const today = istDay(now);
  const levels = listGrievanceLevels(now, options);
  const current = levels.find((l) => l.level === g.level);
  const elapsedDays = dayDiff(g.filedOn, today);
  const notes = [];
  const lastStepOn = g.levelHistory[g.levelHistory.length - 1].on;
  const daysAtThisLevel = dayDiff(lastStepOn, today);
  let officialLimit = null;

  if (g.closedOn) notes.push('You recorded this grievance as closed.');
  else if (g.level === 3) {
    const t = current.timelines.redressalDays;
    if (t?.shown) {
      officialLimit = { days: t.days, sourceUrl: t.sourceUrl, locator: t.locator, lastVerifiedOn: t.lastVerifiedOn, label: OFFICIAL_LABEL };
      notes.push(daysAtThisLevel > t.days
        ? `${daysAtThisLevel} days have passed since you recorded lodging it on CPGRAMS, which is more than the official limit of ${t.days} days. The CPGRAMS FAQ says you may take it up with the Director of Public Grievances of the Ministry concerned.`
        : `The official limit for CPGRAMS redress is ${t.days} days (an interim reply with reasons is required if it takes longer). ${t.days - daysAtThisLevel} day(s) remain by your record.`);
    } else notes.push('The official CPGRAMS time limit is not currently verified, so no deadline is shown.');
  } else if (g.level === 4) {
    const filing = current.timelines.appealFilingDays;
    const disposal = current.timelines.appealDisposalDays;
    if (filing?.shown) {
      officialLimit = { days: filing.days, sourceUrl: filing.sourceUrl, locator: filing.locator, lastVerifiedOn: filing.lastVerifiedOn, label: OFFICIAL_LABEL };
      notes.push(`The CPGRAMS FAQ states the appeal must be filed within ${filing.days} days. The text read does not say from which event the days count, so no deadline date is calculated here.`);
    }
    if (disposal?.shown) notes.push(`The official memorandum says an appeal is to be disposed of in a maximum of ${disposal.days} days.`);
    if (!filing?.shown && !disposal?.shown) notes.push('The official appeal time limits are not currently verified, so none is shown.');
  } else {
    notes.push('No official time limit was read for this step, so none is shown. Ask the office when to expect a reply and write it down.');
  }

  const caveat = app.jurisdiction === 'state' && g.level >= 3
    ? 'CPGRAMS covers Government of India schemes. You told us this is a State or Union Territory scheme; this engine has not verified that State\'s own grievance portal, so check the State department\'s official page.'
    : app.jurisdiction === 'unknown' && g.level >= 3
      ? 'CPGRAMS covers Government of India schemes. Check on the official scheme page whether yours is one before using it.'
      : null;
  const next = g.closedOn || g.level >= GRIEVANCE_LEVELS.length ? null : levels.find((l) => l.level === g.level + 1);

  return {
    grievanceId: g.id,
    category: GRIEVANCE_CATEGORIES[g.category].label,
    categoryBasis: GRIEVANCE_CATEGORIES[g.category].basis,
    current,
    next: next ? { level: next.level, name: next.name, label: next.label, official: next.official } : null,
    elapsedDays,
    daysAtThisLevel,
    officialLimit,
    jurisdictionCaveat: caveat,
    notes,
    orderBasis: GUIDANCE_BASIS,
    orderNote: 'The levels are not an official escalation order for device or vehicle schemes. Inside CPGRAMS the order grievance, then feedback, then appeal is official.',
    decision: 'none',
    disclaimer: 'Indicative only. This is not advice on the merits of your case and cannot promise any outcome; the office or authority decides.',
  };
}

// ---------------------------------------------------------------- status-check guidance

/**
 * Evaluates an official status route supplied by an editor (a page where status can be checked). It is shown as an official route only
 * when its source fact is verified and fresh and its address is https on an official domain. It is never used to claim a status.
 */
export function evaluateStatusRoute(route, now, options = {}) {
  const view = { id: route?.id ?? null, label: route?.label ?? null, url: null, official: false, reasons: [] };
  if (!route || !route.url) { view.reasons.push('missing_url'); return view; }
  const src = checkSourceUrl(route.url, options);
  if (!src.ok) { view.reasons.push(src.reason); return view; }
  const ev = evaluateFact(route.fact, now, options);
  if (!ev.shown) { view.reasons.push(`fact_${ev.state}`); return view; }
  return { ...view, url: route.url, official: true, label: route.label, sourceLabel: OFFICIAL_LABEL, sourceUrl: route.fact.sourceUrl, lastVerifiedOn: route.fact.lastVerifiedOn };
}

/**
 * What to do to find the real status. It repeats the last status the person recorded, says how old that is, and lists generic steps
 * and any verified official routes. `liveStatusKnown` is always false: the engine cannot see any portal.
 */
export function statusCheckGuidance(store, localRef, now, { statusRoutes = [] } = {}, options = {}) {
  const rec = need(store, localRef);
  const last = rec.history[rec.history.length - 1];
  const today = istDay(now);
  const daysSinceRecorded = dayDiff(last.on, today);
  const routes = statusRoutes.map((r) => evaluateStatusRoute(r, now, options));
  const official = routes.filter((r) => r.official);
  return {
    localRef: rec.localRef,
    liveStatusKnown: false,
    statement: `This is only what you recorded: "${STATUSES[last.status].label}" on ${last.on}. Civic Help Setu does not know the live status. Only the official portal or office can tell you.`,
    lastRecorded: { status: last.status, label: STATUSES[last.status].label, on: last.on, plain: STATUSES[last.status].plain },
    daysSinceRecorded,
    recheckSuggested: last.status !== 'closed' && daysSinceRecorded >= RECHECK_AFTER_DAYS,
    recheckBasis: RECHECK_BASIS,
    nextStatesYouMayRecord: TRANSITIONS[last.status],
    steps: STATUS_CHECK_STEPS[last.status],
    officialRoutes: official,
    withheldRoutes: routes.filter((r) => !r.official),
    officialRouteNote: official.length ? null : 'No verified official status page for your scheme is known to this engine. Use the link or office named on the official scheme page or your acknowledgement.',
    openGrievances: store.grievances.filter((g) => keyOf(g.localRef) === keyOf(rec.localRef) && !g.closedOn).map((g) => g.id),
    safetyNotes: SAFETY_NOTES,
  };
}

/** A device-wide summary for a list screen: counts by status and the applications that have not been updated for a while. */
export function summarize(store, now) {
  const today = istDay(now);
  const counts = Object.fromEntries(Object.keys(STATUSES).map((s) => [s, 0]));
  const quiet = [];
  for (const rec of Object.values(store.applications)) {
    counts[rec.status] += 1;
    const lastOn = rec.history[rec.history.length - 1].on;
    if (rec.status !== 'closed' && dayDiff(lastOn, today) >= RECHECK_AFTER_DAYS) quiet.push(rec.localRef);
  }
  return { total: Object.keys(store.applications).length, counts, notUpdatedForAWhile: quiet, recheckBasis: RECHECK_BASIS, liveStatusKnown: false };
}

// ---------------------------------------------------------------- local export and import

/** The store as JSON text for the person to keep. It contains nicknames, statuses, dates and short checked notes only. */
export function exportLocal(store) {
  return JSON.stringify(store);
}

/**
 * Reads exported text back. Every field is validated again, the lifecycle is replayed, and the audit chain must verify, so a file that
 * was edited, or that holds an identifier, is refused as a whole.
 */
export function importLocal(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Not a valid tracker file'); }
  if (!data || data.schemaVersion !== TRACKER_SCHEMA_VERSION || typeof data.applications !== 'object' || !Array.isArray(data.grievances) || !Array.isArray(data.auditLog)) throw new Error('Not a valid tracker file');
  const entries = Object.entries(data.applications);
  if (entries.length > MAX_APPLICATIONS) throw new Error('Too many applications');
  const applications = {};
  for (const [key, rec] of entries) {
    validateLocalRef(rec.localRef);
    if (keyOf(rec.localRef) !== key) throw new Error('Reference does not match its key');
    if (!Object.hasOwn(SCHEME_KINDS, rec.kind) || !Object.hasOwn(JURISDICTIONS, rec.jurisdiction)) throw new Error('Unknown kind or jurisdiction');
    const label = cleanNote(rec.schemeLabel);
    if (!Array.isArray(rec.history) || rec.history.length === 0 || rec.history[0].status !== 'submitted' || rec.history[0].on !== rec.submittedOn || !parseDay(rec.submittedOn)) throw new Error('History is invalid');
    let prev = null;
    for (const h of rec.history) {
      if (!parseDay(h.on)) throw new Error('History date is invalid');
      if (prev && (!validateTransition(prev.status, h.status).ok || h.on < prev.on)) throw new Error('History holds an illegal step');
      cleanNote(h.note);
      prev = h;
    }
    if (rec.status !== prev.status) throw new Error('Status does not match history');
    applications[key] = { localRef: rec.localRef, kind: rec.kind, schemeLabel: label, jurisdiction: rec.jurisdiction, submittedOn: rec.submittedOn, status: rec.status, history: rec.history.map((h) => ({ status: h.status, on: h.on, note: h.note ?? null })) };
  }
  const grievances = data.grievances.map((g) => {
    if (!applications[keyOf(String(g.localRef))]) throw new Error('Grievance refers to an unknown application');
    if (!Object.hasOwn(GRIEVANCE_CATEGORIES, g.category) || !Number.isInteger(g.level) || g.level < 1 || g.level > GRIEVANCE_LEVELS.length || !parseDay(g.filedOn)) throw new Error('Grievance is invalid');
    if (g.closedOn != null && !parseDay(g.closedOn)) throw new Error('Grievance date is invalid');
    if (!Array.isArray(g.levelHistory) || g.levelHistory.some((s) => !parseDay(s.on) || !Number.isInteger(s.level))) throw new Error('Grievance history is invalid');
    return { id: String(g.id), localRef: g.localRef, category: g.category, level: g.level, filedOn: g.filedOn, closedOn: g.closedOn ?? null, note: cleanNote(g.note), levelHistory: g.levelHistory.map((s) => ({ level: s.level, on: s.on })) };
  });
  const store = { schemaVersion: TRACKER_SCHEMA_VERSION, applications, grievances, auditLog: data.auditLog, nextGrievance: Number.isInteger(data.nextGrievance) ? data.nextGrievance : grievances.length + 1 };
  if (!verifyAudit(store).ok) throw new Error('The audit log does not verify; the file was changed');
  // A recomputed hash chain would still pass, so each entry is also limited to the few fields and shapes this engine writes.
  for (const e of data.auditLog) {
    if (!AUDIT_ACTIONS.includes(e.action) || Object.keys(e).sort().join(',') !== 'action,at,detail,hash,prevHash,ref,seq') throw new Error('Audit entry is invalid');
    validateLocalRef(e.ref);
    if (e.detail != null && !/^[A-Za-z0-9_:]{1,40}$/.test(e.detail)) throw new Error('Audit entry is invalid');
    if (Number.isNaN(Date.parse(e.at))) throw new Error('Audit entry is invalid');
  }
  return store;
}
