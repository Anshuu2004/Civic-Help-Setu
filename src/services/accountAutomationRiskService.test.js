import { describe, it, expect } from 'vitest';
import {
  createAccountAutomationRiskEngine,
  validateRules,
  evaluateRules,
  verifyAuditChain,
  can,
  DEFAULT_RULES,
  EVENT_KINDS,
  MESSAGES,
} from './accountAutomationRiskService.js';

// All fixtures are synthetic. Account, device and network references are made-up opaque tokens.
const T0 = 1_800_000_000_000;
const acct = (n) => `acct_${String(n).padStart(16, '0')}`;
const dev = (n) => `dev_${String(n).padStart(8, '0')}`;
const reviewer = { id: 'rev_a', role: 'reviewer' };
const reviewer2 = { id: 'rev_b', role: 'reviewer' };
const approver = { id: 'app_a', role: 'approver' };
const author = { id: 'auth_a', role: 'rules_author' };
const operator = { id: 'op_a', role: 'operator' };
const privacy = { id: 'priv_a', role: 'privacy_officer' };
const auditor = { id: 'aud_a', role: 'auditor' };

function setup(opts = {}) {
  const clock = { t: T0 };
  const engine = createAccountAutomationRiskEngine({ now: () => clock.t, ...opts });
  let n = 0;
  const send = (accountRef, kind, extra = {}) => {
    n += 1;
    return engine.recordEvent({ eventId: `ev_${n}`, accountRef, kind, ...extra });
  };
  return { engine, clock, send };
}

/** A synthetic scripted burst: `count` events spaced `gap` ms apart ending at clock.t. */
function burst(ctx, ref, kind, count, gap, extra = {}) {
  let last;
  const start = ctx.clock.t - gap * (count - 1);
  for (let i = 0; i < count; i += 1) last = ctx.send(ref, kind, { at: start + i * gap, ...extra });
  return last;
}

describe('validation and abuse of inputs', () => {
  it('rejects malformed events', () => {
    const { engine } = setup();
    const bad = [
      null, [], {}, { eventId: 'x y', accountRef: acct(1), kind: 'signup' },
      { eventId: 'e1', accountRef: 'person@example.org', kind: 'signup' },
      { eventId: 'e1', accountRef: acct(1), kind: 'face_scan' },
      { eventId: 'e1', accountRef: acct(1), kind: 'signup', deviceBucket: '203.0.113.9' },
      { eventId: 'e1', accountRef: acct(1), kind: 'signup', payloadDigest: 'not-hex' },
      { eventId: 'e1', accountRef: acct(1), kind: 'form_submit', durationMs: -1 },
      { eventId: 'e1', accountRef: acct(1), kind: 'signup', at: T0 + 10 * 60000 },
    ];
    for (const b of bad) expect(engine.recordEvent(b).ok).toBe(false);
  });

  it('refuses prototype-pollution keys', () => {
    const { engine } = setup();
    const evil = JSON.parse('{"eventId":"e1","accountRef":"acct_0000000000000001","kind":"signup","__proto__":{"x":1}}');
    expect(engine.recordEvent(evil)).toMatchObject({ ok: false, error: 'forbidden_key' });
    expect({}.x).toBeUndefined();
  });

  it('does not store or echo extra fields such as names or images', () => {
    const { engine, send } = setup();
    send(acct(1), 'signup', { name: 'Someone', faceImage: 'AAAA', phone: '9999999999' });
    const text = JSON.stringify(engine.snapshot()) + JSON.stringify(engine.exportAudit(auditor));
    expect(text).not.toMatch(/Someone|faceImage|9999999999|AAAA/);
  });
});

describe('rules validation', () => {
  it('accepts the defaults and fills missing fields', () => {
    const v = validateRules({});
    expect(v.ok).toBe(true);
    expect(v.value.windowMs).toBe(DEFAULT_RULES.windowMs);
  });

  it('checks boundaries and ordering', () => {
    expect(validateRules({ windowMs: 5 }).errors).toContain('windowMs_out_of_range');
    expect(validateRules({ elevatedAt: 50, highAt: 50 }).errors).toContain('bands_not_ordered');
    expect(validateRules({ uniformMaxVariation: 0 }).errors).toContain('uniformMaxVariation_out_of_range');
    expect(validateRules({ rateLimits: { signup: 0 } }).errors).toContain('rateLimit_signup_out_of_range');
    expect(validateRules({ weights: { burst_rate: 99 } }).errors).toContain('weight_burst_rate_out_of_range');
    expect(validateRules(JSON.parse('{"__proto__":{"a":1}}')).ok).toBe(false);
    expect(validateRules(null).ok).toBe(true);
  });
});

