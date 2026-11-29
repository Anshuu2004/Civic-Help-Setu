# Stale-Data Alerts with Configurable Verification Windows (#1593)

## Architecture
- **Domain Service** (`src/services/staleDataAlertService.js`):
  - Extends `TRUST_DISCLAIMER` (`dataFreshnessTrustService.js`) and `getAllServices` (`serviceCatalog.js`).
  - Evaluates record freshness against configurable `warningDays`, `staleDays`, and `criticalDays` windows per category (`service_guides`, `office_contacts`, `fee_and_deadline_rules`).
- **API Handler** (`api/_lib/handlers/stale-data-alerts.js` registered at `/api/stale-data-alerts`):
  - `GET /` scans records, `GET /windows` lists configured windows, `POST /citizen-tip` accepts authenticated citizen tips (`401`/`400`), and `POST /windows`, `POST /reverify`, `GET /audit-log` enforce `admin`/`maintainer`/`reviewer` roles (`403`).
- **UI Workspace** (`src/pages/StaleDataAlertsWorkspace.jsx`, routes `/stale-alerts` & `/stale-data-alerts`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Official verification windows and alerts are tagged `official_record`; citizen-reported staleness tips are tagged `citizen_entered` and never auto-modify official records.
- **Missing Timestamps**: Records without a valid `lastVerifiedAt` are flagged `UNVERIFIED` / `critical_stale`.
- **Privacy-by-Design**: Aadhaar, PAN, OTPs, and passwords are rejected (`400 pii_rejected`); audit logs exclude PII.

## Configuration, Maintenance & Rollback
- **Configuration**: Thresholds must satisfy `1 <= warningDays < staleDays < criticalDays <= 730`.
- **Maintenance & Monitoring**: Monitor `critical_stale` counts, `403` denials, and citizen tip queues via `GET /audit-log`.
- **Rollback**: Remove `"stale-data-alerts"` from `api/[...path].js` and `/stale-alerts` routes from `src/App.jsx`, or revert the feature commit.
