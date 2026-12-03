export const MAX_RELATED_SERVICES = 4;

export const RELATED_SERVICES_DISCLAIMER =
  'Related guides are listed by maintained links or shared verified category only. They do not imply eligibility or that one service is required for another.';

const INACTIVE_STATUSES = new Set(['archived', 'retired', 'inactive', 'deleted']);

export function isActiveServiceRecord(service) {
  if (!service || typeof service !== 'object') return false;
  if (!service.id || !service.name) return false;
  if (service.archived === true || service.retired === true || service.isActive === false) {
    return false;
  }
  if (typeof service.status === 'string' && INACTIVE_STATUSES.has(service.status.trim().toLowerCase())) {
    return false;
  }
  return true;
}

function getJurisdictionStates(service) {
  return Array.isArray(service?.jurisdiction?.states)
    ? service.jurisdiction.states.map((s) => String(s).trim().toLowerCase())
    : [];
}

function sharesJurisdictionState(a, b) {
  const statesA = getJurisdictionStates(a);
  if (statesA.length === 0) return false;
  const statesB = new Set(getJurisdictionStates(b));
  return statesA.some((st) => statesB.has(st));
}

/**
 * Resolves curated and explainable shared-category related services.
 * Prevents self-references (cycles), deduplicates relationships, and excludes
 * missing, invalid, or inactive records.
 */
export function getRelatedServices(currentService, allServices = [], { maxItems = MAX_RELATED_SERVICES } = {}) {
  if (
    !currentService ||
    typeof currentService !== 'object' ||
    !currentService.id ||
    !Array.isArray(allServices) ||
    !Number.isFinite(maxItems) ||
    maxItems <= 0
  ) {
    return [];
  }

  const activeById = new Map();
  for (const svc of allServices) {
    if (isActiveServiceRecord(svc) && !activeById.has(svc.id)) {
      activeById.set(svc.id, svc);
    }
  }

  const seenIds = new Set([currentService.id]);
  const results = [];

  // 1. Explicit maintained / curated relationships
  const curatedRefs = Array.isArray(currentService.relatedServiceIds)
    ? currentService.relatedServiceIds
    : [];

  for (const ref of curatedRefs) {
    if (results.length >= maxItems) break;
    const refId = typeof ref === 'string' ? ref.trim() : String(ref?.id || '').trim();
    if (!refId || seenIds.has(refId)) continue;

    const target = activeById.get(refId);
    if (!target) continue;

    seenIds.add(refId);
    results.push({
      service: target,
      relationshipType: 'curated',
      reasonLabel:
        typeof ref === 'object' && typeof ref?.label === 'string' && ref.label.trim()
          ? ref.label.trim()
          : 'Maintainer-curated related guide'
    });
  }

  // 2. Shared verified category (excluding self, duplicates, and inactive records)
  if (results.length < maxItems && typeof currentService.category === 'string' && currentService.category.trim()) {
    const targetCategory = currentService.category.trim().toLowerCase();
    const candidates = [];

    for (const svc of activeById.values()) {
      if (seenIds.has(svc.id)) continue;
      if (typeof svc.category !== 'string' || svc.category.trim().toLowerCase() !== targetCategory) {
        continue;
      }
      candidates.push(svc);
    }

    candidates.sort((a, b) => {
      const aMatch = sharesJurisdictionState(currentService, a) ? 0 : 1;
      const bMatch = sharesJurisdictionState(currentService, b) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });

    for (const svc of candidates) {
      if (results.length >= maxItems) break;
      seenIds.add(svc.id);
      results.push({
        service: svc,
        relationshipType: 'shared-category',
        reasonLabel: `Same category: ${currentService.category.trim()}`
      });
    }
  }

  return results;
}
