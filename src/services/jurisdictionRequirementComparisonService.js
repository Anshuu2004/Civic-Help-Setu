import { compareRequirements } from './requirementComparisonService.js';

export const MAX_COMPARED_JURISDICTIONS = 4;

export const UNKNOWN_FIELD_LABEL = 'Unknown / not recorded in verified sources';

export const NO_ELIGIBILITY_DISCLAIMER =
  'This comparison summarizes verified public service records side by side. Unknown fields are marked rather than assumed equal, and this tool does not determine individual eligibility.';

function formatJurisdiction(jurisdiction) {
  if (!jurisdiction || typeof jurisdiction !== 'object') {
    return { label: UNKNOWN_FIELD_LABEL, known: false };
  }
  const parts = [];
  if (Array.isArray(jurisdiction.states) && jurisdiction.states.length > 0) {
    parts.push(jurisdiction.states.join(', '));
  }
  if (Array.isArray(jurisdiction.districts) && jurisdiction.districts.length > 0) {
    parts.push(jurisdiction.districts.join(', '));
  }
  if (jurisdiction.localBody) {
    parts.push(String(jurisdiction.localBody));
  }
  if (parts.length > 0) {
    const label = jurisdiction.level ? `${parts.join(' · ')} (${jurisdiction.level})` : parts.join(' · ');
    return { label, known: true };
  }
  if (jurisdiction.level) {
    return { label: `${jurisdiction.level} level`, known: true };
  }
  return { label: UNKNOWN_FIELD_LABEL, known: false };
}

function extractSourceInfo(service) {
  const urls = [];
  const dates = [];

  if (typeof service.officialLink === 'string' && service.officialLink.trim()) {
    urls.push({ name: 'Official Portal', url: service.officialLink.trim() });
  }
  for (const key of ['lastReviewedAt', 'reviewDate', 'lastVerified']) {
    if (typeof service[key] === 'string' && service[key].trim()) {
      dates.push(service[key].trim());
    }
  }
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src.url === 'string' && src.url.trim()) {
        urls.push({ name: String(src.name || 'Official Source'), url: src.url.trim() });
      }
      if (src && typeof src.lastVerified === 'string' && src.lastVerified.trim()) {
        dates.push(src.lastVerified.trim());
      }
    }
  }

  dates.sort();
  const latestSourceDate = dates.length > 0 ? dates[dates.length - 1] : null;
  return {
    sourceUrls: urls,
    latestSourceDate: latestSourceDate || UNKNOWN_FIELD_LABEL,
    sourceDateKnown: Boolean(latestSourceDate)
  };
}

/**
 * Builds a side-by-side comparison of verified public service records across
 * jurisdictions. Explicitly marks unknown fields instead of assuming equality
 * and never infers or determines individual eligibility.
 */
export function buildJurisdictionComparison(services = [], selectedIds = null) {
  if (!Array.isArray(services)) {
    return {
      ok: false,
      errorCode: 'invalid_input',
      message: 'Service records must be an array.',
      columns: [],
      documentMatrix: { shared: [], partial: [], withoutList: [] },
      disclaimer: NO_ELIGIBILITY_DISCLAIMER
    };
  }

  const filterIds = Array.isArray(selectedIds)
    ? [...new Set(selectedIds.map((id) => String(id).trim()).filter(Boolean))]
    : null;

  const activeById = new Map();
  for (const svc of services) {
    if (!svc || typeof svc !== 'object' || !svc.id || !svc.name) continue;
    if (svc.archived === true || svc.retired === true || svc.isActive === false) continue;
    if (!activeById.has(String(svc.id))) {
      activeById.set(String(svc.id), svc);
    }
  }

  let selectedRecords = [];
  if (filterIds) {
    for (const id of filterIds) {
      if (activeById.has(id)) selectedRecords.push(activeById.get(id));
    }
  } else {
    selectedRecords = [...activeById.values()];
  }

  const capped = selectedRecords.slice(0, MAX_COMPARED_JURISDICTIONS);
  if (capped.length === 0) {
    return {
      ok: false,
      errorCode: 'no_records',
      message: 'Select at least one active verified service record to compare.',
      columns: [],
      documentMatrix: { shared: [], partial: [], withoutList: [] },
      disclaimer: NO_ELIGIBILITY_DISCLAIMER
    };
  }

  const columns = capped.map((svc) => {
    const jurisdiction = formatJurisdiction(svc.jurisdiction);
    const sourceInfo = extractSourceInfo(svc);
    const feesText = typeof svc.fees === 'string' && svc.fees.trim() ? svc.fees.trim() : null;
    const processingText =
      typeof svc.processingTime === 'string' && svc.processingTime.trim()
        ? svc.processingTime.trim()
        : null;
    const docs = Array.isArray(svc.documents)
      ? svc.documents.filter((d) => typeof d === 'string' && d.trim())
      : [];

    return {
      id: String(svc.id),
      name: String(svc.name),
      category: typeof svc.category === 'string' && svc.category.trim() ? svc.category.trim() : UNKNOWN_FIELD_LABEL,
      jurisdictionLabel: jurisdiction.label,
      jurisdictionKnown: jurisdiction.known,
      fees: feesText || UNKNOWN_FIELD_LABEL,
      feesKnown: Boolean(feesText),
      processingTime: processingText || UNKNOWN_FIELD_LABEL,
      processingTimeKnown: Boolean(processingText),
      documentsCount: docs.length,
      documentsKnown: docs.length > 0,
      sourceUrls: sourceInfo.sourceUrls,
      latestSourceDate: sourceInfo.latestSourceDate,
      sourceDateKnown: sourceInfo.sourceDateKnown
    };
  });

  const documentMatrix = compareRequirements(capped);

  return {
    ok: true,
    truncated: selectedRecords.length > MAX_COMPARED_JURISDICTIONS,
    columns,
    documentMatrix,
    disclaimer: NO_ELIGIBILITY_DISCLAIMER
  };
}
