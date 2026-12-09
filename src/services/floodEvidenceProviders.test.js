import { describe, expect, it } from 'vitest';
import {
  createCompositeProvider,
  createManualEntryProvider,
  createSyntheticFixtureProvider,
  evidenceFromReadings,
  validateOfficialReading,
} from './floodEvidenceProviders.js';
import { fuseEvidence, gradeAdvisory } from './floodDepthEstimationService.js';

// Synthetic readings only.
const NOW = '2026-12-08T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const ago = (m) => new Date(NOW_MS - m * 60000).toISOString();
const isKnownArea = (id) => ['demo-ward-01', 'demo-ward-07'].includes(id);

describe('synthetic fixture provider', () => {
  it('returns fusion-ready evidence with times relative to now', async () => {
    const e = await createSyntheticFixtureProvider().getEvidence({ areaId: 'demo-ward-07', now: NOW });
    expect(e.sensors).toEqual([{ sensorId: 'G-W07-DRAIN', depthCm: 18, observedAt: ago(8) }]);
    expect(e.rain).toEqual({ mmPerHour: 12, observedAt: ago(10) });
    expect(e.elevation).toEqual({ siteM: 99.8, localMeanM: 100.1 });
    expect(e.provenance.every((p) => p.provider === 'synthetic-fixtures')).toBe(true);
    const fused = fuseEvidence(e, NOW);
    expect(fused.used.map((u) => u.kind)).toEqual(['sensor', 'rainfall', 'elevation']);
    expect(gradeAdvisory(fused, NOW).level).toBe('watch');
  });
  it('returns empty evidence for an unknown area', async () => {
    expect(await createSyntheticFixtureProvider().getEvidence({ areaId: 'nowhere', now: NOW })).toEqual({ sensors: [], rain: null, elevation: null, provenance: [] });
  });
});

describe('manual entry provider', () => {
  const readings = [
    { id: 'FDO-1', kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 20, observedAt: ago(30) },
    { id: 'FDO-2', kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 25, observedAt: ago(5) },
    { id: 'FDO-3', kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-2', depthCm: 9, observedAt: ago(25 * 60) },
    { id: 'FDO-4', kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 35, observedAt: ago(20) },
    { id: 'FDO-5', kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 5, observedAt: ago(90) },
    { id: 'FDO-6', kind: 'elevation', areaId: 'demo-ward-07', siteM: 98, localMeanM: 99, observedAt: ago(60 * 24 * 40) },
  ];
  it('keeps the newest reading per gauge and the newest rainfall, ignores old gauges, keeps old surveys', () => {
    const e = evidenceFromReadings(readings, NOW);
    expect(e.sensors).toEqual([{ sensorId: 'G-1', depthCm: 25, observedAt: ago(5) }]);
    expect(e.rain).toEqual({ mmPerHour: 35, observedAt: ago(20) });
    expect(e.elevation).toEqual({ siteM: 98, localMeanM: 99 });
    expect(e.provenance.map((p) => p.readingId)).toEqual(['FDO-2', 'FDO-4', 'FDO-6']);
  });
  it('reads from the store through listReadings', async () => {
    const calls = [];
    const provider = createManualEntryProvider({ listReadings: async (q) => { calls.push(q); return readings; } });
    const e = await provider.getEvidence({ areaId: 'demo-ward-07', now: NOW });
    expect(calls).toEqual([{ areaId: 'demo-ward-07', limit: 100 }]);
    expect(e.sensors).toHaveLength(1);
    expect(() => createManualEntryProvider({})).toThrow(TypeError);
  });
});

describe('composite provider', () => {
  it('lets later providers override elevation and newer readings win', async () => {
    const fixtures = createSyntheticFixtureProvider();
    const manual = { id: 'manual-entry', getEvidence: async () => ({ sensors: [{ sensorId: 'G-W07-DRAIN', depthCm: 40, observedAt: ago(2) }], rain: null, elevation: { siteM: 1, localMeanM: 2 }, provenance: [{ kind: 'gauge', id: 'G-W07-DRAIN', provider: 'manual-entry' }] }) };
    const e = await createCompositeProvider([fixtures, manual]).getEvidence({ areaId: 'demo-ward-07', now: NOW });
    expect(e.sensors).toEqual([{ sensorId: 'G-W07-DRAIN', depthCm: 40, observedAt: ago(2) }]);
    expect(e.rain).toEqual({ mmPerHour: 12, observedAt: ago(10) });
    expect(e.elevation).toEqual({ siteM: 1, localMeanM: 2 });
  });
  it('skips a failing provider and records it, so the assessment still runs', async () => {
    const broken = { id: 'gauge-feed', getEvidence: async () => { throw new Error('offline'); } };
    const e = await createCompositeProvider([broken, createSyntheticFixtureProvider()]).getEvidence({ areaId: 'demo-ward-07', now: NOW });
    expect(e.provenance[0]).toEqual({ kind: 'provider', id: 'gauge-feed', provider: 'gauge-feed', unavailable: true });
    expect(e.sensors).toHaveLength(1);
  });
});

describe('official reading validation', () => {
  const v = (input) => validateOfficialReading(input, { now: NOW, isKnownArea });
  it('accepts gauge, rainfall and elevation readings', () => {
    expect(v({ kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 22, observedAt: ago(3) }).reading).toEqual({ kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 22, observedAt: ago(3) });
    expect(v({ kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 31, observedAt: ago(3) }).ok).toBe(true);
    const elev = v({ kind: 'elevation', areaId: 'demo-ward-01', siteM: 100.5, localMeanM: 101.2 });
    expect(elev.ok).toBe(true);
    expect(elev.reading.observedAt).toBe(NOW);
  });
  it('rejects unknown kinds and areas, bad ids, out-of-range values, future and old times, extra fields', () => {
    const codes = (input) => v(input).errors.map((e) => `${e.field}:${e.code}`);
    expect(codes({ kind: 'tide', areaId: 'demo-ward-07', observedAt: ago(1) })).toContain('kind:invalid_kind');
    expect(codes({ kind: 'rainfall', areaId: 'mars', mmPerHour: 1, observedAt: ago(1) })).toContain('areaId:unknown_area');
    expect(codes({ kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'bad id!', depthCm: 5, observedAt: ago(1) })).toContain('gaugeId:invalid_id');
    expect(codes({ kind: 'gauge', areaId: 'demo-ward-07', gaugeId: 'G-1', depthCm: 5000, observedAt: ago(1) })).toContain('depthCm:out_of_range');
    expect(codes({ kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: -1, observedAt: ago(1) })).toContain('mmPerHour:out_of_range');
    expect(codes({ kind: 'elevation', areaId: 'demo-ward-07', siteM: 'high', localMeanM: 3 })).toContain('siteM:out_of_range');
    expect(codes({ kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 1, observedAt: ago(-10) })).toContain('observedAt:in_future');
    expect(codes({ kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 1, observedAt: ago(25 * 60) })).toContain('observedAt:too_old');
    expect(codes({ kind: 'rainfall', areaId: 'demo-ward-07', mmPerHour: 1, observedAt: ago(1), source: 'x' })).toContain('source:unexpected_field');
    expect(v(null).errors).toEqual([{ field: 'body', code: 'invalid_body' }]);
  });
});
