import { describe, it, expect, beforeEach } from 'vitest';
import {
  tokenize,
  calculateTokenOverlap,
  calculateStringSimilarity,
  compareUrls,
  computeServiceSimilarity,
  findDuplicateCandidates,
  buildFieldComparison,
  mergeSourceAttributions,
  buildMergePreview,
  detectMissingIdentifiers,
  getReviewStates,
  setPairReviewStatus,
  clearReviewStates,
  getPairId,
  REVIEW_STATUS,
} from './duplicateServiceDetector';

describe('duplicateServiceDetector service (#397, #1953)', () => {
  beforeEach(() => {
    clearReviewStates();
  });

  describe('tokenization and similarity primitives', () => {
    it('tokenizes text while removing punctuation and stop words', () => {
      const tokens = tokenize('Pradhan Mantri Awas Yojana for the Urban Citizens and Families');
      expect(tokens).toContain('awas');
      expect(tokens).toContain('urban');
      expect(tokens).not.toContain('for');
      expect(tokens).not.toContain('the');
      expect(tokens).not.toContain('and');
    });

    it('calculates token overlap correctly', () => {
      const overlap = calculateTokenOverlap(['food', 'ration', 'security'], ['ration', 'security', 'card']);
      expect(overlap).toBeGreaterThan(0.4);
      expect(overlap).toBeLessThan(0.8);
    });

    it('calculates Levenshtein similarity for exact and partial strings', () => {
      expect(calculateStringSimilarity('Voter ID Card', 'Voter ID Card')).toBe(1.0);
      expect(calculateStringSimilarity('Birth Certificate', 'Death Certificate')).toBeGreaterThan(0.5);
      expect(calculateStringSimilarity('Passport', 'Driving Licence')).toBeLessThan(0.3);
    });

    it('compares official URLs by host and path', () => {
      expect(compareUrls('https://uidai.gov.in/aadhaar', 'https://uidai.gov.in/aadhaar')).toBe(1.0);
      expect(compareUrls('https://uidai.gov.in/update', 'https://uidai.gov.in/status')).toBe(0.7);
      expect(compareUrls('https://uidai.gov.in', 'https://parivahan.gov.in')).toBe(0.0);
    });
  });

  describe('computeServiceSimilarity', () => {
    it('detects exact and nearly identical service records with high confidence', () => {
      const recordA = {
        id: 'rec-1',
        title: 'Pradhan Mantri Awas Yojana Gramin',
        department: 'Ministry of Rural Development',
        jurisdiction: 'National',
        description: 'Financial assistance for rural housing construction.',
        officialUrl: 'https://pmayg.nic.in',
      };
      const recordB = {
        id: 'rec-2',
        title: 'Pradhan Mantri Awas Yojana - Gramin Housing',
        department: 'Ministry of Rural Development',
        jurisdiction: 'National',
        description: 'Financial grant for rural homeless citizens to build houses.',
        officialUrl: 'https://pmayg.nic.in/portal',
      };

      const result = computeServiceSimilarity(recordA, recordB);
      expect(result.score).toBeGreaterThanOrEqual(0.75);
      expect(result.confidenceLevel).toBe('HIGH');
      expect(result.matchedFields).toContain('title');
      expect(result.matchedFields).toContain('department');
      expect(result.matchedFields).toContain('jurisdiction');
      expect(result.matchedFields).toContain('officialUrl');
      expect(result.reasons.length).toBeGreaterThan(2);
    });

    it('identifies partial near-duplicates and maps differing fields', () => {
      const nationalScheme = {
        id: 'scheme-nat',
        title: 'Ration Card Subsidy Distribution',
        department: 'Department of Food and Public Distribution',
        jurisdiction: 'National',
        description: 'National food grain entitlement distribution.',
        officialUrl: 'https://nfsa.gov.in',
      };
      const stateScheme = {
        id: 'scheme-state',
        title: 'Ration Card Distribution Karnataka',
        department: 'Food Civil Supplies and Consumer Affairs',
        jurisdiction: 'Karnataka',
        description: 'Karnataka state fair price shop ration quota.',
        officialUrl: 'https://ahara.kar.nic.in',
      };

      const result = computeServiceSimilarity(nationalScheme, stateScheme);
      expect(result.matchedFields).toContain('title');
      expect(result.differingFields).toContain('jurisdiction');
      expect(result.differingFields).toContain('officialUrl');
      expect(result.reasons.some((r) => r.includes('Differing jurisdictions'))).toBe(true);
    });

    it('returns low score and distinct categorization for completely different services', () => {
      const passport = {
        id: 'srv-passport',
        title: 'Passport Seva Online Issuance',
        department: 'Ministry of External Affairs',
        jurisdiction: 'National',
        description: 'Apply for fresh or renewal Indian passport book.',
        officialUrl: 'https://passportindia.gov.in',
      };
      const electricity = {
        id: 'srv-power',
        title: 'Agricultural Electricity Tariff Subsidy',
        department: 'Energy Department',
        jurisdiction: 'Punjab',
        description: 'Free power for tube well connections for registered farmers.',
        officialUrl: 'https://pspcl.in',
      };

      const result = computeServiceSimilarity(passport, electricity);
      expect(result.score).toBeLessThan(0.40);
      expect(result.confidenceLevel).toBe('LOW');
      expect(result.matchedFields.length).toBe(0);
    });

    it('flags candidates sharing stable identifiers even when wording varies', () => {
      const a = {
        id: 'birth-cert-tn',
        serviceCode: 'REG-BIRTH-01',
        name: 'Birth Certificate Registration',
        department: 'Civil Registration',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
        shortDescription: 'Register a newborn birth with the local Registrar.',
        officialSources: [{ name: 'CRSTN', url: 'https://www.crstn.org/birth_death_tn/crs', verified: true }],
      };
      const b = {
        id: 'tn-birth-extract',
        serviceCode: 'REG-BIRTH-01',
        name: 'Download Municipal Birth Extract',
        department: 'Town Panchayats',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
        shortDescription: 'Obtain certified digital copy from TN portal.',
        officialSources: [{ name: 'CRSTN Portal', url: 'https://crstn.org/birth_death_tn/crs/', verified: false }],
      };

      const result = computeServiceSimilarity(a, b);
      expect(result.score).toBeGreaterThanOrEqual(0.9);
      expect(result.confidenceLevel).toBe('HIGH');
      expect(result.matchedIdentifiers).toContain('serviceCode');
      expect(result.matchedFields).toContain('stableIdentifier');
      expect(result.matchedFields).toContain('officialUrl');
    });
  });

  describe('false positives and missing identifiers (#1953)', () => {
    it('prevents false positives for same-named services across distinct state jurisdictions and portals', () => {
      const tnBirth = {
        id: 'birth-tn',
        name: 'Birth Certificate',
        department: 'Chief Registrar of Births and Deaths',
        jurisdiction: { level: 'state', states: ['Tamil Nadu'], districts: [], localBody: '' },
        shortDescription: 'Register a birth in Tamil Nadu through CRSTN.',
        officialSources: [{ name: 'CRSTN', url: 'https://www.crstn.org/birth_death_tn/crs', verified: true }],
      };
      const mhBirth = {
        id: 'birth-mh',
        name: 'Birth Certificate',
        department: 'Chief Registrar of Births and Deaths',
        jurisdiction: { level: 'state', states: ['Maharashtra'], districts: [], localBody: '' },
        shortDescription: 'Apply for birth certificate in Maharashtra through Aaple Sarkar.',
        officialSources: [{ name: 'Aaple Sarkar', url: 'https://aaplesarkar.mahaonline.gov.in/birth', verified: true }],
      };

      const similarity = computeServiceSimilarity(tnBirth, mhBirth);
      expect(similarity.score).toBeLessThan(0.60);
      expect(similarity.differingFields).toContain('jurisdiction');
      expect(similarity.differingFields).toContain('officialUrl');
      expect(findDuplicateCandidates([tnBirth, mhBirth])).toHaveLength(0);
    });

    it('prevents false positives for distinct services sharing generic words, department, and portal domain', () => {
      const birth = {
        id: 'birth-cert',
        name: 'Birth Certificate',
        department: 'Municipal Revenue & Civil Registry',
        jurisdiction: { level: 'state', states: ['Delhi'], districts: [], localBody: '' },
        shortDescription: 'Register a birth event and download certificate.',
        officialUrl: 'https://edistrict.delhigovt.nic.in/birth',
      };
      const death = {
        id: 'death-cert',
        name: 'Death Certificate',
        department: 'Municipal Revenue & Civil Registry',
        jurisdiction: { level: 'state', states: ['Delhi'], districts: [], localBody: '' },
        shortDescription: 'Report a death event and request certified extract.',
        officialUrl: 'https://edistrict.delhigovt.nic.in/death',
      };

      const similarity = computeServiceSimilarity(birth, death);
      expect(similarity.score).toBeLessThan(0.60);
      expect(similarity.confidenceLevel).toBe('LOW');
      expect(findDuplicateCandidates([birth, death])).toHaveLength(0);
    });

    it('does not skip or falsely merge records with missing identifiers', () => {
      const missingA = {
        name: 'Senior Citizen Identity Card',
        department: 'Social Welfare',
        jurisdiction: 'Delhi',
        shortDescription: 'Concession and identity card for residents aged 60+.',
        officialUrl: 'https://socialwelfare.delhi.gov.in/senior-card',
      };
      const missingB = {
        name: 'Senior Citizen Identity Card Online',
        department: 'Social Welfare',
        jurisdiction: 'Delhi',
        shortDescription: 'Apply for senior citizen identity and concession card.',
        officialUrl: 'https://socialwelfare.delhi.gov.in/senior-card',
      };
      const missingUnrelated = {
        name: 'Electricity Meter Replacement',
        department: 'Power Distribution',
        jurisdiction: 'Delhi',
        shortDescription: 'Request replacement of faulty residential electricity meter.',
      };

      expect(detectMissingIdentifiers(missingA)).toContain('id');
      expect(detectMissingIdentifiers(missingUnrelated)).toEqual(expect.arrayContaining(['id', 'officialUrl']));

      const candidates = findDuplicateCandidates([missingA, missingB, missingUnrelated]);
      expect(candidates).toHaveLength(1);
      expect(candidates[0].similarity.hasMissingIdentifier).toBe(true);
      expect(candidates[0].similarity.missingIdentifiers.serviceA).toContain('id');
      expect(candidates[0].similarity.missingIdentifiers.serviceB).toContain('id');
      expect(candidates[0].pairId).not.toContain('undefined');
    });

    it('flags distinct entries that accidentally collide on the same non-empty id', () => {
      const entryOne = {
        id: 'ration-card',
        name: 'Ration Card Application',
        department: 'Food & Civil Supplies',
        jurisdiction: 'State',
      };
      const entryTwo = {
        id: 'ration-card',
        name: 'NFSA Ration Card Portal Guide',
        department: 'Food & Civil Supplies',
        jurisdiction: 'State',
      };

      const candidates = findDuplicateCandidates([entryOne, entryTwo]);
      expect(candidates).toHaveLength(1);
      expect(candidates[0].similarity.matchedIdentifiers).toContain('id');
      expect(candidates[0].similarity.score).toBeGreaterThanOrEqual(0.95);
    });
  });

  describe('findDuplicateCandidates, comparison, and non-destructive merge preview', () => {
    const testServices = [
      {
        id: 's1',
        title: 'Senior Citizen Pension Benefit',
        department: 'Social Welfare',
        jurisdiction: 'Delhi',
        description: 'Monthly pension for senior citizens residing in Delhi.',
        officialUrl: 'https://delhi.gov.in/pension',
        attribution: 'Delhi Social Welfare Portal',
        officialSources: [{ name: 'Delhi Social Welfare', url: 'https://delhi.gov.in/pension', verified: true, lastVerified: '2026-10-01' }],
      },
      {
        id: 's2',
        title: 'Senior Citizen Monthly Pension Scheme',
        department: 'Social Welfare Department',
        jurisdiction: 'Delhi',
        description: 'Financial pension aid for older residents of Delhi.',
        officialUrl: 'https://delhi.gov.in/social-pension',
        attribution: 'e-District Delhi',
        sourceUrl: 'https://edistrict.delhigovt.nic.in/pension',
        officialSources: [{ name: 'e-District Pension', url: 'https://edistrict.delhigovt.nic.in/pension', verified: false }],
      },
      {
        id: 's3',
        title: 'Student Pre-Matric Scholarship',
        department: 'Minority Affairs',
        jurisdiction: 'National',
        description: 'Educational scholarship for eligible students.',
        officialUrl: 'https://scholarships.gov.in',
      },
    ];

    it('surfaces candidate pairs with side-by-side fieldComparison metadata', () => {
      const candidates = findDuplicateCandidates(testServices, { threshold: 0.60 });
      expect(candidates.length).toBe(1);
      expect(candidates[0].pairId).toBe(getPairId('s1', 's2'));
      expect(candidates[0].reviewStatus).toBe(REVIEW_STATUS.PENDING);

      const comparison = buildFieldComparison(testServices[0], testServices[1]);
      expect(comparison.some((row) => row.field === 'officialSources')).toBe(true);
      expect(comparison.some((row) => row.field === 'attribution' && row.matches === false)).toBe(true);
    });

    it('preserves all source attributions and archives secondary record in merge preview without deleting', () => {
      const mergedAttr = mergeSourceAttributions(testServices[0], testServices[1]);
      expect(mergedAttr.officialSources.length).toBeGreaterThanOrEqual(3);
      expect(mergedAttr.mergedFromIds).toContain('s2');
      expect(mergedAttr.aliases).toContain('s2');

      const preview = buildMergePreview(testServices[0], testServices[1], { mergedAt: '2026-12-01T10:00:00Z' });
      expect(preview.deletedCount).toBe(0);
      expect(preview.mergedRecord.officialSources.length).toBeGreaterThanOrEqual(3);
      expect(preview.mergedRecord.attribution).toContain('Delhi Social Welfare Portal');
      expect(preview.mergedRecord.attribution).toContain('e-District Delhi');
      expect(preview.secondaryArchivedRecord.archived).toBe(true);
      expect(preview.secondaryArchivedRecord.mergedIntoId).toBe('s1');
    });

    it('allows administrator to mark pair as duplicate and persists decision', () => {
      const pairId = getPairId('s1', 's2');
      const marked = setPairReviewStatus(pairId, REVIEW_STATUS.CONFIRMED_DUPLICATE, 'Verified identical department program', 'Admin User');
      expect(marked).toBe(true);

      const states = getReviewStates();
      expect(states[pairId].status).toBe(REVIEW_STATUS.CONFIRMED_DUPLICATE);
      expect(states[pairId].notes).toBe('Verified identical department program');

      const candidates = findDuplicateCandidates(testServices, { threshold: 0.60, statusFilter: REVIEW_STATUS.CONFIRMED_DUPLICATE });
      expect(candidates.length).toBe(1);
      expect(candidates[0].reviewStatus).toBe(REVIEW_STATUS.CONFIRMED_DUPLICATE);
    });

    it('allows administrator to mark pair as distinct when intentional', () => {
      const pairId = getPairId('s1', 's2');
      setPairReviewStatus(pairId, REVIEW_STATUS.MARKED_DISTINCT, 'Two separate tranches with different age brackets');

      const candidates = findDuplicateCandidates(testServices, { threshold: 0.60, statusFilter: REVIEW_STATUS.MARKED_DISTINCT });
      expect(candidates.length).toBe(1);
      expect(candidates[0].reviewStatus).toBe(REVIEW_STATUS.MARKED_DISTINCT);

      const pendingOnly = findDuplicateCandidates(testServices, { threshold: 0.60, statusFilter: REVIEW_STATUS.PENDING });
      expect(pendingOnly.length).toBe(0);
    });

    it('does not alter, merge, or delete the underlying services list during detection', () => {
      const initialLength = testServices.length;
      findDuplicateCandidates(testServices, { threshold: 0.60 });
      expect(testServices.length).toBe(initialLength);
      expect(testServices[0].title).toBe('Senior Citizen Pension Benefit');
      expect(testServices[1].archived).toBeUndefined();
    });
  });
});
