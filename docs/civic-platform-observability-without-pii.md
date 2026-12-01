# Civic Platform Observability Without Personal Data (#1903)

## Overview
Provides privacy-preserving platform observability, latency percentile calculation, and SLO compliance reporting without collecting citizen PII.

## Privacy Guarantees
- Blocks `aadhaar`, `pan`, `email`, `phone`, `ipAddress`, `token`, `password`, `userId`, and `citizenName` from telemetry attributes.
- Aggregates only route-group level latency, status codes, and cache hit ratios.

## Verification
Run `npx vitest run src/services/civicPlatformObservabilityService.test.js`.
