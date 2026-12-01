# Admin Bulk-Edit Preview with Per-Record Validation (#1574)

## Overview
Provides a dry-run bulk-edit preview with per-record validation and field-level diffs before modifying any Civic Help Setu service catalog entries, followed by confirmed, re-validated application and batch rollback.

## Architecture
- **Service (`src/services/bulkEditPreviewService.js`)**:
  - `previewBulkCatalogEdit` validates every `{ serviceId, updates }` record independently (existence, role & jurisdiction authorization, editable fields allowlist, HTTP/HTTPS URL checks, zero-PII checks) and returns field-level `before → after` diffs (`liveCatalogMutated: false`).
  - `applyBulkEditPreview` re-validates all records server-side/at the service boundary, requires `confirmed: true` and a PII-free `changeReason`, snapshots previous values, and records `BULK_EDIT_AUDIT_KEY`.
  - `rollbackBulkEditBatch` restores pre-edit values for a batch ID.
- **API (`api/_lib/handlers/bulk-edit-preview.js`)**:
  - Registered at `/api/bulk-edit-preview` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /preview`, `POST /apply`, `POST /rollback`.
- **UI (`src/pages/BulkEditPreviewWorkspace.jsx`)**:
  - Routed at `/bulk-edit-preview` and `/admin/bulk-edit-preview` in `src/App.jsx`.

## Data Handling & Limitations
- Rejects personal data (emails, phone numbers, 12-digit IDs) in both edited fields and `changeReason` (`pii_rejected`).
- Persists catalog updates and audit logs to `localStorage` in the browser and falls back to in-memory storage in serverless/SSR environments.
