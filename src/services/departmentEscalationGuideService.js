/**
 * Department-wise grievance escalation contact and process guide (#2852)
 *
 * For each department the guide holds the escalation steps, the reference details to have ready,
 * the office hours and the official contact channels. Nothing is shown as "verified" unless the
 * record has an official source link and a recent verification date, and the built-in records are
 * SAMPLE data (clearly labelled) that a maintainer replaces with researched facts.
 *
 * Record states (this is the "draft / published / official" distinction for this guide):
 *   draft       saved by an editor, visible only to editors and admins
 *   published   visible to citizens; an admin may publish only a record that is currently "verified"
 *   verification  sample | unverified | stale | verified, computed from the data and today's date
 *
 * Roles: viewer (citizen), editor (may save drafts and record a verification), admin (may also
 * publish and unpublish). Every change and every refused change is appended to an audit log.
 */

export const GUIDE_ROLES = Object.freeze(['viewer', 'editor', 'admin']);
export const MAX_VERIFICATION_AGE_DAYS = 120;
export const OFFICIAL_HOST_SUFFIXES = Object.freeze(['.gov.in', '.nic.in']);

export const REFERENCE_FIELDS = Object.freeze({
  complaint_reference: 'Complaint reference number',
  submission_date: 'Date the complaint was submitted',
  category: 'Complaint category',
  ward_or_area: 'Ward or area name',
  previous_reply_date: 'Date of the last reply, if any',
  previous_level_reference: 'Reference given at the previous escalation level',
});

export const CHANNEL_TYPES = Object.freeze(['portal', 'phone', 'email', 'office']);
export const VERIFICATION_LABELS = Object.freeze({
  sample: 'Sample data - not a real contact',
  unverified: 'Unverified - contact details withheld',
  stale: 'Verification is out of date - check the source before relying on it',
  verified: 'Verified against the official source',
});

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[a-z][a-z0-9_]{2,39}$/;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;

export class GuideError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'GuideError';
    this.code = code;
    this.details = details;
  }
}

const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const printable = (s, min, max) => typeof s === 'string' && s.trim().length >= min && s.length <= max
  && /^[\x20-\x7E]+$/.test(s) && !/[<>]/.test(s);

function parseDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}

function isOfficialUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password
      && OFFICIAL_HOST_SUFFIXES.some((s) => u.hostname.toLowerCase().endsWith(s));
  } catch {
    return false;
  }
}

/** Returns a list of readable problems with a department record. Empty means it can be saved. */
export function validateDepartment(d) {
  const e = [];
  if (!plain(d)) return ['Department record must be an object.'];
  if (typeof d.id !== 'string' || !ID_RE.test(d.id)) e.push('id must be lower-case letters, digits and underscores (3 to 40 characters).');
  if (!printable(d.name, 3, 80)) e.push('name must be 3 to 80 printable characters without angle brackets.');
  if (!printable(d.jurisdiction, 2, 80)) e.push('jurisdiction must be 2 to 80 printable characters.');
  if (d.sourceUrl !== undefined && d.sourceUrl !== '' && !isOfficialUrl(d.sourceUrl)) e.push('sourceUrl must be an https link on an official domain (.gov.in or .nic.in).');
  if (d.lastVerified !== undefined && d.lastVerified !== '' && !parseDate(d.lastVerified)) e.push('lastVerified must be a real date as YYYY-MM-DD.');

  const h = d.officeHours;
  if (!plain(h)) {
    e.push('officeHours are required.');
  } else {
    if (!Array.isArray(h.days) || h.days.length < 1 || h.days.length > 7 || h.days.some((x) => !Number.isInteger(x) || x < 1 || x > 7) || new Set(h.days).size !== h.days.length) {
      e.push('officeHours.days must be 1 to 7 different numbers, Monday = 1 to Sunday = 7.');
    }
    if (typeof h.open !== 'string' || !TIME_RE.test(h.open) || typeof h.close !== 'string' || !TIME_RE.test(h.close)) {
      e.push('officeHours.open and close must be times as HH:MM.');
    } else if (h.open >= h.close) {
      e.push('officeHours.open must be earlier than close.');
    }
    if (h.closedDates !== undefined && (!Array.isArray(h.closedDates) || h.closedDates.length > 60 || h.closedDates.some((x) => !parseDate(x)))) {
      e.push('officeHours.closedDates must be up to 60 dates as YYYY-MM-DD.');
    }
  }

  if (!Array.isArray(d.channels) || d.channels.length < 1 || d.channels.length > 12) {
    e.push('Give 1 to 12 contact channels.');
  } else {
    d.channels.forEach((c, i) => {
      if (!plain(c) || !CHANNEL_TYPES.includes(c.type)) { e.push(`channels[${i}].type must be one of ${CHANNEL_TYPES.join(', ')}.`); return; }
      if (!printable(c.label, 2, 60)) e.push(`channels[${i}].label must be 2 to 60 printable characters.`);
      if (!printable(c.value, 3, 200)) e.push(`channels[${i}].value must be 3 to 200 printable characters.`);
      else if (c.type === 'portal' && !isOfficialUrl(c.value)) e.push(`channels[${i}] portal must be an https link on an official domain.`);
      else if (c.type === 'email' && !/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}$/.test(c.value)) e.push(`channels[${i}] email is not a valid address.`);
      else if (c.type === 'phone' && !/^\+?[\d\s()-]{3,20}$/.test(c.value)) e.push(`channels[${i}] phone may use only digits, spaces, "+", "-" and brackets.`);
    });
  }

  if (!Array.isArray(d.steps) || d.steps.length < 1 || d.steps.length > 8) {
    e.push('Give 1 to 8 escalation steps.');
  } else {
    d.steps.forEach((s, i) => {
      if (!plain(s)) { e.push(`steps[${i}] must be an object.`); return; }
      if (s.level !== i + 1) e.push(`steps[${i}].level must be ${i + 1} (steps are numbered in order).`);
      if (!printable(s.title, 3, 100)) e.push(`steps[${i}].title must be 3 to 100 printable characters.`);
      if (!printable(s.officeRole, 3, 80)) e.push(`steps[${i}].officeRole must be 3 to 80 printable characters.`);
      if (!Number.isInteger(s.responseDays) || s.responseDays < 1 || s.responseDays > 365) e.push(`steps[${i}].responseDays must be a whole number from 1 to 365.`);
      if (!Array.isArray(s.requiredReferenceFields) || s.requiredReferenceFields.length < 1
        || s.requiredReferenceFields.some((f) => !Object.prototype.hasOwnProperty.call(REFERENCE_FIELDS, f))) {
        e.push(`steps[${i}].requiredReferenceFields must list known reference fields (${Object.keys(REFERENCE_FIELDS).join(', ')}).`);
      }
    });
  }
  return e;
}

