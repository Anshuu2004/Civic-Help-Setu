import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCHEMAS,
  LIFECYCLE,
  canonicalJson,
  createDefaultWorkflowEventBus,
  createWorkflowEventBus,
  sha256Hex,
  validateField,
  verifyAuditChain,
} from './workflowEventBusService.js';

// All ids, wards and departments below are synthetic test data.
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);
const producer = { id: 'p1', role: 'producer' };
const operator = { id: 'o1', role: 'operator' };
const auditor = { id: 'a1', role: 'auditor' };
const admin = { id: 'ad1', role: 'admin' };

function setup(config = {}) {
  let t = T0;
  const bus = createDefaultWorkflowEventBus({ now: () => t, config });
  return { bus, advance: (ms) => { t += ms; }, now: () => t };
}

const filed = (over = {}) => ({
  type: 'complaint.filed', version: 1, caseId: 'case-1', seq: 1, idempotencyKey: 'k-1', occurredAt: T0,
  payload: { category: 'water', ward: 'ward-b', urgency: 'normal' }, ...over,
});
const assigned = (over = {}) => ({
  type: 'complaint.assigned', version: 1, caseId: 'case-1', seq: 2, idempotencyKey: 'k-2', occurredAt: T0 + 1,
  payload: { department: 'dept-water', officer: 'off-7' }, ...over,
});
const scheduled = (over = {}) => ({
  type: 'inspection.scheduled', version: 1, caseId: 'case-1', seq: 3, idempotencyKey: 'k-3', occurredAt: T0 + 2,
  payload: { inspector: 'insp-2', scheduledFor: T0 + 86400000 }, ...over,
});
const completed = (over = {}) => ({
  type: 'inspection.completed', version: 1, caseId: 'case-1', seq: 4, idempotencyKey: 'k-4', occurredAt: T0 + 3,
  payload: { inspector: 'insp-2', outcome: 'resolved_on_site' }, ...over,
});
const closed = (over = {}) => ({
  type: 'complaint.closed', version: 1, caseId: 'case-1', seq: 5, idempotencyKey: 'k-5', occurredAt: T0 + 4,
  payload: { resolution: 'resolved', citizenNotified: true }, ...over,
});

function publishAll(bus, list) {
  return list.map((e) => bus.publish(producer, e));
}

describe('helpers', () => {
  it('sha256 matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('canonicalJson ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe(canonicalJson({ a: { c: 2, d: 1 }, b: 1 }));
  });

  it('validateField covers each type and its boundaries', () => {
    expect(validateField({ type: 'id' }, 'ward-1')).toBe(true);
    expect(validateField({ type: 'id' }, '../x')).toBe(false);
    expect(validateField({ type: 'id' }, 'a@b.example')).toBe(false);
    expect(validateField({ type: 'id' }, 5)).toBe(false);
    expect(validateField({ type: 'enum', values: ['a'] }, 'a')).toBe(true);
    expect(validateField({ type: 'enum', values: ['a'] }, 'b')).toBe(false);
    expect(validateField({ type: 'int', min: 1, max: 3 }, 3)).toBe(true);
    expect(validateField({ type: 'int', min: 1, max: 3 }, 4)).toBe(false);
    expect(validateField({ type: 'int' }, 1.5)).toBe(false);
    expect(validateField({ type: 'bool' }, 'true')).toBe(false);
    expect(validateField({ type: 'timestamp' }, 0)).toBe(false);
    expect(validateField({ type: 'timestamp' }, T0)).toBe(true);
    expect(validateField({ type: 'text' }, 'free text')).toBe(false);
  });

  it('default schemas have a lifecycle entry each', () => {
    for (const s of DEFAULT_SCHEMAS) expect(Object.hasOwn(LIFECYCLE, s.type)).toBe(true);
  });
});

