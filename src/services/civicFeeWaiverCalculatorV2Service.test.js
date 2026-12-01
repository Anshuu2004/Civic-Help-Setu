import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicFeeWaiverCalculatorV2Service';

describe('Civic fee and waiver transparency calculator (#1860)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1860);
    expect(res.valid).toBe(true);
  });
});
