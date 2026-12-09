/**
 * Complaint drafts: save an incomplete complaint, resume it later and submit it on purpose (#2850).
 *
 * Model
 *  - A draft belongs to one signed-in user. Every read and write needs that user's id and only
 *    touches that user's drafts. Nobody else, including admins, can read or change them here.
 *  - Status is explicit: "draft" (private, editable) or "submitted" (read-only, has a ticket id).
 *    A draft is never submitted by saving; only submitDraft() submits, and only a complete draft.
 *  - Saving is lenient (a half-written complaint is fine). Submitting is strict.
 *  - Text is screened for personal identifiers (Aadhaar, PAN, phone, voter id, passport, personal
 *    email, secret-like tokens) with the existing piiLeakageGuardService, and the save is refused,
 *    because drafts sit in browser storage.
 *  - Drafts expire after DRAFT_TTL_DAYS without a save (the grievance draft window in
 *    draftRetentionPolicyService.js). Expired drafts are removed when the list is loaded.
 *  - Submitting uses the existing grievanceService, so a submitted complaint appears in the same
 *    local ticket list as one filed from a service page.
 *  - Every change appends an audit entry (created, saved, submitted, deleted) to the draft.
 *
 * Limit: storage is the browser's localStorage, so drafts are device-local, not synced to a server,
 * and not protected against someone with access to that browser profile.
 */
import { sanitizePlainText } from '../utils/safeContent.js';
import { inspectStringForPII } from './piiLeakageGuardService.js';
import { grievanceService } from './grievanceService.js';

export const COMPLAINT_DRAFTS_KEY = 'civicbridge_complaint_drafts_v1';
export const DRAFT_TTL_DAYS = 90;
export const MAX_DRAFTS_PER_USER = 20;
export const MAX_AUDIT = 30;
export const MIN_DESCRIPTION = 20;
export const LIMITS = { description: 2000, location: 200, subject: 120, noticed: 40 };

export const DRAFT_STATUS = { DRAFT: 'draft', SUBMITTED: 'submitted' };

export const COMPLAINT_CATEGORIES = [
  'Processing Delay / SLA Exceeded',
  'Staff Behaviour or Misconduct',
  'Wrong or Missing Information',
  'Rejected Without Clear Reason',
  'Road, Water or Waste Issue',
  'Other',
];
export const URGENCIES = ['low', 'medium', 'high', 'critical'];

export class DraftError extends Error {
  constructor(message, code = 'ERR_VALIDATION', details = []) {
    super(message);
    this.name = 'DraftError';
    this.code = code;
    this.details = details;
  }
}

const requireOwner = (ownerId) => {
  if (typeof ownerId !== 'string' || !ownerId.trim()) {
    throw new DraftError('Sign in to save complaint drafts.', 'ERR_AUTH');
  }
  return ownerId.trim();
};

const line = (v, max) => sanitizePlainText(typeof v === 'string' ? v : '', { max, multiline: false });

export const normalizeDraftInput = (input = {}) => ({
  subject: line(input.subject, LIMITS.subject),
  category: COMPLAINT_CATEGORIES.includes(input.category) ? input.category : '',
  urgency: URGENCIES.includes(input.urgency) ? input.urgency : 'medium',
  location: line(input.location, LIMITS.location),
  noticedOn: line(input.noticedOn, LIMITS.noticed),
  description: sanitizePlainText(typeof input.description === 'string' ? input.description : '', { max: LIMITS.description }),
});

/** Refuses personal identifiers in any text field. Returns { clean, found } with readable names. */
export const screenForPii = (fields) => {
  const NAMES = {
    AADHAAR_DETECTED: 'an Aadhaar number',
    PAN_DETECTED: 'a PAN',
    REAL_PHONE_DETECTED: 'a phone number',
    VOTER_ID_DETECTED: 'a voter ID',
    PASSPORT_DETECTED: 'a passport number',
    REAL_EMAIL_DETECTED: 'a personal email address',
    HIGH_ENTROPY_TOKEN_DETECTED: 'a password, key or token',
  };
  const found = [];
  for (const [field, value] of Object.entries(fields)) {
    for (const v of inspectStringForPII(value).violations) found.push({ field, type: v.type, label: NAMES[v.type] || 'personal data' });
  }
  return { clean: found.length === 0, found };
};

/** Only what the person typed is screened, never ids or tokens the system generated. */
const textFieldsOf = (d) => ({ subject: d.subject, location: d.location, noticedOn: d.noticedOn, description: d.description });

