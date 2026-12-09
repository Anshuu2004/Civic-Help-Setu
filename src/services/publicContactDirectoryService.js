/**
 * Public-service contact directory (#2848).
 *
 * An editor-managed list of official helplines, office contacts and escalation channels. Every
 * published entry carries an official source, a last-verified date and a change history.
 *
 * Design notes
 *  - The pure functions here take and return plain state ({ records: [] }), so the same rules run in
 *    the browser (localStorage) and in the serverless handler (api/_lib/handlers/public-contact-directory.js).
 *  - Only an admin may create, edit, publish, withdraw or delete an entry. The signed-in actor is
 *    read from accessControl; callers never pass their own role.
 *  - Nothing is invented. The seed entries are clearly synthetic examples (reserved example.org
 *    addresses and a non-routable number) and are labelled "Sample entry" in the UI.
 */
import { getCurrentActor, roleOf, PermissionDeniedError } from './accessControl.js';
import { sanitizePlainText, safeHttpUrl } from '../utils/safeContent.js';

export const CONTACT_DIRECTORY_STORAGE_KEY = 'civicbridge_public_contact_directory_v1';
export const CONTACT_DIRECTORY_SCHEMA_VERSION = 1;

export const CONTACT_CATEGORIES = [
  { id: 'helpline', label: 'Helpline' },
  { id: 'office', label: 'Office contact' },
  { id: 'escalation', label: 'Escalation channel' },
];

export const CONTACT_STATES = { DRAFT: 'draft', PUBLISHED: 'published', WITHDRAWN: 'withdrawn' };

/** A published contact not re-verified within this many days is shown with a re-verification warning. */
export const VERIFICATION_MAX_AGE_DAYS = 180;
export const MAX_HISTORY_ENTRIES = 50;
export const MAX_RECORDS = 500;

export const FIELD_LIMITS = { name: 120, department: 120, jurisdiction: 80, hours: 120, sourceName: 120, note: 300 };

const CATEGORY_IDS = CONTACT_CATEGORIES.map((c) => c.id);
const STATE_IDS = Object.values(CONTACT_STATES);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}$/;

const EDITABLE_FIELDS = [
  'name', 'category', 'department', 'jurisdiction', 'phone', 'email', 'website',
  'hours', 'sourceName', 'sourceUrl', 'lastVerifiedAt', 'note',
];

/** Thrown for anything the caller should show to the editor as a message. */
export class ContactDirectoryError extends Error {
  constructor(message, code = 'ERR_VALIDATION', details = []) {
    super(message);
    this.name = 'ContactDirectoryError';
    this.code = code;
    this.details = details;
  }
}

export const isEditor = (actor = getCurrentActor()) => roleOf(actor) === 'admin';

const requireEditor = (actor) => {
  if (!actor || typeof actor !== 'object') throw new PermissionDeniedError('contactDirectory.manage', 'unauthenticated');
  if (!isEditor(actor)) throw new PermissionDeniedError('contactDirectory.manage', 'forbidden');
};

const actorName = (actor) =>
  sanitizePlainText(actor?.username || actor?.fullName || actor?.email || actor?.id || 'Editor', { max: 80, multiline: false });

const parseIsoDate = (value) => {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) return null;
  const text = value.trim();
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10) === text ? date : null;
};

/** Digits only, so "1800 11 1111" and "1800-11-1111" count as the same number. */
export const normalizePhone = (value) => String(value || '').replace(/\D/g, '');

const text = (value, max) => sanitizePlainText(typeof value === 'string' ? value : '', { max, multiline: false });

/** Cleans an editor's input into the stored shape. Does not validate. */
export const normalizeContactInput = (input = {}) => ({
  name: text(input.name, FIELD_LIMITS.name),
  category: typeof input.category === 'string' ? input.category.trim() : '',
  department: text(input.department, FIELD_LIMITS.department),
  jurisdiction: text(input.jurisdiction, FIELD_LIMITS.jurisdiction),
  phone: text(input.phone, 30),
  email: text(input.email, 120).toLowerCase(),
  website: typeof input.website === 'string' ? input.website.trim() : '',
  hours: text(input.hours, FIELD_LIMITS.hours),
  sourceName: text(input.sourceName, FIELD_LIMITS.sourceName),
  sourceUrl: typeof input.sourceUrl === 'string' ? input.sourceUrl.trim() : '',
  lastVerifiedAt: typeof input.lastVerifiedAt === 'string' ? input.lastVerifiedAt.trim() : '',
  note: text(input.note, FIELD_LIMITS.note),
});

/**
 * Validates the editable fields. Returns { isValid, errors } where errors maps a field to a message.
 * `now` is used to reject a verification date in the future.
 */
