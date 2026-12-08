# Geo-sharded nearby-service discovery (#1240)

Engine: `src/services/geoShardedDiscoveryService.js`. Tests: `src/services/geoShardedDiscoveryService.test.js`.

The engine is a pure, in-process library. It answers "which offices or facilities are within R km of this point, nearest first" without scanning every record, and it is written so the same cell and shard scheme can later be backed by a real store. It adds no UI and no storage.

## What exists already and how this fits

- `src/data/locationOffices.js` holds office records with `coordinates: { lat, lng }`.
- `src/services/locationService.js` ranks offices with a haversine scan over the loaded list. That is fine for hundreds of records and is left unchanged.
- Several services carry their own haversine helper (`drinkingWaterPointService`, `streetlightClusteringEngine`, `reliefForecastEngine`, ...). This module exports `haversineMeters` but does not rewire them.
- `buildOfficeDiscoveryIndex(offices, options)` is the integration point: it indexes any list of records that follow the office shape, skips records without valid coordinates and returns the skip count. Wiring the Nearby Offices page to it is a follow-up and is not part of this change.

## Design

### Cells and the size ladder
Cells are standard base-32 geohash cells, so keys are compatible with any geohash tooling and prefixes nest.

| Precision | Cell width x height (equator) | Typical use |
| --- | --- | --- |
| 1 | 5000 km x 5000 km | not used |
| 2 | 1250 km x 625 km | shard (default) |
| 3 | 156 km x 156 km | shard (large deployments) |
| 4 | 39 km x 19.5 km | coarse log cell |
| 5 | 4.9 km x 4.9 km | privacy snap |
| 6 | 1.2 km x 0.6 km | dense city leaf |
| 7 | 153 m x 153 m | |
| 8 | 38 m x 19 m | |
| 9 | 4.8 m x 4.8 m | default maximum depth |

East-west width shrinks with the cosine of latitude. The ladder is exported as `CELL_SIZE_LADDER`.

### Shards and routing
The first `shardPrecision` characters (default 2) of a point's geohash are its shard id. `routeShard(shardId, nodeIds, replicas)` assigns shards to nodes with rendezvous (highest random weight) hashing, so the mapping is deterministic, needs no coordination and moves only the shards of a node that is added or removed.

### Hot-cell splitting
Each shard is an adaptive trie. A leaf holding more than `splitThreshold` points (default 256) splits into up to 32 child cells, recursively, down to `maxPrecision`. A city shard therefore becomes many small leaves while a rural shard stays one leaf. Removals merge a subtree back into one leaf once it holds `splitThreshold / 2` points or fewer. `stats()` lists shards with point count, leaf count and depth, and flags shards above `hotShardThreshold` (default 50 000) so operators can move or re-shard them.

### Radius queries and exact recall
Recall does not rely on "visit the 8 neighbours". A query builds a latitude/longitude window that contains the whole search circle (`queryWindow`):

- latitude span is `r / R` exactly;
- longitude span is `asin(sin r / cos lat)`, the true east-west extent of a spherical cap, not a linear approximation;
- a circle that reaches a pole covers every longitude;
- a window that crosses the antimeridian is split into two intervals inside [-180, 180];
- a 1e-9 degree margin absorbs floating point at cell borders.

Every shard and cell whose bounds intersect the window is visited, and every candidate is checked with the exact haversine distance. Because the window is a superset of the circle, no in-radius point can be missed, in any cell, near a pole or across the antimeridian.

### Bounded fan-out
A query touches at most `maxFanout` shards (default 64), nearest first. `maxRadiusKm` (default 500) is enforced, which keeps ordinary queries to a handful of shards. If a query would need more shards (for example a large radius at a pole where every longitude column is in range), the response has `meta.truncated: true`. Truncated results are still correct for the shards searched, but recall is no longer guaranteed, so callers should treat it as degraded. Limits are validated: `limit` 1..100 by default.

### Ranking and paging
Results sort by distance in metres rounded to a millimetre, then by id (plain string order), so ties are deterministic regardless of insertion order. Paging uses a keyset cursor that holds a distance and an id. It contains no coordinates. The cursor excludes everything at or before that position, so tied results neither repeat nor disappear between pages.

### Distributed execution
`searchDistributed(index, query, { nodeIds, replicas, retries, maxConcurrency, runShard })` runs one call per shard through an injectable `runShard(nodeId, shardId, query)`. Each shard is tried on its replicas in rendezvous order with `retries` extra attempts per replica. A shard that fails everywhere is listed in `meta.failedShards` and the response is `degraded: true` instead of failing the whole search. Concurrency per search is bounded by `maxConcurrency`. The default `runShard` reads the local index, so a real deployment only has to supply a network call.

## Threat model
- **User location exposure.** The raw query coordinates are used for distance only. `onEvent` receives a coarse cell (precision `logPrecision`, default 4, about 39 km x 20 km), the radius, counts and timing. Neither events nor cursors contain latitude or longitude. Callers can also pass `snapPrecision` to snap the query to a cell centre before ranking, which trades distance accuracy for minimised precision. Callers must not log the request body themselves.
- **Resource exhaustion.** Radius, limit and fan-out are capped; invalid input raises `GeoDiscoveryError` with a code.
- **Tampered cursor.** A malformed cursor is rejected. A forged valid cursor only moves the page window over results the caller could already query.
- **Data ownership.** Records and their coordinates are owned by the office directory data; this index holds references and can be rebuilt from it at any time.

## Failure modes
| Failure | Behaviour |
| --- | --- |
| Node down | Next replica serves the shard; no degradation if a replica answers. |
| Transient error | Retried `retries` times per replica. |
| All replicas of a shard fail | `degraded: true`, shard in `failedShards`, other shards still returned. |
| Query needs more than `maxFanout` shards | `truncated: true`, nearest shards searched. |
| Records without valid coordinates | Skipped by the adapter and counted. |

## Capacity and targets
Targets are for the in-process engine on a developer machine and are asserted in tests:

- 100 000 points build in well under 10 s.
- A 2 km radius query on a dataset that mixes a dense city and sparse countryside scans fewer than 2 000 candidates (2% of the data) and averages under 50 ms.
- Radius queries return exactly the brute-force haversine result (recall 100%) across dense-city, sparse-rural, antimeridian, polar and global-uniform datasets, with both small and large split thresholds.

Memory is one small entry object per point plus the trie nodes. Numbers for a deployed store are not measured here.

## Metrics and alerts (to wire when deployed)
Emit from `onEvent`: `shards`, `cellsVisited`, `candidatesScanned`, `inRadius`, `results`, `truncated`, `durationMs`. Suggested alerts: p95 `durationMs` above target, any sustained `truncated` rate, `candidatesScanned / points` rising (cells too coarse), a shard in `stats().hotShards`, `degraded` responses.

## Rollout and rollback
The module is additive and unused by existing pages, so merging it changes no behaviour. To adopt it, build the index from the office list at start-up, shadow-compare its results with the current `locationService` ranking, then switch the Nearby Offices page behind a flag. Rolling back is turning the flag off; there is no data migration because the index is derived and rebuildable.

## Not covered here
A deployed multi-node store, network transport, persistence, real production latency and capacity numbers, UI wiring and alert configuration are not part of this change.
