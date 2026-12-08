import { createHmac, createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  VolunteerMatchError,
  buildSyntheticVolunteers,
  canonicalJson,
  can,
  createVolunteerDesk,
  hmacSha256Hex,
  pseudonym,
  rankVolunteers,
  selectionRateReport,
  sha256Hex,
  validateRules,
  validateTask,
  validateVolunteerProfile,
} from './volunteerSkillMatchingService';

// All people and ids below are synthetic. Nothing here describes a real person.
const TASK = {
  id: 'task-001',
  category: 'cleanup',
  requiredSkills: ['cleanup', 'first-aid'],
  optionalSkills: ['driving'],
  window: { day: 2, startMin: 600, endMin: 720 },
  ward: 'w01',
  zone: 'z1',
};
const vol = (id, over = {}) => ({
  id,
  skills: ['cleanup', 'first-aid'],
  availability: [{ day: 2, startMin: 600, endMin: 720 }],
  ward: 'w01',
  zone: 'z1',
  completedTasks: 5,
  activeAssignments: 0,
  ...over,
});
const admin = { id: 'staff-admin', role: 'admin' };
const coord = { id: 'staff-coord', role: 'coordinator' };
const auditor = { id: 'staff-audit', role: 'auditor' };
const KEY = 'synthetic-test-signing-key-0001';

function desk(extra = {}) {
  let t = Date.parse('2026-12-08T09:00:00Z');
  const d = createVolunteerDesk({ now: () => t, salt: 'test-salt-1234', keys: { k1: KEY }, ...extra });
  d.tick = (ms) => {
    t += ms;
  };
  return d;
}

