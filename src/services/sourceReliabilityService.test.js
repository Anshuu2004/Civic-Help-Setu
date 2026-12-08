import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  SourceReliabilityError,
  createReliabilityRegistry,
  detectContradictions,
  fnv1a64,
  sanitizeUrl,
  scoreSource,
  validateConfig,
  validateSource,
} from './sourceReliabilityService.js';

// All fixtures are SYNTHETIC. Hosts use the reserved .invalid TLD, subjects and values are
// invented, and nothing here describes a real government page, office, fee or deadline.
const NOW = Date.parse('2026-12-08T10:00:00Z');
const editor = (id = 'ed-1') => ({ id, role: 'editor' });
const senior = (id = 'sen-1') => ({ id, role: 'senior_editor' });
const admin = (id = 'adm-1') => ({ id, role: 'admin' });
const viewer = (id = 'v-1') => ({ id, role: 'viewer' });

const src = (over = {}) => ({
  id: 'S-gov-1',
  url: 'https://services.synthetic-city.invalid/permits/fees',
  title: 'Synthetic permit fee schedule',
  publisherType: 'government',
  lastUpdatedAt: '2026-11-20',
  retrievedAt: '2026-12-01',
  contact: 'Synthetic Records Desk',
  claims: [{ subject: 'permit-a', field: 'fee', value: 250, effectiveFrom: '2026-04-01' }],
  ...over,
});

const mk = (opts = {}) => createReliabilityRegistry({ now: () => NOW, ...opts });
const valid = (s) => {
  const r = validateSource(s);
  expect(r.errors).toEqual([]);
  return r.value;
};

describe('validation and sanitising', () => {
  it('accepts a complete source', () => {
    const v = valid(src());
    expect(v.host).toBe('services.synthetic-city.invalid');
    expect(v.https).toBe(true);
  });

  it('drops credentials, query strings and fragments from urls', () => {
    const u = sanitizeUrl('https://user:pw@host.invalid:8443/a/b?token=SECRET&x=1#frag');
    expect(u.url).toBe('https://host.invalid:8443/a/b');
    expect(JSON.stringify(u)).not.toMatch(/SECRET|user|pw@|frag/);
  });

  it('rejects non-http urls and junk', () => {
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.invalid/a', 'not a url', '', 5, null]) {
      expect(sanitizeUrl(bad)).toBeNull();
    }
    expect(validateSource(src({ url: 'javascript:alert(1)' })).errors).toContainEqual({ field: 'url', code: 'invalid' });
  });

  it('rejects unknown fields, bad ids, bad publisher types and bad dates', () => {
    const r = validateSource({ ...src({ id: 'bad id!', publisherType: 'oracle', lastUpdatedAt: '2026-13-45x' }), extra: 1 });
    const codes = r.errors.map((e) => `${e.field}:${e.code}`);
    expect(codes).toEqual(expect.arrayContaining(['id:invalid', 'publisherType:invalid', 'lastUpdatedAt:invalid_date', 'extra:unknown_field']));
  });

  it('validates claims: subject, field, value type, date order, unknown keys', () => {
    const bad = src({
      claims: [
        { subject: 'x y', field: 'Fee', value: {}, effectiveFrom: '2026-05-01', effectiveTo: '2026-04-01', note: 'n' },
      ],
    });
    const codes = validateSource(bad).errors.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(['invalid', 'before_from', 'unknown_field']));
  });

  it('strips hidden and bidi characters from text, and bounds length and claim count', () => {
    const s = valid(src({ title: 'Synthetic' + String.fromCharCode(0x202e, 0, 0x200b) + '   title' }));
    expect(s.title).toBe('Synthetic title');
    expect(validateSource(src({ title: 'x'.repeat(301) })).errors[0].code).toBe('too_long');
    const many = { ...src(), claims: Array.from({ length: 501 }, (_, i) => ({ subject: `s${i}`, field: 'fee', value: i })) };
    expect(validateSource(many).errors).toContainEqual({ field: 'claims', code: 'too_many' });
  });

  it('requires retrievedAt and claims, and rejects non-objects', () => {
    expect(validateSource(src({ retrievedAt: undefined })).errors).toContainEqual({ field: 'retrievedAt', code: 'required' });
    expect(validateSource(src({ claims: undefined })).errors).toContainEqual({ field: 'claims', code: 'required' });
    for (const bad of [null, 'x', [], 5]) expect(validateSource(bad).ok).toBe(false);
  });
});

