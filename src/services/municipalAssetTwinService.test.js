import { describe, expect, it } from 'vitest';
import {
  AssetTwinError,
  DEFAULT_CONFIG,
  RULE_VERSION,
  createAssetTwin,
  evaluateForecast,
  forecastGrade,
  geometryCentre,
  normalizeGeometry,
  validateConfig,
  verifyAuditChain,
} from './municipalAssetTwinService';
import { sha256Hex } from './privacyIntegrityService';

// All fixtures below are synthetic. Ids, wards, departments and coordinates are invented.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString().slice(0, 10);

const roads = { id: 'ed-roads', role: 'dept_editor', deptId: 'D-ROADS', wards: ['W1'] };
const lights = { id: 'ed-lights', role: 'dept_editor', deptId: 'D-LIGHTS', wards: ['W1'] };
const inspector = { id: 'fi-1', role: 'field_inspector', deptId: 'D-LIGHTS', wards: ['W1'] };
const inspectorW2 = { id: 'fi-2', role: 'field_inspector', deptId: 'D-LIGHTS', wards: ['W2'] };
const officer = { id: 'wo-1', role: 'ward_officer', wards: ['W1'] };
const auditor = { id: 'au-1', role: 'auditor' };
const admin = { id: 'ad-1', role: 'admin' };
const publicUser = { id: 'pub', role: 'public' };

const photoHash = sha256Hex('synthetic redacted photo 1');

function newTwin(config = {}) {
  return createAssetTwin({ config, now: () => NOW });
}
function road(over = {}) {
  return {
    id: 'RS-1',
    type: 'road_segment',
    ward: 'W1',
    ownerDeptId: 'D-ROADS',
    geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.201, 28.601]] },
    installedOn: daysAgo(365 * 5),
    ...over,
  };
}
function seeded() {
  const t = newTwin();
  t.registerAsset(roads, road());
  return t;
}

describe('configuration and geometry helpers', () => {
  it('validates configuration', () => {
    expect(validateConfig().inspectionWeight).toBe(DEFAULT_CONFIG.inspectionWeight);
    expect(() => validateConfig({ inspectionWeight: 0 })).toThrow(AssetTwinError);
    expect(() => validateConfig({ serviceLifeYears: { drain: -1 } })).toThrow();
    expect(() => validateConfig({ maxAssets: 0 })).toThrow();
    expect(() => validateConfig({ repairPenaltyMax: 90 })).toThrow();
    expect(() => validateConfig(7)).toThrow();
  });
  it('normalises and rejects geometries', () => {
    expect(normalizeGeometry({ type: 'Point', coordinates: [77.1234567891, 28.1] })).toEqual({ type: 'Point', coordinates: [77.123457, 28.1] });
    expect(normalizeGeometry({ type: 'Point', coordinates: [181, 0] })).toBeNull();
    expect(normalizeGeometry({ type: 'Point', coordinates: [0, 91] })).toBeNull();
    expect(normalizeGeometry({ type: 'Point', coordinates: [NaN, 0] })).toBeNull();
    expect(normalizeGeometry({ type: 'LineString', coordinates: [[0, 0]] })).toBeNull();
    expect(normalizeGeometry({ type: 'Polygon', coordinates: [] })).toBeNull();
    expect(normalizeGeometry({ type: 'LineString', coordinates: Array.from({ length: 5 }, (_, i) => [i, i]) }, 4)).toBeNull();
    expect(normalizeGeometry(null)).toBeNull();
    expect(geometryCentre({ type: 'LineString', coordinates: [[0, 0], [2, 4]] })).toEqual({ lng: 1, lat: 2 });
  });
});

