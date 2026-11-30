/**
 * src/services/searchIndexApi.js
 *
 * Search Index API - Query interface and administrative operations
 * for the Search Indexing Pipeline.
 *
 * Provides:
 * - Hybrid search (lexical + vector) with RRF
 * - Multilingual search support
 * - Index metrics and health
 * - Admin operations (rebuild, backfill, lag check)
 * - CDC processor control
 */

import { searchIndexStore, getActiveIndex, getAllIndexes, activateIndex, deprecateIndex, deleteIndexVersion, INDEX_STATUS } from './searchIndexStore.js';
import { cdcEventProcessor, runBackfill, CDC_EVENT_STATUS } from './cdcEventProcessor.js';
import { indexRebuilder, startFullRebuild, startIncrementalRebuild, startSchemaMigrationRebuild, validateIndex, REBUILD_STATUS, REBUILD_TYPES } from './indexRebuilder.js';
import { generateDenseEmbedding, computeContentHash, reciprocalRankFusion, HYBRID_RETRIEVAL_CONFIG } from './hybridRetrievalService.js';
import { tokenize, computeBM25Score } from './groundedCivicRagService.js';
import { multilingualRetrievalEngine, normalizeTransliteratedQuery, detectQueryLanguage, MULTILINGUAL_CONFIG } from './multilingualRetrievalService.js';

export const SEARCH_API_CONFIG = Object.freeze({
  DEFAULT_TOP_K: 10,
  MAX_TOP_K: 100,
  DEFAULT_SIMILARITY_THRESHOLD: 0.15,
  MAX_SIMILARITY_THRESHOLD: 0.95,
  RRF_K: 60,
  SPARSE_WEIGHT: 0.5,
  DENSE_WEIGHT: 0.5,
});

/**
 * Creates the search index API
 */
