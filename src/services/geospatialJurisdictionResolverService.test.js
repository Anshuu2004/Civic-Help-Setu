import { describe, expect, it } from 'vitest';
import {
  JurisdictionError,
  ROLE_PERMISSIONS,
  chainDigest,
  createJurisdictionRegistry,
  distanceToPolygonEdgeM,
  normalizePolygon,
  pointInPolygon,
  resolveWithFallback,
} from './geospatialJurisdictionResolverService';

// All boundaries below are SYNTHETIC rectangles near (10 N, 20 E). They are not real wards.
const sq = (w, s, e, n) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
const WARD_A = sq(20.0, 10.0, 20.01, 10.01);
const WARD_B = sq(20.01, 10.0, 20.02, 10.01);

const admin = { id: 'adm-1', role: 'boundary_admin' };
const admin2 = { id: 'adm-2', role: 'boundary_admin' };
const svc = { id: 'svc', role: 'service' };
const citizen = { id: 'cit-1', role: 'citizen' };
const officer = { id: 'off-1', role: 'officer' };
const auditor = { id: 'aud-1', role: 'auditor' };

function makeRegistry(nowIso = '2026-12-08T00:00:00Z') {
  let clock = Date.parse(nowIso);
  const reg = createJurisdictionRegistry({ now: () => new Date(clock).toISOString() });
  reg.publishBoundary(admin, { boundaryId: 'A', wardId: 'ward-a', wardName: 'Ward A', department: 'dept-roads', polygon: WARD_A, effectiveFrom: '2026-01-01T00:00:00Z', source: 'synthetic test fixture v1' });
  reg.publishBoundary(admin, { boundaryId: 'B', wardId: 'ward-b', wardName: 'Ward B', department: 'dept-water', polygon: WARD_B, effectiveFrom: '2026-01-01T00:00:00Z', source: 'synthetic test fixture v1' });
  return { reg, setNow: (iso) => { clock = Date.parse(iso); } };
}

describe('geometry', () => {
  const poly = normalizePolygon(WARD_A);

  it('point in polygon: inside, outside and on the edge', () => {
    expect(pointInPolygon(20.005, 10.005, poly)).toBe(true);
    expect(pointInPolygon(20.02, 10.005, poly)).toBe(false);
    expect(pointInPolygon(20.01, 10.005, poly)).toBe(true);
    expect(pointInPolygon(20.0, 10.0, poly)).toBe(true);
  });

  it('distance to edge is about 0.001 degree of latitude per 110.6 m', () => {
    const d = distanceToPolygonEdgeM(20.005, 10.0095, poly);
    expect(d).toBeGreaterThan(50);
    expect(d).toBeLessThan(60);
    expect(distanceToPolygonEdgeM(20.01, 10.005, poly)).toBe(0);
  });

  it('holes are outside', () => {
    const donut = normalizePolygon([...sq(20, 10, 20.03, 10.03), [[20.01, 10.01], [20.01, 10.02], [20.02, 10.02], [20.02, 10.01], [20.01, 10.01]]]);
    expect(pointInPolygon(20.015, 10.015, donut)).toBe(false);
    expect(pointInPolygon(20.005, 10.005, donut)).toBe(true);
  });

  it('concave polygons are handled', () => {
    const ell = normalizePolygon([[[20, 10], [20.02, 10], [20.02, 10.01], [20.01, 10.01], [20.01, 10.02], [20, 10.02], [20, 10]]]);
    expect(pointInPolygon(20.005, 10.015, ell)).toBe(true);
    expect(pointInPolygon(20.015, 10.015, ell)).toBe(false);
  });

  it('rejects bad polygons', () => {
    expect(() => normalizePolygon([])).toThrow(JurisdictionError);
    expect(() => normalizePolygon([[[0, 0], [1, 0], [1, 1]]])).toThrow(/4 points/);
    expect(() => normalizePolygon([[[0, 0], [1, 0], [1, 1], [0, 1]]])).toThrow(/not closed/);
    expect(() => normalizePolygon([[[0, 0], [2, 2], [2, 0], [0, 1], [0, 0]]])).toThrow(/crosses itself/);
    expect(() => normalizePolygon([[[0, 0], [1, 0], [2, 0], [0, 0]]])).toThrow(/zero area/);
    expect(() => normalizePolygon([[[0, 0], [1, 0], [1, 95], [0, 0]]])).toThrow(/invalid/);
    expect(() => normalizePolygon([[[NaN, 0], [1, 0], [1, 1], [NaN, 0]]])).toThrow(/invalid/);
    expect(() => normalizePolygon(sq(-179, 0, 179, 1))).toThrow(/antimeridian/);
  });
});

