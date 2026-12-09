/**
 * Public-asset registry behind a small interface (#2749).
 *
 * The damage workflow needs a list of known assets to match reports against
 * (`matchToRegistry` in publicAssetDamageService.js) and to route them to the
 * owning body. This module builds that list from:
 *   - the bus stops already in BUS_STOP_AUDIT_DIRECTORY (transitAccessibilityService.js),
 *     mapped to the `bus_stop` class and owned by the transit authority, and
 *   - SYNTHETIC benches, shelters and fixtures from src/data/publicAssetRegistrySeed.js.
 *
 * A deployment swaps the rows for the owning bodies' registry by passing its own rows
 * to `createPublicAssetRegistry` (or its own object with the same methods) to the API
 * handler. Nothing here creates assets from citizen reports.
 */

import { ASSET_CLASSES } from './publicAssetDamageService.js';
import { BUS_STOP_AUDIT_DIRECTORY } from './transitAccessibilityService.js';
import { SYNTHETIC_PUBLIC_ASSET_ROWS } from '../data/publicAssetRegistrySeed.js';

const ASSET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const MAX_SEARCH_RESULTS = 50;

function validRow(row) {
  return Boolean(
    row &&
      typeof row.assetId === 'string' &&
      ASSET_ID_RE.test(row.assetId) &&
      ASSET_CLASSES.includes(row.assetClass) &&
      Number.isFinite(row.lat) &&
      Number.isFinite(row.lng) &&
      Math.abs(row.lat) <= 90 &&
      Math.abs(row.lng) <= 180 &&
      typeof row.jurisdiction === 'string' &&
      row.jurisdiction.trim()
  );
}

function copyRow(row) {
  return {
    assetId: row.assetId,
    assetClass: row.assetClass,
    label: typeof row.label === 'string' ? row.label.slice(0, 120) : row.assetId,
    lat: row.lat,
    lng: row.lng,
    ownerBody: row.ownerBody || null,
    jurisdiction: row.jurisdiction.trim(),
    status: row.status === 'decommissioned' ? 'decommissioned' : 'active',
    nearSensitiveSite: row.nearSensitiveSite === true,
    source: row.source || 'synthetic_seed',
  };
}

/** Maps the existing bus stop directory rows to registry rows. */
export function busStopDirectoryToRegistryRows(directory = BUS_STOP_AUDIT_DIRECTORY) {
  if (!Array.isArray(directory)) return [];
  return directory
    .filter((stop) => stop && typeof stop.stopId === 'string')
    .map((stop) => ({
      assetId: `BUS-${stop.stopId}`,
      assetClass: 'bus_stop',
      label: typeof stop.stopName === 'string' ? stop.stopName : stop.stopId,
      lat: Number(stop.latitude),
      lng: Number(stop.longitude),
      ownerBody: 'transit_authority',
      jurisdiction: typeof stop.jurisdiction === 'string' ? stop.jurisdiction : '',
      status: 'active',
      nearSensitiveSite: false,
      source: 'bus_stop_accessibility_audit',
    }));
}

/**
 * Wraps registry rows. Invalid rows are skipped and counted. The returned object is
 * the interface the API handler uses; a real registry can provide the same methods.
 */
export function createPublicAssetRegistry(rows, { source = 'custom' } = {}) {
  const list = [];
  let skipped = 0;
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!validRow(row) || seen.has(row.assetId)) {
      skipped += 1;
      continue;
    }
    seen.add(row.assetId);
    list.push(copyRow(row));
  }
  const byId = new Map(list.map((row) => [row.assetId, row]));
  return {
    source,
    skippedRows: skipped,
    /** All rows, as `matchToRegistry` expects them (copies). */
    all: () => list.map((row) => ({ ...row })),
    get: (assetId) => (byId.has(assetId) ? { ...byId.get(assetId) } : null),
    jurisdictions: () => [...new Set(list.map((row) => row.jurisdiction))].sort(),
    /** Search for the citizen form: class, jurisdiction and a text match on id or label. */
    search({ assetClass, jurisdiction, q, limit } = {}) {
      const text = typeof q === 'string' ? q.trim().toLowerCase().slice(0, 60) : '';
      const max = Math.min(MAX_SEARCH_RESULTS, Math.max(1, Number(limit) || 25));
      return list
        .filter((row) => row.status === 'active')
        .filter((row) => !assetClass || row.assetClass === assetClass)
        .filter((row) => !jurisdiction || row.jurisdiction.toLowerCase() === String(jurisdiction).toLowerCase())
        .filter((row) => !text || row.assetId.toLowerCase().includes(text) || row.label.toLowerCase().includes(text))
        .slice(0, max)
        .map((row) => ({ ...row }));
    },
  };
}

let defaultRegistry = null;

/** Seeded registry: existing bus stop directory plus synthetic benches, shelters and fixtures. */
export function getDefaultPublicAssetRegistry() {
  if (!defaultRegistry) {
    defaultRegistry = createPublicAssetRegistry(
      [...SYNTHETIC_PUBLIC_ASSET_ROWS, ...busStopDirectoryToRegistryRows()],
      { source: 'seed:bus_stop_directory+synthetic' }
    );
  }
  return defaultRegistry;
}