export function createSearchIndexApi({
  indexStore = searchIndexStore,
  cdcProcessor = cdcEventProcessor,
  rebuilder = indexRebuilder,
  config = SEARCH_API_CONFIG,
  onMetric = () => {},
  now = Date.now,
} = {}) {
  return {
    // ============ QUERY OPERATIONS ============

    /**
     * Hybrid search combining lexical and vector retrieval with RRF
     */
    async search(query, options = {}) {
      const startTime = now();
      const {
        topK = config.DEFAULT_TOP_K,
        similarityThreshold = config.DEFAULT_SIMILARITY_THRESHOLD,
        searchMode = 'hybrid', // 'hybrid' | 'lexical' | 'vector' | 'multilingual'
        filters = {},
      } = options;

      const activeIndex = indexStore.getActiveIndex();
      if (!activeIndex) {
        return { results: [], diagnostics: { error: 'no_active_index' } };
      }

      let results = [];
      let diagnostics = { query, searchMode, indexVersion: activeIndex.versionId };

      try {
        switch (searchMode) {
          case 'hybrid':
            ({ results, diagnostics } = await hybridSearch(indexStore, query, topK, similarityThreshold, diagnostics, config));
            break;
          case 'lexical':
            ({ results, diagnostics } = await lexicalSearch(indexStore, query, topK, diagnostics, config));
            break;
          case 'vector':
            ({ results, diagnostics } = await vectorSearch(indexStore, query, topK, similarityThreshold, diagnostics, config));
            break;
          case 'multilingual':
            ({ results, diagnostics } = await multilingualSearch(indexStore, query, topK, diagnostics, config));
            break;
          default:
            ({ results, diagnostics } = await hybridSearch(indexStore, query, topK, similarityThreshold, diagnostics, config));
        }

        // Apply filters
        if (Object.keys(filters).length > 0) {
          results = applyFilters(results, filters);
        }

        diagnostics.latencyMs = now() - startTime;
        diagnostics.resultCount = results.length;

        onMetric({ type: 'search', latencyMs: diagnostics.latencyMs, resultCount: results.length, searchMode });

        return { results: results.slice(0, topK), diagnostics };
      } catch (err) {
        onMetric({ type: 'search_error', error: err.message });
        return { results: [], diagnostics: { ...diagnostics, error: err.message, latencyMs: now() - startTime } };
      }
    },

    /**
     * Lexical (BM25) search only
     */
    async lexicalSearch(query, topK = config.DEFAULT_TOP_K, diagnostics = {}) {
      const searchResult = indexStore.search(query, { topK: topK * 2 }); // Get more for fusion
      diagnostics.sparseCandidates = searchResult.diagnostics.candidates;
      return { results: searchResult.results, diagnostics };
    },

    /**
     * Vector similarity search only
     */
    async vectorSearch(query, topK = config.DEFAULT_TOP_K, similarityThreshold = config.DEFAULT_SIMILARITY_THRESHOLD, diagnostics = {}) {
      const queryVector = generateDenseEmbedding(query);
      const searchResult = indexStore.searchVector(queryVector, { topK: topK * 2, minSimilarity: similarityThreshold });
      diagnostics.denseCandidates = searchResult.diagnostics.candidates;
      return { results: searchResult.results, diagnostics };
    },

    /**
     * Hybrid search with Reciprocal Rank Fusion
     */
    async hybridSearch(query, topK = config.DEFAULT_TOP_K, similarityThreshold = config.DEFAULT_SIMILARITY_THRESHOLD, diagnostics = {}) {
      const queryTokens = tokenize(query);
      const queryVector = generateDenseEmbedding(query);

      const activeIndex = indexStore.getActiveIndex();

      // Sparse pass
      const sparseScored = [];
      for (const [docId, doc] of activeIndex.documents) {
        const score = computeBM25Score(queryTokens, doc);
        if (score > 0) {
          sparseScored.push({ docId, doc, score });
        }
      }
      sparseScored.sort((a, b) => b.score - a.score);
      diagnostics.sparseCandidates = sparseScored.length;

      // Dense pass
      const denseScored = [];
      for (const [docId, doc] of activeIndex.documents) {
        if (doc.vector) {
          const sim = cosineSimilarity(queryVector, doc.vector);
          if (sim >= similarityThreshold) {
            denseScored.push({ docId, doc, score: sim });
          }
        }
      }
      denseScored.sort((a, b) => b.score - a.score);
      diagnostics.denseCandidates = denseScored.length;

      // RRF fusion
      const fused = reciprocalRankFusion({
        sparseRanked: sparseScored.map(({ docId, doc, score }) => ({ chunk: { chunkId: docId, ...doc }, score })),
        denseRanked: denseScored.map(({ docId, doc, score }) => ({ chunk: { chunkId: docId, ...doc }, score })),
        k: config.RRF_K,
        sparseWeight: config.SPARSE_WEIGHT,
        denseWeight: config.DENSE_WEIGHT,
      });

      diagnostics.totalFusedCandidates = fused.length;

      const results = fused.slice(0, topK).map((entry, rank) => ({
        docId: entry.chunk.chunkId,
        content: entry.chunk.content,
        metadata: entry.chunk.metadata,
        fusedScore: Number(entry.fusedScore.toFixed(4)),
        sparseRank: entry.sparseRank,
        denseRank: entry.denseRank,
        sparseScore: Number(entry.sparseScore.toFixed(4)),
        denseScore: Number(entry.denseScore.toFixed(4)),
        rank: rank + 1,
      }));

      return { results, diagnostics };
    },

    /**
     * Multilingual search with transliteration support
     */
    async multilingualSearch(query, topK = config.DEFAULT_TOP_K, diagnostics = {}) {
      const langDetect = detectQueryLanguage(query);
      const normalization = normalizeTransliteratedQuery(query);
      const queryVector = multilingualRetrievalEngine.generateMultilingualEmbedding(query);

      diagnostics.detectedLanguage = langDetect.language;
      diagnostics.detectedScript = langDetect.script;
      diagnostics.confidence = langDetect.confidence;
      diagnostics.expandedQuery = normalization.expandedQuery;

      const searchResult = multilingualRetrievalEngine.retrieve({ query, topK });
      diagnostics.multilingualCandidates = searchResult.diagnostics?.expandedTerms?.length || 0;

      const results = searchResult.results.map((r, rank) => ({
        docId: r.chunkId,
        content: r.text,
        metadata: {
          serviceId: r.serviceId,
          serviceTitle: r.serviceTitle,
          field: r.field,
          fieldLabel: r.fieldLabel,
          officialUrl: r.officialUrl,
        },
        similarityScore: r.similarityScore,
        rank: rank + 1,
        isTranslation: r.isTranslation,
        originalLanguage: r.originalLanguage,
        quotationNotice: r.quotationNotice,
      }));

      return { results, diagnostics };
    },

    // ============ ADMIN OPERATIONS ============

    /**
     * Get index health and metrics
     */
    getHealth() {
      const metrics = indexStore.getMetrics();
      const activeIndex = indexStore.getActiveIndex();
      const allIndexes = indexStore.getAllIndexes();
      const cdcStatus = cdcProcessor.getStatus();
      const rebuildStatus = rebuilder.getStatus();

      const health = {
        status: 'healthy',
        timestamp: now(),
        activeIndex: activeIndex ? {
          versionId: activeIndex.versionId,
          schemaVersion: activeIndex.schemaVersion,
          status: activeIndex.status,
          documentCount: activeIndex.documentCount,
          tombstoneCount: activeIndex.tombstoneCount,
        } : null,
        allIndexes,
        metrics: {
          ...metrics,
          indexLagMs: metrics.lastIndexedChangeAt ? now() - metrics.lastIndexedChangeAt : null,
        },
        cdc: {
          isRunning: cdcStatus.isRunning,
          deadLetterQueueSize: cdcStatus.deadLetterQueueSize,
          processedIdempotencyKeys: cdcStatus.processedIdempotencyKeys,
        },
        rebuild: rebuildStatus,
      };

      // Determine overall health
      if (metrics.indexLagMs && metrics.indexLagMs > 30000) {
        health.status = 'degraded';
        health.issues = health.issues || [];
        health.issues.push({ type: 'high_index_lag', lagMs: metrics.indexLagMs });
      }
      if (cdcStatus.deadLetterQueueSize > 0) {
        health.status = 'degraded';
        health.issues = health.issues || [];
        health.issues.push({ type: 'dead_letter_events', count: cdcStatus.deadLetterQueueSize });
      }
      if (rebuildStatus.status === REBUILD_STATUS.FAILED) {
        health.status = 'degraded';
        health.issues = health.issues || [];
        health.issues.push({ type: 'rebuild_failed', error: rebuildStatus.currentRebuild?.error });
      }

      return health;
    },

    /**
     * Get detailed metrics
     */
    getMetrics() {
      return {
        index: indexStore.getMetrics(),
        cdc: cdcProcessor.getStatus(),
        rebuild: rebuilder.getStatus(),
        timestamp: now(),
      };
    },

    /**
     * Trigger CDC batch processing
     */
    async processCdcBatch(options = {}) {
      return cdcProcessor.processBatch(options);
    },

    /**
     * Run backfill
     */
    async runBackfill(options = {}) {
      return cdcProcessor.runBackfill(options);
    },

    /**
     * Start full rebuild
     */
    async startFullRebuild(options = {}) {
      return rebuilder.startFullRebuild(options);
    },

    /**
     * Start incremental rebuild
     */
    async startIncrementalRebuild(options = {}) {
      return rebuilder.startIncrementalRebuild(options);
    },

    /**
     * Start schema migration rebuild
     */
    async startSchemaMigrationRebuild(targetVersion, migrationFn, options = {}) {
      return rebuilder.startSchemaMigrationRebuild(targetVersion, migrationFn, options);
    },

    /**
     * Get rebuild status
     */
    getRebuildStatus() {
      return rebuilder.getStatus();
    },

    /**
     * Cancel current rebuild
     */
    async cancelRebuild() {
      return rebuilder.cancel();
    },

    /**
     * Rollback to previous index
     */
    async rollbackRebuild() {
      return rebuilder.rollback();
    },

    /**
     * Validate index
     */
    async validateIndex(versionId, options = {}) {
      return rebuilder.validateIndex(versionId, options);
    },

    /**
     * Activate a specific index version
     */
    async activateIndexVersion(versionId) {
      const index = indexStore.getIndex(versionId);
      if (!index) {
        return { success: false, reason: 'index_not_found' };
      }
      if (index.status === INDEX_STATUS.BUILDING) {
        return { success: false, reason: 'index_still_building' };
      }
      indexStore.activateIndex(versionId);
      return { success: true, versionId };
    },

    /**
     * Deprecate an index version
     */
    async deprecateIndexVersion(versionId) {
      const success = indexStore.deprecateIndex(versionId);
      return { success, versionId };
    },

    /**
     * Delete an index version
     */
    async deleteIndexVersion(versionId) {
      try {
        const success = indexStore.deleteIndexVersion(versionId);
        return { success, versionId };
      } catch (err) {
        return { success: false, versionId, error: err.message };
      }
    },

    /**
     * Get dead letter queue
     */
    getDeadLetterQueue() {
      return cdcProcessor.getDeadLetterQueue();
    },

    /**
     * Retry dead letter event
     */
    async retryDeadLetter(eventId) {
      return cdcProcessor.retryDeadLetter(eventId);
    },

    /**
     * Compact tombstones
     */
    compactTombstones(ttlMs) {
      const compacted = indexStore.compactTombstones(ttlMs);
      return { compacted };
    },

    // ============ UTILITY ============

    /**
     * Get index statistics
     */
    getStatistics() {
      const activeIndex = indexStore.getActiveIndex();
      if (!activeIndex) return { error: 'no_active_index' };

      // Field distribution
      const fieldCounts = {};
      const serviceCounts = {};
      for (const doc of activeIndex.documents.values()) {
        const field = doc.metadata?.field || 'unknown';
        const serviceId = doc.metadata?.serviceId || 'unknown';
        fieldCounts[field] = (fieldCounts[field] || 0) + 1;
        serviceCounts[serviceId] = (serviceCounts[serviceId] || 0) + 1;
      }

      return {
        indexVersion: activeIndex.versionId,
        schemaVersion: activeIndex.schemaVersion,
        totalDocuments: activeIndex.documentCount,
        totalTombstones: activeIndex.tombstoneCount,
        uniqueServices: Object.keys(serviceCounts).length,
        fieldDistribution: fieldCounts,
        topServices: Object.entries(serviceCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([serviceId, count]) => ({ serviceId, chunkCount: count })),
      };
    },
  };
}

