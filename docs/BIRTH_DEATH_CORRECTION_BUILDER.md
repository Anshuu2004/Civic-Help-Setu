# Birth and Death Record Correction Case Builder (#1404)

## Architecture
Extends Civic Help Setu's existing `DELAYED_REGISTRATION_TIERS` and `UP_REGISTRATION_AUTHORITIES` (`src/services/upBirthDeathRegistrationService.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/birthDeathCorrectionCaseService.js`
  - Classifies correction requests (`clerical_spelling`, `parent_details`, `date_or_place`, `delayed_registration`), identifies competent registrars with `sourceUrl`, `affidavitAndFeeSourceUrl`, `effectiveDate`, and `lastVerifiedAt` (marking unknown jurisdictions `Unverified`), preserves event chronology, generates printable application packets, and includes an explicit legal-review disclaimer.
- **API Handler**: `api/_lib/handlers/birth-death-correction.js` registered under `"birth-death-correction"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/BirthDeathCorrectionWorkspace.jsx` mounted at `/birth-death-correction` and `/civil-record-correction`.

## Data Provenance & Privacy-by-Design
- **Official Rules vs. Citizen Inputs**: Competent registrar and fee rules carry `sourceUrl`, `effectiveDate`, and `lastVerifiedAt`; unverified jurisdictions are flagged.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, OTPs, passwords, and biometrics (`400 pii_rejected`); redacts phone/email identifiers in printable packets.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for registrar source updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `registrar_source_updated` audit events.
- **Rollback**: Remove `"birth-death-correction"` from `api/[...path].js` and `/birth-death-correction` / `/civil-record-correction` from `src/App.jsx`.
