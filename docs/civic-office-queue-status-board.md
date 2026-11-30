# Civic Office Queue Status Board (#1715)

## Problem & Context
Citizens frequently arrive at municipal sub-offices, Aadhaar enrollment centers, and transport counters only to discover massive multi-hour queues or paused token distribution. Outdated static timings do not reflect real-time counter availability.

## Solution Architecture
1. **Source Transparency**: Distinguishes verified electronic token feeds (`OFFICIAL_TOKEN_SYSTEM`) from citizen-reported observations (`CROWDSOURCED_COMMUNITY`).
2. **Time-Bounded Freshness**: Reports automatically expire after 60 minutes to prevent outdated crowd assessments from misleading visitors.
3. **Anonymity & Privacy**: Never collects or displays token numbers, applicant identities, photos, or counter staff names.

## Verification
Automated test suite is located in `src/services/civicOfficeQueueStatusBoardService.test.js`, testing status posting, official attribution, and automatic freshness expiration.
