import { describe, it, expect } from 'vitest';
import {
  parseUtc, validateRecord, ingest, dedupeComplaints, mergeIntervals, unionMs, ranks, spearman, wilson, seededRandom,
  mergeConfig, analyze, evaluateAgainstBaseline, can, createAuditLog, verifyAuditChain, applyOverride, createCorrectionDesk,
  applyCorrections, draftNoticeForApproval, buildReport, exportCsv, describeForScreenReader, loadFeeds, DEFAULT_CONFIG, CorrelationError,
} from './tapUptimeWaterQualityCorrelationService';

// All fixtures are SYNTHETIC: invented ward and asset codes, seeded random data, no real people or places.
const ASOF = Date.parse('2026-12-08T12:00:00Z');
const H = 3600000;
const D = 86400000;
const at = (offsetMs) => new Date(ASOF + offsetMs).toISOString().replace('.000Z', 'Z');

let n = 0;
const nid = (p) => `${p}${++n}`;
const outage = (o) => ({ id: nid('o'), wardId: 'W1', assetId: 'A1', source: 'utility', ...o });
const complaint = (o) => ({ id: nid('c'), wardId: 'W1', category: 'turbidity', reporterKey: nid('reporter_'), ...o });
const reading = (o) => ({ id: nid('r'), wardId: 'W1', assetId: 'S1', parameter: 'turbidity', value: 9, unit: 'NTU', ...o });
const run = (raw, extra = {}) => {
  const ing = ingest(raw, { asOf: ASOF });
  return analyze({ records: ing.records, assets: [{ assetId: 'A1', wardId: 'W1' }, { assetId: 'A2', wardId: 'W1' }], asOf: ASOF, ...extra });
};
const ward = (a, id = 'W1') => a.wards.find((w) => w.wardId === id);

describe('parseUtc and config', () => {
  it('accepts strict UTC and rejects look-alikes and impossible dates', () => {
    expect(parseUtc('2026-12-08T12:00:00Z')).toBe(ASOF);
    expect(parseUtc('2026-12-08T12:00Z')).toBe(ASOF);
    for (const bad of ['2026-12-08', '2026-12-08T12:00:00+05:30', '2026-02-30T00:00:00Z', 'yesterday', 12345, null, undefined, '2026-12-08T12:00:00Z; drop']) {
      expect(parseUtc(bad)).toBeNull();
    }
  });
  it('rejects invalid configuration', () => {
    expect(() => mergeConfig({ windowDays: 1 })).toThrow(CorrelationError);
    expect(() => mergeConfig({ recentDays: 14 })).toThrow(/recentDays/);
    expect(() => mergeConfig({ minDistinctReporters: -1 })).toThrow(/non-negative/);
    expect(() => mergeConfig({ publicMinCell: 1 })).toThrow(/publicMinCell/);
    expect(() => mergeConfig({ lagHours: 'x' })).toThrow(/lagHours/);
  });
  it('freezes the default config and merges nested freshness overrides', () => {
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true);
    expect(mergeConfig({ freshnessHours: { readings: 1 } }).freshnessHours).toEqual({ outages: 48, complaints: 48, readings: 1 });
  });
});

