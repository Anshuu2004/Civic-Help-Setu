# Civic Public Notice Archive with Effective-Date Search (#1911)

## Architecture & Modular Integration
Extends Civic Help Setu's existing `RULE_STATUS`, `validateRuleTemporalRange`, and `resolveRuleStatus` (`src/services/temporalJurisdictionRetrievalService.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/publicNoticeArchiveService.js`
  - Stores versioned notices with `effectiveFrom`, `effectiveTo`, `supersedes`, `supersededBy`, `sourceFileUrl`, and `lastVerifiedAt`.
  - Anchors plain `YYYY-MM-DD` date queries to IST (`+05:30`) while supporting full ISO timestamps with timezone offsets (`parseAsOfTimestamp`).
  - Distinguishes `Current Active Guidance` from `Archived / Superseded Historical Notice` and flags overlapping effective-date ranges without supersession links (`hasOverlapUncertainty`).
- **API Handler**: `api/_lib/handlers/public-notice-archive.js` registered under `"public-notice-archive"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/PublicNoticeArchiveWorkspace.jsx` mounted at `/public-notice-archive` and `/notice-archive`.

## Data Handling, Limitations & Maintenance Ownership
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).
- **Least-Privilege Auth & Rate Limiting**: `40` requests/minute via `abuseGuard.js`; publishing notices and viewing audit logs require `CLERK_SECRET_KEY` authentication (`archivist`, `gazette_officer`, `operator`, `admin`) and matching jurisdiction.
- **Ownership & Rollback**: Civic Policy Archive Maintainers monitor `hasOverlapUncertainty` flags, `401/403` auth failures, and `notice_published` audit events. Rollback by removing `"public-notice-archive"` from `api/[...path].js` and `/public-notice-archive` / `/notice-archive` from `src/App.jsx`.
