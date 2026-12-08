import { describe, it, expect } from 'vitest';
import {
  COMPLAINT_SCHEMA,
  DEFAULT_CONFIG,
  DEFAULT_PROFILE,
  SandboxError,
  aggregate,
  assessDisclosureRisk,
  buildProfile,
  createPrivacyBudget,
  createSandbox,
  fidelityReport,
  fingerprintRecords,
  fnv1a64,
  generateDataset,
  validateConfig,
  validateProfile,
} from './syntheticAnalyticsSandboxService.js';

// Everything here is SYNTHETIC. The profile, counts, wards and "reference" records are
// invented for tests. The "reference" dataset stands in for a data owner's offline
// fingerprints; no production data exists in this repository or is read by the engine.
let clock = Date.parse('2026-12-08T10:00:00Z');
const now = () => clock;
const contributor = (id = 'con-1') => ({ id, role: 'contributor' });
const analyst = (id = 'ana-1') => ({ id, role: 'analyst' });
const steward = (id = 'ste-1') => ({ id, role: 'steward' });
const admin = (id = 'adm-1') => ({ id, role: 'admin' });
const fresh = () => {
  clock = Date.parse('2026-12-08T10:00:00Z');
  return createSandbox({ now });
};
const SALT = 'owner-offline-salt-1';
const reference = (seed = 999, rows = 3000) => fingerprintRecords(generateDataset(DEFAULT_PROFILE, { seed, rows }).records, SALT);

const counts = (scale = 2000) => ({
  category: Object.fromEntries(COMPLAINT_SCHEMA.categories.map((c) => [c, Math.round(scale * DEFAULT_PROFILE.category[c] * 10)])),
  ward_code: Object.fromEntries(COMPLAINT_SCHEMA.wards.map((w) => [w, scale])),
  channel: Object.fromEntries(COMPLAINT_SCHEMA.channels.map((c) => [c, Math.round(scale * DEFAULT_PROFILE.channel[c] * 10)])),
  priority: Object.fromEntries(COMPLAINT_SCHEMA.priorities.map((c) => [c, Math.round(scale * DEFAULT_PROFILE.priority[c] * 10)])),
  status: Object.fromEntries(COMPLAINT_SCHEMA.statuses.map((c) => [c, Math.round(scale * DEFAULT_PROFILE.status[c] * 10)])),
  meanResolutionDays: { ...DEFAULT_PROFILE.meanResolutionDays },
});

/** Request, check and release a 5,000-row dataset; returns its id. */
const released = (reg, over = {}) => {
  const d = reg.requestDataset(contributor('con-1'), { name: 'Synthetic set', rows: 5000, seed: 11, purpose: 'Dashboard prototyping', ...over });
  reg.runRiskCheck(contributor('con-1'), d.id, { referenceFingerprints: reference(), salt: SALT });
  reg.release(steward('ste-1'), d.id);
  return d.id;
};

