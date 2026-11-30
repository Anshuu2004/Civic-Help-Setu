# Public Consultation Comment Deduplication and Theme Review Tool

## Overview
Issue #1687 implements a transparent comment deduplication and thematic clustering engine for civic consultation exercises (such as draft masterplans, municipal bylaws, or transit route changes).

## Capabilities & Safeguards
- **Non-Destructive Clustering**: Grouping recurring suggestions never deletes or erases individual submissions. Every thematic aggregate preserves links back to every raw individual citizen comment.
- **Explainable & Reversible Grouping**: Themes cite the explicit linguistic and keyword criteria that triggered clustering.
- **Human-in-the-Loop Oversight**: Certified policy analysts can split clusters, correct thematic misassignments, and record attributable rationales for adjustments.