describe('resolve', () => {
  it('confident deep inside one ward, with version and advisory flags', () => {
    const { reg } = makeRegistry();
    const r = reg.resolve(svc, { lat: 10.005, lng: 20.005 });
    expect(r.status).toBe('confident');
    expect(r.candidates[0]).toMatchObject({ wardId: 'ward-a', department: 'dept-roads', boundaryVersion: 1, inside: true });
    expect(r.needsHumanConfirmation).toBe(false);
    expect(r.advisory).toBe(true);
    expect(r.autoActionTaken).toBe(false);
    expect(r.explanation).toMatch(/Ward A/);
  });

  it('is ambiguous near a shared border and lists both wards', () => {
    const { reg } = makeRegistry();
    const r = reg.resolve(svc, { lat: 10.005, lng: 20.00995 });
    expect(r.status).toBe('ambiguous');
    expect(r.candidates.map((c) => c.wardId).sort()).toEqual(['ward-a', 'ward-b']);
    expect(r.needsHumanConfirmation).toBe(true);
  });

  it('a larger GPS accuracy widens the ambiguous zone', () => {
    const { reg } = makeRegistry();
    const q = { lat: 10.005, lng: 20.0085 };
    expect(reg.resolve(svc, q).status).toBe('confident');
    expect(reg.resolve(svc, { ...q, accuracyM: 300 }).status).toBe('ambiguous');
  });

  it('buffer is clamped to the minimum and maximum', () => {
    const { reg } = makeRegistry();
    expect(reg.resolve(svc, { lat: 10.005, lng: 20.005, accuracyM: 0 }).bufferM).toBe(15);
    expect(reg.resolve(svc, { lat: 10.005, lng: 20.005, accuracyM: 999999 }).bufferM).toBe(5000);
  });

  it('no_match far away; ambiguous just outside a ward within the buffer', () => {
    const { reg } = makeRegistry();
    expect(reg.resolve(svc, { lat: 11, lng: 21 }).status).toBe('no_match');
    const r = reg.resolve(svc, { lat: 10.0, lng: 19.99995, accuracyM: 20 });
    expect(r.status).toBe('ambiguous');
    expect(r.candidates[0].inside).toBe(false);
  });

  it('exact border point is inside both wards, reported as overlap for a person', () => {
    const { reg } = makeRegistry();
    const r = reg.resolve(svc, { lat: 10.005, lng: 20.01 });
    expect(r.status).toBe('overlap');
    expect(r.needsHumanConfirmation).toBe(true);
  });

  it('reports overlapping data as overlap', () => {
    const { reg } = makeRegistry();
    reg.publishBoundary(admin, { boundaryId: 'C', wardId: 'ward-c', department: 'dept-x', polygon: sq(20.004, 10.004, 20.006, 10.006), effectiveFrom: '2026-02-01T00:00:00Z', source: 'synthetic overlap fixture' });
    expect(reg.resolve(svc, { lat: 10.005, lng: 20.005 }).status).toBe('overlap');
  });

  it('validates the query', () => {
    const { reg } = makeRegistry();
    expect(() => reg.resolve(svc, { lat: 91, lng: 0 })).toThrow(/coordinates/);
    expect(() => reg.resolve(svc, { lat: 'a', lng: 0 })).toThrow(/coordinates/);
    expect(() => reg.resolve(svc, undefined)).toThrow(/coordinates/);
    expect(() => reg.resolve(svc, { lat: 10, lng: 20, accuracyM: -1 })).toThrow(/accuracyM/);
    expect(() => reg.resolve(svc, { lat: 10, lng: 20, at: 'x' })).toThrow(/ISO/);
  });

  it('is deterministic', () => {
    const { reg } = makeRegistry();
    const q = { lat: 10.005, lng: 20.00995 };
    expect(JSON.stringify(reg.resolve(svc, q))).toBe(JSON.stringify(reg.resolve(svc, q)));
  });

  it('returns unavailable and routes to manual triage when no boundary is in force', () => {
    const reg = createJurisdictionRegistry();
    const r = reg.resolve(svc, { lat: 10, lng: 20 });
    expect(r.status).toBe('unavailable');
    expect(r.route).toBe('manual_triage');
    const { reg: r2 } = makeRegistry();
    expect(r2.resolve(svc, { lat: 10.005, lng: 20.005, at: '2025-06-01T00:00:00Z' }).status).toBe('unavailable');
  });
});

