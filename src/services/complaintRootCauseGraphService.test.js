import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  DEFAULT_CONFIG,
  RULE_VERSION,
  RootCauseGraphError,
  createRootCauseGraph,
  evaluateAgainstBaseline,
  nameSimilarity,
  normalizeName,
  validateConfig,
  verifyAuditChain,
  wilsonInterval,
} from './complaintRootCauseGraphService';

// All fixtures below are synthetic. Ids, wards, assets and contractors are invented.
const NOW = Date.parse('2026-12-08T00:00:00Z');
const day = (n) => new Date(NOW - n * 86400000).toISOString();

const analyst = { id: 'an-1', role: 'analyst' };
const reviewer = { id: 'rv-1', role: 'reviewer' };
const reviewer2 = { id: 'rv-2', role: 'reviewer' };
const admin = { id: 'ad-1', role: 'admin' };
const officerW1 = { id: 'of-1', role: 'ward_officer', wards: ['W1'] };
const publicUser = { id: 'pub-1', role: 'public' };

let seq = 0;
function c(over = {}) {
  seq += 1;
  return {
    id: `C${seq}`,
    ward: 'W1',
    category: 'drainage',
    departmentId: 'DEPT-DRAIN',
    reportedAt: day(5),
    ...over,
  };
}

function newGraph(config = {}) {
  return createRootCauseGraph({ config, now: () => NOW });
}

function seedPump(graph) {
  // One asset hit by 4 complaints across 2 departments, mostly one contractor.
  const rows = [
    c({ asset: { id: 'A-PUMP1', label: 'Pump House 1' }, contractor: { id: 'K-1', label: 'Alpha Works Pvt Ltd' }, reportedAt: day(3) }),
    c({ asset: { id: 'A-PUMP1' }, contractor: { id: 'K-1' }, departmentId: 'DEPT-ROADS', reportedAt: day(10) }),
    c({ asset: { id: 'A-PUMP1' }, contractor: { id: 'K-1' }, reportedAt: day(20) }),
    c({ asset: { id: 'A-PUMP1' }, contractor: { id: 'K-2', label: 'Beta Civil' }, reportedAt: day(30) }),
  ];
  graph.ingest(analyst, rows, { sourceSystem: 'sys-a', fetchedAt: day(1) });
  return rows;
}

describe('configuration', () => {
  it('uses defaults and rejects bad values', () => {
    expect(validateConfig().recurrenceWindowDays).toBe(DEFAULT_CONFIG.recurrenceWindowDays);
    expect(() => validateConfig({ weights: { recurrence: 0.9 } })).toThrow(RootCauseGraphError);
    expect(() => validateConfig({ minRecurrence: 0 })).toThrow(/minRecurrence/);
    expect(() => validateConfig({ contractorShareThreshold: 1.5 })).toThrow();
    expect(() => validateConfig({ freshness: { freshDays: 10, staleDays: 5 } })).toThrow();
    expect(() => validateConfig({ weights: { recurrence: -0.1, crossDepartment: 0.6, contractor: 0.3, persistence: 0.2 } })).toThrow();
    expect(() => validateConfig('x')).toThrow();
  });
  it('accepts custom weights that sum to one', () => {
    const cfg = validateConfig({ weights: { recurrence: 0.7, crossDepartment: 0.1, contractor: 0.1, persistence: 0.1 } });
    expect(cfg.weights.recurrence).toBe(0.7);
  });
});

describe('name normalisation and similarity', () => {
  it('expands abbreviations and drops legal noise', () => {
    expect(normalizeName('Main St. Drain #12')).toBe('main street drain 12');
    expect(normalizeName('Alpha Works Pvt. Ltd.')).toBe('alpha works');
    expect(normalizeName(42)).toBe('');
    expect(normalizeName('  ')).toBe('');
  });
  it('scores identical, near and unrelated names', () => {
    expect(nameSimilarity('Main St Drain 12', 'Main Street Drain 12').score).toBe(1);
    expect(nameSimilarity('Lakeview Drain Pump House', 'Lakeview Drain Pumphouse').score).toBeGreaterThan(0.6);
    expect(nameSimilarity('Pump House 1', 'School Gate Lamp').score).toBeLessThan(0.4);
    expect(nameSimilarity('', 'x').score).toBe(0);
  });
});