describe('registration, validation and change history', () => {
  it('registers an asset and exposes version 1', () => {
    const t = newTwin();
    expect(t.registerAsset(roads, road())).toEqual({ id: 'RS-1', version: 1 });
    expect(t.size()).toBe(1);
  });
  it('rejects bad input and unknown fields', () => {
    const t = newTwin();
    for (const bad of [
      road({ id: 'bad id' }),
      road({ type: 'castle' }),
      road({ ward: '!' }),
      road({ geometry: { type: 'Point', coordinates: [500, 0] } }),
      road({ geometryAccuracyM: -1 }),
      road({ installedOn: '2999-01-01' }),
      road({ installedOn: '2020-02-31' }),
      road({ status: 'gone' }),
      { ...road(), ownerName: 'A. Person' },
      null,
    ]) {
      expect(() => t.registerAsset(roads, bad)).toThrow(AssetTwinError);
    }
    expect(t.size()).toBe(0);
  });
  it('enforces ownership at registration and duplicates', () => {
    const t = newTwin();
    expect(() => t.registerAsset(lights, road())).toThrow(/own assets/);
    expect(() => t.registerAsset(inspector, road())).toThrow(/cannot/);
    t.registerAsset(roads, road());
    expect(() => t.registerAsset(roads, road())).toThrow(/exists/);
    expect(t.registerAsset(admin, road({ id: 'RS-2', ownerDeptId: 'D-LIGHTS' })).version).toBe(1);
  });
  it('records every attribute change with a reason and before/after values', () => {
    const t = seeded();
    const r = t.updateAsset(roads, 'RS-1', { ward: 'W2', geometryAccuracyM: 5 }, { reason: 'ward boundary redrawn' });
    expect(r).toEqual({ id: 'RS-1', version: 2, changed: ['ward', 'geometryAccuracyM'] });
    const view = t.staffView(admin, 'RS-1');
    const change = view.history.find((h) => h.kind === 'attribute_change');
    expect(change.payload.changed.ward).toEqual({ before: 'W1', after: 'W2' });
    expect(change.payload.reason).toBe('ward boundary redrawn');
    expect(view.version).toBe(2);
  });
  it('blocks edits by other departments, missing reasons, no-ops and owner changes', () => {
    const t = seeded();
    expect(() => t.updateAsset(lights, 'RS-1', { ward: 'W2' }, { reason: 'not my asset' })).toThrow(/owning department/);
    expect(() => t.updateAsset(roads, 'RS-1', { ward: 'W2' }, { reason: '' })).toThrow(/reason/);
    expect(() => t.updateAsset(roads, 'RS-1', { ward: 'W1' }, { reason: 'same value again' })).toThrow(/nothing changed/);
    expect(() => t.updateAsset(roads, 'RS-1', { ownerDeptId: 'D-LIGHTS' }, { reason: 'sneaky ownership swap' })).toThrow(/requestTransfer/);
    expect(() => t.updateAsset(roads, 'RS-1', { id: 'RS-9' }, { reason: 'rename attempt here' })).toThrow(/cannot be changed/);
    expect(() => t.updateAsset(roads, 'RS-1', { type: 'castle' }, { reason: 'bad type attempt' })).toThrow();
    expect(() => t.updateAsset(roads, 'NOPE', { ward: 'W2' }, { reason: 'unknown asset id' })).toThrow(/unknown/);
  });
  it('imports batches with per-row results and a capacity limit', () => {
    const t = newTwin({ maxAssets: 2 });
    const res = t.importBatch(roads, [road({ id: 'A1' }), { bad: true }, road({ id: 'A2' }), road({ id: 'A3' }), road({ id: 'A1' })]);
    expect(res.registered).toBe(2);
    expect(res.rejected.map((r) => r.reason)).toEqual(['unknown_field', 'capacity', 'duplicate']);
    expect(() => t.importBatch(roads, 'x')).toThrow();
    expect(() => t.importBatch(roads, [], { source: { kind: 'telepathy' } })).toThrow(/source/);
  });
});

