# Service Catalog Export with Field-Level Controls (#1594)

## Architecture
- **Domain Service** (`src/services/serviceCatalogExportService.js`):
  - Extends `getAllServices` (`serviceCatalog.js`) and CSV formula-injection neutralization (`privacyExportCsv.js`).
  - Separates `PUBLIC_EXPORT_FIELDS` from `ADMIN_ONLY_EXPORT_FIELDS` (`archived`, `internalNotes`, `maintainerOwner`, `reviewStatus`).
- **API Handler** (`api/_lib/handlers/service-catalog-export.js` registered at `/api/service-catalog-export`):
  - `GET /fields` lists allowed fields, `POST /export` validates field allowlists & roles (`400`/`403`) and returns JSON or CSV, and `GET /audit-log` requires `admin`/`maintainer` (`401`/`403`).
- **UI Workspace** (`src/pages/ServiceCatalogExportWorkspace.jsx`, routes `/catalog-export` & `/service-catalog-export`):
  - Accessible field-level checkboxes, format selector, and loading/empty/error/offline/retry states.

## Data Handling & Limitations
- **Provenance**: Catalog entries carry `official_record` provenance and `VERIFIED` / `UNVERIFIED` status based on `officialUrl` and `lastVerifiedAt`.
- **CSV Safety**: Leading `=`, `+`, `-`, `@`, `\t`, `\r` characters are prefixed with `'` to prevent spreadsheet formula injection.
- **Limitations**: Exports project only allowlisted fields; PII filters and sensitive keys are rejected (`400 pii_rejected`).

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Monitor `403` restricted-field attempts and `400` invalid-field requests via `GET /audit-log`.
- **Rollback**: Remove `"service-catalog-export"` from `api/[...path].js` and `/catalog-export` routes from `src/App.jsx`, or revert the feature commit.
