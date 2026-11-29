# API Contract Tests for Civic Service Endpoints (#1584)

## Overview
`tests/civic-api-contracts.test.js` verifies uniform HTTP, error, security, and privacy contracts across Civic Help Setu's serverless API endpoints.

## Verified Contracts
1. **Error Envelope Contract (`api/_lib/errorContract.js`)**:
   - Every contracted response includes `X-Correlation-ID`.
   - Error responses (`>= 400`) emit `ok: false`, `success: false`, `errorVersion`, `code`, `retryable`, `recoveryAction`, `Cache-Control: no-store`, and bounded `Retry-After` headers.
2. **Authentication, PII Rejection & Method Contracts**:
   - Protected routes across `notice-order-explainer`, `caregiver-document-checklist`, `senior-proxy-assistance`, `mgnrega-evidence-builder`, `pm-kisan-exception-guide`, and `scheme-renewal-calendar` consistently enforce:
     - `401` on missing authentication.
     - `400 pii_rejected` when Aadhaar, PAN, OTPs, or passwords appear in request bodies.
     - `405 method_not_allowed` on unsupported HTTP methods.
3. **Origin & CSRF Mutation Security Contract (`api/_lib/requestSecurity.js`)**:
   - Mutating requests from untrusted origins are rejected via `enforceRequestSecurity` with `403` (`origin_not_allowed`).

## Running the Tests
```bash
npm test -- --run tests/civic-api-contracts.test.js
```
