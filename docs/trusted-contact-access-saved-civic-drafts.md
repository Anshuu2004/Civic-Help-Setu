# Trusted-Contact Access for Saved Civic Drafts (#1710)

## Problem & Context
When citizens face hospitalization, incapacitation, or sudden digital access lockouts midway through critical civic benefit or pension applications, their partially completed drafts are lost or expire. However, opening unrestricted proxy access creates major privacy and coercion risks.

## Solution Architecture
1. **Explicit Pre-Designation**: Primary citizens nominate specific trusted family contacts for identified drafts.
2. **Cool-Off Grace Period & Alert Gate**: An emergency unlock request triggers a mandatory 48-hour cool-off window and immediate notification to the primary owner.
3. **Owner Revocation Power**: The primary owner retains full power to veto/cancel the request at any time before unlock.
4. **Read/Export Constraint**: Unlocked access permits viewing and retrieving paperwork, but prohibits unilateral submission or altering bank payout credentials.

## Verification
Automated test suite is located in `src/services/trustedContactAccessSavedDraftsService.test.js`, testing contact nomination, grace period enforcement, owner cancellation, and unauthorized blocking.
