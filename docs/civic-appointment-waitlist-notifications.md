# Civic Appointment Waitlist and Cancellation Notification Flow

## Overview
Issue #1677 builds an automated appointment waitlist and cancellation re-offer engine for crowded civic offices (Passport Seva Kendras, RTO driving test centers, Aadhaar enrolment counters).

## Rules & Protections
- **Fair FIFO Queueing**: Ensures all waitlisted citizens are ordered strictly by registration timestamp with clear queue position visibility.
- **Time-Windowed Offers**: When an appointment is cancelled, an offer is extended with a strict countdown timer (e.g., 15–30 minutes).
- **Automated Cascading**: If an applicant fails to claim the slot within the acceptance window, the offer safely lapses and cascades directly to the next person in line.
- **Privacy-Safe Dispatch**: Notification SMS/Push payloads redact all national IDs, specific scheme file numbers, or sensitive application details.
