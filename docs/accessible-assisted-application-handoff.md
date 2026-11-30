# Accessible Assisted-Application Handoff

## Overview
Issue #1678 designs a delegated, temporary assistance mechanism allowing elderly or digitally less-literate citizens to receive assistance from family members, village kiosk operators, or helpdesk workers without surrendering full account credentials or sensitive private data.

## Security Constraints
- **Zero Sensitive Exposure**: Passwords, banking pins, payment tokens, and national Aadhaar credentials are systematically stripped from assistant views.
- **Strict Role Boundaries**:
  - `READ_ONLY`: Assistant can view entered fields to verify checklist accuracy.
  - `DRAFT_HELPER`: Assistant can input non-sensitive entries into drafts.
  - **Submission Prohibition**: Assistants cannot execute final, irrevocable application submissions.
- **Owner Primacy & Auditability**: Citizens can inspect chronological helper access logs and revoke delegation immediately with a single click.
