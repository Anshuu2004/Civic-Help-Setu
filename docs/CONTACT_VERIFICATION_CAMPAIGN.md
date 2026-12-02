# Civic Public-Service Contact Verification Campaign (#1914)

## Architecture & Modular Integration
Extends Civic Help Setu's existing `officeVerificationCampaignService.js` (`#1433`), `CIVIC_OFFICES` (`src/data/locationOffices.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`) without breaking existing campaign workflows:

- **Domain Service**: `src/services/officeVerificationCampaignService.js`
  - Preserves all existing `#1433` functions (`createLocalCampaign`, `listLocalCampaigns`, `submitLocalEvidence`, `reviewLocalVerification`, `computePublicBadge`) while adding `detectContactConflicts`, `hasForbiddenCampaignPayloadPII`, `authorizeCampaignReviewer`, and `ContactVerificationCampaignManager`.
  - Flags unverified records (`UNVERIFIED`), stale/expired records (`STALE_EXPIRED`), and conflicting official-source submissions (`CONFLICT_PENDING_HUMAN_REVIEW` / `CONFLICT_UNCERTAIN`).
- **API Handler**: `api/_lib/handlers/contact-verification-campaign.js` registered under `"contact-verification-campaign"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/ContactVerificationCampaignWorkspace.jsx` mounted at `/contact-verification-campaign`.

## Data Handling, Limitations & Maintenance Ownership
- **Zero-PII Policy**: Rejects Aadhaar, PAN, OTPs, passwords, and biometrics (`400 pii_rejected`); requires valid `http/https` official `sourceUrl`.
- **Least-Privilege Auth & Rate Limiting**: `40` requests/minute via `abuseGuard.js`; conflict resolution and audit logs require `CLERK_SECRET_KEY` authentication (`campaign_reviewer`, `verifier_lead`, `operator`, `admin`) and matching jurisdiction.
- **Ownership & Rollback**: Directory Governance Maintainers monitor `CONFLICT_UNCERTAIN` queues, `401/403` auth failures, and `campaign_verification_approve` / `reject` audit events. Rollback by removing `"contact-verification-campaign"` from `api/[...path].js` and `/contact-verification-campaign` from `src/App.jsx`.
