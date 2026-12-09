import { describe, it, expect } from 'vitest';
import { busStopDirectoryToRegistryRows, createPublicAssetRegistry, getDefaultPublicAssetRegistry } from './publicAssetRegistry.js';
import { BUS_STOP_AUDIT_DIRECTORY } from './transitAccessibilityService.js';
import { SYNTHETIC_PUBLIC_ASSET_ROWS } from '../data/publicAssetRegistrySeed.js';
import { ASSET_CLASSES, matchToRegistry } from './publicAssetDamageService.js';

describe('public-asset registry (#2749)', () => {
  it('reuses the existing bus stop directory as bus_stop assets owned by the transit authority', () => {
    const rows = busStopDirectoryToRegistryRows();
    expect(rows).toHaveLength(BUS_STOP_AUDIT_DIRECTORY.length);
    expect(rows[0]).toMatchObject({ assetId: `BUS-${BUS_STOP_AUDIT_DIRECTORY[0].stopId}`, assetClass: 'bus_stop', ownerBody: 'transit_authority', source: 'bus_stop_accessibility_audit' });
    expect(busStopDirectoryToRegistryRows('nope')).toEqual([]);
  });

  it('builds the default registry from the bus stops and the synthetic seed, covering every asset type', () => {
    const registry = getDefaultPublicAssetRegistry();
    expect(registry.skippedRows).toBe(0);
    expect(registry.all()).toHaveLength(SYNTHETIC_PUBLIC_ASSET_ROWS.length + BUS_STOP_AUDIT_DIRECTORY.length);
    expect(new Set(registry.all().map((r) => r.assetClass))).toEqual(new Set(ASSET_CLASSES));
    expect(registry.jurisdictions()).toEqual(['Bengaluru, Karnataka', 'Chennai, Tamil Nadu', 'Delhi', 'Mumbai, Maharashtra']);
    for (const row of SYNTHETIC_PUBLIC_ASSET_ROWS) expect(row.label).toMatch(/synthetic/);
  });

  it('skips invalid and duplicate rows and counts them', () => {
    const registry = createPublicAssetRegistry([
      { assetId: 'A-1', assetClass: 'bench', lat: 1, lng: 1, jurisdiction: 'X' },
      { assetId: 'A-1', assetClass: 'bench', lat: 1, lng: 1, jurisdiction: 'X' },
      { assetId: 'A-2', assetClass: 'lamp', lat: 1, lng: 1, jurisdiction: 'X' },
      { assetId: 'A-3', assetClass: 'bench', lat: 'x', lng: 1, jurisdiction: 'X' },
      { assetId: '../bad', assetClass: 'bench', lat: 1, lng: 1, jurisdiction: 'X' },
      { assetId: 'A-4', assetClass: 'bench', lat: 1, lng: 1 },
      null,
    ]);
    expect(registry.all().map((r) => r.assetId)).toEqual(['A-1']);
    expect(registry.skippedRows).toBe(6);
  });

  it('searches active assets by type, area and text, and returns copies', () => {
    const registry = getDefaultPublicAssetRegistry();
    const benches = registry.search({ assetClass: 'bench', jurisdiction: 'bengaluru, karnataka' });
    expect(benches.map((r) => r.assetId)).toEqual(['SYN-BLR-BEN-001', 'SYN-BLR-BEN-002', 'SYN-BLR-BEN-003']);
    expect(registry.search({ q: 'railing', jurisdiction: 'Bengaluru, Karnataka' })).toEqual([]); // the only railing there is decommissioned
    expect(registry.search({ q: 'SYN-DEL' }).map((r) => r.assetId)).toEqual(['SYN-DEL-BEN-001', 'SYN-DEL-SHE-001', 'SYN-DEL-FIX-001']);
    expect(registry.search({ limit: 500 }).length).toBeLessThanOrEqual(50);
    const copy = registry.get('SYN-BLR-BEN-001');
    copy.label = 'changed';
    expect(registry.get('SYN-BLR-BEN-001').label).not.toBe('changed');
    expect(registry.get('missing')).toBeNull();
  });

  it('feeds the merged service matcher directly', () => {
    const registry = getDefaultPublicAssetRegistry();
    const report = { location: { lat: 12.9279, lng: 77.6271 }, locationAccuracyM: 5 };
    const match = matchToRegistry(report, registry.all(), 'bus_stop');
    expect(match).toMatchObject({ state: 'matched', best: { assetId: 'BUS-BMTC_1042', ownerBody: 'transit_authority' } });
  });
});
