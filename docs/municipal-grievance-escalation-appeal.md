# Municipal Grievance Escalation and Appeal Workflow

## Overview
Issue #1669 designs a transparent escalation and appeal workflow for municipal grievances, providing citizens with predictable visibility over complaint stages, reason codes for decisions, formal appeal mechanisms, and non-destructive SLA breach tracking.

## Architecture
- **Staged Hierarchy**: `WARD_OFFICER` (L1) -> `ZONAL_COMMISSIONER` (L2) -> `APPELLATE_AUTHORITY` (L3).
- **Statutory Reason Codes**: All rejections, returns, and escalations mandate explicit codes (e.g. `LACK_OF_JURISDICTION`, `INSUFFICIENT_EVIDENCE`, `BUDGET_ALLOCATION_REQUIRED`).
- **Appeal Integrity**: When citizens appeal a rejection or closure, prior decisions, evidence links, and officer remarks remain immutably preserved in the audit log while advancing the stage.
- **Auditable SLA Monitoring**: Overdue cases are flagged with an `isOverdue: true` tag and system audit event without silently mutating primary complaint lifecycle states.
