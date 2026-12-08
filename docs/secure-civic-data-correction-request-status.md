# Secure Civic Data Correction Request Status (#1718)

## Problem & Context
When citizens file requests to rectify clerical or administrative errors in statutory public records (such as voter rolls, birth certificates, or municipal property registers), their private evidentiary documents risk public exposure if status trackers expose raw files, while opaque rejection statuses leave residents stranded without recourse.

## Solution Architecture
1. **Tokenized Reference Access**: Replaces personally identifiable URLs with secure cryptographic tracking references (`trackingToken`).
2. **Definite Lifecycle Tracking**: Manages verified transitions from `SUBMITTED` -> `UNDER_FIELD_INSPECTION` -> `GAZETTE_PENDING` -> `APPROVED` / `REJECTED`.
3. **Mandatory Actionable Closure**: Requires reviewing officers to record the exact administrative reason and concrete next steps (e.g. portal download instructions or formal appellate tribunal remedies).
4. **Zero-PII Public Aggregates**: Emits statistical counts without disclosing citizen identities or document attachments.

## Verification
Automated test suite is located in `src/services/secureCivicDataCorrectionRequestStatusService.test.js`, testing token lookups, lifecycle stage transitions, mandatory closure criteria, and duplicate prevention.
