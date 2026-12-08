# Infrastructure Issue Recurrence Detector (#1723)

## Problem & Context
Frontline civic complaints (e.g. potholes, stormwater drain overflows, streetlight blackouts) are frequently closed with cosmetic, temporary patches only to reappear days or weeks later. Municipalities treat each complaint as an isolated ticket rather than detecting chronic recurring hotspots that signal underlying engineering flaws.

## Solution Architecture
1. **Configurable Spatiotemporal Clustering**: Analyzes incident tickets using Haversine distance bounding (default: 150m radius) and temporal observation windows (default: 90 days).
2. **Explainable Recurrence Diagnostics**: Classifies cluster patterns into `ISOLATED`, `MODERATE_RECURRENCE`, and `CHRONIC_SYSTEMIC`.
3. **Anonymity & Ticket Traceability**: Correlates public complaint reference ticket IDs while strictly stripping citizen/reporter identification data.

## Verification
Automated test suite is located in `src/services/infrastructureIssueRecurrenceDetectorService.test.js`, testing spatial radius detection, temporal window filtering, and chronic recurrence classification.
