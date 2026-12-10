/**
 * Shared helpers for the road-sign inspection workspace (#2750).
 */
import { useEffect, useState } from 'react';
import { localeFor } from '../../data/roadSignInspectionStrings.js';
import { validateNoteText } from '../../services/roadSignInspectionWorkflowService.js';

/** Leaning options offered in the forms, in degrees from upright. */
export const TILT_OPTIONS = Object.freeze([0, 10, 25, 45]);

/**
 * Load data with `loader` (a stable function, for example from useCallback) and
 * load again when `refreshKey` changes. Earlier data stays visible while reloading.
 */
export function useInspectionData(loader, refreshKey = 0) {
  const [state, setState] = useState({ loader: null, refreshKey: null, data: null, error: null });
  useEffect(() => {
    if (!loader) return undefined;
    let active = true;
    Promise.resolve()
      .then(loader)
      .then(
        (data) => {
          if (active) setState({ loader, refreshKey, data, error: null });
        },
        (error) => {
          if (active) setState({ loader, refreshKey, data: null, error });
        },
      );
    return () => {
      active = false;
    };
  }, [loader, refreshKey]);
  const current = Boolean(loader) && state.loader === loader && state.refreshKey === refreshKey;
  return { data: state.data, error: current ? state.error : null, loading: Boolean(loader) && !current };
}

/** Plain-language message for a client error. */
export function errorMessage(t, error) {
  const code = typeof error?.code === 'string' ? error.code : 'generic';
  const text = t(`error.${code}`);
  return text === `error.${code}` ? t('error.generic') : text;
}

/** Field errors from a client error, keyed by field name. */
export function fieldErrors(error) {
  const out = {};
  for (const d of error?.details || []) {
    if (d && typeof d.field === 'string' && !out[d.field]) out[d.field] = d.code;
  }
  return out;
}

/** True when the item changed or was decided elsewhere, so the list should reload. */
export function isConflict(error) {
  return ['version_conflict', 'not_pending', 'conflict'].includes(error?.code);
}

/**
 * Check a reason or note before sending. Returns `{ [field]: code }` or null. The
 * server checks again; this only gives a field message the shared API error
 * contract cannot carry.
 */
export function noteError(value, field, { required = true, min = 5 } = {}) {
  const result = validateNoteText(value, field, { required, min });
  return result.error ? { [field]: result.error.code } : null;
}

export function fieldMessage(t, code) {
  if (!code) return '';
  const text = t(`field.${code}`);
  return text === `field.${code}` ? t('field.invalid_format') : text;
}

export function formatDateTime(value, language) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString(localeFor(language), { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDate(value, language) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString(localeFor(language), { dateStyle: 'medium' });
}

/** "you" or "another inspector" for a pseudonymous actor reference. */
export function whoLabel(t, by, role, actor) {
  if (actor && by === actor.ref) return t('who.you');
  return t('who.other', { role: t(`role.${role}`) });
}

/** A client request id for safe retries of the same submission. */
export function newRequestId() {
  const uuid = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function' ? globalThis.crypto.randomUUID() : '';
  const base = uuid ? uuid.replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `req_${base}`.slice(0, 64);
}

/** Value for a datetime-local input from an ISO time, in local time. */
export function toLocalInputValue(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInputValue(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}