describe('validation and ingestion', () => {
  it('accepts a clean record of each kind', () => {
    expect(validateRecord('outage', outage({ startedAt: at(-5 * H), endedAt: at(-3 * H) }), { asOf: ASOF }).ok).toBe(true);
    expect(validateRecord('complaint', complaint({ reportedAt: at(-H) }), { asOf: ASOF }).ok).toBe(true);
    expect(validateRecord('reading', reading({ observedAt: at(-H) }), { asOf: ASOF }).ok).toBe(true);
    expect(validateRecord('sample', { id: 's1', wardId: 'W1', collectedAt: at(-H), outcome: 'pass' }, { asOf: ASOF }).ok).toBe(true);
  });
  it('rejects personal-data and free-text fields as unknown fields', () => {
    for (const extra of [{ name: 'A B' }, { phone: '9999999999' }, { address: 'x' }, { note: 'water smells' }, { email: 'a@b.c' }]) {
      const v = validateRecord('complaint', { ...complaint({ reportedAt: at(-H) }), ...extra }, { asOf: ASOF });
      expect(v.ok).toBe(false);
      expect(v.codes).toContain('unknown_field');
    }
  });
  it('rejects bad enums, ids, units and physical ranges', () => {
    const base = complaint({ reportedAt: at(-H) });
    expect(validateRecord('complaint', { ...base, category: 'rumour' }).codes).toContain('bad_category');
    expect(validateRecord('complaint', { ...base, id: '<script>' }).codes).toContain('bad_id');
    expect(validateRecord('complaint', { ...base, reporterKey: 'short' }).codes).toContain('bad_reporterKey');
    expect(validateRecord('complaint', { ...base, wardId: 'W 1' }).codes).toContain('bad_ward');
    expect(validateRecord('reading', reading({ observedAt: at(-H), unit: 'mg/L' })).codes).toContain('bad_unit');
    expect(validateRecord('reading', reading({ observedAt: at(-H), value: 99999 })).codes).toContain('out_of_physical_range');
    expect(validateRecord('reading', reading({ observedAt: at(-H), value: NaN })).codes).toContain('bad_value');
    expect(validateRecord('reading', reading({ observedAt: at(-H), value: '9' })).codes).toContain('bad_value');
    expect(validateRecord('reading', reading({ observedAt: at(-H), parameter: 'lead' })).codes).toContain('bad_parameter');
    expect(validateRecord('reading', reading({ observedAt: at(-H), sensorStatus: 'great' })).codes).toContain('bad_sensorStatus');
    expect(validateRecord('outage', outage({ startedAt: at(-H), source: 'rumour' })).codes).toContain('bad_source');
    expect(validateRecord('sample', { id: 's', wardId: 'W1', collectedAt: at(-H), outcome: 'maybe' }).codes).toContain('bad_outcome');
    expect(validateRecord('bogus', {}).codes).toEqual(['unknown_kind']);
    expect(validateRecord('outage', null).codes).toEqual(['not_an_object']);
    expect(validateRecord('outage', [1]).codes).toEqual(['not_an_object']);
  });
  it('rejects end before start, future and expired records', () => {
    expect(validateRecord('outage', outage({ startedAt: at(-2 * H), endedAt: at(-3 * H) }), { asOf: ASOF }).codes).toContain('end_before_start');
    expect(validateRecord('complaint', complaint({ reportedAt: at(2 * H) }), { asOf: ASOF }).codes).toContain('in_the_future');
    expect(validateRecord('outage', outage({ startedAt: at(-H), endedAt: at(5 * H) }), { asOf: ASOF }).codes).toContain('in_the_future');
    expect(validateRecord('complaint', complaint({ reportedAt: at(-90 * D) }), { asOf: ASOF }).codes).toContain('outside_retention');
  });
  it('quarantines bad records with ids and codes only, and drops repeated ids', () => {
    const good = complaint({ reportedAt: at(-H) });
    const out = ingest({ complaints: [good, { ...good }, { id: 'bad1', wardId: 'W1', category: 'x', reportedAt: at(-H), reporterKey: 'abcdefgh', phone: '1' }, 'junk', null] }, { asOf: ASOF });
    expect(out.counts.complaints).toBe(1);
    expect(out.duplicates).toBe(1);
    expect(out.quarantined).toHaveLength(3);
    expect(JSON.stringify(out.quarantined)).not.toMatch(/phone/);
    expect(out.quarantined[0]).toEqual({ kind: 'complaint', id: 'bad1', codes: expect.arrayContaining(['unknown_field']) });
  });
  it('requires asOf and tolerates missing feeds', () => {
    expect(() => ingest({}, {})).toThrow(/asOf/);
    expect(ingest({}, { asOf: ASOF }).counts.complaints).toBe(0);
    expect(ingest({ complaints: 'nope' }, { asOf: ASOF }).counts.complaints).toBe(0);
  });
});

describe('uptime maths', () => {
  it('merges and clips intervals', () => {
    expect(mergeIntervals([[5, 8], [1, 3], [2, 4], [8, 9], [7, 7]])).toEqual([[1, 4], [5, 9]]);
    expect(unionMs([[0, 10], [5, 15]], 2, 12)).toBe(10);
    expect(unionMs([[0, 1]], 5, 9)).toBe(0);
  });
  it('computes asset and ward uptime, counting overlapping outages once', () => {
    const a = run({ outages: [
      outage({ startedAt: at(-48 * H), endedAt: at(-24 * H) }),
      outage({ startedAt: at(-36 * H), endedAt: at(-12 * H), source: 'citizen' }),
    ] });
    const w = ward(a);
    const windowH = 14 * 24;
    expect(w.uptime.perAsset.A1).toBeCloseTo(1 - 36 / windowH, 3);
    expect(w.uptime.perAsset.A2).toBe(1);
    expect(w.uptime.ratio).toBeCloseTo(1 - 18 / windowH, 3);
  });
  it('treats an open outage as lasting until asOf', () => {
    const a = run({ outages: [outage({ startedAt: at(-10 * H) })] });
    expect(ward(a).uptime.perAsset.A1).toBeCloseTo(1 - 10 / 336, 3);
  });
  it('reports unknown uptime, not 100 percent, without an inventory', () => {
    const ing = ingest({ complaints: [complaint({ reportedAt: at(-H) })] }, { asOf: ASOF });
    const a = analyze({ records: ing.records, assets: [], asOf: ASOF });
    expect(ward(a).uptime.ratio).toBeNull();
    expect(ward(a).correlation.reason).toBe('no_asset_inventory');
    expect(a.dataQuality.wardsWithoutAssetInventory).toEqual(['W1']);
  });
  it('counts outages on assets outside the inventory separately', () => {
    const a = run({ outages: [outage({ assetId: 'ZZ', startedAt: at(-5 * H), endedAt: at(-1 * H) })] });
    expect(ward(a).uptime.unknownAssetOutages).toBe(1);
    expect(ward(a).uptime.ratio).toBe(1);
  });
});

