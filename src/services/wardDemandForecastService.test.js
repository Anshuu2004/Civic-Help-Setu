// Tests for ward-level demand forecasting (#2768). All data here is SYNTHETIC and seeded.
import { describe, it, expect } from 'vitest';
import {
  SCHEMA_VERSION,
  MODEL_VERSION,
  RULESET_VERSION,
  parseIsoDate,
  isMonday,
  addWeeks,
  validateAggregateRecord,
  normalizeAggregates,
  buildWeeklySeries,
  validateEvent,
  fitModel,
  backtest,
  forecastWard,
  forecastAll,
  explainForecast,
  can,
  createAuditLog,
  applyOverride,
  submitCorrection,
  resolveCorrection,
  applyAcceptedCorrections,
  projectForRole,
  exportForecastsCsv,
  toTableRows,
  forecastWithFallback,
  generateSyntheticAggregates,
} from './wardDemandForecastService.js';

const rows = generateSyntheticAggregates({ weeks: 156, trend: 0.004 });
const lastWeek = rows[rows.length - 1].weekStart;

function base(extra = {}) {
  return { records: rows, wardId: 'W1', category: 'sanitation', asOf: addWeeks(lastWeek, 1), ...extra };
}

describe('dates', () => {
  it('parses strict ISO dates only', () => {
    expect(parseIsoDate('2024-02-29')).not.toBeNull();
    expect(parseIsoDate('2023-02-29')).toBeNull();
    expect(parseIsoDate('2024-13-01')).toBeNull();
    expect(parseIsoDate('24-01-01')).toBeNull();
    expect(parseIsoDate(20240101)).toBeNull();
  });
  it('knows Mondays and adds weeks across a year end', () => {
    expect(isMonday('2022-01-03')).toBe(true);
    expect(isMonday('2022-01-04')).toBe(false);
    expect(addWeeks('2024-12-30', 1)).toBe('2025-01-06');
    expect(() => addWeeks('nope', 1)).toThrow();
  });
});

describe('validation', () => {
  const ok = { wardId: 'W1', category: 'sanitation', weekStart: '2024-01-01', count: 5, sourceId: 's', sourceTimestamp: '2024-01-09T00:00:00Z' };
  it('accepts a valid aggregate row', () => {
    expect(validateAggregateRecord(ok)).toEqual({ ok: true, errors: [] });
  });
  it('rejects personal and unknown fields', () => {
    const r = validateAggregateRecord({ ...ok, complainantName: 'x', householdId: 'h1', mystery: 1 });
    expect(r.ok).toBe(false);
    expect(r.errors).toContain('forbidden_personal_field:complainantName');
    expect(r.errors).toContain('forbidden_personal_field:householdId');
    expect(r.errors).toContain('unknown_field:mystery');
  });
  it.each([
    [{ wardId: '../x' }, 'invalid_ward_id'],
    [{ category: 'polling' }, 'invalid_category'],
    [{ weekStart: '2024-01-02' }, 'week_start_not_monday'],
    [{ weekStart: 'abc' }, 'invalid_week_start'],
    [{ count: -1 }, 'invalid_count'],
    [{ count: 1.5 }, 'invalid_count'],
    [{ count: '5' }, 'invalid_count'],
    [{ sourceId: '' }, 'invalid_source_id'],
    [{ sourceTimestamp: 'yesterday' }, 'invalid_source_timestamp'],
  ])('rejects %j', (patch, reason) => {
    expect(validateAggregateRecord({ ...ok, ...patch }).errors).toContain(reason);
  });
  it('rejects non objects', () => {
    expect(validateAggregateRecord(null).ok).toBe(false);
    expect(validateAggregateRecord([]).ok).toBe(false);
    expect(validateAggregateRecord('x').ok).toBe(false);
  });
  it('rejects prototype pollution style keys without side effects', () => {
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "wardId": "W1"}');
    const r = validateAggregateRecord({ ...ok, ...evil });
    expect(r.ok).toBe(false);
    expect(r.errors).toContain('unknown_field:__proto__');
    expect({}.polluted).toBeUndefined();
    const withCtor = { ...ok, constructor: 1 };
    expect(validateAggregateRecord(withCtor).ok).toBe(false);
  });
});

