import { describe, it, expect } from 'vitest';
import {
  createApiContractRegistry,
  validateRecord,
  validateResponseSample,
  publicHttpsHost,
  isOfficialHost,
  HEALTH,
  LIFECYCLE,
} from './civicApiContractRegistryService.js';

// Every department, host and field below is a synthetic fixture invented for these tests.
// Nothing here describes a real government API.
const T0 = Date.parse('2026-12-08T09:00:00Z');
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

const EDITOR = { id: 'ed-1', role: 'editor' };
const EDITOR2 = { id: 'ed-2', role: 'editor' };
const APPROVER = { id: 'ap-1', role: 'approver' };
const MONITOR = { id: 'mon-1', role: 'monitor' };
const VIEWER = { id: 'vw-1', role: 'viewer' };

const baseRecord = (over = {}) => ({
  id: 'water-bill-sample',
  name: 'Sample water bill lookup',
  department: 'Sample Water Department',
  ownerTeam: 'Integrations Team',
  escalationRole: 'Integration on-call',
  baseUrl: 'https://api.water-sample.example.org/v1',
  mode: 'READ_ONLY',
  authType: 'OAUTH2',
  authScopes: ['bills:read'],
  dataClass: 'PERSONAL',
  contract: {
    version: '1.2.0',
    requestFields: [{ name: 'accountRef', type: 'string', required: true }],
    responseFields: [
      { name: 'amountDue', type: 'number', required: true },
      { name: 'dueDate', type: 'date', required: true },
      { name: 'note', type: 'string', required: false },
    ],
  },
  slaTargetPct: 99,
  latencyBudgetMs: 2000,
  source: { officialUrl: 'https://docs.water-sample.gov.in/api', retrievedAt: '2026-12-01', confidence: 'VERIFIED' },
  lastVerifiedAt: '2026-12-01',
  fallback: { kind: 'OFFICE_VISIT', text: 'Visit the sample ward office counter.' },
  ...over,
});

function makeEnv(config) {
  const env = { t: T0, sleeps: [] };
  env.reg = createApiContractRegistry({ now: () => env.t, sleep: async (ms) => { env.sleeps.push(ms); }, config });
  return env;
}

function activate(env, over = {}) {
  const rec = baseRecord(over);
  expect(env.reg.register(EDITOR, rec).ok).toBe(true);
  expect(env.reg.submitForReview(EDITOR, rec.id).ok).toBe(true);
  expect(env.reg.approve(APPROVER, rec.id).ok).toBe(true);
  return rec.id;
}

let probeSeq = 0;
const probe = (env, id, ok = true, over = {}) => env.reg.recordProbe(MONITOR, id, { probeId: `p-${probeSeq += 1}`, at: env.t, ok, latencyMs: 120, statusCode: ok ? 200 : 503, ...over });

function healthyFor(env, id, n = 6) {
  for (let i = 0; i < n; i += 1) {
    env.t += 10 * MIN;
    expect(probe(env, id).ok).toBe(true);
  }
}

