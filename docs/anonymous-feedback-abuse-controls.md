# Anonymous Feedback with Abuse Controls

## Overview
Issue #1549 introduces a citizen feedback collection mechanism that protects resident privacy while preventing automated abuse, spam flooding, and sensitive personally identifiable information (PII) leakage.

## Security & Anti-Abuse Measures
1. **Zero-PII Hashing**:
   - IP addresses and client user agents are salted and hashed into opaque client tokens. Raw IP addresses are never persisted in the database.
   - PII inspection rules automatically intercept and reject submissions containing 12-digit Aadhaar patterns, PAN formats, or 10-digit Indian phone numbers.
2. **Rate Limiting**:
   - Sliding-window rate limiter limits submissions per client token to prevent denial-of-service and review fatigue.
3. **Bot Mitigation**:
   - Transparent honeypot inputs trap automated scrapers and headless submission bots.
4. **Content Moderation & Spam Detection**:
   - Known spam keywords and promotional link injections are automatically routed to `FLAGGED_SPAM` status for manual review before any public or internal dashboard display.
5. **Role-Based Review**:
   - Only authorized administrators or designated moderators can approve or reject feedback items.