describe('deduplication and flooding', () => {
  it('counts one complaint per reporter, category and day', () => {
    const list = ingest({ complaints: Array.from({ length: 50 }, (_, i) => complaint({ reporterKey: 'same_reporter_1', reportedAt: at(-H - i * 1000) })) }, { asOf: ASOF }).records.complaints;
    expect(list).toHaveLength(50);
    expect(dedupeComplaints(list)).toHaveLength(1);
  });
  it('keeps different categories and different days from the same reporter', () => {
    const base = { reporterKey: 'same_reporter_2' };
    const list = ingest({ complaints: [
      complaint({ ...base, reportedAt: at(-H) }),
      complaint({ ...base, reportedAt: at(-H), category: 'colour' }),
      complaint({ ...base, reportedAt: at(-30 * H) }),
    ] }, { asOf: ASOF }).records.complaints;
    expect(dedupeComplaints(list)).toHaveLength(3);
  });
  it('does not let one flooding reporter fire a rule', () => {
    const a = run({
      outages: [outage({ startedAt: at(-30 * H), endedAt: at(-24 * H) })],
      complaints: Array.from({ length: 40 }, (_, i) => complaint({ reporterKey: 'flooder_key_1', reportedAt: at(-20 * H + i * 1000) })),
    });
    expect(ward(a).rules[0].fired).toBe(false);
    expect(ward(a).tier).toBe('no_signal');
  });
});

describe('rules', () => {
  const outageRaw = outage({ startedAt: at(-30 * H), endedAt: at(-24 * H) });
  const quality = (k, off = -20 * H) => Array.from({ length: k }, (_, i) => complaint({ reportedAt: at(off + i * H) }));

  it('R1 fires at exactly the threshold and not below', () => {
    expect(ward(run({ outages: [outageRaw], complaints: quality(3) })).rules[0].fired).toBe(true);
    expect(ward(run({ outages: [outageRaw], complaints: quality(2) })).rules[0].fired).toBe(false);
  });
  it('R1 ignores short outages and complaints outside the lag window', () => {
    const short = outage({ startedAt: at(-26 * H), endedAt: at(-25 * H) });
    expect(ward(run({ outages: [short], complaints: quality(5, -24 * H) })).rules[0].fired).toBe(false);
    const late = Array.from({ length: 5 }, (_, i) => complaint({ reportedAt: at(-2 * H - i * 1000) }));
    expect(ward(run({ outages: [outage({ startedAt: at(-120 * H), endedAt: at(-100 * H) })], complaints: late })).rules[0].fired).toBe(false);
    const before = Array.from({ length: 5 }, (_, i) => complaint({ reportedAt: at(-40 * H + i * 1000) }));
    expect(ward(run({ outages: [outageRaw], complaints: before })).rules[0].fired).toBe(false);
  });
  it('R1 respects a configured threshold', () => {
    const a = run({ outages: [outageRaw], complaints: quality(2) }, { config: { minDistinctReporters: 2 } });
    expect(ward(a).rules[0].fired).toBe(true);
  });
  it('R2 fires on enough fresh trusted out-of-limit readings and ignores faulty sensors', () => {
    const bad = Array.from({ length: 3 }, (_, i) => reading({ observedAt: at(-(i + 1) * H) }));
    expect(ward(run({ readings: bad })).rules[1].fired).toBe(true);
    const faulty = bad.map((r) => ({ ...r, id: nid('r'), sensorStatus: 'faulty' }));
    const w = ward(run({ readings: faulty }));
    expect(w.rules[1].fired).toBe(false);
    expect(w.rules[1].evaluable).toBe(false);
    expect(w.rules[1].evidence.excludedFaultyOrUncalibrated).toBe(3);
  });
  it('R2 ignores stale readings, in-limit readings and handles a low bound', () => {
    expect(ward(run({ readings: Array.from({ length: 3 }, (_, i) => reading({ observedAt: at(-30 * H - i * H) })) })).rules[1].fired).toBe(false);
    expect(ward(run({ readings: Array.from({ length: 3 }, (_, i) => reading({ observedAt: at(-(i + 1) * H), value: 5 })) })).rules[1].fired).toBe(false);
    const low = Array.from({ length: 3 }, (_, i) => reading({ parameter: 'residual_chlorine', unit: 'mg/L', value: 0.05, observedAt: at(-(i + 1) * H) }));
    expect(ward(run({ readings: low })).rules[1].fired).toBe(true);
  });
  it('R3 fires on a surge over the baseline and is not evaluated with a short baseline', () => {
    const surge = [
      ...Array.from({ length: 4 }, (_, i) => complaint({ reportedAt: at(-(5 + i) * D) })),
      ...Array.from({ length: 6 }, (_, i) => complaint({ reportedAt: at(-(i + 1) * H) })),
    ];
    const w = ward(run({ complaints: surge }));
    expect(w.rules[2].fired).toBe(true);
    expect(w.rules[2].evidence.baselinePerDay).toBeLessThan(1);
    expect(ward(run({ complaints: surge }, { config: { windowDays: 4, recentDays: 3 } })).rules[2].evaluable).toBe(false);
  });
  it('R3 does not fire for a steady complaint rate', () => {
    const steady = Array.from({ length: 13 }, (_, i) => complaint({ reportedAt: at(-(i + 1) * D + 2 * H) }));
    expect(ward(run({ complaints: steady })).rules[2].fired).toBe(false);
  });
  it('maps the number of fired rules to a tier and gives an explanation per rule', () => {
    const w1 = ward(run({ readings: Array.from({ length: 3 }, (_, i) => reading({ observedAt: at(-(i + 1) * H) })) }));
    expect(w1.tier).toBe('watch');
    const w2 = ward(run({ outages: [outageRaw], complaints: quality(3), readings: Array.from({ length: 3 }, (_, i) => reading({ observedAt: at(-(i + 1) * H) })) }));
    expect(w2.tier).toBe('sampling_recommended');
    expect(w2.advisory.recommendedAction).toBe('request_official_sampling');
    for (const r of w2.rules) expect(r.explanation.length).toBeGreaterThan(10);
  });
  it('is deterministic and independent of input order', () => {
    const raw = { outages: [outageRaw], complaints: quality(4), readings: [reading({ observedAt: at(-H) })] };
    const rev = { outages: [...raw.outages].reverse(), complaints: [...raw.complaints].reverse(), readings: [...raw.readings].reverse() };
    expect(JSON.stringify(run(raw))).toBe(JSON.stringify(run(raw)));
    expect(JSON.stringify(ward(run(rev)).rules)).toBe(JSON.stringify(ward(run(raw)).rules));
    expect(ward(run(rev)).tier).toBe(ward(run(raw)).tier);
  });
  it('filters by ward', () => {
    const a = run({ complaints: [complaint({ reportedAt: at(-H) }), complaint({ wardId: 'W2', reportedAt: at(-H) })] }, { wardFilter: 'W2' });
    expect(a.wards.map((w) => w.wardId)).toEqual(['W2']);
  });
  it('needs records', () => {
    expect(() => analyze({ asOf: ASOF })).toThrow(/records/);
    expect(() => analyze({ records: {} })).toThrow(/asOf/);
  });
});