describe('URL and record validation', () => {
  it('accepts only public https hosts', () => {
    expect(publicHttpsHost('https://api.example.org/v1')).toBe('api.example.org');
    for (const bad of ['http://api.example.org', 'https://localhost/x', 'https://10.0.0.1/x', 'https://[::1]/x', 'https://user:pw@api.example.org/', 'https://api.example.org:8443/', 'https://api.example.org/?k=v', 'https://api.example.org/#x', 'https://svc.internal/', 'https://intranet/', 'ftp://a.b.c', 'not a url', 42, `https://${'a'.repeat(300)}.org`]) {
      expect(publicHttpsHost(bad), String(bad)).toBeNull();
    }
    expect(isOfficialHost('docs.x.gov.in')).toBe(true);
    expect(isOfficialHost('x.nic.in')).toBe(true);
    expect(isOfficialHost('evilgov.in')).toBe(false);
    expect(isOfficialHost('gov.in.evil.com')).toBe(false);
  });

  it('accepts a complete record', () => {
    expect(validateRecord(baseRecord(), T0)).toEqual([]);
  });

  it('rejects unknown fields, bad ids and out-of-range numbers', () => {
    expect(validateRecord({ ...baseRecord(), apiKey: 'x' }, T0)).toContain('unknown field apiKey');
    expect(validateRecord(baseRecord({ id: 'Bad Id' }), T0).join()).toContain('id must');
    expect(validateRecord(baseRecord({ slaTargetPct: 20 }), T0).join()).toContain('slaTargetPct');
    expect(validateRecord(baseRecord({ latencyBudgetMs: 1 }), T0).join()).toContain('latencyBudgetMs');
    expect(validateRecord(null, T0)).toEqual(['record must be an object']);
    expect(validateRecord([], T0)).toEqual(['record must be an object']);
  });

  it('enforces authentication rules', () => {
    expect(validateRecord(baseRecord({ authScopes: ['bills:*'] }), T0).join()).toContain('authScopes');
    expect(validateRecord(baseRecord({ authScopes: ['*'] }), T0).join()).toContain('authScopes');
    expect(validateRecord(baseRecord({ authScopes: [] }), T0).join()).toContain('at least one scope');
    expect(validateRecord(baseRecord({ authType: 'NONE', authScopes: ['aa:read'], dataClass: 'PUBLIC' }), T0).join()).toContain('NONE cannot declare');
    expect(validateRecord(baseRecord({ authType: 'NONE', authScopes: [], dataClass: 'PERSONAL' }), T0).join()).toContain('only PUBLIC');
    expect(validateRecord(baseRecord({ authType: 'API_KEY', dataClass: 'SENSITIVE' }), T0).join()).toContain('SENSITIVE data requires');
    expect(validateRecord(baseRecord({ authType: 'MTLS', dataClass: 'SENSITIVE' }), T0)).toEqual([]);
    expect(validateRecord(baseRecord({ authScopes: ['bills:read', 'bills:write'] }), T0).join()).toContain('READ_ONLY integration declares a write scope');
    expect(validateRecord(baseRecord({ authType: 'NONE', authScopes: [], dataClass: 'PUBLIC' }), T0)).toEqual([]);
  });

  it('keeps personal contacts, credentials and internal addresses out of the registry', () => {
    expect(validateRecord(baseRecord({ ownerTeam: 'ram@example.org' }), T0).join()).toContain('ownerTeam');
    expect(validateRecord(baseRecord({ escalationRole: 'call 9876500001' }), T0).join()).toContain('escalationRole');
    expect(validateRecord(baseRecord({ name: 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF' }), T0).join()).toContain('name');
    const withSecretField = baseRecord();
    withSecretField.contract.responseFields.push({ name: 'apiToken', type: 'string', required: false });
    expect(validateRecord(withSecretField, T0).join()).toContain('credential');
    expect(validateRecord(baseRecord({ baseUrl: 'https://192.168.1.4/x' }), T0).join()).toContain('baseUrl');
    expect(validateRecord(baseRecord({ healthCheckPath: '/health?token=1' }), T0).join()).toContain('healthCheckPath');
  });

  it('validates contract, provenance and dates', () => {
    expect(validateRecord(baseRecord({ contract: { version: '1.2', requestFields: [], responseFields: [] } }), T0).join()).toContain('contract');
    const dup = baseRecord();
    dup.contract.requestFields.push({ name: 'accountRef', type: 'string', required: false });
    expect(validateRecord(dup, T0).join()).toContain('duplicated');
    const badType = baseRecord();
    badType.contract.responseFields[0].type = 'money';
    expect(validateRecord(badType, T0).join()).toContain('entry invalid');
    expect(validateRecord(baseRecord({ source: { officialUrl: 'https://blog.example.com/x', retrievedAt: '2026-12-01', confidence: 'VERIFIED' } }), T0).join()).toContain('.gov.in');
    expect(validateRecord(baseRecord({ source: { officialUrl: 'https://a.gov.in/x', retrievedAt: 'yesterday', confidence: 'VERIFIED' } }), T0).join()).toContain('retrievedAt');
    expect(validateRecord(baseRecord({ source: { officialUrl: 'https://a.gov.in/x', retrievedAt: '2026-12-01', confidence: 'SURE' } }), T0).join()).toContain('confidence');
    expect(validateRecord(baseRecord({ lastVerifiedAt: '2027-06-01' }), T0).join()).toContain('future');
    expect(validateRecord(baseRecord({ lastVerifiedAt: 'soon' }), T0).join()).toContain('lastVerifiedAt');
    expect(validateRecord(baseRecord({ fallback: { kind: 'ALTERNATE_API', text: 'Use the other one.' } }), T0).join()).toContain('alternateId');
    expect(validateRecord(baseRecord({ fallback: { kind: 'MAGIC', text: 'Use the other one.' } }), T0).join()).toContain('fallback');
  });

  it('checks sample responses against a contract', () => {
    const fields = baseRecord().contract.responseFields;
    expect(validateResponseSample(fields, { amountDue: 10, dueDate: '2026-12-31' })).toEqual([]);
    expect(validateResponseSample(fields, { amountDue: '10', dueDate: '2026-12-31' })).toEqual([{ field: 'amountDue', problem: 'expected number, got string' }]);
    expect(validateResponseSample(fields, { dueDate: '2026-12-31' })).toEqual([{ field: 'amountDue', problem: 'missing' }]);
    expect(validateResponseSample(fields, { amountDue: 1, dueDate: 'tomorrow' })[0].field).toBe('dueDate');
    expect(validateResponseSample(fields, { amountDue: 1, dueDate: '2026-12-31', extra: 1 })).toEqual([{ field: 'extra', problem: 'unexpected field' }]);
    expect(validateResponseSample(fields, [])[0].field).toBe('(root)');
    expect(validateResponseSample(fields, null)[0].field).toBe('(root)');
  });
});

describe('lifecycle and four-eyes approval', () => {
  it('only editors register, only approvers approve', () => {
    const env = makeEnv();
    expect(env.reg.register(VIEWER, baseRecord()).error).toBe('FORBIDDEN');
    expect(env.reg.register(null, baseRecord()).error).toBe('FORBIDDEN');
    expect(env.reg.register({ id: '', role: 'editor' }, baseRecord()).error).toBe('FORBIDDEN');
    expect(env.reg.register(EDITOR, baseRecord()).state).toBe(LIFECYCLE.DRAFT);
    expect(env.reg.submitForReview(EDITOR, 'water-bill-sample').ok).toBe(true);
    expect(env.reg.approve(EDITOR2, 'water-bill-sample').error).toBe('FORBIDDEN');
    expect(env.reg.approve(MONITOR, 'water-bill-sample').error).toBe('FORBIDDEN');
  });

  it('rejects duplicate ids and invalid records with the list of issues', () => {
    const env = makeEnv();
    expect(env.reg.register(EDITOR, baseRecord()).ok).toBe(true);
    expect(env.reg.register(EDITOR, baseRecord()).error).toBe('ALREADY_EXISTS');
    const bad = env.reg.register(EDITOR, baseRecord({ id: 'other-one', baseUrl: 'http://x.example.org' }));
    expect(bad.error).toBe('INVALID');
    expect(bad.issues.length).toBeGreaterThan(0);
    expect(env.reg.register(EDITOR, baseRecord({ id: 'dep-one', deprecation: { announcedAt: '2026-01-01', sunsetAt: '2027-01-01' } })).issues.join()).toContain('deprecate()');
  });

  it('does not let the person who edited or submitted also approve', () => {
    const env = makeEnv();
    const dual = { id: 'ed-1', role: 'approver' };
    env.reg.register(EDITOR, baseRecord());
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    expect(env.reg.approve(dual, 'water-bill-sample').error).toBe('FOUR_EYES_REQUIRED');
    expect(env.reg.approve(APPROVER, 'water-bill-sample').ok).toBe(true);
  });

  it('does not activate integrations whose source is not VERIFIED or whose verification is old', () => {
    const env = makeEnv();
    env.reg.register(EDITOR, baseRecord({ source: { officialUrl: 'https://docs.x.gov.in/a', retrievedAt: '2026-12-01', confidence: 'REPORTED' } }));
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    expect(env.reg.approve(APPROVER, 'water-bill-sample').error).toBe('SOURCE_NOT_VERIFIED');
    env.reg.register(EDITOR, baseRecord({ id: 'old-verification', lastVerifiedAt: '2026-01-01' }));
    env.reg.submitForReview(EDITOR, 'old-verification');
    expect(env.reg.approve(APPROVER, 'old-verification').error).toBe('VERIFICATION_STALE');
  });

  it('enforces state order and lets an approver send a draft back with a reason', () => {
    const env = makeEnv();
    env.reg.register(EDITOR, baseRecord());
    expect(env.reg.approve(APPROVER, 'water-bill-sample').error).toBe('BAD_STATE');
    expect(env.reg.rejectReview(APPROVER, 'water-bill-sample', 'x').error).toBe('BAD_STATE');
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    expect(env.reg.submitForReview(EDITOR, 'water-bill-sample').error).toBe('BAD_STATE');
    expect(env.reg.rejectReview(APPROVER, 'water-bill-sample', '').error).toBe('REASON_REQUIRED');
    expect(env.reg.rejectReview(APPROVER, 'water-bill-sample', 'scope list incomplete').state).toBe(LIFECYCLE.DRAFT);
    expect(env.reg.submitForReview(EDITOR, 'nope').error).toBe('NOT_FOUND');
  });

  it('allows draft edits only in DRAFT and sends an edited review back to DRAFT', () => {
    const env = makeEnv();
    env.reg.register(EDITOR, baseRecord());
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', { latencyBudgetMs: 3000 }).changedFields).toEqual(['latencyBudgetMs']);
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', { latencyBudgetMs: 3000 }).error).toBe('NO_CHANGE');
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', { id: 'renamed' }).error).toBe('INVALID');
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', { baseUrl: 'http://bad.example.org' }).error).toBe('INVALID');
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', {}).error).toBe('INVALID');
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    env.reg.approve(APPROVER, 'water-bill-sample');
    expect(env.reg.updateDraft(EDITOR, 'water-bill-sample', { latencyBudgetMs: 1000 }).error).toBe('NOT_DRAFT');
  });
});

describe('change proposals (human correction workflow)', () => {
  it('applies an accepted proposal as a new version and keeps a hash-chained history', () => {
    const env = makeEnv();
    const id = activate(env);
    const p = env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2500 }, 'measured p95 is higher');
    expect(p.ok).toBe(true);
    expect(env.reg.reviewChange(APPROVER, p.proposalId, { decision: 'ACCEPT', note: 'evidence checked' }).version).toBeGreaterThan(1);
    expect(env.reg.get(VIEWER, id).record.latencyBudgetMs).toBe(2500);
    const hist = env.reg.history(VIEWER, id).versions;
    expect(hist.at(-1)).toMatchObject({ changeType: 'CHANGE_ACCEPTED', approvedBy: 'ap-1', by: 'ed-2' });
    expect(new Set(hist.map((v) => v.hash)).size).toBe(hist.length);
    expect(env.reg.diff(VIEWER, id, hist.at(-2).version, hist.at(-1).version).changedFields).toEqual(['latencyBudgetMs']);
    expect(env.reg.diff(VIEWER, id, 1, 99).error).toBe('VERSION_NOT_FOUND');
  });

  it('requires a reason, a different reviewer and a valid patch', () => {
    const env = makeEnv();
    const id = activate(env);
    expect(env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2500 }, '').error).toBe('REASON_REQUIRED');
    expect(env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 1 }, 'bad value').error).toBe('INVALID');
    expect(env.reg.proposeChange(EDITOR2, id, { id: 'x' }, 'rename').error).toBe('INVALID');
    expect(env.reg.proposeChange(EDITOR2, id, { deprecation: { announcedAt: '2026-01-01', sunsetAt: '2027-01-01' } }, 'sneak').error).toBe('INVALID');
    expect(env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2000 }, 'same value').error).toBe('NO_CHANGE');
    expect(env.reg.proposeChange(EDITOR2, 'nope', { latencyBudgetMs: 2500 }, 'x y z').error).toBe('NOT_FOUND');
    const p = env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2500 }, 'measured');
    expect(env.reg.reviewChange({ id: 'ed-2', role: 'approver' }, p.proposalId, { decision: 'ACCEPT', note: 'self' }).error).toBe('FOUR_EYES_REQUIRED');
    expect(env.reg.reviewChange(APPROVER, p.proposalId, { decision: 'MAYBE', note: 'x y z' }).error).toBe('BAD_DECISION');
    expect(env.reg.reviewChange(APPROVER, p.proposalId, { decision: 'ACCEPT' }).error).toBe('REASON_REQUIRED');
    expect(env.reg.reviewChange(EDITOR, p.proposalId, { decision: 'ACCEPT', note: 'x y z' }).error).toBe('FORBIDDEN');
    expect(env.reg.reviewChange(APPROVER, 'P-99999', { decision: 'ACCEPT', note: 'x y z' }).error).toBe('NOT_FOUND');
  });

  it('keeps the record unchanged when a proposal is rejected or becomes stale', () => {
    const env = makeEnv();
    const id = activate(env);
    const p1 = env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2500 }, 'first');
    const p2 = env.reg.proposeChange(EDITOR2, id, { slaTargetPct: 98 }, 'second');
    expect(env.reg.reviewChange(APPROVER, p1.proposalId, { decision: 'REJECT', note: 'no evidence' }).status).toBe('REJECTED');
    expect(env.reg.get(VIEWER, id).record.latencyBudgetMs).toBe(2000);
    expect(env.reg.reviewChange(APPROVER, p1.proposalId, { decision: 'ACCEPT', note: 'again' }).error).toBe('ALREADY_DECIDED');
    const p3 = env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2600 }, 'third');
    env.reg.reviewChange(APPROVER, p3.proposalId, { decision: 'ACCEPT', note: 'ok ok ok' });
    expect(env.reg.reviewChange(APPROVER, p2.proposalId, { decision: 'ACCEPT', note: 'late' }).error).toBe('PROPOSAL_STALE');
    expect(env.reg.listProposals(VIEWER, { status: 'STALE' }).items).toHaveLength(1);
  });
});

