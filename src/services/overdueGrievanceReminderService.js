/**
 * src/services/overdueGrievanceReminderService.js
 *
 * Admin dashboard logic for overdue grievance reminders (#2858).
 *
 * - Each open case is compared with the response target configured for its category:
 *   `on_track`, `approaching` (due within `dueSoonWindowDays`) or `overdue`. Closed cases
 *   are never listed as due.
 * - Authorised staff can preview a reminder (draft, nothing recorded) and then record it
 *   (sent). Recording a reminder never changes or closes the case: the official case
 *   status is only ever changed elsewhere.
 * - A cooldown stops the same case being reminded repeatedly. Every reminder and every
 *   settings change is written to an audit log.
 * - Delivery is simulated: a recorded reminder is a logged entry for the department queue.
 *   No email, SMS or push message is sent from here.
 *
 * Persistence is a JSON blob in an injectable storage (localStorage by default, in-memory
 * fallback). The `actor` is supplied by the caller and must come from real sign-in in
 * production.
 */

export const REMINDER_STORE_KEY = 'civicbridge_overdue_reminders_v1';

export const REMINDER_VIEW_ROLES = Object.freeze(['reviewer', 'supervisor', 'admin']);
export const REMINDER_SEND_ROLES = Object.freeze(['supervisor', 'admin']);
export const REMINDER_CONFIG_ROLES = Object.freeze(['admin']);

export const DEFAULT_REMINDER_CONFIG = Object.freeze({
  targetDays: Object.freeze({
    'Water supply': 15,
    'Street lighting': 14,
    'Waste collection': 7,
    'Road repair': 30,
    Drainage: 7,
  }),
  dueSoonWindowDays: 2,
  cooldownHours: 24,
  maxNoteLength: 300,
});

export const DUE_STATES = Object.freeze({ ON_TRACK: 'on_track', APPROACHING: 'approaching', OVERDUE: 'overdue' });

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const AUDIT_CAP = 500;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SECRET_RE = /\b(?:otp|password|pin|passcode)\s*[:=]\s*\S+/i;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Clearly synthetic cases; `filedDaysAgo` is turned into a date when the demo is first seeded. */
export const SYNTHETIC_GRIEVANCES = Object.freeze([
  { caseId: 'GRV-3001', category: 'Water supply', department: 'Water Works (demo)', filedDaysAgo: 20, status: 'open' },
  { caseId: 'GRV-3002', category: 'Street lighting', department: 'Electrical Wing (demo)', filedDaysAgo: 13, status: 'open' },
  { caseId: 'GRV-3003', category: 'Waste collection', department: 'Sanitation (demo)', filedDaysAgo: 3, status: 'open' },
  { caseId: 'GRV-3004', category: 'Road repair', department: 'Roads Division (demo)', filedDaysAgo: 40, status: 'in_progress' },
  { caseId: 'GRV-3005', category: 'Water supply', department: 'Water Works (demo)', filedDaysAgo: 30, status: 'closed' },
  { caseId: 'GRV-3006', category: 'Drainage', department: 'Sanitation (demo)', filedDaysAgo: 16, status: 'open' },
]);

let memoryBlob = null;

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function cloneConfig() {
  return { ...DEFAULT_REMINDER_CONFIG, targetDays: { ...DEFAULT_REMINDER_CONFIG.targetDays } };
}

function freshState() {
  return { config: cloneConfig(), cases: {}, reminders: [], auditLog: [], seq: 0 };
}

function readState(storage) {
  let raw;
  try {
    raw = storage ? storage.getItem(REMINDER_STORE_KEY) : memoryBlob;
  } catch {
    return freshState();
  }
  if (!raw) return freshState();
  try {
    const p = JSON.parse(raw);
    const base = freshState();
    const cfg = p?.config && typeof p.config === 'object' ? p.config : {};
    return {
      config: {
        ...base.config,
        ...cfg,
        targetDays: { ...base.config.targetDays, ...(cfg.targetDays && typeof cfg.targetDays === 'object' ? cfg.targetDays : {}) },
      },
      cases: p?.cases && typeof p.cases === 'object' ? p.cases : {},
      reminders: Array.isArray(p?.reminders) ? p.reminders : [],
      auditLog: Array.isArray(p?.auditLog) ? p.auditLog : [],
      seq: Number.isInteger(p?.seq) ? p.seq : 0,
    };
  } catch {
    return freshState();
  }
}