describe('correlation and confidence', () => {
  it('ranks ties as averages and rejects short or constant series', () => {
    expect(ranks([10, 20, 20, 30])).toEqual([1, 2.5, 2.5, 4]);
    expect(spearman([1, 2, 3], [1, 2, 3]).reason).toBe('too_few_days');
    expect(spearman([1, 1, 1, 1, 1, 1], [1, 2, 3, 4, 5, 6]).reason).toBe('constant_series');
    expect(() => spearman([1], [1, 2])).toThrow(CorrelationError);
  });
  it('finds a strong rank correlation with an interval around it', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const ys = [2, 1, 4, 3, 6, 5, 8, 7, 10, 9];
    const r = spearman(xs, ys);
    expect(r.rho).toBeGreaterThan(0.9);
    expect(r.ci[0]).toBeLessThan(r.rho);
    expect(r.ci[1]).toBeGreaterThanOrEqual(r.rho);
    expect(spearman(xs, [...xs].reverse()).rho).toBe(-1);
  });
  it('reports a wide interval for small samples', () => {
    const a = spearman([1, 2, 3, 4, 5, 6], [2, 1, 4, 3, 6, 5]);
    const b = spearman(Array.from({ length: 60 }, (_, i) => i), Array.from({ length: 60 }, (_, i) => (i % 2 ? i - 1 : i + 1)));
    expect(a.ci[1] - a.ci[0]).toBeGreaterThan(b.ci[1] - b.ci[0]);
  });
  it('correlates daily outage hours with next-day complaints', () => {
    const outs = [];
    const coms = [];
    for (let d = 1; d <= 12; d += 1) {
      const hours = d % 3 === 0 ? 10 : 0;
      if (hours) outs.push(outage({ startedAt: at(-d * D), endedAt: at(-d * D + hours * H) }));
      for (let k = 0; k < (d % 3 === 0 ? 0 : 1); k += 1) coms.push(complaint({ reportedAt: at(-d * D + 30 * H) }));
      if (d % 3 === 0) for (let k = 0; k < 3; k += 1) coms.push(complaint({ reportedAt: at(-d * D + 30 * H) }));
    }
    const w = ward(run({ outages: outs, complaints: coms }));
    expect(w.correlation.n).toBe(13);
    expect(w.correlation.rho).not.toBeNull();
    expect(w.correlation.note).toMatch(/not causation/);
  });
  it('lowers confidence when sources are stale or missing and keeps the score in range', () => {
    const fresh = ward(run({ outages: [outage({ startedAt: at(-30 * H), endedAt: at(-24 * H) })], complaints: Array.from({ length: 5 }, (_, i) => complaint({ reportedAt: at(-20 * H + i * H) })), readings: Array.from({ length: 4 }, (_, i) => reading({ observedAt: at(-(i + 1) * H) })) }));
    const stale = ward(run({ outages: [outage({ startedAt: at(-300 * H), endedAt: at(-290 * H) })], complaints: Array.from({ length: 5 }, (_, i) => complaint({ reportedAt: at(-200 * H + i * H) })) }));
    expect(fresh.confidence.score).toBeGreaterThan(stale.confidence.score);
    for (const w of [fresh, stale]) {
      expect(w.confidence.low).toBeGreaterThanOrEqual(0);
      expect(w.confidence.high).toBeLessThanOrEqual(1);
      expect(w.confidence.low).toBeLessThanOrEqual(w.confidence.score);
    }
    expect(stale.freshness.complaints.state).toBe('stale');
    expect(fresh.freshness.readings.state).toBe('fresh');
    expect(ward(run({ readings: [] , complaints: [complaint({ reportedAt: at(-H) })] })).freshness.readings.state).toBe('missing');
  });
});

