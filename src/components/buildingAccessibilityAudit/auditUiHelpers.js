/**
 * Small helpers shared by the building accessibility audit components (#2751).
 * Kept free of JSX so they can be imported by any component and by tests.
 */
import { useEffect, useState } from 'react';

/**
 * Load data with a client call. `loader` returns a client result ({ ok, ... }); a failed
 * result becomes `error`. Changing `refreshKey` reloads. State is only set in promise
 * callbacks, never synchronously in the effect.
 */
export function useAuditData(loader, refreshKey = 0) {
  const [state, setState] = useState({ loader: null, refreshKey: null, data: null, error: null });
  useEffect(() => {
    if (!loader) return undefined;
    let active = true;
    Promise.resolve()
      .then(loader)
      .then(
        (result) => {
          if (!active) return;
          if (result && result.ok) setState({ loader, refreshKey, data: result, error: null });
          else setState({ loader, refreshKey, data: null, error: result || { code: 'request_failed' } });
        },
        () => {
          if (active) setState({ loader, refreshKey, data: null, error: { code: 'request_failed' } });
        },
      );
    return () => {
      active = false;
    };
  }, [loader, refreshKey]);
  const current = Boolean(loader) && state.loader === loader && state.refreshKey === refreshKey;
  // Keep the last data of the same loader while it reloads, so the page does not flicker.
  return { data: loader && state.loader === loader ? state.data : null, error: current ? state.error : null, loading: Boolean(loader) && !current };
}

/** Plain-language message for an error code, with a generic fallback. */
export function errorText(t, error) {
  const code = error && typeof error.code === 'string' ? error.code : 'request_failed';
  const text = t(`error.${code}`);
  return text === `error.${code}` ? t('error.request_failed') : text;
}

/** Field errors from "checkId: error" strings returned by the workflow. */
export function answerErrors(errors) {
  const out = {};
  for (const e of Array.isArray(errors) ? errors : []) {
    const i = typeof e === 'string' ? e.indexOf(': ') : -1;
    if (i > 0) out[e.slice(0, i)] = e.slice(i + 2);
  }
  return out;
}

export function formatDate(iso, locale) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

/** Short form of a pseudonymous reference for display. */
export const shortRef = (ref) => (typeof ref === 'string' ? ref.slice(0, 12) : '');

/** Offer text as a file download (report export). */
export function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Display text for a check: translated label for known checks, else the pack label, else the id. */
export function checkLabel(t, check) {
  const key = `check.${check.id}`;
  const text = t(key);
  if (text !== key) return text;
  return check.label || check.id;
}

/** Plain-language requirement of a check, for example "at least 90 cm". */
export function requirementText(t, check) {
  if (!check) return '';
  if (check.type === 'boolean') return t('check.requirement.boolean', { expected: t(check.expected ? 'answer.yes' : 'answer.no') });
  return t(`check.requirement.${check.type}`, { value: check.value, unit: t(`unit.${check.unit}`) });
}
