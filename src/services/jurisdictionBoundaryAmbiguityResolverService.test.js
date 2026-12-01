import { describe, it, expect } from 'vitest';
import { resolveJurisdictionAmbiguity } from './jurisdictionBoundaryAmbiguityResolverService';

describe('Jurisdiction Boundary Ambiguity Resolver (#1874)', () => {
  it('flags ambiguous boundary when multiple authorities match a PIN prefix', () => {
    const res = resolveJurisdictionAmbiguity('110058', [
      { authorityName: 'MCD West', pinPrefixes: ['1100'] },
      { authorityName: 'DDA Zone', pinPrefixes: ['11005'] },
    ]);
    expect(res.ambiguous).toBe(true);
    expect(res.candidateAuthorities).toEqual(['MCD West', 'DDA Zone']);
  });
});
