import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  checkAccessibleText,
  confidenceBand,
  createDecisionStore,
  looksLikePii,
  renderExplanation,
  sanitizeText,
  sha256Hex,
  validateDecisionInput,
  verifyAuditChain,
} from './citizenDecisionExplanationService.js';

// All data below is synthetic. Route, rule and model ids are made up for the tests.
const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);

const system = { id: 'svc-router', role: 'system' };
const reviewer = { id: 'rev-1', role: 'reviewer' };
const reviewer2 = { id: 'rev-2', role: 'reviewer' };
const supervisor = { id: 'sup-1', role: 'supervisor' };
const auditor = { id: 'aud-1', role: 'auditor' };
const citizen = { id: 'cit-a', role: 'citizen', subjectRef: 'subj_alpha_01' };
const stranger = { id: 'cit-b', role: 'citizen', subjectRef: 'subj_bravo_02' };

const sample = (over = {}) => ({
  subjectRef: 'subj_alpha_01',
  route: { id: 'water_complaint', label: 'Water supply complaint' },
  source: { kind: 'rule', id: 'routing_rules', version: '1.2.0' },
  confidence: 0.9,
  inputs: [
    { key: 'issue_type', summary: 'no water supply', weight: 0.7 },
    { key: 'ward', summary: 'ward group B' },
  ],
  ...over,
});

function setup(config = {}) {
  let t = T0;
  const events = [];
  const store = createDecisionStore({
    now: () => t,
    config,
    onEvent: (e) => events.push(e),
  });
  return { store, events, advance: (ms) => { t += ms; }, at: () => t };
}

describe('sha256 and helpers', () => {
  it('matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('a'.repeat(1000))).toHaveLength(64);
    // multi-block and non-ASCII input
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    expect(sha256Hex('café')).toHaveLength(64);
  });

  it('canonicalJson is key-order independent', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });

  it('bands confidence at the configured boundaries', () => {
    expect(confidenceBand(0)).toBe('low');
    expect(confidenceBand(0.4999)).toBe('low');
    expect(confidenceBand(0.5)).toBe('medium');
    expect(confidenceBand(0.7999)).toBe('medium');
    expect(confidenceBand(0.8)).toBe('high');
    expect(confidenceBand(1)).toBe('high');
  });

  it('sanitizes control characters and angle brackets', () => {
    expect(sanitizeText('  a\u0000b <script>x</script>\n\tc  ', 100)).toBe('a b scriptx/script c');
    expect(sanitizeText(null, 10)).toBe('');
    expect(sanitizeText('x'.repeat(50), 5)).toBe('xxxxx');
  });

  it('detects PII shapes', () => {
    expect(looksLikePii('mail me at a@b.example')).toBe(true);
    expect(looksLikePii('call +91 98765 43210')).toBe(true);
    expect(looksLikePii('1234 5678 9012')).toBe(true);
    expect(looksLikePii('no water supply for 3 days')).toBe(false);
  });
});