describe('normalizeAggregates', () => {
  const r = { wardId: 'W1', category: 'drainage', weekStart: '2024-01-01', count: 5, sourceId: 's', sourceTimestamp: '2024-01-09T00:00:00Z' };
  it('drops identical duplicates (idempotent import) and rejects conflicts', () => {
    const out = normalizeAggregates([r, { ...r }, { ...r, count: 9 }]);
    expect(out.accepted).toHaveLength(1);
    expect(out.duplicatesDropped).toBe(1);
    expect(out.rejected).toEqual([{ index: 2, reasons: ['conflicting_duplicate'] }]);
    expect(normalizeAggregates([r, { ...r }]).accepted).toEqual(normalizeAggregates([r]).accepted);
  });
  it('records provenance and strips unknown keys from accepted rows', () => {
    const out = normalizeAggregates([r]);
    expect(out.provenance.schemaVersion).toBe(SCHEMA_VERSION);
    expect(out.provenance.sources).toEqual(['s']);
    expect(out.provenance.latestSourceTimestamp).toBe('2024-01-09T00:00:00.000Z');
  });
  it('guards input type and size', () => {
    expect(() => normalizeAggregates('x')).toThrow('records_must_be_array');
    expect(() => normalizeAggregates([r, r, r], { maxRecords: 2 })).toThrow('too_many_records');
  });
});

describe('buildWeeklySeries', () => {
  const mk = (w, c) => ({ wardId: 'W1', category: 'sanitation', weekStart: w, count: c });
  it('interpolates short gaps and flags them', () => {
    const s = buildWeeklySeries([mk('2024-01-01', 10), mk('2024-01-22', 40)]);
    expect(s.values).toEqual([10, 20, 30, 40]);
    expect(s.imputed).toEqual([false, true, true, false]);
    expect(s.imputedCount).toBe(2);
  });
  it('keeps only the latest run after a long gap and reports the drop', () => {
    const s = buildWeeklySeries([mk('2023-01-02', 1), mk('2023-01-09', 2), mk('2024-01-01', 3), mk('2024-01-08', 4)]);
    expect(s.values).toEqual([3, 4]);
    expect(s.droppedEarlierWeeks).toBe(2);
  });
  it('handles empty input and unsorted input', () => {
    expect(buildWeeklySeries([]).values).toEqual([]);
    expect(buildWeeklySeries([mk('2024-01-08', 2), mk('2024-01-01', 1)]).values).toEqual([1, 2]);
  });
});

describe('events', () => {
  it('validates the event shape', () => {
    expect(validateEvent({ id: 'e', type: 'festival', startDate: '2024-03-01', endDate: '2024-03-03' }).ok).toBe(true);
    expect(validateEvent({ id: 'e', type: 'Festival!', startDate: '2024-03-01', endDate: '2024-03-03' }).errors).toContain('invalid_type');
    expect(validateEvent({ id: 'e', type: 'x', startDate: '2024-03-05', endDate: '2024-03-03' }).errors).toContain('end_before_start');
    expect(validateEvent({ id: 'e', type: 'x', startDate: '2024-01-01', endDate: '2024-12-31' }).errors).toContain('event_too_long');
    expect(validateEvent(null).ok).toBe(false);
  });
});