describe('official samples and advisory limits', () => {
  it('never issues a notice or automatic action, even at the highest tier', () => {
    const w = ward(run({ outages: [outage({ startedAt: at(-30 * H), endedAt: at(-24 * H) })], complaints: Array.from({ length: 6 }, (_, i) => complaint({ reportedAt: at(-20 * H + i * H) })), readings: Array.from({ length: 4 }, (_, i) => reading({ observedAt: at(-(i + 1) * H) })) }));
    expect(w.advisory).toMatchObject({ advisoryOnly: true, automaticActions: [], safetyNoticeIssued: false, noticeDraftEligible: false });
  });
  it('allows a notice draft only after an official failed sample and a supervisor', () => {
    const audit = createAuditLog();
    const sample = { id: 's1', wardId: 'W1', collectedAt: at(-5 * H), outcome: 'fail' };
    const w = ward(run({ samples: [sample] }));
    expect(w.official).toMatchObject({ latestOutcome: 'fail', failedInWindow: true });
    expect(w.advisory.noticeDraftEligible).toBe(true);
    expect(() => draftNoticeForApproval(w, { actorId: 'u1', role: 'analyst' }, audit)).toThrow(/may not/);
    const d = draftNoticeForApproval(w, { actorId: 'u1', role: 'supervisor' }, audit);
    expect(d).toMatchObject({ status: 'draft_pending_human_approval', published: false, basis: 'official_sample' });
    const noSample = ward(run({ complaints: [complaint({ reportedAt: at(-H) })] }));
    expect(() => draftNoticeForApproval(noSample, { actorId: 'u1', role: 'supervisor' }, audit)).toThrow(/correlation alone/);
  });
  it('does not treat a pending sample as a result', () => {
    const w = ward(run({ samples: [{ id: 's1', wardId: 'W1', collectedAt: at(-5 * H), outcome: 'pending' }] }));
    expect(w.official.failedInWindow).toBe(false);
  });
});

describe('evaluation against a baseline', () => {
  it('computes metrics with Wilson intervals', () => {
    expect(wilson(8, 10)[0]).toBeLessThan(0.8);
    expect(wilson(8, 10)[1]).toBeGreaterThan(0.8);
    expect(wilson(0, 0)).toBeNull();
    expect(wilson(5, 3)).toBeNull();
  });
  it('rewards the rule layer on a synthetic set where complaints alone mislead', () => {
    const rnd = seededRandom(11);
    const samples = [];
    for (let i = 0; i < 200; i += 1) {
      const truth = rnd() < 0.3;
      const noisyComplaints = Math.floor(rnd() * 6) + (truth ? 1 : 0);
      const ruleSees = rnd() < (truth ? 0.9 : 0.08);
      samples.push({ truth, tier: ruleSees ? 'sampling_recommended' : 'no_signal', complaints: noisyComplaints });
    }
    const r = evaluateAgainstBaseline(samples);
    expect(r.n).toBe(200);
    expect(r.model.f1).toBeGreaterThan(r.baseline.f1);
    expect(r.verdict).toBe('rules_better');
    expect(r.f1Difference.ci95[0]).toBeGreaterThan(0);
    expect(r.model.precisionCi[0]).toBeLessThanOrEqual(r.model.precision);
    expect(r.caveat).toMatch(/synthetic/i);
  });
  it('is reproducible for a seed and says inconclusive or too few when the evidence is thin', () => {
    const rnd = seededRandom(3);
    const same = Array.from({ length: 60 }, () => { const truth = rnd() < 0.5; const p = rnd() < 0.5; return { truth, tier: p ? 'sampling_recommended' : 'no_signal', complaints: p ? 4 : 0 }; });
    expect(JSON.stringify(evaluateAgainstBaseline(same))).toBe(JSON.stringify(evaluateAgainstBaseline(same)));
    expect(evaluateAgainstBaseline(same).verdict).toBe('inconclusive');
    expect(evaluateAgainstBaseline(same.slice(0, 10)).verdict).toBe('too_few_samples');
    expect(() => evaluateAgainstBaseline([])).toThrow(CorrelationError);
  });
  it('handles a model with no positives without dividing by zero', () => {
    const r = evaluateAgainstBaseline(Array.from({ length: 40 }, (_, i) => ({ truth: i % 2 === 0, tier: 'no_signal', complaints: 0 })));
    expect(r.model.precision).toBeNull();
    expect(r.model.f1).toBeNull();
  });
});

