import { describe, it, expect, beforeEach } from 'vitest';
import {
  comparisonService,
  MAX_COMPARE_LIMIT,
  analyzeUnitComparison,
  extractFieldProvenance,
  extractJurisdictionValues,
  parseFeeUnit,
  parseDurationUnit,
  NON_ELIGIBILITY_NOTICE,
} from './comparisonService';
import { services } from '../data/services';

const installStorage = () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
};

describe('comparisonService selection', () => {
  beforeEach(() => {
    installStorage();
  });

  it('caps the selection at the limit', () => {
    const ids = services.slice(0, MAX_COMPARE_LIMIT + 1).map((s) => s.id);
    ids.slice(0, MAX_COMPARE_LIMIT).forEach((id) => {
      expect(comparisonService.addService(id).success).toBe(true);
    });
    const res = comparisonService.addService(ids[MAX_COMPARE_LIMIT]);
    expect(res.success).toBe(false);
    expect(res.reason).toBe('limit_reached');
    expect(comparisonService.getComparedIds()).toHaveLength(MAX_COMPARE_LIMIT);
  });

  it('ignores duplicates and unknown ids', () => {
    const id = services[0].id;
    comparisonService.addService(id);
    expect(comparisonService.addService(id).reason).toBe('already_added');
    expect(comparisonService.addService('does-not-exist').reason).toBe('unknown_service');
    expect(comparisonService.getComparedIds()).toEqual([id]);
  });

  it('removes one item and clears all', () => {
    const [a, b] = services;
    comparisonService.addService(a.id);
    comparisonService.addService(b.id);
    expect(comparisonService.removeService(a.id)).toEqual([b.id]);
    expect(comparisonService.getComparedServices().map((s) => s.id)).toEqual([b.id]);
    comparisonService.clearAll();
    expect(comparisonService.getComparedIds()).toEqual([]);
  });

  it('survives corrupt storage', () => {
    localStorage.setItem('civic_compared_services', '{not json');
    expect(comparisonService.getComparedIds()).toEqual([]);
    localStorage.setItem('civic_compared_services', '"string"');
    expect(comparisonService.getComparedIds()).toEqual([]);
  });
});

describe('buildComparisonMatrix', () => {
  it('returns nothing for an empty selection', () => {
    expect(comparisonService.buildComparisonMatrix([])).toEqual([]);
  });

  it('uses only real fields and leaves empty arrays for missing data', () => {
    const complete = services[0];
    const incomplete = { id: 'x', name: 'Bare Service' };
    const matrix = comparisonService.buildComparisonMatrix([complete, incomplete]);
    const row = (name) => matrix.find((r) => r.attribute === name);

    expect(row('Jurisdiction').values[0]).toEqual(['Tamil Nadu']);
    expect(row('Jurisdiction').values[1]).toEqual([]);
    expect(row('Jurisdiction').hasPartialUnavailable).toBe(true);
    expect(row('Fees').values[0]).toEqual([complete.fees]);
    expect(row('Fees').values[1]).toEqual([]);
    expect(row('Required documents').values[0]).toEqual(complete.documents);
    expect(row('Required documents').values[1]).toEqual([]);
    expect(row('Official sources').values[1]).toEqual([]);
    matrix.forEach((r) => {
      expect(r.values).toHaveLength(2);
      expect(r.cells).toHaveLength(2);
    });
  });

  it('does not invent defaults for blank or malformed values', () => {
    const odd = { id: 'y', name: 'Odd', fees: '   ', eligibility: 'not-an-array', documents: ['', 'ID proof'] };
    const matrix = comparisonService.buildComparisonMatrix([odd]);
    const get = (name) => matrix.find((r) => r.attribute === name).values[0];
    expect(get('Jurisdiction')).toEqual([]);
    expect(get('Fees')).toEqual([]);
    expect(get('Eligibility')).toEqual([]);
    expect(get('Required documents')).toEqual(['ID proof']);
  });

  it('compares three similarly named services across state and district jurisdictions', () => {
    const tn = {
      id: 'birth-tn',
      name: 'Birth Certificate (Tamil Nadu)',
      jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
      fees: '₹100',
      processingTime: '30 days',
      documents: ['Hospital record'],
      officialSources: [{ name: 'CRSTN', url: 'https://www.crstn.org', verified: true, lastVerified: '2026-11-05' }],
      lastVerified: '2026-11-05',
    };
    const up = {
      id: 'birth-up',
      name: 'Birth Certificate (Lucknow)',
      jurisdiction: { level: 'district', states: ['Uttar Pradesh'], districts: ['Lucknow'], localBody: '' },
      fees: 'INR 50',
      processingTime: '15 working days',
      documents: ['Hospital record', 'Parent ID proof'],
      officialSources: [{ name: 'e-Sathi UP', url: 'https://esathi.up.gov.in', verified: true, lastVerified: '2026-11-19' }],
      lastVerified: '2026-11-19',
    };
    const ka = {
      id: 'birth-ka',
      name: 'Birth Certificate (BBMP)',
      jurisdiction: { level: 'local', states: ['Karnataka'], districts: ['Bengaluru Urban'], localBody: 'BBMP' },
      // Missing fees & documents intentionally
      officialSources: [{ name: 'e-JanMa', url: 'https://ejanma.karnataka.gov.in', verified: true, lastVerified: '2026-10-12' }],
    };

    const matrix = comparisonService.buildComparisonMatrix([tn, up, ka]);
    const jurRow = matrix.find((r) => r.key === 'jurisdiction');
    expect(jurRow.values).toEqual([['Tamil Nadu'], ['Lucknow, Uttar Pradesh'], ['BBMP, Bengaluru Urban, Karnataka']]);
    expect(jurRow.differs).toBe(true);

    const feeRow = matrix.find((r) => r.key === 'fees');
    expect(feeRow.hasPartialUnavailable).toBe(true);
    expect(feeRow.inconsistentUnits).toBe(true);
    expect(feeRow.cells[2].isUnavailable).toBe(true);

    const timeRow = matrix.find((r) => r.key === 'processingTime');
    expect(timeRow.inconsistentUnits).toBe(true);
    expect(timeRow.incompatibleBases).toBe(true);
  });

  it('extracts per-field source and last-verified date, sanitizing unsafe urls', () => {
    const record = {
      id: 'svc-prov',
      name: 'Income Certificate',
      officialSources: [{ name: 'State Portal', url: 'https://state.gov.in', verified: true, lastVerified: '2026-10-01' }],
      lastVerified: '2026-10-01',
      fieldSources: {
        fees: {
          sourceName: 'State Fee Gazette',
          url: 'javascript:alert(1)',
          lastVerified: '2026-11-12',
          verified: true,
        },
      },
    };

    const feeProv = extractFieldProvenance(record, 'fees');
    expect(feeProv.sourceName).toBe('State Fee Gazette');
    expect(feeProv.sourceUrl).toBe('');
    expect(feeProv.lastVerified).toBe('2026-11-12');
    expect(feeProv.isSourceMissing).toBe(false);
    expect(feeProv.isDateMissing).toBe(false);

    const missingProv = extractFieldProvenance({ id: 'empty', name: 'Empty' }, 'fees');
    expect(missingProv.isSourceMissing).toBe(true);
    expect(missingProv.isDateMissing).toBe(true);
  });

  it('normalizes singular state/district jurisdiction objects and rejects invalid ones', () => {
    expect(
      extractJurisdictionValues({
        jurisdiction: { level: 'district', state: 'Maharashtra', district: 'Pune' },
      })
    ).toEqual(['Pune, Maharashtra']);
    expect(extractJurisdictionValues({ jurisdiction: { level: 'unknown' } })).toEqual([]);
    expect(extractJurisdictionValues({})).toEqual([]);
  });
});

