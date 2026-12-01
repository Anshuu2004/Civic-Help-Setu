# Search Indexing Pipeline with Replayable Change Data Capture

## Architecture Overview

This document describes the design and implementation of a replayable search indexing pipeline driven by database changes (CDC). The pipeline replaces request-time aggregation for large search datasets with a durable, replayable indexing system.

## Key Components

### 1. Search Index Store (`searchIndexStore.js`)
- Persistent, versioned index storage with schema versioning
- Supports multiple index versions for zero-downtime rebuilds
- Tombstone support for deletions
- Deduplication via content hashing

### 2. CDC Event Processor (`cdcEventProcessor.js`)
- Consumes change events from the change feed
- Applies changes to the search index with idempotency
- Handles schema migrations and backfills
- Tracks index lag metrics

### 3. Index Rebuilder (`indexRebuilder.js`)
- Full and incremental index rebuilds
- Blue-green deployment pattern for zero-downtime rebuilds
- Progress tracking and resumability
- Concurrency control for rebuilds running alongside reads

### 4. Search Index API (`searchIndexApi.js`)
- Query interface for the search index
- Metrics and health endpoints
- Admin operations (rebuild, backfill, lag check)

## Data Flow

```
Database Changes → Change Feed (changeEventStorage) → CDC Processor → Search Index Store
                                                              ↓
                                              Index Rebuilder ← (backfill/rebuild triggers)
                                                              ↓
                                                Search Queries → Search Index API
```

## Schema Versioning

- Each index has a `schemaVersion` field
- Schema migrations are applied during backfill/rebuild
- Multiple index versions can coexist during blue-green rebuilds

## Tombstones

- Deleted records emit tombstone entries in the index
- Tombstones prevent resurrection during replay
- Tombstones are compacted during rebuilds

## Backfills

- Triggered by schema version changes or manual admin action
- Process change events in chronological order
- Idempotent: can be safely restarted
- Progress tracked via checkpoint

## Deduplication

- Content-based deduplication using content hashes
- Idempotency keys prevent duplicate processing
- Same content → same index entry

## Index Lag Measurement

- Lag = `now() - latestIndexedChangeTimestamp`
- Exported as metric for alerting
- Target: < 5 seconds under normal load

## Zero-Downtime Rebuilds

- Blue-green pattern: build new index version alongside active
- Atomic swap on completion
- Readers see consistent view throughout

## Acceptance Criteria

1. ✅ Index lag is measurable and exported as metric
2. ✅ Rebuilds can run alongside reads (blue-green)
3. ✅ Deleted/changed records converge correctly after replay
4. ✅ Schema versions supported
5. ✅ Tombstones prevent resurrection
6. ✅ Backfills are idempotent and resumable
7. ✅ Deduplication prevents duplicate index entries

## Files to Create

1. `src/services/searchIndexStore.js` - Core index storage
2. `src/services/cdcEventProcessor.js` - CDC event processing
3. `src/services/indexRebuilder.js` - Index rebuild engine
4. `src/services/searchIndexApi.js` - Query and admin API
5. `src/services/searchIndexPipeline.js` - Main orchestration
6. Tests for each component
7. Documentation updates

## Integration Points

- Uses existing `changeEventStorage` for change feed
- Uses existing `hybridRetrievalService` for chunking/embedding
- Uses existing `distributedCache` for caching query results
- Uses existing `retentionCompactor` for tombstone patterns
- Integrates with `eventOutbox` for reliable event delivery

## Configuration

```javascript
const SEARCH_INDEX_CONFIG = {
  SCHEMA_VERSION: 2,
  SUPPORTED_VERSIONS: [1, 2],
  MAX_INDEX_LAG_MS: 5000,
  REBUILD_BATCH_SIZE: 100,
  BACKFILL_BATCH_SIZE: 50,
  TOMBSTONE_TTL_MS: 30 * 24 * 60 * 60 * 1000, // 30 days
  DEDUP_WINDOW_MS: 24 * 60 * 60 * 1000, // 24 hours
};
```

## Metrics

- `search_index_lag_ms` - Current index lag
- `search_index_documents` - Total indexed documents
- `search_index_tombstones` - Active tombstones
- `search_index_rebuild_status` - Rebuild progress
- `search_index_cdc_processed` - Events processed
- `search_index_cdc_failed` - Failed events
- `search_index_backfill_progress` - Backfill progress

## Threat Model

| Threat | Mitigation |
|--------|------------|
| Replay attacks | Idempotency keys + content hashing |
| Index corruption | Blue-green rebuilds + validation |
| Data loss | Durable change feed + checkpoint |
| PII leakage | Content hashing without raw data |
| Denial of service | Rate limiting + batch size limits |

## Rollout Plan

1. Deploy pipeline in shadow mode (writes to secondary index)
2. Validate lag metrics and correctness
3. Switch primary index to CDC pipeline
4. Enable rebuild/backfill operations
5. Monitor and alert on lag

## Rollback Strategy

- Keep previous index version during rebuild
- Immediate switch back on failure
- Change feed replay for catch-up