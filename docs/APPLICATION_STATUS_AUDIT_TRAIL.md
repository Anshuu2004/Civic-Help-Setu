# Citizen-Visible Audit Trail for Application Status Changes (#1573)

## Overview
Provides an append-only, citizen-visible audit trail for tracked civic applications, preserving a strict separation between official authority status transitions and citizen-entered tracking notes.

## Architecture
- **Service (`src/services/applicationStatusAuditService.js`)**:
  - `recordOfficialStatusChange` enforces `admin`/`maintainer`/`officer` + jurisdiction authorization, validates status enums and HTTP/HTTPS `sourceUrl`, rejects PII (`hasForbiddenPII`), and appends official entries (`isOfficial: true`).
  - `recordStatusCorrection` appends a superseding correction (`supersedesEntryId`) without deleting or mutating prior audit history.
  - `addCitizenStatusNote` records unofficial citizen notes (`isOfficial: false`, `EVENT_SOURCE.CITIZEN_NOTE`) with zero-PII enforcement.
  - `getCitizenVisibleAuditTrail` filters by `applicationId` and `sourceFilter` (`all`, `official`, `citizen_note`).
- **API (`api/_lib/handlers/application-status-audit.js`)**:
  - Registered at `/api/application-status-audit` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `POST /transition`, `POST /correction`, `POST /note`.
- **UI (`src/pages/ApplicationStatusAuditWorkspace.jsx`)**:
  - Routed at `/application-status-audit` and `/status-audit-trail` in `src/App.jsx`.

## Data Handling & Limitations
- Uses opaque `applicationId` references and rejects emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists to `localStorage` in browser sessions and falls back to in-memory storage in serverless/SSR environments.
