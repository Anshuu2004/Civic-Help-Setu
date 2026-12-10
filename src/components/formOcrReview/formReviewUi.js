/**
 * Small display helpers shared by the government-form OCR review panels (#2755).
 * Everything here is pure: no storage, no network.
 */
import { getGovernmentForm, localized, optionLabel } from '../../data/formOcrGovernmentForms.js';

const LOCALES = Object.freeze({ en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN' });

/** Translated text for an API or workflow error result. */
export function errorMessage(t, result) {
  const key = `error.${result && result.code}`;
  const text = t(key);
  return text === key ? t('error.request_failed') : text;
}

export function formatDateTime(ms, language, { time = true } = {}) {
  if (!Number.isFinite(ms)) return '';
  const options = time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' };
  try {
    return new Intl.DateTimeFormat(LOCALES[language] || 'en-IN', options).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

export function formatTime(ms, language) {
  if (!Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat(LOCALES[language] || 'en-IN', { timeStyle: 'short' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

export function formDefinition(formId) {
  return getGovernmentForm(formId);
}

export function formTitle(formId, language) {
  const form = getGovernmentForm(formId);
  return form ? localized(form.title, language) : String(formId || '');
}

export function fieldDefinition(formId, key) {
  const form = getGovernmentForm(formId);
  return form ? form.fields.find((f) => f.key === key) || null : null;
}

export function fieldLabel(formId, key, language) {
  const field = fieldDefinition(formId, key);
  return field ? localized(field.label, language) : String(key || '');
}

/** An enum value shown with its label; other values as they are. */
export function shownValue(field, value, language) {
  if (field && Array.isArray(field.options) && field.options.includes(value)) return optionLabel(field, value, language);
  return value;
}

export function workflowName(t, workflowId) {
  const key = `workflow.${workflowId}`;
  const text = t(key);
  return text === key ? String(workflowId || '') : text;
}

/** Jurisdiction code (for example IN-DL) as a place name, '*' as "all areas". */
export function areaLabel(t, code, language) {
  if (code === '*') return t('queue.allAreas');
  const state = fieldDefinition('certificate-application', 'stateCode');
  return state && state.options.includes(code) ? optionLabel(state, code, language) : String(code || '');
}

export function roleName(t, role) {
  const key = role === 'applicant' ? 'role.citizen' : `role.${role}`;
  const text = t(key);
  return text === key ? String(role || '') : text;
}

/** Only https links from the existing services are shown as links. */
export const safeLink = (url) => (typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url) ? url : null);

/** Text of a selected file. Uses Blob.text() where available. */
export function readFileText(file) {
  if (file && typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Moves keyboard focus to an element by id (used by in-page links to a field). */
export function focusById(id) {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (el && typeof el.focus === 'function') el.focus();
  return Boolean(el);
}