describe('wilson interval', () => {
  it('is bounded and narrows with more data', () => {
    const small = wilsonInterval(3, 10);
    const large = wilsonInterval(30, 100);
    expect(small.low).toBeGreaterThanOrEqual(0);
    expect(small.high).toBeLessThanOrEqual(1);
    expect(large.high - large.low).toBeLessThan(small.high - small.low);
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1, n: 0 });
    expect(wilsonInterval(5, 4).high).toBe(1);
  });
});

describe('ingestion', () => {
  it('accepts minimised records and reports rejects with codes', () => {
    const g = newGraph();
    const res = g.ingest(
      analyst,
      [
        c(),
        c({ phone: '9999999999' }),
        c({ complainantName: 'x' }),
        c({ notes: 'free text' }),
        c({ ward: 'bad ward!' }),
        c({ category: 'nope' }),
        c({ reportedAt: 'yesterday' }),
        c({ reportedAt: new Date(NOW + 5 * 86400000).toISOString() }),
        c({ asset: { id: 'bad id with spaces' } }),
        c({ asset: { label: 'x', extra: 1 } }),
        null,
      ],
      { sourceSystem: 'sys-a' },
    );
    expect(res.accepted).toBe(1);
    expect(res.rejected.map((r) => r.reason)).toEqual([
      'personal_field_rejected',
      'personal_field_rejected',
      'unknown_field',
      'bad_ward',
      'bad_category',
      'bad_date',
      'future_date',
      'bad_asset',
      'bad_asset',
      'not_an_object',
    ]);
  });
  it('is idempotent for identical re-sends and rejects conflicting duplicates', () => {
    const g = newGraph();
    const row = c();
    g.ingest(analyst, [row], { sourceSystem: 's' });
    expect(g.ingest(analyst, [row], { sourceSystem: 's' }).duplicates).toBe(1);
    const res = g.ingest(analyst, [{ ...row, category: 'road_damage' }], { sourceSystem: 's' });
    expect(res.rejected[0].reason).toBe('conflicting_duplicate');
    expect(g.stats().complaints).toBe(1);
  });
  it('requires permission, a source and valid input', () => {
    const g = newGraph();
    expect(() => g.ingest(publicUser, [c()], { sourceSystem: 's' })).toThrow(/forbidden|cannot/);
    expect(() => g.ingest(analyst, 'x', { sourceSystem: 's' })).toThrow();
    expect(() => g.ingest(analyst, [], {})).toThrow(/sourceSystem/);
    expect(() => g.ingest(analyst, [], { sourceSystem: 's', fetchedAt: 'zzz' })).toThrow(/fetchedAt/);
    expect(() => g.ingest(null, [], { sourceSystem: 's' })).toThrow();
  });
  it('enforces capacity limits', () => {
    const g = newGraph({ maxComplaints: 2 });
    const res = g.ingest(analyst, [c(), c(), c()], { sourceSystem: 's' });
    expect(res.accepted).toBe(2);
    expect(res.rejected[0].reason).toBe('capacity');
    const g2 = newGraph({ maxEntities: 1 });
    const r2 = g2.ingest(analyst, [c({ asset: { id: 'A1' } }), c({ asset: { id: 'A2' } })], { sourceSystem: 's' });
    expect(r2.accepted).toBe(1);
    expect(r2.rejected[0].reason).toBe('capacity');
  });
  it('never stores personal fields', () => {
    const g = newGraph();
    g.ingest(analyst, [c({ phone: '1' })], { sourceSystem: 's' });
    expect(g.stats().complaints).toBe(0);
  });
});