describe('inspections and repairs', () => {
  it('lets the owner and in-ward inspectors add inspections, flagging other departments', () => {
    const t = seeded();
    t.addInspection(roads, 'RS-1', { date: daysAgo(10), grade: 2 });
    t.addInspection(inspector, 'RS-1', { date: daysAgo(5), grade: 3, defects: ['pothole', 'crack'], photos: [{ sha256: photoHash, redacted: true }] });
    const h = t.staffView(admin, 'RS-1').history.filter((x) => x.kind === 'inspection');
    expect(h[0].payload.crossDepartment).toBe(false);
    expect(h[1].payload.crossDepartment).toBe(true);
    expect(h[1].payload.defects).toEqual(['crack', 'pothole']);
    expect(h[1].source.kind).toBe('field_inspection');
  });
  it('denies inspectors outside the ward and roles without the permission', () => {
    const t = seeded();
    expect(() => t.addInspection(inspectorW2, 'RS-1', { date: daysAgo(1), grade: 1 })).toThrow(/not assigned/);
    expect(() => t.addInspection(officer, 'RS-1', { date: daysAgo(1), grade: 1 })).toThrow(/cannot/);
    expect(() => t.addInspection(publicUser, 'RS-1', { date: daysAgo(1), grade: 1 })).toThrow(/cannot/);
  });
  it('validates inspection input, photos and dates', () => {
    const t = seeded();
    const bad = [
      { date: daysAgo(1), grade: 0 },
      { date: daysAgo(1), grade: 6 },
      { date: daysAgo(1), grade: 2.5 },
      { date: 'tomorrow', grade: 2 },
      { date: '2999-01-01', grade: 2 },
      { date: daysAgo(365 * 9), grade: 2 },
      { date: daysAgo(1), grade: 2, defects: ['Has Spaces'] },
      { date: daysAgo(1), grade: 2, photos: [{ sha256: photoHash, redacted: false }] },
      { date: daysAgo(1), grade: 2, photos: [{ sha256: 'short', redacted: true }] },
      { date: daysAgo(1), grade: 2, photos: [{ sha256: photoHash, redacted: true, url: 'https://x' }] },
      { date: daysAgo(1), grade: 2, photos: Array.from({ length: 7 }, () => ({ sha256: photoHash, redacted: true })) },
      { date: daysAgo(1), grade: 2, inspectorName: 'x' },
    ];
    for (const b of bad) expect(() => t.addInspection(roads, 'RS-1', b)).toThrow(AssetTwinError);
    expect(t.staffView(admin, 'RS-1').history).toHaveLength(1);
  });
  it('is idempotent for a repeated clientRef', () => {
    const t = seeded();
    const a = t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 2, clientRef: 'dev-1-0007' });
    const b = t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 2, clientRef: 'dev-1-0007' });
    expect(b).toEqual({ seq: a.seq, duplicate: true });
    expect(t.staffView(admin, 'RS-1').history).toHaveLength(2);
  });
  it('refuses inspections on decommissioned assets', () => {
    const t = seeded();
    t.updateAsset(roads, 'RS-1', { status: 'decommissioned' }, { reason: 'road closed for good' });
    expect(() => t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade: 3 })).toThrow(/decommissioned/);
  });
  it('lets only the owner record repairs, with validated costs', () => {
    const t = seeded();
    const ok = t.addRepair(roads, 'RS-1', { date: daysAgo(3), workType: 'patching', cost: { amountMinor: 1250000, currency: 'INR', basis: 'actual' }, contractorRef: 'K-7' });
    expect(ok.duplicate).toBe(false);
    expect(() => t.addRepair(lights, 'RS-1', { date: daysAgo(3), workType: 'patching' })).toThrow(/owning department/);
    expect(() => t.addRepair(inspector, 'RS-1', { date: daysAgo(3), workType: 'patching' })).toThrow(/cannot/);
    for (const cost of [
      { amountMinor: -1, currency: 'INR', basis: 'actual' },
      { amountMinor: 1.5, currency: 'INR', basis: 'actual' },
      { amountMinor: 1, currency: 'USD', basis: 'actual' },
      { amountMinor: 1, currency: 'INR', basis: 'guess' },
      { amountMinor: 1e12, currency: 'INR', basis: 'actual' },
    ]) {
      expect(() => t.addRepair(roads, 'RS-1', { date: daysAgo(1), workType: 'patching', cost })).toThrow(AssetTwinError);
    }
    expect(() => t.addRepair(roads, 'RS-1', { date: daysAgo(1), workType: 'magic' })).toThrow(/workType/);
    expect(() => t.addRepair(roads, 'RS-1', { date: daysAgo(1), workType: 'patching', contractorRef: 'bad ref' })).toThrow(/contractorRef/);
  });
  it('hides cost and contractor from roles without view_cost', () => {
    const t = seeded();
    t.addRepair(roads, 'RS-1', { date: daysAgo(3), workType: 'patching', cost: { amountMinor: 500, currency: 'INR', basis: 'actual' }, contractorRef: 'K-7' });
    t.addRepair(roads, 'RS-1', { date: daysAgo(2), workType: 'cleaning', cost: { amountMinor: 200, currency: 'INR', basis: 'estimate' } });
    const staff = t.staffView(roads, 'RS-1');
    expect(staff.costs).toEqual({ actualMinor: 500, estimateMinor: 200, currency: 'INR' });
    const ward = t.staffView(officer, 'RS-1');
    expect(ward.costs).toBeNull();
    expect(JSON.stringify(ward)).not.toMatch(/K-7|amountMinor/);
    const pub = t.publicView('RS-1');
    expect(JSON.stringify(pub)).not.toMatch(/K-7|amountMinor|cost/);
  });
  it('enforces the per-asset history capacity', () => {
    const t = newTwin({ maxEventsPerAsset: 3 });
    t.registerAsset(roads, road());
    t.addInspection(roads, 'RS-1', { date: daysAgo(3), grade: 2 });
    t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 2 });
    expect(() => t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade: 2 })).toThrow(/capacity/);
  });
});