describe('version history, as-of resolution and rollback', () => {
  it('a redrawn boundary applies from its effective date; history is kept', () => {
    const { reg } = makeRegistry();
    // Ward A is redrawn smaller from 2026-06-01: the east part moves out of A.
    reg.publishBoundary(admin, { boundaryId: 'A', wardId: 'ward-a', wardName: 'Ward A', department: 'dept-roads', polygon: sq(20.0, 10.0, 20.006, 10.01), effectiveFrom: '2026-06-01T00:00:00Z', source: 'synthetic redraw' });
    reg.publishBoundary(admin, { boundaryId: 'B', wardId: 'ward-b', wardName: 'Ward B', department: 'dept-water', polygon: sq(20.006, 10.0, 20.02, 10.01), effectiveFrom: '2026-06-01T00:00:00Z', source: 'synthetic redraw' });
    const point = { lat: 10.005, lng: 20.008 };
    const before = reg.resolve(svc, { ...point, at: '2026-03-01T00:00:00Z', accuracyM: 15 });
    const after = reg.resolve(svc, { ...point, at: '2026-07-01T00:00:00Z', accuracyM: 15 });
    expect(before.candidates[0]).toMatchObject({ wardId: 'ward-a', boundaryVersion: 1 });
    expect(after.candidates[0]).toMatchObject({ wardId: 'ward-b', boundaryVersion: 2 });
    expect(after.status).toBe('confident');
    const h = reg.history('A');
    expect(h).toHaveLength(2);
    expect(h[0].effectiveTo).toBe('2026-06-01T00:00:00.000Z');
    expect(h[1].effectiveTo).toBeNull();
  });

  it('versions must move forward in time', () => {
    const { reg } = makeRegistry();
    expect(() => reg.publishBoundary(admin, { boundaryId: 'A', wardId: 'ward-a', department: 'd', polygon: WARD_A, effectiveFrom: '2026-01-01T00:00:00Z', source: 'synthetic again' })).toThrow(/after the current/);
  });

  it('rollback publishes a new version copying the old one; nothing is edited', () => {
    const { reg } = makeRegistry();
    reg.publishBoundary(admin, { boundaryId: 'A', wardId: 'ward-a', department: 'dept-roads', polygon: sq(20, 10, 20.004, 10.01), effectiveFrom: '2026-06-01T00:00:00Z', source: 'synthetic bad redraw' });
    const rb = reg.rollbackBoundary(admin2, 'A', 1, '2026-08-01T00:00:00Z', 'Redraw was published by mistake.');
    expect(rb.version).toBe(3);
    expect(rb.rollbackOf).toBe(1);
    expect(reg.history('A')).toHaveLength(3);
    const r = reg.resolve(svc, { lat: 10.005, lng: 20.008, at: '2026-09-01T00:00:00Z', accuracyM: 15 });
    expect(r.candidates[0]).toMatchObject({ wardId: 'ward-a', boundaryVersion: 3 });
    expect(() => reg.rollbackBoundary(admin, 'A', 9, '2026-10-01T00:00:00Z', 'No such version here')).toThrow(/not found/);
    expect(() => reg.rollbackBoundary(admin, 'A', 1, '2026-10-01T00:00:00Z', 'short')).toThrow(/reason/);
  });

  it('validates publish input', () => {
    const { reg } = makeRegistry();
    const base = { boundaryId: 'Z', wardId: 'w', department: 'd', polygon: WARD_A, effectiveFrom: '2026-01-01T00:00:00Z', source: 'synthetic input check' };
    expect(() => reg.publishBoundary(admin, { ...base, boundaryId: '../x' })).toThrow(/boundaryId/);
    expect(() => reg.publishBoundary(admin, { ...base, source: '' })).toThrow(/source/);
    expect(() => reg.publishBoundary(admin, { ...base, effectiveFrom: 'soon' })).toThrow(/effectiveFrom/);
    expect(() => reg.publishBoundary(admin, null)).toThrow(/required/);
  });
});

