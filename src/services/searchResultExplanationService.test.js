import { describe, it, expect } from 'vitest';
import {
  searchWithExplanations,
  updateExplanationDisplayPolicy,
  getExplanationAuditLog,
  hasForbiddenPII,
} from './searchResultExplanationService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const SAMPLE_SERVICES = [
  {
    id: 'birth-certificate',
    name: 'Birth Certificate',
    category: 'Certificates',
    department: 'Chief Registrar of Births and Deaths',
    jurisdiction: { level: 'state', states: ['Tamil Nadu'] },
    officialUrl: 'https://crstn.org/',
    lastVerifiedAt: '2026-02-01',
  },
  {
    id: 'driving-license',
    name: 'Driving License',
    category: 'Transport',
    department: 'RTO / Parivahan',
    jurisdiction: { level: 'central', states: [] },
  },
];

describe('searchResultExplanationService', () => {
  it('explains title, synonym/transliteration, and jurisdiction matches transparently', () => {
    const storage = makeMemoryStorage();

    // Transliteration query "janm" -> matches Birth Certificate
    const res1 = searchWithExplanations({
      query: 'janm',
      stateFilter: 'Tamil Nadu',
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(res1.ok).toBe(true);
    expect(res1.originalQuery).toBe('janm');
    expect(res1.queryProvenance).toBe('citizen_entered');
    expect(res1.results[0].serviceId).toBe('birth-certificate');
    expect(res1.results[0].factors.some((f) => f.factor === 'synonym_or_transliteration')).toBe(true);
    expect(res1.results[0].factors.some((f) => f.factor === 'jurisdiction_match')).toBe(true);

    // Synonym query "dl" -> matches Driving License
    const res2 = searchWithExplanations({
      query: 'dl',
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(res2.ok).toBe(true);
    expect(res2.results[0].serviceId).toBe('driving-license');
    expect(res2.results[0].verificationStatus).toBe('UNVERIFIED');
  });

  it('enforces admin authorization on display policy updates and rejects PII or empty queries', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const empty = searchWithExplanations({ query: '   ', servicesOverride: SAMPLE_SERVICES, storage });
    expect(empty.ok).toBe(false);
    expect(empty.code).toBe(400);

    const citizenPolicy = updateExplanationDisplayPolicy({
      actorId: 'citizen-1',
      role: 'citizen',
      showFactorWeights: false,
      storage,
    });
    expect(citizenPolicy.ok).toBe(false);
    expect(citizenPolicy.code).toBe(403);

    const adminPolicy = updateExplanationDisplayPolicy({
      actorId: 'admin-1',
      role: 'admin',
      showFactorWeights: false,
      maxFactors: 2,
      storage,
    });
    expect(adminPolicy.ok).toBe(true);

    const audit = getExplanationAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});