/** sample | unverified | stale | verified, from the record and today's date (UTC date of `now`). */
export function verificationStatus(d, now = new Date()) {
  if (d.synthetic === true) return 'sample';
  if (!d.sourceUrl || !isOfficialUrl(d.sourceUrl)) return 'unverified';
  const when = parseDate(d.lastVerified);
  if (!when) return 'unverified';
  const age = Math.floor((now.getTime() - when.getTime()) / DAY_MS);
  if (age < 0) return 'unverified';
  return age > MAX_VERIFICATION_AGE_DAYS ? 'stale' : 'verified';
}

function istParts(now) {
  const d = new Date(now.getTime() + IST_OFFSET_MS);
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  return { date: d.toISOString().slice(0, 10), dow, hm: d.toISOString().slice(11, 16), ms: d.getTime() };
}

export function formatOfficeHours(h) {
  const days = [...h.days].sort((a, b) => a - b);
  const contiguous = days.every((x, i) => i === 0 || x === days[i - 1] + 1);
  const label = days.length === 1 ? DAY_NAMES[days[0]]
    : contiguous ? `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}`
      : days.map((x) => DAY_NAMES[x]).join(', ');
  return `${label}, ${h.open} to ${h.close} IST`;
}

/** Is the office open at `now` (India time)? Also says when it next opens. */
export function officeStatus(h, now = new Date()) {
  const closed = new Set(h.closedDates || []);
  const t = istParts(now);
  const openToday = h.days.includes(t.dow) && !closed.has(t.date);
  if (openToday && t.hm >= h.open && t.hm < h.close) return { open: true, text: `Open now until ${h.close} IST` };
  if (openToday && t.hm < h.open) return { open: false, text: `Closed now. Opens today at ${h.open} IST` };
  for (let i = 1; i <= 14; i += 1) {
    const d = istParts(new Date(now.getTime() + i * DAY_MS));
    if (h.days.includes(d.dow) && !closed.has(d.date)) {
      return { open: false, text: `Closed now. Next opens ${DAY_NAMES[d.dow]} ${d.date} at ${h.open} IST` };
    }
  }
  return { open: false, text: 'Closed now. No opening day found in the next 14 days' };
}

