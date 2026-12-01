# Emergency Information Source Conflict Resolver (#1888)

## Overview
Resolves conflicting emergency advisories by authority tier (`NDMA_NATIONAL > SDMA_STATE > DISTRICT_COLLECTOR > COMMUNITY_REPORT`) and recency.

## Verification
Run `npx vitest run src/services/emergencySourceConflictResolverService.test.js`.
