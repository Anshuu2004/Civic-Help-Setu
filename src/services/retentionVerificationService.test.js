import { describe, it, expect } from 'vitest';
import { LOG_KEY, classStatus, importRuns, loadLog, requestRetry, saveLog } from './retentionVerificationService.js';

const NOW = '2026-11-30T12:00:00Z';
const run = (patch = {}) => ({
  id: 'run-1',
  classId: 'drafts',
  finishedAt: '2026-11-30T01:00:00Z',
  deleted: 4,
  failed: 1,
  ...patch,
});
const blank = { runs: [], retries: [], audit: [] };
const load = (runs, state = blank) => importRuns(state, JSON.stringify(runs), 'operator', NOW);
const drafts = (state, now = NOW) => classStatus(state, now)[0];

describe('retentionVerificationService', () => {
  it('reports never, failing, resolved and overdue', () => {
    expect(drafts(blank).status).toBe('never reported');
    const first = load([run()]).state;
    expect(drafts(first)).toMatchObject({ status: 'failures to resolve', failedRuns: 1, deleted: 4 });
    const second = load([run({ id: 'run-2', failed: 0, deleted: 1, retryOf: 'run-1' })], first).state;
    expect(drafts(second)).toMatchObject({ status: 'on schedule', successfulRuns: 1, unresolved: [] });
    expect(drafts(second, '2026-12-02T02:00:00Z').status).toBe('overdue');
  });

  it('rejects personal data, bad values, duplicates and unknown retries as a whole batch', () => {
    const bad = [
      [run({ email: 'a@b.c' })],
      [run({ id: 'asha' })],
      [run({ classId: 'x' })],
      [run({ deleted: -1 })],
      [run({ finishedAt: '2027-01-01T00:00:00Z' })],
      [run(), run()],
      [run({ retryOf: 'run-9' })],
      [],
    ];
    for (const batch of bad) {
      const result = load(batch);
      expect(result.ok).toBe(false);
      expect(result.state.runs).toEqual([]);
      expect(result.state.audit).toHaveLength(1);
    }
    expect(importRuns(blank, 'not json', 'operator', NOW).ok).toBe(false);
    expect(JSON.stringify(load([run({ email: 'a@b.c' })]).state)).not.toContain('a@b.c');
  });

  it('limits import and retry to operators and audits retries once', () => {
    expect(importRuns(blank, '[]', 'viewer', NOW).ok).toBe(false);
    const state = load([run()]).state;
    expect(requestRetry(state, 'run-1', 'viewer', NOW).ok).toBe(false);
    const asked = requestRetry(state, 'run-1', 'operator', NOW);
    expect(asked.state.audit.at(-1)).toMatchObject({ action: 'retry requested', detail: 'run-1' });
    expect(requestRetry(asked.state, 'run-1', 'operator', NOW).ok).toBe(false);
    expect(requestRetry(state, 'run-2', 'operator', NOW).ok).toBe(false);
  });

  it('does not overwrite an unreadable log', () => {
    const data = { [LOG_KEY]: '{bad' };
    const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
    expect(loadLog(storage).ok).toBe(false);
    expect(saveLog(blank, storage).ok).toBe(false);
    expect(data[LOG_KEY]).toBe('{bad');
  });
});