describe('inconsistent units detection', () => {
  it('detects incompatible fee cadences (annual vs one-time) and currency notations', () => {
    expect(parseFeeUnit('₹100 / year')?.cadence).toBe('per year');
    expect(parseFeeUnit('INR 100 one-time')?.cadence).toBe('one-time');

    const cadenceMismatch = analyzeUnitComparison('fees', [['₹100 / year'], ['₹100 one-time']]);
    expect(cadenceMismatch.inconsistentUnits).toBe(true);
    expect(cadenceMismatch.incompatibleBases).toBe(true);
    expect(cadenceMismatch.unitWarning).toContain('per year vs one-time');

    const notationDiff = analyzeUnitComparison('fees', [['₹100'], ['INR 100']]);
    expect(notationDiff.inconsistentUnits).toBe(true);
    expect(notationDiff.incompatibleBases).toBe(false);
    expect(notationDiff.equivalentNormalized).toBe(true);
  });

  it('detects incompatible timeline bases (working days vs calendar days vs months) and convertible units', () => {
    expect(parseDurationUnit('2 weeks')?.maxDays).toBe(14);
    expect(parseDurationUnit('15 working days')?.basis).toBe('working_days');

    const basisMismatch = analyzeUnitComparison('processingTime', [['14 working days'], ['14 days']]);
    expect(basisMismatch.inconsistentUnits).toBe(true);
    expect(basisMismatch.incompatibleBases).toBe(true);
    expect(basisMismatch.unitWarning).toContain('working days vs days');

    const convertible = analyzeUnitComparison('processingTime', [['2 weeks'], ['14 days']]);
    expect(convertible.inconsistentUnits).toBe(true);
    expect(convertible.incompatibleBases).toBe(false);
    expect(convertible.equivalentNormalized).toBe(true);

    const monthVsDays = analyzeUnitComparison('processingTime', [['1 month'], ['30 days']]);
    expect(monthVsDays.inconsistentUnits).toBe(true);
    expect(monthVsDays.incompatibleBases).toBe(true);
  });
});

describe('getDifferencesSummary', () => {
  it('returns zeroes when less than 2 services are compared', () => {
    expect(comparisonService.getDifferencesSummary([])).toEqual({
      totalRows: 0,
      differingRows: 0,
      identicalRows: 0,
      unavailableRows: 0,
      unitMismatchRows: 0,
    });
    expect(comparisonService.getDifferencesSummary([services[0]])).toEqual({
      totalRows: 0,
      differingRows: 0,
      identicalRows: 0,
      unavailableRows: 0,
      unitMismatchRows: 0,
    });
  });

  it('accurately tallies differing, identical, and unavailable attributes without declaring eligibility', () => {
    const summary = comparisonService.getDifferencesSummary([services[0], services[1]]);
    expect(summary.totalRows).toBe(11);
    expect(summary.differingRows).toBeGreaterThan(0);
    expect(summary.totalRows).toBe(summary.differingRows + summary.identicalRows);
    expect(NON_ELIGIBILITY_NOTICE.toLowerCase()).toContain('does not declare or determine eligibility');
  });
});
