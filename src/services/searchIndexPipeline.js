/**
 * src/services/searchIndexPipeline.js
 *
 * Main orchestration for the Search Indexing Pipeline with Replayable CDC.
 *
 * This module ties together:
 * - SearchIndexStore: Persistent, versioned index storage
 * - CdcEventProcessor: Processes change events from the change feed
 * - IndexRebuilder: Zero-downtime index rebuilds
 * - SearchIndexApi: Query and admin interface
 *
 * Features:
 * - Automatic CDC processing with configurable intervals
 * - Scheduled rebuilds and backfills
 * - Health monitoring and alerting
 * - Graceful startup/shutdown
 * - Configuration management
 */

import { searchIndexStore, createInMemorySearchIndexStore, createSearchIndexStoreFromServices } from './searchIndexStore.js';
import { createCdcEventProcessor, cdcEventProcessor, CDC_PROCESSOR_CONFIG } from './cdcEventProcessor.js';
import { createIndexRebuilder, indexRebuilder, REBUILD_CONFIG } from './indexRebuilder.js';
import { createSearchIndexApi, searchIndexApi, SEARCH_API_CONFIG } from './searchIndexApi.js';
import { createServiceChunks, isApprovedService } from './groundedCivicRagService.js';
import { UP_SERVICE_ROUTING } from '../data/upServices.js';
import { MOCK_SERVICES } from '../data/services.js';

export const PIPELINE_CONFIG = Object.freeze({
  // CDC processing
  CDC_ENABLED: true,
  CDC_POLL_INTERVAL_MS: 5000, // 5 seconds
  CDC_BATCH_SIZE: 50,

  // Rebuild scheduling
  AUTO_REBUILD_ENABLED: false,
  REBUILD_SCHEDULE_CRON: '0 3 * * *', // Daily at 3 AM (would use cron library in production)
  REBUILD_TYPE: 'incremental', // 'full' | 'incremental'

  // Backfill
  BACKFILL_ON_SCHEMA_CHANGE: true,

  // Health monitoring
  HEALTH_CHECK_INTERVAL_MS: 30000, // 30 seconds
  LAG_ALERT_THRESHOLD_MS: 5000,
  LAG_CRITICAL_THRESHOLD_MS: 30000,

  // Metrics
  METRICS_FLUSH_INTERVAL_MS: 60000, // 1 minute

  // Startup
  BUILD_INITIAL_INDEX: true,
  INITIAL_INDEX_SERVICES: 'all', // 'all' | 'up' | 'mock' | array of service IDs
});

export const PIPELINE_STATUS = Object.freeze({
  STOPPED: 'stopped',
  STARTING: 'starting',
  RUNNING: 'running',
  STOPPING: 'stopping',
  ERROR: 'error',
});

/**
 * Creates the search indexing pipeline
 */
