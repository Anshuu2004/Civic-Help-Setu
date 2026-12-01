# Unified Government Certificate Application Readiness Checker (#1400)

## Architecture
Extends Civic Help Setu's existing `buildReadinessQuestionnaire` and `evaluateReadiness` (`src/services/applicationReadinessCheckerService.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/certificateReadinessService.js`
  - Covers Birth, Death, Income, Domicile, Caste, and Residence certificates across configurable state/ULB jurisdictions (`IN-DL`, `IN-KA`, `IN-UP`) with conditional requirements (`isRentedResidence`, `isMinor`, `isDelayedOver1Year`, `isMarriedWoman`).
  - Explicitly flags unknown/unindexed certificate-jurisdiction pairs as `UNVERIFIED_JURISDICTION_RULE`.
- **API Handler**: `api/_lib/handlers/certificate-readiness.js` registered under `"certificate-readiness"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/CertificateReadinessWorkspace.jsx` mounted at `/certificate-readiness` and `/readiness-checker` with file-free checklist completion and print support.

## Data Provenance & Privacy-by-Design
- **Official Rules vs. Citizen Inputs**: Every verified rule includes `sourceUrl`, `jurisdiction`, `effectiveDate`, and `lastVerifiedAt`.
- **File-Free & Zero-PII**: Never uploads files or collects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, or biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for rule updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `certificate_rule_updated` audit events.
- **Rollback**: Remove `"certificate-readiness"` from `api/[...path].js` and `/certificate-readiness` / `/readiness-checker` from `src/App.jsx`.
