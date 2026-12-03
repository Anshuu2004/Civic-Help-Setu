import { describe, it, expect } from 'vitest';
import { getRelatedServices, isActiveServiceRecord } from './relatedServicesService.js';

describe('relatedServicesService (#1952)', () => {
  const catalog = [
    {
      id: 'birth-certificate',
      name: 'Birth Certificate',
      category: 'Certificates',
      jurisdiction: { states: ['Tamil Nadu'] },
      relatedServiceIds: [
        'birth-certificate', // self cycle -> ignored
        'death-certificate',
        'death-certificate', // duplicate -> ignored
        { id: 'nonexistent-service', label: 'Missing' }, // missing -> ignored
        'archived-service', // inactive -> ignored
        { id: 'aadhaar-update', label: 'Maintainer-curated link' }
      ]
    },
    {
      id: 'death-certificate',
      name: 'Death Certificate',
      category: 'Certificates',
      jurisdiction: { states: ['Tamil Nadu'] },
      relatedServiceIds: ['birth-certificate'] // mutual cycle
    },
    {
      id: 'aadhaar-update',
      name: 'Aadhaar Update',
      category: 'Identity',
      jurisdiction: { states: ['All India'] }
    },
    {
      id: 'income-certificate',
      name: 'Income Certificate',
      category: 'Certificates',
      jurisdiction: { states: ['Tamil Nadu'] }
    },
    {
      id: 'archived-service',
      name: 'Old Archived Guide',
      category: 'Certificates',
      archived: true
    }
  ];

  it('resolves curated and shared-category records while filtering cycles, duplicates, missing, and inactive records', () => {
    const related = getRelatedServices(catalog[0], catalog);
    expect(related.map((r) => r.service.id)).toEqual([
      'death-certificate',
      'aadhaar-update',
      'income-certificate'
    ]);
    expect(related[0].relationshipType).toBe('curated');
    expect(related[1].reasonLabel).toBe('Maintainer-curated link');
    expect(related[2].relationshipType).toBe('shared-category');
    expect(related[2].reasonLabel).toBe('Same category: Certificates');
  });

  it('handles missing data, invalid inputs, and inactive records predictably', () => {
    expect(isActiveServiceRecord({ id: 'a', name: 'A', status: 'retired' })).toBe(false);
    expect(isActiveServiceRecord({ id: 'b', name: 'B', isActive: false })).toBe(false);
    expect(isActiveServiceRecord(null)).toBe(false);
    expect(getRelatedServices(null, catalog)).toEqual([]);
    expect(getRelatedServices('invalid', catalog)).toEqual([]);
    expect(getRelatedServices(catalog[0], 'not-an-array')).toEqual([]);
    expect(getRelatedServices(catalog[0], catalog, { maxItems: -1 })).toEqual([]);
    expect(getRelatedServices(catalog[0], catalog, { maxItems: Number.NaN })).toEqual([]);
  });
});