export const validateContactFields = (fields, now = new Date()) => {
  const f = fields || {};
  const errors = {};
  if (!f.name) errors.name = 'Enter the name of the helpline, office or channel.';
  if (!CATEGORY_IDS.includes(f.category)) errors.category = 'Choose a category.';
  if (!f.department) errors.department = 'Enter the responsible department.';
  if (!f.jurisdiction) errors.jurisdiction = 'Enter the city, district or state this contact serves.';

  const digits = normalizePhone(f.phone);
  if (f.phone && (!/^\+?[\d\s\-().]+$/.test(f.phone) || digits.length < 3 || digits.length > 15)) {
    errors.phone = 'Enter a phone number with 3 to 15 digits, for example 1800 000 0000.';
  }
  if (f.email && !EMAIL_RE.test(f.email)) errors.email = 'Enter a valid email address.';
  if (f.website && !safeHttpUrl(f.website)) errors.website = 'The website must be a valid http or https address.';
  if (!f.phone && !f.email && !f.website) {
    errors.contact = 'Add at least one way to reach the contact: phone, email or website.';
  }

  if (!f.sourceName) errors.sourceName = 'Name the official source where this contact was confirmed.';
  if (!f.sourceUrl) errors.sourceUrl = 'Add the link to the official source page.';
  else if (!safeHttpUrl(f.sourceUrl)) errors.sourceUrl = 'The source link must be a valid http or https address.';

  const verified = parseIsoDate(f.lastVerifiedAt);
  if (!f.lastVerifiedAt) errors.lastVerifiedAt = 'Enter the date this contact was last verified (YYYY-MM-DD).';
  else if (!verified) errors.lastVerifiedAt = 'Use a real date in the form YYYY-MM-DD.';
  else if (verified.getTime() > now.getTime()) errors.lastVerifiedAt = 'The verification date cannot be in the future.';

  return { isValid: Object.keys(errors).length === 0, errors };
};

const hostPath = (value) => {
  const href = safeHttpUrl(value);
  if (!href) return '';
  const url = new URL(href);
  return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, '')}`;
};

/**
 * Finds another record that carries the same phone number, email or website for the same
 * jurisdiction. Withdrawn entries still count, so an editor restores them instead of re-adding.
 */
export const findDuplicateContact = (records, fields, ignoreId = null) => {
  const phone = normalizePhone(fields.phone);
  const email = (fields.email || '').toLowerCase();
  const site = hostPath(fields.website);
  const area = (fields.jurisdiction || '').toLowerCase();
  for (const rec of records || []) {
    if (!rec || rec.id === ignoreId) continue;
    if ((rec.jurisdiction || '').toLowerCase() !== area) continue;
    if (phone && normalizePhone(rec.phone) === phone) return { record: rec, field: 'phone' };
    if (email && (rec.email || '').toLowerCase() === email) return { record: rec, field: 'email' };
    if (site && hostPath(rec.website) === site) return { record: rec, field: 'website' };
  }
  return null;
};

/** 'verified' | 'stale' | 'unverified' for a record at `now`. */
export const getVerificationStatus = (record, now = new Date()) => {
  const verified = parseIsoDate(record?.lastVerifiedAt);
  if (!verified || !safeHttpUrl(record?.sourceUrl)) return 'unverified';
  const ageDays = Math.floor((now.getTime() - verified.getTime()) / 86400000);
  return ageDays > VERIFICATION_MAX_AGE_DAYS ? 'stale' : 'verified';
};

const diff = (before, after) =>
  EDITABLE_FIELDS.filter((k) => (before?.[k] || '') !== (after?.[k] || '')).map((field) => ({
    field,
    from: before?.[field] || '',
    to: after?.[field] || '',
  }));

const pushHistory = (record, entry) => ({
  ...record,
  history: [entry, ...(record.history || [])].slice(0, MAX_HISTORY_ENTRIES),
});

const newId = (now) => `pcd_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Small synthetic starter data so the page is not empty. Replace through the editor. */
export const createSeedState = (now = new Date('2026-12-01T00:00:00Z')) => {
  const at = now.toISOString();
  const make = (id, over) => ({
    id,
    state: CONTACT_STATES.PUBLISHED,
    synthetic: true,
    version: 1,
    createdAt: at,
    updatedAt: at,
    hours: '',
    note: '',
    phone: '',
    email: '',
    website: '',
    sourceName: 'Sample source (synthetic)',
    sourceUrl: 'https://example.org/sample-source',
    lastVerifiedAt: '2026-12-01',
    history: [{ version: 1, at, by: 'System seed', action: 'created', changes: [] }],
    ...over,
  });
  return {
    schemaVersion: CONTACT_DIRECTORY_SCHEMA_VERSION,
    records: [
      make('pcd_sample_helpline', {
        name: 'Sample citizen helpline',
        category: 'helpline',
        department: 'Sample Municipal Corporation',
        jurisdiction: 'Sample City',
        phone: '1800 000 0001',
        hours: 'Mon-Sat, 9:00 am to 6:00 pm',
      }),
      make('pcd_sample_office', {
        name: 'Sample ward office front desk',
        category: 'office',
        department: 'Sample Municipal Corporation',
        jurisdiction: 'Sample City',
        email: 'ward-desk@example.org',
        website: 'https://example.org/ward-office',
      }),
      make('pcd_sample_escalation', {
        name: 'Sample grievance appeal officer',
        category: 'escalation',
        department: 'Sample District Administration',
        jurisdiction: 'Sample District',
        email: 'appeals@example.org',
      }),
    ],
  };
};

