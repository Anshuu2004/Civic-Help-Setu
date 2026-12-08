import { describe, it, expect } from 'vitest';
import {
  TRACKER_KEY,
  addFinding,
  changeStatus,
  loadFindings,
  saveFindings,
  summarize,
} from './accessibilityConformanceTrackerService.js';

const input = { criterion: '2.1.1', flow: 'Fill a form', method: 'automated', summary: 'Menu', evidence: 'axe log' };

const memory = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

describe('accessibilityConformanceTrackerService', () => {
  const { findings } = addFinding([], input, 'tester');

  it('requires role, criterion, flow, method and evidence', () => {
    expect(addFinding([], input, 'viewer').ok).toBe(false);
    expect(addFinding([], input, 'nobody').ok).toBe(false);
    for (const patch of [{ criterion: '9.9.9' }, { flow: 'x' }, { method: 'x' }, { evidence: ' ' }]) {
      expect(addFinding([], { ...input, ...patch }, 'tester').ok).toBe(false);
    }
    expect(addFinding(findings, input, 'tester').findings.map((f) => f.id)).toEqual(['a11y_1', 'a11y_2']);
  });

  it('moves open to fixed to verified, keeping history', () => {
    const fixed = changeStatus(findings, 'a11y_1', 'fix', { role: 'tester', note: 'added key handler' });
    const done = changeStatus(fixed.findings, 'a11y_1', 'verify', { role: 'verifier', note: 'tabbed through' });
    expect(done.findings[0].status).toBe('verified');
    expect(done.findings[0].history).toHaveLength(3);
    expect(changeStatus(done.findings, 'a11y_1', 'reopen', { role: 'verifier', note: 'regressed' }).ok).toBe(true);
  });

  it('blocks skipped steps, empty notes, wrong roles and automated verification', () => {
    const change = (list, action, options) => changeStatus(list, 'a11y_1', action, options).ok;
    expect(change(findings, 'verify', { role: 'verifier', note: 'x' })).toBe(false);
    expect(change(findings, 'fix', { role: 'tester', note: '' })).toBe(false);
    const fixed = changeStatus(findings, 'a11y_1', 'fix', { role: 'tester', note: 'x' }).findings;
    expect(change(fixed, 'verify', { role: 'tester', note: 'x' })).toBe(false);
    expect(change(fixed, 'verify', { role: 'verifier', note: 'x', method: 'automated' })).toBe(false);
  });

  it('counts criteria without records instead of calling them passed', () => {
    expect(summarize(findings)).toMatchObject({ open: 1, criteriaWithFindings: 1, criteriaWithoutRecords: 11 });
    expect(summarize([])).not.toHaveProperty('passed');
  });

  it('saves and reloads, leaving unreadable data alone', () => {
    const storage = memory();
    saveFindings(findings, storage);
    expect(loadFindings(storage).findings).toHaveLength(1);
    const broken = memory({ [TRACKER_KEY]: '[{"id":1}]' });
    expect(saveFindings([], broken).ok).toBe(false);
    expect(broken.data[TRACKER_KEY]).toBe('[{"id":1}]');
  });
});
