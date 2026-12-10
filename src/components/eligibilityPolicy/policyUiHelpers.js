/**
 * Shared helpers for the eligibility rules pages (#2754).
 */
import { useEffect, useState } from 'react';
import { policyLocaleFor } from '../../data/eligibilityPolicyStrings.js';

/**
 * Load data with `loader` (a stable function, for example from useCallback) and load
 * again when `refreshKey` changes. Earlier data stays visible while reloading.
 */
export function usePolicyData(loader, refreshKey = 0) {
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

/** Field-level problems from a client error (only when the API sent details). */
export function detailList(error) {
  return (error?.details || []).filter((d) => d && typeof d === 'object').slice(0, 30);
}

export function formatDate(value, language) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString(policyLocaleFor(language), { dateStyle: 'medium', timeZone: 'UTC' });
}

export function formatDateTime(value, language) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString(policyLocaleFor(language), { dateStyle: 'medium', timeStyle: 'short' });
}

/** A client request id for safe retries of the same submission. */
export function newRequestId() {
  const uuid = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function' ? globalThis.crypto.randomUUID() : '';
  const base = uuid ? uuid.replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `req_${base}`.slice(0, 64);
}

/** Scheme title in the page language, from a published-policy list entry. */
export function policyTitle(entry, language) {
  if (!entry) return '';
  return (entry.titles && entry.titles[language]) || entry.title || entry.service;
}

/** "you" or "another person" for a pseudonymous reference. */
export function whoLabel(t, ref, myRef) {
  if (!ref) return '';
  return myRef && ref === myRef ? t('who.you') : t('who.other');
}

/** Form values -> API answers. Unknown answers are left out. */
export function answersFromValues(questions, values) {
  const out = {};
  for (const [field, q] of Object.entries(questions || {})) {
    const v = values[field];
    if (v === undefined || v === '' || v === 'unknown') continue;
    if (q.kind === 'number') {
      const n = Number(v);
      if (Number.isFinite(n)) out[field] = n;
    } else if (q.kind === 'boolean') {
      if (v === 'true' || v === 'false') out[field] = v === 'true';
    } else {
      out[field] = v;
    }
  }
  return out;
}

/** Stored answers -> form values (for corrections). */
export function valuesFromAnswers(questions, answers = {}) {
  const out = {};
  for (const [field, q] of Object.entries(questions || {})) {
    const a = answers[field];
    if (a === undefined || a === null) out[field] = q.kind === 'number' ? '' : 'unknown';
    else out[field] = q.kind === 'boolean' ? String(Boolean(a)) : String(a);
  }
  return out;
}

/** One shape for a quick check result and for the latest evaluation of a stored request. */
export function normaliseResult({ check, caseLatest, caseTree }) {
  if (check) {
    const ev = check.evaluation || {};
    return {
      outcome: ev.outcome,
      ruleVersion: ev.ruleVersion,
      effectiveFrom: ev.effectiveFrom,
      asOf: ev.asOf,
      missingFields: ev.missingFields || [],
      missingEvidence: ev.missingEvidence || [],
      invalidFields: ev.invalidFields || [],
      documents: check.documents || [],
      missingDocuments: check.missingDocuments || [],
      tree: check.tree,
      appliesToState: check.appliesToState,
    };
  }
  if (caseLatest) {
    return {
      outcome: caseLatest.outcome,
      ruleVersion: caseLatest.ruleVersion,
      effectiveFrom: caseLatest.effectiveFrom,
      asOf: caseLatest.asOf,
      missingFields: caseLatest.missingFields || [],
      missingEvidence: caseLatest.missingEvidence || [],
      invalidFields: caseLatest.invalidFields || [],
      documents: caseLatest.documents || [],
      missingDocuments: caseLatest.missingDocuments || [],
      tree: caseTree,
      appliesToState: null,
    };
  }
  return null;
}
