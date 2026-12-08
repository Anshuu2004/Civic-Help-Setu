import { describe, it, expect } from 'vitest';
import {
  MAX_COMPARED_JURISDICTIONS,
  NO_ELIGIBILITY_DISCLAIMER,
  UNKNOWN_FIELD_LABEL,
  buildJurisdictionComparison
} from './jurisdictionRequirementComparisonService.js';

describe('jurisdictionRequirementComparisonService (#1960)', () => {
  const sampleRecords = [
    {
      id: 'birth-tn',
      name: 'Birth Certificate (Tamil Nadu)',
      category: 'Certificates',
      jurisdiction: { level: 'state', states: ['Tamil Nadu'] },
      fees: 'Free within 21 days',
      processingTime: '30 days',
      documents: ['Hospital birth record', 'Address proof'],
      officialSources: [{ name: 'CRSTN', url: 'https://www.crstn.org/birth_death_tn/crs', lastVerified: '2026-11-05' }]
    },
    {
      id: 'birth-up',
      name: 'Birth Certificate (Uttar Pradesh)',
      category: 'Certificates',
      jurisdiction: { level: 'state', states: ['Uttar Pradesh'], districts: ['Lucknow'] },
      // Missing fees, processingTime, documents, and officialSources -> marked unknown
    },
    {
      id: 'birth-archived',
      name: 'Old Birth Guide',
      archived: true
    }
  ];

  it('compares verified service records across jurisdictions and marks unknown fields instead of assuming equality', () => {
    const res = buildJurisdictionComparison(sampleRecords, ['birth-tn', 'birth-up', 'birth-archived']);
    expect(res.ok).toBe(true);
    expect(res.disclaimer).toBe(NO_ELIGIBILITY_DISCLAIMER);
    expect(res.columns).toHaveLength(2);

    const [tn, up] = res.columns;
    expect(tn.jurisdictionLabel).toBe('Tamil Nadu (state)');
    expect(tn.feesKnown).toBe(true);
    expect(tn.latestSourceDate).toBe('2026-11-05');

    expect(up.jurisdictionLabel).toBe('Uttar Pradesh · Lucknow (state)');
    expect(up.fees).toBe(UNKNOWN_FIELD_LABEL);
    expect(up.feesKnown).toBe(false);
    expect(up.processingTime).toBe(UNKNOWN_FIELD_LABEL);
    expect(up.sourceDateKnown).toBe(false);

    expect(res.documentMatrix.withoutList.map((s) => s.id)).toEqual(['birth-up']);
  });

  it('handles invalid inputs, empty selections, and caps at MAX_COMPARED_JURISDICTIONS', () => {
    expect(buildJurisdictionComparison(null).ok).toBe(false);
    expect(buildJurisdictionComparison([], []).ok).toBe(false);
    expect(buildJurisdictionComparison(sampleRecords, ['missing-id']).ok).toBe(false);

    const many = Array.from({ length: MAX_COMPARED_JURISDICTIONS + 3 }, (_, i) => ({
      id: `svc-${i}`,
      name: `Service ${i}`
    }));
    const capped = buildJurisdictionComparison(many);
    expect(capped.ok).toBe(true);
    expect(capped.columns).toHaveLength(MAX_COMPARED_JURISDICTIONS);
    expect(capped.truncated).toBe(true);
  });
});
