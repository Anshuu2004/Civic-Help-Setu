import { describe, it, expect, beforeEach } from 'vitest';
import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  getDuplicateReviewAuditLog,
  hasForbiddenPII,
} from './catalogDuplicateReviewService.js';
import { REVIEW_STATUS } from './duplicateServiceDetector.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-birth-1',
    name: 'Birth Certificate Issuance',
    department: 'Municipal Health',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in/birth-certificate',
    lastVerified: '2026-10-01',
    sourceUrl: 'https://aaplesarkar.mahaonline.gov.in',
    description: 'Apply online for municipal birth certificate issuance and download.',
  },
  {
    id: 'svc-birth-2',
    name: 'Birth Certificate Application',
    department: 'Municipal Health',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in/birth-certificate',
    description: 'Apply online for municipal birth certificate issuance.',
  },
  {
    id: 'svc-water-1',
    name: 'New Water Connection',
    department: 'Water Supply',
    jurisdiction: 'Delhi',
    officialUrl: 'https://delhijalboard.delhi.gov.in',
    description: 'Domestic water meter installation request.',
  },
];

describe('catalogDuplicateReviewService', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('detects duplicate candidates with canonical recommendation and records auditable decisions', () => {
    const candidates = listDuplicateReviewCandidates({
      services: SAMPLE_SERVICES,
      threshold: 0.6,
    });
    expect(candidates.length).toBe(1);
    expect(candidates[0].canonicalRecommendation.recommendedCanonicalId).toBe('svc-birth-1');
    expect(candidates[0].canonicalRecommendation.autoMergeDisabled).toBe(true);

    const res = submitDuplicateReviewDecision({
      pairId: candidates[0].pairId,
      decision: REVIEW_STATUS.CONFIRMED_DUPLICATE,
      notes: 'Same official portal and municipal health department.',
      jurisdiction: 'Maharashtra',
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
    });
    expect(res.status).toBe(REVIEW_STATUS.CONFIRMED_DUPLICATE);
    expect(res.catalogMutated).toBe(false);

    const log = getDuplicateReviewAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(log[0].pairId).toBe(candidates[0].pairId);
  });

  it('enforces role/jurisdiction authorization and rejects PII or invalid inputs', () => {
    expect(hasForbiddenPII('Contact citizen@example.com')).toBe(true);
    expect(hasForbiddenPII('Reviewed against official portal')).toBe(false);

    expect(() =>
      listDuplicateReviewCandidates({ services: SAMPLE_SERVICES, threshold: 1.5 })
    ).toThrow(/between 0 and 1/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        jurisdiction: 'Delhi',
        actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      submitDuplicateReviewDecision({
        pairId: 'svc-birth-1___svc-birth-2',
        decision: REVIEW_STATUS.MARKED_DISTINCT,
        notes: 'Call +91 9876543210 for clarification',
        actor: { role: 'admin' },
      })
    ).toThrow(/personal data/i);
  });
});
