import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './publicWorksMilestoneEvidenceV2Service';

describe('Public works project milestone evidence tracker (#1850)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1850);
    expect(res.valid).toBe(true);
  });
});
