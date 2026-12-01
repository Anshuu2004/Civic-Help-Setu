# Scheduled Publication for Verified Service Updates (#1575)

## Overview
Allows authorized maintainers and admins to stage verified Civic Help Setu service updates for a future `publishAt` timestamp without mutating the live catalog before the scheduled publication window.

## Architecture
- **Service (`src/services/scheduledPublicationService.js`)**:
  - `scheduleVerifiedServiceUpdate` validates that `publishAt` is strictly in the future, requires an official HTTP/HTTPS `sourceUrl` and a non-empty `changeSummary`, rejects PII (`hasForbiddenPII`), enforces `admin`/`maintainer` + jurisdiction authorization, and stores the staged record (`liveCatalogMutated: false`).
  - `cancelScheduledPublication` provides recoverable cancellation prior to publication.
  - `publishDueScheduledUpdates` applies staged updates whose `publishAt <= nowMs` to the catalog (`lastVerified`, `sourceUrl`, `updates`) and appends to `SCHEDULED_PUBLICATION_AUDIT_KEY`.
- **API (`api/_lib/handlers/scheduled-publication.js`)**:
  - Registered at `/api/scheduled-publication` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /schedule`, `POST /cancel`, `POST /publish-due`.
- **UI (`src/pages/ScheduledPublicationWorkspace.jsx`)**:
  - Routed at `/scheduled-publication` and `/scheduled-updates` in `src/App.jsx`.

## Data Handling & Limitations
- Staged summaries and field updates reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists to `localStorage` in browser sessions and falls back to in-memory storage in serverless/SSR environments.