describe('roles, corrections and audit', () => {
  it('enforces roles and audits denials', () => {
    const { reg } = makeRegistry();
    expect(() => reg.publishBoundary(citizen, { boundaryId: 'Q' })).toThrow(/Not permitted/);
    expect(() => reg.resolve(auditor, { lat: 10, lng: 20 })).toThrow(/Not permitted/);
    expect(() => reg.exportAudit(svc)).toThrow(/Not permitted/);
    expect(reg.exportAudit(auditor).some((e) => e.type === 'access_denied')).toBe(true);
    expect(ROLE_PERMISSIONS.citizen).not.toContain('publish');
  });

  it('citizen correction goes to review by someone else and only then becomes an override', () => {
    const { reg } = makeRegistry();
    const c = reg.submitCorrection(citizen, 'case-77', 'ward-b', 'I live on the east side of the road.');
    expect(reg.overrideFor('case-77')).toBeNull();
    expect(() => reg.reviewCorrection(citizen, c.id, true, 'approving my own request')).toThrow(/Not permitted/);
    expect(() => reg.reviewCorrection(officer, c.id, true, 'short')).toThrow(/rationale/);
    reg.reviewCorrection(officer, c.id, true, 'Checked the survey map, east side is ward B.');
    expect(reg.overrideFor('case-77')).toMatchObject({ wardId: 'ward-b' });
    expect(() => reg.reviewCorrection(officer, c.id, false, 'reviewing it again')).toThrow(/already/);
  });

  it('a rejected correction creates no override; officer cannot review their own', () => {
    const { reg } = makeRegistry();
    const c = reg.submitCorrection(citizen, 'case-78', 'ward-b', 'Please move this case to ward B.');
    reg.reviewCorrection(officer, c.id, false, 'Survey map shows ward A.');
    expect(reg.overrideFor('case-78')).toBeNull();
    const c2 = reg.submitCorrection({ id: 'off-2', role: 'citizen' }, 'case-79', 'ward-b', 'Resident reported the other ward.');
    expect(() => reg.reviewCorrection({ id: 'off-2', role: 'officer' }, c2.id, true, 'my own submission')).toThrow(/Not permitted/);
  });

  it('officer role cannot submit corrections; inputs are validated', () => {
    const { reg } = makeRegistry();
    expect(() => reg.submitCorrection(officer, 'c', 'w', 'a long enough reason')).toThrow(/Not permitted/);
    expect(() => reg.submitCorrection(citizen, 'bad id!', 'w', 'a long enough reason')).toThrow(/caseRef/);
    expect(() => reg.submitCorrection(citizen, 'c', 'w', 'x')).toThrow(/reason/);
    expect(() => reg.reviewCorrection(officer, 'cor-9999', true, 'does not exist here')).toThrow(/not found/);
  });

  it('audit log holds only a coarse cell, never the exact coordinates', () => {
    const { reg } = makeRegistry();
    reg.resolve(svc, { lat: 10.0054321, lng: 20.0087654 });
    const text = JSON.stringify(reg.exportAudit(auditor));
    expect(text).not.toContain('10.0054321');
    expect(text).not.toContain('20.0087654');
    expect(text).toContain('10.01,20.01');
  });

  it('long numbers in correction reasons are masked', () => {
    const { reg } = makeRegistry();
    reg.submitCorrection(citizen, 'case-80', 'ward-b', 'Call me on 9876543210 about this.');
    expect(JSON.stringify(reg.exportAudit(auditor))).not.toContain('9876543210');
  });

  it('audit chain verifies and detects a changed event body', () => {
    const { reg } = makeRegistry();
    reg.resolve(svc, { lat: 10.005, lng: 20.005 });
    expect(reg.verifyChain()).toEqual({ ok: true, length: 3 });
    const ev = reg.exportAudit(auditor)[0];
    const { prev, digest, ...body } = ev;
    expect(chainDigest(prev + JSON.stringify({ ...body, actorId: 'x' }))).not.toBe(digest);
  });
});

