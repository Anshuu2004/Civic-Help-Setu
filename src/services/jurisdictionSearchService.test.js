import { describe, it, expect, beforeEach } from 'vitest';
import {
  searchServicesByJurisdiction,
  normalizeServiceJurisdiction,
  updateServiceJurisdictionOverride,
  saveUserJurisdictionPreference,
  getUserJurisdictionPreference,
  clearJurisdictionSearchForTesting,
} from './jurisdictionSearchService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-mh-1',
    name: 'Aaple Sarkar Domicile Certificate',
    department: 'Revenue',
    jurisdiction: { level: 'state', state: 'Maharashtra' },
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
    lastVerified: '2026-10-01',
  },
  {
    id: 'svc-nat-1',
    name: 'Passport Seva',
    department: 'External Affairs',
    jurisdiction: 'National',
    officialUrl: 'https://portal2.passportindia.gov.in',
  },
  {
    id: 'svc-unk-1',
    name: 'Legacy Local Form',
    department: 'Municipal',
  },
];

describe('jurisdictionSearchService', () => {
  beforeEach(() => {
    clearJurisdictionSearchForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('ranks exact state matches above national fallback and treats missing jurisdiction as unknown', () => {
    expect(normalizeServiceJurisdiction({ id: 'x' }).level).toBe('unknown');

    const res = searchServicesByJurisdiction({
      state: 'Maharashtra',
      includeNational: true,
      includeUnknown: false,
      services: SAMPLE_SERVICES,
    });
    expect(res.count).toBe(2);
    expect(res.results[0].id).toBe('svc-mh-1');
    expect(res.results[0].matchReason).toContain('Exact state match');
    expect(res.results[1].id).toBe('svc-nat-1');

    const pref = saveUserJurisdictionPreference({ state: 'Maharashtra', level: 'state' });
    expect(pref.state).toBe('Maharashtra');
    expect(getUserJurisdictionPreference().level).toBe('all');
  });

  it('rejects PII in search queries, invalid levels, and unauthorized jurisdiction overrides', () => {
    expect(() =>
      searchServicesByJurisdiction({
        query: 'citizen@example.com',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);

    expect(() =>
      searchServicesByJurisdiction({
        level: 'invalid_level',
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/Invalid jurisdiction level/i);

    expect(() =>
      updateServiceJurisdictionOverride({
        serviceId: 'svc-unk-1',
        level: 'state',
        state: 'Delhi',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    const updated = updateServiceJurisdictionOverride({
      serviceId: 'svc-unk-1',
      level: 'state',
      state: 'Delhi',
      actor: { role: 'admin' },
      services: SAMPLE_SERVICES,
    });
    expect(updated.jurisdiction.state).toBe('Delhi');
  });
});