describe('profiles', () => {
  it('validates the built-in illustrative profile', () => {
    expect(validateProfile(DEFAULT_PROFILE).ok).toBe(true);
    expect(validateProfile({ ...DEFAULT_PROFILE, ward_code: { W01: 1 } }).ok).toBe(true);
    expect(validateProfile({ ...DEFAULT_PROFILE, channel: { web: 0.5, phone: 0.1 } }).errors).toContain('channel_weights_must_sum_to_1');
    expect(validateProfile({ ...DEFAULT_PROFILE, channel: { web: 1, fax: 0 } }).errors).toContain('channel_unknown_value');
    expect(validateProfile({ ...DEFAULT_PROFILE, meanResolutionDays: { water_supply: 5 } }).errors).toContain('meanResolutionDays_invalid');
    expect(validateProfile(null).ok).toBe(false);
  });

  it('builds a noisy profile from aggregate counts, deterministically for a seed', () => {
    const a = buildProfile(counts(), { epsilon: 0.5, seed: 1, id: 'p1' });
    const b = buildProfile(counts(), { epsilon: 0.5, seed: 1, id: 'p1' });
    const c = buildProfile(counts(), { epsilon: 0.5, seed: 2, id: 'p1' });
    expect(a).toEqual(b);
    expect(a.profile).not.toEqual(c.profile);
    expect(validateProfile(a.profile).ok).toBe(true);
    expect(a.noiseScale).toBe(10);
    expect(a.mechanism).toMatch(/non_cryptographic/);
  });

  it('adds more noise for smaller epsilon (distance from the true weights grows)', () => {
    const truth = counts();
    const total = Object.values(truth.ward_code).reduce((s, x) => s + x, 0);
    const err = (eps) => {
      let e = 0;
      for (let seed = 1; seed <= 60; seed += 1) {
        const p = buildProfile({ ...truth, ward_code: { W01: 40, W02: 40, W03: 40, W04: 40, W05: 40, W06: 40, W07: 40, W08: 40, W09: 40, W10: 40, W11: 40, W12: 40 } }, { epsilon: eps, seed, id: 'p' }, { ...DEFAULT_CONFIG, minCellSize: 5 }).profile;
        e += Math.max(...Object.values(p.ward_code).map((w) => Math.abs(w - 1 / 12)));
      }
      return e / 60;
    };
    expect(total).toBeGreaterThan(0);
    expect(err(0.1)).toBeGreaterThan(err(0.5));
  });

  it('suppresses small cells and refuses when too little remains', () => {
    const c = counts();
    c.category = { water_supply: 3000, road_damage: 2, street_light: 1 };
    const p = buildProfile(c, { epsilon: 0.5, seed: 3, id: 'p' });
    expect(p.profile.category.water_supply).toBeGreaterThan(0.99);
    expect(p.suppressedCells.category).toBeGreaterThanOrEqual(2);
    c.category = { water_supply: 0 };
    expect(() => buildProfile(c, { epsilon: 0.5, seed: 13, id: 'p' })).toThrowError(/too few counts/); // seed 13 draws noise below the cell floor
  });

  it('rejects row-level data, unknown keys, bad counts and out-of-range epsilon', () => {
    const base = counts();
    expect(() => buildProfile({ ...base, rows: [{ name: 'x' }] }, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(/Unknown aggregate key/);
    expect(() => buildProfile({ ...base, category: { water_supply: -1 } }, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(/non-negative integers/);
    expect(() => buildProfile({ ...base, category: { water_supply: 1.5 } }, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(SandboxError);
    expect(() => buildProfile({ ...base, ward_code: { W99: 10 } }, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(/unknown value/);
    expect(() => buildProfile(base, { epsilon: 5, seed: 1, id: 'p' })).toThrowError(/Epsilon must be/);
    expect(() => buildProfile(base, { epsilon: 0.01, seed: 1, id: 'p' })).toThrowError(/Epsilon must be/);
    expect(() => buildProfile(base, { epsilon: 0.5, seed: 1.5, id: 'p' })).toThrowError(/integer seed/);
    expect(() => buildProfile(null, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(SandboxError);
  });

  it('coarsens resolution means to 5-day steps', () => {
    const c = counts();
    c.meanResolutionDays = { ...c.meanResolutionDays, water_supply: 7, road_damage: 22 };
    const p = buildProfile(c, { epsilon: 0.5, seed: 1, id: 'p' }).profile;
    expect(p.meanResolutionDays.water_supply).toBe(5);
    expect(p.meanResolutionDays.road_damage).toBe(20);
  });

  it('tracks a privacy budget and refuses overspend', () => {
    const b = createPrivacyBudget(1);
    expect(b.spend(0.5, 'a')).toBe(0.5);
    expect(b.spend(0.5, 'b')).toBe(0);
    expect(() => b.spend(0.1, 'c')).toThrowError(/exhausted/);
    expect(() => b.spend(-1, 'x')).toThrowError(/positive/);
    expect(b.ledger()).toEqual([{ label: 'a', epsilon: 0.5 }, { label: 'b', epsilon: 0.5 }]);
  });
});

describe('generation', () => {
  it('is deterministic per seed, marked synthetic, and uses SYN- ids only', () => {
    const a = generateDataset(DEFAULT_PROFILE, { seed: 5, rows: 1500 });
    const b = generateDataset(DEFAULT_PROFILE, { seed: 5, rows: 1500 });
    expect(a).toEqual(b);
    expect(generateDataset(DEFAULT_PROFILE, { seed: 6, rows: 1500 }).datasetHash).not.toBe(a.datasetHash);
    expect(a.synthetic).toBe(true);
    expect(a.records.every((r) => /^SYN-\d{6}$/.test(r.record_id))).toBe(true);
    expect(Object.keys(a.records[0]).sort()).toEqual([...COMPLAINT_SCHEMA.fields].sort());
  });

  it('validates rows, seed and profile', () => {
    expect(() => generateDataset(DEFAULT_PROFILE, { seed: 1, rows: 10 })).toThrowError(/Rows must be/);
    expect(() => generateDataset(DEFAULT_PROFILE, { seed: 1, rows: 50001 })).toThrowError(/Rows must be/);
    expect(() => generateDataset(DEFAULT_PROFILE, { seed: 'a', rows: 2000 })).toThrowError(/integer seed/);
    expect(() => generateDataset({ id: 'bad' }, { seed: 1, rows: 2000 })).toThrowError(/Profile rejected/);
  });

  it('matches the profile marginals within tolerance and has no ward effect on resolution time', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 21, rows: 20000 });
    const f = fidelityReport(d, DEFAULT_PROFILE);
    expect(f.marginalMaxGap).toBeLessThan(0.02);
    expect(f.wardResolutionSpread).toBeLessThan(0.2);
  });

  it('keeps values inside the schema and resolution days only for resolved records', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 8, rows: 3000 });
    for (const r of d.records) {
      expect(COMPLAINT_SCHEMA.wards).toContain(r.ward_code);
      expect(COMPLAINT_SCHEMA.categories).toContain(r.category);
      expect(r.created_minute).toBeGreaterThanOrEqual(0);
      expect(r.created_minute).toBeLessThan(525600);
      if (r.status === 'resolved') expect(r.resolution_days).toBeGreaterThanOrEqual(0);
      else expect(r.resolution_days).toBeNull();
    }
  });

  it('generates 50,000 rows within a time budget', () => {
    const t0 = Date.now();
    generateDataset(DEFAULT_PROFILE, { seed: 2, rows: 50000 });
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('disclosure risk', () => {
  it('passes a large, well mixed dataset checked against a reference', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 11, rows: 5000 });
    const r = assessDisclosureRisk(d, { referenceFingerprints: reference(), salt: SALT });
    expect(r.passed).toBe(true);
    expect(r.advisory).toBe(true);
    expect(r.checks.map((c) => c.code)).toEqual(['k_anonymity', 'unique_rate', 'l_diversity', 'copy_rate']);
    expect(r.note).toMatch(/not a guarantee/);
  });

  it('fails k-anonymity for a small dataset', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 1, rows: 1000 });
    const r = assessDisclosureRisk(d, { referenceFingerprints: reference(), salt: SALT });
    expect(r.checks.find((c) => c.code === 'k_anonymity')).toMatchObject({ pass: false });
    expect(r.passed).toBe(false);
  });

  it('fails the copy check when records duplicate a reference exactly', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 11, rows: 5000 });
    const leak = fingerprintRecords(d.records.slice(0, 50), SALT);
    const r = assessDisclosureRisk(d, { referenceFingerprints: leak, salt: SALT });
    expect(r.checks.find((c) => c.code === 'copy_rate')).toMatchObject({ pass: false, value: 0.01 });
    expect(r.passed).toBe(false);
  });

  it('does not pass without a reference check, and needs a salt', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 11, rows: 5000 });
    const r = assessDisclosureRisk(d, {});
    expect(r.passed).toBe(false);
    expect(r.checks.find((c) => c.code === 'copy_rate').why).toMatch(/not run/);
    expect(() => assessDisclosureRisk(d, { referenceFingerprints: [] })).toThrowError(/salt/);
  });

  it('fingerprints are salted: a different salt gives different values and the id is excluded', () => {
    const recs = generateDataset(DEFAULT_PROFILE, { seed: 3, rows: 1000 }).records.slice(0, 5);
    expect(fingerprintRecords(recs, 'salt-number-one')).not.toEqual(fingerprintRecords(recs, 'salt-number-two'));
    const renamed = recs.map((r) => ({ ...r, record_id: 'SYN-999999' }));
    expect(fingerprintRecords(renamed, 'salt-number-one')).toEqual(fingerprintRecords(recs, 'salt-number-one'));
  });

  it('detects low l-diversity', () => {
    const d = generateDataset(DEFAULT_PROFILE, { seed: 11, rows: 5000 });
    const same = { ...d, records: d.records.map((r) => ({ ...r, status: 'open' })) };
    expect(assessDisclosureRisk(same, {}).checks.find((c) => c.code === 'l_diversity').pass).toBe(false);
  });
});

