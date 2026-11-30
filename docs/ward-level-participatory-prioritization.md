# Ward-Level Participatory Issue Prioritization Tool

## Overview
Issue #1685 builds a transparent, multi-criteria issue ranking system for municipal wards, balancing community participatory voting against objective public health and safety urgency.

## Prioritization Mathematics
1. **Multi-Criteria Model**:
   - `Safety Risk` (40% default weight)
   - `Vulnerable Population Impact` (25% weight: proximity to elderly clinics, schools, anganwadis)
   - `Community Endorsements` (20% weight: neighborhood upvotes)
   - `Cost & Feasibility` (15% weight)
2. **Emergency Safety Bypass**:
   - Critical hazards tagged `LIFE_THREATENING_CRITICAL` (e.g. fallen electric wires, open manholes on school paths) bypass popularity voting completely and claim instant Tier-1 dispatch priority.
3. **Consolidation**:
   - Merges identical neighborhood complaints into unified master tickets.
4. **Transparent Scoring**:
   - Every prioritized issue exposes its mathematical formula breakdown directly to citizens.