describe('signals and bands', () => {
  it('a normal account stays low and gets no extra check', () => {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'login_attempt', 3, 60000);
    expect(r).toMatchObject({ band: 'low', action: 'allow', denied: false, delayMs: 0, signals: [] });
  });

  it('exactly at the rate limit is fine, one over adds a delay and a signal', () => {
    const ctx = setup();
    const atLimit = burst(ctx, acct(1), 'otp_request', 5, 30000);
    expect(atLimit.signals.find((s) => s.code === 'burst_rate')).toBeUndefined();
    expect(atLimit.delayMs).toBe(0);
    ctx.clock.t += 1;
    const over = ctx.send(acct(1), 'otp_request');
    expect(over.signals.map((s) => s.code)).toContain('burst_rate');
    expect(over.delayMs).toBe(DEFAULT_RULES.retryAfterMs);
    expect(over.band).toBe('elevated');
    expect(over.action).toBe('step_up');
  });

  it('a severe burst with regular timing reaches high and opens a review case', () => {
    const ctx = setup();
    const r = burst(ctx, acct(2), 'form_submit', 50, 1000);
    const codes = r.signals.map((s) => s.code);
    expect(codes).toEqual(expect.arrayContaining(['burst_rate', 'uniform_intervals']));
    expect(r.band).toBe('high');
    expect(r.action).toBe('step_up_and_review');
    expect(r.caseId).toMatch(/^case_/);
    expect(r.denied).toBe(false);
    expect(r.alternatives).toEqual(expect.arrayContaining(['counter_assisted', 'helpline']));
  });

  it('irregular human timing is not flagged as uniform', () => {
    const ctx = setup();
    const gaps = [4000, 900, 3700, 1200, 4800, 600, 2500];
    let t = ctx.clock.t - gaps.reduce((a, b) => a + b, 0);
    let r;
    for (const g of gaps) { t += g; r = ctx.send(acct(3), 'form_submit', { at: t }); }
    expect(r.signals.map((s) => s.code)).not.toContain('uniform_intervals');
  });

  it('repeated failures add a signal at the threshold only', () => {
    const ctx = setup();
    let r = burst(ctx, acct(4), 'login_failure', 4, 20000);
    expect(r.signals.map((s) => s.code)).not.toContain('repeated_failures');
    ctx.clock.t += 1;
    r = ctx.send(acct(4), 'login_failure');
    expect(r.signals.map((s) => s.code)).toContain('repeated_failures');
  });

  it('superhuman form speed is a low weight signal that never reaches high alone', () => {
    const ctx = setup();
    const r = burst(ctx, acct(5), 'form_submit', 4, 60000, { durationMs: 200 });
    expect(r.signals.map((s) => s.code)).toEqual(['superhuman_speed']);
    expect(r.band).toBe('low');
  });

  it('counter-assisted events never raise speed or device signals', () => {
    const ctx = setup();
    let r;
    for (let i = 0; i < 8; i += 1) r = ctx.send(acct(10 + i), 'form_submit', { durationMs: 100, assisted: true, deviceBucket: dev(1), at: ctx.clock.t - 1000 * i });
    expect(r.signals).toEqual([]);
  });

  it('device fan-out flags an unknown device but not a registered shared one', () => {
    const flagged = setup();
    let r;
    for (let i = 0; i < 7; i += 1) r = flagged.send(acct(20 + i), 'login_attempt', { deviceBucket: dev(9), at: flagged.clock.t - 1000 * (6 - i) });
    expect(r.signals.map((s) => s.code)).toContain('device_fanout');

    const shared = setup({ sharedDeviceBuckets: [dev(9)] });
    for (let i = 0; i < 7; i += 1) r = shared.send(acct(20 + i), 'login_attempt', { deviceBucket: dev(9), at: shared.clock.t - 1000 * (6 - i) });
    expect(r.signals).toEqual([]);
  });

  it('duplicate payloads add a signal', () => {
    const ctx = setup();
    const r = burst(ctx, acct(6), 'report_submit', 5, 90000, { payloadDigest: 'a1b2c3d4e5f60718' });
    expect(r.signals.map((s) => s.code)).toContain('duplicate_payload');
  });

  it('old events fall out of the window', () => {
    const ctx = setup();
    burst(ctx, acct(7), 'otp_request', 9, 1000);
    ctx.clock.t += DEFAULT_RULES.windowMs + 5000;
    expect(ctx.engine.assess(acct(7)).band).toBe('low');
  });

  it('every signal carries a message, an observed value and a threshold', () => {
    const ctx = setup();
    const r = burst(ctx, acct(8), 'form_submit', 50, 1000);
    for (const s of r.signals) {
      expect(s.message).toBe(MESSAGES[s.code]);
      expect(typeof s.observed).toBe('number');
      expect(typeof s.threshold).toBe('number');
    }
  });
});

