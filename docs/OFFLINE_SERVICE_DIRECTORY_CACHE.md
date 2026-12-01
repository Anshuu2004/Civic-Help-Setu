# Offline-Friendly Read-Only Service Directory Cache (#1563)

## Overview
Provides a versioned, read-only, zero-PII offline snapshot of the Civic Help Setu public service directory so citizens can browse and search official service guidance even during network interruptions.

## Architecture
- **Service (`src/services/offlineServiceDirectoryCacheService.js`)**:
  - `sanitizeDirectoryEntry` strips personal data (`hasForbiddenPII`) and validates HTTP/HTTPS `officialUrl` links (`safeHttpUrl`), returning frozen read-only records (`readOnly: true`).
  - `migrateLegacyDirectorySnapshot` safely upgrades legacy array/unversioned cache payloads to `DIRECTORY_CACHE_SCHEMA_VERSION = 1`.
  - `getOfflineDirectorySnapshot` and `queryOfflineServiceDirectory` recover cleanly from corrupt or missing `localStorage` data using `getAllServices()` and compute staleness (`ageHours`, `isStale`).
  - `purgeOfflineServiceDirectoryCache` is gated to `admin` / `maintainer` roles (`authorizeCacheAdmin`).
- **API (`api/_lib/handlers/offline-directory-cache.js`)**:
  - Registered at `/api/offline-directory-cache` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `POST /sync`, `POST /purge`.
- **UI (`src/pages/OfflineDirectoryCacheWorkspace.jsx`)**:
  - Routed at `/offline-directory` and `/offline-service-directory` in `src/App.jsx`.

## Privacy & Limitations
- Never stores Aadhaar numbers, passwords, OTPs, emails, or phone numbers in the directory cache.
- Read-only snapshot: citizens cannot mutate official service records offline.