describe('roles, audit, overrides and corrections', () => {
  it('limits actions by role', () => {
    expect(can('public', 'view_public_report')).toBe(true);
    expect(can('public', 'view_ward_detail')).toBe(false);
    expect(can('analyst', 'apply_override')).toBe(false);
    expect(can('supervisor', 'apply_override')).toBe(true);
    expect(can('auditor', 'view_audit')).toBe(true);
    expect(can('hacker', 'view_audit')).toBe(false);
    expect(can('toString', 'view_audit')).toBe(false);
    expect(can('__proto__', 'x')).toBe(false);
  });
  it('chains audit entries, pseudonymises actors and detects tampering', () => {
    const audit = createAuditLog({ now: () => '2026-12-08T12:00:00Z', salt: 'test-salt' });
    audit.append({ action: 'run_analysis', role: 'analyst', actorId: 'alice.example', subject: 'W1', codes: ['weekly'] });
    audit.append({ action: 'report_exported', role: 'analyst', actorId: 'alice.example', subject: 'public' });
    const list = audit.entries();
    expect(JSON.stringify(list)).not.toContain('alice');
    expect(list[0].actor).toBe(list[1].actor);
    expect(audit.verify()).toEqual({ ok: true, brokenAt: null });
    const tampered = list.map((e) => ({ ...e }));
    tampered[0].subject = 'W9';
    expect(verifyAuditChain(tampered)).toEqual({ ok: false, brokenAt: 1 });
    expect(verifyAuditChain([list[1]]).ok).toBe(false);
    expect(() => audit.append({ action: 'Bad Action', role: 'x', actorId: 'x' })).toThrow(/action/);
    expect(() => audit.append({ action: 'ok', role: 'x', actorId: 'x', codes: ['has space'] })).toThrow(/reason/);
  });
  it('lets a supervisor override a tier while keeping the computed tier visible', () => {
    const audit = createAuditLog();
    expect(() => applyOverride({ wardId: 'W1', action: 'dismiss', reasonCode: 'lab_clear', actorId: 'u', role: 'analyst' }, audit)).toThrow(/may not/);
    expect(() => applyOverride({ wardId: 'W1', action: 'delete', reasonCode: 'x', actorId: 'u', role: 'supervisor' }, audit)).toThrow(/override action/);
    expect(() => applyOverride({ wardId: 'W1', action: 'dismiss', reasonCode: '', actorId: 'u', role: 'supervisor' }, audit)).toThrow(/reason/);
    const ov = applyOverride({ wardId: 'W1', action: 'escalate', reasonCode: 'field_report', actorId: 'sup1', role: 'supervisor' }, audit);
    const w = ward(run({ complaints: [complaint({ reportedAt: at(-H) })] }, { overrides: [ov] }));
    expect(w.computedTier).toBe('no_signal');
    expect(w.tier).toBe('sampling_recommended');
    expect(w.manualOverride).toMatchObject({ action: 'escalate', reasonCode: 'field_report' });
    expect(audit.entries().at(-1).action).toBe('override_escalate');
  });
  it('requires a second person to resolve a correction and keeps the original data', () => {
    const audit = createAuditLog();
    const desk = createCorrectionDesk(audit);
    const c = complaint({ reportedAt: at(-H) });
    const records = ingest({ complaints: [c] }, { asOf: ASOF }).records;
    expect(() => desk.open({ kind: 'complaint', recordId: c.id, field: 'category', value: 'x', reasonCode: 'typo', actorId: 'w1', role: 'ward_officer' })).toThrow(/cannot be corrected/);
    expect(() => desk.open({ kind: 'complaint', recordId: c.id, field: 'void', reasonCode: 'dup', actorId: 'p', role: 'public' })).toThrow(/may not/);
    const item = desk.open({ kind: 'complaint', recordId: c.id, field: 'void', reasonCode: 'duplicate', actorId: 'w1', role: 'ward_officer' });
    expect(() => desk.resolve(item.id, { decision: 'accepted', reasonCode: 'ok', actorId: 'w1', role: 'supervisor' })).toThrow(/own correction/);
    expect(() => desk.resolve(item.id, { decision: 'accepted', reasonCode: 'ok', actorId: 's1', role: 'ward_officer' })).toThrow(/may not/);
    desk.resolve(item.id, { decision: 'accepted', reasonCode: 'verified', actorId: 's1', role: 'supervisor' });
    expect(() => desk.resolve(item.id, { decision: 'rejected', reasonCode: 'x', actorId: 's2', role: 'supervisor' })).toThrow(/already/);
    expect(() => desk.resolve('corr-99', { decision: 'accepted', reasonCode: 'x', actorId: 's2', role: 'supervisor' })).toThrow(/unknown/);
    expect(applyCorrections(records, desk.list()).complaints).toHaveLength(0);
    expect(records.complaints).toHaveLength(1);
    expect(audit.verify().ok).toBe(true);
  });
  it('patches an outage end and a sensor status only when accepted', () => {
    const audit = createAuditLog();
    const desk = createCorrectionDesk(audit);
    const o = outage({ startedAt: at(-30 * H) });
    const r = reading({ observedAt: at(-H) });
    const records = ingest({ outages: [o], readings: [r] }, { asOf: ASOF }).records;
    const a = desk.open({ kind: 'outage', recordId: o.id, field: 'endedAt', value: at(-20 * H), reasonCode: 'restored', actorId: 'w1', role: 'ward_officer' });
    const b = desk.open({ kind: 'reading', recordId: r.id, field: 'sensorStatus', value: 'faulty', reasonCode: 'drift', actorId: 'w1', role: 'ward_officer' });
    expect(() => desk.open({ kind: 'outage', recordId: o.id, field: 'endedAt', value: 'soon', reasonCode: 'x', actorId: 'w1', role: 'ward_officer' })).toThrow(/endedAt/);
    expect(() => desk.open({ kind: 'reading', recordId: r.id, field: 'sensorStatus', value: 'great', reasonCode: 'x', actorId: 'w1', role: 'ward_officer' })).toThrow(/sensorStatus/);
    desk.resolve(a.id, { decision: 'accepted', reasonCode: 'ok', actorId: 's1', role: 'supervisor' });
    desk.resolve(b.id, { decision: 'rejected', reasonCode: 'ok', actorId: 's1', role: 'supervisor' });
    const fixed = applyCorrections(records, desk.list());
    expect(fixed.outages[0].endedAtMs).toBe(ASOF - 20 * H);
    expect(fixed.readings[0].sensorStatus).toBe('ok');
    expect(records.outages[0].endedAtMs).toBeUndefined();
  });
});