describe('rules and explanation', () => {
  it('flags a recurring cross-department asset with reasons and an interval', () => {
    const g = newGraph();
    seedPump(g);
    const out = g.analyze(analyst, { ward: 'W1' });
    expect(out.candidates).toHaveLength(1);
    const cand = out.candidates[0];
    expect(cand.firedRules).toEqual(['recurrence', 'cross_department', 'contractor_concentration']);
    expect(cand.complaintCount).toBe(4);
    expect(cand.departmentCount).toBe(2);
    expect(cand.reasons.join(' ')).toMatch(/4 complaints in 90 days/);
    expect(cand.shareOfWardComplaints.value).toBe(1);
    expect(cand.shareOfWardComplaints.interval.low).toBeLessThan(1);
    expect(cand.advisory).toBe(true);
    expect(cand.recommendedAction).toBe('human_review');
    expect(cand.ruleVersion).toBe(RULE_VERSION);
    expect(cand.score).toBeGreaterThan(0);
    expect(cand.score).toBeLessThanOrEqual(1);
    expect(out.advisory).toBe(true);
  });
  it('does not flag assets below every threshold and respects the window', () => {
    const g = newGraph();
    g.ingest(analyst, [c({ asset: { id: 'A1' } }), c({ asset: { id: 'A1' } }), c({ asset: { id: 'A2' }, reportedAt: day(200) })], { sourceSystem: 's' });
    expect(g.analyze(analyst, {}).candidates).toEqual([]);
    const g2 = newGraph();
    g2.ingest(analyst, [1, 2, 3, 4].map(() => c({ asset: { id: 'OLD' }, reportedAt: day(150) })), { sourceSystem: 's' });
    expect(g2.analyze(analyst, {}).candidates).toEqual([]);
    expect(g2.analyze(analyst, { asOf: day(120) }).candidates).toHaveLength(1);
  });
  it('honours configurable thresholds', () => {
    const rows = [c({ asset: { id: 'A1' } }), c({ asset: { id: 'A1' } })];
    const strict = newGraph();
    strict.ingest(analyst, rows, { sourceSystem: 's' });
    expect(strict.analyze(analyst, {}).candidates).toHaveLength(0);
    const loose = newGraph({ minRecurrence: 2 });
    loose.ingest(analyst, rows.map((r) => ({ ...r, id: `${r.id}x` })), { sourceSystem: 's' });
    expect(loose.analyze(analyst, {}).candidates[0].firedRules).toEqual(['recurrence']);
  });
  it('filters by ward', () => {
    const g = newGraph();
    seedPump(g);
    g.ingest(analyst, [1, 2, 3].map(() => c({ ward: 'W2', asset: { id: 'A-W2' } })), { sourceSystem: 's' });
    expect(g.analyze(analyst, { ward: 'W2' }).candidates.map((x) => x.assetLabel)).toEqual(['A-W2']);
    expect(g.analyze(analyst, {}).candidates).toHaveLength(2);
  });
  it('is deterministic regardless of input order', () => {
    const a = newGraph();
    const b = newGraph();
    const rows = [1, 2, 3, 4].map((i) => c({ id: `D${i}`, asset: { id: 'A1' }, departmentId: i % 2 ? 'X' : 'Y', reportedAt: day(i) }));
    a.ingest(analyst, rows, { sourceSystem: 's', fetchedAt: day(1) });
    b.ingest(analyst, [...rows].reverse(), { sourceSystem: 's', fetchedAt: day(1) });
    expect(JSON.stringify(a.analyze(analyst, {}).candidates)).toBe(JSON.stringify(b.analyze(analyst, {}).candidates));
  });
  it('lists caveats for label-only assets and small samples', () => {
    const g = newGraph();
    g.ingest(analyst, [1, 2, 3].map(() => c({ asset: { label: 'Culvert by the temple' } })), { sourceSystem: 's', fetchedAt: day(1) });
    const cand = g.analyze(analyst, {}).candidates[0];
    expect(cand.caveats).toContain('asset_matched_by_label_only');
    expect(cand.caveats).toContain('small_sample');
    expect(cand.confidence).not.toBe('high');
  });
  it('baseline ranking is count only', () => {
    const g = newGraph();
    seedPump(g);
    g.ingest(analyst, [c({ asset: { id: 'A2' } })], { sourceSystem: 's' });
    expect(g.baselineRanking(null, NOW)[0]).toEqual({ assetKey: 'asset:id:A-PUMP1', count: 4 });
  });
});

