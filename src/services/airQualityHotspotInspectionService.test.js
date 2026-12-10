import { describe, it, expect } from 'vitest';
import {
  parseUtc, mergeConfig, validateRecord, ingest, dedupeComplaints, cellOf, cellCentre, neighbourCells, haversineKm, bearingDeg, angleDiff,
  meanWind, sensorQuality, analyze, wilson, seededRandom, evaluateAgainstBaseline, can, createAuditLog, verifyAuditChain, applyOverride,
  createCorrectionDesk, applyCorrections, recordFieldValidation, buildReport, exportCsv, describeForScreenReader, loadFeeds, DEFAULT_CONFIG, AirHotspotError,
} from './airQualityHotspotInspectionService';

// All fixtures are SYNTHETIC: invented coordinates on an empty grid, seeded random values, no real sensors, places or people.
const ASOF = Date.parse('2026-12-08T12:00:00Z');
const H = 3600000;
const D = 86400000;
const at = (off) => new Date(ASOF + off).toISOString().replace('.000Z', 'Z');
const LAT0 = 20.005;
const LON0 = 70.005;
const pos = (i, j = 0) => ({ lat: LAT0 + i * 0.01, lon: LON0 + j * 0.01 });

let n = 0;
const nid = (p) => `${p}${++n}`;
const sensors = (k = 6) => Array.from({ length: k }, (_, i) => ({ sensorId: `S${i}`, ...pos(i), status: 'approved' }));
const series = (sensorId, valueAt, hours = 24) => Array.from({ length: hours }, (_, h) => ({ id: nid('r'), sensorId, parameter: 'pm25', value: valueAt(h), observedAt: at(-(hours - h) * H + 30 * 60000) }));
// Slightly varying background so no sensor looks flat-lined.
const bgVal = (i, h) => 40 + ((i * 7 + h * 3) % 9);
const readingsFor = (hot = {}, k = 6) => Array.from({ length: k }, (_, i) => series(`S${i}`, (h) => (hot[i] && hot[i](h) !== undefined ? hot[i](h) : bgVal(i, h)))).flat();
const complaint = (o = {}) => ({ id: nid('c'), category: 'smoke', reportedAt: at(-3 * H), ...pos(1), reporterKey: nid('reporter_'), ...o });
const weatherSteady = (from = 270, speed = 3) => Array.from({ length: 8 }, (_, i) => ({ id: nid('w'), observedAt: at(-(i + 1) * 3 * H), windSpeedMs: speed, windFromDeg: from, precipMm: 0 }));
const run = (raw, extra = {}) => analyze({ records: ingest(raw, { asOf: ASOF }).records, asOf: ASOF, ...extra });
const zone = (a, i) => a.zones.find((z) => z.cellId === cellOf(pos(i).lat, pos(i).lon));
const hotRaw = (extra = {}) => ({ sensors: sensors(), readings: readingsFor({ 1: (h) => (h >= 8 && h <= 20 ? 130 + (h % 4) : undefined) }), weather: weatherSteady(), ...extra });

describe('config, time and geometry helpers', () => {
  it('parses strict UTC only', () => {
    expect(parseUtc('2026-12-08T12:00:00Z')).toBe(ASOF);
    for (const b of ['2026-12-08', '2026-02-31T00:00:00Z', '2026-12-08T12:00:00+05:30', 5, null, 'now']) expect(parseUtc(b)).toBeNull();
  });
  it('rejects bad configuration', () => {
    expect(() => mergeConfig({ windowHours: 1 })).toThrow(AirHotspotError);
    expect(() => mergeConfig({ minBackgroundCells: 2 })).toThrow(/median/);
    expect(() => mergeConfig({ cellDegrees: 0 })).toThrow(/cellDegrees/);
    expect(() => mergeConfig({ windSectorDeg: 270 })).toThrow(/windSectorDeg/);
    expect(() => mergeConfig({ excessUgm3: -1 })).toThrow(/non-negative/);
    expect(() => mergeConfig({ publicMinCell: 1 })).toThrow(/publicMinCell/);
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
  });
  it('assigns grid cells, including negative coordinates, and neighbours', () => {
    expect(cellOf(20.005, 70.005)).toBe(cellOf(20.0099, 70.0001));
    expect(cellOf(20.005, 70.005)).not.toBe(cellOf(20.0101, 70.005));
    expect(cellOf(-0.005, -0.005)).toBe('c-1_-1');
    const c = cellCentre(cellOf(20.005, 70.005));
    expect(c.lat).toBeCloseTo(20.005, 6);
    expect(neighbourCells('c10_10')).toHaveLength(9);
    expect(neighbourCells('c10_10')).toContain('c9_11');
    expect(() => neighbourCells('bad')).toThrow(/cell/);
  });
  it('computes distance, bearing and angle difference', () => {
    expect(haversineKm(20, 70, 20, 70)).toBe(0);
    expect(haversineKm(0, 0, 0, 1)).toBeCloseTo(111.19, 1);
    expect(bearingDeg(0, 0, 1, 0)).toBeCloseTo(0, 3);
    expect(bearingDeg(0, 0, 0, 1)).toBeCloseTo(90, 3);
    expect(bearingDeg(0, 0, -1, 0)).toBeCloseTo(180, 3);
    expect(bearingDeg(0, 0, 0, -1)).toBeCloseTo(270, 3);
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(0, 180)).toBe(180);
    expect(angleDiff(90, 90)).toBe(0);
  });
  it('averages wind direction around north and flags variable wind', () => {
    const steady = meanWind([{ windSpeedMs: 3, windFromDeg: 350 }, { windSpeedMs: 3, windFromDeg: 10 }]);
    expect(Math.min(steady.fromDeg, 360 - steady.fromDeg)).toBeLessThan(1);
    expect(steady.consistency).toBeGreaterThan(0.9);
    const variable = meanWind([{ windSpeedMs: 3, windFromDeg: 0 }, { windSpeedMs: 3, windFromDeg: 180 }, { windSpeedMs: 3, windFromDeg: 90 }, { windSpeedMs: 3, windFromDeg: 270 }]);
    expect(variable.consistency).toBeLessThan(0.1);
    expect(meanWind([{ windSpeedMs: 0.1, windFromDeg: 10 }]).fromDeg).toBeNull();
    expect(meanWind([]).n).toBe(0);
  });
});

