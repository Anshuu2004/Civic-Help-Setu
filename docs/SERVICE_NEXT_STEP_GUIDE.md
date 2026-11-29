# Rules-Based Next-Step Guide After Service Selection (#1591)

## Architecture
- **Domain Service** (`src/services/serviceNextStepRulesService.js`):
  - Extends `getServiceById` and `getAllServices` (`serviceCatalog.js`).
  - Evaluates deterministic rules (`verify_jurisdiction`, `gather_documents`, `choose_submission_channel`, `track_or_escalate`) against the selected service and citizen-entered context.
- **API Handler** (`api/_lib/handlers/service-next-step-guide.js` registered at `/api/service-next-step-guide`):
  - `GET /rules` and `POST /evaluate` provide rule-backed guidance; `POST /rules` and `GET /audit-log` enforce authentication (`401`) and `admin`/`maintainer`/`reviewer` roles (`403`).
- **UI Workspace** (`src/pages/ServiceNextStepGuideWorkspace.jsx`, routes `/next-step-guide` & `/service-next-steps`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Official service steps/documents are tagged `official_record`; citizen preparation state is tagged `citizen_entered`. Unverified document requirements are flagged `UNVERIFIED`.
- **Limitations**: Deterministic rules guide preparation and escalation without making binding eligibility determinations.
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Monitor `404` unknown service evaluations and `403` rule-update attempts via `GET /audit-log`.
- **Rollback**: Remove `"service-next-step-guide"` from `api/[...path].js` and `/next-step-guide` routes from `src/App.jsx`, or revert the feature commit.
