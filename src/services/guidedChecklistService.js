import { MOCK_SERVICES } from '../data/services.js';

export const GUIDED_STORAGE_KEY = 'civic_guided_checklist';
export const MAX_SERVICES = 5;
export const MAX_OWN_ITEMS = 20;
export const ITEM_MAX_LENGTH = 120;

const emptyDraft = () => ({ serviceIds: [], done: [], ownItems: [] });

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const checklistServices = () =>
  MOCK_SERVICES.filter((service) => service.documents?.length > 0 || service.steps?.length > 0);

const textOf = (value) => {
  if (typeof value === 'string') return value.trim();
  return String(value?.title || value?.name || value?.description || '').trim();
};

const keyOf = (text) => text.toLowerCase().replace(/\s+/g, ' ');

/**
 * One checklist for several applications. A document worded the same way in two services is
 * listed once, with both service names beside it. Steps stay grouped by service.
 */
export function buildGuidedChecklist(serviceIds = [], ownItems = []) {
  const services = [...new Set(serviceIds)]
    .map((id) => checklistServices().find((service) => service.id === id))
    .filter(Boolean)
    .slice(0, MAX_SERVICES);

  const documents = new Map();
  for (const service of services) {
    for (const raw of service.documents || []) {
      const label = textOf(raw);
      if (!label) continue;
      const key = keyOf(label);
      const entry = documents.get(key) || { id: `doc:${key}`, label, neededFor: [] };
      if (!entry.neededFor.includes(service.name)) entry.neededFor.push(service.name);
      documents.set(key, entry);
    }
  }

  return {
    documents: [...documents.values()],
    stepGroups: services.map((service) => ({
      serviceId: service.id,
      serviceName: service.name,
      steps: (service.steps || [])
        .map((raw, index) => ({ id: `step:${service.id}:${index}`, label: textOf(raw) }))
        .filter((step) => step.label),
      source: service.officialSources?.find((item) => item?.url) || null,
      lastVerified: service.lastVerified || null,
    })),
    ownItems: ownItems.map((label) => ({ id: `own:${keyOf(label)}`, label })),
  };
}

export function addOwnItem(draft, text) {
  const label = String(text || '').trim().replace(/\s+/g, ' ');
  if (!label) return { ok: false, error: 'Write the item first.' };
  if (label.length > ITEM_MAX_LENGTH) return { ok: false, error: `Use ${ITEM_MAX_LENGTH} characters or fewer.` };
  if (/\d{4}\s?\d{4}\s?\d{4}/.test(label)) return { ok: false, error: 'Do not enter ID numbers.' };
  if (draft.ownItems.some((item) => keyOf(item) === keyOf(label))) return { ok: false, error: 'Already on your list.' };
  if (draft.ownItems.length >= MAX_OWN_ITEMS) return { ok: false, error: 'Your own list is full.' };
  return { ok: true, draft: { ...draft, ownItems: [...draft.ownItems, label] } };
}

export function checklistProgress(checklist, done = []) {
  const ids = [
    ...checklist.documents,
    ...checklist.stepGroups.flatMap((group) => group.steps),
    ...checklist.ownItems,
  ].map((item) => item.id);
  return { total: ids.length, done: ids.filter((id) => done.includes(id)).length };
}

const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);

export function loadDraft(storage = defaultStorage()) {
  if (!storage) return { ok: false, draft: emptyDraft(), error: 'This browser does not allow saving.' };
  try {
    const saved = JSON.parse(storage.getItem(GUIDED_STORAGE_KEY) || '{}') || {};
    return {
      ok: true,
      draft: {
        serviceIds: strings(saved.serviceIds).slice(0, MAX_SERVICES),
        done: strings(saved.done),
        ownItems: strings(saved.ownItems).slice(0, MAX_OWN_ITEMS),
      },
    };
  } catch {
    return { ok: false, draft: emptyDraft(), error: 'Your saved checklist could not be read.' };
  }
}

export function saveDraft(draft, storage = defaultStorage()) {
  if (!storage) return { ok: false, error: 'This browser does not allow saving.' };
  try {
    storage.setItem(GUIDED_STORAGE_KEY, JSON.stringify(draft));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Your checklist could not be saved.' };
  }
}
