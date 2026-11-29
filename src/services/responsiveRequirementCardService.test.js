import { describe, it, expect, beforeEach } from 'vitest';
import { ResponsiveRequirementCardService } from './responsiveRequirementCardService';

describe('ResponsiveRequirementCardService', () => {
  let service;

  beforeEach(() => {
    service = new ResponsiveRequirementCardService();
  });

  const mockTable = {
    headers: ['Proof Requirement', 'Mandatory', 'Accepted Documents', 'Official Source'],
    defaultSource: 'https://uidai.gov.in',
    rows: [
      {
        id: 'REQ-POI',
        requirement: 'Proof of Identity (PoI)',
        mandatory: true,
        acceptedOptions: ['Passport', 'PAN Card', 'Ration Card with Photo'],
        officialSource: 'https://uidai.gov.in/poi',
        lastVerified: '2026-10-01'
      },
      {
        id: 'REQ-POA',
        requirement: 'Proof of Address (PoA)',
        mandatory: true,
        acceptedOptions: ['Electricity Bill', 'Water Bill', 'Domicile Certificate'],
        lastVerified: '2026-10-01'
      },
      {
        id: 'REQ-POR',
        requirement: 'Proof of Relationship (PoR)',
        mandatory: false,
        acceptedOptions: ['PDS Card', 'Birth Certificate'],
        notes: 'Only required for family head linkages.'
      }
    ]
  };

  it('transforms complex table data into accessible responsive cards with badges', () => {
    const res = service.transformTableToCards(mockTable);
    expect(res.success).toBe(true);
    expect(res.totalRequirements).toBe(3);
    expect(res.mandatoryCount).toBe(2);

    const poiCard = res.cards[0];
    expect(poiCard.badgeType).toBe('REQUIRED');
    expect(poiCard.acceptedOptions.length).toBe(3);
    expect(poiCard.officialSource).toBe('https://uidai.gov.in/poi');
  });

  it('filters cards by search query and mandatory flag', () => {
    const transformed = service.transformTableToCards(mockTable).cards;

    const addressSearch = service.filterCards(transformed, 'Electricity');
    expect(addressSearch.length).toBe(1);
    expect(addressSearch[0].cardId).toBe('REQ-POA');

    const mandatoryOnly = service.filterCards(transformed, '', true);
    expect(mandatoryOnly.length).toBe(2);
    expect(mandatoryOnly.every(c => c.mandatory)).toBe(true);
  });
});