describe('role based access and privacy', () => {
  it('hides contractor names from ward officers and shows them to analysts', () => {
    const g = newGraph();
    seedPump(g);
    const forAnalyst = g.analyze(analyst, { ward: 'W1' }).candidates[0];
    const forOfficer = g.analyze(officerW1, { ward: 'W1' }).candidates[0];
    expect(forAnalyst.topContractorLabel).toBe('Alpha Works Pvt Ltd');
    expect(forOfficer.topContractorLabel).toBeUndefined();
    expect(JSON.stringify(forOfficer)).not.toMatch(/Alpha/);
  });
  it('limits ward officers to their wards and denies the public', () => {
    const g = newGraph();
    seedPump(g);
    expect(() => g.analyze(officerW1, { ward: 'W2' })).toThrow(/cannot/);
    expect(() => g.analyze(officerW1, {})).toThrow(/cannot/);
    expect(() => g.analyze(publicUser, { ward: 'W1' })).toThrow(/cannot/);
    expect(() => g.analyze({ id: 'x', role: 'superuser' }, {})).toThrow(/cannot/);
    expect(() => g.exportReport(officerW1, { ward: 'W2' })).toThrow(/cannot/);
  });
  it('public summary suppresses small cells and carries no entity detail', () => {
    const g = newGraph();
    seedPump(g);
    g.ingest(analyst, Array.from({ length: 6 }, () => c({ ward: 'W3', category: 'streetlight' })), { sourceSystem: 's' });
    const pub = g.publicSummary({});
    const w1 = pub.rows.find((r) => r.ward === 'W1');
    const w3 = pub.rows.find((r) => r.ward === 'W3');
    expect(w1.count).toBeNull();
    expect(w1.display).toBe('fewer than 5');
    expect(w3.count).toBe(6);
    expect(pub.entityDetailsIncluded).toBe(false);
    expect(JSON.stringify(pub)).not.toMatch(/Pump|Alpha|A-PUMP1|K-1/);
  });
});

describe('entity resolution with human verification', () => {
  function labelled() {
    const g = newGraph({ mergeSuggestAt: 0.65 });
    g.ingest(
      analyst,
      [
        c({ asset: { label: 'Main St Drain 12' } }),
        c({ asset: { label: 'Main Street Drain 12' } }),
        c({ asset: { label: 'Main Street Drain 12' } }),
        c({ asset: { label: 'Lakeview Drain Pump House' } }),
        c({ asset: { label: 'Lakeview Drain Pumphouse' } }),
        c({ asset: { label: 'Temple Gate Lamp' } }),
      ],
      { sourceSystem: 's', fetchedAt: day(1) },
    );
    return g;
  }
  it('suggests but does not apply merges', () => {
    const g = labelled();
    const before = g.analyze(analyst, {}).candidates.length;
    const sugg = g.suggestMerges(analyst, { kind: 'asset' });
    expect(sugg.length).toBeGreaterThanOrEqual(1);
    expect(sugg.every((s) => s.status === 'pending' && s.reasons.length >= 0 && s.ruleVersion === RULE_VERSION)).toBe(true);
    expect(g.analyze(analyst, {}).candidates.length).toBe(before);
    expect(g.suggestMerges(analyst, { kind: 'asset' })).toEqual([]);
  });
  it('applies a verified merge, and revert undoes it', () => {
    const g = labelled();
    const sugg = g.suggestMerges(analyst, { kind: 'asset' });
    const target = sugg.find((s) => s.score === 1) || sugg[0];
    // Main St / Main Street already normalise to one key, so use the pump house pair.
    const pump = sugg.find((s) => /pump/.test(g.listMerges().length ? s.a + s.b : '')) || target;
    g.ingest(analyst, [c({ asset: { label: 'Lakeview Drain Pump House' } }), c({ asset: { label: 'Lakeview Drain Pumphouse' } })], { sourceSystem: 's', fetchedAt: day(1) });
    const before = g.analyze(analyst, {}).candidates.length;
    expect(before).toBe(1);
    const done = g.reviewMerge(reviewer, pump.id, { decision: 'verify', reason: 'same pump house, checked on site' });
    expect(done.status).toBe('verified');
    const after = g.analyze(analyst, {}).candidates;
    const merged = after.find((x) => /Pump/i.test(x.assetLabel));
    expect(merged.complaintCount).toBe(4);
    expect(merged.caveats).toContain('includes_human_verified_merge');
    g.reviewMerge(reviewer, pump.id, { decision: 'revert', reason: 'was a different structure' });
    expect(g.analyze(analyst, {}).candidates.some((x) => /Pump/i.test(x.assetLabel))).toBe(false);
  });
  it('does not re-suggest a rejected pair and enforces roles and reasons', () => {
    const g = labelled();
    const sugg = g.suggestMerges(analyst, { kind: 'asset' });
    expect(() => g.reviewMerge(analyst, sugg[0].id, { decision: 'verify', reason: 'looks right to me' })).toThrow(/cannot/);
    expect(() => g.reviewMerge(reviewer, sugg[0].id, { decision: 'verify', reason: '' })).toThrow(/reason/);
    expect(() => g.reviewMerge(reviewer, sugg[0].id, { decision: 'maybe', reason: 'long enough' })).toThrow();
    expect(() => g.reviewMerge(reviewer, 'mrg-none', { decision: 'verify', reason: 'long enough' })).toThrow(/unknown/);
    g.reviewMerge(reviewer, sugg[0].id, { decision: 'reject', reason: 'different assets' });
    expect(() => g.reviewMerge(reviewer, sugg[0].id, { decision: 'verify', reason: 'changed my mind' })).toThrow(/pending/);
    expect(g.suggestMerges(analyst, { kind: 'asset' }).some((s) => s.id === sugg[0].id)).toBe(false);
  });
  it('does not suggest across wards or for distinct explicit ids', () => {
    const g = newGraph({ mergeSuggestAt: 0.5 });
    g.ingest(
      analyst,
      [
        c({ ward: 'W1', asset: { label: 'Gate Lamp 4' } }),
        c({ ward: 'W2', asset: { label: 'Gate Lamp 4' } }),
        c({ asset: { id: 'A-1', label: 'Culvert North' } }),
        c({ asset: { id: 'A-2', label: 'Culvert North' } }),
      ],
      { sourceSystem: 's' },
    );
    const sugg = g.suggestMerges(analyst, { kind: 'asset' });
    expect(sugg.some((s) => s.a.includes('W1') && s.b.includes('W2'))).toBe(false);
    expect(sugg.filter((s) => s.a.includes(':id:A-1'))).toEqual([]);
  });
  it('suggests contractor merges and rejects bad kinds', () => {
    const g = newGraph({ mergeSuggestAt: 0.6 });
    g.ingest(analyst, [c({ contractor: { label: 'Alpha Works Pvt Ltd' } }), c({ contractor: { label: 'Alpha Workz' } })], { sourceSystem: 's' });
    expect(g.suggestMerges(analyst, { kind: 'contractor' })).toHaveLength(1);
    expect(() => g.suggestMerges(analyst, { kind: 'complaint' })).toThrow();
    expect(() => g.suggestMerges(officerW1, { kind: 'asset' })).toThrow(/cannot/);
  });
});

