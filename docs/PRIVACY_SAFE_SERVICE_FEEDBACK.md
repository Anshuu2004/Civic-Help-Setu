# Privacy-Safe Civic Service Feedback (`#1947`)

## Overview
Residents can report outdated or inaccurate directory entries (broken links, incorrect office hours, unclear instructions, fee/timeline discrepancies, or office address changes) without submitting personal identity numbers, uploaded documents, or case details.

## Captured Fields & Limits
Only three fields are accepted by both the client form and `POST /api/privacy-safe-service-feedback/submit`:
1. `category` — must be one of `outdated_link`, `incorrect_hours`, `unclear_instructions`, `incorrect_fee_or_timeline`, `office_address_changed`.
2. `publicRecordRef` — required public service ID or directory title (`<= 120` characters).
3. `note` — optional non-sensitive description (`<= 300` characters).

Unexpected personal keys (`name`, `email`, `phone`, `userId`, `caseNumber`, `aadhaar`, `pan`, `documents`, `attachments`) are rejected with HTTP `400`.

## Accidental Sensitive-Data Warning
`detectAccidentalSensitiveData` scans inputs for:
- 12-digit Aadhaar-like numbers
- PAN numbers (`[A-Z]{5}\d{4}[A-Z]`)
- 10-digit Indian mobile numbers
- Email addresses
- Keywords referencing personal documents or case/application IDs

If matched, the UI shows an immediate `role="alert"` warning and disables submission, and the API rejects the request with `400` (`sensitive_data_detected`).

## Receiving Workflow
1. **Submission**: The client sends sanitized JSON to `POST /api/privacy-safe-service-feedback/submit` (rate-limited at 30 req/min per IP).
2. **Confirmation Honesty**: The UI displays a confirmation reference ID **only** when the backend returns HTTP `201`. If the backend is unavailable or returns an error, the UI displays an error state and explicitly states that the report was not submitted.
3. **Maintainer Review**: Validated entries enter the in-memory review queue (`pending_maintainer_review`) accessible only to authenticated `maintainer` or `admin` roles via `GET /api/privacy-safe-service-feedback/queue`.
4. **Limitation**: In-memory storage resets on serverless cold starts; production deployments should persist the sanitized queue to a database.