function writeState(state, storage) {
  const raw = JSON.stringify(state);
  if (!storage) {
    memoryBlob = raw;
    return true;
  }
  try {
    storage.setItem(REMINDER_STORE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

function resolveStorage(options) {
  if (options && Object.prototype.hasOwnProperty.call(options, 'storage')) return options.storage;
  return getDefaultStorage();
}

function nowMs(options) {
  const n = options?.now;
  if (n instanceof Date) return n.getTime();
  return Number.isFinite(n) ? n : Date.now();
}

function fail(status, error, message, extra = {}) {
  return { ok: false, status, error, message, ...extra };
}

function hasRole(actor, roles) {
  return Boolean(actor && typeof actor.role === 'string' && roles.includes(actor.role.toLowerCase()));
}

function requireActor(actor) {
  if (!actor || typeof actor.role !== 'string' || !actor.role.trim()) {
    return fail(401, 'authentication_required', 'Sign in to continue.');
  }
  return null;
}

export function containsSensitiveContent(text) {
  if (typeof text !== 'string' || !text) return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || PAN_RE.test(text) || SECRET_RE.test(text);
}

function appendAudit(state, entry, ms) {
  state.seq += 1;
  state.auditLog.push({
    id: `rem-audit-${state.seq}`,
    at: new Date(ms).toISOString(),
    actorRole: entry.actor?.role ? String(entry.actor.role).toLowerCase() : 'unknown',
    actorId: entry.actor?.id ? String(entry.actor.id).slice(0, 40) : '',
    action: entry.action,
    caseId: entry.caseId || '',
    detail: entry.detail || '',
  });
  if (state.auditLog.length > AUDIT_CAP) state.auditLog.splice(0, state.auditLog.length - AUDIT_CAP);
}

/** Due state for one case at `ms`. Closed cases have no due state. */
export function evaluateCase(record, config, ms) {
  if (record.status === 'closed') return { dueState: null, dueAt: null, daysOverdue: 0, daysUntilDue: null, targetDays: null };
  const targetDays = Number.isFinite(config.targetDays[record.category]) ? config.targetDays[record.category] : null;
  if (targetDays == null) return { dueState: null, dueAt: null, daysOverdue: 0, daysUntilDue: null, targetDays: null, noTarget: true };
  const dueMs = Date.parse(record.filedAt) + targetDays * DAY_MS;
  const diffDays = (dueMs - ms) / DAY_MS;
  let dueState = DUE_STATES.ON_TRACK;
  if (ms > dueMs) dueState = DUE_STATES.OVERDUE;
  else if (diffDays <= config.dueSoonWindowDays) dueState = DUE_STATES.APPROACHING;
  return {
    dueState,
    dueAt: new Date(dueMs).toISOString(),
    daysOverdue: dueState === DUE_STATES.OVERDUE ? Math.floor((ms - dueMs) / DAY_MS) : 0,
    daysUntilDue: dueState === DUE_STATES.OVERDUE ? 0 : Math.ceil(diffDays),
    targetDays,
  };
}

function lastReminderFor(state, caseId) {
  for (let i = state.reminders.length - 1; i >= 0; i -= 1) {
    if (state.reminders[i].caseId === caseId) return state.reminders[i];
  }
  return null;
}

function view(record, state, ms) {
  const ev = evaluateCase(record, state.config, ms);
  const last = lastReminderFor(state, record.caseId);
  const cooldownEndsMs = last ? Date.parse(last.at) + state.config.cooldownHours * HOUR_MS : 0;
  return {
    caseId: record.caseId,
    category: record.category,
    department: record.department,
    status: record.status,
    officialStatusLabel: { open: 'Open', in_progress: 'In progress', closed: 'Closed' }[record.status] || record.status,
    filedAt: record.filedAt,
    ...ev,
    reminderCount: state.reminders.filter((r) => r.caseId === record.caseId).length,
    lastReminderAt: last ? last.at : null,
    cooldownActive: Boolean(last) && ms < cooldownEndsMs,
    cooldownEndsAt: last && ms < cooldownEndsMs ? new Date(cooldownEndsMs).toISOString() : null,
  };
}

export function seedSyntheticGrievances(options = {}) {
  const storage = resolveStorage(options);
  const state = readState(storage);
  if (Object.keys(state.cases).length > 0) return { ok: true, seeded: false };
  const ms = nowMs(options);
  for (const g of SYNTHETIC_GRIEVANCES) {
    state.cases[g.caseId] = {
      caseId: g.caseId,
      category: g.category,
      department: g.department,
      status: g.status,
      filedAt: new Date(ms - g.filedDaysAgo * DAY_MS).toISOString(),
    };
  }
  appendAudit(state, { actor: { role: 'system' }, action: 'seed_synthetic_cases', detail: 'demo data' }, ms);
  return writeState(state, storage) ? { ok: true, seeded: true } : fail(500, 'storage_unavailable', 'Could not save data on this device.');
}

const STATE_ORDER = { overdue: 0, approaching: 1, on_track: 2 };

/** Dashboard rows, most urgent first. Filters: dueState, department. */
export function getReminderDashboard({ actor, dueState = '', department = '' } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_VIEW_ROLES)) return fail(403, 'forbidden', 'Only reviewers, supervisors and admins can view this dashboard.');
  const state = readState(resolveStorage(options));
  const ms = nowMs(options);
  const all = Object.values(state.cases).map((c) => view(c, state, ms)).filter((v) => v.dueState);
  const counts = { overdue: 0, approaching: 0, on_track: 0 };
  for (const v of all) counts[v.dueState] += 1;
  const rows = all
    .filter((v) => (!dueState || v.dueState === dueState) && (!department || v.department === department))
    .sort((a, b) => STATE_ORDER[a.dueState] - STATE_ORDER[b.dueState] || b.daysOverdue - a.daysOverdue || a.caseId.localeCompare(b.caseId));
  return {
    ok: true,
    counts,
    rows,
    departments: [...new Set(all.map((v) => v.department))].sort(),
    closedCases: Object.values(state.cases).filter((c) => c.status === 'closed').length,
    config: state.config,
    canSend: hasRole(actor, REMINDER_SEND_ROLES),
  };
}

export function validateReminderNote(note, config = DEFAULT_REMINDER_CONFIG) {
  if (note == null || note === '') return { valid: true, clean: '' };
  if (typeof note !== 'string') return { valid: false, error: 'Note must be text.' };
  const clean = note.replace(CONTROL_RE, '').trim();
  if (clean.length > config.maxNoteLength) return { valid: false, error: `Note must be ${config.maxNoteLength} characters or fewer.` };
  if (containsSensitiveContent(clean)) return { valid: false, error: 'Remove phone numbers, emails, ID numbers and passwords from the note.' };
  return { valid: true, clean };
}

function checkRemindable(state, caseId, ms) {
  const record = state.cases[caseId];
  if (!record) return { error: fail(404, 'case_not_found', 'Case not found.') };
  if (record.status === 'closed') return { error: fail(409, 'case_closed', 'This case is closed, so no reminder is needed.') };
  const v = view(record, state, ms);
  if (!v.dueState) return { error: fail(409, 'no_target', 'No response target is configured for this category.') };
  if (v.dueState === DUE_STATES.ON_TRACK) return { error: fail(409, 'not_due', 'This case is not yet close to its response target.') };
  return { record, v };
}

function buildMessage(v, note) {
  const when = v.dueState === DUE_STATES.OVERDUE
    ? `is ${v.daysOverdue} day(s) past its ${v.targetDays}-day response target`
    : `is due for a response within ${v.daysUntilDue} day(s) (${v.targetDays}-day target)`;
  const base = `Reminder to ${v.department}: ${v.category} case ${v.caseId} ${when}. Please post a response. This reminder does not close the case.`;
  return note ? `${base} Staff note: ${note}` : base;
}

/** Draft only: returns the text that would be recorded. Nothing is saved. */
export function previewReminder({ actor, caseId, note } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_SEND_ROLES)) return fail(403, 'forbidden', 'Only supervisors and admins can send reminders.');
  const state = readState(resolveStorage(options));
  const ms = nowMs(options);
  const found = checkRemindable(state, caseId, ms);
  if (found.error) return found.error;
  const n = validateReminderNote(note, state.config);
  if (!n.valid) return fail(400, 'validation_failed', n.error, { errors: { note: n.error } });
  return { ok: true, draft: true, message: buildMessage(found.v, n.clean), cooldownActive: found.v.cooldownActive };
}

