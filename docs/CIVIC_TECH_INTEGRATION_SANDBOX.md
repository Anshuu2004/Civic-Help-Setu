# Civic-Tech Integration Sandbox (`#1916`)

## Overview
The Civic-Tech Integration Sandbox provides an isolated testing environment for external civic-tech teams and integration partners without exposing real citizen records or production credentials.

## Data Handling & Privacy Safeguards
- **Synthetic Fixtures Only**: All responses include `isSyntheticFixture: true` and `uncertaintyNote` clarifying that values are synthetic test placeholders, not live government schedules.
- **Data Minimization**: `containsProhibitedRealCitizenData` rejects payloads containing personal identifiers (`aadhaar`, `pan`, `phone`, `email`, `citizenId`, `realCitizenRecord`, `bankAccount`, `password`, `otp`) with HTTP `400`.
- **Production Isolation**: `isProductionCredentialOrTarget` blocks `PROD_`, `LIVE_`, `sk_live_`, `pk_live_` keys, non-`sandbox` environments, and non-`/api/v1/sandbox/*` endpoints with HTTP `403`.

## Configuration & Access Control
- **Least Privilege**: Token issuance, revocation, tenant reset, and audit log access require an authenticated `sandbox_maintainer`, `integration_admin`, or `admin` role (`401` unauthenticated, `403` insufficient role).
- **Scoped Test Tokens**: Tokens are issued with explicit allowlisted scopes (`SERVICES_READ`, `ELIGIBILITY_SIMULATE`, `FIXTURES_READ`, `WEBHOOK_TEST`), configurable TTL (default 30 days), and per-token RPM rate limits (default 60 RPM, max 120 RPM).
- **Per-IP Rate Limiting**: The API handler enforces `60` requests/minute per IP (`429`).
- **Tenant-Isolated Reset**: `resetSandboxState({ tenantId })` clears rate-limit counters and custom fixtures only for the targeted `tenantId`.

## Limitations & Human Review
- Synthetic eligibility fixtures (`SYN-FIX-ELIGIBILITY-01`) carry `requiresHumanReview: true`; external partners must complete human/maintainer review before production onboarding.
- In-memory state resets on serverless cold starts; persistent multi-region sandbox quotas require a shared store.

## Maintenance Ownership
- **Service**: `src/services/civicApiConsumerSandboxService.js`
- **API Handler**: `api/_lib/handlers/civic-tech-integration-sandbox.js` (mounted at `/api/civic-tech-integration-sandbox/*`)
- **UI Workspace**: `src/pages/CivicTechIntegrationSandboxWorkspace.jsx` (`/civic-tech-sandbox`, `/integration-sandbox`)
- **Owner**: Civic Help Setu Platform & Partner Integration Maintainers
