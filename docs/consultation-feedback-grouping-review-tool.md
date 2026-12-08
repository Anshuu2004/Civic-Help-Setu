# Consultation Feedback Grouping and Review Tool (#1706)

## Problem & Context
When municipal corporations and urban planning authorities invite public objections and suggestions on draft master plans, zoning bylaws, or tree-cutting notices, thousands of public comments arrive in unstructured emails, letters, and online forms. Authorities often struggle to synthesize these inputs, leaving citizens feeling their feedback was ignored.

## Solution Architecture
1. **Thematic Clustering**: Automatically groups citizen comments into actionable topics (e.g., green buffer zones, pedestrian walkways, parking minimums).
2. **Sentiment & Intent Categorization**: Classifies submissions into `SUPPORT`, `OBJECTION`, `CONCERN`, and `AMENDMENT_SUGGESTION`.
3. **Transparent Consultation Reports**: Generates auditable public consultation outcome digests showing total citizen engagement numbers and distribution across themes.

## Verification
Automated test suite is located in `src/services/consultationFeedbackGroupingReviewToolService.test.js`, testing consultation creation, feedback submission, and thematic report synthesis.
