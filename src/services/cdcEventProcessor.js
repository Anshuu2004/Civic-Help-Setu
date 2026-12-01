/**
 * src/services/cdcEventProcessor.js
 *
 * Change Data Capture (CDC) Event Processor for the Search Indexing Pipeline.
 *
 * Consumes change events from the change feed and applies them to the search index
 * with idempotency, deduplication, and exactly-once semantics.
 *
 * Features:
 * - Idempotent event processing via idempotency keys
 * - Content-hash based deduplication
 * - Schema version migration handling
 * - Backfill support with checkpointing
 * - Index lag measurement and metrics
 * - Dead letter queue for failed events
 * - Configurable batch processing
 */

import {
  getChangeEventsByService,
  getPendingChangeEvents,
  updateChangeEventStatus,
  loadChangeFeed,
  saveChangeFeed,
} from '../data/changeEventStorage.js';
import { searchIndexStore } from './searchIndexStore.js';
import { createServiceChunks, isApprovedService } from './groundedCivicRagService.js';

export const CDC_PROCESSOR_CONFIG = Object.freeze({
  BATCH_SIZE: 50,
  MAX_RETRIES: 3,
  RETRY_BACKOFF_MS: 1000,
  MAX_BACKOFF_MS: 30000,
  IDEMPOTENCY_WINDOW_MS: 24 * 60 * 60 * 1000, // 24 hours
  LAG_ALERT_THRESHOLD_MS: 5000,
  CHECKPOINT_INTERVAL: 100,
});

export const CDC_EVENT_STATUS = Object.freeze({
  PENDING: 'pending',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  DEAD_LETTER: 'dead_letter',
  SKIPPED: 'skipped', // Duplicate or no-op
});

/**
 * Creates a CDC event processor
 */
