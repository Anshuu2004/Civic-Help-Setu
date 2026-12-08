import { describe, expect, it } from 'vitest';
import {
  applyCalibration,
  can,
  computeForecast,
  createOutageForecastStore,
  evaluateForecaster,
  fitCalibration,
  robustZ,
  seededRandom,
  sha256Hex,
  syntheticSeries,
  validateLocator,
  validateSample,
  verifyAuditChain,
} from './serviceOutageForecastService.js';

// All series are SYNTHETIC (seeded generator). Service ids, channels and locators are
// made up for tests; hosts use the reserved .invalid domain. Nothing here describes a
// real service, outage or office.
const MIN = 60000;
const DAY = 86400000;
const START = 1_700_000_000_000;

const collector = { id: 'collector-1', role: 'collector' };
const operator = { id: 'operator-1', role: 'operator' };
const editor = { id: 'editor-1', role: 'editor' };
const verifier = { id: 'verifier-1', role: 'verifier' };
const auditor = { id: 'auditor-1', role: 'auditor' };
const pub = { id: 'anon', role: 'public' };

function setup(config = {}) {
  let t = START;
  const store = createOutageForecastStore({ now: () => t, config });
  return { store, setTime: (x) => { t = x; }, now: () => t, advance: (ms) => { t += ms; } };
}

function feed(ctx, serviceId, samples) {
  const results = [];
  for (const s of samples) {
    ctx.setTime(s.at);
    results.push(ctx.store.ingest(collector, serviceId, s));
  }
  return results;
}

const phone = { type: 'phone', value: '0000 000 000' };
const url = { type: 'url', value: 'https://fallback.example.invalid/help' };
const channel = (over = {}) => ({ kind: 'phone_helpline', label: 'Helpline desk', locator: phone, supports: ['no_internet'], ...over });

function verifiedChannel(ctx, serviceId = 'svc_alpha', input = channel(), opts = {}) {
  const c = ctx.store.submitChannel(editor, serviceId, input);
  const v = ctx.store.verifyChannel(verifier, c.channelId, { evidenceRef: 'evidence_001', ...opts });
  return { id: c.channelId, v };
}

describe('helpers', () => {
  it('sha256 vector and role matrix', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(can({ role: 'collector' }, 'ingest')).toBe(true);
    expect(can({ role: 'collector' }, 'declare')).toBe(false);
    expect(can({ role: '__proto__' }, 'ingest')).toBe(false);
  });

  it('seeded random is repeatable and in [0,1)', () => {
    const a = seededRandom(5);
    const b = seededRandom(5);
    const xs = Array.from({ length: 50 }, a);
    expect(xs).toEqual(Array.from({ length: 50 }, b));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Set(xs).size).toBeGreaterThan(45);
  });

  it('robustZ uses median and MAD with a floor', () => {
    expect(robustZ(10, [1, 1, 1, 1], 0.5)).toBe(18);
    expect(robustZ(1, [1, 2, 3, 4, 100], 0.01)).toBeLessThan(0);
    expect(robustZ(5, [], 1)).toBe(5);
  });

  it('validates samples at the boundaries', () => {
    const ok = { at: START, successRate: 1, p95LatencyMs: 0 };
    expect(validateSample(ok).ok).toBe(true);
    expect(validateSample({ ...ok, successRate: 0 }).ok).toBe(true);
    expect(validateSample({ ...ok, successRate: 1.0001 }).error).toBe('invalid_success_rate');
    expect(validateSample({ ...ok, successRate: NaN }).error).toBe('invalid_success_rate');
    expect(validateSample({ ...ok, successRate: '1' }).error).toBe('invalid_success_rate');
    expect(validateSample({ ...ok, p95LatencyMs: -1 }).error).toBe('invalid_latency');
    expect(validateSample({ ...ok, p95LatencyMs: Infinity }).error).toBe('invalid_latency');
    expect(validateSample({ ...ok, at: 0 }).error).toBe('invalid_time');
    expect(validateSample({ ...ok, at: 1.5 }).error).toBe('invalid_time');
    expect(validateSample(null).error).toBe('invalid_sample');
  });

  it('validates locators and rejects unsafe URLs', () => {
    expect(validateLocator(phone).ok).toBe(true);
    expect(validateLocator(url).ok).toBe(true);
    expect(validateLocator({ type: 'office_ref', value: 'office_central' }).ok).toBe(true);
    for (const bad of [
      { type: 'url', value: 'http://fallback.example.invalid/' },
      { type: 'url', value: 'https://user:pw@fallback.example.invalid/' },
      { type: 'url', value: 'https://localhost/' },
      { type: 'url', value: 'https://127.0.0.1/' },
      { type: 'url', value: 'https://[::1]/' },
      { type: 'url', value: 'https://intranet/' },
      { type: 'url', value: 'https://printer.local/' },
      { type: 'url', value: 'javascript:alert(1)' },
      { type: 'url', value: 'not a url' },
      { type: 'phone', value: '12' },
      { type: 'phone', value: 'call me maybe' },
      { type: 'office_ref', value: '../x' },
      { type: 'fax', value: '123456' },
      null,
    ]) expect(validateLocator(bad).ok).toBe(false);
  });
});

