# Complaint status timeline with department handoff history (#2846)

Page: `/complaint-status` (alias `/complaint-timeline`), `src/pages/ComplaintStatusTimelineWorkspace.jsx`.
Logic: `src/services/complaintStatusTimelineService.js`.
Tests: `src/services/complaintStatusTimelineService.test.js`, `src/pages/ComplaintStatusTimelineWorkspace.test.jsx`.

A resident enters a complaint reference and reads what happened to it, when, and which department was responsible at each step. Referrals between departments are listed as a handoff history with the days spent in the earlier department. The timeline shows the records departments entered; it is not a live feed from any government system, and the page says so.

## States and moves
`received`, `assigned`, `in_progress`, `referred`, `resolved`, `reopened`.

| From | Allowed next |
| --- | --- |
| (start) | received |
| received | assigned, referred |
| assigned | in_progress, referred |
| in_progress | resolved, referred |
| referred | assigned (by the receiving department) |
| resolved | reopened (resident request only) |
| reopened | assigned, in_progress, referred |

Other rules checked on every write and when an entry is corrected: times never go backwards and never lie in the future (5 minutes of clock skew allowed); the responsible department changes only by a `referred` step, which must name a different department and carry a reason; an identical step is refused as a duplicate, and a repeated `idempotencyKey` returns the first step instead of adding another.

## Data fields
Step (entry): `eventId`, `status`, `departmentId`, `at` (ISO time with zone), `note` (up to 280 characters, shown to the resident), `actorRole`, `actorId`, `source` (`official` or `resident_request`), `revisions[]` (earlier versions after corrections), `withdrawn`.
Complaint: `complaintRef` (6 to 32 capital letters, digits, hyphens), `officialSource` (https address on gov.in or nic.in), `lastVerifiedAt`, the steps, and a change log.
Resident view: `currentStatus`, `currentDepartmentName`, `steps[]` (label, plain description, time, department, note, corrected flag), `handoffs[]` (from, to, time, reason, days in previous department), `openDays`, `idleDays`, `noRecentUpdate` (14 days without an update while open), `reopen` (allowed and until, within 30 days of resolution), `nextStates`, `source` (link, last verified, age in days, stale after 30 days), `changeHistory[]` (time, kind, role, reason; no staff ids), `advisory`.

Notes are refused if they contain an e-mail address, phone number, 12 digit ID number or PAN-style number, and if they contain markup characters.

## Roles and moderation
| Role | Can |
| --- | --- |
| resident (citizen) | read a timeline with its reference; ask to reopen their own resolved complaint, with a reason, within 30 days |
| officer | open a complaint and add the next step, only while the complaint is with the officer's own department; verify the source |
| moderator | correct the time, note or department of an entry with a reason; withdraw a mistaken last entry with a reason; read the audit log |
| admin | everything an officer or moderator can |

Nothing is edited in place. A correction keeps the earlier version in `revisions` and in the change log (with before and after). A withdrawn entry stays in the audit log. The first entry cannot be withdrawn, and a correction or withdrawal that would break the rules above is refused. The public change history shows time, kind, role and reason; staff ids are available only through `auditLog` to a moderator or administrator.

## Source and freshness
Every complaint carries an official source and a last-verified time. An officer of the current department or an administrator can verify it again (never to an older time, never in the future, and the new source must pass the same gov.in or nic.in check). A verification older than 30 days is shown as possibly out of date.

## Setup
No dependency and no environment variable. Open `/complaint-status` and try `DEMO-1001` (referred between departments), `DEMO-1002` (just received) or `DEMO-1003` (resolved, can be reopened). The demo departments, officers and complaints are synthetic and their times are relative to the current time. Roles on the page are a demonstration selector, not sign-in.

```bash
npx vitest run src/services/complaintStatusTimelineService.test.js
npx vitest run src/pages/ComplaintStatusTimelineWorkspace.test.jsx
```

## Not done in this change
- No API route or persistent storage: the store is in memory and resets on reload. A real deployment must load complaints from the department system and enforce the same rules on the server.
- No real sign-in. The resident check uses the references the caller says belong to them; a server must bind the reference to the person who filed it.
- No notifications to the resident when a step is added.
- Only the time, note and department of an entry can be corrected; a wrong status is fixed by withdrawing the last entry and recording the right one.