describe('corrections keep history', () => {
  it('appends a correction, excludes the corrected event from analysis and keeps it visible', () => {
    const t = seeded();
    const bad = t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 5 });
    t.addInspection(roads, 'RS-1', { date: daysAgo(30), grade: 2 });
    const before = t.assess(roads, 'RS-1');
    expect(before.reasons.join(' ')).toMatch(/graded 5/);
    const res = t.correctEvent(roads, 'RS-1', bad.seq, { reason: 'wrong asset inspected', replacement: { date: daysAgo(2), grade: 2 } });
    expect(res.replacementSeq).toBeGreaterThan(res.correctionSeq);
    const after = t.assess(roads, 'RS-1');
    expect(after.reasons.join(' ')).toMatch(/graded 2/);
    const hist = t.staffView(roads, 'RS-1').history;
    expect(hist.some((h) => h.seq === bad.seq && h.payload.grade === 5)).toBe(true);
    expect(hist.some((h) => h.kind === 'correction')).toBe(true);
    expect(() => t.correctEvent(roads, 'RS-1', bad.seq, { reason: 'second attempt here' })).toThrow(/already/);
  });
  it('limits who can correct and what', () => {
    const t = seeded();
    const e = t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 3 });
    expect(() => t.correctEvent(lights, 'RS-1', e.seq, { reason: 'not the owner here' })).toThrow(/owning department/);
    expect(() => t.correctEvent(roads, 'RS-1', 1, { reason: 'registration entry' })).toThrow(/inspection or repair/);
    expect(() => t.correctEvent(roads, 'RS-1', 99, { reason: 'missing entry here' })).toThrow(/inspection or repair/);
    expect(() => t.correctEvent(roads, 'RS-1', e.seq, { reason: 'x' })).toThrow(/reason/);
  });
});