describe('validation and ingestion', () => {
  it('accepts clean records and coarsens positions to cells', () => {
    const out = ingest({ sensors: sensors(1), complaints: [complaint()], readings: series('S0', () => 50, 1), weather: weatherSteady().slice(0, 1), sources: [{ sourceId: 'X1', category: 'construction', ...pos(2) }] }, { asOf: ASOF });
    expect(out.counts).toMatchObject({ sensors: 1, complaints: 1, readings: 1, weather: 1, sources: 1, quarantined: 0 });
    expect(out.records.complaints[0].cell).toBe(cellOf(pos(1).lat, pos(1).lon));
    expect(JSON.stringify(out.records.complaints)).not.toMatch(/"lat"|"lon"/);
    expect(JSON.stringify(out.records.sensors)).not.toMatch(/"lat"|"lon"/);
  });
  it('rejects extra fields, free text and personal data', () => {
    for (const extra of [{ name: 'A' }, { phone: '1' }, { note: 'smells' }, { photo: 'x.jpg' }, { address: 'y' }]) {
      const v = validateRecord('complaint', { ...complaint(), ...extra }, { asOf: ASOF });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('unknown_field');
    }
  });
  it('rejects bad values, ranges, enums, positions and keys', () => {
    expect(validateRecord('reading', { id: 'a', sensorId: 'S0', parameter: 'pm25', value: 99999, observedAt: at(-H) }).codes).toContain('out_of_physical_range');
    expect(validateRecord('reading', { id: 'a', sensorId: 'S0', parameter: 'pm25', value: -1, observedAt: at(-H) }).codes).toContain('out_of_physical_range');
    expect(validateRecord('reading', { id: 'a', sensorId: 'S0', parameter: 'pm25', value: '5', observedAt: at(-H) }).codes).toContain('bad_value');
    expect(validateRecord('reading', { id: 'a', sensorId: 'S0', parameter: 'co2', value: 5, observedAt: at(-H) }).codes).toContain('bad_parameter');
    expect(validateRecord('complaint', { ...complaint(), lat: 91 }).codes).toContain('bad_position');
    expect(validateRecord('complaint', { ...complaint(), lon: 'x' }).codes).toContain('bad_position');
    expect(validateRecord('complaint', { ...complaint(), category: 'rumour' }).codes).toContain('bad_category');
    expect(validateRecord('complaint', { ...complaint(), reporterKey: 'x' }).codes).toContain('bad_reporterKey');
    expect(validateRecord('sensor', { sensorId: 'S1', ...pos(0), status: 'great' }).codes).toContain('bad_status');
    expect(validateRecord('source', { sourceId: 'X', category: 'wizard', ...pos(0) }).codes).toContain('bad_category');
    expect(validateRecord('weather', { id: 'w', observedAt: at(-H), windSpeedMs: -1, windFromDeg: 400, precipMm: 'x' }).codes).toEqual(expect.arrayContaining(['bad_windSpeedMs', 'bad_windFromDeg', 'bad_precipMm']));
    expect(validateRecord('weather', { id: 'w', observedAt: at(-H), windSpeedMs: 2, windFromDeg: 360, precipMm: 0 }).record.windFromDeg).toBe(0);
    expect(validateRecord('bogus', {}).codes).toEqual(['unknown_kind']);
    expect(validateRecord('sensor', 'x').codes).toEqual(['not_an_object']);
  });
  it('rejects future and expired records', () => {
    expect(validateRecord('complaint', complaint({ reportedAt: at(2 * H) }), { asOf: ASOF }).codes).toContain('in_the_future');
    expect(validateRecord('complaint', complaint({ reportedAt: at(-40 * D) }), { asOf: ASOF }).codes).toContain('outside_retention');
  });
  it('quarantines with ids and codes only and drops repeated ids', () => {
    const good = complaint();
    const out = ingest({ complaints: [good, { ...good }, { id: 'bad1', category: 'smoke', reportedAt: at(-H), ...pos(1), reporterKey: 'abcdefgh', phone: '999' }, 7] }, { asOf: ASOF });
    expect(out.counts.complaints).toBe(1);
    expect(out.duplicates).toBe(1);
    expect(out.quarantined).toHaveLength(2);
    expect(JSON.stringify(out.quarantined)).not.toContain('999');
    expect(() => ingest({}, {})).toThrow(/asOf/);
  });
  it('counts one complaint per reporter, category and day', () => {
    const list = ingest({ complaints: Array.from({ length: 30 }, (_, i) => complaint({ reporterKey: 'same_person_1', reportedAt: at(-H - i * 1000) })) }, { asOf: ASOF }).records.complaints;
    expect(dedupeComplaints(list)).toHaveLength(1);
    const other = ingest({ complaints: [complaint({ reporterKey: 'same_person_2' }), complaint({ reporterKey: 'same_person_2', category: 'dust' })] }, { asOf: ASOF }).records.complaints;
    expect(dedupeComplaints(other)).toHaveLength(2);
  });
});

