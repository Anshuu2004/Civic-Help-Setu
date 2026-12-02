export const VERIFICATION_REMINDER =
  'Verify current requirements, fees, and office timings with the linked official source before visiting.';

export function formatJurisdictionLabel(jurisdiction) {
  if (!jurisdiction || typeof jurisdiction !== 'object') {
    return 'Jurisdiction not specified — verify locally';
  }
  const parts = [];
  if (Array.isArray(jurisdiction.states) && jurisdiction.states.length > 0) {
    parts.push(jurisdiction.states.join(', '));
  }
  if (Array.isArray(jurisdiction.districts) && jurisdiction.districts.length > 0) {
    parts.push(jurisdiction.districts.join(', '));
  }
  if (jurisdiction.localBody) {
    parts.push(jurisdiction.localBody);
  }
  if (parts.length > 0) {
    return jurisdiction.level ? `${parts.join(' · ')} (${jurisdiction.level})` : parts.join(' · ');
  }
  if (jurisdiction.level) {
    return `${jurisdiction.level} level`;
  }
  return 'Jurisdiction not specified — verify locally';
}

export function extractLatestReviewDate(service) {
  if (!service || typeof service !== 'object') return null;
  const dates = [];
  if (typeof service.lastVerified === 'string' && service.lastVerified.trim()) {
    dates.push(service.lastVerified.trim());
  }
  if (typeof service.reviewDate === 'string' && service.reviewDate.trim()) {
    dates.push(service.reviewDate.trim());
  }
  if (Array.isArray(service.officialSources)) {
    for (const src of service.officialSources) {
      if (src && typeof src.lastVerified === 'string' && src.lastVerified.trim()) {
        dates.push(src.lastVerified.trim());
      }
    }
  }
  if (dates.length === 0) return null;
  dates.sort();
  return dates[dates.length - 1];
}

/**
 * Builds a print-safe public guidance checklist payload from a service record.
 * Strictly allowlists public civic guidance fields and excludes account details
 * or any user-entered sensitive data.
 */
export function buildSanitizedPrintChecklist(service, selectedDocuments = null) {
  if (!service || typeof service !== 'object') {
    return null;
  }

  const allDocs = Array.isArray(service.documents)
    ? service.documents.filter((doc) => typeof doc === 'string' && doc.trim().length > 0)
    : [];

  const selectedSet = Array.isArray(selectedDocuments)
    ? new Set(selectedDocuments.map((d) => String(d)))
    : null;

  const filteredDocs = selectedSet
    ? allDocs.filter((doc) => selectedSet.has(doc))
    : allDocs;

  const requirementsMap =
    service.documentRequirements && typeof service.documentRequirements === 'object'
      ? service.documentRequirements
      : {};

  const items = filteredDocs.map((label, index) => {
    const meta = requirementsMap[label] || {};
    return {
      order: index + 1,
      label,
      requirementType: meta.type || 'public-guidance',
      condition: typeof meta.condition === 'string' ? meta.condition : null
    };
  });

  const officialSources = Array.isArray(service.officialSources)
    ? service.officialSources
        .filter((src) => src && typeof src.url === 'string' && src.url.trim())
        .map((src) => ({
          name: String(src.name || 'Official Source'),
          url: String(src.url).trim(),
          lastVerified: typeof src.lastVerified === 'string' ? src.lastVerified.trim() : null
        }))
    : [];

  return {
    serviceId: String(service.id || ''),
    serviceName: String(service.name || 'Civic Service Checklist'),
    category: typeof service.category === 'string' ? service.category : null,
    department: typeof service.department === 'string' ? service.department : null,
    jurisdictionLabel: formatJurisdictionLabel(service.jurisdiction),
    reviewDate: extractLatestReviewDate(service),
    items,
    officialSources,
    verificationReminder: VERIFICATION_REMINDER,
    excludesPersonalData: true
  };
}
