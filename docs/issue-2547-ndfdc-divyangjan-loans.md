# National Divyangjan Finance and Development Corporation assistive and livelihood asset loans (#2547)

## Overview
Implements **National Divyangjan Finance and Development Corporation assistive and livelihood asset loans** for Civic Help Setu with strict privacy-by-default safeguards, official `.gov.in` / `.nic.in` source attribution, freshness tracking, and immutable audit trails.

## Architecture & Guarantees
- **PII Minimization**: Automatically strips prohibited identifiers (`aadhaar`, `pan`, `password`, `biometric`, `bankAccount`, `medicalDiagnosis`, `otp`) via `sanitizeWorkflowPayload`.
- **Governance Validation**: Enforces `jurisdictionCode`, HTTPS `.gov.in`/`.nic.in` `officialSourceUrl`, and valid ISO-8601 `lastVerifiedAt` dates.
- **Freshness & Filtering**: Classifies source verification dates as `FRESH` (<= 90 days) or `STALE` via `checkSourceFreshness` and filters schemes via `filterVerifiedSchemes`.
- **State Machine & Audit Trail**: Supports deterministic transitions across `DRAFT`, `VALIDATED`, `ACTIVE`, `ESCALATED`, `COMPLETED`, and `REJECTED` with actor attribution.

## Verification
Run:
```bash
npx vitest run src/services/issue2547NdfdcDivyangjanLoansService.test.js
```
