# Public Streetlight Repair Status Map (#1729)

## Problem & Context
Dark streets and broken streetlight luminaires represent major safety concerns, especially for women and pedestrians walking home at night. When residents report broken streetlights, publishing their exact high-precision GPS coordinates risks exposing their residential front gates, while duplicate outage complaints flood municipal work orders.

## Solution Architecture
1. **Approximate Public Geocoding**: Truncates and rounds coordinates to ~100m grid cells (`toFixed(3)`) for public map rendering to prevent reverse-geocoding of residents' doorsteps.
2. **Duplicate Report Consolidation**: Automatically aggregates complaints targeting the same pole identifier or spatial grid, preserving report volume metrics.
3. **Verified Lifecycle Transitions**: Tracks progress from `REPORTED` -> `DISPATCHED_TO_MAINTENANCE` -> `VERIFIED_OPERATIONAL` with DISCOM attribution.

## Verification
Automated test suite is located in `src/services/publicStreetlightRepairStatusMapService.test.js`, testing coordinate obfuscation, duplicate merging, and lifecycle progress updates.
