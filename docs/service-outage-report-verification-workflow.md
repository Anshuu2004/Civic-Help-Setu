# Service Outage Report Verification Workflow (#1695)

## Problem & Context
During municipal utility disruptions (such as pipe bursts, transformer trippings, sewage overflows, or road blockages), helpline call centers are overwhelmed with duplicate calls while field engineers lack clustered spatial visibility.

## Solution Architecture
1. **Spatial Aggregation & Deduplication**: Outage reports are clustered by `(wardId, outageType)` to prevent duplicate ticket floods.
2. **Crowdsourced Corroboration**: Tracks unique reporter hashes to automatically transition outages from `REPORTED` to `CORROBORATED` once a safety threshold (default: 3 unique citizens) is reached.
3. **Engineering Verification & ETA Transparency**: Authorized municipal engineers log verification notes, ETA hours, and final resolution summaries.
4. **Public Status Board**: Exposes live verification states so residents know if an outage has already been recognized and dispatched.

## Verification
Automated test suite is located in `src/services/serviceOutageReportVerificationWorkflowService.test.js`, testing multi-citizen corroboration, engineer inspection, and resolution transitions.
