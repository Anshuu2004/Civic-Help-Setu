import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  MapProposalError,
  assessRisk,
  createProposalRegistry,
  findDuplicates,
  fnv1a64,
  haversineMeters,
  nameSimilarity,
  validateConfig,
  validateProposalInput,
} from './mapChangeProposalService.js';

// All fixtures below are SYNTHETIC. Names, ids and coordinates are invented for tests and
// do not describe any real place, person or office.
const FEATURES = [
  { id: 'F-001', kind: 'facility', name: 'Synthetic Ward Health Post', coordinates: { lat: 12.0, lng: 77.0 } },
  { id: 'F-002', kind: 'facility', name: 'Synthetic Community Hall', coordinates: { lat: 12.01, lng: 77.01 } },
  { id: 'R-001', kind: 'road', name: 'Synthetic Mill Road', coordinates: { lat: 12.02, lng: 77.02 } },
];
const resident = (id = 'res-1') => ({ id, role: 'resident' });
const rev = (id = 'rev-1') => ({ id, role: 'reviewer' });
const senior = (id = 'sen-1') => ({ id, role: 'senior_reviewer' });
const admin = (id = 'adm-1') => ({ id, role: 'admin' });

const clock = (start = Date.parse('2026-12-08T10:00:00Z')) => {
  let t = start;
  const fn = () => t;
  fn.advanceDays = (d) => {
    t += d * 86400000;
  };
  return fn;
};

const addInput = (over = {}) => ({
  kind: 'facility',
  action: 'add',
  coordinates: { lat: 12.05, lng: 77.05 },
  attributes: { name: 'Synthetic Reading Room', category: 'library' },
  source: { type: 'site_visit', note: 'Seen on a walk, signboard visible', observedOn: '2026-12-01' },
  ...over,
});

const mk = (opts = {}) => createProposalRegistry({ features: FEATURES, now: clock(), ...opts });

describe('validation', () => {
  it('accepts a well-formed add proposal and normalises it', () => {
    const r = validateProposalInput(addInput({ coordinates: { lat: 12.0500001, lng: 77.0500004 } }));
    expect(r.ok).toBe(true);
    expect(r.value.coordinates).toEqual({ lat: 12.05, lng: 77.05 });
  });

  it('rejects unknown top level fields, kinds and actions', () => {
    const r = validateProposalInput({ ...addInput(), kind: 'bridge', action: 'teleport', extra: 1 });
    const codes = r.errors.map((e) => `${e.field}:${e.code}`);
    expect(codes).toContain('kind:invalid');
    expect(codes).toContain('action:invalid');
    expect(codes).toContain('extra:unknown_field');
  });

  it('requires provenance', () => {
    const r = validateProposalInput(addInput({ source: undefined }));
    expect(r.errors).toContainEqual({ field: 'source', code: 'required' });
    const r2 = validateProposalInput(addInput({ source: { type: 'rumour', note: 'x' } }));
    expect(r2.errors).toContainEqual({ field: 'source.type', code: 'invalid' });
  });

  it('checks coordinate bounds, NaN and strings', () => {
    for (const bad of [{ lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: NaN, lng: 0 }, { lat: '12', lng: '77' }, null]) {
      expect(validateProposalInput(addInput({ coordinates: bad })).ok).toBe(false);
    }
    expect(validateProposalInput(addInput({ coordinates: { lat: 90, lng: -180 } })).ok).toBe(true);
  });

  it('blocks personal data in free text without echoing it', () => {
    const cases = ['call me on +91 98765 43210', 'write to someone@example.invalid', 'id 1234 5678 9012'];
    for (const text of cases) {
      const r = validateProposalInput(addInput({ source: { type: 'site_visit', note: text } }));
      expect(r.ok).toBe(false);
      expect(r.errors[0].code).toBe('pii_detected');
      expect(JSON.stringify(r)).not.toContain('example.invalid');
      expect(JSON.stringify(r)).not.toContain('98765');
    }
  });

  it('strips control and bidi characters and collapses whitespace', () => {
    const r = validateProposalInput(addInput({ attributes: { name: 'Synthetic\u202e   Hall\u0000 A' } }));
    expect(r.value.attributes.name).toBe('Synthetic Hall A');
  });

  it('rejects attributes outside the allow-list and prototype pollution keys', () => {
    const body = addInput();
    body.attributes = JSON.parse('{"name":"Synthetic X","__proto__":{"isAdmin":true},"ward":"7"}');
    const r = validateProposalInput(body);
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.code)).toContain('attribute_not_allowed');
    expect({}.isAdmin).toBeUndefined();
  });

  it('enforces length limits and target rules per action', () => {
    expect(validateProposalInput(addInput({ attributes: { name: 'x'.repeat(201) } })).errors[0].code).toBe('too_long');
    expect(validateProposalInput({ ...addInput(), action: 'update', coordinates: undefined }).errors.map((e) => e.field)).toContain('targetId');
    expect(validateProposalInput(addInput({ targetId: 'F-001' })).errors).toContainEqual({ field: 'targetId', code: 'not_allowed_for_add' });
    expect(validateProposalInput({ kind: 'facility', action: 'remove', targetId: 'F-001; DROP', source: addInput().source }).ok).toBe(false);
  });

  it('rejects non-object bodies', () => {
    for (const bad of [null, 'x', 5, []]) expect(validateProposalInput(bad).ok).toBe(false);
  });
});

