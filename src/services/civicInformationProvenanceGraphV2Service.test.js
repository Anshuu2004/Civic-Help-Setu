import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicInformationProvenanceGraphV2Service';

describe('Civic information provenance graph (#1854)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1854);
    expect(res.valid).toBe(true);
  });
});