describe('aggregate queries', () => {
  const d = generateDataset(DEFAULT_PROFILE, { seed: 11, rows: 5000 });

  it('counts, shares with a margin of error, and means', () => {
    const counts1 = aggregate(d, { metric: 'count', groupBy: ['category'] });
    expect(counts1.rows.reduce((s, r) => s + r.n, 0)).toBe(5000);
    const share = aggregate(d, { metric: 'resolved_share', groupBy: ['priority'] });
    expect(share.rows[0].margin95).toBeGreaterThan(0);
    expect(share.note).toMatch(/Synthetic data/);
    expect(aggregate(d, { metric: 'mean_resolution_days', groupBy: ['ward_code'], filter: { category: 'water_supply' } }).rows.length).toBeGreaterThan(0);
  });

  it('suppresses small groups', () => {
    const tiny = { ...d, records: d.records.slice(0, 40) };
    const r = aggregate(tiny, { metric: 'count', groupBy: ['category', 'ward_code'] });
    expect(r.suppressedGroups).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.n >= 5)).toBe(true);
  });

  it('rejects unknown keys, metrics, wide grouping and fields that are not queryable', () => {
    for (const bad of [{ metric: 'count', extra: 1 }, { metric: 'sum' }, { metric: 'count', groupBy: ['category', 'ward_code', 'channel'] }, { metric: 'count', groupBy: ['record_id'] }, { metric: 'count', groupBy: ['category', 'category'] }, { metric: 'count', filter: { created_minute: '3' } }, { metric: 'count', filter: { category: 5 } }, null]) {
      expect(() => aggregate(d, bad)).toThrowError(SandboxError);
    }
  });
});