describe('ownership transfer', () => {
  it('needs the owner to request and the receiver to accept', () => {
    const t = seeded();
    expect(() => t.requestTransfer(lights, 'RS-1', { toDeptId: 'D-LIGHTS', reason: 'not owner' })).toThrow(/owning department/);
    expect(() => t.requestTransfer(roads, 'RS-1', { toDeptId: 'D-ROADS', reason: 'to self' })).toThrow(/toDeptId/);
    t.requestTransfer(roads, 'RS-1', { toDeptId: 'D-LIGHTS', reason: 'lighting pole inventory move' });
    expect(() => t.requestTransfer(roads, 'RS-1', { toDeptId: 'D-LIGHTS', reason: 'again please' })).toThrow(/pending/);
    expect(() => t.respondTransfer(roads, 'RS-1', { accept: true })).toThrow(/receiving/);
    expect(t.staffView(roads, 'RS-1').pendingTransfer).toEqual({ toDeptId: 'D-LIGHTS' });
    expect(t.respondTransfer(lights, 'RS-1', { accept: true })).toEqual({ id: 'RS-1', ownerDeptId: 'D-LIGHTS' });
    expect(() => t.addRepair(roads, 'RS-1', { date: daysAgo(1), workType: 'minor' })).toThrow(/owning department/);
    expect(t.addRepair(lights, 'RS-1', { date: daysAgo(1), workType: 'minor' }).seq).toBeGreaterThan(1);
    expect(t.staffView(admin, 'RS-1').version).toBe(2);
  });
  it('supports rejection and an admin forced transfer with a long reason', () => {
    const t = seeded();
    t.requestTransfer(roads, 'RS-1', { toDeptId: 'D-LIGHTS', reason: 'proposed move of asset' });
    t.respondTransfer(lights, 'RS-1', { accept: false, reason: 'not ours' });
    expect(t.staffView(admin, 'RS-1').asset.ownerDeptId).toBe('D-ROADS');
    expect(() => t.respondTransfer(lights, 'RS-1', { accept: true })).toThrow(/no transfer/);
    t.requestTransfer(roads, 'RS-1', { toDeptId: 'D-LIGHTS', reason: 'proposed move again' });
    expect(() => t.respondTransfer(roads, 'RS-1', { accept: true, force: true, reason: 'long enough reason here' })).toThrow(/cannot/);
    expect(() => t.respondTransfer(admin, 'RS-1', { accept: true, force: true, reason: 'short' })).toThrow(/at least 10/);
    t.respondTransfer(admin, 'RS-1', { accept: true, force: true, reason: 'council order 12 of the test fixture' });
    const kinds = t.staffView(admin, 'RS-1').history.map((h) => h.kind);
    expect(kinds).toContain('transfer_forced');
    expect(kinds).toContain('transfer_rejected');
  });
});

