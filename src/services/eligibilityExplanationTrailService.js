/**
 * Eligibility explanation trail (#1912).
 *
 * Keeps, on this device only, a record of which rule set version and which answers informed
 * each scheme result from the eligibility wizard. A record never holds a name, exact age,
 * exact income or social category (see TRAIL_INPUTS), and it can be exported or deleted.
 */
import { ELIGIBILITY_RULE_VERSIONS, TRAIL_INPUTS } from '../data/eligibilityRuleVersions.js';
import { services as CATALOGUE } from '../data/services.js';
import { CRITERION_STATES } from './eligibilityCriteria.js';

export const TRAIL_STORAGE_KEY = 'civicbridge_eligibility_explanation_trail_v1';
export const MAX_RECORDS_PER_APPLICANT = 20;
export const RETENTION_DAYS = 180;

const SCHEMA = 1;
const STATUSES = ['eligible', 'conditional', 'ineligible', 'unknown'];
const APPLICANT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SCHEME_ID = /^[a-z0-9-]{1,64}$/;
const CHOICE = /^[a-z-]{1,32}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const safeStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : '');

/** First verified https source the service catalogue lists for a scheme, or null. */
export function sourceFor(catalogueId, catalogue = CATALOGUE) {
  if (!catalogueId) return null;
  const entry = catalogue.find((service) => service.id === catalogueId);
  const source = entry?.officialSources?.find((item) => item.verified && /^https:\/\//.test(item.url || ''));
  return source ? { name: text(source.name), url: source.url, lastVerified: text(entry.lastVerified) || null } : null;
}

function pickInputs(keys, profile) {
  return keys
    .filter((key) => TRAIL_INPUTS[key])
    .map((key) => {
      const raw = profile?.[key];
      const answered = raw !== '' && raw !== null && raw !== undefined;
      const input = { key, answered };
      if (answered && TRAIL_INPUTS[key].keep === 'value') {
        if (typeof raw === 'boolean') input.value = raw;
        else if (typeof raw === 'string' && CHOICE.test(raw)) input.value = raw;
      }
      return input;
    });
}

/**
 * Turn wizard results into a minimal record. Fails closed: if any result cannot be read,
 * nothing is built, so a record never silently leaves a scheme out.
 */
export function buildExplanationRecord({
  evaluations,
  profile,
  applicantId,
  now = new Date(),
  versions = ELIGIBILITY_RULE_VERSIONS,
  catalogue = CATALOGUE,
} = {}) {
  if (typeof applicantId !== 'string' || !APPLICANT_ID.test(applicantId)) {
    return { ok: false, error: 'Choose an applicant before keeping a record.' };
  }
  if (!Array.isArray(evaluations) || evaluations.length === 0 || evaluations.length > 50) {
    return { ok: false, error: 'Run the checker first. There are no results to record.' };
  }
  if (evaluations.some((item) => !item || !SCHEME_ID.test(item.schemeId || ''))) {
    return { ok: false, error: 'One of the results could not be read, so no record was kept.' };
  }

  const results = evaluations.map((item) => {
    const rules = versions[item.schemeId];
    return {
      schemeId: item.schemeId,
      schemeName: text(item.schemeName) || item.schemeId,
      status: STATUSES.includes(item.status) ? item.status : 'unknown',
      ruleVersion: rules?.current ?? null,
      source: sourceFor(rules?.catalogueId, catalogue),
      criteria: (Array.isArray(item.criteria) ? item.criteria : []).slice(0, 20).map((criterion) => ({
        id: text(criterion?.id),
        label: text(criterion?.label) || 'Unnamed requirement',
        state: CRITERION_STATES.includes(criterion?.state) ? criterion.state : 'unknown',
      })),
      inputs: pickInputs(rules?.inputs ?? [], profile),
    };
  });

  return {
    ok: true,
    record: {
      id: `trail-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      schema: SCHEMA,
      applicantId,
      recordedAt: now.toISOString(),
      results,
    },
  };
}

function isValidRecord(record) {
  return (
    Boolean(record) &&
    record.schema === SCHEMA &&
    typeof record.id === 'string' &&
    APPLICANT_ID.test(record.applicantId || '') &&
    !Number.isNaN(Date.parse(record.recordedAt)) &&
    Array.isArray(record.results) &&
    record.results.length > 0 &&
    record.results.every(
      (result) =>
        SCHEME_ID.test(result?.schemeId || '') &&
        STATUSES.includes(result.status) &&
        Array.isArray(result.criteria) &&
        Array.isArray(result.inputs)
    )
  );
}

function writeAll(storage, records) {
  if (!storage) return false;
  try {
    storage.setItem(TRAIL_STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

// Expired and malformed records are removed from storage as soon as they are read.
// Unreadable storage counts as empty; the next save writes a clean list over it.
function readAll(storage, now) {
  if (!storage) return [];
  let parsed;
  try {
    parsed = JSON.parse(storage.getItem(TRAIL_STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const oldest = now.getTime() - RETENTION_DAYS * DAY_MS;
  const usable = parsed.filter((record) => isValidRecord(record) && Date.parse(record.recordedAt) >= oldest);
  if (usable.length < parsed.length) writeAll(storage, usable);
  return usable;
}

const NOT_STORED = 'This browser is not letting the app store data, so nothing was changed.';

export function saveExplanationRecord(record, { storage = safeStorage(), now = new Date() } = {}) {
  if (!isValidRecord(record)) return { ok: false, error: 'This record is incomplete and was not kept.' };
  const all = readAll(storage, now).filter((item) => item.id !== record.id);
  const mine = [record, ...all.filter((item) => item.applicantId === record.applicantId)];
  const kept = mine.slice(0, MAX_RECORDS_PER_APPLICANT);
  const others = all.filter((item) => item.applicantId !== record.applicantId);
  if (!writeAll(storage, [...kept, ...others])) return { ok: false, error: NOT_STORED };
  return { ok: true, record, dropped: mine.length - kept.length };
}

export function listExplanationRecords(applicantId, { storage = safeStorage(), now = new Date() } = {}) {
  if (!APPLICANT_ID.test(applicantId || '')) return [];
  return readAll(storage, now)
    .filter((record) => record.applicantId === applicantId)
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
}

/** Deletes one record, and only when it belongs to the applicant asking. */
export function deleteExplanationRecord(id, applicantId, { storage = safeStorage(), now = new Date() } = {}) {
  const all = readAll(storage, now);
  const target = all.find((record) => record.id === id);
  if (!target) return { ok: false, error: 'That record no longer exists.' };
  if (target.applicantId !== applicantId) return { ok: false, error: 'That record belongs to another applicant.' };
  if (!writeAll(storage, all.filter((record) => record.id !== id))) return { ok: false, error: NOT_STORED };
  return { ok: true };
}

export function clearExplanationRecords(applicantId, { storage = safeStorage(), now = new Date() } = {}) {
  if (!APPLICANT_ID.test(applicantId || '')) return { ok: false, error: 'Choose an applicant first.' };
  const all = readAll(storage, now);
  const rest = all.filter((record) => record.applicantId !== applicantId);
  if (!writeAll(storage, rest)) return { ok: false, error: NOT_STORED };
  return { ok: true, removed: all.length - rest.length };
}

export function exportExplanationRecords(applicantId, { storage = safeStorage(), now = new Date() } = {}) {
  return JSON.stringify(
    {
      format: 'civic-help-setu/eligibility-explanation-trail',
      schema: SCHEMA,
      exportedAt: now.toISOString(),
      note: 'Guidance records from the eligibility checker. Not an official eligibility decision.',
      records: listExplanationRecords(applicantId, { storage, now }),
    },
    null,
    2
  );
}

/**
 * What a stored result means today: whether its rule set has changed since, what is
 * missing, and what an office still has to confirm.
 */
export function describeResult(result, versions = ELIGIBILITY_RULE_VERSIONS) {
  const rules = versions[result.schemeId];
  let ruleState = 'unversioned';
  let changesSince = [];
  if (rules && result.ruleVersion) {
    ruleState = rules.current === result.ruleVersion ? 'current' : 'updated';
    const at = rules.history.findIndex((entry) => entry.version === result.ruleVersion);
    changesSince = ruleState === 'updated' ? rules.history.slice(at + 1) : [];
  }
  const labels = (state) => result.criteria.filter((c) => c.state === state).map((c) => c.label);
  const unknown = labels('unknown');
  const confirm = labels('confirm');
  const blankInputs = result.inputs.filter((input) => !input.answered).map((input) => inputLabel(input.key));
  return {
    ruleState,
    currentVersion: rules?.current ?? null,
    changesSince,
    unknown,
    confirm,
    blankInputs,
    needsReview: result.status === 'unknown' || unknown.length > 0 || confirm.length > 0 || ruleState !== 'current',
  };
}

export const inputLabel = (key) => TRAIL_INPUTS[key]?.label || key;

export function formatInput(input) {
  if (!input.answered) return 'Not answered';
  if (typeof input.value === 'boolean') return input.value ? 'Yes' : 'No';
  if (typeof input.value === 'string') {
    const words = input.value.replace(/-/g, ' ');
    return words[0].toUpperCase() + words.slice(1);
  }
  return 'Answered (value not stored)';
}