/** What a reader sees. Contact channels are withheld while a record is unverified. */
export function toGuideView(d, now = new Date()) {
  const status = verificationStatus(d, now);
  return {
    id: d.id,
    name: d.name,
    jurisdiction: d.jurisdiction,
    published: Boolean(d.published),
    verification: status,
    verificationLabel: VERIFICATION_LABELS[status],
    sourceUrl: d.sourceUrl || '',
    lastVerified: d.lastVerified || '',
    officeHoursText: formatOfficeHours(d.officeHours),
    officeNow: officeStatus(d.officeHours, now),
    channels: status === 'unverified' ? [] : d.channels.map((c) => ({ ...c })),
    channelsWithheld: status === 'unverified',
    steps: d.steps.map((s) => ({
      level: s.level,
      title: s.title,
      officeRole: s.officeRole,
      responseDays: s.responseDays,
      requiredReferenceFields: s.requiredReferenceFields.map((f) => ({ id: f, label: REFERENCE_FIELDS[f] })),
    })),
  };
}

const step = (level, title, officeRole, responseDays, fields) => ({ level, title, officeRole, responseDays, requiredReferenceFields: fields });
const hours = (over = {}) => ({ days: [1, 2, 3, 4, 5], open: '10:00', close: '17:00', closedDates: [], ...over });

/** SAMPLE records for the demo. They are synthetic and never shown as verified. */
export const SAMPLE_DEPARTMENTS = Object.freeze([
  {
    id: 'sample_water_supply',
    name: 'Sample Water Supply Department',
    jurisdiction: 'Sample City',
    synthetic: true,
    published: true,
    sourceUrl: '',
    lastVerified: '',
    officeHours: hours(),
    channels: [
      { type: 'portal', label: 'Sample grievance portal', value: 'https://sample-city.example.gov.in/grievance' },
      { type: 'phone', label: 'Sample helpline', value: '1800 000 0001' },
      { type: 'email', label: 'Sample escalation mailbox', value: 'escalation@sample-city.example.gov.in' },
    ],
    steps: [
      step(1, 'Complaint cell', 'Complaint cell officer (sample)', 7, ['complaint_reference', 'submission_date', 'category']),
      step(2, 'Divisional engineer', 'Divisional engineer (sample)', 15, ['complaint_reference', 'submission_date', 'ward_or_area', 'previous_reply_date']),
      step(3, 'Head of department', 'Head of department (sample)', 30, ['complaint_reference', 'previous_level_reference', 'previous_reply_date']),
    ],
  },
  {
    id: 'sample_solid_waste',
    name: 'Sample Solid Waste Department',
    jurisdiction: 'Sample City',
    synthetic: true,
    published: true,
    sourceUrl: '',
    lastVerified: '',
    officeHours: hours({ days: [1, 2, 3, 4, 5, 6], open: '09:30', close: '16:30' }),
    channels: [
      { type: 'office', label: 'Sample zonal office desk', value: 'Sample zonal office, Sample Road' },
      { type: 'phone', label: 'Sample helpline', value: '1800 000 0002' },
    ],
    steps: [
      step(1, 'Ward sanitation inspector', 'Sanitation inspector (sample)', 3, ['complaint_reference', 'ward_or_area', 'category']),
      step(2, 'Zonal officer', 'Zonal officer (sample)', 10, ['complaint_reference', 'submission_date', 'previous_reply_date']),
    ],
  },
]);

// ---------------------------------------------------------------------------------------------
// Store: drafts, publishing, verification records, audit log, persistence
// ---------------------------------------------------------------------------------------------

export const GUIDE_STATE_KEY = 'civicbridge_dept_escalation_guide_v1';
const MAX_AUDIT = 200;
const clone = (v) => JSON.parse(JSON.stringify(v));

