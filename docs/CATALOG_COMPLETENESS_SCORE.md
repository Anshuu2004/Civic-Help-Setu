# Explainable Catalog Completeness Score (#1582)

## Architecture
- **Domain Service** (`src/services/catalogCompletenessScoreService.js`):
  - Extends `TRUST_DISCLAIMER` (`dataFreshnessTrustService.js`) and `getAllServices` (`serviceCatalog.js`).
  - Evaluates every service record on a transparent 100-point rubric (`official_source_citation`, `jurisdiction_and_department`, `procedural_steps`, `document_checklist`, `fees_and_timeline`), returning `score`, `tier` (`complete` / `partial` / `incomplete`), `missingFields`, and factor explanations.
- **API Handler** (`api/_lib/handlers/catalog-completeness-score.js` registered at `/api/catalog-completeness-score`):
  - `GET /` scores catalog records, while `POST /weights` and `GET /audit-log` enforce authentication (`401`) and `admin`/`maintainer` roles (`403`).
- **UI Workspace** (`src/pages/CatalogCompletenessWorkspace.jsx`, routes `/catalog-completeness` & `/completeness-score`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance**: Evaluations are tagged `official_record` and carry `TRUST_DISCLAIMER` (scores reflect catalog completeness, not government endorsement).
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.

## Configuration, Maintenance & Rollback
- **Configuration**: Rubric weights must sum to `100`; uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Track `incompleteCount` and `403` weight-update denials via `GET /audit-log`.
- **Rollback**: Remove `"catalog-completeness-score"` from `api/[...path].js` and `/catalog-completeness` routes from `src/App.jsx`, or revert the feature commit.
