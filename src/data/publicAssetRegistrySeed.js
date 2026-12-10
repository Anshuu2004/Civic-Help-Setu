/**
 * Synthetic public-asset registry rows for the damage reporting workflow (#2749).
 *
 * Every row here is INVENTED for demos and tests: the ids, labels, owners and
 * coordinates do not describe real assets. They sit near the bus stops already
 * listed in BUS_STOP_AUDIT_DIRECTORY (src/services/transitAccessibilityService.js),
 * which the registry adapter in src/services/publicAssetRegistry.js reuses for the
 * `bus_stop` class. A deployment replaces both with the owning bodies' registry.
 *
 * Fields: assetId, assetClass (bench | bus_stop | shelter | public_fixture), label,
 * lat, lng, ownerBody (a key of the routing table, or null when unknown),
 * jurisdiction, status (active | decommissioned), nearSensitiveSite.
 */

export const SYNTHETIC_PUBLIC_ASSET_ROWS = Object.freeze([
  // Bengaluru, near the Koramangala bus stop
  { assetId: 'SYN-BLR-BEN-001', assetClass: 'bench', label: 'Bench at park gate (synthetic)', lat: 12.9283, lng: 77.6275, ownerBody: 'municipal_works', jurisdiction: 'Bengaluru, Karnataka', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-BLR-BEN-002', assetClass: 'bench', label: 'Bench beside footpath (synthetic)', lat: 12.9283, lng: 77.6276, ownerBody: 'ward_office', jurisdiction: 'Bengaluru, Karnataka', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-BLR-BEN-003', assetClass: 'bench', label: 'Bench, owner not recorded (synthetic)', lat: 12.931, lng: 77.63, ownerBody: null, jurisdiction: 'Bengaluru, Karnataka', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-BLR-SHE-001', assetClass: 'shelter', label: 'Waiting shelter near school (synthetic)', lat: 12.929, lng: 77.6262, ownerBody: 'transit_authority', jurisdiction: 'Bengaluru, Karnataka', status: 'active', nearSensitiveSite: true },
  { assetId: 'SYN-BLR-FIX-001', assetClass: 'public_fixture', label: 'Drinking-water post (synthetic)', lat: 12.9275, lng: 77.6268, ownerBody: 'municipal_works', jurisdiction: 'Bengaluru, Karnataka', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-BLR-FIX-002', assetClass: 'public_fixture', label: 'Old railing, removed (synthetic)', lat: 12.93, lng: 77.629, ownerBody: 'ward_office', jurisdiction: 'Bengaluru, Karnataka', status: 'decommissioned', nearSensitiveSite: false },
  // Delhi, near the AIIMS Ring Road bus stop
  { assetId: 'SYN-DEL-BEN-001', assetClass: 'bench', label: 'Bench at market corner (synthetic)', lat: 28.5676, lng: 77.2104, ownerBody: 'municipal_works', jurisdiction: 'Delhi', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-DEL-SHE-001', assetClass: 'shelter', label: 'Shelter near hospital gate (synthetic)', lat: 28.5668, lng: 77.2096, ownerBody: 'transit_authority', jurisdiction: 'Delhi', status: 'active', nearSensitiveSite: true },
  { assetId: 'SYN-DEL-FIX-001', assetClass: 'public_fixture', label: 'Bollard row (synthetic)', lat: 28.568, lng: 77.211, ownerBody: 'ward_office', jurisdiction: 'Delhi', status: 'active', nearSensitiveSite: false },
  // Mumbai, near the Dadar bus stop
  { assetId: 'SYN-BOM-BEN-001', assetClass: 'bench', label: 'Bench at garden edge (synthetic)', lat: 19.018, lng: 72.8436, ownerBody: 'municipal_works', jurisdiction: 'Mumbai, Maharashtra', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-BOM-FIX-001', assetClass: 'public_fixture', label: 'Pedestrian railing (synthetic)', lat: 19.0172, lng: 72.8428, ownerBody: 'ward_office', jurisdiction: 'Mumbai, Maharashtra', status: 'active', nearSensitiveSite: false },
  // Chennai, near the Adyar bus stop
  { assetId: 'SYN-MAA-SHE-001', assetClass: 'shelter', label: 'Waiting shelter (synthetic)', lat: 13.0016, lng: 80.2569, ownerBody: 'transit_authority', jurisdiction: 'Chennai, Tamil Nadu', status: 'active', nearSensitiveSite: false },
  { assetId: 'SYN-MAA-BEN-001', assetClass: 'bench', label: 'Bench near library (synthetic)', lat: 13.0008, lng: 80.2561, ownerBody: 'municipal_works', jurisdiction: 'Chennai, Tamil Nadu', status: 'active', nearSensitiveSite: false },
]);