export function createGuideStore(storage = null) {
  const target = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  let state = { departments: clone(SAMPLE_DEPARTMENTS), audit: [] };

  const persist = () => {
    if (!target) return;
    try { target.setItem(GUIDE_STATE_KEY, JSON.stringify(state)); } catch { /* storage blocked or full */ }
  };

  if (target) {
    try {
      const raw = target.getItem(GUIDE_STATE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (plain(parsed) && Array.isArray(parsed.departments) && Array.isArray(parsed.audit)
        && parsed.departments.length > 0 && parsed.departments.every((d) => validateDepartment(d).length === 0)) {
        state = { departments: parsed.departments, audit: parsed.audit.slice(-MAX_AUDIT) };
      }
    } catch { /* corrupt state: keep samples */ }
  }

  const log = (action, actor, departmentId, outcome, now) => {
    const seq = (state.audit.length ? state.audit[state.audit.length - 1].seq : 0) + 1;
    const entry = {
      seq,
      at: now.toISOString(),
      action,
      actorRole: plain(actor) && GUIDE_ROLES.includes(actor.role) ? actor.role : 'unknown',
      departmentId: typeof departmentId === 'string' && ID_RE.test(departmentId) ? departmentId : null,
      outcome,
    };
    state = { ...state, audit: [...state.audit, entry].slice(-MAX_AUDIT) };
    persist();
  };

  const needRole = (actor, roles, action, id, now) => {
    if (!plain(actor) || !roles.includes(actor.role)) {
      log(action, actor, id, 'refused_forbidden', now);
      throw new GuideError('FORBIDDEN', roles.length === 1 ? 'Only an admin can do this.' : 'Only an editor or admin can do this.');
    }
  };
  const find = (id) => state.departments.find((d) => d.id === id);
  const replace = (d) => {
    state = { ...state, departments: state.departments.some((x) => x.id === d.id) ? state.departments.map((x) => (x.id === d.id ? d : x)) : [...state.departments, d] };
  };

  return {
    /** Viewers see published records only; editors and admins see everything. */
    list(actor, now = new Date()) {
      const staff = plain(actor) && (actor.role === 'editor' || actor.role === 'admin');
      return state.departments.filter((d) => staff || d.published).map((d) => toGuideView(d, now));
    },
    getAudit: () => state.audit.map((e) => ({ ...e })),
    getRaw: (id) => { const d = find(id); return d ? clone(d) : null; },

    /** Saves a record as a draft (it is unpublished until an admin publishes it). */
    saveDraft(record, actor, now = new Date()) {
      const id = plain(record) ? record.id : null;
      needRole(actor, ['editor', 'admin'], 'draft_saved', id, now);
      const errors = validateDepartment(record);
      if (errors.length > 0) {
        log('draft_saved', actor, id, 'refused_invalid', now);
        throw new GuideError('INVALID', 'The record needs correcting.', errors);
      }
      if (record.synthetic === true && find(record.id)?.synthetic !== true) {
        log('draft_saved', actor, id, 'refused_invalid', now);
        throw new GuideError('INVALID', 'Only the built-in samples can be marked as sample data.', ['synthetic cannot be set by a saved record.']);
      }
      const keep = find(record.id);
      replace({ ...clone(record), synthetic: keep?.synthetic === true, published: false });
      log('draft_saved', actor, id, 'allowed', now);
      return toGuideView(find(record.id), now);
    },

    /** Records a new official source and date. Unpublishes the record so an admin must review it again. */
    recordVerification(id, { sourceUrl, lastVerified }, actor, now = new Date()) {
      needRole(actor, ['editor', 'admin'], 'verification_recorded', id, now);
      const d = find(id);
      if (!d) { log('verification_recorded', actor, id, 'refused_not_found', now); throw new GuideError('NOT_FOUND', 'Department not found.'); }
      const next = { ...clone(d), sourceUrl, lastVerified, synthetic: false, published: false };
      const errors = validateDepartment(next).filter((m) => /sourceUrl|lastVerified/.test(m));
      if (!isOfficialUrl(sourceUrl) || !parseDate(lastVerified) || parseDate(lastVerified).getTime() > now.getTime() + DAY_MS) {
        log('verification_recorded', actor, id, 'refused_invalid', now);
        throw new GuideError('INVALID', 'A verification needs an official https source link and a real date that is not in the future.', errors);
      }
      replace(next);
      log('verification_recorded', actor, id, 'allowed', now);
      return toGuideView(next, now);
    },

    /** Admin only, and only for a record that is currently verified. */
    publish(id, actor, now = new Date()) {
      needRole(actor, ['admin'], 'published', id, now);
      const d = find(id);
      if (!d) { log('published', actor, id, 'refused_not_found', now); throw new GuideError('NOT_FOUND', 'Department not found.'); }
      const status = verificationStatus(d, now);
      if (status !== 'verified') {
        log('published', actor, id, `refused_${status}`, now);
        throw new GuideError('NOT_VERIFIED', `Cannot publish: ${VERIFICATION_LABELS[status]}.`);
      }
      replace({ ...d, published: true });
      log('published', actor, id, 'allowed', now);
      return toGuideView(find(id), now);
    },

    unpublish(id, actor, now = new Date()) {
      needRole(actor, ['admin'], 'unpublished', id, now);
      const d = find(id);
      if (!d) { log('unpublished', actor, id, 'refused_not_found', now); throw new GuideError('NOT_FOUND', 'Department not found.'); }
      replace({ ...d, published: false });
      log('unpublished', actor, id, 'allowed', now);
      return toGuideView(find(id), now);
    },

    reset() {
      state = { departments: clone(SAMPLE_DEPARTMENTS), audit: [] };
      persist();
    },
  };
}