describe('forecast model', () => {
  it('healthy series scores low, degrading series scores high', () => {
    const healthy = syntheticSeries({ seed: 1, degrade: false });
    const sick = syntheticSeries({ seed: 1, degrade: true });
    const h = computeForecast(healthy, healthy.at(-1).at);
    const s = computeForecast(sick, sick.at(-1).at);
    expect(h).toMatchObject({ status: 'ok', level: 'low' });
    expect(h.score).toBeLessThan(0.1);
    expect(s.level).toBe('high');
    expect(s.score).toBeGreaterThanOrEqual(0.7);
    expect(s.reasons).toContain('error_rate_above_baseline');
    expect(s.reasons).toContain('success_target_missed_recently');
  });

  it('insufficient or stale data is unknown, never low', () => {
    const series = syntheticSeries({ seed: 2, degrade: false });
    expect(computeForecast(series.slice(0, 11), series[10].at)).toMatchObject({ status: 'insufficient', reason: 'too_few_samples', level: 'unknown', score: null });
    expect(computeForecast([], START)).toMatchObject({ status: 'insufficient', ageMs: null });
    const last = series.at(-1).at;
    expect(computeForecast(series, last + 30 * MIN).status).toBe('ok');
    expect(computeForecast(series, last + 30 * MIN + 1)).toMatchObject({ status: 'insufficient', reason: 'stale_data' });
  });

  it('exactly the minimum sample count works and flags a missing baseline', () => {
    const series = syntheticSeries({ seed: 3, degrade: false }).slice(0, 12);
    const f = computeForecast(series, series.at(-1).at);
    expect(f.status).toBe('ok');
    expect(f.uncertainty.lowBaseline).toBe(true);
    const all = syntheticSeries({ seed: 3, degrade: false });
    const full = computeForecast(all, all.at(-1).at);
    expect(full.uncertainty.spread).toBeLessThan(f.uncertainty.spread);
  });

  it('a single noisy dip in a healthy series does not reach the alarm level', () => {
    const series = syntheticSeries({ seed: 4, degrade: false });
    series[series.length - 3] = { ...series[series.length - 3], successRate: 0.9, p95LatencyMs: 1500 };
    const f = computeForecast(series, series.at(-1).at);
    expect(f.score).toBeLessThan(0.7);
  });

  it('is deterministic and does not mutate its input', () => {
    const series = syntheticSeries({ seed: 5, degrade: true });
    const copy = structuredClone(series);
    expect(computeForecast(series, series.at(-1).at)).toEqual(computeForecast(series, series.at(-1).at));
    expect(series).toEqual(copy);
  });

  it('weights can be overridden and scores stay in [0,1]', () => {
    const series = syntheticSeries({ seed: 6, degrade: true });
    const cfg = { ...createOutageForecastStore().config, weights: { bias: 10, errZ: 0, latZ: 0, trend: 0, breaches: 0 } };
    expect(computeForecast(series, series.at(-1).at, cfg).score).toBeGreaterThan(0.99);
    cfg.weights.bias = -50;
    expect(computeForecast(series, series.at(-1).at, cfg).score).toBeLessThan(0.01);
  });
});