describe('ingestion reliability', () => {
  it('is idempotent on eventId', () => {
    const { engine, send } = setup();
    const first = send(acct(1), 'signup');
    expect(first.duplicate).toBe(false);
    const again = engine.recordEvent({ eventId: 'ev_1', accountRef: acct(1), kind: 'signup' });
    expect(again.duplicate).toBe(true);
    expect(engine.snapshot().eventCount).toBe(1);
  });

  it('respects the global capacity and the per-account cap', () => {
    const small = setup({ config: { maxEvents: 2 } });
    small.send(acct(1), 'signup');
    small.send(acct(2), 'signup');
    expect(small.send(acct(3), 'signup')).toMatchObject({ ok: false, error: 'capacity' });

    const per = setup({ config: { maxEventsPerAccount: 3 } });
    for (let i = 0; i < 6; i += 1) per.send(acct(1), 'login_attempt');
    expect(per.engine.snapshot().eventCount).toBe(3);
  });

  it('is deterministic for the same inputs', () => {
    const run = () => {
      const ctx = setup();
      return JSON.stringify([burst(ctx, acct(1), 'form_submit', 30, 1500), ctx.engine.exportAudit(auditor).events]);
    };
    expect(run()).toBe(run());
  });
});

describe('degraded mode', () => {
  it('fails open to a manual fallback and never blocks', () => {
    const ctx = setup();
    expect(ctx.engine.setDegraded(reviewer, true).ok).toBe(false);
    ctx.engine.setDegraded(operator, true, 'synthetic outage');
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    expect(r).toMatchObject({ action: 'manual_fallback', degraded: true, denied: false, band: 'low' });
    expect(r.caseId).toBeNull();
    ctx.engine.setDegraded(operator, false);
    expect(ctx.engine.assess(acct(1)).degraded).toBe(false);
  });
});

describe('rule versions', () => {
  it('needs two different people and records the version in results', () => {
    const ctx = setup();
    const bad = ctx.engine.proposeRules(author, { elevatedAt: 10, highAt: 5 });
    expect(bad).toMatchObject({ ok: false, error: 'invalid_rules' });
    const p = ctx.engine.proposeRules(author, { rateLimits: { otp_request: 2 } });
    expect(p.version).toBe(2);
    expect(ctx.engine.activateRules({ id: 'auth_a', role: 'approver' }, 2)).toMatchObject({ error: 'same_person' });
    expect(ctx.engine.activateRules(reviewer, 2).error).toBe('forbidden');
    expect(ctx.engine.activateRules(approver, 2)).toMatchObject({ ok: true, version: 2, previous: 1 });
    burst(ctx, acct(1), 'otp_request', 3, 1000);
    expect(ctx.engine.assess(acct(1)).ruleVersion).toBe(2);
    expect(ctx.engine.activateRules(approver, 2).error).toBe('rules_not_proposed');
  });
});