/** What is still missing before this draft can be submitted. */
export const getMissingForSubmit = (draft) => {
  const missing = [];
  if (!draft.category) missing.push({ field: 'category', message: 'Choose a category.' });
  if (!draft.location) missing.push({ field: 'location', message: 'Add where the problem is.' });
  if ((draft.description || '').length < MIN_DESCRIPTION) {
    missing.push({ field: 'description', message: `Describe the problem in at least ${MIN_DESCRIPTION} characters.` });
  }
  return missing;
};

const isBlank = (f) => !f.subject && !f.category && !f.location && !f.noticedOn && !f.description;

const audit = (draft, action, now, detail = '') => ({
  ...draft,
  audit: [{ at: now.toISOString(), action, detail }, ...(draft.audit || [])].slice(0, MAX_AUDIT),
});

const newId = (now) => `cd_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const expiryOf = (now) => new Date(now.getTime() + DRAFT_TTL_DAYS * 86400000).toISOString();

/* ---------- storage ---------- */

const getStorage = (custom) => {
  if (custom) return custom;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const readAll = (customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new DraftError('Browser storage is not available, so drafts cannot be loaded.', 'ERR_STORAGE');
  const raw = storage.getItem(COMPLAINT_DRAFTS_KEY);
  if (raw === null || raw === undefined) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((d) => d && typeof d === 'object' && typeof d.id === 'string' && typeof d.ownerId === 'string' && Object.values(DRAFT_STATUS).includes(d.status))
      : [];
  } catch {
    throw new DraftError('Saved drafts could not be read. Retry, or clear your saved drafts.', 'ERR_STORAGE');
  }
};

const writeAll = (list, customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new DraftError('Browser storage is not available, so the draft was not saved.', 'ERR_STORAGE');
  try {
    storage.setItem(COMPLAINT_DRAFTS_KEY, JSON.stringify(list));
  } catch {
    throw new DraftError('The draft could not be saved. Browser storage may be full or blocked.', 'ERR_STORAGE');
  }
};

/** Draft view with computed fields. Expired drafts are not returned. */
const present = (d, now) => ({
  ...d,
  daysLeft: d.status === DRAFT_STATUS.DRAFT ? Math.max(0, Math.ceil((Date.parse(d.expiresAt) - now.getTime()) / 86400000)) : null,
  missing: d.status === DRAFT_STATUS.DRAFT ? getMissingForSubmit(d) : [],
});

const isExpired = (d, now) => d.status === DRAFT_STATUS.DRAFT && Date.parse(d.expiresAt) <= now.getTime();

/** The signed-in user's drafts, newest first. Removes that user's expired drafts as a side effect. */
export const listDrafts = (ownerId, { now = new Date(), storage } = {}) => {
  const owner = requireOwner(ownerId);
  const all = readAll(storage);
  const live = all.filter((d) => !(d.ownerId === owner && isExpired(d, now)));
  if (live.length !== all.length) writeAll(live, storage);
  return live
    .filter((d) => d.ownerId === owner)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .map((d) => present(d, now));
};

export const getDraft = (ownerId, id, opts = {}) => {
  const found = listDrafts(ownerId, opts).find((d) => d.id === id);
  if (!found) throw new DraftError('That draft was not found.', 'ERR_NOT_FOUND');
  return found;
};

/**
 * Creates a draft (no id) or updates one (id). Only the owner's own draft status "draft" can be saved.
 * expectedVersion guards against two tabs overwriting each other.
 */
export const saveDraft = (ownerId, input, { id = null, expectedVersion, now = new Date(), storage } = {}) => {
  const owner = requireOwner(ownerId);
  const fields = normalizeDraftInput(input);
  if (isBlank(fields)) throw new DraftError('Write something before saving: add a category, location or description.', 'ERR_EMPTY');
  const pii = screenForPii(textFieldsOf(fields));
  if (!pii.clean) {
    const labels = [...new Set(pii.found.map((f) => f.label))].join(', ');
    throw new DraftError(`This draft seems to contain ${labels}. Remove it before saving; drafts are stored in this browser.`, 'ERR_PII', pii.found);
  }

  const all = readAll(storage);
  if (id === null) {
    const mine = all.filter((d) => d.ownerId === owner && d.status === DRAFT_STATUS.DRAFT && !isExpired(d, now));
    if (mine.length >= MAX_DRAFTS_PER_USER) {
      throw new DraftError(`You can keep ${MAX_DRAFTS_PER_USER} drafts. Submit or delete one first.`, 'ERR_LIMIT');
    }
    const at = now.toISOString();
    const draft = audit(
      { ...fields, id: newId(now), ownerId: owner, status: DRAFT_STATUS.DRAFT, version: 1, createdAt: at, updatedAt: at, expiresAt: expiryOf(now), ticketId: '', audit: [] },
      'created',
      now,
    );
    writeAll([draft, ...all], storage);
    return present(draft, now);
  }

  const index = all.findIndex((d) => d.id === id && d.ownerId === owner);
  if (index === -1) throw new DraftError('That draft was not found.', 'ERR_NOT_FOUND');
  const current = all[index];
  if (current.status !== DRAFT_STATUS.DRAFT) throw new DraftError('This complaint was already submitted and can no longer be edited.', 'ERR_STATE');
  if (isExpired(current, now)) throw new DraftError('This draft expired. Start a new one.', 'ERR_EXPIRED');
  if (expectedVersion !== undefined && expectedVersion !== current.version) {
    throw new DraftError('This draft was changed in another tab. Reload it before saving.', 'ERR_CONFLICT');
  }
  const next = audit(
    { ...current, ...fields, version: current.version + 1, updatedAt: now.toISOString(), expiresAt: expiryOf(now) },
    'saved',
    now,
  );
  const copy = [...all];
  copy[index] = next;
  writeAll(copy, storage);
  return present(next, now);
};

export const deleteDraft = (ownerId, id, { now = new Date(), storage } = {}) => {
  const owner = requireOwner(ownerId);
  const all = readAll(storage);
  const target = all.find((d) => d.id === id && d.ownerId === owner);
  if (!target) throw new DraftError('That draft was not found.', 'ERR_NOT_FOUND');
  if (target.status !== DRAFT_STATUS.DRAFT) throw new DraftError('A submitted complaint cannot be deleted from here.', 'ERR_STATE');
  writeAll(all.filter((d) => d !== target), storage);
  return { id, deletedAt: now.toISOString() };
};

/**
 * Submits a complete draft. `submit` is the filing function (defaults to grievanceService.submitGrievance)
 * so tests and other channels can inject their own. If it throws, the draft stays a draft.
 */
export const submitDraft = (ownerId, id, { now = new Date(), storage, submit = (p) => grievanceService.submitGrievance(p), expectedVersion } = {}) => {
  const owner = requireOwner(ownerId);
  const all = readAll(storage);
  const index = all.findIndex((d) => d.id === id && d.ownerId === owner);
  if (index === -1) throw new DraftError('That draft was not found.', 'ERR_NOT_FOUND');
  const current = all[index];
  if (current.status !== DRAFT_STATUS.DRAFT) throw new DraftError('This complaint was already submitted.', 'ERR_STATE');
  if (isExpired(current, now)) throw new DraftError('This draft expired. Start a new one.', 'ERR_EXPIRED');
  if (expectedVersion !== undefined && expectedVersion !== current.version) {
    throw new DraftError('This draft was changed in another tab. Reload it before submitting.', 'ERR_CONFLICT');
  }
  const missing = getMissingForSubmit(current);
  if (missing.length) throw new DraftError(`Not ready to submit. ${missing.map((m) => m.message).join(' ')}`, 'ERR_INCOMPLETE', missing);
  const pii = screenForPii(textFieldsOf(current));
  if (!pii.clean) throw new DraftError('This draft seems to contain personal data. Edit it before submitting.', 'ERR_PII', pii.found);

  let ticket;
  try {
    ticket = submit({
      serviceId: 'general',
      serviceTitle: current.subject || 'General Civic Service',
      category: current.category,
      urgency: current.urgency,
      description: [current.description, current.location && `Location: ${current.location}`, current.noticedOn && `First noticed: ${current.noticedOn}`].filter(Boolean).join('\n'),
    });
  } catch {
    throw new DraftError('The complaint could not be submitted. Your draft is safe; try again.', 'ERR_SUBMIT');
  }
  if (!ticket || typeof ticket.id !== 'string') throw new DraftError('The complaint could not be submitted. Your draft is safe; try again.', 'ERR_SUBMIT');

  const next = audit(
    { ...current, status: DRAFT_STATUS.SUBMITTED, ticketId: ticket.id, version: current.version + 1, updatedAt: now.toISOString(), expiresAt: '' },
    'submitted',
    now,
    ticket.id,
  );
  const copy = [...all];
  copy[index] = next;
  writeAll(copy, storage);
  return { draft: present(next, now), ticket };
};