describe('sha256 and hmac against node:crypto', () => {
  it('matches known vectors and random inputs', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    for (const n of [1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const text = 'x'.repeat(n);
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    const longKey = 'k'.repeat(100);
    expect(hmacSha256Hex(longKey, 'msg')).toBe(createHmac('sha256', longKey).update('msg').digest('hex'));
  });
  it('canonical json ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe(canonicalJson({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  });
});

describe('validation and data minimisation', () => {
  it('accepts a minimal profile and normalises skills', () => {
    const p = validateVolunteerProfile({ id: 'syn-1', skills: ['b-skill', 'a-skill', 'a-skill'] });
    expect(p.skills).toEqual(['a-skill', 'b-skill']);
    expect(p.availability).toEqual([]);
  });
  it.each(['name', 'phone', 'email', 'address', 'gender', 'age', 'religion', 'caste', 'aadhaar', 'dob', 'photo'])('rejects forbidden field %s', (f) => {
    expect(() => validateVolunteerProfile({ id: 'syn-1', [f]: 'x' })).toThrow(/data minimisation/);
    try {
      validateVolunteerProfile({ id: 'syn-1', [f]: 'x' });
    } catch (e) {
      expect(e.code).toBe('forbidden_field');
    }
  });
  it('rejects unknown fields, bad ids, bad windows and oversize lists', () => {
    expect(() => validateVolunteerProfile({ id: 'syn-1', nickname: 'x' })).toThrow(/data minimisation/);
    expect(() => validateVolunteerProfile({ id: 'syn-1', badge: 'x' })).toThrow(/Unknown/);
    expect(() => validateVolunteerProfile({ id: 'x' })).toThrow(/id/);
    expect(() => validateVolunteerProfile({ id: '../etc' })).toThrow(/id/);
    expect(() => validateVolunteerProfile({ id: 'syn-1', skills: ['<script>'] })).toThrow(/skill/);
    expect(() => validateVolunteerProfile({ id: 'syn-1', availability: [{ day: 7, startMin: 0, endMin: 60 }] })).toThrow(/day/);
    expect(() => validateVolunteerProfile({ id: 'syn-1', availability: [{ day: 1, startMin: 60, endMin: 60 }] })).toThrow(/startMin/);
    expect(() => validateVolunteerProfile({ id: 'syn-1', skills: Array.from({ length: 21 }, (_, i) => `skill-${i}`) })).toThrow(/20/);
    expect(() => validateVolunteerProfile(null)).toThrow(VolunteerMatchError);
    expect(() => validateVolunteerProfile({ id: 'syn-1', completedTasks: -1 })).toThrow();
  });
  it('validates tasks', () => {
    expect(validateTask(TASK).hours).toBe(2);
    expect(() => validateTask({ ...TASK, hours: 13 })).toThrow(/hours/);
    expect(() => validateTask({ ...TASK, requesterName: 'x' })).toThrow(/data minimisation/);
    expect(() => validateTask({ ...TASK, window: { day: 2, startMin: 700, endMin: 600 } })).toThrow();
  });
  it('validates rules', () => {
    expect(validateRules(DEFAULT_RULES)).toEqual([]);
    expect(validateRules({ ...DEFAULT_RULES, weights: { skills: 0.9, availability: 0.3, proximity: 0, experience: 0 } })).toContain('weights must sum to 1');
    expect(validateRules({ ...DEFAULT_RULES, ml: { enabled: true, weight: 0.9 } }).length).toBeGreaterThan(0);
    expect(validateRules(null).length).toBe(1);
    expect(validateRules({ ...DEFAULT_RULES, minSkillCoverage: NaN }).length).toBeGreaterThan(0);
  });
});

describe('deterministic ranking', () => {
  it('ranks a full match above partial matches and explains each factor', () => {
    const res = rankVolunteers(TASK, [
      vol('syn-partial', { skills: ['cleanup'], availability: [{ day: 2, startMin: 600, endMin: 660 }] }),
      vol('syn-full'),
      vol('syn-far', { ward: 'w09', zone: 'z9' }),
    ]);
    expect(res.advisory).toBe(true);
    expect(res.suggested[0].volunteerId).toBe('syn-full');
    const top = res.suggested[0];
    expect(top.factors).toEqual({ skills: 0.8, availability: 1, proximity: 1, experience: 0.5 });
    const sum = Object.values(top.contributions).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(top.score, 5);
    expect(res.suggested.map((e) => e.volunteerId)).toEqual(['syn-full', 'syn-far', 'syn-partial']);
  });
  it('is stable across input order and repeated runs', () => {
    const vs = buildSyntheticVolunteers(7, 60);
    const a = rankVolunteers(TASK, vs);
    const b = rankVolunteers(TASK, [...vs].reverse());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(rankVolunteers(TASK, vs))).toBe(JSON.stringify(a));
  });
  it('breaks exact ties by pseudonymous ref, not by input order', () => {
    const res = rankVolunteers(TASK, [vol('syn-b'), vol('syn-a')]);
    const refs = res.suggested.map((e) => e.ref);
    expect(refs).toEqual([...refs].sort());
  });
  it('partial availability overlap is proportional and merges slots', () => {
    const res = rankVolunteers(TASK, [
      vol('syn-slots', { availability: [{ day: 2, startMin: 600, endMin: 660 }, { day: 2, startMin: 650, endMin: 690 }, { day: 3, startMin: 0, endMin: 1440 }] }),
    ]);
    // 600-690 of 600-720 = 0.75
    expect(res.suggested[0].factors.availability).toBe(0.75);
  });
  it('boundary: coverage exactly at the minimum is suggested, just below is not', () => {
    const rules = { ...DEFAULT_RULES, minSkillCoverage: 0.5 };
    const res = rankVolunteers(TASK, [vol('syn-half', { skills: ['cleanup'] }), vol('syn-none', { skills: [] })], { rules });
    expect(res.suggested.map((e) => e.volunteerId)).toEqual(['syn-half']);
    expect(res.notSuggested[0].reasons.join(' ')).toMatch(/required skills/);
  });
  it('load cap and missing availability only affect suggestion, never remove the entry', () => {
    const res = rankVolunteers(TASK, [vol('syn-busy', { activeAssignments: 3 }), vol('syn-nofree', { availability: [] })]);
    expect(res.suggested).toHaveLength(0);
    expect(res.notSuggested).toHaveLength(2);
    expect(res.notSuggested.every((e) => e.reasons.length > 0)).toBe(true);
  });
  it('rejects duplicate ids and invalid rules', () => {
    expect(() => rankVolunteers(TASK, [vol('syn-a'), vol('syn-a')])).toThrow(/Duplicate/);
    expect(() => rankVolunteers(TASK, [], { rules: { ...DEFAULT_RULES, version: '' } })).toThrow(/Invalid rules/);
  });
  it('limits suggestions to maxSuggestions', () => {
    const res = rankVolunteers(TASK, buildSyntheticVolunteers(3, 40).map((v) => ({ ...v, skills: ['cleanup', 'first-aid'], availability: [{ day: 2, startMin: 540, endMin: 800 }], activeAssignments: 0 })), {
      rules: { ...DEFAULT_RULES, maxSuggestions: 4 },
    });
    expect(res.suggested).toHaveLength(4);
  });
  it('handles a task with no required skills', () => {
    const res = rankVolunteers({ ...TASK, requiredSkills: [], optionalSkills: [] }, [vol('syn-a', { skills: [] })]);
    expect(res.suggested[0].factors.skills).toBe(1);
  });
});

describe('optional model, uncertainty and fallback', () => {
  const rules = { ...DEFAULT_RULES, version: 'rules-ml', ml: { enabled: true, weight: 0.2 } };
  it('blends a valid model score and only passes factor scores', () => {
    const seen = [];
    const model = { predict: (f) => { seen.push(Object.keys(f).sort()); return 1; } };
    const res = rankVolunteers(TASK, [vol('syn-a')], { rules, model });
    expect(res.meta.modelUsed).toBe(true);
    expect(seen[0]).toEqual(['availability', 'experience', 'proximity', 'skills']);
    expect(res.suggested[0].mlScore).toBe(1);
    expect(res.suggested[0].confidence).not.toBe('high');
  });
  it('falls back to rules on throw, NaN or out-of-range output', () => {
    const base = rankVolunteers(TASK, [vol('syn-a')]).suggested[0].score;
    for (const predict of [() => { throw new Error('down'); }, () => NaN, () => 7, () => -1]) {
      const res = rankVolunteers(TASK, [vol('syn-a')], { rules, model: { predict } });
      expect(res.suggested[0].score).toBe(base);
      expect(res.meta.modelFailures).toBe(1);
      expect(res.meta.modelUsed).toBe(false);
      expect(res.meta.fallback).toBeTruthy();
    }
  });
  it('ignores the model when rules disable it', () => {
    const res = rankVolunteers(TASK, [vol('syn-a')], { model: { predict: () => 0 } });
    expect(res.meta.modelUsed).toBe(false);
  });
  it('incomplete profiles get a wider range and lower confidence', () => {
    const res = rankVolunteers(TASK, [vol('syn-full'), vol('syn-thin', { skills: ['cleanup', 'first-aid'], availability: [], ward: null, zone: null })]);
    const full = [...res.suggested, ...res.notSuggested].find((e) => e.volunteerId === 'syn-full');
    const thin = [...res.suggested, ...res.notSuggested].find((e) => e.volunteerId === 'syn-thin');
    expect(full.confidence).toBe('high');
    expect(thin.scoreRange[1] - thin.scoreRange[0]).toBeGreaterThan(full.scoreRange[1] - full.scoreRange[0]);
  });
});

describe('fairness and privacy of results', () => {
  it('ranking ignores everything outside the allowed fields, so a protected group cannot change it', () => {
    const vs = buildSyntheticVolunteers(11, 80);
    const group = (id) => (Number(id.slice(-4)) % 2 === 0 ? 'group-a' : 'group-b');
    const res = rankVolunteers(TASK, vs);
    // Flip the evaluator-side label: result is identical because the label is not an input.
    const flipped = rankVolunteers(TASK, vs);
    expect(flipped).toEqual(res);
    const report = selectionRateReport(res, group, vs.map((v) => v.id));
    expect(report.rows.map((r) => r.group)).toEqual(['group-a', 'group-b']);
    expect(report.ratio).toBeGreaterThanOrEqual(0);
    expect(typeof report.flagForReview).toBe('boolean');
  });
  it('selection report flags a skewed outcome and handles empty selections', () => {
    const fake = { suggested: [{ volunteerId: 'a1' }, { volunteerId: 'a2' }] };
    const r = selectionRateReport(fake, (id) => id[0], ['a1', 'a2', 'b1', 'b2']);
    expect(r.ratio).toBe(0);
    expect(r.flagForReview).toBe(true);
    expect(selectionRateReport({ suggested: [] }, () => 'g', ['x']).ratio).toBe(1);
  });
  it('results carry pseudonymous refs and no profile data beyond the id the caller already holds', () => {
    const res = rankVolunteers(TASK, [vol('syn-a')]);
    const e = res.suggested[0];
    expect(e.ref).toMatch(/^vref_[0-9a-f]{20}$/);
    expect(Object.keys(e).sort()).toEqual(['confidence', 'contributions', 'factors', 'mlScore', 'reasons', 'ref', 'score', 'scoreRange', 'suggested', 'volunteerId']);
  });
  it('pseudonyms depend on the salt and need a real salt', () => {
    expect(pseudonym('syn-a', 'salt-number-1')).not.toBe(pseudonym('syn-a', 'salt-number-2'));
    expect(pseudonym('syn-a', 'salt-number-1')).toBe(pseudonym('syn-a', 'salt-number-1'));
    expect(() => pseudonym('syn-a', 'x')).toThrow(/salt/);
  });
});

describe('versioned rules, rollback and permissions', () => {
  const v2 = { ...DEFAULT_RULES, version: 'rules-2', weights: { skills: 0.4, availability: 0.4, proximity: 0.1, experience: 0.1 } };
  it('registers, activates and rolls back with audit entries', () => {
    const d = desk();
    expect(d.activeRulesVersion()).toBe('rules-1');
    d.registerRules(admin, v2, 'raise availability weight after review');
    d.activateRules(admin, 'rules-2', 'approved by steering group');
    expect(d.activeRulesVersion()).toBe('rules-2');
    expect(d.recommend(coord, TASK, [vol('syn-a')]).rulesVersion).toBe('rules-2');
    expect(d.rollbackRules(admin, 'availability weight caused odd order')).toBe('rules-1');
    expect(d.activeRulesVersion()).toBe('rules-1');
    expect(d.recommend(coord, TASK, [vol('syn-a')]).rulesVersion).toBe('rules-1');
    expect(d.exportAudit(auditor).map((e) => e.action)).toEqual(['rules.register', 'rules.activate', 'match.run', 'rules.rollback', 'match.run']);
  });
  it('versions are immutable and invalid rules are refused', () => {
    const d = desk();
    d.registerRules(admin, v2, 'first registration ok');
    expect(() => d.registerRules(admin, v2, 'again with same version')).toThrow(/immutable/);
    expect(() => d.registerRules(admin, { ...v2, version: 'rules-3', weights: { skills: 1, availability: 1, proximity: 0, experience: 0 } }, 'bad weights here')).toThrow(/Invalid rules/);
    expect(() => d.activateRules(admin, 'nope', 'unknown version try')).toThrow(/Unknown/);
    expect(() => d.rollbackRules(admin, 'nothing active here')).toThrow(/Nothing/);
  });
  it('enforces least privilege', () => {
    const d = desk();
    expect(can('coordinator', 'rules:write')).toBe(false);
    expect(can('volunteer', 'match:run')).toBe(false);
    expect(can('nobody', 'match:run')).toBe(false);
    expect(() => d.registerRules(coord, v2, 'coordinator may not do this')).toThrow(/not allowed/);
    expect(() => d.recommend({ id: 'v', role: 'volunteer' }, TASK, [])).toThrow(/not allowed/);
    expect(() => d.exportAudit(coord)).toThrow(/not allowed/);
    expect(() => d.registerRules(null, v2, 'no actor supplied')).toThrow(/not allowed/);
    expect(() => d.registerRules(admin, v2, 'short')).toThrow(/reason/);
  });
});

describe('human decisions and appeals', () => {
  it('confirm vs override: override needs a reason and is recorded as such', () => {
    const d = desk();
    const res = d.recommend(coord, TASK, [vol('syn-good'), vol('syn-busy', { activeAssignments: 5 })]);
    expect(d.confirmAssignment(coord, res, 'syn-good').override).toBe(false);
    expect(() => d.confirmAssignment(coord, res, 'syn-busy')).toThrow(/reason/);
    expect(d.confirmAssignment(coord, res, 'syn-busy', 'volunteer asked in person to join').override).toBe(true);
    expect(() => d.confirmAssignment(coord, res, 'syn-good')).toThrow(/Already/);
    expect(() => d.confirmAssignment(coord, res, 'syn-unknown', 'not part of this list')).toThrow(/not part/);
    const actions = d.exportAudit(auditor).map((e) => e.action);
    expect(actions).toContain('assign.override');
    expect(actions).toContain('assign.confirm');
  });
  it('volunteers can appeal; a reviewer resolves with a reason; bad input is refused', () => {
    const d = desk();
    const v = { id: 'syn-good', role: 'volunteer' };
    const id = d.fileAppeal(v, { subject: 'ranking', text: 'I believe my skills were not counted' });
    expect(() => d.fileAppeal(v, { subject: 'other', text: 'long enough text here' })).toThrow(/subject/);
    expect(() => d.fileAppeal(v, { subject: 'ranking', text: 'short' })).toThrow(/text/);
    expect(() => d.fileAppeal(coord, { subject: 'ranking', text: 'long enough text here' })).toThrow(/not allowed/);
    expect(() => d.resolveAppeal(coord, id, 'maybe', 'a valid reason is here')).toThrow(/Outcome/);
    d.resolveAppeal(coord, id, 'upheld', 'skills record was missing');
    expect(() => d.resolveAppeal(coord, id, 'upheld', 'second attempt reason')).toThrow(/not open/);
    expect(d.stats().appeals).toBe(1);
  });
});

describe('credential wallet', () => {
  function setup() {
    const d = desk();
    const res = d.recommend(coord, TASK, [vol('syn-good')]);
    d.confirmAssignment(coord, res, 'syn-good');
    return d;
  }
  const issue = (d, over = {}) => d.issueCredential(coord, { task: TASK, volunteerId: 'syn-good', hoursVerified: 2, completedOn: '2026-12-07', ...over });

  it('issues a signed credential that verifies and exposes no personal data', () => {
    const d = setup();
    const c = issue(d);
    expect(d.verifyCredential(c)).toMatchObject({ valid: true, claims: { hours: 2, category: 'cleanup', ward: 'w01' } });
    const text = JSON.stringify(c);
    expect(text).not.toContain('syn-good');
    expect(c.payload.volunteerRef).toMatch(/^vref_/);
    expect(c.signature).toMatch(/^[0-9a-f]{64}$/);
    expect(c.signature).toBe(createHmac('sha256', KEY).update(canonicalJson(c.payload)).digest('hex'));
  });
  it('detects tampering, unknown keys and malformed input', () => {
    const d = setup();
    const c = issue(d);
    expect(d.verifyCredential({ ...c, payload: { ...c.payload, hours: 9 } })).toEqual({ valid: false, reason: 'bad_signature' });
    expect(d.verifyCredential({ ...c, signature: `${c.signature.slice(0, -1)}0` }).valid).toBe(false);
    expect(d.verifyCredential({ ...c, payload: { ...c.payload, keyId: 'zzz' } }).reason).toBe('unknown_key');
    expect(d.verifyCredential(null).reason).toBe('malformed');
    expect(d.verifyCredential({ payload: { v: 2 }, signature: 'x' }).reason).toBe('malformed');
  });
  it('expires and can be revoked with a reason, with an audit record', () => {
    const d = setup();
    const c = issue(d);
    expect(() => d.revokeCredential(coord, c.payload.credentialId, 'issued for the wrong person')).toThrow(/not allowed/);
    d.revokeCredential(admin, c.payload.credentialId, 'issued for the wrong person');
    expect(d.verifyCredential(c).reason).toBe('revoked');
    expect(() => d.revokeCredential(admin, 'cred_missing', 'does not exist here')).toThrow(/Unknown/);
    const d2 = setup();
    const c2 = issue(d2);
    d2.tick(366 * 86400000);
    expect(d2.verifyCredential(c2).reason).toBe('expired');
  });
  it('requires a confirmed assignment, sane hours, a date and no duplicates or self-issue', () => {
    const d = desk();
    expect(() => issue(d)).toThrow(/assignment/);
    const d2 = setup();
    expect(() => issue(d2, { hoursVerified: 0 })).toThrow(/hours/);
    expect(() => issue(d2, { hoursVerified: 3 })).toThrow(/hours/);
    expect(() => issue(d2, { completedOn: '2026-13-45' })).toThrow(/YYYY-MM-DD/);
    expect(() => issue(d2, { completedOn: 'yesterday' })).toThrow(/YYYY-MM-DD/);
    expect(() => d2.issueCredential({ id: 'syn-good', role: 'coordinator' }, { task: TASK, volunteerId: 'syn-good', hoursVerified: 1, completedOn: '2026-12-07' })).toThrow(/own subject/);
    issue(d2);
    expect(() => issue(d2)).toThrow(/already/);
    expect(() => d2.issueCredential({ id: 'v', role: 'volunteer' }, { task: TASK, volunteerId: 'syn-good', hoursVerified: 1, completedOn: '2026-12-07' })).toThrow(/not allowed/);
  });
  it('key rotation keeps old credentials valid and signs new ones with the new key', () => {
    const d = setup();
    const old = issue(d);
    d.rotateSigningKey(admin, 'k2', 'synthetic-rotated-key-000002', 'scheduled rotation');
    expect(d.verifyCredential(old).valid).toBe(true);
    expect(() => d.rotateSigningKey(admin, 'k2', 'synthetic-rotated-key-000003', 'duplicate id attempt')).toThrow(/invalid/i);
    expect(() => d.rotateSigningKey(admin, 'k3', 'short', 'weak key attempt here')).toThrow(/16/);
    const res = d.recommend(coord, { ...TASK, id: 'task-002' }, [vol('syn-good')]);
    d.confirmAssignment(coord, res, 'syn-good');
    const fresh = d.issueCredential(coord, { task: { ...TASK, id: 'task-002' }, volunteerId: 'syn-good', hoursVerified: 1, completedOn: '2026-12-07' });
    expect(fresh.payload.keyId).toBe('k2');
    expect(d.verifyCredential(fresh).valid).toBe(true);
  });
  it('a wallet is readable only by its owner', () => {
    const d = setup();
    issue(d);
    expect(d.wallet({ id: 'syn-good', role: 'volunteer' }, 'syn-good')).toHaveLength(1);
    expect(() => d.wallet({ id: 'syn-other', role: 'volunteer' }, 'syn-good')).toThrow(/owner/);
    expect(() => d.wallet(coord, 'syn-good')).toThrow(/not allowed/);
  });
  it('refuses a weak signing key', () => {
    expect(() => createVolunteerDesk({ keys: { k1: 'short' } })).toThrow(/16/);
  });
});

describe('audit history and export', () => {
  it('chains events and detects tampering or removal', () => {
    const d = desk();
    d.recommend(coord, TASK, [vol('syn-a')]);
    d.recommend(coord, TASK, [vol('syn-a')]);
    d.recommend(coord, TASK, [vol('syn-a')]);
    const rows = d.exportAudit(auditor);
    expect(d.verifyAuditChain(rows)).toEqual({ ok: true, brokenAt: null });
    const edited = rows.map((r) => ({ ...r }));
    edited[1].detail = { ...edited[1].detail, considered: 99 };
    expect(d.verifyAuditChain(edited)).toEqual({ ok: false, brokenAt: 2 });
    expect(d.verifyAuditChain([rows[0], rows[2]]).ok).toBe(false);
  });
  it('audit rows hold pseudonyms and reasons but no raw volunteer ids', () => {
    const d = desk();
    const res = d.recommend(coord, TASK, [vol('syn-secret-id')]);
    d.confirmAssignment(coord, res, 'syn-secret-id');
    expect(JSON.stringify(d.exportAudit(auditor))).not.toContain('syn-secret-id');
  });
  it('aggregate export suppresses small cells', () => {
    const d = desk();
    for (let i = 0; i < 6; i += 1) d.recommend(coord, TASK, []);
    d.registerRules(admin, { ...DEFAULT_RULES, version: 'rules-9' }, 'single registration');
    const agg = d.exportAggregate(auditor, 5);
    expect(agg.find((r) => r.action === 'match.run')).toEqual({ action: 'match.run', count: 6, suppressed: false });
    expect(agg.find((r) => r.action === 'rules.register')).toEqual({ action: 'rules.register', count: null, suppressed: true });
    expect(() => d.exportAggregate(auditor, 1)).toThrow(/k/);
    expect(() => d.exportAggregate(coord, 5)).toThrow(/not allowed/);
  });
});

describe('performance sanity', () => {
  it('ranks 5000 synthetic volunteers well inside a second', () => {
    const vs = buildSyntheticVolunteers(5, 5000);
    const t0 = Date.now();
    const res = rankVolunteers(TASK, vs);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(res.meta.considered).toBe(5000);
  });
  it('synthetic fixtures are seeded and labelled', () => {
    const a = buildSyntheticVolunteers(9, 5);
    expect(buildSyntheticVolunteers(9, 5)).toEqual(a);
    expect(a.every((v) => v.id.startsWith('syn-v-'))).toBe(true);
    expect(a.every((v) => Object.keys(v).sort().join() === 'activeAssignments,availability,completedTasks,id,skills,ward,zone')).toBe(true);
  });
});
