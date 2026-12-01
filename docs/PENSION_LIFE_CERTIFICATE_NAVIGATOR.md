# Pension Life-Certificate and Annual Verification Navigator (#1401)

## Architecture
Extends Civic Help Setu's existing `jeevanPramaanReadinessService.js`, `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/jeevanPramaanReadinessService.js`
  - Preserves all existing readiness, troubleshooting, Pramaan ID lookup, and export functions while adding `PENSION_CHANNEL_GUIDES`, `PROXY_HELPER_GUIDANCE`, `PENSION_PROVENANCE_RULES`, `NEVER_CLAIM_SUBMITTED_NOTICE`, `hasForbiddenPensionPII`, `authorizePensionAdmin`, and `PensionLifeCertificateNavigatorStore`.
- **API Handler**: `api/_lib/handlers/pension-life-certificate.js` registered under `"pension-life-certificate"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/PensionLifeCertificateWorkspace.jsx` mounted at `/pension-life-certificate` and `/jeevan-pramaan` with an accessible Large Text Mode toggle.

## Data Provenance & Privacy-by-Design
- **Never Claim Submitted**: Explicitly clarifies that Civic Help Setu is preparation/guidance only (`verificationSubmittedClaimed: false`).
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for provenance rule updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `pension_rule_updated` audit events.
- **Rollback**: Remove `"pension-life-certificate"` from `api/[...path].js` and `/pension-life-certificate` / `/jeevan-pramaan` from `src/App.jsx`.