describe('schema registry', () => {
  it('rejects non-admin registration and records the denial', () => {
    const bus = createWorkflowEventBus({ now: () => T0 });
    expect(bus.registerSchema(producer, DEFAULT_SCHEMAS[0]).error).toBe('forbidden');
    expect(bus.getMetrics(producer).error).toBe('forbidden');
    expect(bus.auditLog()[0].type).toBe('access_denied');
  });

  it('rejects bad schemas', () => {
    const bus = createWorkflowEventBus({ now: () => T0 });
    const bad = [
      null,
      { type: 'Bad', version: 1, fields: {} },
      { type: 'a.b', version: 0, fields: {} },
      { type: 'a.b', version: 1, fields: [] },
      { type: 'a.b', version: 1, fields: { 'bad name': { type: 'id' } } },
      { type: 'a.b', version: 1, fields: { x: { type: 'text' } } },
      { type: 'a.b', version: 1, fields: { x: { type: 'enum', values: [] } } },
    ];
    for (const s of bad) expect(bus.registerSchema(admin, s).error).toBe('invalid_schema');
  });

  it('enforces version order and backward compatibility', () => {
    const bus = createWorkflowEventBus({ now: () => T0 });
    const v1 = { type: 'complaint.filed', version: 1, fields: { ward: { type: 'id', required: true } } };
    expect(bus.registerSchema(admin, v1).ok).toBe(true);
    expect(bus.registerSchema(admin, v1).error).toBe('version_exists');
    expect(bus.registerSchema(admin, { ...v1, version: 3 }).error).toBe('version_gap');
    expect(bus.registerSchema(admin, { ...v1, version: 2, fields: {} })).toMatchObject({ error: 'breaking_change', detail: 'ward' });
    expect(
      bus.registerSchema(admin, { ...v1, version: 2, fields: { ward: { type: 'enum', values: ['a'], required: true } } }).error,
    ).toBe('breaking_change');
    expect(
      bus.registerSchema(admin, {
        ...v1, version: 2, fields: { ward: { type: 'id', required: true }, extra: { type: 'id', required: true } },
      }).detail,
    ).toBe('extra');
    expect(
      bus.registerSchema(admin, {
        ...v1, version: 2, fields: { ward: { type: 'id', required: true }, extra: { type: 'id' } },
      }).ok,
    ).toBe(true);
  });
});

