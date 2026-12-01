# Civic Fee Discrepancy Tracker (#1721)

## Problem & Context
Citizens in India frequently encounter unauthorized overcharging at frontline public facilitation centers, CSC kiosks, and municipal counters (e.g. paying Rs 100 for a certificate whose statutory gazetted charge is Rs 25). Without a transparent reference tool, residents have no way of knowing whether a requested fee is official or an informal surcharge.

## Solution Architecture
1. **Versioned Statutory Schedules**: Captures effective-dated gazette notifications, order numbers, and official state portal URLs.
2. **Discrepancy Reporting**: Allows citizens to log counter overcharges with location details, receipt issuance status, and excess amounts.
3. **Statutory Precedence Citations**: Equips citizens with the official gazette clause to verify their statutory entitlement before paying.

## Verification
Automated test suite is located in `src/services/civicFeeDiscrepancyTrackerService.test.js`, testing versioned fee lookup, excess calculations, and aggregate discrepancy summaries.