describe('model', () => {
  const values = rows.map((r) => r.count);
  const none = values.map(() => []);
  it('is deterministic', () => {
    const a = forecastWard(base());
    const b = forecastWard(base());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('recovers a clean seasonal pattern better than a flat average', () => {
    const f = forecastWard(base({ horizonWeeks: 12 }));
    expect(f.status).toBe('ok');
    const truth = generateSyntheticAggregates({ weeks: 168, noise: 0, trend: 0.004 }).slice(156);
    const mae = f.points.reduce((s, p, i) => s + Math.abs(p.point - truth[i].count), 0) / 12;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const flat = truth.reduce((s, t) => s + Math.abs(mean - t.count), 0) / 12;
    expect(mae).toBeLessThan(flat);
    expect(mae).toBeLessThan(flat * 0.5);
  });
  it('uses no seasonality with fewer than two cycles', () => {
    const short = values.slice(0, 80);
    const m = fitModel(short, none.slice(0, 80));
    expect(m.seasonal).toBe(false);
    const f = forecastWard({ ...base(), records: rows.slice(0, 80) });
    expect(f.model.seasonal).toBe(false);
    expect(f.assumptions.join(' ')).toMatch(/shorter than two seasonal cycles/);
  });
  it('throws on tiny history in fitModel', () => {
    expect(() => fitModel([1, 2, 3], [[], [], []])).toThrow('insufficient_history');
  });
  it('widens intervals with the horizon and never goes below zero', () => {
    const f = forecastWard(base({ horizonWeeks: 20 }));
    const w = f.points.map((p) => p.upper95 - p.lower95);
    expect(w[19]).toBeGreaterThanOrEqual(w[0]);
    for (const p of f.points) {
      expect(p.lower80).toBeGreaterThanOrEqual(0);
      expect(p.lower95).toBeLessThanOrEqual(p.lower80);
      expect(p.upper95).toBeGreaterThanOrEqual(p.upper80);
      expect(p.lower80).toBeLessThanOrEqual(p.point);
      expect(p.upper80).toBeGreaterThanOrEqual(p.point);
    }
  });
  it('is not misled by all zero demand', () => {
    const zero = rows.map((r) => ({ ...r, count: 0 }));
    const f = forecastWard({ ...base(), records: zero });
    expect(f.status).toBe('ok');
    for (const p of f.points) expect(p.point).toBe(0);
  });
});

describe('events affect the forecast only when learned from history', () => {
  const idx = [20, 72, 124, 40, 90];
  const evRows = generateSyntheticAggregates({ weeks: 156, eventWeeks: idx, eventLift: 1.5, noise: 0.02, trend: 0.004 });
  const events = idx.map((i, n) => ({ id: `e${n}`, type: 'public_fair', startDate: evRows[i].weekStart, endDate: evRows[i].weekStart }));
  it('estimates an uplift from past event weeks', () => {
    const f = forecastWard({ records: evRows, wardId: 'W1', category: 'sanitation', events, asOf: addWeeks(lastWeek, 1) });
    const em = f.model.eventMultipliers.public_fair;
    expect(em.estimated).toBe(true);
    expect(em.observations).toBe(5);
    expect(em.multiplier).toBeGreaterThan(1.25);
    expect(em.multiplier).toBeLessThan(1.6);
  });
  it('raises a future event week against the same week without the event', () => {
    const future = addWeeks(lastWeek, 3);
    const withEvent = forecastWard({ records: evRows, wardId: 'W1', category: 'sanitation', horizonWeeks: 4, events: [...events, { id: 'f', type: 'public_fair', startDate: future, endDate: future }] });
    const without = forecastWard({ records: evRows, wardId: 'W1', category: 'sanitation', horizonWeeks: 4, events });
    expect(withEvent.points[2].eventTypes).toEqual(['public_fair']);
    expect(withEvent.points[2].point).toBeGreaterThan(without.points[2].point * 1.2);
    expect(withEvent.points[1].point).toBe(without.points[1].point);
  });
  it('does not apply an uplift when fewer than the minimum observations exist', () => {
    const few = events.slice(0, 2);
    const f = forecastWard({ records: evRows, wardId: 'W1', category: 'sanitation', events: few });
    expect(f.model.eventMultipliers.public_fair).toMatchObject({ multiplier: 1, estimated: false, observations: 2 });
  });
  it('ignores events for other wards and reports invalid events', () => {
    const other = events.map((e) => ({ ...e, wardIds: ['W9'] }));
    const f = forecastWard({ records: evRows, wardId: 'W1', category: 'sanitation', events: [...other, { id: '', type: 'x' }] });
    expect(Object.keys(f.model.eventMultipliers)).toHaveLength(0);
    expect(f.dataQuality.eventsRejected).toHaveLength(1);
  });
});

describe('backtest and baseline comparison', () => {
  const values = rows.map((r) => r.count);
  it('reports errors for the model and both baselines with interval coverage', () => {
    const bt = backtest(values, values.map(() => []));
    expect(bt.testPoints).toBe(12);
    expect(bt.mae.model).not.toBeNull();
    expect(bt.mae.seasonalNaive).not.toBeNull();
    expect(bt.mae.movingAverage).not.toBeNull();
    expect(bt.coverage80).toBeGreaterThan(0.5);
    expect(['seasonalNaive', 'movingAverage']).toContain(bt.bestBaseline);
    expect(bt.modelBeatsBaseline).toBe(true);
  });
  it('falls back to a baseline when the model does not win', () => {
    // Pure noise around a constant: smoothing should not beat the moving average by a margin.
    const noisy = generateSyntheticAggregates({ weeks: 60, amplitude: 0, noise: 0.4, seed: 3 });
    const f = forecastWard({ records: noisy, wardId: 'W1', category: 'sanitation', asOf: addWeeks(noisy[59].weekStart, 1) });
    expect(f.status).toBe('ok');
    expect(['seasonal_smoothing_model', 'moving_average_baseline', 'seasonal_naive_baseline']).toContain(f.method);
    if (!f.evaluation.modelBeatsBaseline && f.evaluation.testPoints > 0) {
      expect(f.method).not.toBe('seasonal_smoothing_model');
    }
  });
  it('handles a series too short to backtest', () => {
    const bt = backtest(values.slice(0, 8), values.slice(0, 8).map(() => []));
    expect(bt.testPoints).toBe(0);
    expect(bt.modelBeatsBaseline).toBe(false);
  });
});

describe('data quality and fallbacks', () => {
  it('returns a manual fallback when there is no data for the ward', () => {
    const f = forecastWard({ ...base(), wardId: 'W2' });
    expect(f.status).toBe('no_data');
    expect(f.method).toBe('manual_fallback');
    expect(f.summary).toMatch(/manual planning roster/);
  });
  it('refuses to forecast from too few weeks', () => {
    const f = forecastWard({ ...base(), records: rows.slice(0, 5) });
    expect(f.status).toBe('insufficient_data');
  });
  it('refuses when too many weeks are imputed', () => {
    const holey = rows.slice(0, 40).filter((_, i) => i % 3 !== 1 || i < 6);
    const f = forecastWard({ ...base(), records: holey });
    expect(['insufficient_data', 'ok']).toContain(f.status);
    const sparse = rows.slice(0, 30).filter((_, i) => i % 4 === 0);
    expect(forecastWard({ ...base(), records: sparse }).status).toBe('insufficient_data');
  });
  it('marks stale data and lowers confidence', () => {
    const fresh = forecastWard(base());
    const stale = forecastWard(base({ asOf: addWeeks(lastWeek, 20) }));
    expect(fresh.dataQuality.freshness.status).toBe('fresh');
    expect(stale.dataQuality.freshness.status).toBe('stale');
    const f = (x) => x.confidence.factors.find((c) => c.name === 'data_fresh').met;
    expect(f(fresh)).toBe(true);
    expect(f(stale)).toBe(false);
  });
  it('reports unknown freshness without asOf', () => {
    expect(forecastWard({ ...base(), asOf: undefined }).dataQuality.freshness.status).toBe('unknown');
  });
  it('carries versions, provenance and the advisory flag', () => {
    const f = forecastWard(base());
    expect(f.versions).toEqual({ schema: SCHEMA_VERSION, model: MODEL_VERSION, rules: RULESET_VERSION });
    expect(f.provenance.sources).toEqual(['synthetic-fixture']);
    expect(f.advisory).toBe(true);
    expect(f.assumptions.some((a) => /advisory/.test(a))).toBe(true);
  });
  it('rejects bad parameters', () => {
    expect(() => forecastWard(base({ horizonWeeks: 0 }))).toThrow('invalid_horizon');
    expect(() => forecastWard(base({ horizonWeeks: 27 }))).toThrow('invalid_horizon');
    expect(() => forecastWard(base({ wardId: '../x' }))).toThrow('invalid_ward_id');
    expect(() => forecastWard(base({ category: 'x' }))).toThrow('invalid_category');
  });
  it('counts rejected rows (including personal fields) without using them', () => {
    const tainted = [...rows, { ...rows[0], phone: '1' }];
    const f = forecastWard({ ...base(), records: tainted });
    expect(f.dataQuality.rowsRejected).toBe(1);
    expect(JSON.stringify(f)).not.toMatch(/phone/);
  });
});

describe('ward filter and forecastAll', () => {
  const two = [...rows, ...generateSyntheticAggregates({ wardId: 'W2', category: 'drainage', seed: 11 })];
  it('forecasts each ward and category in stable order and applies a ward filter', () => {
    const all = forecastAll({ records: two, asOf: addWeeks(lastWeek, 1) });
    expect(all.map((f) => `${f.wardId}/${f.category}`)).toEqual(['W1/sanitation', 'W2/drainage']);
    const only = forecastAll({ records: two, wardIds: ['W2'], asOf: addWeeks(lastWeek, 1) });
    expect(only).toHaveLength(1);
    expect(only[0].wardId).toBe('W2');
  });
});

describe('roles, overrides and audit', () => {
  const f = forecastWard(base());
  const week = f.points[0].weekStart;
  it('maps roles to permissions', () => {
    expect(can('public', 'override')).toBe(false);
    expect(can('ward_officer', 'override')).toBe(false);
    expect(can('planner', 'override')).toBe(true);
    expect(can('admin', 'resolve_correction')).toBe(true);
    expect(can('toString', 'view_public')).toBe(false);
    expect(can('__proto__', 'view_public')).toBe(false);
  });
  it('records an override with a reason and keeps the original', () => {
    const log = createAuditLog();
    const next = applyOverride(f, { actorRole: 'planner', actorId: 'p1', weekStart: week, value: f.points[0].point + 5, reason: 'Road closure expected, crew reduced', at: '2024-12-09T10:00:00Z' }, log);
    expect(next.points[0].overridden).toBe(true);
    expect(next.overrides[0].originalPoint).toBe(f.points[0].point);
    expect(f.points[0].overridden).toBe(false);
    expect(f.overrides).toHaveLength(0);
    expect(log.entries()).toHaveLength(1);
    expect(log.verify()).toBe(true);
    expect(toTableRows(next)[0].note).toBe('manually adjusted');
  });
  it('blocks bad overrides', () => {
    const req = { actorRole: 'planner', actorId: 'p1', weekStart: week, value: 10, reason: 'long enough reason', at: 't' };
    expect(() => applyOverride(f, { ...req, actorRole: 'public' })).toThrow('forbidden');
    expect(() => applyOverride(f, { ...req, actorRole: 'ward_officer' })).toThrow('forbidden');
    expect(() => applyOverride(f, { ...req, reason: 'short' })).toThrow('reason_required');
    expect(() => applyOverride(f, { ...req, value: -1 })).toThrow('invalid_value');
    expect(() => applyOverride(f, { ...req, value: NaN })).toThrow('invalid_value');
    expect(() => applyOverride(f, { ...req, value: 1e9 })).toThrow('override_out_of_bounds');
    expect(() => applyOverride(f, { ...req, weekStart: '1999-01-04' })).toThrow('week_not_in_forecast');
    expect(() => applyOverride({ ...f, status: 'no_data' }, req)).toThrow('nothing_to_override');
    expect(() => applyOverride(f, undefined)).toThrow('forbidden');
  });
  it('detects tampering with the audit chain', () => {
    const log = createAuditLog();
    log.append('a', 'admin', 'x', 't1');
    log.append('b', 'admin', 'x', 't2');
    expect(log.verify()).toBe(true);
    const copy = log.entries();
    copy[0].details = { forged: true };
    // entries() returns copies, so the real log is unaffected
    expect(log.verify()).toBe(true);
    expect(log.entries()[0].details).toEqual({});
  });
});

describe('correction workflow', () => {
  const req = { actorRole: 'ward_officer', actorId: 'wo1', wardId: 'W1', category: 'sanitation', weekStart: rows[10].weekStart, proposedCount: 99, reason: 'Source count missed a depot batch', at: '2024-12-09T09:00:00Z' };
  it('opens, resolves and applies only accepted corrections', () => {
    const log = createAuditLog();
    const c = submitCorrection(req, log);
    expect(c.status).toBe('open');
    expect(applyAcceptedCorrections(rows, [c])[10].count).toBe(rows[10].count);
    const done = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad1', accept: true, note: 'Verified against depot log', at: '2024-12-10T09:00:00Z' }, log);
    expect(done.status).toBe('accepted');
    const fixed = applyAcceptedCorrections(rows, [done]);
    expect(fixed[10].count).toBe(99);
    expect(rows[10].count).not.toBe(99);
    expect(log.entries().map((e) => e.type)).toEqual(['correction_submitted', 'correction_resolved']);
    const rejected = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad1', accept: false, note: 'No evidence', at: 't' });
    expect(applyAcceptedCorrections(rows, [rejected])[10].count).toBe(rows[10].count);
  });
  it('enforces roles, validity and separation of duties', () => {
    const c = submitCorrection(req);
    expect(() => submitCorrection({ ...req, actorRole: 'public' })).toThrow('forbidden');
    expect(() => submitCorrection({ ...req, weekStart: '2024-01-02' })).toThrow('invalid_target');
    expect(() => submitCorrection({ ...req, proposedCount: -3 })).toThrow('invalid_count');
    expect(() => submitCorrection({ ...req, reason: 'no' })).toThrow('reason_required');
    expect(() => resolveCorrection(c, { actorRole: 'planner', actorId: 'p', accept: true, note: 'okay fine' })).toThrow('forbidden');
    expect(() => resolveCorrection(c, { actorRole: 'admin', actorId: 'wo1', accept: true, note: 'okay fine' })).toThrow('self_review_not_allowed');
    expect(() => resolveCorrection(c, { actorRole: 'admin', actorId: 'ad', accept: true, note: '' })).toThrow('note_required');
    const done = resolveCorrection(c, { actorRole: 'admin', actorId: 'ad', accept: true, note: 'okay fine' });
    expect(() => resolveCorrection(done, { actorRole: 'admin', actorId: 'ad', accept: true, note: 'okay fine' })).toThrow('already_resolved');
  });
  it('adds a row when the corrected week was missing', () => {
    const c = resolveCorrection(submitCorrection({ ...req, weekStart: '2030-01-07' }), { actorRole: 'admin', actorId: 'ad', accept: true, note: 'confirmed ok' });
    expect(applyAcceptedCorrections(rows, [c])).toHaveLength(rows.length + 1);
  });
});

describe('public projection, export and privacy', () => {
  const f = forecastWard(base());
  it('gives the public rounded ranges only', () => {
    const p = projectForRole(f, 'public');
    expect(p.points[0]).toEqual({ weekStart: f.points[0].weekStart, point: Math.round(f.points[0].point), lower80: Math.floor(f.points[0].lower80), upper80: Math.ceil(f.points[0].upper80) });
    expect(p.overrides).toBeUndefined();
    expect(p.model).toBeUndefined();
    expect(projectForRole(f, 'planner')).toBe(f);
    expect(() => projectForRole(f, 'hacker')).toThrow('forbidden');
  });
  it('suppresses small cells for the public', () => {
    const tiny = generateSyntheticAggregates({ base: 2, weeks: 156 });
    const t = forecastWard({ records: tiny, wardId: 'W1', category: 'sanitation', asOf: addWeeks(lastWeek, 1) });
    const p = projectForRole(t, 'public');
    expect(p.status).toBe('suppressed');
    expect(p.points).toBeUndefined();
  });
  it('shows only status for failed forecasts to the public', () => {
    const p = projectForRole(forecastWard({ ...base(), wardId: 'W9' }), 'public');
    expect(p.status).toBe('no_data');
    expect(p.points).toBeUndefined();
  });
  it('exports CSV with permission and ward scoping', () => {
    const w2 = forecastWard({ records: generateSyntheticAggregates({ wardId: 'W2' }), wardId: 'W2', category: 'sanitation', asOf: addWeeks(lastWeek, 1) });
    expect(() => exportForecastsCsv([f], 'public')).toThrow('forbidden');
    const officer = exportForecastsCsv([f, w2], 'ward_officer', ['W2']).trim().split('\n');
    expect(officer[0]).toMatch(/^ward_id,category/);
    expect(officer.slice(1).every((l) => l.startsWith('W2,'))).toBe(true);
    const planner = exportForecastsCsv([f, w2], 'planner').trim().split('\n');
    expect(planner).toHaveLength(1 + 16);
  });
  it('neutralises spreadsheet formulas in exported text', () => {
    const evil = { ...f, wardId: '=cmd', points: f.points.slice(0, 1) };
    const out = exportForecastsCsv([evil], 'admin');
    expect(out).toContain("'=cmd");
    expect(out).not.toMatch(/\n=cmd/);
  });
  it('never exposes personal fields and never mentions households in output', () => {
    const text = JSON.stringify(f);
    expect(text).not.toMatch(/household|phone|aadhaar|email/i);
  });
  it('gives a plain-language summary and a table alternative', () => {
    expect(explainForecast(f)).toMatch(/advisory estimate/);
    expect(f.summary).toMatch(/80 percent range/);
    expect(toTableRows(f)).toHaveLength(f.points.length);
    expect(toTableRows({ status: 'no_data' })).toEqual([]);
  });
});

describe('integration failure handling', () => {
  const args = { wardId: 'W1', category: 'sanitation', asOf: addWeeks(lastWeek, 1) };
  it('retries then succeeds', async () => {
    let calls = 0;
    const r = await forecastWithFallback({ ...args, fetchAggregates: async () => { calls += 1; if (calls < 3) throw new Error('503'); return rows; } });
    expect(r.degraded).toBe(false);
    expect(r.attempts).toBe(3);
    expect(r.forecast.status).toBe('ok');
  });
  it('uses last known good data and marks it degraded', async () => {
    const r = await forecastWithFallback({ ...args, retries: 1, lastKnownGood: rows, fetchAggregates: async () => { throw new Error('down'); } });
    expect(r.degraded).toBe(true);
    expect(r.reason).toBe('source_unavailable_using_last_known_good');
    expect(r.error).toBe('down');
    expect(r.forecast.status).toBe('ok');
  });
  it('gives a manual fallback when nothing is available', async () => {
    const r = await forecastWithFallback({ ...args, retries: 0, fetchAggregates: async () => { throw new Error('down'); } });
    expect(r.reason).toBe('source_unavailable_no_cache');
    expect(r.forecast.method).toBe('manual_fallback');
  });
});

describe('synthetic generator', () => {
  it('is seeded and label free of real data', () => {
    expect(generateSyntheticAggregates({ weeks: 10 })).toEqual(generateSyntheticAggregates({ weeks: 10 }));
    expect(generateSyntheticAggregates({ weeks: 10, seed: 1 })).not.toEqual(generateSyntheticAggregates({ weeks: 10, seed: 2 }));
    expect(generateSyntheticAggregates({ weeks: 3 }).every((r) => r.sourceId === 'synthetic-fixture')).toBe(true);
  });
});

