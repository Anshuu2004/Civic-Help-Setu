import { describe, it, expect } from 'vitest';
import { buildProvenanceNode } from './civicInformationProvenanceGraphService';

describe('Civic Information Provenance Graph (#1873)', () => {
  it('builds a traceable provenance node for HTTPS official sources', () => {
    const node = buildProvenanceNode('claim-ration-fee', 'https://nfsa.gov.in', '2026-03-15');
    expect(node.traceable).toBe(true);
    expect(node.claimId).toBe('claim-ration-fee');
  });
});
