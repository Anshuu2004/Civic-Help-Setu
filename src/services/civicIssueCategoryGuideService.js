/**
 * Civic issue category guide (#2849).
 *
 * A searchable guide that tells residents what each kind of complaint is, gives examples, lists the
 * details a complete report needs and names the usually responsible department, so reports arrive
 * complete.
 *
 * Status model (shown plainly in the UI):
 *   draft     an editor is still writing it; never shown to residents
 *   submitted waiting for a second admin to review; never shown to residents
 *   official  approved by a different admin than the one who submitted it; the only status residents see
 *
 * Approval needs a different person from the submitter. Every change appends an audit entry
 * (who, when, what). Rules are pure functions over { entries: [] } so the browser store and the
 * serverless handler share them.
 *
 * The starter entries are general guidance, labelled as such. Department names are generic roles
 * ("the municipal roads department"), because the responsible body differs by city and state.
 */
import { getCurrentActor, roleOf, PermissionDeniedError } from './accessControl.js';
import { sanitizePlainText, safeHttpUrl } from '../utils/safeContent.js';

export const GUIDE_STORAGE_KEY = 'civicbridge_issue_category_guide_v1';
export const GUIDE_SCHEMA_VERSION = 1;
export const GUIDE_STATUS = { DRAFT: 'draft', SUBMITTED: 'submitted', OFFICIAL: 'official' };
export const MAX_ENTRIES = 200;
export const MAX_AUDIT = 60;
export const LIMITS = { title: 100, summary: 400, item: 200, department: 120, items: 8, keywords: 10 };

export class GuideError extends Error {
  constructor(message, code = 'ERR_VALIDATION', details = []) {
    super(message);
    this.name = 'GuideError';
    this.code = code;
    this.details = details;
  }
}

export const isGuideEditor = (actor = getCurrentActor()) => roleOf(actor) === 'admin';

const requireEditor = (actor) => {
  if (!actor || typeof actor !== 'object') throw new PermissionDeniedError('issueGuide.manage', 'unauthenticated');
  if (!isGuideEditor(actor)) throw new PermissionDeniedError('issueGuide.manage', 'forbidden');
};

const actorKey = (actor) => String(actor?.id || actor?.username || actor?.email || 'editor').slice(0, 80);
const actorName = (actor) =>
  sanitizePlainText(actor?.username || actor?.fullName || actor?.email || actor?.id || 'Editor', { max: 80, multiline: false });

const line = (v, max) => sanitizePlainText(typeof v === 'string' ? v : '', { max, multiline: false });

/** Accepts an array or a newline/comma separated string; returns cleaned, de-duplicated items. */
const list = (v, max, count, splitter = /\r?\n/) => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(splitter) : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const t = line(item, max);
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out.slice(0, count + 1); // one extra so validation can flag "too many"
};

export const normalizeGuideInput = (input = {}) => ({
  title: line(input.title, LIMITS.title),
  summary: line(input.summary, LIMITS.summary),
  examples: list(input.examples, LIMITS.item, LIMITS.items),
  requiredDetails: list(input.requiredDetails, LIMITS.item, LIMITS.items),
  department: line(input.department, LIMITS.department),
  keywords: list(input.keywords, 30, LIMITS.keywords, /[\n,]/).map((k) => k.toLowerCase()),
  sourceName: line(input.sourceName, 120),
  sourceUrl: typeof input.sourceUrl === 'string' ? input.sourceUrl.trim() : '',
});

/** Returns { isValid, errors } where errors maps field to message. */
export const validateGuideFields = (f) => {
  const errors = {};
  if (!f.title) errors.title = 'Enter a short title for the complaint category.';
  if (!f.summary) errors.summary = 'Explain in one or two sentences what this category covers.';
  if (f.examples.length < 1) errors.examples = 'Add at least one example, one per line.';
  else if (f.examples.length > LIMITS.items) errors.examples = `Use at most ${LIMITS.items} examples.`;
  if (f.requiredDetails.length < 1) errors.requiredDetails = 'List at least one detail a complete report needs, one per line.';
  else if (f.requiredDetails.length > LIMITS.items) errors.requiredDetails = `Use at most ${LIMITS.items} required details.`;
  if (!f.department) errors.department = 'Name the department that usually handles this.';
  if (f.keywords.length > LIMITS.keywords) errors.keywords = `Use at most ${LIMITS.keywords} keywords.`;
  if (f.sourceUrl && !safeHttpUrl(f.sourceUrl)) errors.sourceUrl = 'The source link must be a valid http or https address.';
  return { isValid: Object.keys(errors).length === 0, errors };
};

