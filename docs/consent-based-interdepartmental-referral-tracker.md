# Consent-Based Interdepartmental Referral Tracker (#1716)

## Problem & Context
When citizen issues bridge multiple jurisdictions (e.g. Revenue land record discrepancies affecting Agriculture subsidy transfers), citizens are shuttled between offices, repeatedly retelling their story and risking lost files.

## Solution Architecture
1. **Data Minimization & Citizen Consent Gate**: Case files are drafted with strictly necessary parameters and must be explicitly consented to by the citizen before transfer.
2. **Acknowledgement Tracking**: Dispatched referrals track the receiving department's formal intake with time-bound SLAs (default: 48 hours).
3. **Automated Recovery Instructions**: Stalled or unacknowledged referrals automatically present escalation pathways and nodal supervisor contacts so cases never vanish in bureaucratic limbo.

## Verification
Automated test suite is located in `src/services/consentBasedInterdepartmentalReferralTrackerService.test.js`, testing referral drafting, citizen consent, acknowledgement capture, and failure recovery.
