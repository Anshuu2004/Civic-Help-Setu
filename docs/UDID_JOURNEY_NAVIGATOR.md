# Disability Certificate and UDID Journey Navigator (#1403)

## Architecture
Built using Civic Help Setu's `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), serverless API router (`api/[...path].js`), and lazy-loaded workspace pattern (`src/App.jsx`):

- **Domain Service**: `src/services/udidJourneyNavigatorService.js`
  - Provides jurisdiction-aware guidance across 5 UDID stages (`new_application`, `assessment_appointment`, `correction_request`, `renewal`, `appeal_preparation`) with official `sourceUrl`, `guidelinesUrl`, `effectiveDate`, and `lastVerifiedAt` (marking unknown jurisdictions `Unverified`).
  - Enforces an explicit no-diagnosis / no-eligibility-inference boundary (`NO_DIAGNOSIS_DISCLAIMER`).
  - Supports a privacy-safe status diary (`addDiaryEntry`) using `local-ref:<id>` or `http/https` references and a correction/renewal/appeal draft builder (`prepareCorrectionDraft`).
- **API Handler**: `api/_lib/handlers/udid-journey-navigator.js` registered under `"udid-journey-navigator"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/UdidJourneyNavigatorWorkspace.jsx` mounted at `/udid-journey-navigator` and `/disability-certificate`.

## Data Provenance & Privacy-by-Design
- **No Medical Diagnosis**: Never infers clinical diagnosis or disability percentage.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for jurisdiction rule updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `udid_jurisdiction_rule_updated` audit events.
- **Rollback**: Remove `"udid-journey-navigator"` from `api/[...path].js` and `/udid-journey-navigator` / `/disability-certificate` from `src/App.jsx`.
