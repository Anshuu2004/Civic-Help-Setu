/**
 * Civic workflow event bus with replayable audit and idempotent handlers (#2829).
 *
 * A pure, in-memory, dependency-free core for the complaint, assignment, inspection and
 * closure events of a civic case. The clock is injectable, so behaviour is deterministic.
 *
 *  - Schema registry: versioned event schemas with strict field types. A new version may
 *    not remove or retype a required field and may not add a required one. Unknown
 *    fields and free text are rejected, so payloads carry ids, codes and enums only.
 *  - Ordering: each case has a producer sequence number that must be exactly the next
 *    one, and a lifecycle (filed, assigned, inspection scheduled, inspection completed,
 *    closed) that must be respected.
 *  - Idempotency: a producer idempotency key makes publishing safe to retry. A consumer
 *    ledger makes delivery at-most-once per (consumer, event) unless an operator replays.
 *  - Retries: failed handlers retry with capped exponential backoff and deterministic
 *    jitter. After `maxAttempts` the delivery moves to a dead-letter queue (DLQ).
 *  - Human oversight: the DLQ is resolved by an operator with a recorded reason
 *    (requeue or discard). Replay needs an operator, a reason and a size limit.
 *  - Audit: every publish, delivery outcome, replay, DLQ decision and denial appends a
 *    SHA-256 hash-chained event. The export carries ids, types and counts, never payloads.
 *  - Retention: payloads can be redacted after a window; case deletion keeps a tombstone.
 *
 * This is separate from `civicDomainEventBusService.js` and does not change it. There is
 * no network, database or timer here. A real deployment supplies durable storage and a
 * scheduler that calls `dispatch`.
 */

export const SCHEMA_VERSION = 1;
export const ROLES = Object.freeze(['producer', 'operator', 'auditor', 'admin']);

const PERMISSIONS = {
  producer: ['publish'],
  operator: ['dispatch', 'replay', 'resolve_dlq', 'pause', 'view_dlq', 'view_metrics'],
  auditor: ['export_audit', 'view_dlq', 'view_metrics'],
  admin: ['register_schema', 'set_active_version', 'delete_case', 'purge', 'subscribe', 'view_metrics'],
};

export function can(actor, permission) {
  return Boolean(
    actor &&
      typeof actor.role === 'string' &&
      Object.hasOwn(PERMISSIONS, actor.role) &&
      PERMISSIONS[actor.role].includes(permission),
  );
}

export const DEFAULT_CONFIG = Object.freeze({
  maxAttempts: 4,
  backoffBaseMs: 1000,
  backoffCapMs: 60000,
  jitterMs: 250,
  maxReplayEvents: 200,
  maxRequeues: 3,
  maxRetainedEvents: 10000,
  maxDispatchPerCall: 500,
  payloadRetentionDays: 180,
});

/** Case lifecycle: event type -> types allowed immediately before it (null = first). */
export const LIFECYCLE = Object.freeze({
  'complaint.filed': [null],
  'complaint.assigned': ['complaint.filed', 'complaint.assigned', 'inspection.scheduled', 'inspection.completed'],
  'inspection.scheduled': ['complaint.assigned', 'inspection.completed'],
  'inspection.completed': ['inspection.scheduled'],
  'complaint.closed': ['complaint.assigned', 'inspection.completed'],
});

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const TYPE_RE = /^[a-z]+(\.[a-z]+)+$/;
const PII_PATTERNS = [/[^\s@]+@[^\s@]+\.[^\s@]+/, /(?:\+?\d[\s().-]*){10,}/];
const HOUR_MS = 3600 * 1000;

const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });

/* ---------------------------------------------------------------- hashing */

const K = new Uint32Array(64);
{
  const primes = [];
  for (let n = 2; primes.length < 64; n += 1) if (primes.every((p) => n % p)) primes.push(n);
  primes.forEach((p, i) => {
    K[i] = Math.floor((Math.cbrt(p) % 1) * 0x100000000);
  });
}

function utf8(str) {
  return [...new TextEncoder().encode(String(str))];
}

