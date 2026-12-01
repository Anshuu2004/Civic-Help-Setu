/**
 * src/services/searchIndexStore.js
 *
 * Persistent, versioned search index store with schema versioning,
 * tombstone support, deduplication, and blue-green rebuild capability.
 *
 * Features:
 * - Multiple index versions for zero-downtime rebuilds
 * - Content-hash based deduplication
 * - Tombstone tracking for deletions
 * - Schema version migration support
 * - Checkpoint-based progress tracking
 */

import { generateDenseEmbedding, computeContentHash, cosineSimilarity } from './hybridRetrievalService.js';
import { tokenize, isApprovedService, createServiceChunks } from './groundedCivicRagService.js';

export const SEARCH_INDEX_SCHEMA_VERSION = 2;
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2];

export const INDEX_STATUS = Object.freeze({
  ACTIVE: 'active',
  BUILDING: 'building',
  STANDBY: 'standby',
  DEPRECATED: 'deprecated',
});

export const CHANGE_TYPES = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  SCHEMA_MIGRATION: 'schema_migration',
});

/**
 * Creates an empty index structure
 */
function createEmptyIndex(versionId, schemaVersion) {
  return {
    versionId,
    schemaVersion,
    status: INDEX_STATUS.STANDBY,
    documents: new Map(), // docId -> { content, vector, contentHash, metadata, indexedAt }
    tombstones: new Map(), // docId -> { deletedAt, reason, contentHash }
    contentHashIndex: new Map(), // contentHash -> docId (for deduplication)
    createdAt: Date.now(),
    updatedAt: Date.now(),
    documentCount: 0,
    tombstoneCount: 0,
  };
}

/**
 * BM25 scoring (simplified)
 */
function computeBM25Score(queryTokens, doc, index) {
  if (!queryTokens.length) return 0;

  const docTokens = tokenize(doc.content);
  if (!docTokens.length) return 0;

  const k1 = 1.2;
  const b = 0.75;
  const docLen = docTokens.length;
  const avgDocLen = 40; // Approximate

  const tokenFreq = {};
  for (const t of docTokens) {
    tokenFreq[t] = (tokenFreq[t] || 0) + 1;
  }

  let score = 0;
  for (const q of queryTokens) {
    const f = tokenFreq[q] || 0;
    if (f > 0) {
      const idf = Math.log(1 + (index.documentCount - 1 + 0.5) / (1 + 0.5));
      const tf = (f * (k1 + 1)) / (f + k1 * (1 - b + (b * docLen) / avgDocLen));
      score += idf * tf;
    }
  }

  return score;
}

/**
 * Creates an in-memory search index store for testing and development.
 * In production, this would be backed by a persistent store (Firestore, Elasticsearch, etc.)
 */