describe('condition index, confidence and explanation', () => {
  it('scores a recently inspected asset with evidence', () => {
    const t = seeded();
    t.addInspection(roads, 'RS-1', { date: daysAgo(20), grade: 2 });
    t.addInspection(roads, 'RS-1', { date: daysAgo(10), grade: 2 });
    t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade: 2 });
    const a = t.assess(roads, 'RS-1');
    expect(a.conditionIndex).toBeGreaterThan(50);
    expect(a.band).toMatch(/good|fair/);
    expect(a.confidence).toBeGreaterThan(0.8);
    expect(a.freshness).toBe('current');
    expect(a.evidence[0]).toMatchObject({ kind: 'inspection', grade: 2 });
    expect(a.advisory).toBe(true);
    expect(a.ruleVersion).toBe(RULE_VERSION);
  });
  it('orders grades and lowers the band for worse inspections', () => {
    const idx = (grade) => {
      const t = seeded();
      t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade });
      return t.assess(roads, 'RS-1').conditionIndex;
    };
    const values = [1, 2, 3, 4, 5].map(idx);
    expect([...values].sort((a, b) => b - a)).toEqual(values);
    const t = seeded();
    t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade: 5 });
    expect(['critical', 'poor']).toContain(t.assess(roads, 'RS-1').band);
  });
  it('handles never inspected, overdue and unknown install date honestly', () => {
    const t = newTwin();
    t.registerAsset(roads, road({ installedOn: undefined }));
    const none = t.assess(roads, 'RS-1');
    expect(none.band).toBe('unknown');
    expect(none.conditionIndex).toBeNull();
    expect(none.confidence).toBe(0);
    expect(none.caveats).toEqual(expect.arrayContaining(['never_inspected', 'install_date_unknown']));
    const t2 = seeded();
    t2.addInspection(roads, 'RS-1', { date: daysAgo(400), grade: 1 });
    const old = t2.assess(roads, 'RS-1');
    expect(old.freshness).toBe('overdue');
    expect(old.caveats).toContain('inspection_overdue');
    expect(old.confidence).toBeLessThan(0.5);
    const t3 = seeded();
    expect(t3.assess(roads, 'RS-1').confidence).toBe(0.2);
  });
  it('lowers the index for recent repairs and flags a repair after the inspection', () => {
    const t = seeded();
    t.addInspection(roads, 'RS-1', { date: daysAgo(30), grade: 3 });
    const before = t.assess(roads, 'RS-1').conditionIndex;
    t.addRepair(roads, 'RS-1', { date: daysAgo(5), workType: 'patching' });
    const after = t.assess(roads, 'RS-1');
    expect(after.conditionIndex).toBe(Math.round((before - 5) * 10) / 10);
    expect(after.caveats).toContain('repair_after_last_inspection');
    expect(after.confidence).toBeLessThanOrEqual(0.4);
  });
  it('flags uncertain location and decommissioned status', () => {
    const t = newTwin();
    t.registerAsset(roads, road({ geometryAccuracyM: 120 }));
    t.updateAsset(roads, 'RS-1', { status: 'decommissioned' }, { reason: 'closed permanently' });
    const a = t.assess(roads, 'RS-1');
    expect(a.caveats).toEqual(expect.arrayContaining(['location_uncertain', 'decommissioned']));
  });
  it('is deterministic for the same inputs', () => {
    const build = () => {
      const t = seeded();
      t.addInspection(roads, 'RS-1', { date: daysAgo(30), grade: 3 });
      t.addInspection(roads, 'RS-1', { date: daysAgo(3), grade: 4 });
      return JSON.stringify(t.assess(roads, 'RS-1'));
    };
    expect(build()).toBe(build());
  });
  it('rejects a bad asOf', () => {
    expect(() => seeded().assess(roads, 'RS-1', { asOf: 'never' })).toThrow(/asOf/);
  });
});

describe('forecast and evaluation against the baseline', () => {
  it('falls back to persistence with too little data', () => {
    expect(forecastGrade([], 10)).toMatchObject({ method: 'persistence', grade: null });
    expect(forecastGrade([{ day: 1, grade: 2 }, { day: 2, grade: 3 }], 10)).toMatchObject({ method: 'persistence', grade: 3 });
    expect(forecastGrade([{ day: 1, grade: 2 }, { day: 1, grade: 3 }, { day: 1, grade: 4 }], 10).method).toBe('persistence');
  });
  it('fits a linear trend with a bounded interval', () => {
    const pts = [0, 100, 200, 300].map((d, i) => ({ day: d, grade: 1 + i * 0.5 }));
    const f = forecastGrade(pts, 400);
    expect(f.method).toBe('linear_trend');
    expect(f.grade).toBeCloseTo(3, 1);
    expect(f.interval.low).toBeLessThanOrEqual(f.grade);
    expect(f.interval.high).toBeGreaterThanOrEqual(f.grade);
    expect(forecastGrade(pts, 100000).grade).toBe(5);
    expect(f.slopePerYear).toBeGreaterThan(0);
  });
  function synthetic(n, seedShift = 0) {
    // Deterioration with a steady slope plus a small deterministic wobble.
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const inspections = [];
      const slope = 0.004 + (i % 4) * 0.001;
      for (let k = 0; k < 6; k += 1) {
        const wobble = (((i * 7 + k * 3 + seedShift) % 5) - 2) * 0.05;
        inspections.push({ day: k * 120, grade: Math.min(5, Math.max(1, 1 + slope * k * 120 + wobble)) });
      }
      out.push({ inspections });
    }
    return out;
  }
  it('beats persistence on steadily worsening synthetic histories and reports uncertainty', () => {
    const r = evaluateForecast(synthetic(24));
    expect(r.assetsEvaluated).toBe(24);
    expect(r.trendMae).toBeLessThan(r.baselineMae);
    expect(r.differenceInterval95.high).toBeLessThan(0);
    expect(r.intervalCoverage).toBeGreaterThan(0.5);
    expect(evaluateForecast(synthetic(24))).toEqual(r);
    expect(r.note).toMatch(/Synthetic/);
  });
  it('validates evaluation input', () => {
    expect(() => evaluateForecast('x')).toThrow();
    expect(() => evaluateForecast([{ inspections: [{ day: 1, grade: 1 }] }])).toThrow(/4 or more/);
  });
  it('shows the forecast on the staff assessment', () => {
    const t = seeded();
    [300, 200, 100, 1].forEach((d, i) => t.addInspection(roads, 'RS-1', { date: daysAgo(d), grade: i + 1 }));
    const a = t.assess(roads, 'RS-1');
    expect(a.forecast.method).toBe('linear_trend');
  });
});

