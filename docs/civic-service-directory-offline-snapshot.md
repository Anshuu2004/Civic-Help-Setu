# Civic Service Directory Offline Snapshot (#1906)

## Overview
Provides a deterministic, checksum-verified offline snapshot generator and local query engine for the Civic Help Setu service directory. Designed for rural CSC kiosks, low-bandwidth environments, and emergency continuity.

## Key Capabilities
- **Privacy-by-Default Sanitization**: Strips any non-public or session-specific fields before bundling.
- **Integrity Verification**: Uses deterministic FNV-1a checksums (`fnv1a-<hex>`) to detect truncation or tampering.
- **Freshness Lifecycle**: Classifies snapshots as `FRESH` (<= 14 days), `STALE` (15–45 days), `EXPIRED` (> 45 days), or `CORRUPTED`.
- **Offline Querying**: Supports local filtering by keyword, jurisdiction, and category without network calls.

## Verification
Run `npx vitest run src/services/civicServiceDirectoryOfflineSnapshotService.test.js`.
