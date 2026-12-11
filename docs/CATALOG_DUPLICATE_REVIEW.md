# Service Catalog Duplicate-Candidate Review Tool (#1580, #1953, #1973)

## Overview
The **Service Catalog Duplicate-Candidate Review Tool** provides an explainable, auditable maintainer workflow for flagging possible duplicate or near-duplicate civic service directory entries, comparing their key fields side-by-side, and requiring an explicit human decision before merging or retaining them without automatically deleting records.

## Architecture
- **Detector (`src/services/duplicateServiceDetector.js`)**:
  - Flags duplicate candidates using **stable identifiers** (`id`, `serviceCode`, `code`, `externalId`, `registryId`, `canonicalId`, `sourceRecordId`, normalized `slug`) and multi-field matching (`title`/`name`, `department`, `jurisdiction`, `description`/`shortDescription`, and `officialUrl`/`officialSources`).
  - Handles **missing identifiers** safely (`detectMissingIdentifiers`, `getStableRecordKey`) so records without IDs are still compared, warned in review UI, and never falsely matched or dropped.
  - Applies **false-positive guardrails** to avoid flagging distinct state/jurisdiction guides with different official portals or unrelated services sharing generic terms (e.g. `Birth Certificate` vs `Death Certificate`).
  - Builds structured **side-by-side field comparisons** (`buildFieldComparison`) and non-destructive merge plans (`mergeSourceAttributions`, `buildMergePreview`).
- **Service (`src/services/catalogDuplicateReviewService.js`)**:
  - Extends `duplicateServiceDetector.js` and reads catalog entries via `getAllServices` (`src/services/serviceCatalog.js`).
  - Computes an explainable **canonical-record recommendation** prioritizing valid official HTTP(S) URLs, verification timestamps (`lastVerified`), source attributions (`officialSources`, `sourceUrl`, `attribution`), description completeness, department metadata, and stable IDs.
  - Enforces **role & jurisdiction access controls** (`admin`, `maintainer`; non-admin maintainers are scoped to their matching jurisdiction) and **zero-PII** validation (`hasForbiddenPII`) on reviewer notes.
  - Requires **explicit human confirmation** (`confirmed: true`) before recording dismissals (`MARKED_DISTINCT`) or executing merges (`mergeDuplicateRecords`).
  - **Preserves source attribution and references on merge**: combines and deduplicates `officialSources` and `sourceAttributions`, records `mergedFromIds` and `aliases`, archives the secondary record (`archived: true`, `mergedIntoId: primaryId`, `deletedCount: 0`), and consolidates split correction feedback reports (`civicbridge_error_reports`) onto the primary record while keeping `originalServiceId`.
  - Records an **audit log** (`DUPLICATE_REVIEW_AUDIT_KEY`) for every review and merge transition (`PENDING`, `CONFIRMED_DUPLICATE`, `MARKED_DISTINCT`, `MERGED`).
- **API (`api/_lib/handlers/catalog-duplicate-review.js`)**:
  - Registered under `/api/catalog-duplicate-review` in `api/[...path].js`.
  - Rate-limited at `40 requests / 60s` per client IP.
  - Endpoints:
    - `GET /api/catalog-duplicate-review?threshold=0.6&status=ALL&jurisdiction=&search=`
    - `GET /api/catalog-duplicate-review?threshold=0.6&status=ALL&jurisdiction=&search=` is open: it returns catalogue data only.
    - `GET /api/catalog-duplicate-review/audit-log` (verified reviewer, see Permissions)
    - `POST /api/catalog-duplicate-review/review` (verified reviewer)
    - `POST /api/catalog-duplicate-review/merge` (verified reviewer, `confirmed: true`, preserves source attributions and never deletes records)
- **UI**:
  - `src/components/admin/DuplicateServiceDetectorPanel.jsx` (Admin `Duplicate Detection` tab).
  - `src/pages/CatalogDuplicateReviewWorkspace.jsx` (routed at `/catalog-duplicate-review` and `/duplicate-review` in `src/App.jsx`, both behind `<ProtectedRoute requiredRole="admin">`).
  - Both provide identifier-match and missing-ID warnings, side-by-side key field comparisons, feedback counts, canonical selection, merge preview, and human confirmation controls.

## Permissions (#1973)

Recording a decision or merging records changes the catalogue, so only an admin may do it.

- **Who is the reviewer:** always the signed-in account. The workspace takes the user from `useAuth()`
  and turns it into a reviewer with `reviewerFromUser` (`catalogDuplicateReviewService.js`), which
  uses `roleOf` from `src/services/accessControl.js`: exactly `"admin"` is an admin, anything else is a
  citizen. There is no role picker on the page. Before #1973 a "Reviewer role" dropdown let anyone
  choose "Maintainer" or "Admin" and merge records into `civicbridge_custom_services`.
- **Routes:** both workspace paths are wrapped in `<ProtectedRoute requiredRole="admin">`, like
  `/admin/imports`. A signed-out visitor is sent to sign in, and a citizen sees the access-restricted
  message.
- **Read-only view:** if the workspace is ever rendered for a non-admin, it says so and the decision,
  preview and merge buttons are disabled. The service still refuses the action
  (`authorizeDuplicateReviewer`).
- **API:** the handler verifies a Clerk session token (`Authorization: Bearer <token>`,
  `defaultVerifyDuplicateReviewer`) and reads the role and optional jurisdiction from the account's
  public metadata (`resolveRole`, so only `admin` or `citizen`). The `x-actor-role` and
  `x-actor-jurisdiction` headers and an `actor` in the body are ignored. Without a token the answer is
  401, with an invalid or expired token 401, for a citizen 403, and 503 when `CLERK_SECRET_KEY` is not
  set (it never falls back to trusting the request). Tests inject `verifyActor` through
  `createCatalogDuplicateReviewHandler`.
- `authorizeDuplicateReviewer` still accepts a `maintainer` role with a jurisdiction scope, for a
  future role. No account can have that role today (`roleService.js`), so in practice only admins
  review.

## Data Handling & Limitations
- Records are never automatically deleted (`deletedCount: 0`); merges archive the secondary record with a `mergedIntoId` reference.
- Reviewer notes reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Review states, catalog overrides, feedback consolidations, and audit logs persist in `localStorage` in the browser and fall back cleanly in serverless/SSR environments.
- Like every admin feature in this app, the browser checks stop mistakes and UI-only gating, but someone with developer tools can still edit `localStorage` (see `docs/ACCESS_CONTROL.md`). The API checks are enforced on the server.
- The Admin `Duplicate Detection` tab is already admin-only (`Admin.jsx`) and is unchanged.
