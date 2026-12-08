# Service Outage Reporting and Verification Workflow

## Overview
Issue #1676 provides a crowd-corroborated, staff-verified reporting mechanism for unexpected downtime across government digital portals and physical seva kendra offices.

## Operational Standards
- **Trust Tiers**:
  - `UNVERIFIED`: Single citizen submission awaiting corroboration.
  - `CORROBORATED`: Multiple independent reports logged within the same geographic jurisdiction.
  - `OFFICIALLY_VERIFIED`: Confirmed by departmental desk officers.
- **Auto-Expiration Pruning**: Outage announcements carry a strict TTL (default 24h) after which they naturally transition to `EXPIRED` status so resolved transient downtime stops creating false alarms.
- **Mandatory Fallback Alternative**: Every verified report must specify the official alternate path (e.g. offline tehsil counter, nodal helpline, or manual challan).
