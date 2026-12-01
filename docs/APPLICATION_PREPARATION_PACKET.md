# Printable Application Preparation Packet (#1522)

## Overview
Generates a structured, printable application preparation packet from Civic Help Setu service records, keeping official facts (`officialUrl`, `lastVerified`, `fees`, `timeline`, `steps`) strictly separate from citizen-entered checklist progress and notes.

## Architecture
- **Service (`src/services/applicationPreparationPacketService.js`)**:
  - `buildApplicationPreparationPacket` builds `officialSection` (`isOfficial: true`, marking missing fields as `Unverified / ...`) and `userSection` (`isOfficial: false`, readiness %, checklist, notes).
  - `formatPrintablePacketText` formats an offline-friendly plain-text packet.
  - `savePreparationPacketDraft` / `loadPreparationPacketDraft` / `migrateLegacyPacketDraft` persist progress safely in `localStorage` (`PREPARATION_PACKET_KEY`) with schema version `1`.
  - `publishOfficialPacketTemplate` enforces `admin`/`maintainer` authorization (`401`/`403`) and logs to `PREPARATION_PACKET_AUDIT_KEY`.
- **API (`api/_lib/handlers/preparation-packet.js`)**:
  - Registered at `/api/preparation-packet` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /generate`, `POST /template`.
- **UI (`src/pages/ApplicationPreparationPacketWorkspace.jsx`)**:
  - Routed at `/preparation-packet` and `/application-packet` in `src/App.jsx`.

## Data Handling & Limitations
- Rejects Aadhaar numbers, emails, phone numbers, passwords, and OTPs (`pii_rejected`).
- Template overrides and audit logs fall back to in-memory storage in serverless/SSR environments.
