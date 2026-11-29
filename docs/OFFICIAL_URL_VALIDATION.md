# Automated Validation for Official Service URLs (#1581)

## Architecture
- **Domain Service** (`src/services/officialUrlValidatorService.js`):
  - Extends `safeHttpUrl` (`src/utils/safeContent.js`) and `getAllServices` (`serviceCatalog.js`).
  - Rejects unsafe schemes (`javascript:`, `data:`, `file:`), embedded credentials, private/loopback SSRF hosts (`127.0.0.1`, `10.x`, `192.168.x`), and URL shorteners (`bit.ly`, `tinyurl.com`, etc.).
  - Flags insecure `http://` links and non-`.gov`/`.nic` domains for human review (`needs_review`).
- **API Handler** (`api/_lib/handlers/official-url-validator.js` registered at `/api/official-url-validator`):
  - `POST /validate` and `GET /batch` validate URLs; `POST /domains` and `GET /audit-log` enforce authentication (`401`) and `admin`/`maintainer` roles (`403`).
- **UI Workspace** (`src/pages/OfficialUrlValidatorWorkspace.jsx`, routes `/official-url-validator` & `/url-validator`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance**: Validation results are tagged `official_record`.
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.
- **Limitations**: Performs structural, scheme, SSRF, and domain-suffix validation deterministically without issuing outbound HTTP requests from the browser.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min); statutory custom domains can be allowlisted via `POST /domains`.
- **Maintenance & Monitoring**: Track `invalidCount` and `403` allowlist denials via `GET /audit-log`.
- **Rollback**: Remove `"official-url-validator"` from `api/[...path].js` and `/official-url-validator` routes from `src/App.jsx`, or revert the feature commit.