describe('corrections and overrides', () => {
  it('lets a reviewer dismiss a candidate while keeping the original score', () => {
    const g = newGraph();
    seedPump(g);
    const original = g.analyze(analyst, {}).candidates[0];
    const cor = g.fileCorrection(officerW1, { targetType: 'candidate', targetId: 'asset:id:A-PUMP1', requested: 'dismiss', reason: 'works completed, tickets are stale' });
    expect(cor.status).toBe('open');
    expect(() => g.resolveCorrection(officerW1, cor.id, { decision: 'accept', note: 'accept it please' })).toThrow(/cannot/);
    g.resolveCorrection(reviewer, cor.id, { decision: 'accept', note: 'verified with ward office' });
    expect(g.analyze(analyst, {}).candidates).toHaveLength(0);
    const shown = g.analyze(analyst, { includeDismissed: true }).candidates[0];
    expect(shown.score).toBe(original.score);
    expect(shown.override.type).toBe('dismiss');
    expect(shown.override.by).toBe('rv-1');
  });
  it('blocks self-resolution, double resolution and cross-ward filing', () => {
    const g = newGraph();
    seedPump(g);
    const cor = g.fileCorrection(reviewer, { targetType: 'candidate', targetId: 'asset:id:A-PUMP1', requested: 'confirm', reason: 'confirmed by inspection' });
    expect(() => g.resolveCorrection(reviewer, cor.id, { decision: 'accept', note: 'self approve' })).toThrow(/filed it/);
    g.resolveCorrection(reviewer2, cor.id, { decision: 'reject', note: 'insufficient evidence' });
    expect(() => g.resolveCorrection(reviewer2, cor.id, { decision: 'accept', note: 'again please' })).toThrow(/already/);
    g.ingest(analyst, [c({ ward: 'W2', asset: { id: 'A-W2' } })], { sourceSystem: 's' });
    expect(() => g.fileCorrection(officerW1, { targetType: 'candidate', targetId: 'asset:id:A-W2', requested: 'dismiss', reason: 'not my ward' })).toThrow(/cannot/);
    expect(() => g.fileCorrection(analyst, { targetType: 'candidate', targetId: 'nope', requested: 'dismiss', reason: 'long enough' })).toThrow(/unknown/);
    expect(() => g.fileCorrection(analyst, { targetType: 'edge', targetId: 'x', requested: 'dismiss', reason: 'long enough' })).toThrow();
    expect(() => g.fileCorrection(analyst, { targetType: 'candidate', targetId: 'asset:id:A-PUMP1', requested: 'delete', reason: 'long enough' })).toThrow();
    expect(() => g.fileCorrection(analyst, { targetType: 'candidate', targetId: 'asset:id:A-PUMP1', requested: 'dismiss', reason: 'no' })).toThrow(/reason/);
  });
  it('an accepted revert_merge correction reverts the merge', () => {
    const g = newGraph({ mergeSuggestAt: 0.65 });
    g.ingest(analyst, [c({ asset: { label: 'Lakeview Drain Pump House' } }), c({ asset: { label: 'Lakeview Drain Pumphouse' } })], { sourceSystem: 's' });
    const [s] = g.suggestMerges(analyst, { kind: 'asset' });
    g.reviewMerge(reviewer, s.id, { decision: 'verify', reason: 'same structure checked' });
    const cor = g.fileCorrection(analyst, { targetType: 'merge', targetId: s.id, requested: 'revert_merge', reason: 'two separate pumps' });
    g.resolveCorrection(reviewer2, cor.id, { decision: 'accept', note: 'confirmed two pumps' });
    expect(g.listMerges()[0].status).toBe('reverted');
  });
});