describe('publish', () => {
  it('accepts the full lifecycle in order', () => {
    const { bus } = setup();
    const res = publishAll(bus, [filed(), assigned(), scheduled(), completed(), closed()]);
    expect(res.every((r) => r.ok && !r.duplicate)).toBe(true);
    expect(bus.verifyAudit().ok).toBe(true);
  });

  it('only producers can publish', () => {
    const { bus } = setup();
    expect(bus.publish(operator, filed()).error).toBe('forbidden');
    expect(bus.publish(undefined, filed()).error).toBe('forbidden');
    expect(bus.publish({ role: '__proto__' }, filed()).error).toBe('forbidden');
  });

  it('is idempotent on the key and flags a conflicting reuse', () => {
    const { bus } = setup();
    const a = bus.publish(producer, filed());
    const b = bus.publish(producer, filed());
    expect(b).toMatchObject({ ok: true, duplicate: true, eventId: a.eventId });
    const c = bus.publish(producer, filed({ payload: { category: 'roads', ward: 'ward-b', urgency: 'normal' } }));
    expect(c.error).toBe('idempotency_conflict');
  });

  it.each([
    ['null', null, 'invalid_envelope'],
    ['unknown type', filed({ type: 'x.y' }), 'unknown_type'],
    ['proto type', filed({ type: '__proto__' }), 'unknown_type'],
    ['bad case id', filed({ caseId: 'a b' }), 'invalid_case_id'],
    ['bad key', filed({ idempotencyKey: '' }), 'invalid_idempotency_key'],
    ['seq 0', filed({ seq: 0 }), 'invalid_seq'],
    ['seq float', filed({ seq: 1.5 }), 'invalid_seq'],
    ['bad time', filed({ occurredAt: -1 }), 'invalid_occurred_at'],
    ['bad version', filed({ version: 9 }), 'unknown_version'],
    ['not payload', filed({ payload: [] }), 'invalid_payload'],
    ['unknown field', filed({ payload: { category: 'water', ward: 'w', urgency: 'normal', note: 'hello' } }), 'unknown_field'],
    ['missing field', filed({ payload: { category: 'water', ward: 'w' } }), 'missing_field'],
    ['bad enum', filed({ payload: { category: 'x', ward: 'w', urgency: 'normal' } }), 'invalid_field'],
    ['pii id', filed({ payload: { category: 'water', ward: 'me@x.example', urgency: 'normal' } }), 'invalid_field'],
  ])('rejects %s', (_n, env, error) => {
    const { bus } = setup();
    expect(bus.publish(producer, env).error).toBe(error);
  });

  it('enforces sequence and lifecycle', () => {
    const { bus } = setup();
    expect(bus.publish(producer, assigned({ seq: 1 })).error).toBe('lifecycle_violation');
    bus.publish(producer, filed());
    expect(bus.publish(producer, assigned({ seq: 3 }))).toMatchObject({ error: 'out_of_order', detail: 'expected_2' });
    expect(bus.publish(producer, closed({ seq: 2 })).error).toBe('lifecycle_violation');
    expect(bus.publish(producer, filed({ seq: 2, idempotencyKey: 'k-x' })).error).toBe('lifecycle_violation');
    expect(bus.publish(producer, assigned()).ok).toBe(true);
  });

  it('nothing may follow a closed case', () => {
    const { bus } = setup();
    publishAll(bus, [filed(), assigned(), closed({ seq: 3, idempotencyKey: 'k-c' })]);
    expect(bus.publish(producer, assigned({ seq: 4, idempotencyKey: 'k-z' })).error).toBe('lifecycle_violation');
  });

  it('active schema version gates producers and can be rolled back', () => {
    const { bus } = setup();
    const v2 = filed({ version: 2, payload: { category: 'water', ward: 'w', urgency: 'normal', channel: 'web' } });
    expect(bus.publish(producer, v2).error).toBe('inactive_version');
    expect(bus.setActiveVersion(producer, 'complaint.filed', 2, 'go').error).toBe('forbidden');
    expect(bus.setActiveVersion(admin, 'complaint.filed', 9, 'go').error).toBe('unknown_version');
    expect(bus.setActiveVersion(admin, 'complaint.filed', 2, ' ').error).toBe('reason_required');
    expect(bus.setActiveVersion(admin, 'complaint.filed', 2, 'rollout').ok).toBe(true);
    expect(bus.publish(producer, v2).ok).toBe(true);
    bus.setActiveVersion(admin, 'complaint.filed', 1, 'rollback after incident');
    expect(bus.publish(producer, filed({ caseId: 'case-2', idempotencyKey: 'k-9' })).ok).toBe(true);
    expect(bus.activeVersion('complaint.filed')).toBe(1);
  });

  it('backpressure stops intake at the retained-event limit', () => {
    const { bus } = setup({ maxRetainedEvents: 2 });
    bus.publish(producer, filed());
    bus.publish(producer, assigned());
    expect(bus.publish(producer, scheduled()).error).toBe('backpressure');
  });

  it('rejections are audited with the error and without the payload', () => {
    const { bus } = setup();
    bus.publish(producer, filed({ payload: { category: 'water', ward: 'w', urgency: 'normal', note: 'secret words' } }));
    const text = JSON.stringify(bus.auditLog());
    expect(text).toContain('unknown_field');
    expect(text).not.toContain('secret words');
  });
});