describe('validateDecisionInput', () => {
  it('accepts a good input and sorts inputs by key', () => {
    const r = validateDecisionInput(sample());
    expect(r.ok).toBe(true);
    expect(r.value.inputs.map((i) => i.key)).toEqual(['issue_type', 'ward']);
  });

  it.each([
    ['null input', null, 'invalid_input'],
    ['bad subject', sample({ subjectRef: 'x' }), 'invalid_subject_ref'],
    ['bad route id', sample({ route: { id: '../etc', label: 'x' } }), 'invalid_route'],
    ['bad source kind', sample({ source: { kind: 'oracle', id: 'a', version: '1.0.0' } }), 'invalid_source'],
    ['bad version', sample({ source: { kind: 'rule', id: 'a', version: 'latest' } }), 'invalid_source_version'],
    ['confidence > 1', sample({ confidence: 1.01 }), 'invalid_confidence'],
    ['confidence NaN', sample({ confidence: NaN }), 'invalid_confidence'],
    ['confidence string', sample({ confidence: '0.9' }), 'invalid_confidence'],
    ['no inputs', sample({ inputs: [] }), 'invalid_inputs'],
    ['dup keys', sample({ inputs: [{ key: 'a', summary: '' }, { key: 'a', summary: '' }] }), 'invalid_inputs'],
    ['bad key', sample({ inputs: [{ key: '__proto__', summary: '' }] }), 'invalid_inputs'],
    ['bad weight', sample({ inputs: [{ key: 'a', summary: '', weight: 2 }] }), 'invalid_inputs'],
  ])('rejects %s', (_name, input, error) => {
    expect(validateDecisionInput(input)).toMatchObject({ ok: false, error });
  });

  it('rejects PII in summaries and route labels', () => {
    expect(validateDecisionInput(sample({ inputs: [{ key: 'contact', summary: 'x@y.example' }] }))).toMatchObject({
      ok: false,
      error: 'pii_detected',
    });
    expect(validateDecisionInput(sample({ route: { id: 'r', label: 'call 9876543210' } })).ok).toBe(false);
  });

  it('boundary confidence values 0 and 1 are valid', () => {
    expect(validateDecisionInput(sample({ confidence: 0 })).ok).toBe(true);
    expect(validateDecisionInput(sample({ confidence: 1 })).ok).toBe(true);
  });

  it('caps the number of inputs', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ key: `k${i}`, summary: '' }));
    expect(validateDecisionInput(sample({ inputs: many })).error).toBe('invalid_inputs');
  });
});

describe('record and view', () => {
  it('records a decision, always advisory, with a plain explanation', () => {
    const { store } = setup();
    const r = store.record(system, sample());
    expect(r.ok).toBe(true);
    expect(r.record.advisory).toBe(true);
    expect(r.record.requiresHumanConfirmation).toBe(false);
    expect(r.record.version.confidenceBand).toBe('high');
    expect(r.record.explanation.join(' ')).toContain('not a final decision');
  });

  it('low confidence and consequential routes require human confirmation', () => {
    const { store } = setup({ consequentialRoutes: ['benefit_denial'] });
    expect(store.record(system, sample({ confidence: 0.3 })).record.requiresHumanConfirmation).toBe(true);
    expect(
      store.record(system, sample({ route: { id: 'benefit_denial', label: 'Benefit review' } })).record
        .requiresHumanConfirmation,
    ).toBe(true);
  });

  it('unsupported source versions fall back to manual review with zero confidence', () => {
    const { store } = setup({ supportedVersions: { routing_rules: ['1.0.0'] } });
    const r = store.record(system, sample());
    expect(r.record.version.route.id).toBe('manual_review');
    expect(r.record.version.fallback).toBe(true);
    expect(r.record.requiresHumanConfirmation).toBe(true);
  });

  it('only authorised roles can record', () => {
    const { store } = setup();
    expect(store.record(citizen, sample())).toMatchObject({ ok: false, error: 'forbidden' });
    expect(store.record(auditor, sample()).ok).toBe(false);
    expect(store.record(undefined, sample()).ok).toBe(false);
  });

  it('a rejected record leaves an audit event and no decision', () => {
    const { store } = setup();
    store.record(system, sample({ confidence: 9 }));
    expect(store.auditLog().map((e) => e.type)).toEqual(['record_rejected']);
    expect(store.metrics().recorded).toBe(0);
  });

  it('citizen sees own decision only; staff and auditor can see any', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    expect(store.get(citizen, id).ok).toBe(true);
    expect(store.get(stranger, id)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(store.get(reviewer, id).ok).toBe(true);
    expect(store.get(auditor, id).ok).toBe(true);
    expect(store.get(citizen, 'dec_missing')).toMatchObject({ ok: false, error: 'not_found' });
    expect(store.metrics().denied).toBe(1);
  });

  it('the citizen view never contains the subject reference or actor ids', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    const text = JSON.stringify(store.get(citizen, id));
    expect(text).not.toContain('subj_alpha_01');
    expect(text).not.toContain('svc-router');
  });

  it('confirmation needs a different person from the recorder', () => {
    const { store } = setup();
    const { id } = store.record(reviewer, sample({ confidence: 0.2 }));
    expect(store.confirm(reviewer, id)).toMatchObject({ ok: false, error: 'separation_of_duties' });
    expect(store.confirm(citizen, id).error).toBe('forbidden');
    const ok = store.confirm(reviewer2, id);
    expect(ok.record.humanConfirmation.status).toBe('confirmed');
  });
});