describe('audit trail', () => {
  it('chains every action, including denials, and detects tampering', () => {
    const g = newGraph();
    seedPump(g);
    try {
      g.analyze(publicUser, { ward: 'W1' });
    } catch {
      /* expected */
    }
    g.analyze(analyst, {});
    const log = g.exportAudit(admin);
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log.some((e) => e.outcome === 'denied' && e.role === 'public')).toBe(true);
    expect(verifyAuditChain(log)).toEqual({ valid: true, brokenAt: null });
    const forged = log.map((e) => ({ ...e }));
    forged[1].actorId = 'someone-else';
    expect(verifyAuditChain(forged).valid).toBe(false);
    expect(verifyAuditChain(log.slice(1)).valid).toBe(false);
    expect(() => g.exportAudit(analyst)).toThrow(/cannot/);
  });
  it('never records complainant data or free text in audit detail', () => {
    const g = newGraph();
    g.ingest(analyst, [c({ phone: '9999999999' })], { sourceSystem: 's' });
    expect(JSON.stringify(g.exportAudit(admin))).not.toMatch(/9999999999/);
  });
});

describe('freshness and failure fallback', () => {
  it('classifies source freshness', () => {
    const g = newGraph();
    g.ingest(analyst, [c()], { sourceSystem: 'fresh-src', fetchedAt: day(2) });
    g.ingest(analyst, [c()], { sourceSystem: 'stale-src', fetchedAt: day(15) });
    g.ingest(analyst, [c()], { sourceSystem: 'old-src', fetchedAt: day(60) });
    const f = Object.fromEntries(g.freshness().map((x) => [x.system, x.status]));
    expect(f).toEqual({ 'fresh-src': 'fresh', 'old-src': 'expired', 'stale-src': 'stale' });
  });
  it('keeps last good data when a source fails or times out', async () => {
    const g = newGraph({ sourceTimeoutMs: 25 });
    const good = { name: 'sys-a', fetch: async () => [c({ asset: { id: 'A9' } })] };
    const first = await g.refreshSources(analyst, [good]);
    expect(first.degraded).toBe(false);
    const failing = { name: 'sys-a', fetch: async () => { throw new Error('boom'); } };
    const hang = { name: 'sys-b', fetch: () => new Promise(() => {}) };
    const second = await g.refreshSources(analyst, [failing, hang]);
    expect(second.degraded).toBe(true);
    expect(second.outcome[0]).toMatchObject({ ok: false, servingLastGood: true });
    expect(second.outcome[1]).toMatchObject({ ok: false, errorCode: 'timeout' });
    expect(g.stats().complaints).toBe(1);
    const fr = g.freshness().find((x) => x.system === 'sys-a');
    expect(fr.degraded).toBe(true);
    expect(fr.lastGoodAt).not.toBeNull();
    const a = g.analyze(analyst, {});
    expect(a.degraded).toBe(true);
  });
  it('rejects a bad adapter output without throwing out', async () => {
    const g = newGraph();
    const res = await g.refreshSources(analyst, [{ name: 'sys-z', fetch: async () => 'not an array' }, null]);
    expect(res.outcome.every((o) => !o.ok)).toBe(true);
  });
});