describe('sandbox: release workflow and access', () => {
  it('requests, checks and releases a dataset, then serves aggregates and records', () => {
    const reg = fresh();
    const id = released(reg);
    const q = reg.query(analyst(), id, { metric: 'count', groupBy: ['channel'] });
    expect(q.rows.length).toBe(4);
    const page = reg.readRecords(contributor('con-2'), id, { offset: 10, limit: 5 });
    expect(page.records.map((r) => r.record_id)).toEqual(['SYN-000011', 'SYN-000012', 'SYN-000013', 'SYN-000014', 'SYN-000015']);
    expect(page.synthetic).toBe(true);
    expect(reg.list(analyst()).map((m) => m.state)).toEqual(['released']);
  });

  it('blocks release until a passing risk check exists, and never by the requester', () => {
    const reg = fresh();
    const d = reg.requestDataset(contributor('con-1'), { name: 'Set', rows: 5000, seed: 11, purpose: 'Prototype' });
    expect(() => reg.release(steward(), d.id)).toThrowError(/risk check first/);
    reg.runRiskCheck(contributor('con-1'), d.id, {});
    expect(() => reg.release(steward(), d.id)).toThrowError(/did not pass/);
    reg.runRiskCheck(contributor('con-1'), d.id, { referenceFingerprints: reference(), salt: SALT });
    expect(() => reg.release(steward('con-1'), d.id)).toThrowError(/own dataset/);
    expect(() => reg.release(contributor('con-3'), d.id)).toThrowError(/may not release/);
    expect(reg.release(steward('ste-9'), d.id).state).toBe('released');
  });

  it('serves nothing from unreleased, revoked or expired datasets', () => {
    const reg = fresh();
    const d = reg.requestDataset(contributor(), { name: 'Set', rows: 5000, seed: 11, purpose: 'Prototype' });
    expect(() => reg.query(analyst(), d.id, { metric: 'count' })).toThrowError(/not_released|Dataset is draft/);
    expect(() => reg.readRecords(contributor(), d.id)).toThrowError(/Dataset is draft/);
    const id = released(reg, { seed: 12 });
    reg.revoke(steward(), id, 'Withdrawn after review');
    expect(() => reg.query(analyst(), id, { metric: 'count' })).toThrowError(/revoked/);

    const id2 = released(reg, { seed: 13 });
    clock += 91 * 86400000;
    expect(() => reg.query(analyst(), id2, { metric: 'count' })).toThrowError(/expired/);
  });

  it('enforces roles and valid actors', () => {
    const reg = fresh();
    expect(() => reg.requestDataset(analyst(), { name: 'x', rows: 5000, seed: 1, purpose: 'p' })).toThrowError(/may not request/);
    expect(() => reg.requestDataset({ id: '', role: 'contributor' }, { name: 'x', rows: 5000, seed: 1, purpose: 'p' })).toThrowError(/valid actor/);
    const id = released(reg);
    expect(() => reg.readRecords(analyst(), id)).toThrowError(/may not readRecords/);
    expect(() => reg.exportAudit(contributor())).toThrowError(/may not exportAudit/);
    expect(() => reg.setConfig(steward(), { ...DEFAULT_CONFIG, version: '2.0.0' })).toThrowError(/may not configure/);
    expect(() => reg.registerSource(contributor(), { id: 'x', classification: 'synthetic', description: 'd' })).toThrowError(/may not registerSource/);
  });

  it('validates request input, rate limits and paging', () => {
    const reg = fresh();
    expect(() => reg.requestDataset(contributor(), { name: '', rows: 5000, seed: 1, purpose: 'p' })).toThrowError(/required/);
    expect(() => reg.requestDataset(contributor(), { name: 'n', profileId: 'nope', rows: 5000, seed: 1, purpose: 'p' })).toThrowError(/Profile not found/);
    for (let i = 0; i < 5; i += 1) reg.requestDataset(contributor('con-1'), { name: `n${i}`, rows: 1000, seed: i, purpose: 'p' });
    expect(() => reg.requestDataset(contributor('con-1'), { name: 'n', rows: 1000, seed: 9, purpose: 'p' })).toThrowError(/Too many/);
    const reg2 = fresh();
    const id = released(reg2, { seed: 40 });
    expect(() => reg2.readRecords(contributor('con-2'), id, { limit: 501 })).toThrowError(/Paging/);
    expect(() => reg2.readRecords(contributor('con-2'), id, { offset: -1 })).toThrowError(/Paging/);
  });

  it('rate limits queries per actor', () => {
    const reg = createSandbox({ now, config: { ...DEFAULT_CONFIG, version: '1.0.1', maxQueriesPerActor: 3 } });
    const id = released(reg);
    for (let i = 0; i < 3; i += 1) reg.query(analyst(), id, { metric: 'count' });
    expect(() => reg.query(analyst(), id, { metric: 'count' })).toThrowError(/Query limit/);
    expect(reg.query(analyst('other'), id, { metric: 'count' }).rows.length).toBe(1);
  });
});