/** Accepts anything read from storage and returns a safe state object. */
export const migrateContactDirectoryState = (raw) => {
  const records = Array.isArray(raw?.records)
    ? raw.records.filter((r) => r && typeof r === 'object' && typeof r.id === 'string' && STATE_IDS.includes(r.state))
    : [];
  return { schemaVersion: CONTACT_DIRECTORY_SCHEMA_VERSION, records: records.slice(0, MAX_RECORDS) };
};

/** What a citizen may see: published records only, with computed freshness. Never exposes history or drafts. */
export const listPublicContacts = (state, { query = '', category = '', now = new Date() } = {}) => {
  const q = String(query || '').trim().toLowerCase();
  const digits = normalizePhone(q);
  return (state?.records || [])
    .filter((r) => r.state === CONTACT_STATES.PUBLISHED)
    .filter((r) => !category || r.category === category)
    .filter((r) => {
      if (!q) return true;
      const hay = [r.name, r.department, r.jurisdiction, r.email, r.website, r.note].join(' ').toLowerCase();
      return hay.includes(q) || (digits.length >= 3 && normalizePhone(r.phone).includes(digits));
    })
    .map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      department: r.department,
      jurisdiction: r.jurisdiction,
      phone: r.phone,
      email: r.email,
      website: r.website,
      hours: r.hours,
      note: r.note,
      sourceName: r.sourceName,
      sourceUrl: r.sourceUrl,
      lastVerifiedAt: r.lastVerifiedAt,
      synthetic: r.synthetic === true,
      verification: getVerificationStatus(r, now),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/** Editor view of every record, including drafts, withdrawn entries and change history. */
export const listEditorContacts = (state, actor = getCurrentActor()) => {
  requireEditor(actor);
  return [...(state?.records || [])].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
};

const checkFields = (state, input, ignoreId, now) => {
  const fields = normalizeContactInput(input);
  const { isValid, errors } = validateContactFields(fields, now);
  if (!isValid) {
    throw new ContactDirectoryError(Object.values(errors).join(' '), 'ERR_VALIDATION', Object.entries(errors).map(([field, message]) => ({ field, message })));
  }
  const dup = findDuplicateContact(state.records, fields, ignoreId);
  if (dup) {
    throw new ContactDirectoryError(
      `"${dup.record.name}" already lists this ${dup.field} for ${dup.record.jurisdiction}. Edit that entry instead of adding a copy.`,
      'ERR_DUPLICATE',
      [{ field: dup.field, message: 'Duplicate', existingId: dup.record.id }],
    );
  }
  return fields;
};

/** Creates a draft entry. Returns the next state and the new record. */
export const createContact = (state, input, { actor = getCurrentActor(), now = new Date() } = {}) => {
  requireEditor(actor);
  if ((state.records || []).length >= MAX_RECORDS) {
    throw new ContactDirectoryError(`The directory is full (${MAX_RECORDS} entries).`, 'ERR_LIMIT');
  }
  const fields = checkFields(state, input, null, now);
  const at = now.toISOString();
  const record = {
    ...fields,
    id: newId(now),
    state: CONTACT_STATES.DRAFT,
    synthetic: false,
    version: 1,
    createdAt: at,
    updatedAt: at,
    history: [{ version: 1, at, by: actorName(actor), action: 'created', changes: [] }],
  };
  return { state: { ...state, records: [record, ...state.records] }, record };
};

const replaceRecord = (state, id, fn) => {
  const index = (state.records || []).findIndex((r) => r.id === id);
  if (index === -1) throw new ContactDirectoryError('That contact no longer exists.', 'ERR_NOT_FOUND');
  const next = fn(state.records[index]);
  const records = [...state.records];
  records[index] = next;
  return { state: { ...state, records }, record: next };
};

/**
 * Edits an entry. `expectedVersion` (optional) guards against two editors overwriting each other:
 * a stale version is refused with ERR_CONFLICT.
 */
export const updateContact = (state, id, input, { actor = getCurrentActor(), now = new Date(), expectedVersion } = {}) => {
  requireEditor(actor);
  return replaceRecord(state, id, (current) => {
    if (expectedVersion !== undefined && expectedVersion !== current.version) {
      throw new ContactDirectoryError('Someone else changed this contact. Reload it and try again.', 'ERR_CONFLICT');
    }
    const fields = checkFields(state, input, id, now);
    const changes = diff(current, fields);
    if (changes.length === 0) throw new ContactDirectoryError('Nothing was changed.', 'ERR_NO_CHANGE');
    const version = current.version + 1;
    const at = now.toISOString();
    return pushHistory(
      { ...current, ...fields, synthetic: false, version, updatedAt: at },
      { version, at, by: actorName(actor), action: 'edited', changes },
    );
  });
};

const TRANSITIONS = {
  publish: { to: CONTACT_STATES.PUBLISHED, from: [CONTACT_STATES.DRAFT, CONTACT_STATES.WITHDRAWN] },
  withdraw: { to: CONTACT_STATES.WITHDRAWN, from: [CONTACT_STATES.PUBLISHED] },
};

/** Publishes or withdraws an entry. Publishing needs a verification date that is not stale. */
export const changeContactState = (state, id, action, { actor = getCurrentActor(), now = new Date() } = {}) => {
  requireEditor(actor);
  const rule = TRANSITIONS[action];
  if (!rule) throw new ContactDirectoryError('Unknown action.', 'ERR_VALIDATION');
  return replaceRecord(state, id, (current) => {
    if (!rule.from.includes(current.state)) {
      throw new ContactDirectoryError(`A ${current.state} contact cannot be ${action === 'publish' ? 'published' : 'withdrawn'}.`, 'ERR_STATE');
    }
    if (action === 'publish') {
      const { isValid, errors } = validateContactFields(current, now);
      if (!isValid) throw new ContactDirectoryError(`Fix this before publishing: ${Object.values(errors).join(' ')}`, 'ERR_VALIDATION');
      if (getVerificationStatus(current, now) === 'stale') {
        throw new ContactDirectoryError(
          `Verify this contact again before publishing: it was last verified more than ${VERIFICATION_MAX_AGE_DAYS} days ago.`,
          'ERR_STALE',
        );
      }
    }
    const version = current.version + 1;
    const at = now.toISOString();
    return pushHistory(
      { ...current, state: rule.to, version, updatedAt: at },
      { version, at, by: actorName(actor), action: action === 'publish' ? 'published' : 'withdrawn', changes: [{ field: 'state', from: current.state, to: rule.to }] },
    );
  });
};

/** Permanently deletes an entry. Only drafts and withdrawn entries can be deleted. */
export const deleteContact = (state, id, { actor = getCurrentActor() } = {}) => {
  requireEditor(actor);
  const current = (state.records || []).find((r) => r.id === id);
  if (!current) throw new ContactDirectoryError('That contact no longer exists.', 'ERR_NOT_FOUND');
  if (current.state === CONTACT_STATES.PUBLISHED) {
    throw new ContactDirectoryError('Withdraw a published contact before deleting it.', 'ERR_STATE');
  }
  return { state: { ...state, records: state.records.filter((r) => r.id !== id) }, record: current };
};

/* ---------- Browser storage (the app keeps editor data in localStorage; see docs/ACCESS_CONTROL.md) ---------- */

const getStorage = (custom) => {
  if (custom) return custom;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

/** Loads the directory; seeds sample entries the first time. Throws if storage is unavailable or corrupt. */
export const loadContactDirectory = (customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new ContactDirectoryError('Browser storage is not available, so the directory cannot be loaded.', 'ERR_STORAGE');
  const raw = storage.getItem(CONTACT_DIRECTORY_STORAGE_KEY);
  if (raw === null || raw === undefined) return createSeedState();
  try {
    return migrateContactDirectoryState(JSON.parse(raw));
  } catch {
    throw new ContactDirectoryError('The saved directory could not be read. Retry, or ask an admin to reset it.', 'ERR_STORAGE');
  }
};

export const saveContactDirectory = (state, customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new ContactDirectoryError('Browser storage is not available, so the change was not saved.', 'ERR_STORAGE');
  try {
    storage.setItem(CONTACT_DIRECTORY_STORAGE_KEY, JSON.stringify(migrateContactDirectoryState(state)));
  } catch {
    throw new ContactDirectoryError('The change could not be saved. Browser storage may be full or blocked.', 'ERR_STORAGE');
  }
  return state;
};