describe('sensor quality', () => {
  it('excludes unapproved, faulty and flat-lined sensors and says why', () => {
    const sens = [{ sensorId: 'A', ...pos(0), status: 'approved' }, { sensorId: 'B', ...pos(1), status: 'unapproved' }, { sensorId: 'C', ...pos(2), status: 'faulty' }, { sensorId: 'D', ...pos(3), status: 'approved' }];
    const recs = ingest({ sensors: sens, readings: [...series('A', (h) => 40 + (h % 5), 10), ...series('D', () => 55, 10)] }, { asOf: ASOF }).records;
    const q = sensorQuality(recs.sensors, recs.readings, mergeConfig({}));
    expect(q.A.trusted).toBe(true);
    expect(q.B.reasons).toEqual(['status_unapproved']);
    expect(q.C.reasons).toEqual(['status_faulty']);
    expect(q.D.reasons).toEqual(['flatlined']);
  });
});

describe('hotspot rules', () => {
  it('finds a local hotspot above the city background and ranks it first', () => {
    const a = run(hotRaw());
    const z = zone(a, 1);
    expect(a.zones[0].zoneId).toBe(z.zoneId);
    expect(z.rules[0]).toMatchObject({ ruleId: 'H1_local_excess_over_background', fired: true });
    expect(z.rules[1].fired).toBe(true);
    expect(z.rules[0].evidence.excessHours).toBeGreaterThanOrEqual(12);
    expect(z.rules[0].evidence.meanExcessUgm3).toBeGreaterThan(70);
    expect(z.tier).toBe('inspect');
    expect(zone(a, 0).tier).toBe('no_signal');
    for (const r of z.rules) expect(r.explanation.length).toBeGreaterThan(10);
  });
  it('does not call a city-wide rise a local hotspot', () => {
    const all = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [i, (h) => (h >= 8 ? 140 + i + (h % 3) : undefined)]));
    const a = run({ sensors: sensors(), readings: readingsFor(all), weather: weatherSteady() });
    expect(a.zones.every((z) => z.rules[0].fired === false)).toBe(true);
    expect(a.context.regionalEpisode).toBe(true);
  });
  it('respects the excess hour threshold exactly', () => {
    const mk = (hrs) => run({ sensors: sensors(), readings: readingsFor({ 1: (h) => (h >= 10 && h < 10 + hrs ? 130 + (h % 4) : undefined) }), weather: weatherSteady() });
    expect(zone(mk(3), 1).rules[0].fired).toBe(true);
    expect(zone(mk(2), 1).rules[0].fired).toBe(false);
  });
  it('needs enough cells for a robust background and says so when it does not', () => {
    const a = run({ sensors: sensors(2), readings: readingsFor({ 1: () => 200 }, 2), weather: weatherSteady() });
    expect(a.context.evaluableHours).toBe(0);
    expect(zone(a, 1).rules[0].evaluable).toBe(false);
    expect(zone(a, 1).tier).toBe('no_signal');
  });
  it('ignores untrusted sensors, however high they read', () => {
    const s = sensors();
    s[1].status = 'unapproved';
    const a = run({ sensors: s, readings: readingsFor({ 1: () => 300 }), weather: weatherSteady() });
    expect(a.zones.every((z) => z.tier === 'no_signal')).toBe(true);
    expect(a.sensorQuality.S1.reasons).toContain('status_unapproved');
  });
  it('a lone spike hour does not fire', () => {
    const a = run({ sensors: sensors(), readings: readingsFor({ 1: (h) => (h === 12 ? 500 : undefined) }), weather: weatherSteady() });
    expect(zone(a, 1).rules[0].fired).toBe(false);
  });
  it('complaints alone give a watch, and need distinct reporters in the cell or its ring', () => {
    const three = [0, 1, 2].map((i) => complaint({ ...pos(1), reporterKey: `person_key_${i}` }));
    const a = run({ sensors: sensors(), readings: readingsFor(), weather: weatherSteady(), complaints: three });
    expect(zone(a, 1).rules[2].fired).toBe(true);
    expect(zone(a, 1).tier).toBe('watch');
    const same = Array.from({ length: 10 }, () => complaint({ reporterKey: 'person_key_9' }));
    expect(zone(run({ sensors: sensors(), readings: readingsFor(), complaints: same }), 1).rules[2].fired).toBe(false);
    const far = [0, 1, 2].map((i) => complaint({ ...pos(4), reporterKey: `far_key_${i}` }));
    expect(zone(run({ sensors: sensors(), readings: readingsFor(), complaints: far }), 1).rules[2].fired).toBe(false);
  });
  it('a hotspot with complaints is inspect, and a complaint-only cell with no sensor appears as watch', () => {
    const three = [0, 1, 2].map((i) => complaint({ ...pos(1), reporterKey: `pk_${i}_abcdef` }));
    const a = run(hotRaw({ complaints: three }));
    expect(zone(a, 1).tier).toBe('inspect');
    const lonely = [0, 1, 2].map((i) => complaint({ ...pos(9), reporterKey: `lone_key_${i}` }));
    const b = run({ sensors: sensors(), readings: readingsFor(), complaints: lonely });
    expect(zone(b, 9).tier).toBe('watch');
    expect(zone(b, 9).caveats).toContain('no_trusted_sensor_in_cell');
    expect(zone(b, 9).freshness.state).toBe('missing');
  });
  it('is deterministic and independent of input order', () => {
    const raw = hotRaw({ complaints: [0, 1, 2].map((i) => complaint({ ...pos(1), reporterKey: `pk_${i}_abcdef` })) });
    const rev = { ...raw, readings: [...raw.readings].reverse(), complaints: [...raw.complaints].reverse(), sensors: [...raw.sensors].reverse() };
    expect(JSON.stringify(run(raw))).toBe(JSON.stringify(run(raw)));
    expect(run(rev).zones.map((z) => [z.zoneId, z.tier, z.priorityScore])).toEqual(run(raw).zones.map((z) => [z.zoneId, z.tier, z.priorityScore]));
  });
  it('supports a ward filter and needs records', () => {
    const wards = { [cellOf(pos(1).lat, pos(1).lon)]: 'WA', [cellOf(pos(0).lat, pos(0).lon)]: 'WB' };
    const a = run(hotRaw(), { cellWards: wards, wardFilter: 'WA' });
    expect(a.zones.map((z) => z.wardId)).toEqual(['WA']);
    expect(() => analyze({ asOf: ASOF })).toThrow(/records/);
    expect(() => analyze({ records: {} })).toThrow(/asOf/);
  });
});

