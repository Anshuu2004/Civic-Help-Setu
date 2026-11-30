# Civic Service Eligibility Uncertainty Explainer

## Overview
Issue #1679 builds a transparent eligibility reasoning interface that rejects black-box or deceptively definitive outcomes when rules or citizen facts are incomplete or conflicting.

## Key Tenets
- **Granular Certainty Tiers**:
  - `CONFIRMED_MET` / `CONFIRMED_FAILED`: Concrete rules backed by clear inputs.
  - `UNKNOWN_MISSING_DATA`: Inputs missing from the profile with interactive correction prompts.
  - `CONFLICTING_EVIDENCE`: Situations where state gazettes and central scheme guidelines diverge.
- **Source-Level Transparency**: Every rule cites its exact statutory notification and last-verification date.
- **Statutory Non-Claim Disclaimer**: Explicitly informs the applicant that the assessment is advisory and does not replace the official sanction order from the competent authority.
