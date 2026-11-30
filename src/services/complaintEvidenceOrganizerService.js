import { EVIDENCE_CATEGORIES } from './evidenceManifestService.js';

export const ORGANIZER_KEY = 'civic_complaint_evidence_organizer_v1';
export const MAX_ITEMS = 100;
export const CHANNELS = ['In person', 'Online portal', 'Email', 'Phone call', 'Post', 'Messaging app', 'Other'];
export { EVIDENCE_CATEGORIES };

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

const isDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** Validates one file reference or note. File contents are never read or kept. */
export function makeItem(input = {}, today = new Date().toISOString().slice(0, 10)) {
  const type = input.type === 'file' ? 'file' : 'note';
  const title = clean(input.title, 120);
  if (!title) return { ok: false, error: 'Give the item a title.' };
  if (!EVIDENCE_CATEGORIES.includes(input.category)) return { ok: false, error: 'Choose a category.' };
  if (!CHANNELS.includes(input.channel)) return { ok: false, error: 'Choose a channel.' };
  const submittedOn = clean(input.submittedOn, 10);
  if (submittedOn && (!isDate(submittedOn) || submittedOn > today)) {
    return { ok: false, error: 'Submission date must be a real date that is not in the future.' };
  }
  const item = {
    id: input.id || `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    title,
    category: input.category,
    channel: input.channel,
    submittedOn: submittedOn || null,
    note: clean(input.note, 1000),
  };
  if (type === 'file') {
    const fileName = clean(input.fileName, 200);
    if (!fileName) return { ok: false, error: 'Choose a file.' };
    item.fileName = fileName;
    item.sizeBytes = Number.isFinite(input.sizeBytes) && input.sizeBytes >= 0 ? input.sizeBytes : null;
  }
  return { ok: true, item };
}

export function loadItems(storage = defaultStorage()) {
  if (!storage) return { ok: false, items: [], error: 'This browser does not allow saving.' };
  try {
    const raw = storage.getItem(ORGANIZER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) throw new Error('not a list');
    return { ok: true, items: parsed.filter((entry) => makeItem(entry).ok) };
  } catch {
    return { ok: false, items: [], error: 'Saved evidence list could not be read. It has not been overwritten.' };
  }
}

/** Refuses to write over saved data that cannot be read. */
export function saveItems(items, storage = defaultStorage()) {
  const current = loadItems(storage);
  if (!current.ok) return { ok: false, error: current.error };
  if (items.length > MAX_ITEMS) return { ok: false, error: `Keep at most ${MAX_ITEMS} items.` };
  try {
    storage.setItem(ORGANIZER_KEY, JSON.stringify(items));
    return { ok: true };
  } catch {
    return { ok: false, error: 'The list could not be saved.' };
  }
}

export function deleteAll(storage = defaultStorage()) {
  if (!storage) return { ok: false, error: 'This browser does not allow saving.' };
  storage.removeItem(ORGANIZER_KEY);
  return { ok: true };
}

export const groupByCategory = (items) =>
  EVIDENCE_CATEGORIES.map((category) => ({
    category,
    items: items.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);

/** Notes are private: they are left out of the manifest unless the person asks for them. */
export function buildManifest(items, { includeNotes = false, now = new Date() } = {}) {
  return {
    kind: 'civic-complaint-evidence-manifest',
    generatedAt: now.toISOString(),
    disclaimer:
      'A list prepared by the complainant. It is not proof that any office received or accepted these materials.',
    totals: {
      items: items.length,
      files: items.filter((item) => item.type === 'file').length,
      submitted: items.filter((item) => item.submittedOn).length,
    },
    items: items.map((item, index) => ({
      number: index + 1,
      type: item.type,
      title: item.title,
      category: item.category,
      channel: item.channel,
      submittedOn: item.submittedOn,
      ...(item.type === 'file' ? { fileName: item.fileName, sizeBytes: item.sizeBytes } : {}),
      ...(includeNotes && item.note ? { note: item.note } : {}),
    })),
  };
}
