# Retention and deletion verification

Route: `/retention-verification`

## What it does

Each data class has a retention period and a reporting interval (`DATA_CLASSES`). Operators import
job reports. The page shows aggregate counts, jobs that never reported or are overdue, failures with
no recorded retry, and audit events. The periods are example configuration for this dashboard and
should be set to the real policy before use.

## Report format

    [{ "id": "run-2", "classId": "drafts", "finishedAt": "2026-11-30T01:00:00Z",
       "deleted": 4, "failed": 0, "retryOf": "run-1" }]

Any other field rejects the whole batch, so names or record identifiers are not stored.

## Limits and permissions

The app has no server-side job runner: "Request retry" records the request; it does not run a job.
Data is in `localStorage` under `civic_retention_verification_v1`. The viewer and operator roles
guide the page only and are not authentication.
