# Maharashtra: Open Merit Scholarship and EBC fee-support pathways (#2230)

## Overview
Implements **Maharashtra: Open Merit Scholarship and EBC fee-support pathways** for Civic Help Setu with strict privacy-by-default safeguards, official `.gov.in` / `.nic.in` source attribution, and immutable audit trails.

## Architecture & Guarantees
- **PII Minimization**: Automatically strips prohibited identifiers (`aadhaar`, `pan`, `password`, `biometric`, `bankAccount`, `medicalDiagnosis`) via `sanitizeWorkflowPayload`.
- **Governance Validation**: Enforces `jurisdictionCode`, HTTPS `.gov.in`/`.nic.in` `officialSourceUrl`, and valid ISO-8601 `lastVerifiedAt` dates.
- **State Machine & Audit Trail**: Supports deterministic transitions across `DRAFT`, `VALIDATED`, `ACTIVE`, `ESCALATED`, `COMPLETED`, and `REJECTED` with actor attribution.

## Verification
Run:
```bash
npx vitest run src/services/issue2230MaharashtraOpenMeritEbcService.test.js
```
