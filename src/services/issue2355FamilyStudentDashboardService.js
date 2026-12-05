/**
 * Family student support dashboard (#2355).
 *
 * A device-local tracker for a family with several students and several schemes. Every tracked scheme belongs to exactly one
 * student, so one student's progress, deadlines and notes are never mixed with a sibling's. The dashboard stores only what the
 * family types in: a nickname, an optional birth year and a level label per student, and for each scheme a self-reported
 * progress stage, a notice-backed deadline and a short note. It never stores Aadhaar, bank details, passwords, OTPs, identity
 * numbers or document scans, and rejects input that looks like them.
 *
 * It states no scheme facts of its own. Scheme names, owners, official source URLs and verification dates come from the
 * repository's scholarship directory (src/data/scholarshipDirectoryData.js). A deadline is shown as current only when it is
 * backed by an official notice URL and its publication date; anything else is shown as not announced or unverified. A scheme
 * whose directory entry is missing, or older than MAX_SOURCE_AGE_DAYS, is never shown as current.
 */
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';

export const DASHBOARD_VERSION = 1;
export const STORAGE_KEY = 'civic.familyDashboard.v1';
/** A directory entry whose verification date is older than this many days is shown as stale, not current. */
export const MAX_SOURCE_AGE_DAYS = 180;
/** A deadline this many days away or fewer (and not passed) is shown as closing soon. */
export const CLOSING_SOON_DAYS = 14;
export const MAX_STUDENTS = 12;
export const MAX_NOTE_LENGTH = 200;
const IST_OFFSET_MINUTES = 330;
const DAY_MS = 86400000;

export const PROGRESS_STAGES = Object.freeze({
  DISCOVERED: 'discovered',
  PREPARING: 'preparing',
  APPLIED: 'applied',
  VERIFICATION: 'verification',
  OUTCOME_KNOWN: 'outcome_known',
  RENEWAL_DUE: 'renewal_due',
  CLOSED: 'closed',
});

export const DEADLINE_STATUS = Object.freeze({
  NOT_ANNOUNCED: 'not_announced',
  UNVERIFIED: 'unverified',
  UPCOMING: 'upcoming',
  CLOSING_SOON: 'closing_soon',
  DUE_TODAY: 'due_today',
  EXPIRED: 'expired',
});

export const CURRENCY = Object.freeze({
  CURRENT: 'current',
  STALE_SOURCE: 'stale_source',
  MISSING_SOURCE: 'missing_source',
  EXPIRED: 'expired',
  UNVERIFIED_DEADLINE: 'unverified_deadline',
});

export const DISCLAIMER = 'This tracker is for your own notes. It does not decide eligibility, does not apply for you, and is not an official record. '
  + 'Always confirm dates and rules on the official source before acting. It is saved only on this device and holds no Aadhaar, bank, password, OTP or document scans.';

/** Words that must never appear as a field name. Checked on every key, at any depth. */
const FORBIDDEN_KEY = /aadhaar|aadhar|uidai|(?:^|[^a-z])pan(?:card|number|no)?(?:$|[^a-z])|bank|account|ifsc|passbook|password|passcode|(?:^|[^a-z])otp|(?:^|[^a-z])pin(?:$|[^a-z])|biometric|fingerprint|scan|upload|certificate|document|passport|voter|ration[ _-]?card/i;
/** Values that look like identifiers: a 12-digit number (Aadhaar), an IFSC code, or a long digit string (account, phone). */
const FORBIDDEN_VALUE = [
  { re: /(?:\d[\s-]?){12}/, reason: 'a 12-digit number (looks like an Aadhaar number)' },
  { re: /\b[A-Za-z]{4}0[A-Za-z0-9]{6}\b/, reason: 'an IFSC-like code' },
  { re: /\b\d{9,18}\b/, reason: 'a long number (looks like an account or phone number)' },
  { re: /\b[A-Z]{5}\d{4}[A-Z]\b/, reason: 'a PAN-like code' },
];