export function createInMemorySearchIndexStore(initialState = {}) {
  const indexes = new Map(); // version -> index data
  const checkpoints = new Map(); // operationId -> checkpoint
  const metrics = {
    totalDocuments: 0,
    totalTombstones: 0,
    lastIndexedChangeAt: null,
    indexLagMs: 0,
    cdcEventsProcessed: 0,
    cdcEventsFailed: 0,
    rebuildsStarted: 0,
    rebuildsCompleted: 0,
    rebuildsFailed: 0,
    backfillsStarted: 0,
    backfillsCompleted: 0,
  };

  // Initialize with default active index if empty
  if (!initialState.indexes || Object.keys(initialState.indexes).length === 0) {
    indexes.set('v1', createEmptyIndex('v1', SEARCH_INDEX_SCHEMA_VERSION));
    // Set the default index as active
    indexes.get('v1').status = INDEX_STATUS.ACTIVE;
  } else {
    for (const [version, data] of Object.entries(initialState.indexes)) {
      indexes.set(version, data);
    }
  }

  // --- Internal Helper Functions (closed over indexes, checkpoints, metrics) ---

  function getActiveIndex() {
    for (const [_, index] of indexes) {
      if (index.status === INDEX_STATUS.ACTIVE) {
        return index;
      }
    }
    // Fallback to first index if no active
    const first = indexes.values().next().value;
    if (first) first.status = INDEX_STATUS.ACTIVE;
    return first;
  }

  function getIndex(versionId) {
    return indexes.get(versionId) || null;
  }

  function getAllIndexes() {
    return Array.from(indexes.entries()).map(([versionId, index]) => ({
      versionId,
      schemaVersion: index.schemaVersion,
      status: index.status,
      documentCount: index.documentCount,
      tombstoneCount: index.tombstoneCount,
      createdAt: index.createdAt,
      updatedAt: index.updatedAt,
    }));
  }

  function createIndexVersion(newVersionId, schemaVersion = SEARCH_INDEX_SCHEMA_VERSION) {
    if (indexes.has(newVersionId)) {
      throw new Error(`Index version ${newVersionId} already exists`);
    }
    const index = createEmptyIndex(newVersionId, schemaVersion);
    index.status = INDEX_STATUS.BUILDING;
    indexes.set(newVersionId, index);
    return index;
  }

  function activateIndex(versionId) {
    const index = indexes.get(versionId);
    if (!index) {
      throw new Error(`Index version ${versionId} not found`);
    }

    // Deactivate current active
    for (const [_, idx] of indexes) {
      if (idx.status === INDEX_STATUS.ACTIVE) {
        idx.status = INDEX_STATUS.STANDBY;
      }
    }

    index.status = INDEX_STATUS.ACTIVE;
    index.updatedAt = Date.now();
    return index;
  }

  function deprecateIndex(versionId) {
    const index = indexes.get(versionId);
    if (!index) return false;
    index.status = INDEX_STATUS.DEPRECATED;
    index.updatedAt = Date.now();
    return true;
  }

  function deleteIndexVersion(versionId) {
    const index = indexes.get(versionId);
    if (!index) return false;
    if (index.status === INDEX_STATUS.ACTIVE) {
      throw new Error('Cannot delete active index version');
    }
    return indexes.delete(versionId);
  }

  function upsertDocument(docId, content, metadata = {}, options = {}) {
    const index = getActiveIndex();
    if (!index) throw new Error('No active index');

    const { vector, contentHash: providedContentHash, force = false } = options;

    // Generate content hash for deduplication check
    const docContentHash = providedContentHash || computeContentHash(content);

    // Deduplication: check if same content already exists
    if (!force && index.contentHashIndex.has(docContentHash)) {
      const existingDocId = index.contentHashIndex.get(docContentHash);
      if (existingDocId !== docId) {
        // Same content, different docId - update reference
        return { deduplicated: true, existingDocId, docId };
      }
    }

    // Generate vector if not provided
    const docVector = vector || generateDenseEmbedding(content);

    // Remove from content hash index if updating
    if (index.documents.has(docId)) {
      const oldDoc = index.documents.get(docId);
      if (oldDoc.contentHash && index.contentHashIndex.get(oldDoc.contentHash) === docId) {
        index.contentHashIndex.delete(oldDoc.contentHash);
      }
    } else {
      index.documentCount += 1;
    }

    // Remove tombstone if exists (resurrection)
    if (index.tombstones.has(docId)) {
      index.tombstones.delete(docId);
      index.tombstoneCount -= 1;
    }

    // Store document
    index.documents.set(docId, {
      content,
      vector: docVector,
      contentHash: docContentHash,
      metadata: { ...metadata, updatedAt: Date.now() },
      indexedAt: Date.now(),
    });

    // Update content hash index
    index.contentHashIndex.set(docContentHash, docId);
    index.updatedAt = Date.now();

    // Update metrics
    metrics.totalDocuments = index.documentCount;
    metrics.totalTombstones = index.tombstoneCount;
    metrics.lastIndexedChangeAt = Date.now();

    return { deduplicated: false, docId, contentHash: docContentHash };
  }

  function deleteDocument(docId, reason = 'deleted') {
    const index = getActiveIndex();
    if (!index) throw new Error('No active index');

    const doc = index.documents.get(docId);
    if (!doc) {
      // Already deleted or never existed - ensure tombstone exists
      if (!index.tombstones.has(docId)) {
        addTombstone(docId, reason);
      }
      return { deleted: false, wasTombstone: true };
    }

    // Remove from content hash index
    if (doc.contentHash && index.contentHashIndex.get(doc.contentHash) === docId) {
      index.contentHashIndex.delete(doc.contentHash);
    }

    // Remove document
    index.documents.delete(docId);
    index.documentCount -= 1;

    // Add tombstone
    addTombstone(docId, reason, doc.contentHash);

    index.updatedAt = Date.now();
    metrics.totalDocuments = index.documentCount;
    metrics.totalTombstones = index.tombstoneCount;
    metrics.lastIndexedChangeAt = Date.now();

    return { deleted: true, docId };
  }

  function addTombstone(docId, reason = 'deleted', contentHash = null) {
    const index = getActiveIndex();
    if (!index) throw new Error('No active index');

    if (!index.tombstones.has(docId)) {
      index.tombstoneCount += 1;
    }

    index.tombstones.set(docId, {
      deletedAt: Date.now(),
      reason,
      contentHash,
    });

    metrics.totalTombstones = index.tombstoneCount;
  }

  function hasTombstone(docId) {
    const index = getActiveIndex();
    return index ? index.tombstones.has(docId) : false;
  }

  function getTombstones(limit = 1000) {
    const index = getActiveIndex();
    if (!index) return [];

    return Array.from(index.tombstones.entries())
      .slice(0, limit)
      .map(([docId, tombstone]) => ({ docId, ...tombstone }));
  }

  function compactTombstones(ttlMs = 30 * 24 * 60 * 60 * 1000) {
    const index = getActiveIndex();
    if (!index) return 0;

    const cutoff = Date.now() - ttlMs;
    let compacted = 0;

    for (const [docId, tombstone] of index.tombstones) {
      if (tombstone.deletedAt < cutoff) {
        index.tombstones.delete(docId);
        index.tombstoneCount -= 1;
        compacted += 1;
      }
    }

    metrics.totalTombstones = index.tombstoneCount;
    return compacted;
  }

  function getDocument(docId) {
    const index = getActiveIndex();
    return index ? index.documents.get(docId) || null : null;
  }

  function hasDocument(docId) {
    const index = getActiveIndex();
    return index ? index.documents.has(docId) : false;
  }

  function bulkUpsert(documents, options = {}) {
    const results = [];
    for (const { docId, content, metadata } of documents) {
      try {
        const result = upsertDocument(docId, content, metadata, options);
        results.push({ success: true, ...result });
      } catch (err) {
        results.push({ success: false, docId, error: err.message });
        metrics.cdcEventsFailed += 1;
      }
    }
    metrics.cdcEventsProcessed += documents.length;
    return results;
  }

  function bulkDelete(docIds, reason = 'bulk_delete') {
    const results = [];
    for (const docId of docIds) {
      try {
        const result = deleteDocument(docId, reason);
        results.push({ success: true, ...result });
      } catch (err) {
        results.push({ success: false, docId, error: err.message });
        metrics.cdcEventsFailed += 1;
      }
    }
    metrics.cdcEventsProcessed += docIds.length;
    return results;
  }

  function search(query, options = {}) {
    const index = getActiveIndex();
    if (!index || !query) return { results: [], diagnostics: {} };

    const { topK = 10, minScore = 0.1 } = options;
    const queryTokens = tokenize(query);

    const scored = [];
    for (const [docId, doc] of index.documents) {
      const score = computeBM25Score(queryTokens, doc, index);
      if (score >= minScore) {
        scored.push({ docId, doc, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);

    const results = scored.slice(0, topK).map(({ docId, doc, score }, rank) => ({
      docId,
      content: doc.content,
      metadata: doc.metadata,
      score: Number(score.toFixed(4)),
      rank: rank + 1,
    }));

    return {
      results,
      diagnostics: {
        query,
        candidates: scored.length,
        returned: results.length,
      },
    };
  }

  function searchVector(queryVector, options = {}) {
    const index = getActiveIndex();
    if (!index || !queryVector) return { results: [], diagnostics: {} };

    const { topK = 10, minSimilarity = 0.15 } = options;

    const scored = [];
    for (const [docId, doc] of index.documents) {
      if (doc.vector) {
        const sim = cosineSimilarity(queryVector, doc.vector);
        if (sim >= minSimilarity) {
          scored.push({ docId, doc, score: sim });
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);

    const results = scored.slice(0, topK).map(({ docId, doc, score }, rank) => ({
      docId,
      content: doc.content,
      metadata: doc.metadata,
      similarity: Number(score.toFixed(4)),
      rank: rank + 1,
    }));

    return {
      results,
      diagnostics: {
        candidates: scored.length,
        returned: results.length,
      },
    };
  }

  function saveCheckpoint(operationId, checkpoint) {
    checkpoints.set(operationId, {
      ...checkpoint,
      savedAt: Date.now(),
    });
  }

  function getCheckpoint(operationId) {
    return checkpoints.get(operationId) || null;
  }

  function deleteCheckpoint(operationId) {
    return checkpoints.delete(operationId);
  }

  function getMetrics() {
    const activeIndex = getActiveIndex();
    return {
      ...metrics,
      activeIndexVersion: activeIndex?.versionId,
      activeIndexSchemaVersion: activeIndex?.schemaVersion,
      activeIndexStatus: activeIndex?.status,
      indexLagMs: metrics.lastIndexedChangeAt ? Date.now() - metrics.lastIndexedChangeAt : 0,
    };
  }

  function updateMetrics(updates) {
    Object.assign(metrics, updates);
  }

  function resetMetrics() {
    metrics.totalDocuments = 0;
    metrics.totalTombstones = 0;
    metrics.lastIndexedChangeAt = null;
    metrics.indexLagMs = 0;
    metrics.cdcEventsProcessed = 0;
    metrics.cdcEventsFailed = 0;
    metrics.rebuildsStarted = 0;
    metrics.rebuildsCompleted = 0;
    metrics.rebuildsFailed = 0;
    metrics.backfillsStarted = 0;
    metrics.backfillsCompleted = 0;
  }

  function migrateSchema(targetVersion, migrationFn) {
    const activeIndex = getActiveIndex();
    if (!activeIndex) throw new Error('No active index');

    if (!SUPPORTED_SCHEMA_VERSIONS.includes(targetVersion)) {
      throw new Error(`Unsupported schema version: ${targetVersion}`);
    }

    if (activeIndex.schemaVersion === targetVersion) {
      return { migrated: false, reason: 'already_at_target_version' };
    }

    // Apply migration to all documents
    for (const [docId, doc] of activeIndex.documents) {
      const migrated = migrationFn(doc);
      if (migrated) {
        activeIndex.documents.set(docId, { ...doc, ...migrated });
      }
    }

    activeIndex.schemaVersion = targetVersion;
    activeIndex.updatedAt = Date.now();

    return { migrated: true, fromVersion: activeIndex.schemaVersion, toVersion: targetVersion };
  }

  // --- Return the public API ---

  return {
    // Index management
    getActiveIndex,
    getIndex,
    getAllIndexes,
    createIndexVersion,
    activateIndex,
    deprecateIndex,
    deleteIndexVersion,

    // Document operations
    upsertDocument,
    deleteDocument,
    getDocument,
    hasDocument,

    // Tombstone operations
    addTombstone,
    hasTombstone,
    getTombstones,
    compactTombstones,

    // Bulk operations
    bulkUpsert,
    bulkDelete,

    // Search operations
    search,
    searchVector,

    // Checkpoint operations
    saveCheckpoint,
    getCheckpoint,
    deleteCheckpoint,

    // Metrics
    getMetrics,
    updateMetrics,
    resetMetrics,

    // Schema migration
    migrateSchema,

    // Internal helpers (exposed for testing)
    _indexes: indexes,
    _checkpoints: checkpoints,
    _metrics: metrics,
  };
}

/**
 * Creates a search index store backed by the hybrid retrieval service
 * This integrates with the existing grounded civic RAG infrastructure
 */
export function createSearchIndexStoreFromServices(services = []) {
  const store = createInMemorySearchIndexStore();

  // Build initial index from approved services
  const approvedServices = services.filter(isApprovedService);
  for (const service of approvedServices) {
    const chunks = createServiceChunks(service);
    for (const chunk of chunks) {
      store.upsertDocument(chunk.chunkId, chunk.text, {
        serviceId: chunk.serviceId,
        serviceTitle: chunk.serviceTitle,
        field: chunk.field,
        fieldLabel: chunk.fieldLabel,
        officialUrl: chunk.officialUrl,
        department: chunk.department,
      });
    }
  }

  return store;
}

// Export singleton for global access (can be replaced with DI in production)
export const searchIndexStore = createInMemorySearchIndexStore();

export default {
  createInMemorySearchIndexStore,
  createSearchIndexStoreFromServices,
  searchIndexStore,
  SEARCH_INDEX_SCHEMA_VERSION,
  SUPPORTED_SCHEMA_VERSIONS,
  INDEX_STATUS,
  CHANGE_TYPES,
};