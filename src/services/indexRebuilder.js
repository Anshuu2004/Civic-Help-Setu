/**
 * src/services/indexRebuilder.js
 *
 * Index Rebuilder for zero-downtime search index rebuilds.
 *
 * Implements blue-green deployment pattern:
 * 1. Create new index version (standby)
 * 2. Build index in background (full or incremental)
 * 3. Validate new index
 * 4. Atomic swap to make new index active
 * 5. Deprecate old index
 *
 * Features:
 * - Full and incremental rebuilds
 * - Progress tracking and resumability
 * - Concurrent read support during rebuild
 * - Validation before activation
 * - Rollback capability
 * - Metrics and monitoring
 */

import { searchIndexStore, INDEX_STATUS, SEARCH_INDEX_SCHEMA_VERSION } from './searchIndexStore.js';
import { cdcEventProcessor, runBackfill } from './cdcEventProcessor.js';
import { createServiceChunks, isApprovedService } from './groundedCivicRagService.js';
import { generateDenseEmbedding, computeContentHash } from './hybridRetrievalService.js';
import { UP_SERVICE_ROUTING } from '../data/upServices.js';
import { MOCK_SERVICES } from '../data/services.js';

export const REBUILD_CONFIG = Object.freeze({
  BATCH_SIZE: 100,
  VALIDATION_SAMPLE_SIZE: 100,
  MAX_REBUILD_DURATION_MS: 30 * 60 * 1000, // 30 minutes
  MIN_DOCUMENTS_FOR_VALIDATION: 10,
  AUTO_SWAP: true,
});

export const REBUILD_STATUS = Object.freeze({
  IDLE: 'idle',
  PREPARING: 'preparing',
  BUILDING: 'building',
  VALIDATING: 'validating',
  SWAPPING: 'swapping',
  COMPLETED: 'completed',
  FAILED: 'failed',
  ROLLED_BACK: 'rolled_back',
});

export const REBUILD_TYPES = Object.freeze({
  FULL: 'full',
  INCREMENTAL: 'incremental',
  SCHEMA_MIGRATION: 'schema_migration',
});

function validateDocument(doc, schemaVersion) {
  if (!doc.content || typeof doc.content !== 'string') {
    return { valid: false, error: 'missing_content' };
  }
  if (!doc.vector || !(doc.vector instanceof Float32Array)) {
    return { valid: false, error: 'missing_vector' };
  }
  if (!doc.contentHash) {
    return { valid: false, error: 'missing_content_hash' };
  }
  if (!doc.metadata?.serviceId) {
    return { valid: false, error: 'missing_service_id' };
  }
  const expectedHash = computeContentHash(doc.content);
  if (doc.contentHash !== expectedHash) {
    return { valid: false, error: 'content_hash_mismatch' };
  }
  return { valid: true };
}

/**
 * Creates an index rebuilder
 */