describe('weather, wind and candidate sources', () => {
  const cellC = cellCentre(cellOf(pos(1).lat, pos(1).lon));
  // A source 0.6 km west of the hotspot cell centre and one 0.6 km east.
  const dLon = 0.6 / (111.19 * Math.cos((cellC.lat * Math.PI) / 180));
  const west = { sourceId: 'X-west', category: 'construction', lat: cellC.lat, lon: cellC.lon - dLon };
  const east = { sourceId: 'X-east', category: 'industrial', lat: cellC.lat, lon: cellC.lon + dLon };
  const far = { sourceId: 'X-far', category: 'waste_burning', lat: cellC.lat, lon: cellC.lon - 5 * dLon };

  it('lists only upwind candidates within the radius when the wind is steady', () => {
    const a = run(hotRaw({ weather: weatherSteady(270), sources: [west, east, far] }));
    const c = zone(a, 1).candidateSources;
    expect(c.map((x) => x.sourceId)).toEqual(['X-west']);
    expect(c[0]).toMatchObject({ upwind: 'upwind', evidenceType: 'proximity_and_wind_sector_only' });
    expect(c[0].bearingDeg).toBeGreaterThan(260);
    expect(zone(a, 1).attribution).toBe('not_established');
  });
  it('lists the other side when the wind turns, and all nearby sources with unknown wind', () => {
    expect(zone(run(hotRaw({ weather: weatherSteady(90), sources: [west, east] })), 1).candidateSources.map((x) => x.sourceId)).toEqual(['X-east']);
    const unknown = run(hotRaw({ weather: [], sources: [west, east, far] }));
    expect(zone(unknown, 1).candidateSources.map((x) => x.sourceId).sort()).toEqual(['X-east', 'X-west']);
    expect(zone(unknown, 1).candidateSources.every((x) => x.upwind === 'wind_unknown')).toBe(true);
    expect(zone(unknown, 1).caveats).toContain('wind_unknown_or_variable');
  });
  it('does not list candidates for a zone with no signal', () => {
    expect(zone(run(hotRaw({ sources: [west] })), 0).candidateSources).toEqual([]);
  });
  it('flags stagnant weather and lowers priority', () => {
    const calm = run(hotRaw({ weather: weatherSteady(270, 0.8) }));
    const windy = run(hotRaw({ weather: weatherSteady(270, 4) }));
    expect(calm.context.stagnant).toBe(true);
    expect(zone(calm, 1).caveats).toContain('stagnant_weather_may_raise_all_readings');
    expect(zone(calm, 1).priorityScore).toBeLessThan(zone(windy, 1).priorityScore);
    expect(windy.context.stagnant).toBe(false);
  });
  it('rain is not stagnation', () => {
    const wet = weatherSteady(270, 0.5).map((w) => ({ ...w, precipMm: 2 }));
    expect(run(hotRaw({ weather: wet })).context.stagnant).toBe(false);
  });
});

