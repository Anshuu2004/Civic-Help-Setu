# Service Catalog Duplicate-Candidate Review Tool (#1580)

## Overview
The **Service Catalog Duplicate-Candidate Review Tool** provides an explainable, auditable workflow for identifying and reviewing duplicate or near-duplicate civic service entries in Civic Help Setu without automatically deleting or mutating live catalog records.

## Architecture
- **Service (`src/services/catalogDuplicateReviewService.js`)**:
  - Extends `findDuplicateCandidates` and `setPairReviewStatus` from `src/services/duplicateServiceDetector.js` and reads catalog entries via `getAllServices` (`src/services/serviceCatalog.js`).
  - Computes an explainable **canonical-record recommendation** prioritizing valid official HTTP(S) URLs, verification timestamps (`lastVerified`), official source references (`sourceUrl`), description completeness, and department metadata.
  - Enforces **role & jurisdiction access controls** (`admin`, `maintainer`; non-admin maintainers are scoped to their matching jurisdiction).
  - Enforces **zero-PII** validation (`hasForbiddenPII`) on reviewer notes.
  - Records an **audit log** (`DUPLICATE_REVIEW_AUDIT_KEY`) for every status transition (`PENDING`, `CONFIRMED_DUPLICATE`, `MARKED_DISTINCT`).
- **API (`api/_lib/handlers/catalog-duplicate-review.js`)**:
  - Registered under `/api/catalog-duplicate-review` in `api/[...path].js`.
  - Rate-limited at `40 requests / 60s` per client IP.
  - Endpoints:
    - `GET /api/catalog-duplicate-review?threshold=0.6&status=ALL&jurisdiction=&search=`
    - `GET /api/catalog-duplicate-review/audit-log` (requires `x-actor-role: admin|maintainer`)
    - `POST /api/catalog-duplicate-review/review` (requires `x-actor-role` + optional `x-actor-jurisdiction`)
- **UI (`src/pages/CatalogDuplicateReviewWorkspace.jsx`)**:
  - Accessible workspace routed at `/catalog-duplicate-review` and `/duplicate-review` in `src/App.jsx`.
  - Includes filter controls, similarity threshold slider, loading/empty/error/retry states, side-by-side record comparison, canonical rationale, and PII-guarded reviewer notes.

## Data Handling & Limitations
- No catalog records are automatically deleted or merged (`catalogMutated: false`).
- Reviewer notes reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Review states and audit logs persist in `localStorage` in the browser and fall back to in-memory storage in serverless/SSR environments.