/** SHA-256 of a string as lower-case hex. */
export function sha256Hex(text) {
  const bytes = utf8(text);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (const v of [Math.floor(bitLen / 0x100000000), bitLen >>> 0]) {
    bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  }
  const h = new Uint32Array(8);
  [2, 3, 5, 7, 11, 13, 17, 19].forEach((p, i) => {
    h[i] = Math.floor((Math.sqrt(p) % 1) * 0x100000000);
  });
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = off + i * 4;
      w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(',')}}`;
}

const GENESIS = '0'.repeat(64);

export function hashAuditEvent(event, prevHash) {
  const body = { ...event };
  delete body.hash;
  return sha256Hex(`${prevHash}|${canonicalJson(body)}`);
}

export function verifyAuditChain(events) {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.prevHash !== prev || e.seq !== i + 1 || e.hash !== hashAuditEvent(e, prev)) {
      return { ok: false, brokenAt: i + 1 };
    }
    prev = e.hash;
  }
  return { ok: true, brokenAt: null };
}

/* ---------------------------------------------------------------- schemas */

/**
 * Field spec: { type: 'id' | 'enum' | 'int' | 'bool' | 'timestamp', required?, values?, min?, max? }.
 * No free-text type exists on purpose.
 */
export function validateField(spec, value) {
  switch (spec.type) {
    case 'id':
      return typeof value === 'string' && ID_RE.test(value) && !PII_PATTERNS.some((re) => re.test(value));
    case 'enum':
      return typeof value === 'string' && spec.values.includes(value);
    case 'int':
      return (
        Number.isInteger(value) && value >= (spec.min ?? -Infinity) && value <= (spec.max ?? Infinity)
      );
    case 'bool':
      return typeof value === 'boolean';
    case 'timestamp':
      return Number.isInteger(value) && value > 0 && value < 8.64e15;
    default:
      return false;
  }
}

const FIELD_TYPES = ['id', 'enum', 'int', 'bool', 'timestamp'];

/** Synthetic default schemas for the five workflow events (version 1), plus a v2 of filed. */
export const DEFAULT_SCHEMAS = Object.freeze([
  {
    type: 'complaint.filed',
    version: 1,
    fields: {
      category: { type: 'enum', values: ['water', 'roads', 'sanitation', 'power', 'other'], required: true },
      ward: { type: 'id', required: true },
      urgency: { type: 'enum', values: ['normal', 'urgent'], required: true },
    },
  },
  {
    type: 'complaint.filed',
    version: 2,
    fields: {
      category: { type: 'enum', values: ['water', 'roads', 'sanitation', 'power', 'other'], required: true },
      ward: { type: 'id', required: true },
      urgency: { type: 'enum', values: ['normal', 'urgent'], required: true },
      channel: { type: 'enum', values: ['web', 'phone', 'counter'] },
    },
  },
  {
    type: 'complaint.assigned',
    version: 1,
    fields: { department: { type: 'id', required: true }, officer: { type: 'id', required: true } },
  },
  {
    type: 'inspection.scheduled',
    version: 1,
    fields: { inspector: { type: 'id', required: true }, scheduledFor: { type: 'timestamp', required: true } },
  },
  {
    type: 'inspection.completed',
    version: 1,
    fields: {
      inspector: { type: 'id', required: true },
      outcome: { type: 'enum', values: ['resolved_on_site', 'needs_work', 'no_issue_found'], required: true },
    },
  },
  {
    type: 'complaint.closed',
    version: 1,
    fields: {
      resolution: { type: 'enum', values: ['resolved', 'duplicate', 'rejected', 'withdrawn'], required: true },
      citizenNotified: { type: 'bool', required: true },
    },
  },
]);

/* ------------------------------------------------------------------- bus */

export function createWorkflowEventBus(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const schemas = new Map(); // type -> Map(version -> schema)
  const active = new Map(); // type -> version producers must use
  const upcasters = new Map(); // `${type}|${from}` -> fn
  const events = []; // accepted events, publish order
  const byKey = new Map(); // idempotency key -> { eventId, hash }
  const byId = new Map();
  const cases = new Map(); // caseId -> { lastSeq, lastType, deleted }
  const consumers = new Map();
  const deliveries = new Map(); // `${consumer}|${eventId}` -> state
  const dlq = new Map();
  const audit = [];
  const metrics = {
    published: 0, duplicates: 0, rejected: 0, delivered: 0, retried: 0,
    deadLettered: 0, replayed: 0, denied: 0, handlerErrors: 0,
  };
  let paused = false;
  let counter = 0;

  const nextId = (p) => {
    counter += 1;
    return `${p}_${sha256Hex(`${p}|${counter}|${now()}`).slice(0, 12)}`;
  };
  const ref = (actor) => (actor?.id ? sha256Hex(`actor|${actor.id}`).slice(0, 12) : null);

  const emit = (type, actor, targetId, data = {}) => {
    const prevHash = audit.length ? audit[audit.length - 1].hash : GENESIS;
    const e = {
      seq: audit.length + 1, schema: SCHEMA_VERSION, at: now(), type,
      actorRole: actor?.role || 'unknown', actorRef: ref(actor), targetId, data, prevHash,
    };
    e.hash = hashAuditEvent(e, prevHash);
    audit.push(e);
    if (typeof options.onEvent === 'function') {
      try {
        options.onEvent({ type, at: e.at, targetId, role: e.actorRole });
      } catch {
        /* observers must not break the bus */
      }
    }
  };

  const deny = (actor, action, targetId) => {
    metrics.denied += 1;
    emit('access_denied', actor, targetId, { action });
    return fail('forbidden');
  };

  /* ---- schema registry ---- */

  function registerSchema(actor, schema) {
    if (!can(actor, 'register_schema')) return deny(actor, 'register_schema', schema?.type ?? null);
    if (!schema || typeof schema.type !== 'string' || !TYPE_RE.test(schema.type)) return fail('invalid_schema');
    if (!Number.isInteger(schema.version) || schema.version < 1) return fail('invalid_schema');
    if (!schema.fields || typeof schema.fields !== 'object' || Array.isArray(schema.fields)) return fail('invalid_schema');
    const fields = {};
    for (const [name, spec] of Object.entries(schema.fields)) {
      if (!/^[a-z][A-Za-z0-9]{0,31}$/.test(name) || !spec || !FIELD_TYPES.includes(spec.type)) {
        return fail('invalid_schema', name);
      }
      if (spec.type === 'enum' && (!Array.isArray(spec.values) || spec.values.length === 0)) {
        return fail('invalid_schema', name);
      }
      fields[name] = { ...spec, required: Boolean(spec.required) };
    }
    const versions = schemas.get(schema.type) || new Map();
    if (versions.has(schema.version)) return fail('version_exists');
    if (schema.version !== versions.size + 1) return fail('version_gap');
    if (schema.version > 1) {
      const prev = versions.get(schema.version - 1);
      for (const [name, spec] of Object.entries(prev.fields)) {
        if (spec.required && (!fields[name] || fields[name].type !== spec.type || !fields[name].required)) {
          return fail('breaking_change', name);
        }
      }
      for (const [name, spec] of Object.entries(fields)) {
        if (spec.required && !prev.fields[name]) return fail('breaking_change', name);
      }
    }
    versions.set(schema.version, { type: schema.type, version: schema.version, fields });
    schemas.set(schema.type, versions);
    if (!active.has(schema.type)) active.set(schema.type, schema.version);
    emit('schema_registered', actor, schema.type, { version: schema.version });
    return { ok: true };
  }

  /** Producers may only publish the active version. Lowering it is a rollback. */
  function setActiveVersion(actor, type, version, reason) {
    if (!can(actor, 'set_active_version')) return deny(actor, 'set_active_version', type);
    if (!schemas.get(type)?.has(version)) return fail('unknown_version');
    if (typeof reason !== 'string' || !reason.trim()) return fail('reason_required');
    const from = active.get(type);
    active.set(type, version);
    emit('active_version_set', actor, type, { from, to: version });
    return { ok: true };
  }

  function registerUpcaster(actor, type, from, fn) {
    if (!can(actor, 'register_schema')) return deny(actor, 'register_upcaster', type);
    if (typeof fn !== 'function' || !schemas.get(type)?.has(from) || !schemas.get(type)?.has(from + 1)) {
      return fail('invalid_upcaster');
    }
    upcasters.set(`${type}|${from}`, fn);
    return { ok: true };
  }

  function validatePayload(schema, payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail('invalid_payload');
    for (const key of Object.keys(payload)) {
      if (!Object.hasOwn(schema.fields, key)) return fail('unknown_field', key);
    }
    for (const [name, spec] of Object.entries(schema.fields)) {
      const present = Object.hasOwn(payload, name) && payload[name] !== undefined;
      if (!present) {
        if (spec.required) return fail('missing_field', name);
        continue;
      }
      if (!validateField(spec, payload[name])) return fail('invalid_field', name);
    }
    return { ok: true };
  }

  /* ---- publish ---- */

  /**
   * Publish an event envelope:
   * { type, version, caseId, seq, idempotencyKey, occurredAt, payload }
   */
  function publish(actor, envelope) {
    if (!can(actor, 'publish')) return deny(actor, 'publish', null);
    const reject = (error, detail) => {
      metrics.rejected += 1;
      emit('event_rejected', actor, null, { error, ...(detail !== undefined ? { detail: String(detail) } : {}) });
      return fail(error, detail);
    };
    if (!envelope || typeof envelope !== 'object') return reject('invalid_envelope');
    const { type, version, caseId, seq, idempotencyKey, occurredAt, payload } = envelope;
    if (typeof type !== 'string' || !Object.hasOwn(LIFECYCLE, type) || !schemas.has(type)) return reject('unknown_type');
    if (typeof caseId !== 'string' || !ID_RE.test(caseId)) return reject('invalid_case_id');
    if (typeof idempotencyKey !== 'string' || !ID_RE.test(idempotencyKey)) return reject('invalid_idempotency_key');
    if (!Number.isInteger(seq) || seq < 1) return reject('invalid_seq');
    if (!Number.isInteger(occurredAt) || occurredAt <= 0) return reject('invalid_occurred_at');
    const schema = schemas.get(type).get(version);
    if (!schema) return reject('unknown_version');
    if (active.get(type) !== version) return reject('inactive_version', active.get(type));
    const v = validatePayload(schema, payload);
    if (!v.ok) return reject(v.error, v.detail);

    const bodyHash = sha256Hex(canonicalJson({ type, version, caseId, seq, payload }));
    const known = byKey.get(idempotencyKey);
    if (known) {
      if (known.hash !== bodyHash) return reject('idempotency_conflict');
      metrics.duplicates += 1;
      emit('event_duplicate', actor, known.eventId);
      return { ok: true, duplicate: true, eventId: known.eventId };
    }
    const st = cases.get(caseId) || { lastSeq: 0, lastType: null, deleted: false };
    if (st.deleted) return reject('case_deleted');
    if (seq !== st.lastSeq + 1) return reject('out_of_order', `expected_${st.lastSeq + 1}`);
    if (!LIFECYCLE[type].includes(st.lastType)) return reject('lifecycle_violation', `${st.lastType}->${type}`);
    if (events.length >= config.maxRetainedEvents) return reject('backpressure');

    const id = nextId('evt');
    const evt = {
      id, type, version, caseId, seq, idempotencyKey, occurredAt, publishedAt: now(),
      payload: JSON.parse(JSON.stringify(payload)), bodyHash, payloadRedacted: false,
    };
    events.push(evt);
    byId.set(id, evt);
    byKey.set(idempotencyKey, { eventId: id, hash: bodyHash });
    cases.set(caseId, { lastSeq: seq, lastType: type, deleted: false });
    metrics.published += 1;
    emit('event_published', actor, id, { type, version, caseId, seq });
    return { ok: true, duplicate: false, eventId: id };
  }

  /* ---- consumers and dispatch ---- */

  /**
   * Register a consumer. handler(event, ctx) may be sync or async and must be idempotent
   * on its own side effects: ctx.replay is true during operator replay.
   */
  function subscribe(actor, consumerId, { types, versions, handler }) {
    if (!can(actor, 'subscribe')) return deny(actor, 'subscribe', consumerId);
    if (typeof consumerId !== 'string' || !ID_RE.test(consumerId) || consumers.has(consumerId)) return fail('invalid_consumer');
    if (typeof handler !== 'function' || !Array.isArray(types) || types.length === 0) return fail('invalid_consumer');
    if (!types.every((t) => Object.hasOwn(LIFECYCLE, t))) return fail('unknown_type');
    const supported = {};
    for (const t of types) supported[t] = (versions && versions[t]) || [1];
    consumers.set(consumerId, { id: consumerId, types: [...types], supported, handler });
    emit('consumer_subscribed', actor, consumerId, { types });
    return { ok: true };
  }

  function toVersion(evt, supportedVersions) {
    if (supportedVersions.includes(evt.version)) return { ok: true, version: evt.version, payload: evt.payload };
    // Upcast one step at a time, only upwards, to the highest supported version.
    let v = evt.version;
    let payload = evt.payload;
    const target = Math.max(...supportedVersions);
    while (v < target) {
      const up = upcasters.get(`${evt.type}|${v}`);
      if (!up) return { ok: false };
      try {
        payload = up(JSON.parse(JSON.stringify(payload)));
      } catch {
        return { ok: false };
      }
      v += 1;
      if (supportedVersions.includes(v)) return { ok: true, version: v, payload };
    }
    return { ok: false };
  }

  const backoff = (consumerId, eventId, attempt) => {
    const base = Math.min(config.backoffCapMs, config.backoffBaseMs * 2 ** (attempt - 1));
    const jitter = parseInt(sha256Hex(`${consumerId}|${eventId}|${attempt}`).slice(0, 6), 16) % (config.jitterMs + 1);
    return base + jitter;
  };

  function toDlq(actor, consumerId, evt, reason, attempts) {
    const id = nextId('dlq');
    dlq.set(id, {
      id, consumerId, eventId: evt.id, type: evt.type, caseId: evt.caseId, reason, attempts,
      at: now(), status: 'open', requeues: 0, resolution: null,
    });
    metrics.deadLettered += 1;
    emit('delivery_dead_lettered', actor, id, { consumerId, eventId: evt.id, reason, attempts });
  }

  async function deliver(actor, consumer, evt, replay) {
    const key = `${consumer.id}|${evt.id}`;
    const st = deliveries.get(key) || { attempts: 0, status: 'pending', nextAt: 0 };
    const shaped = toVersion(evt, consumer.supported[evt.type] || [1]);
    if (!shaped.ok) {
      st.status = 'dead';
      deliveries.set(key, st);
      toDlq(actor, consumer.id, evt, 'unsupported_version', st.attempts);
      return;
    }
    st.attempts += 1;
    const view = Object.freeze({
      id: evt.id, type: evt.type, version: shaped.version, caseId: evt.caseId, seq: evt.seq,
      occurredAt: evt.occurredAt, payload: Object.freeze(JSON.parse(JSON.stringify(shaped.payload))),
    });
    try {
      await consumer.handler(view, { attempt: st.attempts, replay: Boolean(replay), idempotencyKey: `${consumer.id}:${evt.id}` });
      st.status = 'done';
      st.nextAt = 0;
      metrics.delivered += 1;
      emit(replay ? 'delivery_replayed' : 'delivery_ok', actor, evt.id, { consumerId: consumer.id, attempt: st.attempts });
    } catch {
      metrics.handlerErrors += 1;
      if (st.attempts >= config.maxAttempts) {
        st.status = 'dead';
        toDlq(actor, consumer.id, evt, 'handler_failed', st.attempts);
      } else {
        st.status = 'retry';
        st.nextAt = now() + backoff(consumer.id, evt.id, st.attempts);
        metrics.retried += 1;
        emit('delivery_retry_scheduled', actor, evt.id, { consumerId: consumer.id, attempt: st.attempts, nextAt: st.nextAt });
      }
    }
    deliveries.set(key, st);
  }

  /** Deliver pending events in (case, seq) order. Later events of a case wait for an earlier retry. */
  async function dispatch(actor, { limit } = {}) {
    if (!can(actor, 'dispatch')) return deny(actor, 'dispatch', null);
    if (paused) return { ok: true, paused: true, attempted: 0 };
    const cap = Math.min(limit ?? config.maxDispatchPerCall, config.maxDispatchPerCall);
    const ordered = [...events].sort((a, b) => (a.caseId < b.caseId ? -1 : a.caseId > b.caseId ? 1 : a.seq - b.seq));
    const blocked = new Set();
    let attempted = 0;
    for (const evt of ordered) {
      if (evt.deleted) continue;
      for (const c of consumers.values()) {
        if (!c.types.includes(evt.type) || attempted >= cap) continue;
        const key = `${c.id}|${evt.id}`;
        const st = deliveries.get(key);
        const waitKey = `${c.id}|${evt.caseId}`;
        if (st && (st.status === 'done' || st.status === 'dead')) continue;
        if (blocked.has(waitKey)) continue;
        if (st && st.nextAt > now()) {
          blocked.add(waitKey);
          continue;
        }
        attempted += 1;
        await deliver(actor, c, evt, false);
        if (deliveries.get(key).status === 'retry') blocked.add(waitKey);
      }
    }
    return { ok: true, paused: false, attempted };
  }

  function pause(actor, on, reason) {
    if (!can(actor, 'pause')) return deny(actor, 'pause', null);
    if (typeof reason !== 'string' || !reason.trim()) return fail('reason_required');
    paused = Boolean(on);
    emit(paused ? 'dispatch_paused' : 'dispatch_resumed', actor, null);
    return { ok: true, paused };
  }

  /**
   * Operator replay of already-recorded events to one consumer. The handler sees
   * ctx.replay === true. dryRun reports what would be sent without calling handlers.
   */
  async function replay(actor, { consumerId, caseId, fromSeq = 1, toSeq = Infinity, reason, dryRun = false } = {}) {
    if (!can(actor, 'replay')) return deny(actor, 'replay', consumerId ?? null);
    const c = consumers.get(consumerId);
    if (!c) return fail('unknown_consumer');
    if (typeof reason !== 'string' || !reason.trim()) return fail('reason_required');
    if (typeof caseId !== 'string' || !cases.has(caseId)) return fail('unknown_case');
    const selected = events
      .filter((e) => e.caseId === caseId && !e.deleted && e.seq >= fromSeq && e.seq <= toSeq && c.types.includes(e.type))
      .sort((a, b) => a.seq - b.seq);
    if (selected.length > config.maxReplayEvents) return fail('replay_too_large', selected.length);
    const redacted = selected.filter((e) => e.payloadRedacted);
    if (redacted.length) return fail('payload_redacted', redacted.length);
    if (dryRun) return { ok: true, dryRun: true, eventIds: selected.map((e) => e.id) };
    emit('replay_started', actor, consumerId, { caseId, count: selected.length });
    for (const evt of selected) {
      deliveries.delete(`${c.id}|${evt.id}`);
      await deliver(actor, c, evt, true);
      metrics.replayed += 1;
    }
    emit('replay_finished', actor, consumerId, { caseId, count: selected.length });
    return { ok: true, dryRun: false, count: selected.length };
  }

  /* ---- DLQ ---- */

  const dlqView = (d) => ({ ...d });

  function listDlq(actor, status) {
    if (!can(actor, 'view_dlq')) return deny(actor, 'view_dlq', null);
    return { ok: true, items: [...dlq.values()].filter((d) => !status || d.status === status).map(dlqView) };
  }

  /** Human decision on a dead letter: 'requeue' or 'discard', with a recorded reason. */
  function resolveDlq(actor, dlqId, action, reason) {
    if (!can(actor, 'resolve_dlq')) return deny(actor, 'resolve_dlq', dlqId);
    const d = dlq.get(dlqId);
    if (!d) return fail('not_found');
    if (d.status !== 'open') return fail('already_resolved');
    if (!['requeue', 'discard'].includes(action)) return fail('invalid_action');
    if (typeof reason !== 'string' || !reason.trim()) return fail('reason_required');
    const clean = reason.replace(/[<>]/g, '').trim().slice(0, 200);
    if (action === 'requeue') {
      if (d.requeues >= config.maxRequeues) return fail('requeue_limit');
      const evt = byId.get(d.eventId);
      if (evt.payloadRedacted || evt.deleted) return fail('payload_redacted');
      d.requeues += 1;
      deliveries.delete(`${d.consumerId}|${d.eventId}`);
      d.status = 'requeued';
    } else {
      d.status = 'discarded';
    }
    d.resolution = { action, reason: clean, at: now(), by: ref(actor) };
    emit('dlq_resolved', actor, dlqId, { action, eventId: d.eventId, consumerId: d.consumerId });
    return { ok: true, item: dlqView(d) };
  }

  /* ---- retention, deletion, audit, metrics ---- */

  function purge(actor) {
    if (!can(actor, 'purge')) return deny(actor, 'purge', null);
    const cutoff = now() - config.payloadRetentionDays * 24 * HOUR_MS;
    let redacted = 0;
    for (const evt of events) {
      if (!evt.payloadRedacted && evt.publishedAt < cutoff) {
        evt.payload = {};
        evt.payloadRedacted = true;
        redacted += 1;
      }
    }
    emit('payloads_purged', actor, null, { redacted });
    return { ok: true, redacted };
  }

  function deleteCase(actor, caseId) {
    if (!can(actor, 'delete_case')) return deny(actor, 'delete_case', caseId);
    const st = cases.get(caseId);
    if (!st) return fail('not_found');
    for (const evt of events) {
      if (evt.caseId === caseId) {
        evt.payload = {};
        evt.payloadRedacted = true;
        evt.deleted = true;
      }
    }
    st.deleted = true;
    emit('case_deleted', actor, caseId);
    return { ok: true };
  }

  function exportAudit(actor, { caseId } = {}) {
    if (!can(actor, 'export_audit')) return deny(actor, 'export_audit', caseId ?? null);
    const ids = caseId ? new Set(events.filter((e) => e.caseId === caseId).map((e) => e.id)) : null;
    const rows = audit.filter((e) => !ids || ids.has(e.targetId) || e.data?.caseId === caseId);
    emit('audit_exported', actor, caseId ?? null, { events: rows.length });
    return { ok: true, chainOk: verifyAuditChain(audit).ok, events: JSON.parse(JSON.stringify(rows)) };
  }

  function getMetrics(actor) {
    if (!can(actor, 'view_metrics')) return deny(actor, 'view_metrics', null);
    let lag = 0;
    for (const evt of events) {
      for (const c of consumers.values()) {
        if (!c.types.includes(evt.type) || evt.deleted) continue;
        const st = deliveries.get(`${c.id}|${evt.id}`);
        if (!st || st.status === 'retry') lag += 1;
      }
    }
    return { ok: true, metrics: { ...metrics, lag, openDlq: [...dlq.values()].filter((d) => d.status === 'open').length, paused } };
  }

  return {
    config,
    registerSchema,
    registerUpcaster,
    setActiveVersion,
    publish,
    subscribe,
    dispatch,
    pause,
    replay,
    listDlq,
    resolveDlq,
    purge,
    deleteCase,
    exportAudit,
    getMetrics,
    verifyAudit: () => verifyAuditChain(audit),
    auditLog: () => JSON.parse(JSON.stringify(audit)),
    activeVersion: (type) => active.get(type) ?? null,
  };
}

/** Convenience: a bus with the default synthetic schemas already registered. */
export function createDefaultWorkflowEventBus(options = {}) {
  const bus = createWorkflowEventBus(options);
  const admin = { id: 'bootstrap', role: 'admin' };
  for (const s of DEFAULT_SCHEMAS) bus.registerSchema(admin, s);
  return bus;
}