describe('model evaluation on synthetic data', () => {
  const cases = [
    ...Array.from({ length: 30 }, (_, i) => ({ samples: syntheticSeries({ seed: 100 + i, degrade: true }), outcome: true })),
    ...Array.from({ length: 30 }, (_, i) => ({ samples: syntheticSeries({ seed: 500 + i, degrade: false }), outcome: false })),
  ];

  it('reports confusion counts, precision, recall, Brier score and a reliability table', () => {
    const ev = evaluateForecaster(cases);
    expect(ev.cases).toBe(60);
    expect(ev.tp + ev.fp + ev.fn + ev.tn).toBe(60);
    expect(ev.recall).toBeGreaterThanOrEqual(0.9);
    expect(ev.precision).toBeGreaterThanOrEqual(0.9);
    expect(ev.brier).toBeLessThan(0.15);
    expect(ev.reliability).toHaveLength(5);
    expect(ev.reliability.reduce((s, b) => s + b.n, 0)).toBe(60 - ev.insufficient);
  });

  it('early warning: the mid-ramp forecast of degrading series is already elevated or high', () => {
    let early = 0;
    for (let i = 0; i < 30; i += 1) {
      const s = syntheticSeries({ seed: 100 + i, degrade: true }).slice(0, 60 + 5);
      if (computeForecast(s, s.at(-1).at).score >= 0.4) early += 1;
    }
    expect(early).toBeGreaterThanOrEqual(27);
  });

  it('threshold trades precision for recall and handles empty classes', () => {
    const strict = evaluateForecaster(cases, { threshold: 0.99 });
    const loose = evaluateForecaster(cases, { threshold: 0.05 });
    expect(strict.recall).toBeLessThanOrEqual(loose.recall);
    expect(loose.fp).toBeGreaterThanOrEqual(strict.fp);
    const none = evaluateForecaster(cases.filter((c) => !c.outcome));
    expect(none.recall).toBeNull();
  });

  it('insufficient series are counted separately and count as no alarm', () => {
    const ev = evaluateForecaster([{ samples: syntheticSeries({ seed: 1, degrade: true }).slice(0, 5), outcome: true }]);
    expect(ev).toMatchObject({ insufficient: 1, fn: 1, tp: 0 });
    expect(ev.brier).toBeNull();
  });

  it('calibration is monotone, needs enough data, and maps scores', () => {
    const rnd = seededRandom(9);
    const pts = Array.from({ length: 500 }, () => {
      const score = rnd();
      return { score, outcome: rnd() < score * 0.8 };
    });
    const cal = fitCalibration(pts);
    expect(cal.ok).toBe(true);
    for (let i = 1; i < cal.table.length; i += 1) expect(cal.table[i]).toBeGreaterThanOrEqual(cal.table[i - 1]);
    expect(applyCalibration(cal, 0.99)).toBe(cal.table[4]);
    expect(applyCalibration(cal, -3)).toBe(cal.table[0]);
    expect(applyCalibration(null, 0.5)).toBeNull();
    expect(fitCalibration(pts.slice(0, 10)).error).toBe('insufficient_data');
    expect(fitCalibration(pts.filter((p) => p.score < 0.5).concat(pts.slice(0, 60).filter((p) => p.score >= 0.5).slice(0, 5))).error).toBe('insufficient_data_in_bin');
  });
});

