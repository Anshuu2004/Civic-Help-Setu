# Broken-Link Reporting and Auto Triage

## Purpose
Automates continuous synthetic link health probing across external government portals, auto-triaging dead endpoints directly into catalog repair backlogs when consecutive failures breach thresholds.

## Key Capabilities
- **Threshold-Based Auto-Triage**: Opens maintenance incidents upon 3 consecutive probe failures.
- **Flap & Recovery Resilience**: Clears failure counts when upstream services recover.
- **Multi-Tenant Protection**: Prevents broken hyperlinks from directing citizens to dead 404 state pages.