describe('deprecation and retirement', () => {
  it('deprecates with a sunset date and needs a replacement or fallback', () => {
    const env = makeEnv();
    const id = activate(env, { fallback: null });
    expect(env.reg.deprecate(EDITOR, id, { sunsetAt: '2027-06-01' }).error).toBe('FORBIDDEN');
    expect(env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01' }).error).toBe('REPLACEMENT_OR_FALLBACK_REQUIRED');
    expect(env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01', replacementId: 'missing-one' }).error).toBe('REPLACEMENT_NOT_FOUND');
    expect(env.reg.deprecate(APPROVER, id, { sunsetAt: '2020-01-01', replacementId: 'water-bill-v2' }).error).toBe('INVALID');
    const id2 = activate(env, { id: 'water-bill-v2' });
    expect(env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01', replacementId: id2, reason: 'moved to v2' }).state).toBe(LIFECYCLE.DEPRECATED);
    expect(env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01', replacementId: id2 }).error).toBe('BAD_STATE');
    expect(env.reg.citizenView(id)).toMatchObject({ state: HEALTH.DEPRECATED, replacement: 'water-bill-v2', sunsetAt: '2027-06-01' });
  });

  it('flags short notice, approaching sunsets and a sunset that passed', () => {
    const env = makeEnv();
    const id = activate(env);
    env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-02-15' });
    const codes = () => env.reg.evaluate(id).findings.map((f) => f.code);
    expect(codes()).toContain('SUNSET_NOTICE_SHORT');
    expect(codes()).toContain('SUNSET_APPROACHING');
    env.t = Date.parse('2027-02-01T00:00:00Z');
    expect(codes()).toContain('SUNSET_SOON');
    env.t = Date.parse('2027-02-16T00:00:00Z');
    expect(codes()).toContain('SUNSET_PASSED');
    expect(env.reg.evaluate(id).findings[0].severity).toBe('CRITICAL');
  });

  it('flags a replacement that is not active', () => {
    const env = makeEnv();
    const id = activate(env);
    env.reg.register(EDITOR, baseRecord({ id: 'water-bill-v2' }));
    env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01', replacementId: 'water-bill-v2' });
    expect(env.reg.evaluate(id).findings.map((f) => f.code)).toContain('REPLACEMENT_NOT_ACTIVE');
  });

  it('retires only after the sunset date', () => {
    const env = makeEnv();
    const id = activate(env);
    expect(env.reg.retire(APPROVER, id).error).toBe('BAD_STATE');
    env.reg.deprecate(APPROVER, id, { sunsetAt: '2027-06-01' });
    expect(env.reg.retire(APPROVER, id).error).toBe('BEFORE_SUNSET');
    env.t = Date.parse('2027-06-02T00:00:00Z');
    expect(env.reg.retire(APPROVER, id).state).toBe(LIFECYCLE.RETIRED);
    expect(env.reg.evaluate(id).state).toBe(HEALTH.RETIRED);
    expect(env.reg.proposeChange(EDITOR, id, { latencyBudgetMs: 900 }, 'late edit').error).toBe('BAD_STATE');
  });
});

describe('probe ingestion', () => {
  it('is idempotent by probe id and restricted to monitors', () => {
    const env = makeEnv();
    const id = activate(env);
    const p = { probeId: 'abc-1', at: env.t, ok: true, latencyMs: 100, statusCode: 200 };
    expect(env.reg.recordProbe(MONITOR, id, p)).toEqual({ ok: true, duplicate: false });
    expect(env.reg.recordProbe(MONITOR, id, p)).toEqual({ ok: true, duplicate: true });
    expect(env.reg.getMetrics().gauges.probes).toBe(1);
    expect(env.reg.recordProbe(EDITOR, id, { ...p, probeId: 'abc-2' }).error).toBe('FORBIDDEN');
    expect(env.reg.recordProbe(MONITOR, 'nope', p).error).toBe('NOT_FOUND');
  });

  it('rejects malformed, future and ancient probes', () => {
    const env = makeEnv();
    const id = activate(env);
    const ok = { probeId: 'x1', at: env.t, ok: true };
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, probeId: '../x' }).error).toBe('INVALID');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, ok: 'yes' }).error).toBe('INVALID');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, latencyMs: -5 }).error).toBe('INVALID');
    expect(env.reg.recordProbe(MONITOR, id, null).error).toBe('INVALID');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, at: env.t + HOUR }).error).toBe('INVALID_TIME');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, at: env.t - 200 * DAY }).error).toBe('INVALID_TIME');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, at: 'garbage' }).error).toBe('INVALID_TIME');
    expect(env.reg.recordProbe(MONITOR, id, { ...ok, at: new Date(env.t).toISOString() }).ok).toBe(true);
  });

  it('rate limits probes per integration and caps stored history', () => {
    const env = makeEnv({ probesPerMinute: 3, maxProbes: 5 });
    const id = activate(env);
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push(env.reg.recordProbe(MONITOR, id, { probeId: `r${i}`, at: env.t, ok: true }));
    expect(results.filter((r) => r.error === 'RATE_LIMITED')).toHaveLength(2);
    for (let i = 0; i < 12; i += 1) { env.t += MIN; env.reg.recordProbe(MONITOR, id, { probeId: `c${i}`, at: env.t, ok: true }); }
    expect(env.reg.getMetrics().gauges.probes).toBeLessThanOrEqual(5);
  });

  it('runProbe retries with backoff, records one result and is idempotent within a second', async () => {
    const env = makeEnv();
    const id = activate(env);
    let calls = 0;
    const flaky = async () => { calls += 1; if (calls < 2) throw new Error('down'); return { ok: true, statusCode: 200, latencyMs: 90 }; };
    expect((await env.reg.runProbe(MONITOR, id, flaky)).ok).toBe(true);
    expect(calls).toBe(2);
    expect(env.sleeps).toEqual([200]);
    expect((await env.reg.runProbe(MONITOR, id, flaky)).duplicate).toBe(true);
    expect(env.reg.getMetrics().gauges.probes).toBe(1);
    env.t += 5000;
    await env.reg.runProbe(MONITOR, id, async () => { throw new Error('boom'); });
    expect(env.reg.evaluate(id).metrics.consecutiveFailures).toBe(1);
    expect((await env.reg.runProbe(EDITOR, id, flaky)).error).toBe('FORBIDDEN');
    expect((await env.reg.runProbe(MONITOR, id, null)).error).toBe('INVALID');
    expect((await env.reg.runProbe(MONITOR, 'nope', flaky)).error).toBe('NOT_FOUND');
  });
});