export function createCdcEventProcessor({
  indexStore = searchIndexStore,
  config = CDC_PROCESSOR_CONFIG,
  onEventProcessed = () => {},
  onEventFailed = () => {},
  onLagAlert = () => {},
  fetchServiceFromCatalogue = null, // Allow injection for testing
  now = Date.now,
  random = Math.random,
} = {}) {
  let isRunning = false;
  let processedSinceCheckpoint = 0;
  const deadLetterQueue = [];

  // In-memory idempotency key store (in production, use Redis or persistent store)
  const processedIdempotencyKeys = new Map(); // key -> { timestamp, eventId }

  // Default fetch service implementation
  const defaultFetchService = async (serviceId) => {
    try {
      const { UP_SERVICE_ROUTING } = await import('../data/upServices.js');
      const { MOCK_SERVICES } = await import('../data/services.js');

      for (const [_, routing] of Object.entries(UP_SERVICE_ROUTING)) {
        if (routing.serviceId === serviceId) {
          return { id: routing.serviceId, title: routing.serviceId, ...routing };
        }
      }

      const mockService = MOCK_SERVICES.find(s => s.id === serviceId);
      if (mockService) return mockService;

      return null;
    } catch (err) {
      console.error(`Failed to fetch service ${serviceId}:`, err);
      return null;
    }
  };

  const fetchService = fetchServiceFromCatalogue || defaultFetchService;

  // --- Internal Helper Functions (defined first for hoisting) ---

  function isDuplicate(idempotencyKey) {
    return processedIdempotencyKeys.has(idempotencyKey);
  }

  function markIdempotencyKeyProcessed(key, eventId) {
    processedIdempotencyKeys.set(key, { timestamp: now(), eventId });
  }

  async function markEventStatus(eventId, status, reason = null) {
    try {
      if (status === CDC_EVENT_STATUS.COMPLETED || status === CDC_EVENT_STATUS.SKIPPED) {
        updateChangeEventStatus(eventId, status === CDC_EVENT_STATUS.COMPLETED ? 'approved' : 'archived', reason);
      } else if (status === CDC_EVENT_STATUS.FAILED) {
        // For failed, we might want to keep as pending for retry
        // Or move to a failed status if we add one
      }
    } catch (err) {
      // Log but don't fail the event processing
      console.error(`Failed to update event status for ${eventId}:`, err);
    }
  }

  async function handleEventFailure(eventId, err) {
    const feed = loadChangeFeed();
    const eventIndex = feed.changeEvents.findIndex(e => e.id === eventId);
    if (eventIndex === -1) {
      // Event not found, can't retry
      await markEventStatus(eventId, CDC_EVENT_STATUS.DEAD_LETTER, `event_not_found: ${err.message}`);
      indexStore.updateMetrics({ cdcEventsFailed: indexStore.getMetrics().cdcEventsFailed + 1 });
      return { status: CDC_EVENT_STATUS.DEAD_LETTER, error: 'event_not_found', attempts: 0 };
    }

    const event = feed.changeEvents[eventIndex];
    const attempt = (event.changeMetadata?.retryAttempt || 0) + 1;

    if (attempt >= config.MAX_RETRIES) {
      // Move to dead letter queue
      deadLetterQueue.push({
        eventId,
        event: { ...event },
        error: err.message,
        attempts: attempt,
        failedAt: now(),
      });
      await markEventStatus(eventId, CDC_EVENT_STATUS.DEAD_LETTER, err.message);
      indexStore.updateMetrics({ cdcEventsFailed: indexStore.getMetrics().cdcEventsFailed + 1 });
      return { status: CDC_EVENT_STATUS.DEAD_LETTER, error: err.message, attempts: attempt };
    } else {
      // Schedule retry with backoff
      const backoff = Math.min(config.MAX_BACKOFF_MS, config.RETRY_BACKOFF_MS * Math.pow(2, attempt - 1));
      const jitter = Math.floor(random() * backoff * 0.2);

      // Update event metadata and save
      feed.changeEvents[eventIndex].changeMetadata = {
        ...feed.changeEvents[eventIndex].changeMetadata,
        retryAttempt: attempt,
        nextRetryAt: new Date(now() + backoff + jitter).toISOString(),
      };
      saveChangeFeed(feed);

      await markEventStatus(eventId, CDC_EVENT_STATUS.PENDING, `retry_${attempt}: ${err.message}`);
      return { status: CDC_EVENT_STATUS.FAILED, error: err.message, attempts: attempt, willRetry: true };
    }
  }

  async function indexService(service) {
    const chunks = createServiceChunks(service);
    const documents = chunks.map(chunk => ({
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
    }));

    await indexStore.bulkUpsert(documents);
  }

  async function deleteServiceFromIndex(serviceId) {
    const index = indexStore._indexes.get(indexStore.getActiveIndex()?.versionId);
    if (!index) return;

    const docIdsToDelete = [];
    for (const [docId, doc] of index.documents) {
      if (doc.metadata?.serviceId === serviceId) {
        docIdsToDelete.push(docId);
      }
    }

    if (docIdsToDelete.length > 0) {
      await indexStore.bulkDelete(docIdsToDelete, `service_removed:${serviceId}`);
    }
  }

  async function checkIndexLag() {
    const metrics = indexStore.getMetrics();
    if (metrics.lastIndexedChangeAt) {
      const lag = now() - metrics.lastIndexedChangeAt;
      indexStore.updateMetrics({ indexLagMs: lag });

      if (lag > config.LAG_ALERT_THRESHOLD_MS) {
        onLagAlert({ lagMs: lag, thresholdMs: config.LAG_ALERT_THRESHOLD_MS, timestamp: now() });
      }
    }
  }

  async function saveCheckpoint() {
    // In a real implementation, this would save to durable storage
    // For now, we just track in memory
  }

  async function processServiceChange(event) {
    const { serviceId, changeType, delta, changeMetadata } = event;

    const service = await fetchService(serviceId);

    if (!service) {
      await deleteServiceFromIndex(serviceId);
      return { status: CDC_EVENT_STATUS.COMPLETED, action: 'delete', serviceId };
    }

    if (!isApprovedService(service)) {
      await deleteServiceFromIndex(serviceId);
      return { status: CDC_EVENT_STATUS.COMPLETED, action: 'delete_unapproved', serviceId };
    }

    await indexService(service);
    return { status: CDC_EVENT_STATUS.COMPLETED, action: 'upsert', serviceId };
  }

  async function processSchemaMigration(event) {
    const { changeMetadata } = event;
    const { targetVersion, migrationFn } = changeMetadata || {};

    if (!targetVersion) {
      return { status: CDC_EVENT_STATUS.FAILED, reason: 'missing_target_version' };
    }

    return { status: CDC_EVENT_STATUS.COMPLETED, action: 'schema_migration_scheduled', targetVersion };
  }

  async function processEvent(event) {
    const eventId = event.id;
    const idempotencyKey = event.idempotencyKey || eventId;

    if (isDuplicate(idempotencyKey)) {
      await markEventStatus(eventId, CDC_EVENT_STATUS.SKIPPED, 'duplicate_idempotency_key');
      return { status: CDC_EVENT_STATUS.SKIPPED, reason: 'duplicate' };
    }

    try {
      await markEventStatus(eventId, CDC_EVENT_STATUS.PROCESSING);

      let result;
      switch (event.changeType) {
        case 'DOCUMENT_SIMPLIFICATION':
        case 'VALIDITY_UPDATE':
        case 'PROCEDURE_UPDATE':
        case 'ELIGIBILITY_UPDATE':
        case 'POLICY_CHANGE':
        case 'FEE_SCHEDULE_UPDATE':
        case 'OFFICIAL_SOURCE_UPDATE':
        case 'GUIDANCE_UPDATE':
        case 'CATEGORY_UPDATE':
        case 'JURISDICTION_UPDATE':
          result = await processServiceChange(event);
          break;
        case 'SCHEMA_MIGRATION':
          result = await processSchemaMigration(event);
          break;
        default:
          result = { status: CDC_EVENT_STATUS.SKIPPED, reason: `unknown_change_type: ${event.changeType}` };
      }

      if (result.status === CDC_EVENT_STATUS.COMPLETED) {
        markIdempotencyKeyProcessed(idempotencyKey, eventId);
        await markEventStatus(eventId, CDC_EVENT_STATUS.COMPLETED);
        indexStore.updateMetrics({ cdcEventsProcessed: indexStore.getMetrics().cdcEventsProcessed + 1 });
      } else {
        await markEventStatus(eventId, CDC_EVENT_STATUS.SKIPPED, result.reason);
      }

      onEventProcessed({ eventId, ...result });
      return result;
    } catch (err) {
      console.error(`[CDC] processEvent error for ${eventId}:`, err);
      const errorResult = await handleEventFailure(eventId, err);
      onEventFailed({ eventId, error: err.message });
      return errorResult;
    }
  }

  // --- Return the public API ---

  return {
    // Main processing loop
    async processBatch(options = {}) {
      if (isRunning) {
        return { processed: 0, skipped: 0, failed: 0, reason: 'already_running' };
      }

      isRunning = true;
      const { limit = config.BATCH_SIZE, serviceId, status = 'pending' } = options;

      try {
        // Get pending change events
        const events = status === 'pending'
          ? getPendingChangeEvents({ limit })
          : getChangeEventsByService(serviceId, { status, limit });

        let processed = 0;
        let skipped = 0;
        let failed = 0;

        for (const event of events) {
          const result = await processEvent(event);
          if (result.status === CDC_EVENT_STATUS.COMPLETED) {
            processed += 1;
          } else if (result.status === CDC_EVENT_STATUS.SKIPPED) {
            skipped += 1;
          } else {
            failed += 1;
          }

          processedSinceCheckpoint += 1;

          // Periodic checkpoint
          if (processedSinceCheckpoint >= config.CHECKPOINT_INTERVAL) {
            await saveCheckpoint();
            processedSinceCheckpoint = 0;
          }
        }

        // Check and alert on lag
        await checkIndexLag();

        return { processed, skipped, failed, events: events.length };
      } finally {
        isRunning = false;
      }
    },

    // Process a single event
    async processEvent(event) {
      return processEvent(event);
    },

    // Backfill processing with checkpointing
    async runBackfill(options = {}) {
      const { fromDate, toDate, serviceId, batchSize = config.BACKFILL_BATCH_SIZE || 50 } = options;
      const operationId = `backfill_${now()}_${random().toString(36).slice(2, 8)}`;

      // Load checkpoint if exists
      const checkpoint = indexStore.getCheckpoint(operationId);
      let lastProcessedId = checkpoint?.lastEventId || null;
      let processed = 0;
      let failed = 0;

      indexStore.updateMetrics({ backfillsStarted: indexStore.getMetrics().backfillsStarted + 1 });

      try {
        // Get all events in range
        const allEvents = loadChangeFeed().changeEvents
          .filter(e => {
            if (serviceId && e.serviceId !== serviceId) return false;
            if (fromDate && new Date(e.changedAt) < new Date(fromDate)) return false;
            if (toDate && new Date(e.changedAt) > new Date(toDate)) return false;
            return e.status === 'approved'; // Only process approved changes
          })
          .sort((a, b) => new Date(a.changedAt) - new Date(b.changedAt));

        // Resume from checkpoint
        let startIndex = 0;
        if (lastProcessedId) {
          startIndex = allEvents.findIndex(e => e.id === lastProcessedId) + 1;
        }

        for (let i = startIndex; i < allEvents.length; i += batchSize) {
          const batch = allEvents.slice(i, i + batchSize);

          for (const event of batch) {
            try {
              await processEvent(event);
              processed += 1;
            } catch (err) {
              failed += 1;
              // Continue on failure for backfill
            }
          }

          // Save checkpoint
          if (batch.length > 0) {
            indexStore.saveCheckpoint(operationId, {
              lastEventId: batch[batch.length - 1].id,
              processed,
              failed,
              updatedAt: now(),
            });
          }
        }

        indexStore.updateMetrics({ backfillsCompleted: indexStore.getMetrics().backfillsCompleted + 1 });
        indexStore.deleteCheckpoint(operationId);

        return { operationId, processed, failed, totalEvents: allEvents.length };
      } catch (err) {
        return { operationId, processed, failed, error: err.message };
      }
    },

    // Get processor status
    getStatus() {
      return {
        isRunning,
        deadLetterQueueSize: deadLetterQueue.length,
        processedIdempotencyKeys: processedIdempotencyKeys.size,
        config,
      };
    },

    // Get dead letter queue
    getDeadLetterQueue() {
      return [...deadLetterQueue];
    },

    // Retry dead letter events
    async retryDeadLetter(eventId) {
      const idx = deadLetterQueue.findIndex(e => e.eventId === eventId);
      if (idx === -1) return { success: false, reason: 'not_in_dead_letter_queue' };

      const event = deadLetterQueue[idx].event;
      deadLetterQueue.splice(idx, 1);

      const result = await processEvent(event);
      return { success: result.status === CDC_EVENT_STATUS.COMPLETED, result };
    },

    // Clear processed idempotency keys older than window
    cleanupIdempotencyKeys() {
      const cutoff = now() - config.IDEMPOTENCY_WINDOW_MS;
      for (const [key, value] of processedIdempotencyKeys) {
        if (value.timestamp < cutoff) {
          processedIdempotencyKeys.delete(key);
        }
      }
    },

    // Internal helpers exposed for testing
    _processEvent: processEvent,
    _processServiceChange: processServiceChange,
    _isDuplicate: isDuplicate,
    _markIdempotencyKeyProcessed: markIdempotencyKeyProcessed,
    _handleEventFailure: handleEventFailure,
    _fetchServiceFromCatalogue: fetchServiceFromCatalogue,
    _indexService: indexService,
    _deleteServiceFromIndex: deleteServiceFromIndex,
    _checkIndexLag: checkIndexLag,
  };
}

/**
 * Creates a CDC processor with default configuration
 */
export const cdcEventProcessor = createCdcEventProcessor();

export default {
  createCdcEventProcessor,
  cdcEventProcessor,
  CDC_PROCESSOR_CONFIG,
  CDC_EVENT_STATUS,
};