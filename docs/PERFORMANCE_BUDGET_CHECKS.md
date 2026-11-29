# Application Performance Budget and Regression Checks (#1588)

## Architecture
- **Domain Service** (`src/services/performanceBudgetService.js`):
  - Extends `SLO_TIER` (`featureAvailabilitySloService.js`) with declarative budgets for `initial_bundle_gzip_kb`, `route_chunk_gzip_kb`, `api_p95_latency_ms`, `lcp_ms`, and `cls_score`.
  - Detects both absolute budget overruns and `>15%` regressions against baseline measurements, returning `passed`, `warning`, or `blocked`.
- **API Handler** (`api/_lib/handlers/performance-budget-checks.js` registered at `/api/performance-budget-checks`):
  - `GET /budgets` and `POST /check` evaluate submitted metrics; `POST /budgets` and `GET /audit-log` enforce authentication (`401`) and `admin`/`maintainer` roles (`403`).
- **UI Workspace** (`src/pages/PerformanceBudgetWorkspace.jsx`, routes `/performance-budget` & `/performance-checks`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Configured budgets are tagged `official_record`; unconfigured custom metrics are flagged `UNVERIFIED` (`citizen_entered`).
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.
- **Limitations**: Evaluates submitted build/telemetry metrics deterministically; CI integration should pass bundle/Lighthouse measurements to `POST /api/performance-budget-checks/check`.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min); `warningRatio` must be in `(0, 1)`.
- **Maintenance & Monitoring**: Review `blocked` gate runs and `403` budget-update denials via `GET /audit-log`.
- **Rollback**: Remove `"performance-budget-checks"` from `api/[...path].js` and `/performance-budget` routes from `src/App.jsx`, or revert the feature commit.