describe('production data is never reachable', () => {
  it('refuses every role, including admin, and audits each attempt', () => {
    const reg = fresh();
    reg.registerSource(steward(), { id: 'prod-complaints', classification: 'production', description: 'Catalogue entry only; no data is held here' });
    reg.registerSource(steward(), { id: 'syn-complaints', classification: 'synthetic', description: 'Synthetic generator output' });
    for (const actor of [analyst(), contributor(), steward(), admin()]) {
      expect(() => reg.accessSource(actor, 'prod-complaints')).toThrowError(/Production data is not available/);
    }
    expect(reg.accessSource(analyst(), 'syn-complaints').classification).toBe('synthetic');
    const denied = reg.exportAudit(admin()).entries.filter((e) => e.type === 'source.production_access_denied');
    expect(denied).toHaveLength(4);
  });

  it('has no API that takes record-level production input', () => {
    const reg = fresh();
    expect(Object.keys(reg).filter((k) => /import|load|ingest|upload/i.test(k))).toEqual([]);
    expect(() => reg.releaseProfile(steward(), { ...counts(), rows: [{ name: 'someone' }] }, { epsilon: 0.2, seed: 1, id: 'p' })).toThrowError(/row-level/);
  });

  it('rejects bad source registrations', () => {
    const reg = fresh();
    expect(() => reg.registerSource(steward(), { id: 'Bad Id', classification: 'synthetic', description: 'd' })).toThrowError(SandboxError);
    expect(() => reg.registerSource(steward(), { id: 'x', classification: 'public', description: 'd' })).toThrowError(SandboxError);
    expect(() => reg.accessSource(analyst(), 'missing')).toThrowError(/not found/);
  });
});

