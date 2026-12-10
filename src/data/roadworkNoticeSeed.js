/**
 * SYNTHETIC roadwork notices for the noticeboard (#2841). Roads, wards, departments, phone numbers
 * and sources are invented; 0000 numbers are not real lines. A deployment replaces these with
 * notices published by the road-owning department.
 */

const SOURCE = { name: 'Demo Public Works Department order (synthetic)', url: 'https://example.org/synthetic-roadwork-order', referenceDate: '2026-11-01T00:00:00.000Z' };

const mk = (id, title, ward, segments, diversion, startDate, endDate, dept, lastVerifiedAt) => ({
  id,
  title,
  ward,
  segments,
  diversion,
  startDate,
  endDate,
  department: dept,
  officialSource: SOURCE,
  reviewStatus: 'published',
  lastVerifiedAt,
  createdAt: '2026-10-01T06:00:00.000Z',
  history: [{ id: `${id}-h1`, at: lastVerifiedAt, action: 'published', actorRole: 'admin', actorId: 'seed-moderator', reason: 'Synthetic seed record.', changes: {} }],
});

const PWD = { name: 'Demo PWD Division 2', phone: '0000 000 0001', email: 'pwd-div2@example.org' };
const JAL = { name: 'Demo Water Works Unit', phone: '0000 000 0002', email: '' };

export const SEED_ROADWORK_NOTICES = [
  mk('rw-seed-001', 'Resurfacing on Demo Market Road', 'Ward 4 (demo)', [{ road: 'Demo Market Road', from: 'Demo Chowk', to: 'Demo Bridge' }], 'Two-wheelers use Demo Lane 3. Buses stop at Demo Chowk and do not enter the road until work ends.', '2026-11-20', '2027-01-31', PWD, '2026-12-01T09:00:00.000Z'),
  mk('rw-seed-002', 'Pipeline trench on Station Link Road', 'Ward 7 (demo)', [{ road: 'Station Link Road', from: 'Demo Station Gate', to: 'Demo Hospital Corner' }, { road: 'Demo Hospital Corner', from: 'Station Link Road', to: 'Ring Road' }], 'One lane stays open. Heavy vehicles use Ring Road.', '2026-12-01', '2026-12-20', JAL, '2026-12-02T09:00:00.000Z'),
  mk('rw-seed-003', 'Drain culvert repair at Demo Park Road', 'Ward 4 (demo)', [{ road: 'Demo Park Road', from: 'Demo Park Gate', to: 'Demo Lane 2' }], 'Road closed to vehicles. Walk through the park side path.', '2027-01-10', '2027-02-20', PWD, '2026-12-03T09:00:00.000Z'),
  mk('rw-seed-004', 'Footpath tiling on Demo Library Street', 'Ward 9 (demo)', [{ road: 'Demo Library Street', from: 'Demo Library', to: 'Demo School Gate' }], 'No diversion. Pedestrians use the opposite footpath.', '2026-10-01', '2026-11-15', PWD, '2026-10-02T09:00:00.000Z'),
];
