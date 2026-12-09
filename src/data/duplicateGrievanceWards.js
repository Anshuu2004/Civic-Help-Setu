/**
 * SYNTHETIC wards, assets and categories for the duplicate grievance workflow (#2753).
 *
 * These are made-up demo values, not real municipal wards or a real asset register.
 * They are used by the browser demo and as the API default. A deployment passes its own
 * lists to createDuplicateGrievancesHandler({ wards, assets }) and createDuplicateGrievanceWorkflow().
 *
 * Shape: ward { id, label }; asset { id, ward, category, label }. Ids follow the core
 * service's id rules (letters, digits, "_" and "-").
 */
export const GRIEVANCE_CATEGORIES = Object.freeze(['streetlight', 'drainage', 'road', 'water_supply', 'garbage', 'other']);

export const DEMO_GRIEVANCE_WARDS = Object.freeze([
  Object.freeze({ id: 'demo-ward-01', label: 'Demo ward 1 (market area)' }),
  Object.freeze({ id: 'demo-ward-02', label: 'Demo ward 2 (riverside)' }),
  Object.freeze({ id: 'demo-ward-03', label: 'Demo ward 3 (station road)' }),
]);

export const DEMO_GRIEVANCE_ASSETS = Object.freeze([
  Object.freeze({ id: 'SL-DEMO-0101', ward: 'demo-ward-01', category: 'streetlight', label: 'Streetlight SL-DEMO-0101 (market gate)' }),
  Object.freeze({ id: 'SL-DEMO-0102', ward: 'demo-ward-01', category: 'streetlight', label: 'Streetlight SL-DEMO-0102 (bus stop)' }),
  Object.freeze({ id: 'DR-DEMO-0103', ward: 'demo-ward-01', category: 'drainage', label: 'Drain DR-DEMO-0103 (fish market lane)' }),
  Object.freeze({ id: 'RD-DEMO-0201', ward: 'demo-ward-02', category: 'road', label: 'Road segment RD-DEMO-0201 (river road)' }),
  Object.freeze({ id: 'WS-DEMO-0202', ward: 'demo-ward-02', category: 'water_supply', label: 'Public tap WS-DEMO-0202 (ghat)' }),
  Object.freeze({ id: 'GB-DEMO-0301', ward: 'demo-ward-03', category: 'garbage', label: 'Garbage point GB-DEMO-0301 (station exit)' }),
  Object.freeze({ id: 'SL-DEMO-0302', ward: 'demo-ward-03', category: 'streetlight', label: 'Streetlight SL-DEMO-0302 (level crossing)' }),
]);
