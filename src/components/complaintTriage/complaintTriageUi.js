/**
 * Small helpers shared by the complaint triage workspace components (#2752).
 * No React here, so the component files only export components.
 */
import { localeFor } from '../../data/complaintTriageStrings.js';

const REQUEST_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** A random id for one form submission, so a retried request does not file the complaint twice. */
export function newRequestId() {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => REQUEST_ALPHABET[b % REQUEST_ALPHABET.length]).join('');
}

/**
 * `t(prefix.value)`, or the raw value when there is no text for it (for example a real
 * ward id). Values that already carry the prefix (department ids such as "dept.roads")
 * are used as the key directly.
 */
export function labelFor(t, prefix, value) {
  if (value === null || value === undefined || value === '') return '';
  const key = String(value).startsWith(`${prefix}.`) ? String(value) : `${prefix}.${value}`;
  const text = t(key);
  return text === key ? String(value) : text;
}

/** Date and time in the reader's language, always in UTC so every reader sees the same time. */
export function formatWhen(iso, language) {
  if (typeof iso !== 'string' || !iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return `${new Intl.DateTimeFormat(localeFor(language), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date)} UTC`;
  } catch {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  }
}

export function formatDay(iso, language) {
  if (typeof iso !== 'string' || !iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(localeFor(language), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

/** The message for a client error code, else a generic one. */
export function errorText(t, err) {
  const code = err && typeof err.code === 'string' ? err.code : 'generic';
  const key = `error.${code}`;
  const text = t(key);
  return text === key ? t('error.generic') : text;
}

/** Field errors from a failed request, as `{ field: message }`. */
export function fieldErrors(t, err) {
  const out = {};
  for (const d of (err && Array.isArray(err.details) ? err.details : [])) {
    if (d && typeof d.field === 'string' && !out[d.field]) out[d.field] = labelFor(t, 'field', d.code) || t('field.invalid_format');
  }
  return out;
}

/** Text for a timeline event, with its parameters turned into words. */
export function timelineText(t, entry) {
  const params = entry.params || {};
  return t(`timeline.${entry.event}`, {
    department: labelFor(t, 'dept', params.department),
    category: labelFor(t, 'category', params.category),
    stage: labelFor(t, 'stage', params.stage),
    reason: params.reasonCode ? labelFor(t, 'reasonCode', params.reasonCode) : '',
  }).trim();
}

/** Text for an in-app notification in the given translator's language. */
export function notificationText(t, n) {
  const params = n.params || {};
  return t(`notify.${n.messageKey}`, {
    id: n.complaintId,
    department: labelFor(t, 'dept', params.department),
    stage: labelFor(t, 'stage', params.stage),
  });
}

/** Confidence as a percentage-like number with the right caveat word. */
export function scoreText(t, suggestion) {
  if (!suggestion) return '';
  const value = Math.round((suggestion.confidence || 0) * 100) / 100;
  return `${value.toFixed(2)} (${suggestion.calibrated ? t('detail.calibrated') : t('detail.notCalibrated')})`;
}