/** Record a reminder. The case status is left exactly as it was. */
export function sendReminder({ actor, caseId, note } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_SEND_ROLES)) return fail(403, 'forbidden', 'Only supervisors and admins can send reminders.');
  const storage = resolveStorage(options);
  const state = readState(storage);
  const ms = nowMs(options);
  const found = checkRemindable(state, caseId, ms);
  if (found.error) return found.error;
  const n = validateReminderNote(note, state.config);
  if (!n.valid) return fail(400, 'validation_failed', n.error, { errors: { note: n.error } });
  if (found.v.cooldownActive) {
    return fail(429, 'cooldown_active', `A reminder was already recorded for this case. Try again after ${found.v.cooldownEndsAt}.`, { cooldownEndsAt: found.v.cooldownEndsAt });
  }
  state.seq += 1;
  const reminder = {
    id: `rem-${state.seq}`,
    caseId,
    at: new Date(ms).toISOString(),
    sentByRole: actor.role.toLowerCase(),
    sentById: actor.id ? String(actor.id).slice(0, 40) : '',
    dueStateAtSend: found.v.dueState,
    daysOverdueAtSend: found.v.daysOverdue,
    message: buildMessage(found.v, n.clean),
    delivery: 'recorded_only',
  };
  state.reminders.push(reminder);
  appendAudit(state, { actor, action: 'reminder_recorded', caseId, detail: `${found.v.dueState}, ${found.v.daysOverdue} day(s) overdue` }, ms);
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, reminder, caseStatus: found.record.status };
}