describe('confidence, freshness and advisory limits', () => {
  it('keeps scores in range, widens uncertainty with little evidence and reports freshness', () => {
    const a = run(hotRaw());
    for (const z of a.zones) {
      expect(z.priorityScore).toBeGreaterThanOrEqual(0);
      expect(z.priorityScore).toBeLessThanOrEqual(1);
      expect(z.confidence.low).toBeLessThanOrEqual(z.confidence.score);
      expect(z.confidence.high).toBeGreaterThanOrEqual(z.confidence.score);
    }
    expect(zone(a, 1).freshness.state).toBe('fresh');
    expect(zone(a, 1).measurement.meanBackgroundUgm3).toBeGreaterThan(30);
    const stale = run({ sensors: sensors(), readings: readingsFor().filter((r) => parseUtc(r.observedAt) < ASOF - 6 * H), weather: weatherSteady() });
    expect(zone(stale, 0).freshness.state).toBe('stale');
  });
  it('never allows enforcement or automatic action at any tier', () => {
    const a = run(hotRaw({ complaints: [0, 1, 2].map((i) => complaint({ ...pos(1), reporterKey: `pk_${i}_abcdef` })) }));
    for (const z of a.zones) {
      expect(z.advisory).toMatchObject({ advisoryOnly: true, enforcementAllowed: false, automaticActions: [] });
      expect(z.fieldValidationRequired).toBe(true);
      expect(z.attribution).toBe('not_established');
    }
    expect(zone(a, 1).advisory.recommendedAction).toBe('schedule_field_inspection');
    expect(a.dataQuality.limitations.length).toBeGreaterThan(3);
  });
});

describe('field validation', () => {
  const setup = () => {
    const audit = createAuditLog();
    const a = run(hotRaw({ sources: [] }));
    return { audit, z: zone(a, 1) };
  };
  it('only an inspector can record it, and it confirms nothing about enforcement', () => {
    const { audit, z } = setup();
    expect(() => recordFieldValidation(z, { outcome: 'source_found', sourceCategory: 'construction', reasonCode: 'seen', actorId: 'x', role: 'analyst' }, audit)).toThrow(/may not/);
    const r = recordFieldValidation(z, { outcome: 'source_found', sourceCategory: 'construction', reasonCode: 'seen_on_site', actorId: 'insp1', role: 'inspector' }, audit);
    expect(r).toMatchObject({ confirmed: true, enforcementAllowed: false, attribution: 'field_confirmed_unlisted_source' });
    expect(audit.entries().at(-1).action).toBe('field_source_found');
  });
  it('separates listed candidates from unlisted ones and handles non-confirming outcomes', () => {
    const audit = createAuditLog();
    const z = { zoneId: 'zone-c1_1', candidateSources: [{ category: 'construction' }] };
    expect(recordFieldValidation(z, { outcome: 'source_found', sourceCategory: 'construction', reasonCode: 'ok', actorId: 'i', role: 'inspector' }, audit).attribution).toBe('field_confirmed_listed_candidate');
    expect(recordFieldValidation(z, { outcome: 'no_source_found', reasonCode: 'none_seen', actorId: 'i', role: 'inspector' }, audit)).toMatchObject({ confirmed: false, attribution: 'not_confirmed_in_field' });
    expect(recordFieldValidation(z, { outcome: 'inconclusive', reasonCode: 'rain', actorId: 'i', role: 'inspector' }, audit).attribution).toBe('not_established');
    expect(recordFieldValidation(z, { outcome: 'sensor_fault', reasonCode: 'drift', actorId: 'i', role: 'inspector' }, audit).confirmed).toBe(false);
  });
  it('rejects malformed validations', () => {
    const { audit, z } = setup();
    const base = { reasonCode: 'ok', actorId: 'i', role: 'inspector' };
    expect(() => recordFieldValidation(z, { ...base, outcome: 'guilty' }, audit)).toThrow(/outcome/);
    expect(() => recordFieldValidation(z, { ...base, outcome: 'source_found' }, audit)).toThrow(/category/);
    expect(() => recordFieldValidation(z, { ...base, outcome: 'source_found', sourceCategory: 'wizard' }, audit)).toThrow(/category/);
    expect(() => recordFieldValidation(z, { ...base, outcome: 'no_source_found', sourceCategory: 'construction' }, audit)).toThrow(/only source_found/);
    expect(() => recordFieldValidation(z, { ...base, outcome: 'inconclusive', reasonCode: '' }, audit)).toThrow(/reason/);
  });
});

