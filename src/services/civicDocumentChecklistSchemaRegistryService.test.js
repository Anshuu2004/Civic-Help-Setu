import { describe, it, expect } from 'vitest';
import { validateChecklistSchema } from './civicDocumentChecklistSchemaRegistryService';

describe('Civic Document Checklist Schema Registry (#1871)', () => {
  it('validates checklist schema', () => {
    expect(validateChecklistSchema({ serviceId: 's1', requiredDocs: ['ID'] }).valid).toBe(true);
    expect(validateChecklistSchema({}).valid).toBe(false);
  });
});
