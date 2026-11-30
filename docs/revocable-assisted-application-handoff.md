# Revocable Assisted-Application Handoff (#1697)

## Problem & Context
Elderly, disabled, or digitally excluded citizens often require help from relatives, NGO workers, or Common Service Centre (CSC) operators to fill out government applications online. Without safe delegation protocols, citizens often surrender their passwords or OTPs, exposing them to exploitation.

## Solution Architecture
1. **Time-Bound Delegated Tokens**: Generates non-transferable access tokens with predefined expiration windows.
2. **Granular Scopes**: Separates permissions into `VIEW_DRAFT`, `EDIT_DRAFT`, and `UPLOAD_ATTACHMENT`. Strictly disallows final submission or financial disbursement without direct citizen biometric/OTP authorization.
3. **Instant One-Click Revocation**: Citizens can revoke helper access at any time with immediate effect.
4. **Tamper-Evident Audit Logs**: Every draft view, modification, and revocation event is logged with actor identification and timestamps.

## Verification
Automated test suite is located in `src/services/revocableAssistedApplicationHandoffService.test.js`, testing delegation creation, scope boundary enforcement, revocation behavior, and audit trails.
