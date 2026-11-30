# Civic Service Change Notification Digest (#1709)

## Problem & Context
Citizens miss critical civic milestones—such as scholarship deadline extensions, revised property tax rebate windows, or altered document requirements—because government updates are published erratically across disparate portals, while direct SMS/app push alerts cause notification fatigue.

## Solution Architecture
1. **Category Subscriptions**: Citizens opt into relevant thematic categories (`education`, `housing`, `utilities`, `social_security`).
2. **Frequency Bundling**: Compiles low-noise `DAILY` or `WEEKLY` digests preventing notification spam.
3. **Official Provenance Links**: Every digest item provides verified links back to the source circular or administrative portal.

## Verification
Automated test suite is located in `src/services/civicServiceChangeNotificationDigestService.test.js`, testing subscription creation, change logging, category filtering, and digest generation.