describe('reports, export and accessibility', () => {
  const analysis = () => run({
    outages: [outage({ startedAt: at(-30 * H), endedAt: at(-24 * H) })],
    complaints: [...Array.from({ length: 3 }, () => complaint({ reportedAt: at(-20 * H) })), ...Array.from({ length: 6 }, () => complaint({ wardId: 'W2', reportedAt: at(-2 * H) }))],
    samples: [{ id: 's1', wardId: 'W2', collectedAt: at(-3 * H), outcome: 'fail' }],
  });
  it('gives the public view no ids, tiers or small counts', () => {
    const rep = buildReport(analysis(), { audience: 'public', role: 'public' });
    const text = JSON.stringify(rep);
    expect(rep.rows.find((r) => r.wardId === 'W1').complaintsInWindow).toBe('fewer than 5');
    expect(rep.rows.find((r) => r.wardId === 'W2').complaintsInWindow).toBe('6');
    expect(text).not.toMatch(/reporter|tier|sampling_recommended|"id"|c\d+/);
    expect(rep.rows.find((r) => r.wardId === 'W2').officialSample).toBe('result under official review');
    expect(rep.notice).toMatch(/not a safety notice/);
    expect(rep.limitations.length).toBeGreaterThan(2);
  });
  it('gives officers detail only with the right role and supports a ward filter', () => {
    expect(() => buildReport(analysis(), { audience: 'officer', role: 'public' })).toThrow(/may not/);
    expect(() => buildReport(analysis(), { audience: 'public', role: 'nobody' })).toThrow(/may not/);
    const rep = buildReport(analysis(), { audience: 'officer', role: 'ward_officer', wardFilter: 'W1' });
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]).toMatchObject({ wardId: 'W1', tier: expect.any(String), overridden: false });
  });
  it('exports CSV only for permitted roles, escapes formulas and quotes, and audits it', () => {
    const audit = createAuditLog();
    const rep = buildReport(analysis(), { audience: 'officer', role: 'analyst' });
    expect(() => exportCsv(rep, { role: 'ward_officer' })).toThrow(/may not/);
    const csv = exportCsv(rep, { role: 'analyst' }, audit, 'a1');
    expect(csv.split('\n')[0]).toContain('wardId');
    expect(audit.entries()).toHaveLength(1);
    const evil = { audience: 'public', rows: [{ wardId: '=HYPERLINK("x")', note: 'a,b', n: '+1', m: 'say "hi"' }] };
    const out = exportCsv(evil, { role: 'supervisor' });
    expect(out).toContain("'=HYPERLINK");
    expect(out).toContain('"a,b"');
    expect(out).toContain('"say ""hi"""');
    expect(out).toContain("'+1");
    expect(exportCsv({ rows: [] }, { role: 'analyst' })).toBe('');
  });
  it('describes every row in words without relying on colour', () => {
    const pub = describeForScreenReader(buildReport(analysis(), { audience: 'public', role: 'public' }));
    expect(pub.lang).toBe('en');
    expect(pub.caption).toMatch(/not a safety notice/);
    expect(pub.lines.every((l) => /^Ward \w+: /.test(l))).toBe(true);
    const off = describeForScreenReader(buildReport(analysis(), { audience: 'officer', role: 'analyst' }));
    expect(off.lines[0]).toMatch(/confidence/);
  });
});

