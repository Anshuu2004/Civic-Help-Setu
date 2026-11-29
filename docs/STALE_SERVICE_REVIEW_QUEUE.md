# Admin Review Queue for Stale Service Records (#1576)

## Overview
Provides a prioritized, auditable, and recoverable review queue for Civic Help Setu service records that have aged beyond verification thresholds or lack valid official source metadata.

## Architecture
- **Service (`src/services/staleServiceReviewQueueService.js`)**:
  - `evaluateServiceStaleness` classifies records into `critical`, `stale`, `aging`, or `fresh` based on `lastVerified` age (`DEFAULT_STALE_DAYS = 180`, `DEFAULT_AGING_DAYS = 90`) and valid HTTP/HTTPS official URLs.
  - `listStaleServiceQueue` sorts items by severity and supports filtering by `severity`, `status`, `jurisdiction`, `staleThresholdDays`, and `search`.
  - `resolveStaleServiceReview` supports recoverable actions (`reverified`, `snoozed`, `needs_update`, `reopen`), enforces `admin`/`maintainer` authorization + jurisdiction scoping, validates HTTP/HTTPS `sourceUrl`, rejects PII in notes, and records `STALE_QUEUE_AUDIT_KEY`.
- **API (`api/_lib/handlers/stale-service-review-queue.js`)**:
  - Registered at `/api/stale-service-review-queue` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /resolve`.
- **UI (`src/pages/StaleServiceReviewQueueWorkspace.jsx`)**:
  - Routed at `/stale-service-review-queue` and `/stale-review-queue` in `src/App.jsx`.

## Data Handling & Limitations
- Reviewer notes reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Queue decisions are recoverable via `reopen` and persist in `localStorage` (browser) or in-memory (serverless/SSR).
