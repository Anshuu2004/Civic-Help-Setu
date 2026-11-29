# Follow-Up Reminders for Saved Service Tasks

## Overview
Issue #1550 provides citizens with a reliable task scheduler and deadline alert system for saved civic tasks (e.g. submitting counterfoil receipts, booking RTO slot visits, submitting gazette declarations).

## Key Features
- **Privacy First**: Does not solicit or store national identity credentials, Aadhaar IDs, or bank card details.
- **Configurable Frequencies**:
  - `TWO_DAYS_BEFORE`: 48-hour prior notification.
  - `ONE_WEEK_BEFORE`: 7-day prior preparation alert.
  - `DAILY`: High-priority countdown notifications.
- **Status Progression**:
  - Automatic transition to `OVERDUE` when deadlines lapse without user completion.
  - Strict ownership boundary prevents unauthorized task mutations across accounts.
