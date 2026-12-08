# Accessibility conformance tracker

Route: `/accessibility-conformance`

## What it records

Defects mapped to a WCAG 2.2 success criterion and a citizen flow, whether found by an automated or
a manual check, and each status change with a note. It covers a subset of criteria and produces no
score or conformance statement. See https://www.w3.org/TR/WCAG22/.

Status goes open, fixed, verified. Verifying needs a manual check.

## Data and permissions

Stored in `localStorage` under `civic_a11y_conformance_v1`. The role selector (viewer, tester,
verifier) guides the workflow in the browser only. It is not authentication, and anyone with the
browser can switch it. Do not put personal data in evidence notes. Unreadable saved data is
reported and left untouched.
