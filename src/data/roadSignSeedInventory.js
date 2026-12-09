/**
 * Seeded SYNTHETIC road-sign inventory for the road-sign inspection workflow (#2750).
 *
 * The app has no real road-sign inventory. It does have location records: the demo
 * road segments in `roadSafetyContract.js` (SEED_ROAD_SEGMENTS, also used by the
 * road-safety dashboard). This module places a fixed, invented set of signs along
 * those segments so the workflow has an inventory to work with.
 *
 * The provider is an interface, not a database: a deployment replaces it with a
 * provider that reads the road authority's own inventory. Any object with the same
 * two async methods works:
 *
 *   listSegments() -> [{ segmentId, code, name, jurisdiction, state, district, ward, roadType, lengthMeters, speedLimitKmph }]
 *   listAssets()   -> [{ assetId, signClass, lat, lng, facingDeg, zone, lastInspectedAt, status, segmentId, jurisdiction, chainageM }]
 *
 * Asset fields follow the data model of `roadSignInventoryService.js` (#2730), so the
 * core's matching and priority rules read them unchanged. Every sign here is invented.
 */
import { SEED_ROAD_SEGMENTS } from './roadSafetyContract.js';
import { bearingDeg } from '../services/roadSignInventoryService.js';

export const SEED_INVENTORY_ID = 'synthetic-seed-1';

/** ISO 3166-2 style codes used as the jurisdiction key for access checks. */
export const STATE_JURISDICTION_CODES = Object.freeze({
  Karnataka: 'IN-KA',
  Maharashtra: 'IN-MH',
  Delhi: 'IN-DL',
  'Tamil Nadu': 'IN-TN',
  'West Bengal': 'IN-WB',
});

// The same five positions on every segment: share of the segment length from its start,
// sign class, zone and last inspection date. Dates are fixed so tests are repeatable.
const SIGN_PLAN = Object.freeze([
  { n: 1, at: 0.08, signClass: 'speed_limit', zone: 'standard', lastInspectedAt: '2026-08-12T00:00:00.000Z' },
  { n: 2, at: 0.3, signClass: 'school_zone', zone: 'school_zone', lastInspectedAt: '2025-07-01T00:00:00.000Z' },
  { n: 3, at: 0.5, signClass: 'pedestrian_crossing', zone: 'intersection', lastInspectedAt: '2026-03-20T00:00:00.000Z' },
  { n: 4, at: 0.72, signClass: 'give_way', zone: 'intersection', lastInspectedAt: '2025-05-15T00:00:00.000Z' },
  { n: 5, at: 0.9, signClass: 'direction_info', zone: 'standard', lastInspectedAt: null },
]);

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;

function toSegment(raw) {
  const jurisdiction = STATE_JURISDICTION_CODES[raw?.jurisdiction?.state];
  if (!raw?.id || !jurisdiction || !raw.startCoords || !raw.endCoords) return null;
  return {
    segmentId: raw.id,
    code: raw.code,
    name: raw.name,
    jurisdiction,
    state: raw.jurisdiction.state,
    district: raw.jurisdiction.district,
    ward: raw.jurisdiction.ward,
    roadType: raw.roadType,
    lengthMeters: raw.lengthMeters,
    speedLimitKmph: raw.speedLimitKmph,
    start: { lat: raw.startCoords.lat, lng: raw.startCoords.lng },
    end: { lat: raw.endCoords.lat, lng: raw.endCoords.lng },
  };
}

function signsFor(segment) {
  // Signs face traffic that drives from the start of the segment to its end.
  const facingDeg = Math.round(bearingDeg(segment.end, segment.start)) % 360;
  return SIGN_PLAN.map((plan) => ({
    assetId: `RS-${segment.code}-${String(plan.n).padStart(2, '0')}`,
    signClass: plan.signClass,
    lat: round(segment.start.lat + (segment.end.lat - segment.start.lat) * plan.at, 6),
    lng: round(segment.start.lng + (segment.end.lng - segment.start.lng) * plan.at, 6),
    facingDeg,
    zone: plan.zone,
    lastInspectedAt: plan.lastInspectedAt,
    status: 'active',
    segmentId: segment.segmentId,
    jurisdiction: segment.jurisdiction,
    chainageM: Math.round(segment.lengthMeters * plan.at),
    synthetic: true,
  }));
}

/**
 * Inventory provider backed by the seeded synthetic signs. Methods are async so a
 * provider that reads a remote inventory can take its place without other changes.
 */
export function createSeedInventoryProvider({ segments = SEED_ROAD_SEGMENTS } = {}) {
  const segs = segments.map(toSegment).filter(Boolean);
  const assets = segs.flatMap(signsFor);
  return Object.freeze({
    id: SEED_INVENTORY_ID,
    synthetic: true,
    async listSegments() {
      return segs.map(({ start, end, ...rest }) => ({ ...rest, start: { ...start }, end: { ...end } }));
    },
    async listAssets() {
      return assets.map((a) => ({ ...a }));
    },
  });
}