describe('contest lifecycle', () => {
  function withContest(config) {
    const ctx = setup(config);
    const { id } = ctx.store.record(system, sample());
    const c = ctx.store.contest(citizen, id, { reasonCode: 'wrong_route', statement: 'Please check my ward.' });
    return { ...ctx, id, cid: c.contest.id };
  }

  it('opens with SLA deadlines from the clock', () => {
    const { store, id } = withContest();
    const log = store.auditLog();
    expect(log.at(-1).type).toBe('contest_opened');
    const c = store.getContest(citizen, store.get(citizen, id).record.contestIds[0]).contest;
    expect(c.ackDueAt).toBe(T0 + 24 * HOUR);
    expect(c.respondDueAt).toBe(T0 + 120 * HOUR);
  });

  it('urgent priority has a shorter deadline', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, { reasonCode: 'accessibility_need', priority: 'urgent' });
    expect(c.contest.respondDueAt).toBe(T0 + 48 * HOUR);
  });

  it('validates contest input', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    expect(store.contest(citizen, id, { reasonCode: 'nope' }).error).toBe('invalid_reason');
    expect(store.contest(citizen, id, { reasonCode: 'other', priority: 'asap' }).error).toBe('invalid_priority');
    expect(store.contest(citizen, id, { reasonCode: 'other', statement: 'x'.repeat(1001) }).error).toBe('statement_too_long');
    expect(store.contest(citizen, id, { reasonCode: 'other', statement: 5 }).error).toBe('statement_too_long');
    expect(store.contest(citizen, id, { reasonCode: 'other', requestedRoute: '../x' }).error).toBe('invalid_route');
    expect(store.contest(stranger, id, { reasonCode: 'other' }).error).toBe('forbidden');
    expect(store.contest(reviewer, id, { reasonCode: 'other' }).error).toBe('forbidden');
    expect(store.contest(citizen, 'dec_missing', { reasonCode: 'other' }).error).toBe('not_found');
  });

  it('allows one open contest at a time', () => {
    const { store, id } = withContest();
    expect(store.contest(citizen, id, { reasonCode: 'other' })).toMatchObject({ ok: false, error: 'contest_already_open' });
  });

  it('runs the happy path to a corrected resolution with a new version', () => {
    const { store, id, cid } = withContest();
    expect(store.transition(reviewer, cid, 'acknowledge').contest.state).toBe('acknowledged');
    expect(store.transition(reviewer, cid, 'start_review').contest.state).toBe('under_review');
    const res = store.transition(reviewer2, cid, 'correct', {
      reason: 'Ward was entered wrongly.',
      route: { id: 'sanitation_complaint', label: 'Sanitation complaint' },
    });
    expect(res.ok).toBe(true);
    expect(res.contest.state).toBe('resolved_corrected');
    expect(res.contest.resolution.newVersion).toBe(2);
    const view = store.get(citizen, id).record;
    expect(view.currentVersion).toBe(2);
    expect(view.version.route.id).toBe('sanitation_complaint');
    expect(view.humanConfirmation.status).toBe('confirmed');
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('upheld resolution keeps the version and needs a reason', () => {
    const { store, id, cid } = withContest();
    store.transition(reviewer, cid, 'acknowledge');
    store.transition(reviewer, cid, 'start_review');
    expect(store.transition(reviewer2, cid, 'uphold', {}).error).toBe('reason_required');
    expect(store.transition(reviewer2, cid, 'uphold', { reason: 'Rule applies.' }).contest.state).toBe('resolved_upheld');
    expect(store.get(citizen, id).record.currentVersion).toBe(1);
  });

  it('a correction with an invalid route is rejected and leaves the contest open', () => {
    const { store, cid } = withContest();
    store.transition(reviewer, cid, 'acknowledge');
    store.transition(reviewer, cid, 'start_review');
    const r = store.transition(reviewer2, cid, 'correct', { reason: 'x', route: { id: '!!' } });
    expect(r.ok).toBe(false);
    expect(store.getContest(reviewer, cid).contest.state).toBe('under_review');
    expect(store.getContest(reviewer, cid).contest.resolution).toBeNull();
  });

  it('enforces separation of duties: recorder cannot resolve', () => {
    const ctx = setup();
    const { id } = ctx.store.record(reviewer, sample());
    const c = ctx.store.contest(citizen, id, { reasonCode: 'wrong_route' });
    ctx.store.transition(reviewer, c.contest.id, 'acknowledge');
    ctx.store.transition(reviewer, c.contest.id, 'start_review');
    expect(ctx.store.transition(reviewer, c.contest.id, 'uphold', { reason: 'ok' })).toMatchObject({
      ok: false,
      error: 'separation_of_duties',
    });
  });

  it('rejects illegal transitions and unknown actions', () => {
    const { store, cid } = withContest();
    expect(store.transition(reviewer, cid, 'start_review')).toMatchObject({ ok: false, error: 'invalid_transition' });
    expect(store.transition(reviewer, cid, 'uphold', { reason: 'x' }).error).toBe('invalid_transition');
    expect(store.transition(reviewer, cid, 'drop_table').error).toBe('invalid_action');
    expect(store.transition(reviewer, cid, '__proto__').error).toBe('invalid_action');
    expect(store.transition(reviewer, 'con_missing', 'acknowledge').error).toBe('not_found');
  });

  it('citizens cannot act as staff; only the owner can withdraw', () => {
    const { store, cid } = withContest();
    expect(store.transition(citizen, cid, 'acknowledge').error).toBe('forbidden');
    expect(store.transition(stranger, cid, 'withdraw').error).toBe('forbidden');
    expect(store.transition(reviewer, cid, 'withdraw').error).toBe('forbidden');
    expect(store.transition(citizen, cid, 'withdraw').contest.state).toBe('withdrawn');
    expect(store.transition(reviewer, cid, 'acknowledge').error).toBe('invalid_transition');
  });

  it('a new contest is allowed after the previous one closed', () => {
    const { store, id, cid } = withContest();
    store.transition(citizen, cid, 'withdraw');
    expect(store.contest(citizen, id, { reasonCode: 'other' }).ok).toBe(true);
  });

  it('escalated contests can only be resolved by a supervisor', () => {
    const { store, cid } = withContest();
    store.transition(reviewer, cid, 'acknowledge');
    expect(store.transition(reviewer, cid, 'escalate').contest.state).toBe('escalated');
    expect(store.transition(reviewer2, cid, 'uphold', { reason: 'x' }).error).toBe('forbidden');
    expect(store.transition(supervisor, cid, 'uphold', { reason: 'Reviewed.' }).contest.state).toBe('resolved_upheld');
  });

  it('contest details are visible to the owner and staff, not to strangers', () => {
    const { store, cid } = withContest();
    expect(store.getContest(citizen, cid).ok).toBe(true);
    expect(store.getContest(reviewer, cid).ok).toBe(true);
    expect(store.getContest(stranger, cid).error).toBe('forbidden');
  });
});