describe('scoring', () => {
  const score = (over, field) => scoreSource(valid(src(over)), NOW, DEFAULT_CONFIG, field);

  it('ranks authority by publisher type, all else equal', () => {
    const gov = score({ publisherType: 'government' });
    const media = score({ publisherType: 'news_media' });
    const unknown = score({ publisherType: 'unknown' });
    expect(gov.total).toBeGreaterThan(media.total);
    expect(media.total).toBeGreaterThan(unknown.total);
  });

  it('decays freshness with a half-life, faster for fees than for addresses', () => {
    const fresh = score({ lastUpdatedAt: '2026-12-08' }, 'fee');
    expect(fresh.freshness).toBeGreaterThan(0.99);
    const halfFee = score({ lastUpdatedAt: '2026-06-11' }, 'fee'); // 180 days
    expect(halfFee.freshness).toBeCloseTo(0.5, 2);
    const sameAddress = score({ lastUpdatedAt: '2026-06-11' }, 'address');
    expect(sameAddress.freshness).toBeGreaterThan(halfFee.freshness);
  });

  it('treats undated sources as low freshness with higher uncertainty', () => {
    const dated = score({});
    const undated = score({ lastUpdatedAt: undefined });
    expect(undated.freshness).toBe(DEFAULT_CONFIG.undatedFreshness);
    expect(undated.uncertainty).toBeGreaterThan(dated.uncertainty);
    expect(undated.factors.map((f) => f.code)).toContain('undated');
  });

  it('flags a last-updated date in the future instead of rewarding it', () => {
    const s = score({ lastUpdatedAt: '2027-06-01' });
    expect(s.anomalies).toEqual(['last_updated_in_future']);
    expect(s.freshness).toBe(1);
    expect(s.uncertainty).toBeGreaterThan(score({}).uncertainty);
  });

  it('rewards completeness and lists what is missing', () => {
    const full = score({});
    const sparse = score({ contact: undefined, claims: [{ subject: 'permit-a', field: 'fee', value: 250 }] });
    expect(sparse.completeness).toBeLessThan(full.completeness);
    expect(sparse.factors.find((f) => f.code === 'completeness').why).toMatch(/Missing: contact/);
  });

  it('gives an https and trusted-host bonus only when configured', () => {
    const plain = score({ url: 'http://services.synthetic-city.invalid/p' });
    const secure = score({});
    expect(secure.authority).toBeGreaterThan(plain.authority);
    const cfg = { ...DEFAULT_CONFIG, trustedHosts: ['services.synthetic-city.invalid'] };
    expect(scoreSource(valid(src()), NOW, cfg).authority).toBeGreaterThan(secure.authority);
  });

  it('is deterministic, bounded, and its factors explain the authority and age', () => {
    const a = score({});
    const b = score({});
    expect(a).toEqual(b);
    expect(a.total).toBeGreaterThanOrEqual(0);
    expect(a.total).toBeLessThanOrEqual(1);
    expect(a.advisory).toBe(true);
    expect(a.factors.map((f) => f.code)).toEqual(expect.arrayContaining(['publisher_government', 'age', 'completeness']));
  });

  it('does not depend on region, language or topic (fairness)', () => {
    const a = score({ title: 'Synthetic permit fee schedule', claims: [{ subject: 'ward-1-permit', field: 'fee', value: 1, effectiveFrom: '2026-04-01' }] });
    const b = score({ title: 'Synthetic fee table in another language', url: 'https://ward-9.synthetic-city.invalid/fees', claims: [{ subject: 'ward-9-permit', field: 'fee', value: 99999, effectiveFrom: '2026-04-01' }] });
    expect(a.total).toBe(b.total);
  });
});

