/**
 * Shared helpers for the document verification pages (#2757).
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { LanguageContext } from '../../context/LanguageContext';
import { createDocVerifyTranslator, pickDocVerifyLanguage } from '../../data/documentVerificationStrings.js';

/**
 * Load data with `loader` (stable, e.g. from useCallback) and again when `refreshKey`
 * changes. Earlier data stays visible while reloading. State is only set from the promise
 * callbacks, never synchronously in the effect.
 */
export function useAsyncData(loader, refreshKey = 0) {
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
  return { data: loader ? state.data : null, error: current ? state.error : null, loading: Boolean(loader) && !current };
}

/** The app language when the page runs inside LanguageProvider, otherwise a local choice. */
export function useDocVerifyLanguage() {
  const languageContext = useContext(LanguageContext);
  const [localLanguage, setLocalLanguage] = useState('en');
  const language = pickDocVerifyLanguage(languageContext ? languageContext.language : localLanguage);
  const t = useMemo(() => createDocVerifyTranslator(language), [language]);
  const setLanguage = (code) => {
    if (languageContext && typeof languageContext.setLanguage === 'function') languageContext.setLanguage(code);
    else setLocalLanguage(code);
  };
  return { language, t, setLanguage };
}

/* Shared inline styles: 44 px touch targets, fields that fill narrow screens, wrapping fingerprints. */
export const touch = { minHeight: '44px' };
export const fieldStyle = { display: 'block', width: '100%', boxSizing: 'border-box', padding: '0.55rem', minHeight: '44px', margin: '0.25rem 0 0.9rem' };
export const labelStyle = { display: 'block', fontWeight: 600 };
export const hashStyle = { fontFamily: 'monospace', overflowWrap: 'anywhere', wordBreak: 'break-all' };

/** Milliseconds since epoch as "YYYY-MM-DD" (UTC): deterministic, no locale surprises. */
export const dayUtc = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '');
export const minuteUtc = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '');
export const shortHash = (h, n = 12) => (typeof h === 'string' ? h.slice(0, n) : '');

/** Plain-language message for a failed client call. */
export function errorText(t, result) {
  const code = result && typeof result.code === 'string' ? result.code : 'request_failed';
  const fields = result && Array.isArray(result.errors) && result.errors.length ? result.errors.join(', ') : '-';
  const text = t(`error.${code}`, { fields });
  return text === `error.${code}` ? t('error.request_failed') : text;
}
