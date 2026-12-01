# Civic Service Status Data Freshness SLA (#1899)

## Overview
Monitors civic service status data freshness against tiered SLA thresholds (`CRITICAL_REALTIME`, `STANDARD_DAILY`, `WEEKLY_DIRECTORY`).

## Verification
Run `npx vitest run src/services/civicServiceStatusFreshnessSlaService.test.js`.
