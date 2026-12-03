# Civic Service Content Change Summary for Maintainers (`#1957`)

## Overview
Provides a field-level before/after diff summary for edits to public civic service records, highlighting changes to official sources (`officialSources`) and review dates (`lastReviewedAt`, `reviewDate`, `lastVerified`).

## Access Control Rules
- **Least-Privilege Maintainer Access**: Reading or recording change summaries requires `admin` or `maintainer` role (`authorizeChangeSummaryActor` on the API and `requirePermission('audit.read' | 'audit.write')` in client access control). Citizens and unauthenticated callers receive `401` / `403`.
- **Conditional Actor Attribution**: Who changed content (`changedBy: { actorId, role }`) is recorded **only** when `auditPolicyPermitsActor` is explicitly `true`. Personal emails, names, and phone numbers are never stored in `changedBy`.

## Data Minimization & Retention Rules
- **Public Content Only**: `sanitizePublicServiceSnapshot` allowlists only public service fields (`name`, `shortDescription`, `category`, `department`, `type`, `difficulty`, `fees`, `processingTime`, `jurisdiction`, `eligibility`, `documents`, `documentRequirements`, `officialSources`, `lastReviewedAt`, `reviewDate`, `lastVerified`). Personal or internal fields are stripped before diffing.
- **Retention**: Entries are automatically purged after `90` days (`CHANGE_HISTORY_RETENTION_DAYS = 90`) and capped at `200` entries (`MAX_CHANGE_HISTORY_ENTRIES = 200`) in memory.

## Limitations
- In-memory change history in `api/_lib/handlers/content-change-summary.js` resets on serverless cold starts; durable multi-instance audit trails require a persistent database store.
- Only top-level allowlisted public fields are diffed; nested array elements (such as `officialSources`) are shown as before/after JSON blocks rather than line-by-line sub-diffs.