/**
 * Applies filters to search results
 */
function applyFilters(results, filters) {
  return results.filter(result => {
    const meta = result.metadata || {};
    for (const [key, value] of Object.entries(filters)) {
      if (meta[key] !== value) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Cosine similarity (re-export from hybridRetrievalService)
 */
function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

// ============ INTERNAL SEARCH FUNCTIONS ============

/**
 * Lexical (BM25) search only
 */
async function lexicalSearch(indexStore, query, topK, diagnostics, config) {
  const searchResult = indexStore.search(query, { topK: topK * 2 });
  diagnostics.sparseCandidates = searchResult.diagnostics.candidates;
  return { results: searchResult.results, diagnostics };
}

/**
 * Vector similarity search only
 */
async function vectorSearch(indexStore, query, topK, similarityThreshold, diagnostics, config) {
  const { generateDenseEmbedding } = await import('./hybridRetrievalService.js');
  const queryVector = generateDenseEmbedding(query);
  const searchResult = indexStore.searchVector(queryVector, { topK: topK * 2, minSimilarity: similarityThreshold });
  diagnostics.denseCandidates = searchResult.diagnostics.candidates;
  return { results: searchResult.results, diagnostics };
}

/**
 * Hybrid search with Reciprocal Rank Fusion
 */
async function hybridSearch(indexStore, query, topK, similarityThreshold, diagnostics, config) {
  const { generateDenseEmbedding, computeBM25Score, reciprocalRankFusion } = await import('./hybridRetrievalService.js');
  const { tokenize } = await import('./groundedCivicRagService.js');

  const queryTokens = tokenize(query);
  const queryVector = generateDenseEmbedding(query);

  const activeIndex = indexStore.getActiveIndex();

  // Sparse pass
  const sparseScored = [];
  for (const [docId, doc] of activeIndex.documents) {
    const score = computeBM25Score(queryTokens, doc);
    if (score > 0) {
      sparseScored.push({ docId, doc, score });
    }
  }
  sparseScored.sort((a, b) => b.score - a.score);
  diagnostics.sparseCandidates = sparseScored.length;

  // Dense pass
  const denseScored = [];
  for (const [docId, doc] of activeIndex.documents) {
    if (doc.vector) {
      const sim = cosineSimilarity(queryVector, doc.vector);
      if (sim >= similarityThreshold) {
        denseScored.push({ docId, doc, score: sim });
      }
    }
  }
  denseScored.sort((a, b) => b.score - a.score);
  diagnostics.denseCandidates = denseScored.length;

  // RRF fusion
  const fused = reciprocalRankFusion({
    sparseRanked: sparseScored.map(({ docId, doc, score }) => ({ chunk: { chunkId: docId, ...doc }, score })),
    denseRanked: denseScored.map(({ docId, doc, score }) => ({ chunk: { chunkId: docId, ...doc }, score })),
    k: config.RRF_K,
    sparseWeight: config.SPARSE_WEIGHT,
    denseWeight: config.DENSE_WEIGHT,
  });

  diagnostics.totalFusedCandidates = fused.length;

  const results = fused.slice(0, topK).map((entry, rank) => ({
    docId: entry.chunk.chunkId,
    content: entry.chunk.content,
    metadata: entry.chunk.metadata,
    fusedScore: Number(entry.fusedScore.toFixed(4)),
    sparseRank: entry.sparseRank,
    denseRank: entry.denseRank,
    sparseScore: Number(entry.sparseScore.toFixed(4)),
    denseScore: Number(entry.denseScore.toFixed(4)),
    rank: rank + 1,
  }));

  return { results, diagnostics };
}

/**
 * Multilingual search with transliteration support
 */
async function multilingualSearch(indexStore, query, topK, diagnostics, config) {
  const { multilingualRetrievalEngine, normalizeTransliteratedQuery, detectQueryLanguage } = await import('./multilingualRetrievalService.js');

  const langDetect = detectQueryLanguage(query);
  const normalization = normalizeTransliteratedQuery(query);
  const queryVector = multilingualRetrievalEngine.generateMultilingualEmbedding(query);

  diagnostics.detectedLanguage = langDetect.language;
  diagnostics.detectedScript = langDetect.script;
  diagnostics.confidence = langDetect.confidence;
  diagnostics.expandedQuery = normalization.expandedQuery;

  const searchResult = multilingualRetrievalEngine.retrieve({ query, topK });
  diagnostics.multilingualCandidates = searchResult.diagnostics?.expandedTerms?.length || 0;

  const results = searchResult.results.map((r, rank) => ({
    docId: r.chunkId,
    content: r.text,
    metadata: {
      serviceId: r.serviceId,
      serviceTitle: r.serviceTitle,
      field: r.field,
      fieldLabel: r.fieldLabel,
      officialUrl: r.officialUrl,
    },
    similarityScore: r.similarityScore,
    rank: rank + 1,
    isTranslation: r.isTranslation,
    originalLanguage: r.originalLanguage,
    quotationNotice: r.quotationNotice,
  }));

  return { results, diagnostics };
}

/**
 * Creates the search index API with default configuration
 */
export const searchIndexApi = createSearchIndexApi();

export default {
  createSearchIndexApi,
  searchIndexApi,
  SEARCH_API_CONFIG,
};