describe('review queue, correction and appeal', () => {
  function highCase() {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    return { ctx, caseId: r.caseId };
  }

  it('opens one case per account while it is open', () => {
    const { ctx, caseId } = highCase();
    ctx.clock.t += 1000;
    expect(ctx.send(acct(1), 'form_submit').caseId).toBe(caseId);
    expect(ctx.engine.listQueue(reviewer).cases).toHaveLength(1);
    expect(ctx.engine.listQueue(approver).error).toBe('forbidden');
  });

  it('requires claim, the same reviewer, a valid outcome and a note', () => {
    const { ctx, caseId } = highCase();
    const e = ctx.engine;
    expect(e.resolveCase(reviewer, caseId, 'inconclusive', 'x').error).toBe('case_not_in_review');
    expect(e.claimCase(reviewer, caseId).ok).toBe(true);
    expect(e.claimCase(reviewer2, caseId).error).toBe('case_not_open');
    expect(e.resolveCase(reviewer2, caseId, 'inconclusive', 'x').error).toBe('not_assigned_reviewer');
    expect(e.resolveCase(reviewer, caseId, 'banned', 'x').error).toBe('invalid_outcome');
    expect(e.resolveCase(reviewer, caseId, 'inconclusive', '   ').error).toBe('note_required');
    expect(e.resolveCase(reviewer, caseId, 'inconclusive', 'Looked at counts only.').ok).toBe(true);
  });

  it('a false positive correction suppresses the account for a limited time', () => {
    const { ctx, caseId } = highCase();
    ctx.engine.claimCase(reviewer, caseId);
    ctx.engine.resolveCase(reviewer, caseId, 'false_positive', 'Assistive tool used by the holder.');
    const after = ctx.engine.assess(acct(1));
    expect(after).toMatchObject({ band: 'low', action: 'allow', note: 'correction_suppression' });
    ctx.clock.t += 15 * 86400000;
    expect(ctx.engine.assess(acct(1), ctx.clock.t).note).toBeNull();
  });

  it('allows one appeal, decided by a different person, with no personal data in it', () => {
    const { ctx, caseId } = highCase();
    const e = ctx.engine;
    e.claimCase(reviewer, caseId);
    expect(e.fileAppeal({ accountRef: acct(1), caseId, statement: 'too early' }).error).toBe('appeal_not_applicable');
    e.resolveCase(reviewer, caseId, 'confirmed_automation', 'Regular timing across the window.');
    expect(e.fileAppeal({ accountRef: acct(2), caseId, statement: 'mine' }).error).toBe('case_not_found');
    expect(e.fileAppeal({ accountRef: acct(1), caseId, statement: 'call me on 98765 43210' }).error).toBe('personal_data_in_statement');
    expect(e.fileAppeal({ accountRef: acct(1), caseId, statement: 'write to me at a@b.example' }).error).toBe('personal_data_in_statement');
    expect(e.fileAppeal({ accountRef: acct(1), caseId, statement: '' }).error).toBe('statement_required');
    const filed = e.fileAppeal({ accountRef: acct(1), caseId, statement: 'I use a switch device and a script helper.' });
    expect(filed.ok).toBe(true);
    expect(e.fileAppeal({ accountRef: acct(1), caseId, statement: 'again' }).error).toBe('appeal_already_filed');
    expect(e.decideAppeal({ id: 'rev_a', role: 'approver' }, caseId, 'overturned', 'ok').error).toBe('same_person');
    expect(e.decideAppeal(reviewer2, caseId, 'overturned', 'ok').error).toBe('forbidden');
    expect(e.decideAppeal(approver, caseId, 'maybe', 'ok').error).toBe('invalid_outcome');
    const done = e.decideAppeal(approver, caseId, 'overturned', 'Assistive use confirmed by counter staff.');
    expect(done.ok).toBe(true);
    expect(done.case.appeal.outcome).toBe('overturned');
    expect(e.assess(acct(1)).band).toBe('low');
    expect(e.decideAppeal(approver, caseId, 'upheld', 'again').error).toBe('appeal_already_decided');
  });

  it('a false-positive case is not appealable because it is already corrected', () => {
    const { ctx, caseId } = highCase();
    ctx.engine.claimCase(reviewer, caseId);
    ctx.engine.resolveCase(reviewer, caseId, 'false_positive', 'Fine.');
    expect(ctx.engine.fileAppeal({ accountRef: acct(1), caseId, statement: 'x' }).error).toBe('appeal_not_applicable');
  });
});

