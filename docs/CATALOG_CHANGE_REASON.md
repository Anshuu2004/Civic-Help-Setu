# Admin Change-Reason for Catalog Updates (#1578)

## Overview
Adds a structured, validated **change-reason** workflow for Civic Help Setu service catalog updates, ensuring every update retains official source context, passes zero-PII checks, and is recorded in an auditable history log.

## Architecture
- **Service (`src/services/catalogChangeReasonService.js`)**:
  - Validates `category` (`policy_update`, `fee_or_sla_change`, `url_or_source_update`, `eligibility_correction`, `typo_or_clarity`, `other`), reason length (`8–300` chars), and zero-PII (`hasForbiddenPII`).
  - Enforces `admin`/`maintainer` authorization and maintainer jurisdiction scoping (`authorizeCatalogUpdater`).
  - Validates optional `sourceUrl` overrides via `safeHttpUrl` and records `CATALOG_CHANGE_REASON_LOG_KEY`.
- **Backward-Compatible Admin Hook (`src/services/adminService.js`)**:
  - `saveAdminService` preserves existing behavior when `changeReason` is omitted, and appends structured reason details to `addAuditLog` when `serviceData.changeReason` is provided.
- **API (`api/_lib/handlers/catalog-change-reason.js`)**:
  - Registered at `/api/catalog-change-reason` in `api/[...path].js` (`40 req/min` rate limit).
  - `GET /api/catalog-change-reason?serviceId=` returns services and change-reason history.
  - `POST /api/catalog-change-reason` applies an authorized catalog update with a validated change reason.
- **UI (`src/pages/CatalogChangeReasonWorkspace.jsx`)**:
  - Accessible workspace routed at `/catalog-change-reason` and `/change-reason` in `src/App.jsx`.

## Data Handling & Limitations
- Change reasons reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists to `localStorage` in the browser and falls back to in-memory storage in serverless/SSR environments.
