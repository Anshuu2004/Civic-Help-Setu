# Fair Civic Appointment Waitlist and Cancellation Alerts (#1696)

## Problem & Context
High-demand civic appointments (e.g., Passport Seva Kendras, RTO driving tests, sub-registrar property registrations) frequently show zero open slots for months, yet slots open up unexpectedly when other applicants cancel. Middlemen and bots often hoard these cancelled slots.

## Solution Architecture
1. **FIFO Fair Waitlist**: Queues citizens strictly by enrollment timestamp with duplicate prevention per citizen hash.
2. **Automated Cancellation Dispatch**: When a cancellation occurs, the system notifies the highest-priority applicant with an exclusive, time-bound reservation window (e.g. 15 minutes).
3. **Auditability & Privacy**: Tracks tickets and citizen hashes rather than raw biometric, phone, or Aadhaar details.
4. **Window Expiration**: If an offered slot is unclaimed within the time limit, it automatically passes to the next person in line.

## Verification
Automated test suite is located in `src/services/fairCivicAppointmentWaitlistAlertsService.test.js`, testing FIFO queueing, anti-duplication guards, cancellation alerts, and timely slot claims.
