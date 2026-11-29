# Reversible Archive & Restore for Service Entries (#1579)

## Overview
Provides a reversible, auditable archive and restore workflow for Civic Help Setu service catalog entries while preserving official source URLs, verification timestamps, and existing `adminService` / `serviceCatalog` behavior.

## Architecture
- **Service (`src/services/serviceArchiveRestoreService.js`)**:
  - Reads catalog entries via `getAllServices({ includeArchived: true })` (`src/services/serviceCatalog.js`) and persists reversible `archived` state updates alongside `CUSTOM_SERVICES_KEY`.
  - Preserves all official source/verification metadata (`officialUrl`, `applyUrl`, `sourceUrl`, `lastVerified`).
  - Enforces **role & jurisdiction authorization** (`admin`, `maintainer`; non-admin maintainers scoped to matching jurisdiction).
  - Enforces **zero-PII** validation (`hasForbiddenPII`) and minimum reason length on archive actions.
  - Records an **audit log** (`ARCHIVE_AUDIT_LOG_KEY`) for every `ARCHIVE` and `RESTORE` transition.
- **API (`api/_lib/handlers/service-archive-restore.js`)**:
  - Registered under `/api/service-archive-restore` in `api/[...path].js`.
  - Rate-limited at `40 requests / 60s` per client IP.
  - Endpoints:
    - `GET /api/service-archive-restore?filter=all|active|archived&search=&jurisdiction=all`
    - `GET /api/service-archive-restore/audit-log` (requires `x-actor-role: admin|maintainer`)
    - `POST /api/service-archive-restore/archive`
    - `POST /api/service-archive-restore/restore`
- **UI (`src/pages/ServiceArchiveRestoreWorkspace.jsx`)**:
  - Accessible workspace routed at `/service-archive-restore` and `/archive-restore` in `src/App.jsx`.

## Data Handling & Limitations
- Archiving never deletes service records (`reversible: true`).
- Reasons reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- In browser sessions, updates persist in `localStorage`; in serverless/SSR environments without `localStorage`, updates use in-memory state.
