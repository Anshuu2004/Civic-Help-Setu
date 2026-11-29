# Admin Source Citation Checker for Service Records (#1592)

## Architecture
- **Domain Service** (`src/services/adminSourceCitationCheckerService.js`):
  - Extends `getVerificationFreshness` (`sourceVerificationService.js`) and `getAllServices` (`serviceCatalog.js`).
  - Validates `sourceUrl` / `officialUrl`, government domain patterns (`.gov.in`, `.nic.in`, `.gov`, `.ac.in`, `.edu.in`, `.org.in`), `jurisdiction`, `effectiveDate`, and `lastVerifiedAt`.
- **API Handler** (`api/_lib/handlers/admin-source-citation-checker.js` registered at `/api/admin-source-citation-checker`):
  - Enforces authentication (`401`) and `admin`/`reviewer`/`maintainer` role authorization (`403`) on `GET /`, `POST /review`, and `GET /audit-log`, plus rate limiting (`429`) and PII rejection (`400`).
- **UI Workspace** (`src/pages/AdminSourceCitationCheckerWorkspace.jsx`, routes `/admin/citation-checker` & `/admin-citation-checker`):
  - Responsive, accessible admin UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance**: Audit findings are tagged `official_record`; missing metadata is flagged `UNVERIFIED` / `missing_or_invalid`.
- **Limitations**: Domain pattern matching flags non-`.gov`/`.nic` domains for human review (`needs_review`) rather than blocking valid statutory bodies on custom domains; admins can explicitly approve them with source metadata.
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs store only actor IDs, roles, service IDs, and decisions.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Review `criticalCount` and `needsReviewCount` regularly and monitor `403` denials via `GET /audit-log`.
- **Rollback**: Remove `"admin-source-citation-checker"` from `api/[...path].js` and `/admin/citation-checker` routes from `src/App.jsx`, or revert the feature commit.
