# Civic Service Content Change Summary for Maintainers (`#1957`)

## Overview

Provides a field-level before/after diff summary for edits to public civic service records, highlighting updates to official sources (`officialSources`) and review dates (`lastReviewedAt`, `reviewDate`, `lastVerified`).

## Access Control Rules

- **Least-Privilege Maintainer Access**: Reading or recording change summaries requires an `admin` or `maintainer` role (`authorizeChangeSummaryActor` on the API and `requirePermission('audit.read' | 'audit.write')` in client access control). Unauthenticated or non-maintainer callers are denied (`401` / `403`).
- **Conditional Actor Attribution**: Change attribution (`changedBy: { actorId, role }`) is recorded **only** when `auditPolicyPermitsActor` is explicitly `true`. Personal emails, names, and phone numbers are never stored in `changedBy`.

## Data Minimization & Retention Rules

- **Public Content Only**: `sanitizePublicServiceSnapshot` allowlists only public service fields (`name`, `shortDescription`, `category`, `department`, `type`, `difficulty`, `fees`, `processingTime`, `jurisdiction`, `eligibility`, `documents`, `documentRequirements`, `officialSources`, `lastReviewedAt`, `reviewDate`, `lastVerified`). Non-public, internal, and personal fields are stripped before diffing.
- **Retention & Cap**: Entries older than `90` days (`CHANGE_HISTORY_RETENTION_DAYS = 90`) are purged automatically, and in-memory history is capped at `200` entries (`MAX_CHANGE_HISTORY_ENTRIES = 200`).

## Limitations

- **Ephemeral In-Memory Storage**: Change history in `api/_lib/handlers/content-change-summary.js` (and `ContentChangeSummaryService`) resides in memory and resets on serverless cold starts or process restarts; multi-instance durable audit trails require a persistent store.
- **Top-Level Field Diffing**: Only allowlisted top-level public fields are diffed (`ADDED`, `REMOVED`, `MODIFIED`); nested structures such as `officialSources` are represented as before/after values rather than granular line-by-line sub-diffs.