describe('health rules', () => {
  it('is NOT_ACTIVE until approved and UNKNOWN without telemetry', () => {
    const env = makeEnv();
    env.reg.register(EDITOR, baseRecord());
    expect(env.reg.evaluate('water-bill-sample').state).toBe(HEALTH.NOT_ACTIVE);
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    env.reg.approve(APPROVER, 'water-bill-sample');
    const e = env.reg.evaluate('water-bill-sample');
    expect(e.state).toBe(HEALTH.UNKNOWN);
    expect(e.findings.map((f) => f.code)).toContain('NO_TELEMETRY');
    expect(env.reg.evaluate('nope')).toBeNull();
  });

  it('is HEALTHY only with fresh passing probes', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    const e = env.reg.evaluate(id);
    expect(e.state).toBe(HEALTH.HEALTHY);
    expect(e.metrics.uptime24h).toEqual({ samples: 6, uptimePct: 100 });
    expect(e.metrics.p95LatencyMs).toBe(120);
    expect(e.advisory).toBe(true);
    expect(e.findings).toEqual([]);
  });

  it('turns DOWN after three consecutive failures and recovers after a pass', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    for (let i = 0; i < 3; i += 1) { env.t += MIN; probe(env, id, false); }
    const down = env.reg.evaluate(id);
    expect(down.state).toBe(HEALTH.DOWN);
    expect(down.findings[0]).toMatchObject({ code: 'CONSECUTIVE_FAILURES', severity: 'CRITICAL' });
    env.t += MIN; probe(env, id, true);
    expect(env.reg.evaluate(id).state).not.toBe(HEALTH.DOWN);
  });

  it('is DEGRADED after a single failure, slow latency or low 24h uptime', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    env.t += MIN; probe(env, id, false);
    expect(env.reg.evaluate(id).state).toBe(HEALTH.DEGRADED);
    const env2 = makeEnv();
    const id2 = activate(env2);
    for (let i = 0; i < 6; i += 1) { env2.t += 10 * MIN; probe(env2, id2, true, { latencyMs: 5000 }); }
    const slow = env2.reg.evaluate(id2);
    expect(slow.state).toBe(HEALTH.DEGRADED);
    expect(slow.findings.map((f) => f.code)).toContain('LATENCY_OVER_BUDGET');
  });

  it('does not report uptime findings without enough samples', () => {
    const env = makeEnv();
    const id = activate(env);
    env.t += MIN; probe(env, id, true);
    env.t += MIN; probe(env, id, true);
    const e = env.reg.evaluate(id);
    expect(e.findings.map((f) => f.code)).not.toContain('UPTIME_24H_BELOW_TARGET');
    expect(e.state).toBe(HEALTH.HEALTHY);
  });

  it('reports 30 day uptime below target once there are enough samples', () => {
    const env = makeEnv({ minSamples30d: 10 });
    const id = activate(env, { slaTargetPct: 99.9 });
    for (let i = 0; i < 12; i += 1) { env.t += 6 * HOUR; probe(env, id, i !== 3); }
    healthyFor(env, id, 1);
    expect(env.reg.evaluate(id).findings.map((f) => f.code)).toContain('UPTIME_30D_BELOW_TARGET');
  });

  it('is STALE when telemetry stops, never HEALTHY from old data', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    env.t += 26 * HOUR;
    const e = env.reg.evaluate(id);
    expect(e.state).toBe(HEALTH.STALE);
    expect(e.findings.map((f) => f.code)).toContain('TELEMETRY_STALE');
    expect(env.reg.citizenView(id).message).not.toMatch(/available/i);
  });

  it('is STALE when the registry entry itself was not re-verified for 90 days', () => {
    const env = makeEnv();
    const id = activate(env);
    env.t = Date.parse('2027-03-15T09:00:00Z');
    healthyFor(env, id);
    const e = env.reg.evaluate(id);
    expect(e.state).toBe(HEALTH.STALE);
    expect(e.findings.map((f) => f.code)).toContain('VERIFICATION_STALE');
  });

  it('detects contract drift but treats added fields as information only', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    expect(env.reg.checkContract(MONITOR, id, { amountDue: 5, dueDate: '2026-12-31', newThing: 1 }).conforms).toBe(true);
    expect(env.reg.evaluate(id).state).toBe(HEALTH.HEALTHY);
    const bad = env.reg.checkContract(MONITOR, id, { amountDue: 'five', dueDate: '2026-12-31' });
    expect(bad.conforms).toBe(false);
    const e = env.reg.evaluate(id);
    expect(e.state).toBe(HEALTH.DEGRADED);
    expect(e.findings.map((f) => f.code)).toContain('CONTRACT_DRIFT');
    expect(env.reg.get(VIEWER, id).lastContractCheck).toMatchObject({ conforms: false, breaking: 1 });
    expect(env.reg.checkContract(EDITOR, id, {}).error).toBe('FORBIDDEN');
    expect(env.reg.checkContract(MONITOR, 'nope', {}).error).toBe('NOT_FOUND');
    expect(JSON.stringify(env.reg.exportAudit(VIEWER))).not.toContain('five');
  });

  it('adds a high finding when a degraded integration has no fallback', () => {
    const env = makeEnv();
    const id = activate(env, { fallback: null });
    const e = env.reg.evaluate(id);
    expect(e.findings.map((f) => f.code)).toContain('FALLBACK_MISSING');
    expect(e.fallback).toBeNull();
    const env2 = makeEnv();
    const id2 = activate(env2);
    expect(env2.reg.evaluate(id2).fallback).toEqual({ kind: 'OFFICE_VISIT', text: 'Visit the sample ward office counter.' });
  });

  it('flags an alternate-api fallback that is not registered', () => {
    const env = makeEnv();
    const id = activate(env, { fallback: { kind: 'ALTERNATE_API', text: 'Use the backup service.', alternateId: 'backup-sample' } });
    expect(env.reg.evaluate(id).findings.map((f) => f.code)).toContain('FALLBACK_TARGET_MISSING');
  });

  it('downgrades when a live source stops being VERIFIED', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    const p = env.reg.proposeChange(EDITOR2, id, { source: { officialUrl: 'https://docs.x.gov.in/a', retrievedAt: '2026-12-01', confidence: 'UNVERIFIED' } }, 'source page changed');
    env.reg.reviewChange(APPROVER, p.proposalId, { decision: 'ACCEPT', note: 'confirmed locally' });
    expect(env.reg.evaluate(id).state).toBe(HEALTH.STALE);
  });
});