const OFFICIAL_HOST = /^https:\/\/([a-z0-9-]+\.)+(gov|nic)\.in(\/|$)/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** The calendar date in India (YYYY-MM-DD) for an instant. */
export function istDate(now) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) throw new TypeError('now must be a valid date');
  return new Date(d.getTime() + IST_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD). Negative when `to` is earlier. */
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** Lowercased, accent-stripped, whitespace-collapsed name used to spot a duplicate family member. */
export function normalizeName(name) {
  return String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Finds sensitive keys or values anywhere inside an input object. Returns a list of reasons; empty when clean. */
export function findSensitive(input, path = '') {
  const problems = [];
  if (typeof input === 'string') {
    for (const { re, reason } of FORBIDDEN_VALUE) if (re.test(input)) problems.push(`${path || 'value'} contains ${reason}`);
  } else if (Array.isArray(input)) {
    input.forEach((v, i) => problems.push(...findSensitive(v, `${path}[${i}]`)));
  } else if (isObject(input)) {
    for (const [k, v] of Object.entries(input)) {
      const here = path ? `${path}.${k}` : k;
      if (FORBIDDEN_KEY.test(k)) problems.push(`${here} is not allowed: this tracker never stores identity, bank, credential or document data`);
      problems.push(...findSensitive(v, here));
    }
  }
  return problems;
}

const fail = (code, errors, extra = {}) => ({ ok: false, code, errors: Array.isArray(errors) ? errors : [errors], ...extra });

/** The scheme sources this tracker can refer to, taken from the repository directory. Nothing else is invented. */
export const SCHEME_REGISTRY = Object.freeze(SCHOLARSHIP_DIRECTORY.map((s) => Object.freeze({
  id: s.id,
  name: s.name,
  owner: s.administeringBody,
  sourceUrl: s.guidelineSourceUrl,
  portalUrl: s.applicationPortal?.url ?? null,
  verifiedOn: s.verificationDate,
})));

export function findScheme(schemeId, registry = SCHEME_REGISTRY) {
  return registry.find((s) => s.id === schemeId) ?? null;
}

/** A new, empty dashboard. */
export function createDashboard(now = new Date()) {
  return { version: DASHBOARD_VERSION, createdOn: istDate(now), students: [], items: [], history: [], nextId: 1 };
}

function audit(dashboard, entry, now) {
  return { ...dashboard, history: [...dashboard.history, { at: new Date(now).toISOString(), ...entry }] };
}

const nextId = (dashboard, prefix) => ({ id: `${prefix}-${dashboard.nextId}`, dashboard: { ...dashboard, nextId: dashboard.nextId + 1 } });

/**
 * Adds a student profile. Duplicate rule: the same normalised nickname with the same birth year (or with either birth year
 * left out) is the same person; the same nickname with two different birth years is allowed (twins, cousins).
 * Returns { ok, dashboard, student } or { ok: false, code, errors }.
 */
export function addStudent(dashboard, input, { now = new Date(), actor = 'family' } = {}) {
  if (!isObject(input)) return fail('invalid_input', 'Student details must be an object.');
  const sensitive = findSensitive(input);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  const nickname = String(input.nickname ?? '').trim();
  if (!nickname || nickname.length > 40) return fail('invalid_input', 'A nickname of 1 to 40 characters is required.');
  const birthYear = input.birthYear ?? null;
  if (birthYear !== null && !(Number.isInteger(birthYear) && birthYear >= 1990 && birthYear <= Number(istDate(now).slice(0, 4)))) {
    return fail('invalid_input', 'birthYear must be a plausible year or left out.');
  }
  if (dashboard.students.length >= MAX_STUDENTS) return fail('limit', `At most ${MAX_STUDENTS} students are kept on one device.`);
  const key = normalizeName(nickname);
  const same = dashboard.students.find((s) => normalizeName(s.nickname) === key
    && (s.birthYear === null || birthYear === null || s.birthYear === birthYear));
  if (same) return fail('duplicate_member', `${same.nickname} is already in the family list.`, { existingId: same.id });
  const { id, dashboard: d1 } = nextId(dashboard, 's');
  const student = { id, nickname, birthYear, level: input.level ? String(input.level).trim().slice(0, 60) : null };
  const d2 = audit({ ...d1, students: [...d1.students, student] }, { actor, action: 'student_added', studentId: id }, now);
  return { ok: true, dashboard: d2, student };
}

/**
 * Starts tracking one scheme for one student. A student can track a scheme once per academic year; a sibling can track the
 * same scheme separately. A deadline needs an official notice: `{ date, noticeUrl, noticePublishedOn }`. Without all three the
 * deadline is kept out and shown as not announced.
 */
export function trackScheme(dashboard, input, { now = new Date(), actor = 'family' } = {}) {
  if (!isObject(input)) return fail('invalid_input', 'Tracking details must be an object.');
  const sensitive = findSensitive(input);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  const student = dashboard.students.find((s) => s.id === input.studentId);
  if (!student) return fail('unknown_student', 'Choose a student from the family list first.');
  if (!findScheme(input.schemeId)) return fail('unknown_scheme', 'This scheme is not in the source list. Nothing is tracked for it.');
  if (!/^\d{4}-\d{2}$/.test(String(input.academicYear ?? ''))) return fail('invalid_input', 'academicYear must look like 2026-27.');
  const [from, to] = input.academicYear.split('-').map(Number);
  if ((from + 1) % 100 !== to) return fail('invalid_input', 'academicYear must be consecutive years, like 2026-27.');
  const stage = input.stage ?? PROGRESS_STAGES.DISCOVERED;
  if (!Object.values(PROGRESS_STAGES).includes(stage)) return fail('invalid_input', `Unknown stage: ${stage}`);
  const note = String(input.note ?? '').trim();
  if (note.length > MAX_NOTE_LENGTH) return fail('invalid_input', `A note can be at most ${MAX_NOTE_LENGTH} characters.`);
  const dup = dashboard.items.find((i) => i.studentId === student.id && i.schemeId === input.schemeId && i.academicYear === input.academicYear);
  if (dup) return fail('duplicate_item', 'This student already tracks this scheme for this academic year.', { existingId: dup.id });
  const deadline = parseDeadline(input.deadline);
  if (deadline.error) return fail('invalid_input', deadline.error);
  const { id, dashboard: d1 } = nextId(dashboard, 'i');
  const item = {
    id, studentId: student.id, schemeId: input.schemeId, academicYear: input.academicYear, stage, note,
    deadline: deadline.value, updatedOn: istDate(now),
  };
  return { ok: true, item, dashboard: audit({ ...d1, items: [...d1.items, item] }, { actor, action: 'item_tracked', itemId: id, studentId: student.id }, now) };
}

function parseDeadline(d) {
  if (d === undefined || d === null) return { value: null };
  if (!isObject(d)) return { error: 'deadline must be an object with date, noticeUrl and noticePublishedOn.' };
  if (!isIsoDate(d.date)) return { error: 'deadline.date must be a real YYYY-MM-DD date.' };
  // A deadline without an official notice is not stored as a fact: it is kept as unverified so it can never look current.
  const backed = OFFICIAL_HOST.test(String(d.noticeUrl ?? '')) && isIsoDate(d.noticePublishedOn);
  return { value: { date: d.date, noticeUrl: backed ? d.noticeUrl : null, noticePublishedOn: backed ? d.noticePublishedOn : null } };
}

/** Changes the self-reported stage or note of one item. Other items and students are untouched. */
export function updateItem(dashboard, itemId, changes, { now = new Date(), actor = 'family' } = {}) {
  const item = dashboard.items.find((i) => i.id === itemId);
  if (!item) return fail('unknown_item', 'No such tracked scheme.');
  const sensitive = findSensitive(changes);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  const next = { ...item };
  if (changes.stage !== undefined) {
    if (!Object.values(PROGRESS_STAGES).includes(changes.stage)) return fail('invalid_input', `Unknown stage: ${changes.stage}`);
    next.stage = changes.stage;
  }
  if (changes.note !== undefined) {
    const note = String(changes.note).trim();
    if (note.length > MAX_NOTE_LENGTH) return fail('invalid_input', `A note can be at most ${MAX_NOTE_LENGTH} characters.`);
    next.note = note;
  }
  next.updatedOn = istDate(now);
  const items = dashboard.items.map((i) => (i.id === itemId ? next : i));
  return { ok: true, item: next, dashboard: audit({ ...dashboard, items }, { actor, action: 'item_updated', itemId, studentId: item.studentId, from: { stage: item.stage }, to: { stage: next.stage } }, now) };
}

/** Removes a student and only that student's items. */
export function removeStudent(dashboard, studentId, { now = new Date(), actor = 'family' } = {}) {
  if (!dashboard.students.some((s) => s.id === studentId)) return fail('unknown_student', 'No such student.');
  const removed = dashboard.items.filter((i) => i.studentId === studentId).length;
  const next = { ...dashboard, students: dashboard.students.filter((s) => s.id !== studentId), items: dashboard.items.filter((i) => i.studentId !== studentId) };
  return { ok: true, removedItems: removed, dashboard: audit(next, { actor, action: 'student_removed', studentId, removedItems: removed }, now) };
}

/** Source freshness of one scheme on a date: missing, stale (older than MAX_SOURCE_AGE_DAYS) or fresh. */
export function sourceFreshness(schemeId, now = new Date(), registry = SCHEME_REGISTRY) {
  const scheme = findScheme(schemeId, registry);
  if (!scheme || !OFFICIAL_HOST.test(scheme.sourceUrl ?? '') || !isIsoDate(scheme.verifiedOn)) return { state: 'missing', ageDays: null, scheme };
  const age = daysBetween(scheme.verifiedOn, istDate(now));
  return { state: age > MAX_SOURCE_AGE_DAYS ? 'stale' : 'fresh', ageDays: age, scheme };
}

/**
 * The deadline status on a date, in India time. The deadline day counts as open until the end of that day.
 * Returns { status, daysLeft, label }.
 */
export function deadlineStatus(deadline, now = new Date()) {
  if (!deadline) return { status: DEADLINE_STATUS.NOT_ANNOUNCED, daysLeft: null, label: 'Not announced. No official notice is recorded for this scheme.' };
  if (!deadline.noticeUrl || !deadline.noticePublishedOn) {
    return { status: DEADLINE_STATUS.UNVERIFIED, daysLeft: null, label: `Unverified date ${deadline.date}: no official notice is recorded, so do not rely on it.` };
  }
  const left = daysBetween(istDate(now), deadline.date);
  if (left < 0) return { status: DEADLINE_STATUS.EXPIRED, daysLeft: left, label: `Expired on ${deadline.date}. Check the official source for a new cycle.` };
  if (left === 0) return { status: DEADLINE_STATUS.DUE_TODAY, daysLeft: 0, label: `Due today (${deadline.date}, end of day, India time).` };
  if (left <= CLOSING_SOON_DAYS) return { status: DEADLINE_STATUS.CLOSING_SOON, daysLeft: left, label: `Closing soon: ${left} day(s) left, until ${deadline.date}.` };
  return { status: DEADLINE_STATUS.UPCOMING, daysLeft: left, label: `Until ${deadline.date} (${left} days left).` };
}

/** Whether an item may be shown as current information. Anything short of fully backed is not current. */
export function itemCurrency(item, now = new Date(), registry = SCHEME_REGISTRY) {
  const fresh = sourceFreshness(item.schemeId, now, registry);
  if (fresh.state === 'missing') return CURRENCY.MISSING_SOURCE;
  const dl = deadlineStatus(item.deadline, now);
  if (dl.status === DEADLINE_STATUS.EXPIRED) return CURRENCY.EXPIRED;
  if (fresh.state === 'stale') return CURRENCY.STALE_SOURCE;
  if (dl.status === DEADLINE_STATUS.UNVERIFIED) return CURRENCY.UNVERIFIED_DEADLINE;
  return CURRENCY.CURRENT;
}

function describeItem(item, now, registry) {
  const fresh = sourceFreshness(item.schemeId, now, registry);
  const currency = itemCurrency(item, now, registry);
  const dl = deadlineStatus(item.deadline, now);
  const warnings = [];
  if (currency === CURRENCY.MISSING_SOURCE) warnings.push('No official source is recorded for this scheme, so nothing here is shown as current.');
  if (currency === CURRENCY.STALE_SOURCE) warnings.push(`The source was last verified ${fresh.ageDays} days ago (limit ${MAX_SOURCE_AGE_DAYS}). Re-check the official page.`);
  if (currency === CURRENCY.EXPIRED) warnings.push('The recorded deadline has passed. This is history, not an open window.');
  if (currency === CURRENCY.UNVERIFIED_DEADLINE) warnings.push('The deadline has no official notice behind it.');
  return {
    id: item.id, studentId: item.studentId, schemeId: item.schemeId,
    schemeName: fresh.scheme?.name ?? 'Unknown scheme', owner: fresh.scheme?.owner ?? null,
    sourceUrl: fresh.scheme?.sourceUrl ?? null, sourceVerifiedOn: fresh.scheme?.verifiedOn ?? null,
    academicYear: item.academicYear, stage: item.stage, note: item.note,
    deadline: { ...dl, date: item.deadline?.date ?? null, noticeUrl: item.deadline?.noticeUrl ?? null, noticePublishedOn: item.deadline?.noticePublishedOn ?? null, timezone: 'Asia/Kolkata' },
    currency, isCurrent: currency === CURRENCY.CURRENT, warnings,
  };
}

/** One student's view. Contains only that student's items. */
export function studentView(dashboard, studentId, now = new Date(), registry = SCHEME_REGISTRY) {
  const student = dashboard.students.find((s) => s.id === studentId);
  if (!student) return null;
  const items = dashboard.items.filter((i) => i.studentId === studentId).map((i) => describeItem(i, now, registry));
  const order = { [DEADLINE_STATUS.DUE_TODAY]: 0, [DEADLINE_STATUS.CLOSING_SOON]: 1, [DEADLINE_STATUS.UPCOMING]: 2 };
  items.sort((a, b) => (order[a.deadline.status] ?? 9) - (order[b.deadline.status] ?? 9) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { student: { ...student }, items, expired: items.filter((i) => i.currency === CURRENCY.EXPIRED).map((i) => i.id) };
}

/** The whole family, one separate group per student, plus alerts. Students are never merged into one list. */
export function familyOverview(dashboard, now = new Date(), registry = SCHEME_REGISTRY) {
  const groups = dashboard.students.map((s) => studentView(dashboard, s.id, now, registry));
  const alerts = [];
  for (const g of groups) {
    for (const i of g.items) {
      if (i.deadline.status === DEADLINE_STATUS.DUE_TODAY || i.deadline.status === DEADLINE_STATUS.CLOSING_SOON) {
        alerts.push({ kind: 'deadline', studentId: g.student.id, itemId: i.id, text: `${g.student.nickname}: ${i.schemeName}. ${i.deadline.label}` });
      } else if (i.currency === CURRENCY.EXPIRED) {
        alerts.push({ kind: 'expired', studentId: g.student.id, itemId: i.id, text: `${g.student.nickname}: ${i.schemeName}. ${i.deadline.label}` });
      } else if (i.currency === CURRENCY.STALE_SOURCE || i.currency === CURRENCY.MISSING_SOURCE) {
        alerts.push({ kind: 'source', studentId: g.student.id, itemId: i.id, text: `${g.student.nickname}: ${i.schemeName}. ${i.warnings[0]}` });
      }
    }
  }
  return { version: dashboard.version, asOf: istDate(now), timezone: 'Asia/Kolkata', disclaimer: DISCLAIMER, students: groups, alerts };
}

/**
 * Human-reviewed change workflow for a deadline. A proposal changes nothing. Applying needs an approved review with a named
 * reviewer, an official notice and a publication date, and writes an audit entry with the old and new values.
 */
export function proposeDeadlineChange(dashboard, itemId, proposal, { now = new Date(), actor = 'family' } = {}) {
  const item = dashboard.items.find((i) => i.id === itemId);
  if (!item) return fail('unknown_item', 'No such tracked scheme.');
  const sensitive = findSensitive(proposal);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  const parsed = parseDeadline(proposal);
  if (parsed.error) return fail('invalid_input', parsed.error);
  if (!parsed.value.noticeUrl) return fail('missing_source', 'A changed deadline needs an official https gov.in or nic.in notice and its publication date.');
  const { id, dashboard: d1 } = nextId(dashboard, 'c');
  const change = { id, itemId, proposed: parsed.value, status: 'pending', proposedBy: actor, proposedOn: istDate(now) };
  return { ok: true, change, dashboard: audit({ ...d1, pendingChanges: [...(d1.pendingChanges ?? []), change] }, { actor, action: 'deadline_change_proposed', itemId, changeId: id }, now) };
}

export function reviewDeadlineChange(dashboard, changeId, { reviewer, approve }, { now = new Date() } = {}) {
  const change = (dashboard.pendingChanges ?? []).find((c) => c.id === changeId);
  if (!change || change.status !== 'pending') return fail('unknown_change', 'No pending change with that id.');
  if (!reviewer || String(reviewer).trim().length < 2) return fail('missing_reviewer', 'A named reviewer is required.');
  if (typeof approve !== 'boolean') return fail('invalid_input', 'approve must be true or false.');
  const item = dashboard.items.find((i) => i.id === change.itemId);
  const pendingChanges = dashboard.pendingChanges.map((c) => (c.id === changeId ? { ...c, status: approve ? 'approved' : 'rejected', reviewer: String(reviewer).trim(), reviewedOn: istDate(now) } : c));
  let next = { ...dashboard, pendingChanges };
  if (approve && item) {
    next = { ...next, items: next.items.map((i) => (i.id === item.id ? { ...i, deadline: change.proposed, updatedOn: istDate(now) } : i)) };
  }
  return { ok: true, dashboard: audit(next, { actor: String(reviewer).trim(), action: approve ? 'deadline_change_approved' : 'deadline_change_rejected', itemId: change.itemId, changeId, from: item?.deadline ?? null, to: approve ? change.proposed : null }, now) };
}

/** Upgrades older saved data. Unknown newer versions and malformed data are refused, never guessed at. */
export function migrateDashboard(raw, now = new Date()) {
  if (!isObject(raw)) return fail('invalid_data', 'Saved data is not an object.');
  const version = raw.version ?? 0;
  if (!Number.isInteger(version) || version < 0) return fail('invalid_data', 'Saved data has no valid version.');
  if (version > DASHBOARD_VERSION) return fail('newer_version', `Saved data is version ${version}; this build reads up to ${DASHBOARD_VERSION}.`);
  let data = raw;
  if (version === 0) {
    // Version 0 kept `children` and `schemes`; the same facts, renamed, with ids and an audit log added.
    const students = (raw.children ?? raw.students ?? []).map((c, i) => ({ id: c.id ?? `s-${i + 1}`, nickname: String(c.nickname ?? c.name ?? '').trim(), birthYear: c.birthYear ?? null, level: c.level ?? null }));
    const items = (raw.schemes ?? raw.items ?? []).map((s, i) => ({ id: s.id ?? `i-${i + 1}`, studentId: s.studentId ?? s.childId, schemeId: s.schemeId, academicYear: s.academicYear, stage: s.stage ?? PROGRESS_STAGES.DISCOVERED, note: s.note ?? '', deadline: null, updatedOn: istDate(now) }));
    data = { version: 1, createdOn: istDate(now), students, items, history: [{ at: new Date(now).toISOString(), actor: 'migration', action: 'migrated_from_v0' }], nextId: students.length + items.length + 1 };
  }
  const sensitive = findSensitive(data);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  const ids = new Set(data.students.map((s) => s.id));
  if (ids.size !== data.students.length) return fail('invalid_data', 'Duplicate student ids in saved data.');
  const orphan = data.items.find((i) => !ids.has(i.studentId));
  if (orphan) return fail('invalid_data', `Tracked item ${orphan.id} points at a student who is not in the list.`);
  return { ok: true, dashboard: clone(data) };
}

/** Saves to a localStorage-like object. Nothing is sent anywhere. */
export function saveDashboard(storage, dashboard) {
  const sensitive = findSensitive(dashboard);
  if (sensitive.length) return fail('sensitive_data', sensitive);
  try { storage.setItem(STORAGE_KEY, JSON.stringify(dashboard)); return { ok: true }; } catch { return fail('storage_unavailable', 'Could not save on this device.'); }
}

/** Loads from a localStorage-like object; a corrupt or missing entry gives a fresh dashboard, never an exception. */
export function loadDashboard(storage, now = new Date()) {
  let text;
  try { text = storage.getItem(STORAGE_KEY); } catch { return { ok: true, dashboard: createDashboard(now), fresh: true }; }
  if (text === null || text === undefined) return { ok: true, dashboard: createDashboard(now), fresh: true };
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { ok: true, dashboard: createDashboard(now), fresh: true, recovered: 'Saved data was unreadable and was not used.' }; }
  const migrated = migrateDashboard(parsed, now);
  return migrated.ok ? migrated : { ok: true, dashboard: createDashboard(now), fresh: true, recovered: migrated.errors[0] };
}

/** A plain-text printout, one section per student. */
export function printableSummary(dashboard, now = new Date(), registry = SCHEME_REGISTRY) {
  const o = familyOverview(dashboard, now, registry);
  const lines = [`Family scholarship tracker, as of ${o.asOf} (India time)`, DISCLAIMER, ''];
  for (const g of o.students) {
    lines.push(`${g.student.nickname}${g.student.level ? ` (${g.student.level})` : ''}`);
    if (!g.items.length) lines.push('  No schemes tracked.');
    for (const i of g.items) {
      lines.push(`  - ${i.schemeName}, ${i.academicYear}: ${i.stage}. ${i.deadline.label}`);
      lines.push(`    Source: ${i.sourceUrl ?? 'none recorded'}${i.sourceVerifiedOn ? ` (verified ${i.sourceVerifiedOn})` : ''}`);
      for (const w of i.warnings) lines.push(`    Note: ${w}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
