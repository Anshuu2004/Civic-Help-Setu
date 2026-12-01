import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './offlineApplicationPrepWorkspaceV2Service';

describe('Offline-first application preparation workspace (#1853)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1853);
    expect(res.valid).toBe(true);
  });
});