describe('citizen view and reports', () => {
  it('shows only public fields and honest messages', () => {
    const env = makeEnv();
    env.reg.register(EDITOR, baseRecord());
    expect(env.reg.citizenView('water-bill-sample').error).toBe('NOT_FOUND');
    env.reg.submitForReview(EDITOR, 'water-bill-sample');
    env.reg.approve(APPROVER, 'water-bill-sample');
    healthyFor(env, 'water-bill-sample');
    const v = env.reg.citizenView('water-bill-sample');
    expect(v).toMatchObject({ ok: true, state: HEALTH.HEALTHY, department: 'Sample Water Department', fallback: { kind: 'OFFICE_VISIT', text: 'Visit the sample ward office counter.' } });
    const text = JSON.stringify(v);
    for (const hidden of ['bills:read', 'Integrations Team', 'on-call', 'api.water-sample', 'OAUTH2']) expect(text).not.toContain(hidden);
    expect(env.reg.citizenView('nope').error).toBe('NOT_FOUND');
  });

  it('produces a deterministic report with the integrations that need attention', () => {
    const env = makeEnv();
    const a = activate(env, { id: 'zeta-sample' });
    const b = activate(env, { id: 'alpha-sample' });
    healthyFor(env, a);
    for (let i = 0; i < 3; i += 1) { env.t += MIN; probe(env, b, false); }
    const r1 = env.reg.report();
    const r2 = env.reg.report();
    expect(r1).toEqual(r2);
    expect(r1.total).toBe(2);
    expect(r1.byState).toEqual({ DOWN: 1, HEALTHY: 1 });
    expect(r1.attention.map((x) => x.id)).toEqual(['alpha-sample']);
  });

  it('lists and filters integrations by role', () => {
    const env = makeEnv();
    activate(env, { id: 'one-sample' });
    env.reg.register(EDITOR, baseRecord({ id: 'two-sample', department: 'Other Department' }));
    expect(env.reg.list(VIEWER).items.map((i) => i.id)).toEqual(['one-sample', 'two-sample']);
    expect(env.reg.list(VIEWER, { lifecycle: 'ACTIVE' }).items).toHaveLength(1);
    expect(env.reg.list(VIEWER, { department: 'Other Department' }).items).toHaveLength(1);
    expect(env.reg.list({ id: 'x', role: 'guest' }).error).toBe('FORBIDDEN');
    expect(env.reg.get(VIEWER, 'nope').error).toBe('NOT_FOUND');
  });

  it('returns copies so callers cannot edit the registry', () => {
    const env = makeEnv();
    const id = activate(env);
    const got = env.reg.get(VIEWER, id);
    got.record.latencyBudgetMs = 1;
    got.record.authScopes.push('admin:all');
    expect(env.reg.get(VIEWER, id).record.latencyBudgetMs).toBe(2000);
    expect(env.reg.get(VIEWER, id).record.authScopes).toEqual(['bills:read']);
  });
});