describe('evaluation against a baseline', () => {
  it('computes Wilson intervals', () => {
    expect(wilson(5, 10)[0]).toBeLessThan(0.5);
    expect(wilson(5, 10)[1]).toBeGreaterThan(0.5);
    expect(wilson(0, 0)).toBeNull();
    expect(wilson(2, 1)).toBeNull();
  });
  it('shows the zone ranking beating a raw-peak baseline on synthetic outcomes, with intervals', () => {
    const rnd = seededRandom(21);
    const items = Array.from({ length: 120 }, (_, i) => {
      const confirmed = rnd() < 0.3;
      return { id: `z${i}`, confirmed, modelScore: (confirmed ? 0.6 : 0.2) + rnd() * 0.4, baselineScore: rnd() };
    });
    const r = evaluateAgainstBaseline(items, { k: 20 });
    expect(r.model.precisionAtK).toBeGreaterThan(r.baseline.precisionAtK);
    expect(r.verdict).toBe('zones_better');
    expect(r.difference.ci95[0]).toBeGreaterThan(0);
    expect(r.model.ci95[0]).toBeLessThanOrEqual(r.model.precisionAtK);
    expect(r.caveat).toMatch(/synthetic/i);
    expect(JSON.stringify(evaluateAgainstBaseline(items, { k: 20 }))).toBe(JSON.stringify(r));
  });
  it('reports inconclusive for equal scores, too few items, and bad input', () => {
    const rnd = seededRandom(2);
    const flat = Array.from({ length: 60 }, (_, i) => { const s = rnd(); return { id: `z${i}`, confirmed: rnd() < 0.5, modelScore: s, baselineScore: s }; });
    expect(evaluateAgainstBaseline(flat, { k: 10 }).verdict).toBe('inconclusive');
    expect(evaluateAgainstBaseline(flat.slice(0, 5), { k: 2 }).verdict).toBe('too_few_items');
    expect(() => evaluateAgainstBaseline([])).toThrow(AirHotspotError);
    expect(() => evaluateAgainstBaseline(flat, { k: 0 })).toThrow(/positive/);
  });
});

