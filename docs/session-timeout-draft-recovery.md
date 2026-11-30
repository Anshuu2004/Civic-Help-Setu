# Session Timeout Warnings and Safe Draft Recovery

## Overview
Issue #1557 introduces proactive session timeout monitors with accessible user countdowns and safe draft snapshot persistence to prevent data loss when citizens face interruptions or delays while filling complex civic forms.

## Safeguards & Behaviors
- **Two-Minute Advance Countdown**: Emits an early `WARNING` event with seconds remaining and clear options to extend the session.
- **Auto-Draft Sanitization**: Automatically scrubs sensitive fields (passwords, PINs, OTPs, full Aadhaar numbers) before saving draft snapshots to persistent storage.
- **Versioned Recovery**: Tracks snapshot revisions so citizens can pick up exactly where they left off upon re-authenticating.