describe('audit, limits, retention and determinism', () => {
  it('keeps a verifiable audit chain and records denials', () => {
    const env = makeEnv();
    const id = activate(env);
    env.reg.register(VIEWER, baseRecord({ id: 'denied-one' }));
    const exp = env.reg.exportAudit(APPROVER);
    expect(exp.chain.valid).toBe(true);
    expect(exp.entries.map((e) => e.type)).toEqual(expect.arrayContaining(['REGISTER', 'SUBMIT_REVIEW', 'APPROVE', 'DENIED']));
    expect(env.reg.exportAudit(EDITOR).error).toBe('FORBIDDEN');
    exp.entries[0].outcome = 'FORGED';
    exp.entries.length = 0;
    expect(env.reg.verifyAuditChain().valid).toBe(true);
    expect(id).toBe('water-bill-sample');
  });

  it('limits writes per actor per hour and recovers', () => {
    const env = makeEnv({ writesPerHour: 3 });
    const r = [];
    for (let i = 0; i < 5; i += 1) r.push(env.reg.register(EDITOR, baseRecord({ id: `rate-sample-${i}` })));
    expect(r.filter((x) => x.error === 'RATE_LIMITED')).toHaveLength(2);
    expect(env.reg.register(EDITOR2, baseRecord({ id: 'other-actor' })).ok).toBe(true);
    env.t += 61 * MIN;
    expect(env.reg.register(EDITOR, baseRecord({ id: 'rate-sample-9' })).ok).toBe(true);
    expect(env.reg.getMetrics().counters['ratelimit.writes']).toBe(2);
  });

  it('purges old probes and decided proposals', () => {
    const env = makeEnv();
    const id = activate(env);
    healthyFor(env, id);
    const p = env.reg.proposeChange(EDITOR2, id, { latencyBudgetMs: 2500 }, 'measured');
    env.reg.reviewChange(APPROVER, p.proposalId, { decision: 'REJECT', note: 'not needed' });
    env.t += 100 * DAY;
    const r = env.reg.purgeExpired();
    expect(r.removed).toBe(6);
    env.t += 300 * DAY;
    env.reg.purgeExpired();
    expect(env.reg.listProposals(VIEWER).items).toHaveLength(0);
    expect(env.reg.getMetrics().gauges.probes).toBe(0);
    expect(env.reg.verifyAuditChain().valid).toBe(true);
  });

  it('rejects invalid configuration', () => {
    expect(() => createApiContractRegistry({ config: { maxProbes: 0 } })).toThrow(/maxProbes/);
  });

  it('is deterministic for the same clock and inputs', () => {
    const run = () => {
      const env = makeEnv();
      const id = activate(env);
      for (let i = 0; i < 4; i += 1) { env.t += MIN; env.reg.recordProbe(MONITOR, id, { probeId: `d${i}`, at: env.t, ok: i !== 2, latencyMs: 100 + i }); }
      return { audit: env.reg.exportAudit(VIEWER).entries.map((e) => e.hash), eval: env.reg.evaluate(id), hist: env.reg.history(VIEWER, id).versions.map((v) => v.hash) };
    };
    expect(run()).toEqual(run());
  });

  it('never stores credentials or response bodies', () => {
    const env = makeEnv();
    const id = activate(env);
    env.reg.checkContract(MONITOR, id, { amountDue: 999, dueDate: '2026-12-31', note: 'Raju Kumar 12 Main Street' });
    const dump = JSON.stringify([env.reg.get(VIEWER, id), env.reg.exportAudit(VIEWER), env.reg.getMetrics(), env.reg.history(VIEWER, id)]);
    expect(dump).not.toContain('Raju');
    expect(dump).not.toContain('Main Street');
  });
});
