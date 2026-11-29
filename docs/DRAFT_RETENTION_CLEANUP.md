# Draft Data Retention Policy and Cleanup Job (#1595)

## Architecture
- **Domain Service** (`src/services/draftRetentionPolicyService.js`):
  - Extends existing retention patterns (`api/_lib/retentionCompactor.js`, `api/_lib/civicDraftSyncStore.js`, and `docs/DATA_RETENTION.md`).
  - Defines declarative TTL and grace-period policies (`application_drafts`, `grievance_drafts`, `abandoned_sync_drafts`).
  - Supports `dry-run` preview and `enforce` cleanup with `legalHold` / `activeDispute` exemptions.
- **API Handler** (`api/_lib/handlers/draft-retention-cleanup.js` registered at `/api/draft-retention-cleanup`):
  - Public/authenticated `GET /policies`, owner-scoped `POST /legal-hold` (`403` cross-user), and admin/maintainer-only `POST /cleanup` (`mode: 'enforce'`) & `GET /audit-log` (`403` for citizens).
- **UI Workspace** (`src/pages/DraftRetentionCleanupWorkspace.jsx`, routes `/draft-retention` & `/draft-cleanup`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Declarative retention policies are tagged `official_record`; citizen drafts are tagged `citizen_entered`.
- **Privacy-by-Design**: Aadhaar numbers, PAN, OTPs, passwords, and biometrics are rejected (`400 pii_rejected`); audit logs record counts and IDs without sensitive PII.
- **Limitations**: Local browser drafts use `localStorage`; server-side scheduled cron enforcement requires invoking `POST /api/draft-retention-cleanup/cleanup` with maintainer/admin credentials.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min) and default TTLs (`30d` application drafts, `90d` grievance drafts, `14d` abandoned sync drafts).
- **Maintenance & Monitoring**: Run `dry-run` before `enforce`, monitor `403` authorization denials and `skippedLegalHoldCount` in `GET /audit-log`.
- **Rollback**: Remove `"draft-retention-cleanup"` from `api/[...path].js` and `/draft-retention` routes from `src/App.jsx`, or revert the feature commit.