describe('profile release and privacy budget in the sandbox', () => {
  it('spends budget per release, uses the profile, and refuses overspend', () => {
    const reg = fresh();
    const a = reg.releaseProfile(steward(), counts(), { epsilon: 0.5, seed: 1, id: 'prof-a' });
    expect(a.remainingBudget).toBe(0.5);
    expect(() => reg.releaseProfile(steward(), counts(), { epsilon: 0.5, seed: 1, id: 'prof-a' })).toThrowError(/already used/);
    reg.releaseProfile(steward(), counts(), { epsilon: 0.5, seed: 2, id: 'prof-b' });
    expect(reg.privacyBudget.remaining).toBe(0);
    expect(() => reg.releaseProfile(steward(), counts(), { epsilon: 0.1, seed: 3, id: 'prof-c' })).toThrowError(/exhausted/);
    const d = reg.requestDataset(contributor(), { name: 'From noisy profile', profileId: 'prof-a', rows: 5000, seed: 4, purpose: 'Prototype' });
    expect(d.profileId).toBe('prof-a');
  });

  it('does not spend budget when the release is invalid', () => {
    const reg = fresh();
    expect(() => reg.releaseProfile(steward(), { ...counts(), category: { water_supply: -5 } }, { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(SandboxError);
    expect(reg.privacyBudget.spent).toBe(0);
    expect(() => reg.releaseProfile(contributor(), counts(), { epsilon: 0.5, seed: 1, id: 'p' })).toThrowError(/may not releaseProfile/);
  });
});

describe('configuration versioning and rollback', () => {
  it('validates safety floors', () => {
    expect(validateConfig(DEFAULT_CONFIG).ok).toBe(true);
    expect(validateConfig({ ...DEFAULT_CONFIG, minCellSize: 1 }).errors).toContain('minCellSize_min_5');
    expect(validateConfig({ ...DEFAULT_CONFIG, risk: { ...DEFAULT_CONFIG.risk, minK: 2 } }).errors).toContain('minK_min_5');
    expect(validateConfig({ ...DEFAULT_CONFIG, risk: { ...DEFAULT_CONFIG.risk, maxCopyRate: 0.5 } }).errors).toContain('maxCopyRate_range');
    expect(validateConfig({ ...DEFAULT_CONFIG, privacy: { ...DEFAULT_CONFIG.privacy, epsilonTotal: 50 } }).errors).toContain('epsilonTotal_range');
    expect(() => createSandbox({ config: { ...DEFAULT_CONFIG, version: 'x' } })).toThrowError(SandboxError);
  });

  it('applies a stricter version and rolls back', () => {
    const reg = fresh();
    const d = reg.requestDataset(contributor('con-1'), { name: 'Set', rows: 5000, seed: 11, purpose: 'p' });
    reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0', risk: { ...DEFAULT_CONFIG.risk, minK: 50 } });
    expect(reg.runRiskCheck(contributor('con-1'), d.id, { referenceFingerprints: reference(), salt: SALT }).passed).toBe(false);
    expect(() => reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0' })).toThrowError(/immutable/);
    reg.rollbackConfig(admin(), '1.0.0');
    expect(reg.runRiskCheck(contributor('con-1'), d.id, { referenceFingerprints: reference(), salt: SALT }).passed).toBe(true);
    expect(reg.configVersions()).toEqual(['1.0.0', '1.1.0']);
    expect(() => reg.rollbackConfig(admin(), '7.0.0')).toThrowError(/No such/);
  });
});

describe('audit history and leakage', () => {
  const run = () => {
    const reg = fresh();
    released(reg);
    return reg;
  };

  it('chains actions, is deterministic, and detects edits and deletions', () => {
    const a = run();
    expect(a.verifyAudit()).toMatchObject({ ok: true });
    expect(a.verifyAudit().head).toBe(run().verifyAudit().head);
    a._auditForTest()[0].data.rows = 1;
    expect(a.verifyAudit()).toEqual({ ok: false, brokenAt: 1 });
    const b = run();
    b._auditForTest().splice(1, 1);
    expect(b.verifyAudit().ok).toBe(false);
  });

  it('exports pseudonyms only: no raw actor ids, no purpose text, no records', () => {
    const reg = fresh();
    const d = reg.requestDataset(contributor('raw-contrib-id-4'), { name: 'Set', rows: 5000, seed: 11, purpose: 'private purpose text' });
    reg.runRiskCheck(contributor('raw-contrib-id-4'), d.id, { referenceFingerprints: reference(), salt: SALT });
    reg.release(steward('raw-steward-id-8'), d.id);
    reg.readRecords(contributor('raw-contrib-id-4'), d.id, { limit: 3 });
    const exp = JSON.stringify(reg.exportAudit(admin()));
    expect(exp).not.toMatch(/raw-contrib-id-4|raw-steward-id-8|private purpose text|SYN-0000/);
    expect(exp).toMatch(/u_[0-9a-f]{12}/);
    expect(exp).toContain('analytics-sandbox-audit/1');
  });

  it('listing and metadata expose no actor references', () => {
    const reg = fresh();
    released(reg);
    expect(JSON.stringify(reg.list(analyst()))).not.toMatch(/u_[0-9a-f]{12}|requestedBy|purpose/);
  });

  it('revoking removes the stored records', () => {
    const reg = fresh();
    const id = released(reg);
    reg.revoke(steward(), id, 'Policy change');
    expect(() => reg.readRecords(contributor(), id)).toThrowError(/revoked/);
    expect(() => reg.revoke(steward(), id, 'again')).toThrowError(/Dataset is revoked/);
    expect(() => reg.revoke(steward(), 'DS-99999', 'x')).toThrowError(/not found/);
  });

  it('fnv helper is stable', () => {
    expect(fnv1a64('abc')).toBe('e71fa2190541574b');
  });
});
