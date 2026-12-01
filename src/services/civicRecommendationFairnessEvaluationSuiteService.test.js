import { describe, it, expect, beforeEach } from 'vitest';
import { CivicRecommendationFairnessEvaluationSuiteService } from './civicRecommendationFairnessEvaluationSuiteService';

describe('CivicRecommendationFairnessEvaluationSuiteService', () => {
  let service;

  beforeEach(() => {
    service = new CivicRecommendationFairnessEvaluationSuiteService(0.80);
  });

  it('passes fair recommender that serves both urban and rural synthetic cohorts equitably', () => {
    const fairRecommender = (persona) => ['scheme_ration', 'scheme_health'];

    const evalReport = service.evaluateRecommenderFairness(fairRecommender);
    expect(evalReport.hasAlgorithmicBiasRegression).toBe(false);
    expect(evalReport.disparateImpactRatio).toBeGreaterThanOrEqual(0.80);
    expect(evalReport.auditRecommendation).toContain('PASS');
  });

  it('detects bias regression when a recommender systematically excludes rural/non-smartphone personas', () => {
    // Biased recommender: only returns schemes if user has smartphone and is urban
    const biasedRecommender = (persona) => {
      if (persona.locationType === 'URBAN' && persona.hasSmartphone) {
        return ['scheme_digital_tax', 'scheme_metro_pass'];
      }
      return [];
    };

    const evalReport = service.evaluateRecommenderFairness(biasedRecommender);
    expect(evalReport.hasAlgorithmicBiasRegression).toBe(true);
    expect(evalReport.disparateImpactRatio).toBeLessThan(0.80);
    expect(evalReport.auditRecommendation).toContain('ALERT');
  });
});
