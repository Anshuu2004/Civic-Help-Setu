# Consent-Aware Civic Data Sharing Gateway (#1746)

## Problem & Context
When citizens apply for civic schemes, administrative departments frequently exchange personal information behind the scenes without citizen knowledge or granular control. Blanket data-sharing permissions risk function creep and unauthorized data monetization.

## Solution Architecture
1. **Deny-by-Default Architecture**: Unilateral or unconsented cross-workflow data exchanges are blocked unconditionally.
2. **Granular Scope & Purpose Limitation**: Permits sharing only specific, minimal data attributes (e.g. `SCOPE_INCOME_BRACKET`) tied to explicit administrative purposes.
3. **Time Bounds & Instant Revocation**: Grants expire automatically after a set window (e.g. 24h) and citizens can revoke consent at any time.
4. **Audit Trail**: Every consent grant, dispatch, and revocation event is immutably logged.

## Verification
Automated test suite is located in `src/services/consentAwareCivicDataSharingGatewayService.test.js`, testing deny-by-default enforcement, scope isolation, citizen revocation, and transfer audit trails.
