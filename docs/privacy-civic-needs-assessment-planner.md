# Privacy-Preserving Civic Needs Assessment Planner

## Overview
Issue #1671 builds an accountless civic needs assessment tool that maps citizen problems (housing inadequacy, student scholarship gaps, senior pension needs, disability assistance) to relevant government scheme pathways without persisting personal data.

## Privacy & Usability Guarantees
- **Accountless & Ephemeral**: Runs in volatile memory without mandatory login, account creation, or persistent cookie tracking.
- **Aggressive PII Scrubbing**: Strips national identifiers (Aadhaar, PAN, phone numbers) from session input payloads automatically.
- **Explainable Rationale**: Every suggested pathway provides an explicit reason for recommendation, department name, statutory prerequisites, and official source links with verification timestamps.
- **Export & Instant Purge**: Allows residents to download an offline checklist and immediately wipe session memory with one click.
