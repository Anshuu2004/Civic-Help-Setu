import { CIVIC_OFFICES } from '../data/locationOffices.js';
import { isAuditDateStale } from './accessibilityPlannerService.js';

export const FACILITIES = [
  { id: 'wheelchairRamp', label: 'Wheelchair ramp' },
  { id: 'elevator', label: 'Lift' },
  { id: 'accessibleRestroom', label: 'Accessible toilet' },
  { id: 'accessibleParking', label: 'Accessible parking' },
  { id: 'tactilePaving', label: 'Tactile paving' },
  { id: 'brailleSignage', label: 'Braille signs' },
  { id: 'assistiveListening', label: 'Assistive listening' },
  { id: 'signLanguageSupport', label: 'Sign language support' },
];

const KNOWN_IDS = new Set(FACILITIES.map((item) => item.id));
export const SEARCH_MAX_LENGTH = 80;

export const officeStates = (offices = CIVIC_OFFICES) => [...new Set(offices.map((o) => o.state))].sort();

/** True is recorded as present, false as absent. Anything else is unknown. */
export const facilityStatus = (value) => {
  if (value === true) return 'present';
  if (value === false) return 'absent';
  return 'unknown';
};

export function describeOffice(office, referenceDate = new Date()) {
  const audit = office.auditMetadata || {};
  return {
    id: office.id,
    name: office.name,
    state: office.state,
    city: office.city,
    address: office.address,
    phone: office.contact?.phone || null,
    portalUrl: office.contact?.portalUrl || null,
    facilities: FACILITIES.map((item) => ({ ...item, status: facilityStatus(office.accessibility?.[item.id]) })),
    reviewedBy: audit.verifiedBy || null,
    lastVerified: audit.reviewDate || null,
    sourceUrl: audit.sourceUrl || null,
    isStale: isAuditDateStale(audit.reviewDate, referenceDate),
  };
}

/**
 * Offices matching a state, a text search and a set of needed facilities. A facility that is
 * unknown never satisfies a need.
 */
export function findOffices({ query = '', state = '', needs = [] } = {}, offices = CIVIC_OFFICES) {
  const text = String(query).slice(0, SEARCH_MAX_LENGTH).trim().toLowerCase();
  const wanted = needs.filter((id) => KNOWN_IDS.has(id));

  return offices
    .filter((office) => !state || office.state === state)
    .filter(
      (office) =>
        !text ||
        [office.name, office.city, office.district, office.pincode, office.address]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text)),
    )
    .filter((office) => wanted.every((id) => office.accessibility?.[id] === true))
    .map((office) => describeOffice(office))
    .sort((a, b) => a.name.localeCompare(b.name));
}
