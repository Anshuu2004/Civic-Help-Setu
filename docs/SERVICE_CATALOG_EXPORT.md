# Service Catalog Export with Field-Level Controls (#1594)

## Architecture
- **Domain Service** (`src/services/serviceCatalogExportService.js`):
  - Extends `getAllServices` (`serviceCatalog.js`) and CSV formula-injection neutralization (`privacyExportCsv.js`).
  - Separates `PUBLIC_EXPORT_FIELDS` from `ADMIN_ONLY_EXPORT_FIELDS` (`archived`, `internalNotes`, `maintainerOwner`, `reviewStatus`).
- **API Handler** (`api/_lib/handlers/service-catalog-export.js` registered at `/api/service-catalog-export`):
  - `GET /fields` lists allowed fields, `POST /export` validates field allowlists & roles (`400`/`403`) and returns JSON or CSV, and `GET /audit-log` requires `admin`/`maintainer` (`401`/`403`).
- **UI Workspace** (`src/pages/ServiceCatalogExportWorkspace.jsx`, routes `/catalog-export` & `/service-catalog-export`):
  - Accessible field-level checkboxes, format selector, and loading/empty/error/offline/retry states.

## Exporting selected records (#1955)
- Pass `selectedIds` (an array of service ids) to `exportServiceCatalog`, or in the `POST /export` body, to export only those records. The UI workspace offers this as "Only the records I choose".
- Without `selectedIds` the export behaves as before and covers every record that matches the filters.
- An empty or malformed `selectedIds`, or one with more than `MAX_SELECTED_IDS` (1000) entries, is refused (`400`). Ids that cannot be exported, for example because they do not exist or the record is archived and the caller is not a maintainer, are listed in `missingIds`. If none can be exported the response is `404`.
- Records come back in catalog order, each once. The audit log stores only how many were selected, never the ids.
- Selected-records exports always include `officialUrl` and `lastVerifiedAt`. The built-in catalogue keeps these in `officialSources[].url` and `lastVerified`, and the export reads them from there.
- Every export returns `exportedAt` and a `notice` that the data may be out of date. The notice is not written into the CSV body, so the file stays a plain table.
- The page has a **Download** button that saves the generated export. The CSV file starts with a byte-order mark so spreadsheets read non-English text correctly, and the JSON file includes `exportedAt` and the notice. The on-page JSON preview shows only the first 5 records, and the page says so.
- In CSV, lists are joined with `; `, `jurisdiction` is written as readable text, and nested items use their `title` or `name`.

## Data Handling & Limitations
- **Provenance**: Catalog entries carry `official_record` provenance and `VERIFIED` / `UNVERIFIED` status based on `officialUrl` and `lastVerifiedAt`.
- **CSV Safety**: Leading `=`, `+`, `-`, `@`, `\t`, `\r` characters are prefixed with `'` to prevent spreadsheet formula injection.
- **Limitations**: Exports project only allowlisted fields; PII filters and sensitive keys are rejected (`400 pii_rejected`).

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Monitor `403` restricted-field attempts and `400` invalid-field requests via `GET /audit-log`.
- **Rollback**: Remove `"service-catalog-export"` from `api/[...path].js` and `/catalog-export` routes from `src/App.jsx`, or revert the feature commit.