export function createSearchIndexPipeline({
  config = PIPELINE_CONFIG,
  indexStore = null, // Will create default if not provided
  cdcProcessor = null,
  rebuilder = null,
  api = null,
  onStateChange = () => {},
  onMetric = () => {},
  onAlert = () => {},
  now = Date.now,
  setInterval = globalThis.setInterval,
  clearInterval = globalThis.clearInterval,
} = {}) {
  let state = PIPELINE_STATUS.STOPPED;
  let timers = {
    cdc: null,
    health: null,
    metrics: null,
    rebuild: null,
  };
  let startTime = null;

  // Create components if not provided
  const store = indexStore || createInMemorySearchIndexStore();
  const cdc = cdcProcessor || createCdcEventProcessor({
    indexStore: store,
    config: CDC_PROCESSOR_CONFIG,
    onEventProcessed: (evt) => onMetric({ type: 'cdc_processed', ...evt }),
    onEventFailed: (evt) => onMetric({ type: 'cdc_failed', ...evt }),
    onLagAlert: (alert) => onAlert({ type: 'index_lag', ...alert }),
  });
  const rebuild = rebuilder || createIndexRebuilder({
    indexStore: store,
    cdcProcessor: cdc,
    config: REBUILD_CONFIG,
    onProgress: (r) => onMetric({ type: 'rebuild_progress', ...r }),
    onComplete: (r) => onMetric({ type: 'rebuild_completed', ...r }),
    onError: (r, err) => onMetric({ type: 'rebuild_error', ...r, error: err.message }),
  });
  const searchApi = api || createSearchIndexApi({
    indexStore: store,
    cdcProcessor: cdc,
    rebuilder: rebuild,
    config: SEARCH_API_CONFIG,
    onMetric,
  });

  return {
    // Lifecycle
    async start() {
      if (state !== PIPELINE_STATUS.STOPPED) {
        return { success: false, reason: `already_${state}` };
      }

      state = PIPELINE_STATUS.STARTING;
      onStateChange(state);
      startTime = now();

      try {
        // Build initial index if configured
        if (config.BUILD_INITIAL_INDEX) {
          await buildInitialIndex();
        }

        // Start CDC processing
        if (config.CDC_ENABLED) {
          startCdcPolling();
        }

        // Start health monitoring
        startHealthMonitoring();

        // Start metrics flushing
        startMetricsFlushing();

        // Schedule rebuilds if enabled
        if (config.AUTO_REBUILD_ENABLED) {
          scheduleRebuilds();
        }

        state = PIPELINE_STATUS.RUNNING;
        onStateChange(state);

        return { success: true, startTime };
      } catch (err) {
        state = PIPELINE_STATUS.ERROR;
        onStateChange(state);
        return { success: false, error: err.message };
      }
    },

    async stop() {
      if (state === PIPELINE_STATUS.STOPPED) {
        return { success: true };
      }

      state = PIPELINE_STATUS.STOPPING;
      onStateChange(state);

      // Clear all timers
      for (const [name, timer] of Object.entries(timers)) {
        if (timer) {
          clearInterval(timer);
          timers[name] = null;
        }
      }

      // Shutdown components
      // In a real implementation, we'd wait for in-flight operations

      state = PIPELINE_STATUS.STOPPED;
      onStateChange(state);

      return { success: true, uptimeMs: now() - startTime };
    },

    // Status
    getState() {
      return state;
    },

    getUptime() {
      return startTime ? now() - startTime : 0;
    },

    // Component access
    getStore() { return store; },
    getCdcProcessor() { return cdc; },
    getRebuilder() { return rebuild; },
    getApi() { return searchApi; },

    // Operations
    async triggerCdcBatch(options = {}) {
      return cdc.processBatch(options);
    },

    async triggerBackfill(options = {}) {
      return cdc.runBackfill(options);
    },

    async triggerRebuild(type = 'full', options = {}) {
      if (type === 'incremental') {
        return rebuild.startIncrementalRebuild(options);
      }
      return rebuild.startFullRebuild(options);
    },

    async triggerSchemaMigration(targetVersion, migrationFn, options = {}) {
      return rebuild.startSchemaMigrationRebuild(targetVersion, migrationFn, options);
    },

    // Health and metrics
    getHealth() {
      return searchApi.getHealth();
    },

    getMetrics() {
      return searchApi.getMetrics();
    },

    getStatistics() {
      return searchApi.getStatistics();
    },

    // Configuration
    getConfig() {
      return { ...config };
    },

    updateConfig(updates) {
      Object.assign(config, updates);
      // Apply config changes to components
      if (updates.CDC_POLL_INTERVAL_MS && timers.cdc) {
        clearInterval(timers.cdc);
        startCdcPolling();
      }
      if (updates.HEALTH_CHECK_INTERVAL_MS && timers.health) {
        clearInterval(timers.health);
        startHealthMonitoring();
      }
    },

    // Internal helpers for testing
    _buildInitialIndex: buildInitialIndex,
    _startCdcPolling: startCdcPolling,
    _startHealthMonitoring: startHealthMonitoring,
    _startMetricsFlushing: startMetricsFlushing,
    _scheduleRebuilds: scheduleRebuilds,
  };

  // --- Internal Implementation ---

  async function buildInitialIndex() {
    const services = getInitialServices();
    if (services.length === 0) {
      console.warn('[SearchIndexPipeline] No services found for initial index build');
      return;
    }

    // Use the store's bulk upsert via the API
    const documents = [];
    for (const service of services) {
      const chunks = createServiceChunks(service);
      for (const chunk of chunks) {
        documents.push({
          docId: chunk.chunkId,
          content: chunk.text,
          metadata: {
            serviceId: chunk.serviceId,
            serviceTitle: chunk.serviceTitle,
            field: chunk.field,
            fieldLabel: chunk.fieldLabel,
            officialUrl: chunk.officialUrl,
            department: chunk.department,
          },
        });
      }
    }

    // Batch upsert
    const batchSize = 100;
    for (let i = 0; i < documents.length; i += batchSize) {
      const batch = documents.slice(i, i + batchSize);
      await store.bulkUpsert(batch);
    }

    onMetric({ type: 'initial_index_built', documentCount: documents.length, serviceCount: services.length });
  }

  function getInitialServices() {
    const services = [];

    if (config.INITIAL_INDEX_SERVICES === 'all' || config.INITIAL_INDEX_SERVICES === 'up') {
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
    }

    if (config.INITIAL_INDEX_SERVICES === 'all' || config.INITIAL_INDEX_SERVICES === 'mock') {
      for (const service of MOCK_SERVICES) {
        if (isApprovedService(service)) {
          services.push(service);
        }
      }
    }

    if (Array.isArray(config.INITIAL_INDEX_SERVICES)) {
      // Filter to specific service IDs
      return services.filter(s => config.INITIAL_INDEX_SERVICES.includes(s.id));
    }

    return services;
  }

  function startCdcPolling() {
    if (timers.cdc) clearInterval(timers.cdc);

    timers.cdc = setInterval(async () => {
      if (state !== PIPELINE_STATUS.RUNNING) return;

      try {
        const result = await cdc.processBatch({ limit: config.CDC_BATCH_SIZE });
        if (result.processed > 0 || result.failed > 0) {
          onMetric({ type: 'cdc_batch', ...result });
        }
      } catch (err) {
        onMetric({ type: 'cdc_batch_error', error: err.message });
        onAlert({ type: 'cdc_processing_error', error: err.message });
      }
    }, config.CDC_POLL_INTERVAL_MS);
  }

  function startHealthMonitoring() {
    if (timers.health) clearInterval(timers.health);

    timers.health = setInterval(() => {
      if (state !== PIPELINE_STATUS.RUNNING) return;

      const health = searchApi.getHealth();
      onMetric({ type: 'health_check', ...health });

      // Check for critical issues
      if (health.status === 'degraded') {
        for (const issue of health.issues || []) {
          if (issue.type === 'high_index_lag' && issue.lagMs > config.LAG_CRITICAL_THRESHOLD_MS) {
            onAlert({ type: 'critical_index_lag', lagMs: issue.lagMs, thresholdMs: config.LAG_CRITICAL_THRESHOLD_MS });
          }
        }
      }
    }, config.HEALTH_CHECK_INTERVAL_MS);
  }

  function startMetricsFlushing() {
    if (timers.metrics) clearInterval(timers.metrics);

    timers.metrics = setInterval(() => {
      if (state !== PIPELINE_STATUS.RUNNING) return;

      const metrics = searchApi.getMetrics();
      onMetric({ type: 'metrics_flush', ...metrics, timestamp: now() });
    }, config.METRICS_FLUSH_INTERVAL_MS);
  }

  function scheduleRebuilds() {
    if (timers.rebuild) clearInterval(timers.rebuild);

    // In production, use a proper cron library
    // For now, we just run daily at a fixed interval
    const dailyMs = 24 * 60 * 60 * 1000;
    timers.rebuild = setInterval(async () => {
      if (state !== PIPELINE_STATUS.RUNNING) return;

      try {
        if (config.REBUILD_TYPE === 'incremental') {
          await rebuild.startIncrementalRebuild();
        } else {
          await rebuild.startFullRebuild();
        }
      } catch (err) {
        onAlert({ type: 'scheduled_rebuild_failed', error: err.message });
      }
    }, dailyMs);
  }
}

/**
 * Creates a pipeline with default configuration and initial index
 */
export function createDefaultPipeline(overrides = {}) {
  return createSearchIndexPipeline({
    config: { ...PIPELINE_CONFIG, ...overrides },
  });
}

// Export singleton for global access
export const searchIndexPipeline = createDefaultPipeline();

export default {
  createSearchIndexPipeline,
  createDefaultPipeline,
  searchIndexPipeline,
  PIPELINE_CONFIG,
  PIPELINE_STATUS,
};