describe('SLA sweep', () => {
  it('flags overdue contests once and escalates after the grace period', () => {
    const { store, advance, at } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, { reasonCode: 'wrong_route' }).contest;
    advance(120 * HOUR);
    expect(store.sweep().flagged).toEqual([]); // exactly at the deadline, not past it
    advance(1);
    expect(store.sweep().flagged).toEqual([c.id]);
    expect(store.sweep().flagged).toEqual([]);
    expect(store.getContest(reviewer, c.id).contest.state).toBe('open');
    advance(24 * HOUR);
    expect(store.sweep().escalated).toEqual([c.id]);
    expect(store.getContest(reviewer, c.id).contest.state).toBe('escalated');
    expect(store.metrics()).toMatchObject({ overdue: 1, escalated: 1, openContests: 1 });
    expect(at()).toBeGreaterThan(T0);
  });

  it('does not touch resolved contests and only the system role may sweep', () => {
    const { store, advance } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, { reasonCode: 'other' }).contest;
    store.transition(citizen, c.id, 'withdraw');
    advance(500 * HOUR);
    expect(store.sweep().flagged).toEqual([]);
    expect(store.sweep(citizen).error).toBe('forbidden');
  });
});

describe('audit, export, rollback', () => {
  it('chain verifies and detects tampering, reorder and deletion', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    store.get(reviewer, id);
    store.get(citizen, id);
    const log = store.auditLog();
    expect(verifyAuditChain(log)).toEqual({ ok: true, brokenAt: null });
    const edited = structuredClone(log);
    edited[1].actorRole = 'auditor';
    expect(verifyAuditChain(edited)).toEqual({ ok: false, brokenAt: 2 });
    expect(verifyAuditChain([log[0], log[2]]).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
  });

  it('auditLog returns copies so callers cannot alter the chain', () => {
    const { store } = setup();
    store.record(system, sample());
    store.auditLog()[0].type = 'forged';
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('export is auditor only and holds no citizen free text or subject ref', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    store.contest(citizen, id, { reasonCode: 'other', statement: 'My secret story about my family.' });
    expect(store.exportAudit(citizen, id).error).toBe('forbidden');
    expect(store.exportAudit(reviewer, id).error).toBe('forbidden');
    const out = store.exportAudit(auditor, id);
    expect(out.ok).toBe(true);
    expect(out.chainOk).toBe(true);
    const text = JSON.stringify(out);
    expect(text).not.toContain('secret story');
    expect(text).not.toContain('subj_alpha_01');
    expect(out.events.some((e) => e.type === 'contest_opened' && e.data.statementLength > 0)).toBe(true);
    expect(store.auditLog().at(-1).type).toBe('audit_exported');
  });

  it('rollback appends a copy of the earlier version', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, { reasonCode: 'wrong_route' }).contest;
    store.transition(reviewer, c.id, 'acknowledge');
    store.transition(reviewer, c.id, 'start_review');
    store.transition(reviewer2, c.id, 'correct', { reason: 'Fix.', route: { id: 'other_route', label: 'Other' } });
    expect(store.rollback(citizen, id, 1, 'x').error).toBe('forbidden');
    expect(store.rollback(reviewer, id, 9, 'x').error).toBe('unknown_version');
    expect(store.rollback(reviewer, id, 1, '').error).toBe('reason_required');
    const rb = store.rollback(reviewer, id, 1, 'Correction was itself wrong.');
    expect(rb.record.currentVersion).toBe(3);
    expect(rb.record.version.route.id).toBe('water_complaint');
    expect(store.exportAudit(auditor, id).versions.map((v) => v.routeId)).toEqual([
      'water_complaint',
      'other_route',
      'water_complaint',
    ]);
  });

  it('observer failures never break the store', () => {
    const store = createDecisionStore({ now: () => T0, onEvent: () => { throw new Error('boom'); } });
    expect(store.record(system, sample()).ok).toBe(true);
  });

  it('observer events carry no subject reference or free text', () => {
    const { store, events } = setup();
    const { id } = store.record(system, sample());
    store.contest(citizen, id, { reasonCode: 'other', statement: 'private words' });
    const text = JSON.stringify(events);
    expect(text).not.toContain('private words');
    expect(text).not.toContain('subj_alpha_01');
  });
});