describe('duplicate detection', () => {
  it('finds a near, similarly named feature and explains why', () => {
    const cand = { kind: 'facility', action: 'add', coordinates: { lat: 12.0002, lng: 77.0 }, attributes: { name: 'Synthetic Ward Health Post' } };
    const d = findDuplicates(cand, { features: FEATURES });
    expect(d[0].ref).toBe('F-001');
    expect(d[0].reasons.join(' ')).toMatch(/Within 75 m/);
    expect(d[0].score).toBeGreaterThan(0.7);
  });

  it('does not match a similar name that is far away, or a near feature with another name', () => {
    const far = { kind: 'facility', action: 'add', coordinates: { lat: 12.5, lng: 77.5 }, attributes: { name: 'Synthetic Ward Health Post' } };
    expect(findDuplicates(far, { features: FEATURES })).toEqual([]);
    const other = { kind: 'facility', action: 'add', coordinates: { lat: 12.0001, lng: 77.0 }, attributes: { name: 'Totally Different Library' } };
    expect(findDuplicates(other, { features: FEATURES })).toEqual([]);
  });

  it('never matches across kinds', () => {
    const cand = { kind: 'road', action: 'add', coordinates: { lat: 12.0, lng: 77.0 }, attributes: { name: 'Synthetic Ward Health Post' } };
    expect(findDuplicates(cand, { features: FEATURES })).toEqual([]);
  });

  it('is deterministic and independent of input order', () => {
    const cand = { kind: 'facility', action: 'add', coordinates: { lat: 12.0, lng: 77.0 }, attributes: { name: 'Synthetic Ward Health Post' } };
    const twin = { id: 'F-009', kind: 'facility', name: 'Synthetic Ward Health Post', coordinates: { lat: 12.0, lng: 77.0 } };
    const a = findDuplicates(cand, { features: [...FEATURES, twin] });
    const b = findDuplicates(cand, { features: [twin, ...FEATURES].reverse() });
    expect(a).toEqual(b);
    expect(a.map((m) => m.ref)).toEqual(['F-001', 'F-009']);
  });

  it('flags overlap with an open proposal but ignores rejected ones', () => {
    const reg = mk();
    reg.submit(resident('a'), addInput());
    const second = reg.submit(resident('b'), addInput());
    expect(reg.getInternal(rev(), second.id).duplicates[0].refKind).toBe('proposal');
    reg.review(rev(), 'MCP-000001', 'reject', 'Not verifiable');
    const third = reg.submit(resident('c'), addInput());
    expect(reg.getInternal(rev(), third.id).duplicates.map((d) => d.ref)).toEqual(['MCP-000002']);
  });

  it('name similarity ignores case, accents and punctuation', () => {
    expect(nameSimilarity('Caf\u00e9 Hall, Block-A', 'cafe hall block a')).toBe(1);
    expect(nameSimilarity('', 'x')).toBe(0);
  });

  it('scans 5,000 features quickly', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: `F-${i}`, kind: 'facility', name: `Synthetic ${i}`, coordinates: { lat: 12 + (i % 100) * 0.01, lng: 77 + Math.floor(i / 100) * 0.01 } }));
    const t0 = Date.now();
    findDuplicates({ kind: 'facility', coordinates: { lat: 12.5, lng: 77.2 }, attributes: { name: 'Synthetic 4' } }, { features: many });
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('risk assessment (advisory)', () => {
  const base = { kind: 'facility', action: 'add', source: { type: 'official_notice', note: 'n', ref: 'synthetic-ref' }, attributes: { name: 'x' } };

  it('low risk for a sourced add, with factors that sum to the score', () => {
    const r = assessRisk(base, {});
    expect(r.advisory).toBe(true);
    expect(r.band).toBe('low');
    expect(r.factors.reduce((s, f) => s + f.weight, 0)).toBeCloseTo(r.score, 3);
  });

  it('raises risk for removal, unofficial source and large moves, and requires senior review', () => {
    const r = assessRisk({ ...base, attributes: undefined, action: 'remove', source: { type: 'site_visit', note: 'n' } }, {});
    expect(r.factors.map((f) => f.code)).toEqual(['no_official_source', 'removal']);
    expect(r.requiresSeniorReview).toBe(true);
    const mv = assessRisk({ ...base, action: 'move', coordinates: { lat: 12.1, lng: 77.0 } }, { existingCoordinates: { lat: 12.0, lng: 77.0 } });
    expect(mv.factors.map((f) => f.code)).toContain('large_move');
    expect(mv.uncertainty).toBeLessThan(0.5);
  });

  it('reports higher uncertainty when evidence is thin', () => {
    const thin = assessRisk({ ...base, action: 'move', source: { type: 'site_visit', note: 'n' }, coordinates: { lat: 1, lng: 1 } }, {});
    const solid = assessRisk(base, {});
    expect(thin.uncertainty).toBeGreaterThan(solid.uncertainty);
  });

  it('does not depend on submitter, ward, locale or account age (fairness)', () => {
    const a = assessRisk({ ...base, submitterRef: 'u_new', ward: '3', locale: 'hi' }, {});
    const b = assessRisk({ ...base, submitterRef: 'u_old', ward: '9', locale: 'en' }, {});
    expect(a).toEqual(b);
  });

  it('caps an optional model signal and falls back on error or junk output', () => {
    const capped = assessRisk(base, {}, DEFAULT_CONFIG, () => ({ score: 1, label: 'synthetic-stub' }));
    expect(capped.score).toBeLessThanOrEqual(DEFAULT_CONFIG.riskWeights.scorerBlendCap);
    const boom = assessRisk(base, {}, DEFAULT_CONFIG, () => {
      throw new Error('model down');
    });
    expect(boom.fallback).toBe('scorer_error');
    expect(boom.score).toBe(assessRisk(base, {}).score);
    expect(assessRisk(base, {}, DEFAULT_CONFIG, () => ({ score: 7 })).fallback).toBe('scorer_invalid_output');
  });

  it('gives the scorer a copy, so it cannot mutate the proposal', () => {
    const p = { ...base };
    assessRisk(p, {}, DEFAULT_CONFIG, (x) => {
      x.action = 'remove';
      return { score: 0 };
    });
    expect(p.action).toBe('add');
  });
});

