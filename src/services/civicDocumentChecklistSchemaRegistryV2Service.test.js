import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicDocumentChecklistSchemaRegistryV2Service';

describe('Civic document checklist schema registry (#1852)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1852);
    expect(res.valid).toBe(true);
  });
});
