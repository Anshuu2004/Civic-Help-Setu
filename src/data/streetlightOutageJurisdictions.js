/**
 * Synthetic demo inventory for the streetlight outage reporting workflow (#2744).
 *
 * Everything here is invented for demos and tests: the jurisdiction, ward names,
 * pole ids, feeders, coordinates and the dark zone. It is NOT a real pole
 * inventory. A deployment passes its own list to
 * createStreetlightOutageReportsHandler({ jurisdictions }).
 *
 * Shape (checked by validateJurisdictions in streetlightOutageWorkflow.js):
 *   id, name, utcOffsetMinutes, nightBand [fromHour, toHour], center {lat, lon}, radiusKm,
 *   wards [], poles [{ id, lat, lon, feeder, ward, criticalClass, label }],
 *   zones [{ id, reason, center, radiusM, activeBand }]  (intentionally dark places)
 */
export const DEMO_STREETLIGHT_JURISDICTIONS = Object.freeze([
  Object.freeze({
    id: 'demo-city',
    name: 'Demo City (synthetic data)',
    utcOffsetMinutes: 330,
    nightBand: [18, 6],
    center: { lat: 30.7046, lon: 76.7179 },
    radiusKm: 15,
    wards: ['ward-1', 'ward-2', 'ward-3'],
    poles: [
      { id: 'DC-W1-001', lat: 30.7, lon: 76.7, feeder: 'F-11', ward: 'ward-1', criticalClass: 'none', label: 'Market road' },
      { id: 'DC-W1-002', lat: 30.7004, lon: 76.7, feeder: 'F-11', ward: 'ward-1', criticalClass: 'junction', label: 'Main junction' },
      { id: 'DC-W1-003', lat: 30.7008, lon: 76.7, feeder: 'F-11', ward: 'ward-1', criticalClass: 'crossing', label: 'Pedestrian crossing' },
      { id: 'DC-W2-001', lat: 30.71, lon: 76.71, feeder: 'F-21', ward: 'ward-2', criticalClass: 'school', label: 'School gate road' },
      { id: 'DC-W2-002', lat: 30.7104, lon: 76.7106, feeder: 'F-21', ward: 'ward-2', criticalClass: 'hospital_access', label: 'Clinic access road' },
      { id: 'DC-W3-001', lat: 30.72, lon: 76.72, feeder: 'F-31', ward: 'ward-3', criticalClass: 'none', label: 'Park edge path' },
      { id: 'DC-W3-002', lat: 30.721, lon: 76.723, feeder: 'F-31', ward: 'ward-3', criticalClass: 'underpass', label: 'Rail underpass' },
    ],
    zones: [
      { id: 'DZ-1', reason: 'dark-sky section of the park (synthetic)', center: { lat: 30.72, lon: 76.72 }, radiusM: 80, activeBand: null },
    ],
  }),
]);
