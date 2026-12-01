import { describe, it, expect } from 'vitest';
import {
  computeReciprocalRank,
  evaluateMultilingualSearchCase,
  runMultilingualRelevanceBenchmark,
} from './civicServiceSearchMultilingualEvalService';

describe('Civic Service Search Multilingual Relevance Evaluation (#1897)', () => {
  it('computes reciprocal rank accurately', () => {
    expect(computeReciprocalRank(['a', 'b', 'c'], 'a')).toBe(1);
    expect(computeReciprocalRank(['a', 'b', 'c'], 'b')).toBe(0.5);
    expect(computeReciprocalRank(['a', 'b', 'c'], 'z')).toBe(0);
  });

  it('evaluates individual multilingual search cases', () => {
    const res = evaluateMultilingualSearchCase({
      query: 'राशन कार्ड',
      language: 'hi',
      expectedServiceId: 'svc-ration',
      rankedResultIds: ['svc-pan', 'svc-ration', 'svc-voter'],
      k: 3,
    });
    expect(res.hitAtK).toBe(true);
    expect(res.mrr).toBe(0.5);
  });

  it('aggregates benchmark metrics across languages', () => {
    const benchmark = runMultilingualRelevanceBenchmark([
      { query: 'ration card', language: 'en', expectedServiceId: 'svc-ration', rankedResultIds: ['svc-ration'] },
      { query: 'राशन कार्ड', language: 'hi', expectedServiceId: 'svc-ration', rankedResultIds: ['svc-pan', 'svc-ration'] },
      { query: 'রেশন কার্ড', language: 'bn', expectedServiceId: 'svc-ration', rankedResultIds: ['svc-other'] },
    ]);

    expect(benchmark.totalCases).toBe(3);
    expect(benchmark.meanReciprocalRank).toBe(0.5);
    expect(benchmark.byLanguage.en.mrr).toBe(1);
    expect(benchmark.byLanguage.hi.mrr).toBe(0.5);
    expect(benchmark.byLanguage.bn.mrr).toBe(0);
  });
});
