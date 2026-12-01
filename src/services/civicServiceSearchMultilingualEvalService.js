/**
 * Civic Service Search Multilingual Relevance Evaluation Service (#1897)
 *
 * Evaluates search ranking quality (Precision@K, Recall@K, MRR) across
 * multiple Indian civic languages (en, hi, bn, ta, mr) to detect ranking
 * regressions before deployment.
 */

export const SUPPORTED_EVAL_LANGUAGES = Object.freeze(['en', 'hi', 'bn', 'ta', 'mr']);

export function computeReciprocalRank(rankedIds = [], expectedId) {
  const idx = rankedIds.indexOf(expectedId);
  return idx === -1 ? 0 : Number((1 / (idx + 1)).toFixed(4));
}

export function evaluateMultilingualSearchCase(testCase) {
  if (!testCase || !testCase.language || !SUPPORTED_EVAL_LANGUAGES.includes(testCase.language)) {
    throw new Error(`Unsupported or missing language: ${testCase?.language}`);
  }

  const ranked = Array.isArray(testCase.rankedResultIds) ? testCase.rankedResultIds : [];
  const k = testCase.k || 5;
  const topK = ranked.slice(0, k);
  const hitAtK = topK.includes(testCase.expectedServiceId);
  const mrr = computeReciprocalRank(ranked, testCase.expectedServiceId);

  return {
    query: testCase.query,
    language: testCase.language,
    expectedServiceId: testCase.expectedServiceId,
    hitAtK,
    mrr,
  };
}

export function runMultilingualRelevanceBenchmark(testCases = []) {
  if (!Array.isArray(testCases) || testCases.length === 0) {
    return { totalCases: 0, meanReciprocalRank: 0, hitRateAtKPct: 0, byLanguage: {} };
  }

  const evaluated = testCases.map(evaluateMultilingualSearchCase);
  const totalMrr = evaluated.reduce((sum, e) => sum + e.mrr, 0);
  const totalHits = evaluated.filter((e) => e.hitAtK).length;

  const byLanguage = {};
  for (const lang of SUPPORTED_EVAL_LANGUAGES) {
    const langCases = evaluated.filter((e) => e.language === lang);
    if (langCases.length > 0) {
      const langHits = langCases.filter((e) => e.hitAtK).length;
      const langMrr = langCases.reduce((s, e) => s + e.mrr, 0) / langCases.length;
      byLanguage[lang] = {
        cases: langCases.length,
        hitRatePct: Number(((langHits / langCases.length) * 100).toFixed(2)),
        mrr: Number(langMrr.toFixed(4)),
      };
    }
  }

  return {
    totalCases: evaluated.length,
    meanReciprocalRank: Number((totalMrr / evaluated.length).toFixed(4)),
    hitRateAtKPct: Number(((totalHits / evaluated.length) * 100).toFixed(2)),
    byLanguage,
  };
}
