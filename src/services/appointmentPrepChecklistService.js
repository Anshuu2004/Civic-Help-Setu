import { MOCK_SERVICES } from '../data/services.js';
import { generateVisitPackingChecklist } from './officeAppointmentReadinessService.js';

export const PREP_STORAGE_KEY = 'civic_appointment_prep';
export const MAX_COPIES = 10;

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Services that publish a document list, so a checklist can be built from facts. */
export const prepServices = () => MOCK_SERVICES.filter((service) => service.documents?.length > 0);

const count = (value, fallback) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_COPIES ? n : fallback;
};

/**
 * The checklist for one service. Document names come from the service record; the number of
 * copies and photographs is the visitor's own choice.
 */
export function buildPrepPlan(serviceId, choices = {}) {
  const service = prepServices().find((item) => item.id === serviceId);
  if (!service) return null;

  const copies = count(choices.copies, 1);
  const photos = count(choices.photos, 0);
  const items = generateVisitPackingChecklist({
    documentNames: service.documents,
    photocopyCount: copies,
    photoCount: photos,
    formTitle: `${service.name} application form, if you filled one`,
  })
    .filter((item) => copies > 0 || item.type !== 'PHOTOCOPY')
    .map(({ id, type, label }) => ({ id, type, label }));

  return {
    serviceId: service.id,
    serviceName: service.name,
    copies,
    photos,
    items,
    source: service.officialSources?.find((item) => item?.url) || null,
    lastVerified: service.lastVerified || null,
  };
}

const readAll = (storage) => {
  const raw = storage.getItem(PREP_STORAGE_KEY);
  const parsed = raw ? JSON.parse(raw) : {};
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
};

/** Saved ticks and counts for one service. Unreadable data is reported, not overwritten. */
export function loadPrep(serviceId, storage = defaultStorage()) {
  const empty = { packed: [], copies: 1, photos: 0 };
  if (!storage) return { ok: false, ...empty, error: 'This browser does not allow saving.' };
  try {
    const saved = readAll(storage)[serviceId] || {};
    return {
      ok: true,
      packed: Array.isArray(saved.packed) ? saved.packed.filter((id) => typeof id === 'string') : [],
      copies: count(saved.copies, 1),
      photos: count(saved.photos, 0),
    };
  } catch {
    return { ok: false, ...empty, error: 'Saved checklists could not be read.' };
  }
}

export function savePrep(serviceId, { packed, copies, photos }, storage = defaultStorage()) {
  if (!prepServices().some((item) => item.id === serviceId)) return { ok: false, error: 'Unknown service.' };
  if (!storage) return { ok: false, error: 'This browser does not allow saving.' };
  try {
    const all = readAll(storage);
    all[serviceId] = { packed, copies: count(copies, 1), photos: count(photos, 0) };
    storage.setItem(PREP_STORAGE_KEY, JSON.stringify(all));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Your checklist could not be saved.' };
  }
}

export function prepProgress(plan, packed = []) {
  const total = plan?.items.length || 0;
  const done = plan ? plan.items.filter((item) => packed.includes(item.id)).length : 0;
  return { done, total, ready: total > 0 && done === total };
}