describe('retention', () => {
  it('purges old reviewed corrections and their overrides, keeps pending ones', () => {
    const { reg, setNow } = makeRegistry();
    const a = reg.submitCorrection(citizen, 'case-1', 'ward-b', 'Please move this to ward B.');
    reg.reviewCorrection(officer, a.id, true, 'Survey map confirms ward B.');
    reg.submitCorrection(citizen, 'case-2', 'ward-b', 'Please move this one as well.');
    setNow('2027-03-01T00:00:00Z');
    expect(() => reg.purgeReviewedCorrections(officer, 30)).toThrow(/Not permitted/);
    expect(() => reg.purgeReviewedCorrections(admin, -1)).toThrow(/maxAgeDays/);
    expect(reg.purgeReviewedCorrections(admin, 30)).toEqual({ removed: 1 });
    expect(reg.overrideFor('case-1')).toBeNull();
    expect(() => reg.reviewCorrection(officer, 'cor-0002', false, 'still pending so reviewable')).not.toThrow();
  });
});

describe('snapshots and fallback', () => {
  it('a snapshot restores the registry and rejects tampering', () => {
    const { reg } = makeRegistry();
    const snap = reg.exportSnapshot(admin);
    const fresh = createJurisdictionRegistry();
    fresh.importSnapshot(admin, snap);
    expect(fresh.resolve(svc, { lat: 10.005, lng: 20.005, at: '2026-12-01T00:00:00Z' }).status).toBe('confident');
    expect(() => fresh.importSnapshot(admin, { ...snap, data: snap.data.replace('ward-a', 'ward-z') })).toThrow(/integrity/);
    expect(() => fresh.importSnapshot(svc, snap)).toThrow(/Not permitted/);
  });

  it('falls back to the last known good registry when the primary breaks', () => {
    const { reg: good } = makeRegistry();
    const broken = { resolve() { throw new TypeError('storage offline'); } };
    const r = resolveWithFallback(svc, { lat: 10.005, lng: 20.005 }, broken, good);
    expect(r.source).toBe('fallback');
    expect(r.degraded).toBe(true);
    expect(r.status).toBe('confident');
  });

  it('does not hide invalid input or permission errors behind the fallback', () => {
    const { reg } = makeRegistry();
    expect(() => resolveWithFallback(svc, { lat: 99, lng: 0 }, reg, reg)).toThrow(/coordinates/);
    expect(() => resolveWithFallback(auditor, { lat: 10, lng: 20 }, reg, reg)).toThrow(/Not permitted/);
  });

  it('without a fallback the primary error surfaces; with a healthy primary it answers', () => {
    const { reg } = makeRegistry();
    const broken = { resolve() { throw new TypeError('storage offline'); } };
    expect(() => resolveWithFallback(svc, { lat: 10, lng: 20 }, broken, null)).toThrow(/offline/);
    expect(resolveWithFallback(svc, { lat: 10.005, lng: 20.005 }, reg, null).source).toBe('primary');
  });
});

describe('scale', () => {
  it('resolves against 400 synthetic wards quickly and picks the right one', () => {
    const reg = createJurisdictionRegistry({ now: () => '2026-12-08T00:00:00Z' });
    for (let i = 0; i < 20; i += 1) {
      for (let j = 0; j < 20; j += 1) {
        reg.publishBoundary(admin, { boundaryId: `g-${i}-${j}`, wardId: `w-${i}-${j}`, department: 'd', polygon: sq(30 + i * 0.01, 5 + j * 0.01, 30.01 + i * 0.01, 5.01 + j * 0.01), effectiveFrom: '2026-01-01T00:00:00Z', source: 'synthetic grid' });
      }
    }
    const t = Date.now();
    for (let k = 0; k < 200; k += 1) {
      const r = reg.resolve(svc, { lat: 5.005 + (k % 20) * 0.01, lng: 30.005 + Math.floor(k / 10) * 0.01 });
      expect(r.status).toBe('confident');
    }
    expect(Date.now() - t).toBeLessThan(2000);
    expect(reg.stats().versions).toBe(400);
  });
});
