# Submission Receipts with Reference & Next Steps (#1572)

## Overview
Issues verifiable submission receipts with deterministic reference numbers, SHA-256 tamper-evident digests, official portal links, and ordered next steps, while keeping personal citizen notes clearly separated.

## Architecture
- **Service (`src/services/submissionReceiptNextStepsService.js`)**:
  - Extends `generateReceiptSha256Digest` (`src/services/submissionReceiptService.js`) and `getAllServices` (`src/services/serviceCatalog.js`).
  - `issueSubmissionReceipt` creates a SHA-256 sealed receipt (`REC-...`) with official next steps and zero-PII enforcement (`hasForbiddenPII`).
  - `reissueSubmissionReceipt` provides recoverable void-and-reissue (`status: 'voided'`, `reissuedFromReceiptNumber`) gated by `admin`/`maintainer`/`officer` + jurisdiction checks, and logs to `RECEIPTS_AUDIT_KEY`.
- **API (`api/_lib/handlers/submission-receipts.js`)**:
  - Registered at `/api/submission-receipts` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /issue`, `POST /reissue`.
- **UI (`src/pages/SubmissionReceiptsWorkspace.jsx`)**:
  - Routed at `/submission-receipts` and `/receipts` in `src/App.jsx`.

## Data Handling & Limitations
- Uses opaque `applicationId` references and rejects emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists receipts and audit logs in `localStorage` (browser) or in-memory (serverless/SSR).