export function createIndexRebuilder({
  indexStore = searchIndexStore,
  cdcProcessor = cdcEventProcessor,
  config = REBUILD_CONFIG,
  onProgress = () => {},
  onComplete = () => {},
  onError = () => {},
  now = Date.now,
} = {}) {
  let currentRebuild = null;
  let rebuildHistory = [];

  // Internal helper functions (defined before return for proper hoisting)
  async function validateIndex(versionId, options = {}) {
    const index = indexStore.getIndex(versionId);
    if (!index) return { valid: false, reason: 'index_not_found' };

    const { sampleSize = config.VALIDATION_SAMPLE_SIZE } = options;
    const docs = Array.from(index.documents.values()).slice(0, sampleSize);

    // Check for insufficient documents
    const totalDocs = Array.from(index.documents.values()).length;
    if (totalDocs < config.MIN_DOCUMENTS_FOR_VALIDATION) {
      return { valid: false, reason: `insufficient_documents: ${totalDocs} < ${config.MIN_DOCUMENTS_FOR_VALIDATION}`, sampled: totalDocs, validCount: 0, invalidCount: 0, errors: [] };
    }

    let validCount = 0;
    let invalidCount = 0;
    const errors = [];

    for (const doc of docs) {
      const validation = validateDocument(doc, index.schemaVersion);
      if (validation.valid) {
        validCount += 1;
      } else {
        invalidCount += 1;
        errors.push(validation.error);
      }
    }

    const valid = invalidCount === 0 && validCount >= config.MIN_DOCUMENTS_FOR_VALIDATION;

    return {
      valid,
      sampled: docs.length,
      validCount,
      invalidCount,
      errors: errors.slice(0, 10),
    };
  }

  async function swapIndex(rebuild) {
    indexStore.activateIndex(rebuild.newVersionId);
    if (rebuild.previousVersionId) {
      indexStore.deprecateIndex(rebuild.previousVersionId);
    }
  }

  async function finalizeRebuild(rebuild) {
    const durationMs = rebuild.endTime - rebuild.startTime;
    const finalRecord = {
      ...rebuild,
      durationMs,
      documentsIndexed: rebuild.progress.processed,
      documentsFailed: rebuild.progress.failed,
    };
    const idx = rebuildHistory.findIndex(r => r.rebuildId === rebuild.rebuildId);
    if (idx !== -1) rebuildHistory[idx] = finalRecord;
    if (rebuildHistory.length > 100) rebuildHistory = rebuildHistory.slice(-100);
    currentRebuild = null;
  }

  async function executeRebuild(rebuild) {
    try {
      rebuild.status = REBUILD_STATUS.PREPARING;
      onProgress(rebuild);

      const newIndex = indexStore.createIndexVersion(rebuild.newVersionId, rebuild.targetVersion);
      newIndex.status = INDEX_STATUS.BUILDING;

      rebuild.status = REBUILD_STATUS.BUILDING;
      onProgress(rebuild);

      await buildIndex(rebuild, newIndex);

      rebuild.status = REBUILD_STATUS.VALIDATING;
      onProgress(rebuild);

      const validation = await validateIndex(rebuild.newVersionId);
      if (!validation.valid) throw new Error(`Index validation failed: ${validation.errors.join('; ')}`);

      if (rebuild.config.autoSwap !== false) {
        rebuild.status = REBUILD_STATUS.SWAPPING;
        onProgress(rebuild);
        await swapIndex(rebuild);
      }

      rebuild.status = REBUILD_STATUS.COMPLETED;
      rebuild.endTime = now();
      rebuild.progress.processed = rebuild.progress.total;
      await finalizeRebuild(rebuild);

      indexStore.updateMetrics({ rebuildsCompleted: indexStore.getMetrics().rebuildsCompleted + 1 });
      onComplete(rebuild);
    } catch (err) {
      rebuild.status = REBUILD_STATUS.FAILED;
      rebuild.error = err.message;
      rebuild.endTime = now();
      await finalizeRebuild(rebuild);
      indexStore.updateMetrics({ rebuildsFailed: indexStore.getMetrics().rebuildsFailed + 1 });
      onError(rebuild, err);
      throw err;
    }
  }

  function collectAllServices() {
    const services = [];
    for (const [_, routing] of Object.entries(UP_SERVICE_ROUTING)) {
      services.push({
        id: routing.serviceId,
        title: routing.serviceId,
        description: routing.instructions?.official || '',
        department: 'Government of Uttar Pradesh',
        eligibility: routing.questionsToAsk || [],
        documents: [],
        process: [],
        fees: '',
        officialUrl: '',
        isDraft: false,
        archived: false,
        status: 'approved',
      });
    }
    for (const service of MOCK_SERVICES) {
      if (isApprovedService(service)) services.push(service);
    }
    return services;
  }

  function upsertIntoIndex(index, docId, content, metadata) {
    const vector = generateDenseEmbedding(content);
    const contentHash = computeContentHash(content);
    if (index.documents.has(docId)) {
      const oldDoc = index.documents.get(docId);
      if (oldDoc.contentHash && index.contentHashIndex.get(oldDoc.contentHash) === docId) {
        index.contentHashIndex.delete(oldDoc.contentHash);
      }
    } else {
      index.documentCount += 1;
    }
    if (index.tombstones.has(docId)) {
      index.tombstones.delete(docId);
      index.tombstoneCount -= 1;
    }
    index.documents.set(docId, { content, vector, contentHash, metadata: { ...metadata, updatedAt: Date.now() }, indexedAt: Date.now() });
    index.contentHashIndex.set(contentHash, docId);
    index.updatedAt = Date.now();
  }

  async function buildIndex(rebuild, newIndex) {
    const allServices = collectAllServices();
    rebuild.progress.total = allServices.length;
    rebuild.progress.processed = 0;
    rebuild.progress.failed = 0;
    onProgress(rebuild);

    if (rebuild.type === REBUILD_TYPES.INCREMENTAL && rebuild.lastCheckpoint) {
      const backfillResult = await runBackfill({ fromDate: rebuild.lastCheckpoint, batchSize: config.BATCH_SIZE });
      rebuild.progress.processed = backfillResult.processed;
      rebuild.progress.failed = backfillResult.failed;
      return;
    }

    for (let i = 0; i < allServices.length; i += config.BATCH_SIZE) {
      const batch = allServices.slice(i, i + config.BATCH_SIZE);
      rebuild.progress.currentBatch = Math.floor(i / config.BATCH_SIZE) + 1;
      for (const service of batch) {
        try {
          const chunks = createServiceChunks(service);
          for (const chunk of chunks) {
            upsertIntoIndex(newIndex, chunk.chunkId, chunk.text, {
              serviceId: chunk.serviceId,
              serviceTitle: chunk.serviceTitle,
              field: chunk.field,
              fieldLabel: chunk.fieldLabel,
              officialUrl: chunk.officialUrl,
              department: chunk.department,
            });
          }
          rebuild.progress.processed += 1;
        } catch (err) { rebuild.progress.failed += 1; }
      }
      onProgress(rebuild);
      if (now() - rebuild.startTime > config.MAX_REBUILD_DURATION_MS) throw new Error('Rebuild timeout exceeded');
    }
  }

  async function startRebuild(options = {}) {
    if (currentRebuild && currentRebuild.status === REBUILD_STATUS.BUILDING) {
      return { success: false, reason: 'rebuild_already_in_progress', currentRebuild };
    }
    const activeIndex = indexStore.getActiveIndex();
    const previousVersionId = activeIndex?.versionId;
    const newVersionId = `v${now()}_${Math.random().toString(36).slice(2, 8)}`;
    const targetVersion = options.targetVersion || SEARCH_INDEX_SCHEMA_VERSION;

    currentRebuild = {
      rebuildId: `rebuild_${now()}`,
      type: options.type || REBUILD_TYPES.FULL,
      status: REBUILD_STATUS.PREPARING,
      newVersionId,
      previousVersionId,
      targetVersion,
      migrationFn: options.migrationFn,
      startTime: now(),
      endTime: null,
      progress: { total: 0, processed: 0, failed: 0, currentBatch: 0 },
      config: { ...config, ...options },
      error: null,
    };
    rebuildHistory.push(currentRebuild);
    indexStore.updateMetrics({ rebuildsStarted: indexStore.getMetrics().rebuildsStarted + 1 });
    executeRebuild(currentRebuild).catch(err => {
      currentRebuild.status = REBUILD_STATUS.FAILED;
      currentRebuild.error = err.message;
      currentRebuild.endTime = now();
      finalizeRebuild(currentRebuild);
    });
    return { success: true, rebuildId: currentRebuild.rebuildId, newVersionId };
  }

  // Return the public API
  return {
    async startFullRebuild(options = {}) { return startRebuild({ ...options, type: REBUILD_TYPES.FULL }); },
    async startIncrementalRebuild(options = {}) { return startRebuild({ ...options, type: REBUILD_TYPES.INCREMENTAL }); },
    async startSchemaMigrationRebuild(targetVersion, migrationFn, options = {}) {
      return startRebuild({ ...options, type: REBUILD_TYPES.SCHEMA_MIGRATION, targetVersion, migrationFn });
    },
    getStatus() {
      if (!currentRebuild) return { status: REBUILD_STATUS.IDLE, currentRebuild: null };
      return { status: currentRebuild.status, currentRebuild: { ...currentRebuild, startTime: currentRebuild.startTime } };
    },
    getHistory(limit = 20) {
      return rebuildHistory.slice(-limit).map(r => ({ ...r, startTime: r.startTime, endTime: r.endTime }));
    },
    async cancel() {
      if (!currentRebuild || currentRebuild.status === REBUILD_STATUS.COMPLETED) return { success: false, reason: 'no_active_rebuild' };
      currentRebuild.status = REBUILD_STATUS.FAILED;
      currentRebuild.error = 'cancelled_by_user';
      currentRebuild.endTime = now();
      await finalizeRebuild(currentRebuild);
      return { success: true };
    },
    async rollback() {
      // Get the rebuild to rollback - either current or last completed
      const rebuildToRollback = currentRebuild || rebuildHistory.find(r => r.status === REBUILD_STATUS.COMPLETED && r.previousVersionId);
      if (!rebuildToRollback || !rebuildToRollback.previousVersionId) {
        return { success: false, reason: 'no_previous_version_to_rollback' };
      }
      const previousIndex = indexStore.getIndex(rebuildToRollback.previousVersionId);
      if (!previousIndex) return { success: false, reason: 'previous_index_not_found' };
      indexStore.activateIndex(rebuildToRollback.previousVersionId);
      indexStore.deprecateIndex(rebuildToRollback.newVersionId);
      // If rolling back current rebuild, update its status
      if (currentRebuild && currentRebuild.rebuildId === rebuildToRollback.rebuildId) {
        currentRebuild.status = REBUILD_STATUS.ROLLED_BACK;
        currentRebuild.endTime = now();
        await finalizeRebuild(currentRebuild);
      } else {
        // Update history record
        const idx = rebuildHistory.findIndex(r => r.rebuildId === rebuildToRollback.rebuildId);
        if (idx !== -1) {
          rebuildHistory[idx].status = REBUILD_STATUS.ROLLED_BACK;
          rebuildHistory[idx].endTime = now();
        }
      }
      return { success: true, rolledBackTo: rebuildToRollback.previousVersionId };
    },
    async validateIndex(versionId, options = {}) { return validateIndex(versionId, options); },
    _startRebuild: startRebuild,
    _buildIndex: buildIndex,
    _validateIndex: validateIndex,
    _swapIndex: swapIndex,
    _finalizeRebuild: finalizeRebuild,
  };
}

/**
 * Creates an index rebuilder with default configuration
 */
export const indexRebuilder = createIndexRebuilder();

export default {
  createIndexRebuilder,
  indexRebuilder,
  REBUILD_CONFIG,
  REBUILD_STATUS,
  REBUILD_TYPES,
};