import { describe, it, expect } from 'vitest';
import { resolveServiceDependencies } from './civicServiceDependencyResolverService';

describe('Civic Service Dependency Resolver (#1868)', () => {
  it('resolves topological order of prerequisite civic services', () => {
    const order = resolveServiceDependencies('passport', {
      passport: ['address-proof'],
      'address-proof': ['aadhaar'],
      aadhaar: [],
    });
    expect(order).toEqual(['aadhaar', 'address-proof', 'passport']);
  });
});