describe('dispatch, idempotent handlers, retries, DLQ', () => {
  function withConsumer(handler, config) {
    const ctx = setup(config);
    ctx.calls = [];
    const h = handler || ((e) => { ctx.calls.push(e.type); });
    ctx.bus.subscribe(admin, 'notifier', { types: ['complaint.filed', 'complaint.assigned', 'complaint.closed'], handler: h });
    return ctx;
  }

  it('delivers once, in order, and not again on a second dispatch', async () => {
    const ctx = withConsumer();
    publishAll(ctx.bus, [filed(), assigned(), scheduled(), completed(), closed()]);
    const r = await ctx.bus.dispatch(operator);
    expect(r.attempted).toBe(3);
    expect(ctx.calls).toEqual(['complaint.filed', 'complaint.assigned', 'complaint.closed']);
    expect((await ctx.bus.dispatch(operator)).attempted).toBe(0);
    expect(ctx.bus.getMetrics(operator).metrics).toMatchObject({ delivered: 3, lag: 0 });
  });

  it('handlers get a frozen copy and cannot alter the stored event', async () => {
    const seen = [];
    const ctx = withConsumer((e) => {
      seen.push(e.payload.ward);
      try { e.payload.ward = 'hacked'; } catch { /* frozen */ }
    });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    await ctx.bus.replay(operator, { consumerId: 'notifier', caseId: 'case-1', reason: 'check' });
    expect(seen).toEqual(['ward-b', 'ward-b']);
  });

  it('only operators dispatch; unknown consumers and bad subscriptions fail', async () => {
    const ctx = withConsumer();
    expect((await ctx.bus.dispatch(producer)).error).toBe('forbidden');
    expect(ctx.bus.subscribe(operator, 'x', { types: ['complaint.filed'], handler() {} }).error).toBe('forbidden');
    expect(ctx.bus.subscribe(admin, 'notifier', { types: ['complaint.filed'], handler() {} }).error).toBe('invalid_consumer');
    expect(ctx.bus.subscribe(admin, 'c2', { types: [], handler() {} }).error).toBe('invalid_consumer');
    expect(ctx.bus.subscribe(admin, 'c3', { types: ['nope'], handler() {} }).error).toBe('unknown_type');
  });

  it('retries with capped exponential backoff, then dead-letters', async () => {
    let calls = 0;
    const ctx = withConsumer(() => { calls += 1; throw new Error('down'); }, { jitterMs: 0 });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(1);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(1); // still waiting for backoff (1000 ms)
    ctx.advance(1000);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(2);
    ctx.advance(1999);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(2); // second wait is 2000 ms
    ctx.advance(1);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(3);
    ctx.advance(4000);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(4);
    const dlq = ctx.bus.listDlq(operator, 'open').items;
    expect(dlq).toHaveLength(1);
    expect(dlq[0]).toMatchObject({ reason: 'handler_failed', attempts: 4 });
    ctx.advance(999999);
    await ctx.bus.dispatch(operator);
    expect(calls).toBe(4);
    expect(ctx.bus.getMetrics(operator).metrics).toMatchObject({ retried: 3, deadLettered: 1, handlerErrors: 4 });
  });

  it('backoff is deterministic and capped', async () => {
    const run = async () => {
      const ctx = withConsumer(() => { throw new Error('x'); }, { backoffCapMs: 1500, maxAttempts: 6 });
      ctx.bus.publish(producer, filed());
      const times = [];
      for (let i = 0; i < 5; i += 1) {
        await ctx.bus.dispatch(operator);
        times.push(ctx.bus.auditLog().filter((e) => e.type === 'delivery_retry_scheduled').map((e) => e.data.nextAt - ctx.now()));
        ctx.advance(2000);
      }
      return times.at(-1);
    };
    const a = await run();
    expect(a).toEqual(await run());
    expect(Math.max(...a)).toBeLessThanOrEqual(1500 + 250);
  });

  it('a retrying event holds back later events of the same case only', async () => {
    const order = [];
    let failFirst = true;
    const ctx = withConsumer((e) => {
      order.push(`${e.caseId}:${e.type}`);
      if (e.caseId === 'case-1' && e.type === 'complaint.filed' && failFirst) throw new Error('once');
    });
    publishAll(ctx.bus, [filed(), assigned()]);
    ctx.bus.publish(producer, filed({ caseId: 'case-2', idempotencyKey: 'k-o' }));
    await ctx.bus.dispatch(operator);
    expect(order).toEqual(['case-1:complaint.filed', 'case-2:complaint.filed']);
    failFirst = false;
    ctx.advance(2000);
    await ctx.bus.dispatch(operator);
    expect(order.slice(2)).toEqual(['case-1:complaint.filed', 'case-1:complaint.assigned']);
  });

  it('async handlers are awaited', async () => {
    const ctx = withConsumer(async () => { await Promise.resolve(); throw new Error('async fail'); });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    expect(ctx.bus.getMetrics(operator).metrics.handlerErrors).toBe(1);
  });

  it('dispatch respects the per-call limit and pause', async () => {
    const ctx = withConsumer();
    publishAll(ctx.bus, [filed(), assigned()]);
    expect((await ctx.bus.dispatch(operator, { limit: 1 })).attempted).toBe(1);
    expect(ctx.bus.pause(operator, true, '').error).toBe('reason_required');
    expect(ctx.bus.pause(producer, true, 'x').error).toBe('forbidden');
    ctx.bus.pause(operator, true, 'maintenance');
    expect(await ctx.bus.dispatch(operator)).toMatchObject({ paused: true, attempted: 0 });
    expect(ctx.bus.getMetrics(operator).metrics.lag).toBe(1);
    ctx.bus.pause(operator, false, 'done');
    expect((await ctx.bus.dispatch(operator)).attempted).toBe(1);
  });

  it('DLQ requeue needs a human with a reason and is limited', async () => {
    let healthy = false;
    const ctx = withConsumer(() => { if (!healthy) throw new Error('x'); }, { maxAttempts: 1, maxRequeues: 1 });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    const [item] = ctx.bus.listDlq(auditor).items;
    expect(ctx.bus.listDlq(producer).error).toBe('forbidden');
    expect(ctx.bus.resolveDlq(auditor, item.id, 'requeue', 'x').error).toBe('forbidden');
    expect(ctx.bus.resolveDlq(operator, item.id, 'requeue', '').error).toBe('reason_required');
    expect(ctx.bus.resolveDlq(operator, item.id, 'explode', 'x').error).toBe('invalid_action');
    expect(ctx.bus.resolveDlq(operator, 'dlq_none', 'discard', 'x').error).toBe('not_found');
    healthy = true;
    expect(ctx.bus.resolveDlq(operator, item.id, 'requeue', 'handler fixed').ok).toBe(true);
    expect(ctx.bus.resolveDlq(operator, item.id, 'discard', 'again').error).toBe('already_resolved');
    await ctx.bus.dispatch(operator);
    expect(ctx.bus.getMetrics(operator).metrics.delivered).toBe(1);
    healthy = false;
  });

  it('requeue limit and discard path', async () => {
    const ctx = withConsumer(() => { throw new Error('x'); }, { maxAttempts: 1, maxRequeues: 1 });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    const first = ctx.bus.listDlq(operator).items[0];
    ctx.bus.resolveDlq(operator, first.id, 'requeue', 'try');
    await ctx.bus.dispatch(operator);
    const open = ctx.bus.listDlq(operator, 'open').items;
    expect(open).toHaveLength(1);
    expect(ctx.bus.resolveDlq(operator, open[0].id, 'discard', 'poison event').item.status).toBe('discarded');
  });

  it('consumers receive upcast payloads for older events, else the event is dead-lettered', async () => {
    const ctx = setup();
    ctx.bus.setActiveVersion(admin, 'complaint.filed', 1, 'keep');
    const seen = [];
    ctx.bus.subscribe(admin, 'v2-only', {
      types: ['complaint.filed'], versions: { 'complaint.filed': [2] }, handler: (e) => seen.push([e.version, e.payload.channel]),
    });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    expect(ctx.bus.listDlq(operator).items[0].reason).toBe('unsupported_version');
    expect(ctx.bus.registerUpcaster(admin, 'complaint.filed', 1, (p) => ({ ...p, channel: 'web' })).ok).toBe(true);
    ctx.bus.publish(producer, filed({ caseId: 'case-2', idempotencyKey: 'k-up' }));
    await ctx.bus.dispatch(operator);
    expect(seen).toEqual([[2, 'web']]);
    expect(ctx.bus.registerUpcaster(admin, 'complaint.filed', 5, () => ({})).error).toBe('invalid_upcaster');
  });

  it('a throwing upcaster dead-letters instead of crashing', async () => {
    const ctx = setup();
    ctx.bus.subscribe(admin, 'v2', { types: ['complaint.filed'], versions: { 'complaint.filed': [2] }, handler() {} });
    ctx.bus.registerUpcaster(admin, 'complaint.filed', 1, () => { throw new Error('bad'); });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    expect(ctx.bus.listDlq(operator).items).toHaveLength(1);
  });
});

