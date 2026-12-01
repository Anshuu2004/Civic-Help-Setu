# Heatwave Support and Cooling-Center Directory (#1725)

## Problem & Context
During severe summer heatwaves and red alerts issued under municipal Heat Action Plans (HAP), outdoor gig workers, street vendors, and vulnerable senior citizens need verified locations offering air-conditioned shelters, shade, potable water, and Oral Rehydration Salts (ORS).

## Solution Architecture
1. **Verified Facility Directory**: Catalogs operational hours, emergency helpline numbers, and verifying disaster management departments.
2. **Alert Expiration Controls**: Automatically purges temporary cooling shelters when meteorological heatwave warnings expire.
3. **Inclusivity & Low-Bandwidth Mode**: Filters facilities by wheelchair access and provides an ultra-lightweight payload format optimized for spotty 2G mobile connectivity.

## Verification
Automated test suite is located in `src/services/heatwaveSupportCoolingCenterDirectoryService.test.js`, testing facility queries, accessibility filtering, expiration cutoffs, and low-bandwidth payload generation.