const fail = (errors) =>
  new GuideError(Object.values(errors).join(' '), 'ERR_VALIDATION', Object.entries(errors).map(([field, message]) => ({ field, message })));

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const findTitleClash = (entries, title, ignoreId) =>
  entries.find((e) => e.id !== ignoreId && e.title.toLowerCase() === title.toLowerCase());

const audit = (entry, { actor, now, action, detail = '' }) => ({
  ...entry,
  audit: [{ at: now.toISOString(), by: actorName(actor), action, detail: line(detail, 200) }, ...(entry.audit || [])].slice(0, MAX_AUDIT),
});

const starter = (id, over) => {
  const at = '2026-12-01T00:00:00.000Z';
  return {
    id,
    status: GUIDE_STATUS.OFFICIAL,
    starter: true,
    version: 1,
    createdAt: at,
    updatedAt: at,
    createdBy: 'system',
    submittedBy: 'system',
    sourceName: '',
    sourceUrl: '',
    audit: [{ at, by: 'System seed', action: 'seeded', detail: 'General starter guidance. Confirm with your local body.' }],
    ...over,
  };
};

/** General starter guidance. Not tied to any city; confirm the responsible body locally. */
export const createSeedState = () => ({
  schemaVersion: GUIDE_SCHEMA_VERSION,
  entries: [
    starter('road-damage', {
      title: 'Potholes and damaged roads',
      summary: 'Holes, cracks or broken edges on a public road or footpath that make travel unsafe.',
      examples: ['A pothole deeper than a hand span on a main road', 'Broken footpath slabs near a school gate', 'Road edge washed away after rain'],
      requiredDetails: ['Exact location: road name, nearest landmark or ward', 'A clear photo showing the damage and its surroundings', 'Date you first noticed it', 'Whether it blocks traffic or people'],
      department: 'Municipal roads or public works department',
      keywords: ['pothole', 'road', 'footpath', 'crater'],
    }),
    starter('garbage-collection', {
      title: 'Garbage and missed waste collection',
      summary: 'Waste not collected on schedule, overflowing public bins or illegal dumping in public places.',
      examples: ['Door-to-door collection skipped for several days', 'Overflowing bin at a market', 'Construction debris dumped on a street corner'],
      requiredDetails: ['Exact location or street name', 'Which days collection was missed', 'A photo of the waste or bin', 'Whether it blocks a drain or road'],
      department: 'Municipal solid waste or sanitation department',
      keywords: ['garbage', 'waste', 'bin', 'dumping', 'sanitation'],
    }),
    starter('water-supply', {
      title: 'Water supply and leakage',
      summary: 'No water, low pressure, dirty water or a leaking public pipe.',
      examples: ['A pipe leaking on the roadside for days', 'Muddy water at the tap for a week', 'No supply during the scheduled hours'],
      requiredDetails: ['Exact location or connection area', 'When the problem started', 'Whether neighbours are affected', 'A photo or short description of the leak or water colour'],
      department: 'Municipal water supply board or utility',
      keywords: ['water', 'leak', 'pipe', 'pressure', 'tap'],
    }),
    starter('street-light', {
      title: 'Street lights not working',
      summary: 'Public lights that are off, flickering or damaged, or dangling wires near a light pole.',
      examples: ['A row of lights dark on a main road', 'A light on all day', 'Exposed wire at the base of a pole'],
      requiredDetails: ['Pole number if visible, or exact location', 'Since when it is not working', 'Whether any wire is exposed (treat as urgent and keep away)'],
      department: 'Municipal electrical wing or electricity distribution company',
      keywords: ['street light', 'lamp', 'pole', 'dark', 'electric'],
    }),
    starter('drainage', {
      title: 'Blocked drains and waterlogging',
      summary: 'Choked drains, open or broken covers, sewage overflow or water standing after rain.',
      examples: ['Drain choked with plastic near a market', 'Missing manhole cover on a lane', 'Sewage overflowing onto the road'],
      requiredDetails: ['Exact location', 'Photo of the blockage, cover or standing water', 'How long it has been like this', 'Any health or safety risk (open cover, mosquito breeding)'],
      department: 'Municipal drainage and sewerage department',
      keywords: ['drain', 'sewage', 'waterlogging', 'manhole', 'flooding'],
    }),
  ],
});