describe('workflow and roles', () => {
  it('needs two approvals from two distinct roles before a proposal is approved', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    reg.review(rev('r1'), id, 'approve');
    expect(reg.getInternal(rev(), id).state).toBe('in_review');
    reg.review(rev('r2'), id, 'approve');
    expect(reg.getInternal(rev(), id).state).toBe('in_review'); // two reviewers, same role
    reg.review(senior(), id, 'approve');
    expect(reg.getInternal(rev(), id).state).toBe('approved');
  });

  it('requires a senior approval for removals even with enough approvals', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), { kind: 'facility', action: 'remove', targetId: 'F-002', source: { type: 'official_notice', note: 'Closure notice seen', ref: 'synthetic-notice-1' } });
    reg.review(rev('r1'), id, 'approve');
    reg.review(rev('r2'), id, 'approve');
    reg.review(rev('r3'), id, 'approve');
    expect(reg.getInternal(rev(), id).state).toBe('in_review');
    reg.review(senior(), id, 'approve');
    expect(reg.getInternal(rev(), id).state).toBe('approved');
  });

  it('enforces least privilege', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    expect(() => reg.review(resident('x'), id, 'approve')).toThrowError(/may not review/);
    expect(() => reg.apply(rev(), id)).toThrowError(MapProposalError);
    expect(() => reg.getInternal(resident('x'), id)).toThrowError(/may not viewInternal/);
    expect(() => reg.exportAudit(rev())).toThrowError(/may not exportAudit/);
    expect(() => reg.setConfig(senior(), { ...DEFAULT_CONFIG, version: '2.0.0' })).toThrowError(/may not configure/);
    expect(() => reg.submit({ id: '', role: 'resident' }, addInput())).toThrowError(/valid actor/);
    expect(() => reg.submit({ id: 'a', role: 'god' }, addInput())).toThrowError(/valid actor/);
  });

  it('blocks self review and double review', () => {
    const reg = mk();
    const { id } = reg.submit(rev('same'), addInput());
    expect(() => reg.review(rev('same'), id, 'approve')).toThrowError(/own proposal/);
    reg.review(rev('r1'), id, 'approve');
    expect(() => reg.review(rev('r1'), id, 'approve')).toThrowError(/once per round/);
  });

  it('requires a reason for reject and request_info, and rejects unknown decisions', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    expect(() => reg.review(rev(), id, 'reject')).toThrowError(/reason/);
    expect(() => reg.review(rev(), id, 'reject', 'call 9876543210')).toThrowError(/reason/);
    expect(() => reg.review(rev(), id, 'maybe', 'x')).toThrowError(/Unknown decision/);
  });

  it('request_info lets only the submitter respond, then reopens review with cleared approvals', () => {
    const reg = mk();
    const { id } = reg.submit(resident('res-1'), addInput());
    reg.review(rev('r1'), id, 'approve');
    reg.review(rev('r2'), id, 'request_info', 'Please add a source reference');
    expect(reg.getPublic(id).state).toBe('needs_info');
    expect(() => reg.respond(resident('other'), id, addInput())).toThrowError(/Only the submitter/);
    reg.respond(resident('res-1'), id, addInput({ source: { type: 'official_notice', note: 'Notice found', ref: 'synthetic-ref-7' } }));
    const p = reg.getInternal(rev(), id);
    expect(p.state).toBe('in_review');
    expect(p.approvals).toEqual([]);
    expect(p.source.ref).toBe('synthetic-ref-7');
  });

  it('rate limits open proposals per submitter and is idempotent on clientRequestId', () => {
    const reg = mk({ config: { ...DEFAULT_CONFIG, maxOpenPerSubmitter: 2 } });
    const a = reg.submit(resident(), addInput({ clientRequestId: 'req-00000001', coordinates: { lat: 13, lng: 77 } }));
    const again = reg.submit(resident(), addInput({ clientRequestId: 'req-00000001', coordinates: { lat: 13, lng: 77 } }));
    expect(again.id).toBe(a.id);
    reg.submit(resident(), addInput({ coordinates: { lat: 14, lng: 77 } }));
    expect(() => reg.submit(resident(), addInput({ coordinates: { lat: 15, lng: 77 } }))).toThrowError(/Too many/);
    expect(reg.submit(resident('someone-else'), addInput({ coordinates: { lat: 16, lng: 77 } })).id).toBe('MCP-000003');
  });

  it('rejects unknown targets and kind mismatches', () => {
    const reg = mk();
    const src = addInput().source;
    expect(() => reg.submit(resident(), { kind: 'facility', action: 'remove', targetId: 'F-404', source: src })).toThrowError(/does not exist/);
    expect(() => reg.submit(resident(), { kind: 'road', action: 'remove', targetId: 'F-001', source: src })).toThrowError(/different kind/);
  });

  it('refuses transitions that skip a state', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    expect(() => reg.apply(admin(), id)).toThrowError(/state in_review/);
    expect(() => reg.appeal(resident(), id, 'x')).toThrowError(/state in_review/);
    expect(() => reg.rollback(admin(), id, 'x')).toThrowError(/state in_review/);
  });
});

