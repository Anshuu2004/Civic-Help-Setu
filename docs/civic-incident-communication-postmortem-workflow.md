# Civic Incident Communication & Postmortem Workflow (#1904)

## Overview
Provides a structured workflow for publishing citizen-safe incident advisories, tracking resolution timelines, and compiling blameless postmortems.

## Key Features
- **Advisory Sanitization**: Automatically redacts internal IPv4 addresses and email addresses from public-facing updates.
- **Lifecycle Tracking**: Supports `INVESTIGATING`, `IDENTIFIED`, `MONITORING`, and `RESOLVED` states.
- **Blameless Postmortems**: Enforces root-cause documentation and actionable remediation items.

## Verification
Run `npx vitest run src/services/civicIncidentCommunicationPostmortemService.test.js`.