describe('replay', () => {
  async function ready() {
    const calls = [];
    const ctx = setup();
    ctx.bus.subscribe(admin, 'c', {
      types: ['complaint.filed', 'complaint.assigned', 'complaint.closed'], handler: (e, c) => { calls.push([e.type, c.replay]); },
    });
    publishAll(ctx.bus, [filed(), assigned(), scheduled(), completed(), closed()]);
    await ctx.bus.dispatch(operator);
    return { ...ctx, calls };
  }

  it('re-delivers a sequence range with ctx.replay set, after a dry run', async () => {
    const ctx = await ready();
    ctx.calls.length = 0;
    const dry = await ctx.bus.replay(operator, { consumerId: 'c', caseId: 'case-1', fromSeq: 2, reason: 'audit', dryRun: true });
    expect(dry.eventIds).toHaveLength(2);
    expect(ctx.calls).toEqual([]);
    const res = await ctx.bus.replay(operator, { consumerId: 'c', caseId: 'case-1', fromSeq: 2, reason: 'audit' });
    expect(res.count).toBe(2);
    expect(ctx.calls).toEqual([['complaint.assigned', true], ['complaint.closed', true]]);
    expect(ctx.bus.auditLog().map((e) => e.type)).toContain('replay_finished');
  });

  it('needs operator, reason, a known consumer and case, and respects the size limit', async () => {
    const ctx = await ready();
    const base = { consumerId: 'c', caseId: 'case-1', reason: 'r' };
    expect((await ctx.bus.replay(producer, base)).error).toBe('forbidden');
    expect((await ctx.bus.replay(operator, { ...base, consumerId: 'zz' })).error).toBe('unknown_consumer');
    expect((await ctx.bus.replay(operator, { ...base, reason: '' })).error).toBe('reason_required');
    expect((await ctx.bus.replay(operator, { ...base, caseId: 'nope' })).error).toBe('unknown_case');
    const tiny = setup({ maxReplayEvents: 1 });
    tiny.bus.subscribe(admin, 'c', { types: ['complaint.filed', 'complaint.assigned'], handler() {} });
    publishAll(tiny.bus, [filed(), assigned()]);
    expect((await tiny.bus.replay(operator, base)).error).toBe('replay_too_large');
  });

  it('a failing replay does not throw and can dead-letter', async () => {
    const ctx = setup({ maxAttempts: 1 });
    let fail = false;
    ctx.bus.subscribe(admin, 'c', { types: ['complaint.filed'], handler: () => { if (fail) throw new Error('x'); } });
    ctx.bus.publish(producer, filed());
    await ctx.bus.dispatch(operator);
    fail = true;
    await ctx.bus.replay(operator, { consumerId: 'c', caseId: 'case-1', reason: 'r' });
    expect(ctx.bus.listDlq(operator).items).toHaveLength(1);
  });
});

