# Public Procurement Milestone Monitor (#1722)

## Problem & Context
Public procurement contracts (school furniture, municipal streetlights, sanitation vehicles) funded by citizen taxes are frequently delayed or delivered below specification without public transparency. Citizens lack access to contract award values, GeM/CPPP portal tender references, and milestone progress.

## Solution Architecture
1. **Public Record Linkage**: Links every procurement record to official government e-procurement portals (GeM / Central Public Procurement Portal - CPPP).
2. **Missing Data Detection**: Flags missing statutory disclosure elements (award date, tender reference, delivery target dates).
3. **Verified Milestone Tracking**: Records verified deliveries with inspection notes and payment disbursement percentages while avoiding unsubstantiated allegations.

## Verification
Automated test suite is located in `src/services/publicProcurementMilestoneMonitorService.test.js`, testing contract registration, missing data detection, milestone deliveries, and payment tracking.
