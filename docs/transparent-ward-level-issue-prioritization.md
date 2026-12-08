# Transparent Ward-Level Issue Prioritization (#1704)

## Problem & Context
Municipal complaints are frequently resolved based on political discretion, informal favoritism, or random administrative assignment rather than objective urgency or public risk. Citizens suspect bias when low-priority beautification works are undertaken while severe safety hazards (e.g. open manholes near schools) remain unresolved for months.

## Solution Architecture
1. **Explainable Priority Formula**: Calculates a transparent 0-100 composite index based on:
   - **Public Safety Severity (35%)**: Direct threat to life, health, or sanitation.
   - **Vulnerable Area Proximity (25%)**: Proximity to nursery/primary schools, hospitals, or elderly care homes.
   - **Citizen Demand & Upvotes (20%)**: Normalized logarithmically to dampen bot brigading.
   - **Aging Factor (20%)**: Escalates score as complaints languish past service targets.
2. **Decomposed Transparency**: Every issue card exposes the mathematical breakdown so citizens can inspect exactly why work is scheduled in that sequence.

## Verification
Automated test suite is located in `src/services/transparentWardLevelIssuePrioritizationService.test.js`, testing formula correctness and comparative ranking.