describe('roles, audit, overrides and corrections', () => {
  it('limits actions by role', () => {
    expect(can('public', 'view_zone_detail')).toBe(false);
    expect(can('inspector', 'record_field_validation')).toBe(true);
    expect(can('analyst', 'apply_override')).toBe(false);
    expect(can('supervisor', 'apply_override')).toBe(true);
    expect(can('toString', 'view_audit')).toBe(false);
    expect(can(undefined, 'view_public_report')).toBe(false);
  });
  it('chains audit entries with pseudonymous actors and detects tampering', () => {
    const audit = createAuditLog({ now: () => '2026-12-08T12:00:00Z', salt: 'salt' });
    audit.append({ action: 'run_analysis', role: 'analyst', actorId: 'bob.example', subject: 'all' });
    audit.append({ action: 'report_exported', role: 'analyst', actorId: 'bob.example', codes: ['weekly'] });
    const list = audit.entries();
    expect(JSON.stringify(list)).not.toContain('bob');
    expect(audit.verify().ok).toBe(true);
    const bad = list.map((e) => ({ ...e }));
    bad[1].codes = ['other'];
    expect(verifyAuditChain(bad)).toEqual({ ok: false, brokenAt: 2 });
    expect(verifyAuditChain(list.slice(1)).ok).toBe(false);
    expect(() => audit.append({ action: 'Bad Action', role: 'x', actorId: 'x' })).toThrow(/action/);
    expect(() => audit.append({ action: 'ok', role: 'x', actorId: 'x', codes: ['a b'] })).toThrow(/reason/);
  });
  it('lets a supervisor override a zone and keeps the computed tier visible', () => {
    const audit = createAuditLog();
    const zid = zone(run(hotRaw()), 1).zoneId;
    expect(() => applyOverride({ zoneId: zid, action: 'dismiss', reasonCode: 'x', actorId: 'u', role: 'analyst' }, audit)).toThrow(/may not/);
    expect(() => applyOverride({ zoneId: 'zone-<x>', action: 'dismiss', reasonCode: 'x', actorId: 'u', role: 'supervisor' }, audit)).toThrow(/zone id/);
    expect(() => applyOverride({ zoneId: zid, action: 'erase', reasonCode: 'x', actorId: 'u', role: 'supervisor' }, audit)).toThrow(/override action/);
    expect(() => applyOverride({ zoneId: zid, action: 'dismiss', reasonCode: '', actorId: 'u', role: 'supervisor' }, audit)).toThrow(/reason/);
    const ov = applyOverride({ zoneId: zid, action: 'dismiss', reasonCode: 'known_event', actorId: 'sup', role: 'supervisor' }, audit);
    const z = zone(run(hotRaw(), { overrides: [ov] }), 1);
    expect(z.computedTier).toBe('inspect');
    expect(z.tier).toBe('no_signal');
    expect(z.manualOverride.reasonCode).toBe('known_event');
  });
  it('needs a second person to resolve a correction and leaves originals intact', () => {
    const audit = createAuditLog();
    const desk = createCorrectionDesk(audit);
    const raw = hotRaw();
    const records = ingest(raw, { asOf: ASOF }).records;
    const item = desk.open({ kind: 'sensor', recordId: 'S1', field: 'status', value: 'faulty', reasonCode: 'drift_found', actorId: 'w1', role: 'ward_officer' });
    expect(() => desk.open({ kind: 'sensor', recordId: 'S1', field: 'lat', value: 1, reasonCode: 'x', actorId: 'w1', role: 'ward_officer' })).toThrow(/cannot be corrected/);
    expect(() => desk.open({ kind: 'sensor', recordId: 'S1', field: 'status', value: 'great', reasonCode: 'x', actorId: 'w1', role: 'ward_officer' })).toThrow(/status/);
    expect(() => desk.open({ kind: 'sensor', recordId: 'S1', field: 'status', value: 'faulty', reasonCode: 'x', actorId: 'p', role: 'public' })).toThrow(/may not/);
    expect(() => desk.resolve(item.id, { decision: 'accepted', reasonCode: 'ok', actorId: 'w1', role: 'supervisor' })).toThrow(/own correction/);
    desk.resolve(item.id, { decision: 'accepted', reasonCode: 'verified', actorId: 's1', role: 'supervisor' });
    expect(() => desk.resolve(item.id, { decision: 'rejected', reasonCode: 'x', actorId: 's2', role: 'supervisor' })).toThrow(/already/);
    expect(() => desk.resolve('corr-77', { decision: 'accepted', reasonCode: 'x', actorId: 's2', role: 'supervisor' })).toThrow(/unknown/);
    const fixed = applyCorrections(records, desk.list());
    expect(fixed.sensors.find((s) => s.sensorId === 'S1').status).toBe('faulty');
    expect(records.sensors.find((s) => s.sensorId === 'S1').status).toBe('approved');
    const a = analyze({ records: fixed, asOf: ASOF });
    expect(zone(a, 1).tier).toBe('no_signal');
    const d2 = createCorrectionDesk(audit);
    const v = d2.open({ kind: 'complaint', recordId: raw.sensors[0].sensorId, field: 'void', reasonCode: 'duplicate', actorId: 'w1', role: 'ward_officer' });
    d2.resolve(v.id, { decision: 'rejected', reasonCode: 'no', actorId: 's1', role: 'supervisor' });
    expect(applyCorrections(records, d2.list()).complaints).toHaveLength(records.complaints.length);
  });
  it('voids a record when a correction is accepted', () => {
    const audit = createAuditLog();
    const desk = createCorrectionDesk(audit);
    const c = complaint();
    const records = ingest({ complaints: [c] }, { asOf: ASOF }).records;
    const it1 = desk.open({ kind: 'complaint', recordId: c.id, field: 'void', reasonCode: 'duplicate', actorId: 'w1', role: 'ward_officer' });
    desk.resolve(it1.id, { decision: 'accepted', reasonCode: 'ok', actorId: 's1', role: 'supervisor' });
    expect(applyCorrections(records, desk.list()).complaints).toHaveLength(0);
    expect(records.complaints).toHaveLength(1);
    expect(audit.verify().ok).toBe(true);
  });
});