describe('feed failure handling', () => {
  it('uses live data when feeds work', async () => {
    const r = await loadFeeds({ outages: async () => [1], complaints: () => [2] });
    expect(r.data).toEqual({ outages: [1], complaints: [2] });
    expect(r.degraded).toBe(false);
  });
  it('falls back to a snapshot on error, timeout or a malformed answer, and isolates failures', async () => {
    const snapshots = { outages: { savedAt: ASOF - 5 * H, data: ['old'] }, readings: { savedAt: ASOF - H, data: ['oldr'] } };
    const r = await loadFeeds({
      outages: async () => { throw new Error('down'); },
      readings: () => new Promise(() => {}),
      complaints: async () => 'not an array',
      samples: async () => ['ok'],
    }, { timeoutMs: 20, snapshots, now: () => ASOF });
    expect(r.status.outages).toEqual({ state: 'stale_fallback', ageHours: 5, error: 'feed_error' });
    expect(r.status.readings).toMatchObject({ state: 'stale_fallback', error: 'timeout' });
    expect(r.status.complaints).toMatchObject({ state: 'unavailable', error: 'bad_feed' });
    expect(r.status.samples.state).toBe('live');
    expect(r.data).toMatchObject({ outages: ['old'], complaints: [], samples: ['ok'] });
    expect(r.degraded).toBe(true);
  });
});

describe('abuse and privacy', () => {
  it('survives hostile strings without executing or leaking them', () => {
    const hostile = ['<img src=x onerror=alert(1)>', '"; DROP TABLE', '__proto__', '../../etc/passwd', '\u0000'];
    const raw = { complaints: hostile.map((h) => ({ id: h, wardId: h, category: h, reportedAt: h, reporterKey: h })) };
    const out = ingest(raw, { asOf: ASOF });
    expect(out.counts.complaints).toBe(0);
    expect(out.quarantined.every((q) => q.id === null || /^[A-Za-z0-9_-]+$/.test(q.id))).toBe(true);
    expect(JSON.stringify(out.quarantined)).not.toContain('onerror');
    expect({}.polluted).toBeUndefined();
  });
  it('keeps personal fields out of every analysis output', () => {
    const a = run({ complaints: [complaint({ reportedAt: at(-H), reporterKey: 'opaque_key_abc' })] });
    expect(JSON.stringify(a)).not.toContain('opaque_key_abc');
  });
  it('handles an empty world', () => {
    const a = analyze({ records: ingest({}, { asOf: ASOF }).records, assets: [], asOf: ASOF });
    expect(a.wards).toEqual([]);
    expect(a.dataQuality.emptyInputs).toEqual(['outages', 'complaints', 'readings', 'samples']);
  });
  it('stays fast on a large synthetic ward set', () => {
    const rnd = seededRandom(5);
    const complaints = Array.from({ length: 3000 }, (_, i) => complaint({ wardId: `W${i % 40}`, reportedAt: at(-Math.floor(rnd() * 13 * D) - H) }));
    const outages = Array.from({ length: 400 }, (_, i) => outage({ wardId: `W${i % 40}`, assetId: `A${i % 40}`, startedAt: at(-Math.floor(rnd() * 12 * D) - 12 * H), endedAt: at(-Math.floor(rnd() * 11 * D) - H) })).filter((o) => o.endedAt > o.startedAt);
    const ing = ingest({ complaints, outages }, { asOf: ASOF });
    const t0 = Date.now();
    const a = analyze({ records: ing.records, assets: Array.from({ length: 40 }, (_, i) => ({ assetId: `A${i}`, wardId: `W${i}` })), asOf: ASOF });
    expect(a.wards).toHaveLength(40);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