describe('retention and deletion', () => {
  it('redacts free text of closed contests after the window only', () => {
    const { store, advance } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, { reasonCode: 'other', statement: 'Please look again.' }).contest;
    store.transition(citizen, c.id, 'withdraw');
    advance(89 * 24 * HOUR);
    expect(store.applyRetention().redacted).toBe(0);
    advance(2 * 24 * HOUR);
    expect(store.applyRetention().redacted).toBe(1);
    const view = store.getContest(reviewer, c.id).contest;
    expect(view.statement).toBeNull();
    expect(view.statementRedacted).toBe(true);
    expect(store.applyRetention().redacted).toBe(0);
    expect(store.applyRetention(citizen).error).toBe('forbidden');
  });

  it('does not redact a contest that is still open', () => {
    const { store, advance } = setup();
    const { id } = store.record(system, sample());
    store.contest(citizen, id, { reasonCode: 'other', statement: 'Still waiting.' });
    advance(400 * 24 * HOUR);
    expect(store.applyRetention().redacted).toBe(0);
  });

  it('deletion removes content, keeps a tombstone event and blocks access', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    store.contest(citizen, id, { reasonCode: 'other', statement: 'delete me' });
    expect(store.deleteDecision(stranger, id).error).toBe('forbidden');
    expect(store.deleteDecision(citizen, id).ok).toBe(true);
    expect(store.get(citizen, id).ok).toBe(false);
    expect(store.get(reviewer, id).error).toBe('deleted');
    expect(store.contest(citizen, id, { reasonCode: 'other' }).error).toBe('not_found');
    expect(store.auditLog().some((e) => e.type === 'decision_deleted')).toBe(true);
    expect(JSON.stringify(store.auditLog())).not.toContain('delete me');
    const ex = store.exportAudit(auditor, id);
    expect(ex.versions[0].routeId).toBe('deleted');
    expect(store.verifyAudit().ok).toBe(true);
  });
});