describe('ingest and alerts', () => {
  it('only collectors ingest; bad ids, samples, order and future time are rejected', () => {
    const ctx = setup();
    const s = { at: START, successRate: 1, p95LatencyMs: 300 };
    expect(ctx.store.ingest(operator, 'svc_alpha', s).error).toBe('forbidden');
    expect(ctx.store.ingest(collector, 'Bad Id', s).error).toBe('invalid_service');
    expect(ctx.store.ingest(collector, 'svc_alpha', { ...s, successRate: 2 }).error).toBe('invalid_success_rate');
    expect(ctx.store.ingest(collector, 'svc_alpha', s).ok).toBe(true);
    expect(ctx.store.ingest(collector, 'svc_alpha', s).error).toBe('out_of_order');
    expect(ctx.store.ingest(collector, 'svc_alpha', { ...s, at: START + 61000 }).error).toBe('future_sample');
    expect(ctx.store.metrics()).toMatchObject({ samples: 1, rejectedSamples: 3 });
  });

  it('raises a warning on degradation and not on a healthy series', () => {
    const a = setup();
    feed(a, 'svc_ok', syntheticSeries({ seed: 7, degrade: false }));
    expect(a.store.metrics().warningsRaised).toBe(0);
    expect(a.store.statusOf('svc_ok').level).toBe('normal');
    const b = setup();
    feed(b, 'svc_sick', syntheticSeries({ seed: 7, degrade: true }));
    expect(b.store.metrics().warningsRaised).toBe(1);
    expect(b.store.statusOf('svc_sick').level).toBe('predicted_disruption');
  });

  it('hysteresis: the warning clears only after enough calm samples, and does not flap', () => {
    const ctx = setup({ exitHoldSamples: 3 });
    const sick = syntheticSeries({ seed: 8, degrade: true });
    feed(ctx, 'svc_x', sick);
    expect(ctx.store.metrics().warningsRaised).toBe(1);
    // Samples that recover fully. The window still contains bad values at first, so
    // the warning must not clear on the first calm sample, and no second warning starts.
    let at = sick.at(-1).at;
    const recover = [];
    for (let i = 0; i < 60; i += 1) { at += MIN; recover.push({ at, successRate: 0.995, p95LatencyMs: 400 }); }
    const results = feed(ctx, 'svc_x', recover);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(ctx.store.metrics()).toMatchObject({ warningsRaised: 1, warningsCleared: 1 });
    expect(ctx.store.statusOf('svc_x').level).not.toBe('predicted_disruption');
  });

  it('no data for a long time turns status to unknown, not normal', () => {
    const ctx = setup();
    feed(ctx, 'svc_x', syntheticSeries({ seed: 7, degrade: false }));
    ctx.advance(31 * MIN);
    expect(ctx.store.statusOf('svc_x')).toMatchObject({ level: 'unknown', reason: 'stale_data' });
    expect(ctx.store.statusOf('svc_never').level).toBe('unknown');
  });

  it('detail view is staff only and carries the weights note; acknowledge and outcomes need an operator', () => {
    const ctx = setup();
    feed(ctx, 'svc_sick', syntheticSeries({ seed: 7, degrade: true }));
    expect(ctx.store.getForecast(pub, 'svc_sick').error).toBe('forbidden');
    const d = ctx.store.getForecast(auditor, 'svc_sick');
    expect(d.forecast.features).toBeDefined();
    expect(d.weightsNote).toContain('not fitted');
    expect(ctx.store.acknowledge(editor, 'svc_sick', 'seen').error).toBe('forbidden');
    expect(ctx.store.acknowledge(operator, 'svc_ok', 'seen').error).toBe('no_active_warning');
    expect(ctx.store.acknowledge(operator, 'svc_sick', ' ').error).toBe('reason_required');
    expect(ctx.store.acknowledge(operator, 'svc_sick', 'looking into it').ok).toBe(true);
    expect(ctx.store.getForecast(operator, 'svc_sick').alert.acknowledged).toBe(true);
    expect(ctx.store.getForecast(operator, 'Bad Id').error).toBe('invalid_service');
  });

  it('live outcome feedback updates precision and recall', () => {
    const ctx = setup();
    feed(ctx, 'svc_a1', syntheticSeries({ seed: 7, degrade: true }));
    feed(ctx, 'svc_a2', syntheticSeries({ seed: 8, degrade: true }));
    const ids = ctx.store.getForecast(operator, 'svc_a1').alert.forecastId;
    const id2 = ctx.store.getForecast(operator, 'svc_a2').alert.forecastId;
    expect(ctx.store.recordOutcome(pub, ids, 'outage_occurred').error).toBe('forbidden');
    expect(ctx.store.recordOutcome(operator, 'fc_none', 'no_outage').error).toBe('not_found');
    expect(ctx.store.recordOutcome(operator, ids, 'maybe').error).toBe('invalid_outcome');
    expect(ctx.store.recordOutcome(operator, ids, 'outage_occurred').ok).toBe(true);
    expect(ctx.store.recordOutcome(operator, ids, 'no_outage').error).toBe('already_recorded');
    ctx.store.recordOutcome(operator, id2, 'no_outage');
    ctx.store.recordMiss(operator, 'svc_other');
    expect(ctx.store.recordMiss(operator, 'Bad Id').error).toBe('invalid_service');
    expect(ctx.store.liveStats()).toEqual({ precision: 0.5, recall: 0.5, labelled: 2, missed: 1 });
  });

  it('declaring an outage is a human act with a reason, and beats any prediction', () => {
    const ctx = setup();
    feed(ctx, 'svc_x', syntheticSeries({ seed: 7, degrade: false }));
    expect(ctx.store.declareOutage(editor, 'svc_x', 'database failure').error).toBe('forbidden');
    expect(ctx.store.declareOutage(operator, 'svc_x', 'x').error).toBe('reason_required');
    expect(ctx.store.declareOutage(operator, 'svc_x', 'database failure').ok).toBe(true);
    expect(ctx.store.declareOutage(operator, 'svc_x', 'database failure').error).toBe('already_declared');
    expect(ctx.store.statusOf('svc_x').level).toBe('confirmed_outage');
    expect(ctx.store.resolveOutage(operator, 'svc_x', '').error).toBe('reason_required');
    expect(ctx.store.resolveOutage(operator, 'svc_y', 'fixed it now').error).toBe('no_outage');
    expect(ctx.store.resolveOutage(operator, 'svc_x', 'restored at source').ok).toBe(true);
    expect(ctx.store.statusOf('svc_x').level).toBe('normal');
  });

  it('retention purge drops old samples only', () => {
    const ctx = setup({ sampleRetentionDays: 1 });
    feed(ctx, 'svc_x', syntheticSeries({ seed: 7, degrade: false }));
    expect(ctx.store.purgeOld(editor).error).toBe('forbidden');
    expect(ctx.store.purgeOld(operator).removed).toBe(0);
    ctx.advance(DAY + 80 * MIN);
    expect(ctx.store.purgeOld(operator).removed).toBeGreaterThan(0);
    expect(ctx.store.statusOf('svc_x').level).toBe('unknown');
  });

  it('caps retained samples per service', () => {
    const ctx = setup({ maxSamplesKept: 30 });
    feed(ctx, 'svc_x', syntheticSeries({ seed: 7, degrade: false }));
    expect(ctx.store.getForecast(operator, 'svc_x').forecast.uncertainty.samples).toBe(30);
  });
});

