export const LOG_KEY = 'civic_retention_verification_v1';
export const ROLES = { viewer: [], operator: ['import', 'retry'] };

/** What should be deleted, after how long, and how often the deletion job must report. */
export const DATA_CLASSES = [
  { id: 'drafts', title: 'Abandoned application drafts', keepDays: 30, runEveryDays: 1 },
  { id: 'uploads', title: 'Unsubmitted uploads', keepDays: 7, runEveryDays: 1 },
  { id: 'feedback', title: 'Closed feedback records', keepDays: 365, runEveryDays: 7 },
];

const RUN_FIELDS = ['id', 'classId', 'finishedAt', 'deleted', 'failed', 'retryOf'];
const isCount = (value) => Number.isInteger(value) && value >= 0;

/** Rejects any extra field, so record identifiers or names cannot slip into the log. */
export function validateRun(run, now = new Date().toISOString()) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return 'Each run must be an object.';
  const extra = Object.keys(run).filter((key) => !RUN_FIELDS.includes(key));
  if (extra.length) return `Unexpected field(s): ${extra.join(', ')}. Send counts only.`;
  if (!/^run-\d{1,12}$/.test(run.id)) return 'Run id must look like run-123.';
  if (!DATA_CLASSES.some((c) => c.id === run.classId)) return 'Unknown data class.';
  const time = Date.parse(run.finishedAt);
  if (Number.isNaN(time) || time > Date.parse(now)) return 'finishedAt must be a time that has passed.';
  if (!isCount(run.deleted) || !isCount(run.failed)) return 'Counts must be whole numbers of 0 or more.';
  if (run.retryOf !== undefined && !/^run-\d{1,12}$/.test(run.retryOf)) return 'retryOf must be a run id.';
  return null;
}

const empty = () => ({ runs: [], retries: [], audit: [] });

const event = (state, action, detail, now) => ({
  ...state,
  audit: [...state.audit, { at: now, action, detail }],
});

/** All or nothing: one bad run rejects the batch and leaves the log unchanged apart from an audit entry. */
export function importRuns(state, text, role, now = new Date().toISOString()) {
  if (!ROLES[role]?.includes('import')) return { ok: false, error: 'Your role cannot import runs.', state };
  let batch;
  try {
    batch = JSON.parse(text);
  } catch {
    batch = null;
  }
  const reject = (error) => ({ ok: false, error, state: event(state, 'import rejected', error, now) });
  if (!Array.isArray(batch) || batch.length === 0) return reject('Paste a JSON list of runs.');
  const ids = new Set(state.runs.map((run) => run.id));
  for (const run of batch) {
    const problem = validateRun(run, now);
    if (problem) return reject(problem);
    if (ids.has(run.id)) return reject(`Run ${run.id} is already recorded.`);
    if (run.retryOf && !ids.has(run.retryOf)) return reject(`Run ${run.retryOf} to retry is not recorded.`);
    ids.add(run.id);
  }
  const next = { ...state, runs: [...state.runs, ...batch] };
  return { ok: true, state: event(next, 'runs imported', `${batch.length} run(s)`, now) };
}

/** Records that a retry was asked for. The job itself runs outside this page. */
export function requestRetry(state, runId, role, now = new Date().toISOString()) {
  if (!ROLES[role]?.includes('retry')) return { ok: false, error: 'Your role cannot request a retry.', state };
  const run = state.runs.find((r) => r.id === runId);
  if (!run || run.failed === 0) return { ok: false, error: 'Only a run with failures can be retried.', state };
  if (state.retries.includes(runId)) return { ok: false, error: 'A retry is already requested.', state };
  const next = { ...state, retries: [...state.retries, runId] };
  return { ok: true, state: event(next, 'retry requested', runId, now) };
}

export function classStatus(state, now = new Date().toISOString()) {
  return DATA_CLASSES.map((dataClass) => {
    const runs = state.runs
      .filter((run) => run.classId === dataClass.id)
      .sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt));
    const last = runs[runs.length - 1] || null;
    const retried = new Set(runs.map((run) => run.retryOf).filter(Boolean));
    const unresolved = runs.filter((run) => run.failed > 0 && !retried.has(run.id));
    let status = 'on schedule';
    if (!last) status = 'never reported';
    else if ((Date.parse(now) - Date.parse(last.finishedAt)) / 86400000 > dataClass.runEveryDays) status = 'overdue';
    else if (unresolved.length) status = 'failures to resolve';
    return {
      ...dataClass,
      status,
      lastRun: last?.finishedAt || null,
      runs: runs.length,
      successfulRuns: runs.filter((run) => run.failed === 0).length,
      failedRuns: runs.filter((run) => run.failed > 0).length,
      deleted: runs.reduce((sum, run) => sum + run.deleted, 0),
      unresolved: unresolved.map((run) => ({ id: run.id, failed: run.failed })),
    };
  });
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadLog(storage = defaultStorage()) {
  if (!storage) return { ok: false, state: empty(), error: 'This browser does not allow saving.' };
  try {
    const raw = storage.getItem(LOG_KEY);
    if (!raw) return { ok: true, state: empty() };
    const state = JSON.parse(raw);
    if (!['runs', 'retries', 'audit'].every((key) => Array.isArray(state?.[key]))) throw new Error('bad data');
    return { ok: true, state };
  } catch {
    return { ok: false, state: empty(), error: 'The saved log could not be read. It has not been overwritten.' };
  }
}

export function saveLog(state, storage = defaultStorage()) {
  const current = loadLog(storage);
  if (!current.ok) return { ok: false, error: current.error };
  try {
    storage.setItem(LOG_KEY, JSON.stringify(state));
    return { ok: true };
  } catch {
    return { ok: false, error: 'The log could not be saved.' };
  }
}