describe('appeal, override, apply and rollback', () => {
  const rejected = (reg) => {
    const { id } = reg.submit(resident('res-1'), addInput());
    reg.review(rev('r1'), id, 'reject', 'Could not verify the location');
    return id;
  };

  it('lets the submitter appeal within the window and a different senior decide', () => {
    const t = clock();
    const reg = mk({ now: t });
    const id = rejected(reg);
    expect(() => reg.appeal(resident('other'), id, 'I disagree')).toThrowError(/Only the submitter/);
    reg.appeal(resident('res-1'), id, 'I can add a photo reference');
    expect(() => reg.decideAppeal(senior('r1'), id, 'overturn', 'ok')).toThrowError(/not handled/);
    reg.decideAppeal(senior('sen-9'), id, 'overturn', 'Evidence is sufficient on second look');
    const p = reg.getInternal(rev(), id);
    expect(p.state).toBe('in_review');
    expect(p.appeal.outcome).toBe('overturn');
  });

  it('upholds an appeal back to rejected and closes the window after 14 days', () => {
    const t = clock();
    const reg = mk({ now: t });
    const id = rejected(reg);
    reg.appeal(resident('res-1'), id, 'Please reconsider');
    reg.decideAppeal(admin(), id, 'uphold', 'Source still not verifiable');
    expect(reg.getPublic(id).state).toBe('rejected');
    t.advanceDays(15);
    expect(() => reg.appeal(resident('res-1'), id, 'again')).toThrowError(/window has closed/);
  });

  it('allows an admin override only with a reason, and audits it', () => {
    const reg = mk();
    const id = rejected(reg);
    expect(() => reg.override(senior(), id, 'approved', 'x')).toThrowError(/may not override/);
    expect(() => reg.override(admin(), id, 'approved', '')).toThrowError(/reason/);
    reg.override(admin(), id, 'approved', 'Confirmed with the ward office by phone');
    expect(reg.getPublic(id).state).toBe('approved');
    expect(reg.exportAudit(admin()).entries.some((e) => e.type === 'proposal.override')).toBe(true);
  });

  const approve = (reg, id) => {
    reg.review(rev('r1'), id, 'approve');
    reg.review(senior('s1'), id, 'approve');
  };

  it('applies an update as a before/after change with provenance, then rolls it back', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), { kind: 'facility', action: 'update', targetId: 'F-002', attributes: { openingHours: '09:00 to 17:00' }, source: { type: 'published_dataset', note: 'Synthetic dataset row', ref: 'synthetic-ds-1' } });
    approve(reg, id);
    const change = reg.apply(admin(), id);
    expect(change.before.name).toBe('Synthetic Community Hall');
    expect(change.after.openingHours).toBe('09:00 to 17:00');
    expect(change.provenance.source.ref).toBe('synthetic-ds-1');
    expect(reg.currentFeature('F-002').openingHours).toBe('09:00 to 17:00');
    const back = reg.rollback(admin(), id, 'Wrong hours reported by a second source');
    expect(back.restored.openingHours).toBeUndefined();
    expect(reg.currentFeature('F-002').openingHours).toBeUndefined();
    expect(reg.getPublic(id).state).toBe('rolled_back');
  });

  it('applies an add and a remove, and rollback undoes both', () => {
    const reg = mk();
    const add = reg.submit(resident('a'), addInput());
    approve(reg, add.id);
    const c = reg.apply(admin(), add.id);
    expect(reg.currentFeature(c.featureId).name).toBe('Synthetic Reading Room');
    reg.rollback(admin(), add.id, 'Added by mistake');
    expect(reg.currentFeature(c.featureId)).toBeNull();

    const rm = reg.submit(resident('b'), { kind: 'facility', action: 'remove', targetId: 'F-001', source: { type: 'official_notice', note: 'Closure notice', ref: 'synthetic-n' } });
    approve(reg, rm.id);
    reg.apply(admin(), rm.id);
    expect(reg.currentFeature('F-001')).toBeNull();
    reg.rollback(admin(), rm.id, 'Notice was withdrawn');
    expect(reg.currentFeature('F-001').name).toBe('Synthetic Ward Health Post');
  });

  it('never mutates the caller-supplied feature list', () => {
    const copy = JSON.parse(JSON.stringify(FEATURES));
    const reg = mk();
    const { id } = reg.submit(resident(), { kind: 'facility', action: 'remove', targetId: 'F-001', source: { type: 'official_notice', note: 'n', ref: 'r' } });
    approve(reg, id);
    reg.apply(admin(), id);
    expect(FEATURES).toEqual(copy);
  });
});