describe('overrides and account-facing status', () => {
  it('an override is approver-only, bounded, reasoned, time-limited and audited', () => {
    const ctx = setup();
    const e = ctx.engine;
    burst(ctx, acct(1), 'form_submit', 50, 1000);
    expect(e.overrideAccount(reviewer, acct(1), 3, 'x').error).toBe('forbidden');
    expect(e.overrideAccount(approver, acct(1), 0, 'x').error).toBe('days_out_of_range');
    expect(e.overrideAccount(approver, acct(1), 31, 'x').error).toBe('days_out_of_range');
    expect(e.overrideAccount(approver, acct(1), 3, '').error).toBe('reason_required');
    expect(e.overrideAccount(approver, 'bad', 3, 'x').error).toBe('invalid_account_ref');
    expect(e.overrideAccount(approver, acct(1), 3, 'Counter staff verified in person.').ok).toBe(true);
    expect(e.assess(acct(1))).toMatchObject({ band: 'low', note: 'operator_override', delayMs: 0 });
    ctx.clock.t += 4 * 86400000;
    expect(e.assess(acct(1), ctx.clock.t).note).toBeNull();
    const ev = e.exportAudit(auditor).events.find((x) => x.type === 'override_set');
    expect(ev.actor).toBe('app_a');
    expect(ev.data.reason).toContain('Counter staff');
  });

  it('shows a plain explanation, the alternatives and the appeal route, without thresholds', () => {
    const ctx = setup();
    burst(ctx, acct(1), 'form_submit', 50, 1000);
    const s = ctx.engine.getAccountStatus(acct(1));
    expect(s).toMatchObject({ ok: true, denied: false, appealAvailable: true });
    expect(s.explanation).toMatch(/service counter/);
    expect(s.reasons.length).toBeGreaterThan(0);
    expect(JSON.stringify(s.reasons)).not.toMatch(/threshold|observed|weight/);
    expect(s.alternatives).toContain('counter_assisted');
    expect(ctx.engine.getAccountStatus('bad').ok).toBe(false);
  });

  it('never returns a denial for any generated pattern', () => {
    const ctx = setup();
    for (const kind of EVENT_KINDS) {
      const r = burst(ctx, acct(40), kind, 80, 100);
      expect(r.denied).toBe(false);
      expect(['allow', 'step_up', 'step_up_and_review']).toContain(r.action);
    }
  });
});

describe('retention, erasure and notifications', () => {
  it('sweeps old events, resolved cases and expired overrides', () => {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    ctx.engine.claimCase(reviewer, r.caseId);
    ctx.engine.resolveCase(reviewer, r.caseId, 'inconclusive', 'Not clear.');
    ctx.engine.overrideAccount(approver, acct(1), 1, 'x');
    expect(ctx.engine.sweep(reviewer).error).toBe('forbidden');
    ctx.clock.t += 200 * 86400000;
    const s = ctx.engine.sweep(operator);
    expect(s).toMatchObject({ ok: true, eventsRemoved: 50, casesRemoved: 1 });
    expect(ctx.engine.snapshot().eventCount).toBe(0);
  });

  it('keeps an open appeal case through a sweep', () => {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    ctx.engine.claimCase(reviewer, r.caseId);
    ctx.engine.resolveCase(reviewer, r.caseId, 'confirmed_automation', 'Regular.');
    ctx.engine.fileAppeal({ accountRef: acct(1), caseId: r.caseId, statement: 'Please look again.' });
    ctx.clock.t += 200 * 86400000;
    expect(ctx.engine.sweep(operator).casesRemoved).toBe(0);
  });

  it('erases everything held for an account on request', () => {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    burst(ctx, acct(2), 'login_attempt', 2, 1000);
    expect(ctx.engine.eraseAccount(operator, acct(1)).error).toBe('forbidden');
    expect(ctx.engine.eraseAccount(privacy, 'bad').error).toBe('invalid_account_ref');
    expect(ctx.engine.eraseAccount(privacy, acct(1))).toMatchObject({ ok: true, eventsRemoved: 50, casesRemoved: 1 });
    expect(ctx.engine.snapshot().eventCount).toBe(2);
    expect(ctx.engine.claimCase(reviewer, r.caseId).error).toBe('case_not_found');
    expect(ctx.engine.assess(acct(1)).band).toBe('low');
  });

  it('queues notification intents without account references', () => {
    const ctx = setup();
    burst(ctx, acct(1), 'form_submit', 50, 1000);
    const out = ctx.engine.snapshot().notifications;
    expect(out.map((n) => n.kind)).toEqual(expect.arrayContaining(['step_up_required', 'review_opened']));
    expect(JSON.stringify(out)).not.toContain('acct_');
  });
});