describe('queries, ward filters and exports', () => {
  function city() {
    const t = newTwin();
    t.registerAsset(roads, road({ id: 'R-A', geometry: { type: 'Point', coordinates: [77.2, 28.6] } }));
    t.registerAsset(roads, road({ id: 'R-B', geometry: { type: 'Point', coordinates: [77.21, 28.61] } }));
    t.registerAsset(roads, road({ id: 'R-C', ward: 'W2', geometry: { type: 'Point', coordinates: [77.2, 28.6005] } }));
    t.registerAsset(lights, { id: 'L-1', type: 'streetlight', ward: 'W1', ownerDeptId: 'D-LIGHTS', geometry: { type: 'Point', coordinates: [77.2002, 28.6001] } });
    t.addInspection(roads, 'R-A', { date: daysAgo(2), grade: 5 });
    t.addInspection(roads, 'R-B', { date: daysAgo(2), grade: 1 });
    return t;
  }
  it('filters by ward, type, owner, band, bounding box and radius', () => {
    const t = city();
    expect(t.query(admin, { ward: 'W1' }).rows.map((r) => r.id).sort()).toEqual(['L-1', 'R-A', 'R-B']);
    expect(t.query(admin, { type: 'streetlight' }).rows.map((r) => r.id)).toEqual(['L-1']);
    expect(t.query(admin, { ownerDeptId: 'D-ROADS' }).total).toBe(3);
    expect(t.query(admin, { minBand: 'poor' }).rows.map((r) => r.id)).toEqual(['R-A']);
    expect(t.query(admin, { bbox: [77.19, 28.59, 77.205, 28.602] }).rows.map((r) => r.id).sort()).toEqual(['L-1', 'R-A', 'R-C']);
    const near = t.query(admin, { near: { lat: 28.6, lng: 77.2, radiusM: 50 } });
    expect(near.rows[0].id).toBe('R-A');
    expect(near.rows.every((r) => r.distanceM <= 50)).toBe(true);
    expect(t.query(admin, { limit: 1 }).truncated).toBe(true);
  });
  it('scopes results to what the actor may see', () => {
    const t = city();
    expect(t.query(officer, {}).rows.every((r) => r.ward === 'W1')).toBe(true);
    expect(t.query(inspectorW2, {}).rows.map((r) => r.id)).toEqual(['R-C']);
    expect(() => t.staffView(inspectorW2, 'R-A')).toThrow(/not permitted/);
    expect(() => t.query(publicUser, {})).toThrow(/cannot/);
    expect(() => t.query(admin, { limit: 0 })).toThrow();
    expect(() => t.query(admin, { minBand: 'meh' })).toThrow();
    expect(() => t.query(admin, { bbox: [1, 2] })).toThrow();
    expect(() => t.query(admin, { near: { lat: 1, lng: 1, radiusM: -5 } })).toThrow();
  });
  it('exports json and csv, with cost only for roles that may see it', () => {
    const t = city();
    t.addRepair(roads, 'R-A', { date: daysAgo(1), workType: 'resurfacing', cost: { amountMinor: 9900, currency: 'INR', basis: 'actual' } });
    const csv = t.exportReport(roads, { ward: 'W1', format: 'csv' }).body.split('\n');
    expect(csv[0]).toMatch(/^id,type,ward/);
    expect(csv.find((l) => l.startsWith('R-A')).endsWith(',9900')).toBe(true);
    const asOfficer = JSON.parse(t.exportReport(officer, { ward: 'W1', format: 'json' }).body);
    expect(asOfficer.rows.every((r) => r.actualRepairCostMinor === null)).toBe(true);
    expect(() => t.exportReport(inspector, { ward: 'W1' })).toThrow(/cannot/);
    expect(() => t.exportReport(admin, { format: 'xml' })).toThrow();
  });
  it('public view shows only advisory, non-sensitive fields and a neutral not-found', () => {
    const t = city();
    const p = t.publicView('R-A');
    expect(p).toMatchObject({ found: true, id: 'R-A', conditionBand: expect.any(String), advisory: true });
    expect(Object.keys(p).sort()).toEqual(['advisory', 'conditionBand', 'found', 'freshness', 'geometry', 'id', 'lastInspectedOn', 'note', 'ownerDeptId', 'status', 'type', 'ward']);
    expect(t.publicView('missing')).toEqual({ found: false });
    expect(t.publicView('__proto__')).toEqual({ found: false });
  });
});