describe('versioned configuration and rollback', () => {
  it('validates configuration and refuses weakened review rules', () => {
    expect(validateConfig(DEFAULT_CONFIG).ok).toBe(true);
    expect(validateConfig({ ...DEFAULT_CONFIG, requiredApprovals: 1 }).errors).toContain('requiredApprovals_min_2');
    expect(validateConfig({ ...DEFAULT_CONFIG, requiredDistinctRoles: 3 }).errors).toContain('distinct_roles_exceed_approvals');
    expect(validateConfig({ ...DEFAULT_CONFIG, version: 'latest' }).errors).toContain('version_invalid');
    expect(() => createProposalRegistry({ config: { ...DEFAULT_CONFIG, requiredApprovals: 0 } })).toThrowError(MapProposalError);
  });

  it('switches versions, records the version on each proposal and rolls back', () => {
    const reg = mk();
    const a = reg.submit(resident('a'), addInput());
    reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0', duplicateRadiusM: { facility: 200, road: 40, service: 75 } });
    const b = reg.submit(resident('b'), addInput({ coordinates: { lat: 12.0015, lng: 77.0 }, attributes: { name: 'Synthetic Ward Health Post' } }));
    expect(reg.getInternal(rev(), a.id).duplicates).toEqual([]);
    expect(reg.getInternal(rev(), b.id).duplicates.map((d) => d.ref)).toContain('F-001');
    expect(() => reg.setConfig(admin(), { ...DEFAULT_CONFIG, version: '1.1.0' })).toThrowError(/immutable/);
    reg.rollbackConfig(admin(), '1.0.0');
    expect(reg.config.version).toBe('1.0.0');
    expect(reg.configVersions()).toEqual(['1.0.0', '1.1.0']);
    expect(() => reg.rollbackConfig(admin(), '9.9.9')).toThrowError(/No such/);
  });
});