describe('audit and privacy', () => {
  it('chains events, detects tampering and holds only a short hash of the account', () => {
    const ctx = setup();
    const r = burst(ctx, acct(1), 'form_submit', 50, 1000);
    ctx.engine.claimCase(reviewer, r.caseId);
    expect(ctx.engine.exportAudit(reviewer).error).toBe('forbidden');
    const exp = ctx.engine.exportAudit(auditor);
    expect(exp.chain.ok).toBe(true);
    expect(JSON.stringify(exp.events)).not.toContain('acct_0');
    const tampered = exp.events.map((e) => ({ ...e }));
    tampered[0] = { ...tampered[0], type: 'case_resolved' };
    expect(verifyAuditChain(tampered)).toMatchObject({ ok: false, brokenAt: 1 });
  });

  it('review queue views omit the account reference', () => {
    const ctx = setup();
    burst(ctx, acct(1), 'form_submit', 50, 1000);
    expect(JSON.stringify(ctx.engine.listQueue(reviewer))).not.toContain('acct_');
  });

  it('roles are checked strictly', () => {
    expect(can(null, 'review')).toBe(false);
    expect(can({ id: 'a b', role: 'reviewer' }, 'review')).toBe(false);
    expect(can({ id: 'ok', role: 'unknown' }, 'review')).toBe(false);
    expect(can(reviewer, 'review')).toBe(true);
  });
});

describe('measured evaluation on synthetic samples', () => {
  const automated = (n) => ({
    label: 'automated',
    events: Array.from({ length: 40 }, (_, i) => ({ kind: 'form_submit', at: T0 - (40 - i) * 1000, durationMs: 100 + n })),
  });
  const human = (n) => ({
    label: 'human',
    events: [4000, 900, 3700, 1200].map((g, i) => ({ kind: 'login_attempt', at: T0 - 60000 + (i + n) * g })),
  });
  const assistedHuman = {
    label: 'human', assisted: true,
    events: Array.from({ length: 6 }, (_, i) => ({ kind: 'form_submit', at: T0 - i * 40000, durationMs: 100, assisted: true })),
  };

  it('reports counts, precision, recall and false positive rate', () => {
    const samples = [automated(1), automated(2), automated(3), human(0), human(1), assistedHuman];
    const r = evaluateRules(samples);
    expect(r).toMatchObject({ ok: true, truePositive: 3, falseNegative: 0, falsePositive: 0, trueNegative: 3, assistedFalsePositive: 0 });
    expect(r.precision).toBe(1);
    expect(r.recall).toBe(1);
    expect(r.falsePositiveRate).toBe(0);
  });

  it('shows the cost of a stricter rule set on human samples', () => {
    const strict = { rateLimits: { login_attempt: 1 }, weights: { burst_rate: 40, burst_rate_severe: 50 }, elevatedAt: 20 };
    const r = evaluateRules([automated(1), human(0), human(1)], strict);
    expect(r.falsePositive).toBeGreaterThan(0);
    expect(r.falsePositiveRate).toBeGreaterThan(0);
  });

  it('handles empty input, bad rules and unusable samples', () => {
    expect(evaluateRules([])).toMatchObject({ ok: false, error: 'no_samples' });
    expect(evaluateRules([automated(1)], { windowMs: 1 }).error).toBe('invalid_rules');
    const r = evaluateRules([{ label: 'robot', events: [] }, automated(1)]);
    expect(r.truePositive).toBe(1);
    expect(r.precision).toBe(1);
    expect(evaluateRules([human(0)]).recall).toBeNull();
  });
});