export const migrateGuideState = (raw) => {
  const entries = Array.isArray(raw?.entries)
    ? raw.entries.filter(
        (e) => e && typeof e === 'object' && typeof e.id === 'string' && typeof e.title === 'string' &&
          Object.values(GUIDE_STATUS).includes(e.status) && Array.isArray(e.examples) && Array.isArray(e.requiredDetails),
      )
    : [];
  return { schemaVersion: GUIDE_SCHEMA_VERSION, entries: entries.slice(0, MAX_ENTRIES) };
};

/** Residents see official entries only, without audit data or the people involved. */
export const listOfficialGuides = (state, { query = '' } = {}) => {
  const q = String(query || '').trim().toLowerCase();
  return (state?.entries || [])
    .filter((e) => e.status === GUIDE_STATUS.OFFICIAL)
    .filter((e) => {
      if (!q) return true;
      const hay = [e.title, e.summary, e.department, ...(e.keywords || []), ...(e.examples || []), ...(e.requiredDetails || [])].join(' ').toLowerCase();
      return q.split(/\s+/).every((word) => hay.includes(word));
    })
    .map((e) => ({
      id: e.id, title: e.title, summary: e.summary, examples: e.examples, requiredDetails: e.requiredDetails,
      department: e.department, keywords: e.keywords || [], sourceName: e.sourceName || '', sourceUrl: e.sourceUrl || '',
      starter: e.starter === true, updatedAt: e.updatedAt,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
};

export const listEditorGuides = (state, actor = getCurrentActor()) => {
  requireEditor(actor);
  return [...(state?.entries || [])].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
};

/**
 * Readiness of a resident's report against an entry's required details.
 * `checked` is an array of indexes the resident ticked.
 */
export const getReadiness = (guide, checked = []) => {
  const total = guide?.requiredDetails?.length || 0;
  const done = new Set((checked || []).filter((i) => Number.isInteger(i) && i >= 0 && i < total)).size;
  return { done, total, ready: total > 0 && done === total, missing: total - done };
};

const check = (state, input, ignoreId) => {
  const fields = normalizeGuideInput(input);
  const { isValid, errors } = validateGuideFields(fields);
  if (!isValid) throw fail(errors);
  const clash = findTitleClash(state.entries, fields.title, ignoreId);
  if (clash) throw new GuideError(`A category called "${clash.title}" already exists. Edit that one instead.`, 'ERR_DUPLICATE', [{ field: 'title', message: 'Duplicate' }]);
  return fields;
};

export const createGuide = (state, input, { actor = getCurrentActor(), now = new Date() } = {}) => {
  requireEditor(actor);
  if (state.entries.length >= MAX_ENTRIES) throw new GuideError(`The guide is full (${MAX_ENTRIES} entries).`, 'ERR_LIMIT');
  const fields = check(state, input, null);
  let id = slug(fields.title) || 'category';
  while (state.entries.some((e) => e.id === id)) id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
  const at = now.toISOString();
  const entry = audit(
    { ...fields, id, status: GUIDE_STATUS.DRAFT, starter: false, version: 1, createdAt: at, updatedAt: at, createdBy: actorKey(actor), submittedBy: '' },
    { actor, now, action: 'created' },
  );
  return { state: { ...state, entries: [entry, ...state.entries] }, entry };
};

const replace = (state, id, fn) => {
  const i = state.entries.findIndex((e) => e.id === id);
  if (i === -1) throw new GuideError('That category no longer exists.', 'ERR_NOT_FOUND');
  const entry = fn(state.entries[i]);
  const entries = [...state.entries];
  entries[i] = entry;
  return { state: { ...state, entries }, entry };
};

/** Only a draft can be edited. Move an official entry back to draft first (withdraw). */
export const updateGuide = (state, id, input, { actor = getCurrentActor(), now = new Date(), expectedVersion } = {}) => {
  requireEditor(actor);
  return replace(state, id, (cur) => {
    if (cur.status !== GUIDE_STATUS.DRAFT) throw new GuideError(`A ${cur.status} category cannot be edited. Withdraw or return it to draft first.`, 'ERR_STATE');
    if (expectedVersion !== undefined && expectedVersion !== cur.version) throw new GuideError('Someone else changed this category. Reload it and try again.', 'ERR_CONFLICT');
    const fields = check(state, input, id);
    const changed = Object.keys(fields).filter((k) => JSON.stringify(fields[k]) !== JSON.stringify(cur[k] ?? (Array.isArray(fields[k]) ? [] : '')));
    if (changed.length === 0) throw new GuideError('Nothing was changed.', 'ERR_NO_CHANGE');
    return audit({ ...cur, ...fields, starter: false, version: cur.version + 1, updatedAt: now.toISOString() }, { actor, now, action: 'edited', detail: `Changed: ${changed.join(', ')}` });
  });
};

const TRANSITIONS = {
  submit: { from: GUIDE_STATUS.DRAFT, to: GUIDE_STATUS.SUBMITTED, label: 'submitted for review' },
  approve: { from: GUIDE_STATUS.SUBMITTED, to: GUIDE_STATUS.OFFICIAL, label: 'approved as official' },
  return: { from: GUIDE_STATUS.SUBMITTED, to: GUIDE_STATUS.DRAFT, label: 'returned to draft' },
  withdraw: { from: GUIDE_STATUS.OFFICIAL, to: GUIDE_STATUS.DRAFT, label: 'withdrawn to draft' },
};

/** submit | approve | return | withdraw. Approving needs a different person than the submitter. */
export const changeGuideStatus = (state, id, action, { actor = getCurrentActor(), now = new Date(), reason = '' } = {}) => {
  requireEditor(actor);
  const rule = TRANSITIONS[action];
  if (!rule) throw new GuideError('Unknown action.', 'ERR_VALIDATION');
  return replace(state, id, (cur) => {
    if (cur.status !== rule.from) throw new GuideError(`Only a ${rule.from} category can be ${rule.label.replace(/^(\w+) .*/, '$1')}. This one is ${cur.status}.`, 'ERR_STATE');
    const note = line(reason, 200);
    if ((action === 'return' || action === 'withdraw') && !note) throw new GuideError('Give a short reason so the next editor knows what to fix.', 'ERR_VALIDATION', [{ field: 'reason', message: 'Reason required' }]);
    if (action === 'submit') {
      const { isValid, errors } = validateGuideFields(cur);
      if (!isValid) throw fail(errors);
    }
    if (action === 'approve') {
      if (cur.submittedBy && cur.submittedBy === actorKey(actor)) {
        throw new GuideError('A different admin must approve this. You submitted it.', 'ERR_SELF_APPROVAL');
      }
      if (!safeHttpUrl(cur.sourceUrl) || !cur.sourceName) {
        throw new GuideError('Add an official source name and link before approving.', 'ERR_VALIDATION', [{ field: 'sourceUrl', message: 'Source required' }]);
      }
    }
    return audit(
      {
        ...cur,
        status: rule.to,
        submittedBy: action === 'submit' ? actorKey(actor) : action === 'approve' ? cur.submittedBy : '',
        version: cur.version + 1,
        updatedAt: now.toISOString(),
      },
      { actor, now, action, detail: note || rule.label },
    );
  });
};

export const deleteGuide = (state, id, { actor = getCurrentActor(), now = new Date() } = {}) => {
  requireEditor(actor);
  const cur = state.entries.find((e) => e.id === id);
  if (!cur) throw new GuideError('That category no longer exists.', 'ERR_NOT_FOUND');
  if (cur.status !== GUIDE_STATUS.DRAFT) throw new GuideError('Only a draft can be deleted. Withdraw an official entry first.', 'ERR_STATE');
  const tombstone = { at: now.toISOString(), by: actorName(actor), action: 'deleted', detail: cur.title };
  return { state: { ...state, entries: state.entries.filter((e) => e.id !== id), deletions: [tombstone, ...(state.deletions || [])].slice(0, MAX_AUDIT) }, entry: cur };
};

/* ---------- Browser storage ---------- */

const getStorage = (custom) => {
  if (custom) return custom;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export const loadGuideState = (customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new GuideError('Browser storage is not available, so the guide cannot be loaded.', 'ERR_STORAGE');
  const raw = storage.getItem(GUIDE_STORAGE_KEY);
  if (raw === null || raw === undefined) return createSeedState();
  try {
    return { ...migrateGuideState(JSON.parse(raw)), deletions: JSON.parse(raw).deletions || [] };
  } catch {
    throw new GuideError('The saved guide could not be read. Retry, or ask an admin to reset it.', 'ERR_STORAGE');
  }
};

export const saveGuideState = (state, customStorage) => {
  const storage = getStorage(customStorage);
  if (!storage) throw new GuideError('Browser storage is not available, so the change was not saved.', 'ERR_STORAGE');
  try {
    storage.setItem(GUIDE_STORAGE_KEY, JSON.stringify({ ...migrateGuideState(state), deletions: (state.deletions || []).slice(0, MAX_AUDIT) }));
  } catch {
    throw new GuideError('The change could not be saved. Browser storage may be full or blocked.', 'ERR_STORAGE');
  }
  return state;
};