describe('audit history and privacy', () => {
  it('hash-chains every action and detects tampering', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    reg.review(rev(), id, 'reject', 'Cannot verify');
    expect(reg.verifyAudit()).toMatchObject({ ok: true, entries: 2 });
    reg._auditForTest()[0].data.riskBand = 'low-edited';
    expect(reg.verifyAudit()).toEqual({ ok: false, brokenAt: 1 });
  });

  it('detects a deleted entry', () => {
    const reg = mk();
    reg.submit(resident('a'), addInput());
    reg.submit(resident('b'), addInput({ coordinates: { lat: 14, lng: 77 } }));
    reg.submit(resident('c'), addInput({ coordinates: { lat: 15, lng: 77 } }));
    reg._auditForTest().splice(1, 1);
    expect(reg.verifyAudit().ok).toBe(false);
  });

  it('is deterministic for the same inputs and clock', () => {
    const run = () => {
      const reg = mk();
      const { id } = reg.submit(resident(), addInput());
      reg.review(rev(), id, 'reject', 'Cannot verify');
      return reg.verifyAudit().head;
    };
    expect(run()).toBe(run());
  });

  it('keeps raw actor ids and the submitter reference out of public views and exports', () => {
    const reg = mk();
    const { id } = reg.submit(resident('raw-resident-id-777'), addInput());
    reg.review(rev('raw-reviewer-id-888'), id, 'approve');
    const pub = JSON.stringify(reg.getPublic(id));
    expect(pub).not.toMatch(/raw-resident-id-777|submitterRef|u_[0-9a-f]{12}/);
    const exp = JSON.stringify(reg.exportAudit(senior()));
    expect(exp).not.toMatch(/raw-resident-id-777|raw-reviewer-id-888/);
    expect(exp).toMatch(/u_[0-9a-f]{12}/);
    expect(JSON.stringify(reg.getInternal(rev(), id))).not.toContain('raw-resident-id-777');
  });

  it('uses a salted pseudonym, so changing the salt changes every reference', () => {
    const a = mk();
    const b = mk({ config: { ...DEFAULT_CONFIG, pseudonymSalt: 'another-synthetic-salt' } });
    a.submit(resident(), addInput());
    b.submit(resident(), addInput());
    expect(a._auditForTest()[0].actorRef).not.toBe(b._auditForTest()[0].actorRef);
  });

  it('does not store free text from reviewers in the audit data', () => {
    const reg = mk();
    const { id } = reg.submit(resident(), addInput());
    reg.review(rev(), id, 'reject', 'Looks wrong to me');
    expect(JSON.stringify(reg.exportAudit(admin()))).not.toContain('Looks wrong to me');
  });

  it('records the export itself and verifies in the export header', () => {
    const reg = mk();
    reg.submit(resident(), addInput());
    const exp = reg.exportAudit(admin());
    expect(exp.verification.ok).toBe(true);
    expect(exp.entries.at(-1).type).toBe('audit.exported');
    expect(exp.schema).toBe('map-change-audit/1');
  });
});

describe('helpers', () => {
  it('haversine and fnv are stable', () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111194.9, 0);
    expect(fnv1a64('abc')).toBe('e71fa2190541574b');
    expect(fnv1a64('abc')).toBe(fnv1a64('abc'));
  });
});
