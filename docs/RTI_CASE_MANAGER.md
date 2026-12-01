# RTI Deadline, Transfer and First-Appeal Case Manager (#1414)

## Overview
Provides a timeline-driven RTI case manager that computes statutory deadlines (Section 6(3) transfer, Section 7(1) 30-day / 48-hour Life & Liberty reply, Section 7(3) additional-fee pause, Section 19(1) First Appeal), surfaces explicit legal-rule uncertainty, and generates First Appeal draft suggestions from user-entered events.

## Architecture & Data Provenance
- **Service (`src/services/rtiCaseManagerService.js`)**:
  - `RTI_RULE_PROFILES` provides statutory citations, `sourceUrl`, `effectiveDate`, and `lastVerified` for `Central (RTI Act 2005)`, `Maharashtra (State RTI Rules)`, and `Uttar Pradesh (State RTI Rules)`. Unconfigured states are marked `verified: false` with an explicit uncertainty notice.
  - `createOrUpdateRtiCase` computes deadlines and reminders, separates `officialRuleSection` from `citizenSection` (`isOfficialClaim: false`), and rejects Aadhaar numbers, emails, phone numbers, passwords, and OTPs (`hasForbiddenPII`).
  - `generateFirstAppealDraft` produces a clearly labeled draft suggestion (`isDraftSuggestion: true`, `isOfficialClaim: false`).
  - `updateRtiRuleProfile` enforces `admin`/`maintainer` authorization (`401`/`403`) and logs to `RTI_AUDIT_KEY`.
- **API (`api/_lib/handlers/rti-case-manager.js`)**:
  - Registered at `/api/rti-case-manager` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /case`, `POST /appeal-draft`, `POST /rule`.
- **UI (`src/pages/RtiCaseManagerWorkspace.jsx`)**:
  - Routed at `/rti-case-manager` and `/rti-deadlines` in `src/App.jsx`.

## Deployment, Monitoring & Rollback
- Purely additive route and handler; rolling back is a single commit revert without schema migrations.