describe('reports and dashboard model', () => {
  it('exports json scoped to a ward and csv that neutralises formulas', () => {
    const g = newGraph();
    g.ingest(analyst, [1, 2, 3].map(() => c({ asset: { label: '=HYPERLINK("http://x")' } })), { sourceSystem: 's', fetchedAt: day(1) });
    const csv = g.exportReport(officerW1, { ward: 'W1', format: 'csv' }).body;
    expect(csv.split('\n')[0]).toMatch(/^asset,ward,score/);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    const json = JSON.parse(g.exportReport(analyst, { ward: 'W1', format: 'json' }).body);
    expect(json.ward).toBe('W1');
    expect(json.advisory).toBe(true);
    expect(() => g.exportReport(analyst, { format: 'xml' })).toThrow();
  });
  it('builds an accessible dashboard model with text notices', () => {
    const g = newGraph();
    seedPump(g);
    g.ingest(analyst, [c()], { sourceSystem: 'old-src', fetchedAt: day(60) });
    const m = g.buildDashboardModel(officerW1, { ward: 'W1' });
    expect(m.table.caption).toBeTruthy();
    expect(m.table.columns).toHaveLength(m.table.rows[0].length);
    expect(m.summary).toMatch(/advisory/);
    expect(m.notices.some((n) => /old-src is expired/.test(n))).toBe(true);
    expect(m.colorIndependent).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/Alpha/);
  });
  it('lists the supported categories', () => {
    expect(CATEGORIES).toContain('drainage');
  });
});

describe('evaluation against the baseline', () => {
  // Synthetic labelled wards: the true recurring root causes are cross-department assets.
  function caseFor(i) {
    const g = newGraph();
    const rows = [];
    const add = (asset, dept, n) => {
      for (let k = 0; k < n; k += 1) rows.push(c({ id: `E${i}-${asset}-${k}`, ward: 'W1', asset: { id: asset }, departmentId: dept + (k % 2 ? '-B' : ''), reportedAt: day(k + 1) }));
    };
    add(`true-${i}`, 'D1', 4);
    add(`noisy-${i}`, 'D2', 5);
    // the noisy asset has many same-department complaints on one day
    for (let k = 0; k < 5; k += 1) rows.push(c({ id: `E${i}-noisy-x${k}`, asset: { id: `noisy-${i}` }, departmentId: 'D2', reportedAt: day(2) }));
    g.ingest(analyst, rows, { sourceSystem: 's', fetchedAt: day(1) });
    const cands = g.analyze(analyst, {}).candidates.map((x) => ({ assetKey: x.assetKey, score: x.score }));
    return { ward: 'W1', truth: [`asset:id:true-${i}`], candidates: cands, baseline: g.baselineRanking(null, NOW) };
  }
  it('reports precision, intervals and a seeded difference interval', () => {
    const cases = [1, 2, 3, 4, 5, 6].map(caseFor);
    const a = evaluateAgainstBaseline(cases, { k: 1 });
    const b = evaluateAgainstBaseline(cases, { k: 1 });
    expect(a).toEqual(b);
    expect(a.rule.precisionAtK).toBeGreaterThanOrEqual(a.baseline.precisionAtK);
    expect(a.rule.interval.low).toBeLessThanOrEqual(a.rule.precisionAtK);
    expect(a.differenceInterval95.low).toBeLessThanOrEqual(a.differenceInterval95.high);
    expect(a.note).toMatch(/Synthetic/);
  });
  it('validates input', () => {
    expect(() => evaluateAgainstBaseline([])).toThrow();
    expect(() => evaluateAgainstBaseline([{ truth: [], candidates: [], baseline: [] }], { k: 0 })).toThrow();
    const empty = evaluateAgainstBaseline([{ truth: ['x'], candidates: [], baseline: [] }]);
    expect(empty.rule.precisionAtK).toBe(0);
  });
});