describe('citizen text and accessibility', () => {
  it('rendered text is ASCII, short-sentenced and readable', () => {
    const { store } = setup();
    const { record } = store.record(system, sample());
    expect(checkAccessibleText(record.explanation)).toEqual([]);
    expect(record.explanation[0]).toBe('What was suggested');
  });

  it('the checker finds long sentences, markup and symbols', () => {
    const long = `${'word '.repeat(30)}end.`;
    expect(checkAccessibleText([long])[0].issue).toBe('long_sentence');
    expect(checkAccessibleText(['<b>x</b>']).some((p) => p.issue === 'markup')).toBe(true);
    expect(checkAccessibleText(['café']).some((p) => p.issue === 'non_ascii_or_symbol')).toBe(true);
  });

  it('explanation says a model estimated when the source is a model', () => {
    const { store } = setup();
    const { record } = store.record(system, sample({ source: { kind: 'model', id: 'route_model', version: '0.3.0' } }));
    expect(record.explanation.join(' ')).toContain('automated model');
    expect(renderExplanation).toBeTypeOf('function');
  });
});

describe('determinism and abuse', () => {
  it('two stores with the same clock and calls produce identical audit chains', () => {
    const run = () => {
      const { store } = setup();
      const { id } = store.record(system, sample());
      store.contest(citizen, id, { reasonCode: 'wrong_route', statement: 'hi' });
      return store.auditLog();
    };
    expect(run()).toEqual(run());
  });

  it('script and control characters in statements are neutralised', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    const c = store.contest(citizen, id, {
      reasonCode: 'other',
      statement: '<img src=x onerror=alert(1)>\u0000\u001b[31m',
    }).contest;
    expect(/[<>]/.test(c.statement)).toBe(false);
    expect([...c.statement].every((ch) => ch.charCodeAt(0) >= 32)).toBe(true);
  });

  it('survives prototype-pollution style input', () => {
    const { store } = setup();
    const hostile = JSON.parse(
      '{"subjectRef":"subj_alpha_01","route":{"id":"r1","label":"x","__proto__":{"admin":true}},"source":{"kind":"rule","id":"a","version":"1.0.0"},"confidence":0.9,"inputs":[{"key":"a","summary":"s","constructor":"x"}]}',
    );
    expect(store.record(system, hostile).ok).toBe(true);
    expect({}.admin).toBeUndefined();
  });

  it('unknown or malformed actors are denied', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    expect(store.get({ role: 'admin' }, id).error).toBe('forbidden');
    expect(store.get(null, id).error).toBe('forbidden');
    expect(store.get({ role: '__proto__' }, id).error).toBe('forbidden');
    expect(store.get({ role: 'constructor' }, id).error).toBe('forbidden');
    expect(store.getContest(undefined, 'con_x').error).toBe('not_found');
  });

  it('every denial is audited', () => {
    const { store } = setup();
    const { id } = store.record(system, sample());
    store.get(stranger, id);
    expect(store.auditLog().filter((e) => e.type === 'access_denied')).toHaveLength(1);
  });
});
