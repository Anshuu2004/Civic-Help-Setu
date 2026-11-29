import { MOCK_SERVICES } from '../data/services.js';
import {
  explainEligibilityComparison,
  extractCriteriaList,
  mapTextToDimension,
} from './eligibilityComparisonExplainerService.js';

export const ELIGIBILITY_STORAGE_KEY = 'civic_eligibility_workspace';
export const MIN_COMPARED = 2;
export const MAX_COMPARED = 3;
export const ANSWERS = [
  { id: 'unsure', label: 'Not sure' },
  { id: 'meets', label: 'I meet this' },
  { id: 'not', label: 'I do not meet this' },
];

const ANSWER_IDS = new Set(ANSWERS.map((item) => item.id));
const emptyDraft = () => ({ serviceIds: [], answers: {} });

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const comparableServices = () => MOCK_SERVICES.filter((service) => extractCriteriaList(service).length > 0);

export const answerKey = (serviceId, criterion) => `${serviceId}::${criterion}`;

/**
 * The dimension table from the explainer, plus each service's criteria that fit no dimension
 * (the table alone would leave those out) and a tally of the visitor's own answers.
 */
export function buildWorkspace(serviceIds = [], answers = {}) {
  const services = [...new Set(serviceIds)]
    .map((id) => comparableServices().find((service) => service.id === id))
    .filter(Boolean)
    .slice(0, MAX_COMPARED);
  const comparison = services.length >= MIN_COMPARED ? explainEligibilityComparison(services) : null;

  return {
    comparison,
    services: services.map((service) => {
      const criteria = extractCriteriaList(service);
      const tally = { meets: 0, not: 0, unsure: 0 };
      for (const criterion of criteria) {
        const answer = answers[answerKey(service.id, criterion)];
        tally[ANSWER_IDS.has(answer) ? answer : 'unsure'] += 1;
      }
      return {
        id: service.id,
        name: service.name,
        criteria,
        uncategorised: criteria.filter((criterion) => mapTextToDimension(criterion) === 'other'),
        tally,
        source: service.officialSources?.find((item) => item?.url) || null,
        lastVerified: service.lastVerified || null,
      };
    }),
  };
}

export function loadWorkspace(storage = defaultStorage()) {
  if (!storage) return { ok: false, draft: emptyDraft(), error: 'This browser does not allow saving.' };
  try {
    const saved = JSON.parse(storage.getItem(ELIGIBILITY_STORAGE_KEY) || '{}') || {};
    const ids = Array.isArray(saved.serviceIds) ? saved.serviceIds.filter((id) => typeof id === 'string') : [];
    const answers = Object.fromEntries(
      Object.entries(saved.answers || {}).filter(([, value]) => ANSWER_IDS.has(value)),
    );
    return { ok: true, draft: { serviceIds: ids.slice(0, MAX_COMPARED), answers } };
  } catch {
    return { ok: false, draft: emptyDraft(), error: 'Your saved comparison could not be read.' };
  }
}

export function saveWorkspace(draft, storage = defaultStorage()) {
  if (!storage) return { ok: false, error: 'This browser does not allow saving.' };
  try {
    storage.setItem(ELIGIBILITY_STORAGE_KEY, JSON.stringify(draft));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Your comparison could not be saved.' };
  }
}
