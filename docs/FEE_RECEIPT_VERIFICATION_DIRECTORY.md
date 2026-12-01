# Public Service Fee & Receipt Verification Directory (#1416)

## Overview
Provides a service- and jurisdiction-specific directory of published statutory fees, optional assistance caps, accepted official payment modes, receipt expectations, unofficial-payment warnings, and a moderated discrepancy reporting workflow.

## Architecture & Data Provenance
- **Official Dataset**: Extends `SERVICE_FEE_BREAKDOWNS` (`src/data/serviceFeeBreakdowns.js`) and `getAllServices` (`src/services/serviceCatalog.js`), retaining `effectiveDate`, `lastVerified`, and validated HTTP/HTTPS `officialUrl` links (`safeHttpUrl`). Unknown rules are marked `Unverified / Not listed`.
- **Service (`src/services/feeReceiptDirectoryService.js`)**:
  - `listFeeReceiptDirectory` merges official fee breakdowns and catalog services.
  - `evaluateUnofficialPaymentRisk` flags personal UPI, cash-without-receipt, and non-official payment channels.
  - `reportFeeOrReceiptDiscrepancy` validates inputs, rejects PII (`hasForbiddenPII` for Aadhaar, emails, phone numbers, passwords, OTPs), and marks reports `isOfficialClaim: false`.
  - `moderateFeeDiscrepancyReport` enforces `admin`/`maintainer`/`moderator` + jurisdiction authorization (`401`/`403`) and logs to `FEE_DIRECTORY_AUDIT_KEY`.
- **API (`api/_lib/handlers/fee-receipt-directory.js`)**:
  - Registered at `/api/fee-receipt-directory` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /reports`, `GET /audit-log`, `POST /report`, `POST /moderate`.
- **UI (`src/pages/FeeReceiptDirectoryWorkspace.jsx`)**:
  - Routed at `/fee-receipt-directory` and `/fee-directory` in `src/App.jsx`.

## Deployment, Monitoring & Rollback
- Purely additive route and handler; rolling back is a single commit revert without schema migrations.
- Discrepancy reports and audit logs persist in `localStorage` (browser) or in-memory (serverless/SSR) with zero PII stored.