describe('reports, export and accessibility', () => {
  const analysis = () => run(hotRaw({ complaints: [0, 1].map((i) => complaint({ ...pos(1), reporterKey: `pk_${i}_abcdef` })) }), { cellWards: { [cellOf(pos(1).lat, pos(1).lon)]: 'WA', [cellOf(pos(0).lat, pos(0).lon)]: 'WB' } });
  it('keeps the public view free of cells, tiers, sources and small counts', () => {
    const rep = buildReport(analysis(), { audience: 'public', role: 'public' });
    const text = JSON.stringify(rep);
    expect(rep.rows.find((r) => r.wardId === 'WA')).toMatchObject({ pm25Band: 'high', complaintsInWindow: 'fewer than 5' });
    expect(text).not.toMatch(/zone-|c\d+_\d+|tier|inspect|candidate|reporter|attribution|construction/);
    expect(rep.notice).toMatch(/not an official air quality index/);
  });
  it('gives officers detail only with a permitted role and filters by ward', () => {
    expect(() => buildReport(analysis(), { audience: 'officer', role: 'public' })).toThrow(/may not/);
    expect(() => buildReport(analysis(), { audience: 'public', role: 'visitor' })).toThrow(/may not/);
    const rep = buildReport(analysis(), { audience: 'officer', role: 'ward_officer', wardFilter: 'WA' });
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]).toMatchObject({ wardId: 'WA', attribution: 'not_established', rank: 1 });
    expect(rep.notice).toMatch(/not attribution/);
  });
  it('exports CSV for permitted roles with formula and quote escaping and an audit entry', () => {
    const audit = createAuditLog();
    const rep = buildReport(analysis(), { audience: 'officer', role: 'analyst' });
    expect(() => exportCsv(rep, { role: 'inspector' })).toThrow(/may not/);
    expect(exportCsv(rep, { role: 'analyst' }, audit, 'a1').split('\n')[0]).toContain('zoneId');
    expect(audit.entries()).toHaveLength(1);
    const evil = { audience: 'public', rows: [{ a: '=SUM(1)', b: '@x', c: 'p,q', d: 'say "hi"', e: '-1', f: ['x', 'y'] }] };
    const out = exportCsv(evil, { role: 'supervisor' });
    expect(out).toContain("'=SUM(1)");
    expect(out).toContain("'@x");
    expect(out).toContain('"p,q"');
    expect(out).toContain('"say ""hi"""');
    expect(out).toContain("'-1");
    expect(out).toContain('x;y');
    expect(exportCsv({ rows: [] }, { role: 'analyst' })).toBe('');
  });
  it('describes every row in words', () => {
    const pub = describeForScreenReader(buildReport(analysis(), { audience: 'public', role: 'public' }));
    expect(pub.lines.every((l) => /^Ward \w+: particulate level \w+/.test(l))).toBe(true);
    const off = describeForScreenReader(buildReport(analysis(), { audience: 'officer', role: 'analyst' }));
    expect(off.lines[0]).toMatch(/rank 1: inspect/);
    expect(off.lang).toBe('en');
  });
});

describe('feed failure handling', () => {
  it('uses live data, and falls back per feed to snapshots or empty with a status', async () => {
    const ok = await loadFeeds({ readings: async () => [1], weather: () => [2] });
    expect(ok.degraded).toBe(false);
    const snapshots = { readings: { savedAt: ASOF - 3 * H, data: ['old'] } };
    const r = await loadFeeds({
      readings: async () => { throw new Error('down'); },
      weather: () => new Promise(() => {}),
      complaints: async () => ({}),
      sensors: async () => ['s'],
    }, { timeoutMs: 20, snapshots, now: () => ASOF });
    expect(r.status.readings).toEqual({ state: 'stale_fallback', ageHours: 3, error: 'feed_error' });
    expect(r.status.weather).toEqual({ state: 'unavailable', ageHours: null, error: 'timeout' });
    expect(r.status.complaints.error).toBe('bad_feed');
    expect(r.status.sensors.state).toBe('live');
    expect(r.data.readings).toEqual(['old']);
    expect(r.degraded).toBe(true);
  });
});

describe('abuse, privacy and scale', () => {
  it('survives hostile strings and keeps them out of output', () => {
    const hostile = ['<img src=x onerror=alert(1)>', '"; DROP TABLE', '__proto__', '../../etc/passwd', '\u0000'];
    const out = ingest({ complaints: hostile.map((h) => ({ id: h, category: h, reportedAt: h, lat: h, lon: h, reporterKey: h })), sensors: hostile.map((h) => ({ sensorId: h, lat: h, lon: h, status: h })) }, { asOf: ASOF });
    expect(out.counts.complaints + out.counts.sensors).toBe(0);
    expect(JSON.stringify(out.quarantined)).not.toContain('onerror');
    expect({}.polluted).toBeUndefined();
  });
  it('never returns exact coordinates, reporter keys or sensor positions from an analysis', () => {
    const a = run(hotRaw({ complaints: [complaint({ lat: 20.00512345, lon: 70.00598765, reporterKey: 'secret_reporter_key' })] }));
    const text = JSON.stringify(a);
    expect(text).not.toContain('secret_reporter_key');
    expect(text).not.toMatch(/20\.00512345|70\.00598765/);
  });
  it('handles an empty world', () => {
    const a = analyze({ records: ingest({}, { asOf: ASOF }).records, asOf: ASOF });
    expect(a.zones).toEqual([]);
    expect(a.dataQuality.emptyInputs).toHaveLength(5);
    expect(buildReport(a, { audience: 'public', role: 'public' }).rows).toEqual([]);
  });
  it('stays fast on a large synthetic city', () => {
    const rnd = seededRandom(9);
    const many = Array.from({ length: 60 }, (_, i) => ({ sensorId: `S${i}`, ...pos(i % 10, Math.floor(i / 10)), status: 'approved' }));
    const readings = many.flatMap((s, i) => series(s.sensorId, (h) => 40 + Math.floor(rnd() * 20) + ((i + h) % 3)));
    const complaints = Array.from({ length: 1500 }, () => complaint({ ...pos(Math.floor(rnd() * 10), Math.floor(rnd() * 6)), reportedAt: at(-Math.floor(rnd() * 20 * H) - H) }));
    const ing = ingest({ sensors: many, readings, complaints }, { asOf: ASOF });
    const t0 = Date.now();
    const a = analyze({ records: ing.records, asOf: ASOF });
    expect(a.zones.length).toBeGreaterThan(40);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