export function listReminders({ actor, caseId = '' } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_VIEW_ROLES)) return fail(403, 'forbidden', 'Only reviewers, supervisors and admins can read reminders.');
  const state = readState(resolveStorage(options));
  const list = state.reminders.filter((r) => !caseId || r.caseId === caseId).reverse();
  return { ok: true, reminders: list };
}

const CONFIG_LIMITS = Object.freeze({ dueSoonWindowDays: [1, 14], cooldownHours: [1, 168], maxNoteLength: [50, 1000] });

export function updateReminderConfig({ actor, patch } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_CONFIG_ROLES)) return fail(403, 'forbidden', 'Only admins can change reminder settings.');
  const src = patch && typeof patch === 'object' ? patch : {};
  const next = {};
  const errors = {};
  for (const [key, [lo, hi]] of Object.entries(CONFIG_LIMITS)) {
    if (!(key in src)) continue;
    const v = Number(src[key]);
    if (!Number.isInteger(v) || v < lo || v > hi) errors[key] = `Must be a whole number from ${lo} to ${hi}.`;
    else next[key] = v;
  }
  const targetPatch = {};
  if ('targetDays' in src) {
    if (!src.targetDays || typeof src.targetDays !== 'object') errors.targetDays = 'Targets must be an object.';
    else {
      for (const [cat, raw] of Object.entries(src.targetDays)) {
        const v = Number(raw);
        if (!cat || cat.length > 60 || containsSensitiveContent(cat)) errors[`targetDays.${cat}`] = 'Invalid category name.';
        else if (!Number.isInteger(v) || v < 1 || v > 365) errors[`targetDays.${cat}`] = 'Must be a whole number from 1 to 365.';
        else targetPatch[cat] = v;
      }
    }
  }
  if (Object.keys(errors).length) return fail(400, 'validation_failed', 'Check the settings.', { errors });
  if (!Object.keys(next).length && !Object.keys(targetPatch).length) return fail(400, 'no_changes', 'No settings were provided.');
  const storage = resolveStorage(options);
  const state = readState(storage);
  const changes = [];
  for (const [k, v] of Object.entries(next)) changes.push(`${k}: ${state.config[k]} -> ${v}`);
  for (const [cat, v] of Object.entries(targetPatch)) changes.push(`target ${cat}: ${state.config.targetDays[cat] ?? 'none'} -> ${v}`);
  state.config = { ...state.config, ...next, targetDays: { ...state.config.targetDays, ...targetPatch } };
  appendAudit(state, { actor, action: 'config_changed', detail: changes.join('; ') }, nowMs(options));
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, config: state.config };
}

export function getReminderAuditLog({ actor } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_VIEW_ROLES)) return fail(403, 'forbidden', 'Only reviewers, supervisors and admins can read the audit log.');
  const state = readState(resolveStorage(options));
  return { ok: true, entries: [...state.auditLog].reverse() };
}

export function resetReminderStore({ actor } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, REMINDER_CONFIG_ROLES)) return fail(403, 'forbidden', 'Only admins can reset demo data.');
  writeState(freshState(), resolveStorage(options));
  return { ok: true };
}
