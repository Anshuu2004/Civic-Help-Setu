# Citizen Application Lifecycle Integration Tests (#1585)

## Overview
`tests/citizen-application-lifecycle.integration.test.js` verifies the end-to-end citizen application lifecycle across real Civic Help Setu modules without mocking core business logic.

## Covered Lifecycle Stages
1. **Document Checklist Persistence (`src/services/checklistStorage.js` + `accessControl.js`)**:
   - Optimistic concurrency (`rev`) conflict detection.
   - Cross-user write/delete denial (`forbidden`).
2. **Draft Sync (`api/_lib/civicDraftSyncStore.js`)**:
   - Idempotent draft upsert and state persistence.
3. **Application Submission & Tracking (`src/services/trackingService.js`)**:
   - Application creation (`createApplication`), manual tracking (`addManualApplication`), duplicate reference guard (`DUPLICATE_APPLICATION`), document linking, citizen notes, pending-action resolution, and stage progression.
4. **Application Events API (`api/_lib/applicationEvents.js`)**:
   - Session authentication (`401` on missing token).
   - PII rejection (`400` when Aadhaar/PAN/sensitive keys are present).
   - Official acknowledgement event ingestion (`201`) and scoped retrieval (`200`).

## Running the Tests
```bash
npm test -- --run tests/citizen-application-lifecycle.integration.test.js
```
