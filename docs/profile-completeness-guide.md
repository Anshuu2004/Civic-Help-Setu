# Profile Completeness Guide (Without Sensitive IDs)

## Overview
Issue #1558 implements a citizen profile readiness tracker designed around data minimization. It assesses how prepared a citizen is to navigate civic portals and scheme navigators without soliciting, indexing, or storing sensitive personal identification numbers.

## Scoring Model
- **Full Legal Name**: 20%
- **State & District of Domicile**: 20%
- **Preferred Interface & Guidance Language**: 15%
- **Verified Contact Email for Administrative Notices**: 15%
- **Notification Dispatch Preferences**: 15%
- **Accessibility & Accommodation Needs**: 15%

## Data Protection Safeguard
Any attempt to pass national identifiers (Aadhaar, PAN, voter EPIC card numbers, passport numbers) is systematically scrubbed from memory and never returned in output payloads.
