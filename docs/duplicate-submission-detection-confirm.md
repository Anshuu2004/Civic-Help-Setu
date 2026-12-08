# Duplicate Submission Detection with User Confirmation

## Overview
Issue #1567 introduces idempotent fingerprinting to catch unintended double-clicks or repeated submissions on civic forms, protecting applicants from accidental double fee debits or conflicting queue entries.

## How It Works
1. **Deterministic Fingerprinting**: Calculates hash signatures across essential form parameters (excluding volatile timestamps or client comments).
2. **24-Hour Conflict Window**: Flags submissions matching an active application submitted within the past 24 hours.
3. **Explicit User Confirmation**: Blocks automated duplication until the applicant reviews the timestamp of their prior submission and explicitly confirms their intent to proceed.
