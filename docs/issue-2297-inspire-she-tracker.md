# National: INSPIRE-SHE scholarship eligibility and annual continuation tracker (#2297)

## Overview
Implements **National: INSPIRE-SHE scholarship eligibility and annual continuation tracker** for Civic Help Setu with strict privacy-by-default safeguards, official `.gov.in` / `.nic.in` source attribution, and immutable audit trails.

## Architecture & Guarantees
- **PII Minimization**: Automatically strips prohibited identifiers (`aadhaar`, `pan`, `password`, `biometric`, `bankAccount`, `medicalDiagnosis`) via `sanitizeWorkflowPayload`.
- **Governance Validation**: Enforces `jurisdictionCode`, HTTPS `.gov.in`/`.nic.in` `officialSourceUrl`, and valid ISO-8601 `lastVerifiedAt` dates.
- **State Machine & Audit Trail**: Supports deterministic transitions across `DRAFT`, `VALIDATED`, `ACTIVE`, `ESCALATED`, `COMPLETED`, and `REJECTED` with actor attribution.

## Verification
Run:
```bash
npx vitest run src/services/issue2297InspireSheTrackerService.test.js
```
