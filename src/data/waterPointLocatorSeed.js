/**
 * SYNTHETIC water point fixtures for the locator (#2839). The names, wards, coordinates and
 * sources are invented for demonstration and tests; they are not real taps or real departments.
 * A deployment replaces these with records entered or imported by the water department.
 */

const SOURCE = { name: 'Demo Municipal Water Department (synthetic)', url: 'https://example.org/synthetic-water-register', referenceDate: '2026-10-01T00:00:00.000Z' };

const base = (id, name, ward, locality, lat, lng, sourceType, hours, accessibilityNotes, lastVerifiedAt) => ({
  id,
  name,
  ward,
  locality,
  lat,
  lng,
  sourceType,
  hours,
  accessibilityNotes,
  officialSource: SOURCE,
  reviewStatus: 'published',
  lastVerifiedAt,
  createdAt: '2026-09-01T06:00:00.000Z',
  statusReports: [],
  history: [
    {
      id: `${id}-h1`,
      at: lastVerifiedAt,
      action: 'published',
      actorRole: 'admin',
      actorId: 'seed-moderator',
      reason: 'Synthetic seed record.',
      changes: {},
    },
  ],
});

export const SEED_WATER_POINTS = [
  base('wp-seed-001', 'Sample Tap near Demo Park', 'Ward 4 (demo)', 'Demo Park Road', 26.8467, 80.9462, 'tap', { allDay: false, open: '06:00', close: '20:00' }, 'Ramp to the tap stand; tap height 80 cm.', '2026-11-20T09:00:00.000Z'),
  base('wp-seed-002', 'Sample Water Kiosk, Demo Bus Stand', 'Ward 4 (demo)', 'Demo Bus Stand', 26.8501, 80.9488, 'kiosk', { allDay: false, open: '05:30', close: '22:00' }, 'Step-free access; kiosk button reachable from a seated position.', '2026-11-28T09:00:00.000Z'),
  base('wp-seed-003', 'Sample Handpump, Demo Lane 2', 'Ward 4 (demo)', 'Demo Lane 2', 26.8433, 80.9419, 'handpump', { allDay: true }, '', '2026-06-02T09:00:00.000Z'),
  base('wp-seed-004', 'Sample Tap at Demo Dispensary', 'Ward 7 (demo)', 'Demo Dispensary Gate', 26.8602, 80.9301, 'tap', { allDay: false, open: '08:00', close: '18:00' }, 'Level path from the gate.', '2026-11-15T09:00:00.000Z'),
  base('wp-seed-005', 'Sample Tank, Demo Market', 'Ward 7 (demo)', 'Demo Market', 26.8625, 80.9344, 'tank', { allDay: false, open: '06:00', close: '21:00' }, 'Uneven ground near the tank.', '2026-10-25T09:00:00.000Z'),
  base('wp-seed-006', 'Sample Dispenser, Demo Library', 'Ward 9 (demo)', 'Demo Library', 26.8711, 80.9555, 'dispenser', { allDay: false, open: '09:00', close: '19:00' }, 'Accessible dispenser at wheelchair height.', '2026-12-01T09:00:00.000Z'),
];
