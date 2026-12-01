# Ward Public Works Budget-to-Outcome Explorer (#1412)

## Overview
Provides a ward-wise public works ledger linking official budget, tender, and work-order sources (including `sourceUrl`, `publicationDate`, and SHA-256 `documentHash`) to milestones and community verification.

## Architecture & Data Provenance
- **Service (`src/services/wardWorksBudgetOutcomeService.js`)**:
  - Reuses `sha256Hex` / `canonicalStringify` (`src/services/privacyIntegrityService.js`) and `safeHttpUrl` (`src/utils/safeContent.js`).
  - `getComparableSpendSummary` displays sanctioned vs reported spend ONLY when `spendScopeComparable === true`; otherwise explains why comparison is omitted.
  - `submitCommunityWorkVerification` marks field observations `isOfficialClaim: false` and rejects Aadhaar, emails, phone numbers, passwords, and OTPs (`hasForbiddenPII`).
  - `recordOfficialWorkCorrection` enforces `admin`/`maintainer` + jurisdiction authorization (`401`/`403`), appends to `correctionHistory`, recomputes `documentHash`, and logs to `WARD_WORKS_AUDIT_KEY`.
  - `generateDownloadableWardSummary` produces PII-free JSON & text ward summaries.
- **API (`api/_lib/handlers/ward-works-explorer.js`)**:
  - Registered at `/api/ward-works-explorer` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /summary`, `GET /audit-log`, `POST /verify`, `POST /correction`.
- **UI (`src/pages/WardWorksExplorerWorkspace.jsx`)**:
  - Routed at `/ward-works-explorer` and `/ward-budget-outcome` in `src/App.jsx`.

## Deployment, Monitoring & Rollback
- Purely additive route and handler; rolling back is a single commit revert without schema migrations.