describe('fallback channels', () => {
  it('verified channels are labelled verified; unverified are hidden by default', () => {
    const ctx = setup();
    const draft = ctx.store.submitChannel(editor, 'svc_alpha', channel({ label: 'Draft desk' }));
    const v = verifiedChannel(ctx);
    const rec = ctx.store.recommend(pub, 'svc_alpha');
    expect(rec.advisory).toBe(true);
    expect(rec.channels).toHaveLength(1);
    expect(rec.channels[0]).toMatchObject({ id: v.id, verified: true });
    expect(rec.channels[0].note).toContain('Verified by the department');
    expect(JSON.stringify(rec)).not.toContain(draft.channelId);
    expect(rec.disclaimer).toContain('can be wrong');
  });

  it('with showUnverified on, unverified channels carry a clear not-verified label and rank last', () => {
    const ctx = setup({ showUnverified: true });
    ctx.store.submitChannel(editor, 'svc_alpha', channel({ label: 'Draft desk', supports: ['no_internet', 'assistive'] }));
    verifiedChannel(ctx);
    const { channels } = ctx.store.recommend(pub, 'svc_alpha', { needs: ['no_internet', 'assistive'] });
    expect(channels.map((c) => c.verified)).toEqual([true, false]);
    expect(channels[1].note).toContain('Not verified as official');
    expect(channels[1].verifiedAt).toBeNull();
  });

  it('verification needs a verifier who did not submit, evidence and a bounded expiry', () => {
    const ctx = setup();
    const c = ctx.store.submitChannel(editor, 'svc_alpha', channel());
    const selfVerifier = { id: 'editor-1', role: 'verifier' };
    expect(ctx.store.verifyChannel(editor, c.channelId, { evidenceRef: 'evidence_001' }).error).toBe('forbidden');
    expect(ctx.store.verifyChannel(selfVerifier, c.channelId, { evidenceRef: 'evidence_001' }).error).toBe('separation_of_duties');
    expect(ctx.store.verifyChannel(verifier, c.channelId, {}).error).toBe('evidence_required');
    expect(ctx.store.verifyChannel(verifier, c.channelId, { evidenceRef: 'evidence_001', ttlDays: 0 }).error).toBe('invalid_ttl');
    expect(ctx.store.verifyChannel(verifier, c.channelId, { evidenceRef: 'evidence_001', ttlDays: 181 }).error).toBe('invalid_ttl');
    expect(ctx.store.verifyChannel(verifier, c.channelId, { evidenceRef: 'evidence_001', ttlDays: 180 }).ok).toBe(true);
    expect(ctx.store.verifyChannel(verifier, 'ch_none', { evidenceRef: 'evidence_001' }).error).toBe('not_found');
  });

  it('verification expires at the boundary and the channel stops being called verified', () => {
    const ctx = setup();
    verifiedChannel(ctx, 'svc_alpha', channel(), { ttlDays: 10 });
    ctx.advance(10 * DAY - 1);
    expect(ctx.store.recommend(pub, 'svc_alpha').channels).toHaveLength(1);
    ctx.advance(1);
    const rec = ctx.store.recommend(pub, 'svc_alpha');
    expect(rec.channels).toHaveLength(0);
    expect(rec.guidance).toContain('No verified alternative');
  });

  it('editing a channel resets verification; revoking removes it', () => {
    const ctx = setup();
    const { id } = verifiedChannel(ctx);
    expect(ctx.store.updateChannel(verifier, id, { label: 'x' }).error).toBe('forbidden');
    expect(ctx.store.updateChannel(editor, id, { locator: { type: 'phone', value: '1' } }).error).toBe('invalid_locator');
    expect(ctx.store.updateChannel(editor, id, { label: 'Renamed desk' })).toEqual({ ok: true, status: 'unverified' });
    expect(ctx.store.recommend(pub, 'svc_alpha').channels).toHaveLength(0);
    ctx.store.verifyChannel(verifier, id, { evidenceRef: 'evidence_002' });
    expect(ctx.store.recommend(pub, 'svc_alpha').channels[0].label).toBe('Renamed desk');
    expect(ctx.store.revokeChannel(editor, id, 'wrong number').error).toBe('forbidden');
    expect(ctx.store.revokeChannel(verifier, id, 'no').error).toBe('reason_required');
    expect(ctx.store.revokeChannel(verifier, id, 'number is wrong').ok).toBe(true);
    expect(ctx.store.recommend(pub, 'svc_alpha').channels).toHaveLength(0);
    expect(ctx.store.updateChannel(editor, id, { label: 'again' }).error).toBe('not_found');
    expect(ctx.store.verifyChannel(verifier, id, { evidenceRef: 'evidence_003' }).error).toBe('not_found');
  });

  it('validates submissions', () => {
    const ctx = setup();
    expect(ctx.store.submitChannel(pub, 'svc_alpha', channel()).error).toBe('forbidden');
    expect(ctx.store.submitChannel(editor, 'Bad Id', channel()).error).toBe('invalid_service');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel({ kind: 'carrier_pigeon' })).error).toBe('invalid_channel');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel({ label: '<>' })).error).toBe('invalid_channel');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel({ supports: ['magic'] })).error).toBe('invalid_needs');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel({ regionId: 'Bad Region' })).error).toBe('invalid_region');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel({ locator: { type: 'url', value: 'http://x.invalid/' } })).error).toBe('invalid_locator');
    expect(ctx.store.submitChannel(editor, 'svc_alpha', null).error).toBe('invalid_channel');
  });

  it('limits channels per service', () => {
    const ctx = setup({ maxChannelsPerService: 2 });
    ctx.store.submitChannel(editor, 'svc_alpha', channel());
    ctx.store.submitChannel(editor, 'svc_alpha', channel());
    expect(ctx.store.submitChannel(editor, 'svc_alpha', channel()).error).toBe('too_many_channels');
    expect(ctx.store.submitChannel(editor, 'svc_beta', channel()).ok).toBe(true);
  });

  it('ranks by verification, then by how many stated needs are met, then by id; filters by region', () => {
    const ctx = setup();
    const a = verifiedChannel(ctx, 'svc_alpha', channel({ label: 'Phone', supports: ['no_internet'] }));
    const b = verifiedChannel(ctx, 'svc_alpha', channel({ kind: 'offline_office', label: 'Office', locator: { type: 'office_ref', value: 'office_central' }, supports: ['no_internet', 'assistive', 'in_person'] }));
    const c = verifiedChannel(ctx, 'svc_alpha', channel({ label: 'North office', regionId: 'region_north', supports: ['assistive'] }));
    const order = (opts) => ctx.store.recommend(pub, 'svc_alpha', opts).channels.map((x) => x.id);
    expect(order({ needs: ['no_internet', 'assistive'] })).toEqual([b.id, a.id]);
    const northFirst = order({ needs: ['assistive'], regionId: 'region_north' });
    expect(northFirst.slice(0, 2)).toEqual([b.id, c.id].sort());
    expect(northFirst[2]).toBe(a.id);
    expect(order({ needs: ['assistive'] })).toEqual([b.id, a.id].sort((x, y) => (x === b.id ? -1 : y === b.id ? 1 : 0)));
    expect(order({ needs: ['bogus', 5] })).toEqual([a.id, b.id].sort());
    expect(ctx.store.recommend(pub, 'svc_alpha', { needs: ['no_internet', 'assistive'] }).channels[1].unmetNeeds).toEqual(['assistive']);
    expect(ctx.store.recommend(pub, 'svc_alpha', { needs: 'nope', regionId: 5 }).ok).toBe(true);
  });

  it('with nothing verified, gives generic guidance and invents no contact', () => {
    const ctx = setup();
    const rec = ctx.store.recommend(pub, 'svc_unknown');
    expect(rec.channels).toEqual([]);
    expect(rec.guidance).toContain('published contact details');
    expect(rec.status.level).toBe('unknown');
    expect(rec.message).toContain('not have enough recent information');
  });

  it('wording separates prediction from confirmed outage and never says "down" for a prediction', () => {
    const ctx = setup();
    feed(ctx, 'svc_sick', syntheticSeries({ seed: 7, degrade: true }));
    const predicted = ctx.store.recommend(pub, 'svc_sick');
    expect(predicted.status.level).toBe('predicted_disruption');
    expect(predicted.message).toContain('prediction, not a confirmed outage');
    expect(predicted.message.toLowerCase()).not.toContain('is down');
    ctx.store.declareOutage(operator, 'svc_sick', 'confirmed by the platform team');
    expect(ctx.store.recommend(pub, 'svc_sick').message).toContain('confirmed a problem');
  });

  it('recommendation requests are denied for roles without access', () => {
    const ctx = setup();
    expect(ctx.store.recommend(collector, 'svc_alpha').error).toBe('forbidden');
    expect(ctx.store.recommend(undefined, 'svc_alpha').error).toBe('forbidden');
    expect(ctx.store.recommend(pub, '__proto__').error).toBe('invalid_service');
  });
});