describe('contradiction detection', () => {
  const two = (a = {}, b = {}) => [
    valid(src({ id: 'S-a', ...a })),
    valid(src({ id: 'S-b', publisherType: 'news_media', claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-04-01' }], ...b })),
  ];

  it('detects a conflict on the same subject and field', () => {
    const found = detectContradictions(two(), NOW);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ subject: 'permit-a', field: 'fee', highImpact: true });
    expect(found[0].clusters.map((c) => c.value)).toEqual([250, 300]);
  });

  it('does not flag agreement, normalised text equality or different subjects', () => {
    expect(detectContradictions(two({}, { claims: [{ subject: 'permit-a', field: 'fee', value: 250, effectiveFrom: '2026-04-01' }] }), NOW)).toEqual([]);
    const text = [
      valid(src({ id: 'S-a', claims: [{ subject: 'office-1', field: 'hours', value: 'Mon-Fri 9:00 to 17:00' }] })),
      valid(src({ id: 'S-b', claims: [{ subject: 'office-1', field: 'hours', value: 'mon fri 9:00  TO 17:00!' }] })),
    ];
    expect(detectContradictions(text, NOW)).toEqual([]);
    expect(detectContradictions(two({}, { claims: [{ subject: 'permit-b', field: 'fee', value: 300 }] }), NOW)).toEqual([]);
  });

  it('ignores claims whose effective periods do not overlap', () => {
    const sources = two(
      { claims: [{ subject: 'permit-a', field: 'fee', value: 250, effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' }] },
      { claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-01-01' }] },
    );
    expect(detectContradictions(sources, NOW)).toEqual([]);
    const overlapping = two(
      { claims: [{ subject: 'permit-a', field: 'fee', value: 250, effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30' }] },
      { claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-06-30' }] },
    );
    expect(detectContradictions(overlapping, NOW)).toHaveLength(1);
  });

  it('does not conflict a source with itself', () => {
    const one = valid(src({ claims: [{ subject: 'permit-a', field: 'fee', value: 250 }, { subject: 'permit-a', field: 'fee', value: 300 }] }));
    expect(detectContradictions([one], NOW)).toEqual([]);
  });

  it('honours a numeric tolerance per field', () => {
    const cfg = { ...DEFAULT_CONFIG, numericTolerance: { default: 0, fee: 5 } };
    const near = two({}, { claims: [{ subject: 'permit-a', field: 'fee', value: 253, effectiveFrom: '2026-04-01' }] });
    expect(detectContradictions(near, NOW, cfg)).toEqual([]);
    expect(detectContradictions(near, NOW)).toHaveLength(1);
  });

  it('only suggests, and only when one side is clearly more reliable', () => {
    const clear = detectContradictions(two(), NOW)[0];
    expect(clear.suggestion).toMatchObject({ advisory: true, value: 250 });
    expect(clear.suggestion.why).toMatch(/editor must confirm/);
    const tie = detectContradictions(two({}, { publisherType: 'government' }), NOW)[0];
    expect(tie.suggestion).toBeNull();
    expect(tie.noClearLeader).toBe(true);
  });

  it('is order independent', () => {
    const [a, b] = two();
    expect(detectContradictions([a, b], NOW)).toEqual(detectContradictions([b, a], NOW));
  });

  it('handles 2,000 sources over 500 shared subjects within a time budget', () => {
    const many = Array.from({ length: 2000 }, (_, i) => valid(src({ id: `S-${i}`, claims: [{ subject: `subj-${i % 500}`, field: 'fee', value: i % 7 }] })));
    const t0 = Date.now();
    const found = detectContradictions(many, NOW);
    expect(found.length).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('registry: queue, no silent choice, editor actions', () => {
  const setup = () => {
    const reg = mk();
    reg.ingestSource(editor(), src());
    return reg;
  };
  const conflicting = (reg) => reg.ingestSource(editor(), src({ id: 'S-b', publisherType: 'news_media', claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-04-01' }] }));

  it('reports a single source value as agreed and unknown subjects as unknown', () => {
    const reg = setup();
    expect(reg.currentValue('permit-a', 'fee')).toMatchObject({ status: 'agreed', value: 250 });
    expect(reg.currentValue('nope', 'fee')).toEqual({ status: 'unknown', value: null });
  });

  it('routes a contradiction to the queue and refuses to publish a value for it', () => {
    const reg = setup();
    conflicting(reg);
    const cur = reg.currentValue('permit-a', 'fee');
    expect(cur.status).toBe('contested');
    expect(cur.value).toBeNull();
    expect(cur.candidates.map((c) => c.value)).toEqual([250, 300]);
    const queue = reg.queue(editor());
    expect(queue).toHaveLength(1);
    expect(queue[0].state).toBe('open');
    expect(queue[0].suggestion.value).toBe(250); // advisory only, state is still open
  });

  it('needs a different senior person to confirm a high-impact resolution', () => {
    const reg = setup();
    conflicting(reg);
    const id = reg.queue(editor())[0].id;
    expect(() => reg.resolveCase(editor(), id, { type: 'choose', value: 250 })).toThrowError(/short reason/);
    expect(() => reg.resolveCase(editor(), id, { type: 'choose', value: 999, note: 'Checked' })).toThrowError(/must be one of/);
    expect(reg.resolveCase(editor('ed-1'), id, { type: 'choose', value: 250, note: 'Matches the issuing office' }).state).toBe('pending_confirmation');
    expect(reg.currentValue('permit-a', 'fee').status).toBe('contested');
    expect(() => reg.confirmCase(senior('ed-1'), id, true)).toThrowError(/different person/);
    expect(() => reg.confirmCase(editor('ed-2'), id, true)).toThrowError(/may not confirm/);
    reg.confirmCase(senior('sen-2'), id, true);
    expect(reg.currentValue('permit-a', 'fee')).toMatchObject({ status: 'resolved', value: 250 });
  });

  it('lets a senior send a proposed resolution back with a reason', () => {
    const reg = setup();
    conflicting(reg);
    const id = reg.queue(editor())[0].id;
    reg.resolveCase(editor(), id, { type: 'choose', value: 300, note: 'Newer' });
    expect(() => reg.confirmCase(senior('s2'), id, false)).toThrowError(/reason/);
    expect(reg.confirmCase(senior('s2'), id, false, 'Media is not authoritative').state).toBe('reopened');
  });

  it('resolves a low-impact field with one editor', () => {
    const reg = mk();
    reg.ingestSource(editor(), src({ claims: [{ subject: 'office-1', field: 'address', value: 'Block A' }] }));
    reg.ingestSource(editor(), src({ id: 'S-b', claims: [{ subject: 'office-1', field: 'address', value: 'Block B' }] }));
    const id = reg.queue(editor())[0].id;
    expect(reg.resolveCase(editor(), id, { type: 'both_valid', note: 'Two entrances, both documented' }).state).toBe('resolved');
    expect(reg.currentValue('office-1', 'address')).toMatchObject({ status: 'resolved_note', value: null, type: 'both_valid' });
  });

  it('can mark a case cannot_determine, which keeps the value empty', () => {
    const reg = setup();
    conflicting(reg);
    const id = reg.queue(editor())[0].id;
    reg.resolveCase(editor(), id, { type: 'cannot_determine', note: 'Ask the office' });
    reg.confirmCase(senior(), id, true);
    expect(reg.currentValue('permit-a', 'fee')).toMatchObject({ status: 'resolved_note', value: null, type: 'cannot_determine' });
  });

  it('reopens a resolved case when new evidence changes the conflict', () => {
    const reg = setup();
    conflicting(reg);
    const id = reg.queue(editor())[0].id;
    reg.resolveCase(editor(), id, { type: 'choose', value: 250, note: 'Checked' });
    reg.confirmCase(senior(), id, true);
    reg.ingestSource(editor(), src({ id: 'S-c', publisherType: 'municipal', claims: [{ subject: 'permit-a', field: 'fee', value: 275, effectiveFrom: '2026-04-01' }] }));
    const c = reg.queue(editor()).find((x) => x.id === id);
    expect(c.state).toBe('reopened');
    expect(c.history.map((h) => h.event)).toContain('reopened_new_evidence');
    expect(reg.currentValue('permit-a', 'fee').status).toBe('contested');
  });

  it('dissolves a case when the conflict disappears and supports re-opening on a request', () => {
    const reg = setup();
    conflicting(reg);
    reg.removeSource(editor(), 'S-b', 'Withdrawn by publisher');
    expect(reg.queue(editor())).toEqual([]);
    expect(reg.currentValue('permit-a', 'fee').status).toBe('agreed');

    const reg2 = setup();
    conflicting(reg2);
    const id = reg2.queue(editor())[0].id;
    reg2.resolveCase(editor(), id, { type: 'choose', value: 250, note: 'Checked' });
    reg2.confirmCase(senior(), id, true);
    expect(reg2.requestReview(viewer(), id, 'The fee page was updated yesterday').state).toBe('reopened');
    expect(() => reg2.requestReview(viewer(), id, 'again')).toThrowError(/Cannot reopen/);
  });

  it('re-ingesting a source bumps its revision and replaces its claims', () => {
    const reg = setup();
    expect(reg.ingestSource(editor(), src({ claims: [{ subject: 'permit-a', field: 'fee', value: 260 }] })).revision).toBe(2);
    expect(reg.currentValue('permit-a', 'fee').value).toBe(260);
  });

  it('enforces roles and valid actors', () => {
    const reg = setup();
    expect(() => reg.ingestSource(viewer(), src({ id: 'S-x' }))).toThrowError(/may not ingest/);
    expect(() => reg.queue(viewer())).toThrowError(/may not viewQueue/);
    expect(() => reg.exportAudit(editor())).toThrowError(/may not exportAudit/);
    expect(() => reg.setConfig(senior(), { ...DEFAULT_CONFIG, version: '2.0.0' })).toThrowError(/may not configure/);
    expect(() => reg.ingestSource({ id: 'x', role: 'root' }, src())).toThrowError(/valid actor/);
    expect(() => reg.ingestSource(editor(), { ...src(), title: '' })).toThrowError(SourceReliabilityError);
  });

  it('rejects resolving cases in the wrong state or with unknown decisions', () => {
    const reg = setup();
    conflicting(reg);
    const id = reg.queue(editor())[0].id;
    expect(() => reg.resolveCase(editor(), id, { type: 'auto', note: 'x' })).toThrowError(/Unknown decision/);
    expect(() => reg.confirmCase(senior(), id, true)).toThrowError(/Cannot confirm/);
    expect(() => reg.resolveCase(editor(), 'CT-missing', { type: 'choose', value: 1, note: 'x' })).toThrowError(/not found/);
  });
});

describe('configuration versioning and rollback', () => {
  it('validates weights, publisher authority and half-lives', () => {
    expect(validateConfig(DEFAULT_CONFIG).ok).toBe(true);
    expect(validateConfig({ ...DEFAULT_CONFIG, weights: { authority: 0.5, freshness: 0.5, completeness: 0.5 } }).errors).toContain('weights_must_sum_to_1');
    expect(validateConfig({ ...DEFAULT_CONFIG, authorityByPublisher: { ...DEFAULT_CONFIG.authorityByPublisher, unknown: 2 } }).errors).toContain('authority_unknown_range');
    expect(validateConfig({ ...DEFAULT_CONFIG, halfLifeDays: { default: 0 } }).errors).toContain('halfLife_default_required');
    expect(() => createReliabilityRegistry({ config: { ...DEFAULT_CONFIG, version: 'x' } })).toThrowError(SourceReliabilityError);
  });

  it('changes scoring under a new version and restores it on rollback', () => {
    const reg = mk();
    reg.ingestSource(editor(), src());
    const before = reg.scoreOf('S-gov-1').total;
    reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0', authorityByPublisher: { ...DEFAULT_CONFIG.authorityByPublisher, government: 0.5 } });
    expect(reg.scoreOf('S-gov-1').total).toBeLessThan(before);
    expect(reg.scoreOf('S-gov-1').configVersion).toBe('1.1.0');
    expect(() => reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0' })).toThrowError(/immutable/);
    reg.rollbackConfig(admin(), '1.0.0');
    expect(reg.scoreOf('S-gov-1').total).toBe(before);
    expect(reg.configVersions()).toEqual(['1.0.0', '1.1.0']);
    expect(() => reg.rollbackConfig(admin(), '8.8.8')).toThrowError(/No such/);
  });

  it('a config change that flips the leader changes the suggestion but never the state', () => {
    const reg = mk();
    reg.ingestSource(editor(), src());
    reg.ingestSource(editor(), src({ id: 'S-b', publisherType: 'news_media', claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-04-01' }] }));
    expect(reg.queue(editor())[0].suggestion.value).toBe(250);
    reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.2.0', authorityByPublisher: { ...DEFAULT_CONFIG.authorityByPublisher, government: 0.1, news_media: 0.95 } });
    const c = reg.queue(editor())[0];
    expect(c.suggestion.value).toBe(300);
    expect(c.state).toBe('open');
  });
});

describe('audit history and privacy', () => {
  const run = () => {
    const reg = mk();
    reg.ingestSource(editor('raw-editor-id-1'), src());
    reg.ingestSource(editor('raw-editor-id-1'), src({ id: 'S-b', claims: [{ subject: 'permit-a', field: 'fee', value: 300, effectiveFrom: '2026-04-01' }] }));
    const id = reg.queue(editor())[0].id;
    reg.resolveCase(editor('raw-editor-id-1'), id, { type: 'choose', value: 250, note: 'private reviewer text' });
    return { reg, id };
  };

  it('chains every action, is deterministic, and detects edits and deletions', () => {
    const a = run().reg;
    const b = run().reg;
    expect(a.verifyAudit()).toMatchObject({ ok: true });
    expect(a.verifyAudit().head).toBe(b.verifyAudit().head);
    a._auditForTest()[0].data.claims = 99;
    expect(a.verifyAudit()).toEqual({ ok: false, brokenAt: 1 });
    const c = run().reg;
    c._auditForTest().splice(1, 1);
    expect(c.verifyAudit().ok).toBe(false);
  });

  it('exports pseudonyms only, with no raw actor ids and no editor free text', () => {
    const { reg } = run();
    const exp = JSON.stringify(reg.exportAudit(admin()));
    expect(exp).not.toMatch(/raw-editor-id-1|private reviewer text/);
    expect(exp).toMatch(/u_[0-9a-f]{12}/);
    expect(exp).toContain('source-reliability-audit/1');
  });

  it('records urls without query strings, so tokens in a pasted link are not retained', () => {
    const reg = mk();
    reg.ingestSource(editor(), src({ url: 'https://services.synthetic-city.invalid/p?session=SECRET123' }));
    expect(JSON.stringify(reg.exportAudit(admin()))).not.toContain('SECRET123');
  });

  it('keeps the salt private: changing it changes every pseudonym', () => {
    const a = mk();
    const b = mk({ config: { ...DEFAULT_CONFIG, pseudonymSalt: 'another-synthetic-salt' } });
    a.ingestSource(editor(), src());
    b.ingestSource(editor(), src());
    expect(a._auditForTest()[0].actorRef).not.toBe(b._auditForTest()[0].actorRef);
  });

  it('fnv helper is stable', () => {
    expect(fnv1a64('abc')).toBe('e71fa2190541574b');
  });
});
