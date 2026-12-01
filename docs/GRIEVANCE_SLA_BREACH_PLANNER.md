# Civic Grievance SLA Breach & Escalation Planner (#1415)

## Overview
Provides a jurisdiction-aware grievance SLA clock and evidence-backed escalation planner that records filing, acknowledgement, response, and pause dates, never marks a grievance resolved without explicit user confirmation, and separates official SLA rules from citizen-entered facts.

## Architecture & Data Provenance
- **Service (`src/services/grievanceSlaBreachPlannerService.js`)**:
  - Extends `getServiceSlaDays` / `DEFAULT_SLA_DAYS` (`src/services/grievanceEscalationService.js`) and `safeHttpUrl` (`src/utils/safeContent.js`).
  - `JURISDICTION_SLA_RULES` includes `effectiveDate`, `lastVerified`, `escalationAuthority`, `pauseRules`, and `officialSourceUrl` for `National (CPGRAMS)`, `Maharashtra (Aaple Sarkar)`, `Uttar Pradesh (IGRS)`, and `Delhi (PGMS)`. Unknown jurisdictions are explicitly marked `verified: false`.
  - `createGrievanceSlaPlan` calculates `netElapsedDays = totalElapsedDays - pausedDays`, detects SLA breaches, and builds escalation steps.
  - `confirmGrievanceResolution` strictly requires `userConfirmed === true` (`400 user_confirmation_required` otherwise).
  - `updateOfficialSlaRule` enforces `admin`/`maintainer` authorization (`401`/`403`) and logs to `GRIEVANCE_SLA_AUDIT_KEY`.
- **API (`api/_lib/handlers/grievance-sla-planner.js`)**:
  - Registered at `/api/grievance-sla-planner` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /plan`, `POST /resolve`, `POST /rule`.
- **UI (`src/pages/GrievanceSlaPlannerWorkspace.jsx`)**:
  - Routed at `/grievance-sla-planner` and `/grievance-escalation-planner` in `src/App.jsx`.

## Deployment, Monitoring & Rollback
- Purely additive route and handler; rolling back is a single commit revert without schema migrations.
- Rejects Aadhaar numbers, emails, phone numbers, passwords, and OTPs (`pii_rejected`).