describe('integrity, snapshots and audit', () => {
  it('detects a tampered history and restores only verified snapshots', () => {
    const t = seeded();
    t.addInspection(roads, 'RS-1', { date: daysAgo(2), grade: 3 });
    expect(t.verifyAsset(auditor, 'RS-1')).toEqual({ valid: true, brokenAt: null });
    const snap = t.exportSnapshot(auditor);
    const fresh = newTwin();
    expect(fresh.loadSnapshot(admin, snap)).toEqual({ assets: 1 });
    expect(fresh.verifyAsset(auditor, 'RS-1').valid).toBe(true);
    const forged = JSON.parse(JSON.stringify(snap));
    forged.assets[0].history[1].payload.grade = 1;
    const target = newTwin();
    target.registerAsset(admin, road({ id: 'KEEP' }));
    expect(() => target.loadSnapshot(admin, forged)).toThrow(/integrity/);
    expect(target.size()).toBe(1);
    expect(target.publicView('KEEP').found).toBe(true);
    const rehashed = JSON.parse(JSON.stringify(forged));
    delete rehashed.hash;
    expect(() => target.loadSnapshot(admin, { ...rehashed, hash: sha256Hex('x') })).toThrow(/integrity/);
    expect(() => target.loadSnapshot(admin, null)).toThrow(/integrity/);
    expect(() => target.loadSnapshot(roads, snap)).toThrow(/cannot/);
  });
  it('chains the audit log including denials and keeps content out of it', () => {
    const t = seeded();
    try {
      t.addRepair(lights, 'RS-1', { date: daysAgo(1), workType: 'minor', contractorRef: 'K-secret' });
    } catch {
      /* expected */
    }
    t.addInspection(roads, 'RS-1', { date: daysAgo(1), grade: 2, defects: ['pothole'] });
    const log = t.exportAudit(auditor);
    expect(log.some((e) => e.outcome === 'denied')).toBe(true);
    expect(verifyAuditChain(log).valid).toBe(true);
    const forged = log.map((e) => ({ ...e }));
    forged[0].role = 'admin';
    expect(verifyAuditChain(forged).valid).toBe(false);
    expect(JSON.stringify(log)).not.toMatch(/K-secret|pothole/);
    expect(() => t.exportAudit(roads)).toThrow(/cannot/);
    expect(() => t.verifyAsset(roads, 'RS-1')).toThrow(/cannot/);
  });
  it('rejects invalid clocks', () => {
    const t = createAssetTwin({ now: () => Number.NaN });
    expect(() => t.registerAsset(roads, road())).toThrow(/clock/);
  });
});
