import { describe, it, expect } from 'vitest';
import {
  scoreServiceCompleteness,
  evaluateCatalogCompleteness,
  updateCompletenessWeights,
  getCompletenessAuditLog,
  hasForbiddenPII,
} from './catalogCompletenessScoreService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('catalogCompletenessScoreService', () => {
  it('scores complete and incomplete services transparently with factor explanations', () => {
    const storage = makeMemoryStorage();
    const completeSvc = {
      id: 'svc-complete',
      name: 'Complete Guide',
      category: 'Certificates',
      sourceUrl: 'https://india.gov.in/',
      lastVerifiedAt: '2026-02-01',
      jurisdiction: 'India',
      department: 'Revenue Dept',
      steps: [{ title: 'Step 1' }],
      documents: ['ID Proof'],
      fees: 'Nil',
      processingTime: '7 days',
    };
    const partialSvc = {
      id: 'svc-partial',
      name: 'Partial Guide',
      category: 'Certificates',
      jurisdiction: 'Delhi',
      department: 'Transport',
      steps: [{ title: 'Step 1' }],
    };

    const s1 = scoreServiceCompleteness(completeSvc);
    expect(s1.score).toBe(100);
    expect(s1.tier).toBe('complete');
    expect(s1.missingFields).toEqual([]);

    const s2 = scoreServiceCompleteness(partialSvc);
    expect(s2.score).toBe(40);
    expect(s2.tier).toBe('incomplete');
    expect(s2.missingFields).toContain('official_source_citation');

    const report = evaluateCatalogCompleteness({ records: [completeSvc, partialSvc], storage });
    expect(report.ok).toBe(true);
    expect(report.averageScore).toBe(70);
    expect(report.completeCount).toBe(1);
    expect(report.incompleteCount).toBe(1);
  });

  it('enforces admin/maintainer authorization on weight updates, validates sum=100, and rejects PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenWeights = updateCompletenessWeights({
      actorId: 'citizen-1',
      role: 'citizen',
      weights: { official_source_citation: 40 },
      storage,
    });
    expect(citizenWeights.ok).toBe(false);
    expect(citizenWeights.code).toBe(403);

    const badSum = updateCompletenessWeights({
      actorId: 'admin-1',
      role: 'admin',
      weights: { official_source_citation: 50 },
      storage,
    });
    expect(badSum.ok).toBe(false);
    expect(badSum.code).toBe(400);

    const validSum = updateCompletenessWeights({
      actorId: 'admin-1',
      role: 'admin',
      weights: {
        official_source_citation: 30,
        jurisdiction_and_department: 20,
        procedural_steps: 20,
        document_checklist: 20,
        fees_and_timeline: 10,
      },
      storage,
    });
    expect(validSum.ok).toBe(true);

    const audit = getCompletenessAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});
