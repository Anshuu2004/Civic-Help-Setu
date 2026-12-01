# Property-Tax Assessment Objection & Rebate Calculator (#1406)

## Architecture
Extends Civic Help Setu's existing `MUNICIPAL_PROPERTY_TAX_RULES` (`src/data/propertyTaxRulesData.js`) and `PropertyTaxDisputeGuideService` (`src/services/propertyTaxDisputeGuideService.js`), along with `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/propertyTaxObjectionCalculatorService.js`
  - Breaks down user-entered assessment values (`calculateAssessmentBreakdown`) using published municipality rate schedules with `sourceUrl`, `effectiveDate`, and `lastVerifiedAt`.
  - Explicitly flags missing/unverified rate data (`missingRateData: true`) rather than hard-coding guesses.
  - Enforces arithmetic boundaries (`coveredAreaSqM` > 0 and <= 100,000; `buildingAgeYears` 0..150; depreciation and rebate stacking caps).
  - Generates evidence checklists and objection drafts (`generateObjectionDossier`).
- **API Handler**: `api/_lib/handlers/property-tax-objection.js` registered under `"property-tax-objection"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/PropertyTaxObjectionWorkspace.jsx` mounted at `/property-tax-objection` and `/property-tax-calculator`.

## Data Provenance & Privacy-by-Design
- **Official Rules vs. Citizen Inputs**: Official municipal rate schedules carry `sourceUrl`, `effectiveDate`, and `lastVerifiedAt`; unverified ULBs are flagged `Unverified / Missing Rate Data`.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, OTPs, passwords, and biometrics (`400 pii_rejected`); redacts phone/email identifiers in objection drafts.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for municipal rate updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `400 invalid_assessment_input`, `401/403` authorization failures, and `municipal_rate_updated` audit events.
- **Rollback**: Remove `"property-tax-objection"` from `api/[...path].js` and `/property-tax-objection` / `/property-tax-calculator` from `src/App.jsx`.
