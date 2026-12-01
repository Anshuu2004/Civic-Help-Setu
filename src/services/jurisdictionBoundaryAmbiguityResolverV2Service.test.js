import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './jurisdictionBoundaryAmbiguityResolverV2Service';

describe('Jurisdiction boundary ambiguity resolver (#1855)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1855);
    expect(res.valid).toBe(true);
  });
});