describe('audit, retention, deletion', () => {
  it('chain detects edits, reorders and truncation', () => {
    const { bus } = setup();
    publishAll(bus, [filed(), assigned()]);
    const log = bus.auditLog();
    expect(verifyAuditChain(log).ok).toBe(true);
    const edited = structuredClone(log);
    edited.at(-1).data.seq = 99;
    expect(verifyAuditChain(edited).ok).toBe(false);
    expect(verifyAuditChain([log[1], log[0], ...log.slice(2)]).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
    bus.auditLog()[0].type = 'forged';
    expect(bus.verifyAudit().ok).toBe(true);
  });

  it('export is auditor only, case-scoped and holds no payload values', async () => {
    const { bus } = setup();
    bus.subscribe(admin, 'c', { types: ['complaint.filed'], handler() {} });
    publishAll(bus, [filed(), assigned()]);
    publishAll(bus, [filed({ caseId: 'case-2', idempotencyKey: 'k-b', payload: { category: 'power', ward: 'ward-zz', urgency: 'urgent' } })]);
    await bus.dispatch(operator);
    expect(bus.exportAudit(operator, {}).error).toBe('forbidden');
    const out = bus.exportAudit(auditor, { caseId: 'case-2' });
    expect(out.chainOk).toBe(true);
    const text = JSON.stringify(out.events);
    expect(text).toContain('case-2');
    expect(text).not.toContain('case-1');
    expect(text).not.toContain('ward-zz');
    expect(text).not.toContain('dept-water');
  });

  it('purge redacts payloads past the window and blocks replay of them', async () => {
    const ctx = setup({ payloadRetentionDays: 1 });
    ctx.bus.subscribe(admin, 'c', { types: ['complaint.filed'], handler() {} });
    ctx.bus.publish(producer, filed());
    expect(ctx.bus.purge(operator).error).toBe('forbidden');
    expect(ctx.bus.purge(admin).redacted).toBe(0);
    ctx.advance(25 * 3600 * 1000);
    expect(ctx.bus.purge(admin).redacted).toBe(1);
    expect(ctx.bus.purge(admin).redacted).toBe(0);
    expect((await ctx.bus.replay(operator, { consumerId: 'c', caseId: 'case-1', reason: 'r' })).error).toBe('payload_redacted');
  });

  it('case deletion removes payloads, stops delivery and blocks new events', async () => {
    const ctx = setup();
    const seen = [];
    ctx.bus.subscribe(admin, 'c', { types: ['complaint.filed', 'complaint.assigned'], handler: (e) => seen.push(e.type) });
    publishAll(ctx.bus, [filed(), assigned()]);
    expect(ctx.bus.deleteCase(operator, 'case-1').error).toBe('forbidden');
    expect(ctx.bus.deleteCase(admin, 'nope').error).toBe('not_found');
    expect(ctx.bus.deleteCase(admin, 'case-1').ok).toBe(true);
    await ctx.bus.dispatch(operator);
    expect(seen).toEqual([]);
    expect(ctx.bus.publish(producer, scheduled()).error).toBe('case_deleted');
    expect(ctx.bus.auditLog().some((e) => e.type === 'case_deleted')).toBe(true);
  });

  it('observer errors do not break the bus and events carry no payload', () => {
    const events = [];
    let first = true;
    const bus = createDefaultWorkflowEventBus({
      now: () => T0,
      onEvent: (e) => { events.push(e); if (first) { first = false; throw new Error('obs'); } },
    });
    expect(bus.publish(producer, filed()).ok).toBe(true);
    expect(JSON.stringify(events)).not.toContain('ward-b');
  });
});

describe('determinism', () => {
  it('same calls and clock give identical audit chains', async () => {
    const run = async () => {
      const ctx = setup();
      ctx.bus.subscribe(admin, 'c', { types: ['complaint.filed'], handler() { throw new Error('x'); } });
      publishAll(ctx.bus, [filed(), assigned()]);
      await ctx.bus.dispatch(operator);
      return ctx.bus.auditLog();
    };
    expect(await run()).toEqual(await run());
  });
});
