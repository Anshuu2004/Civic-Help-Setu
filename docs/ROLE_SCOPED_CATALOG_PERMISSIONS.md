# Role-Scoped Admin Permissions for Catalog Editing (#1577)

## Overview
Provides fine-grained, jurisdiction-scoped access control for Civic Help Setu catalog editing, source verification, archiving, and role delegation without modifying or breaking existing `accessControl.js` permissions.

## Role Matrix
- `super_admin` / `admin`: Global scope; allowed `read`, `verify_source`, `edit`, `archive`, `delete`, `assign_roles`.
- `jurisdiction_editor` / `maintainer`: Jurisdiction-scoped; allowed `read`, `verify_source`, `edit`, `archive` within assigned jurisdictions.
- `reviewer`: Jurisdiction-scoped; allowed `read` and `verify_source` only.
- `citizen`: Public `read` access only.

## Architecture
- **Service (`src/services/roleScopedCatalogPermissionService.js`)**:
  - `evaluateCatalogPermission` returns deterministic `200`/`401`/`403` decisions with explainable reasons.
  - `applyScopedCatalogEdit` enforces role/jurisdiction checks, zero-PII validation, HTTP/HTTPS `sourceUrl` validation, and writes `CATALOG_PERMISSION_AUDIT_KEY`.
  - `assignCatalogRoleScope` restricts role delegation to `admin`/`super_admin` and requires opaque non-PII actor handles.
- **API (`api/_lib/handlers/role-scoped-catalog-permissions.js`)**:
  - Registered at `/api/role-scoped-catalog-permissions` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /evaluate`, `POST /edit`, `POST /assign`.
- **UI (`src/pages/RoleScopedCatalogPermissionsWorkspace.jsx`)**:
  - Routed at `/role-scoped-catalog-permissions` and `/catalog-permissions` in `src/App.jsx`.

## Data Handling & Limitations
- Role assignments use opaque handles and reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists to `localStorage` in the browser and falls back to in-memory storage in serverless/SSR environments.
