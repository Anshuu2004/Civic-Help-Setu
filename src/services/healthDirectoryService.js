import { isOfficialSource } from './correctionBannerService.js';

export const SERVICE_TYPES = [
  { id: 'primary', label: 'Primary health centre' },
  { id: 'hospital', label: 'Government hospital' },
  { id: 'immunisation', label: 'Immunisation' },
  { id: 'maternal', label: 'Maternal care' },
  { id: 'mental', label: 'Mental health' },
];

export const EMERGENCY_NUMBERS = '112 (emergency) or 108 (ambulance, in many states)';

/** Details checked longer ago than this are marked as needing a recheck. */
export const REVIEW_DAYS = 180;
/** An availability note may not claim to stay valid longer than this. */
export const MAX_AVAILABILITY_HOURS = 72;

const HOUR = 3600000;
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;
const timeOf = (value) => (TIMESTAMP.test(value || '') ? Date.parse(value) : Number.NaN);
const dayOf = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return Number.NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return Number.NaN;
  return time;
};

export function validateService(service = {}, now = Date.now()) {
  const errors = [];
  if (!text(service.id)) errors.push('The service needs an identifier.');
  if (!text(service.name)) errors.push('Name the service.');
  if (!SERVICE_TYPES.some((type) => type.id === service.type)) errors.push('Choose the service type.');
  if (!text(service.location)) errors.push('Give the location.');
  if (!text(service.hours)) errors.push('Give the listed hours.');
  if (!text(service.contact)) errors.push('Give a contact.');
  if (!isOfficialSource(service.sourceUrl)) errors.push('Give an https link to a .gov.in or .nic.in source.');
  const checked = dayOf(service.checkedOn);
  if (Number.isNaN(checked) || checked > now) errors.push('Give the date the details were checked.');
  return { ok: errors.length === 0, errors };
}

/**
 * Availability is shown as current only between its report time and its end time. Anything missing,
 * expired, future-dated or too long-lived is "unknown".
 */
export function availabilityOf(note, now = Date.now()) {
  if (!note) return { status: 'unknown', reason: 'none' };
  const from = timeOf(note.reportedAt);
  const until = timeOf(note.validUntil);
  if (!text(note.note) || Number.isNaN(from) || Number.isNaN(until) || from > now || until <= from) {
    return { status: 'unknown', reason: 'invalid' };
  }
  if (until - from > MAX_AVAILABILITY_HOURS * HOUR) return { status: 'unknown', reason: 'invalid' };
  if (until <= now) return { status: 'unknown', reason: 'expired' };
  return { status: 'reported', note: text(note.note), reportedAt: note.reportedAt, validUntil: note.validUntil };
}

/** Valid, uniquely identified services. Records that share an identifier are all withheld. */
export function buildDirectory(services = [], now = Date.now()) {
  const counts = new Map();
  services.forEach((service) => counts.set(service.id, (counts.get(service.id) || 0) + 1));
  const listed = [];
  let hidden = 0;
  services.forEach((service) => {
    if (!validateService(service, now).ok || counts.get(service.id) > 1) {
      hidden += 1;
      return;
    }
    listed.push({
      ...service,
      needsRecheck: now - dayOf(service.checkedOn) > (REVIEW_DAYS + 1) * 24 * HOUR - 1,
      availability: availabilityOf(service.availability, now),
    });
  });
  listed.sort((a, b) => a.name.localeCompare(b.name));
  return { listed, hidden };
}

export function search(listed, { type = '', place = '' } = {}) {
  const wanted = text(place).toLowerCase();
  return listed.filter(
    (service) => (!type || service.type === type) && service.location.toLowerCase().includes(wanted)
  );
}

export const CORRECTION_FIELDS = ['location', 'hours', 'contact', 'closed'];

/** A correction is a draft for review. It never changes the directory. */
export function correctionDraft(service, { field, correct } = {}) {
  const errors = [];
  if (!service) errors.push('Choose the service.');
  if (!CORRECTION_FIELDS.includes(field)) errors.push('Choose what is wrong.');
  if (!text(correct)) errors.push('Write the correct detail.');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    text: [
      'Health directory correction (not yet reviewed)',
      `Service: ${service.name} (${service.id})`,
      `Wrong detail: ${field}`,
      `Correction: ${text(correct)}`,
      `Listed source: ${service.sourceUrl}`,
    ].join('\n'),
  };
}