describe('audit, privacy, determinism', () => {
  it('chain detects edit, reorder and truncation; export is auditor only', () => {
    const ctx = setup();
    feed(ctx, 'svc_sick', syntheticSeries({ seed: 7, degrade: true }));
    verifiedChannel(ctx);
    expect(ctx.store.exportAudit(operator).error).toBe('forbidden');
    const out = ctx.store.exportAudit(auditor);
    expect(out.chainOk).toBe(true);
    const log = out.events;
    const edited = structuredClone(log);
    edited[0].data = { forged: true };
    expect(verifyAuditChain(edited).ok).toBe(false);
    expect(verifyAuditChain([log[1], log[0], ...log.slice(2)]).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
    expect(ctx.store.verifyAudit().ok).toBe(true);
  });

  it('the audit holds no locators, labels or raw actor ids', () => {
    const ctx = setup();
    verifiedChannel(ctx, 'svc_alpha', channel({ label: 'Secret label desk' }));
    ctx.store.declareOutage(operator, 'svc_alpha', 'the private reason text');
    const text = JSON.stringify(ctx.store.exportAudit(auditor).events);
    for (const s of ['Secret label', '0000 000', 'private reason', 'editor-1', 'verifier-1', 'operator-1']) expect(text).not.toContain(s);
  });

  it('recommendation responses carry no request identity and are identical for equal state', () => {
    const ctx = setup();
    verifiedChannel(ctx);
    const a = ctx.store.recommend({ id: 'person-1', role: 'public' }, 'svc_alpha', { needs: ['no_internet'] });
    const b = ctx.store.recommend({ id: 'person-2', role: 'public' }, 'svc_alpha', { needs: ['no_internet'] });
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).not.toContain('person-');
  });

  it('same inputs give the same audit chain', () => {
    const run = () => {
      const ctx = setup();
      feed(ctx, 'svc_sick', syntheticSeries({ seed: 7, degrade: true }));
      verifiedChannel(ctx);
      return ctx.store.exportAudit(auditor).events;
    };
    expect(run()).toEqual(run());
  });

  it('observer errors do not break the store', () => {
    const store = createOutageForecastStore({ now: () => START, onEvent: () => { throw new Error('x'); } });
    expect(store.submitChannel(editor, 'svc_alpha', channel()).ok).toBe(true);
  });
});
