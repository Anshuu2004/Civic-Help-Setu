/**
 * Cross-department service dependency graph and referral handoff (#2831).
 *
 * A pure, dependency-free core. A versioned graph holds services, the departments that
 * own them, the documents they need, and the referral and prerequisite links between
 * services. The module can:
 *
 *  - validate a graph: dangling links, services with no owner, wrong link kinds, links
 *    to retired services, self referrals and CIRCULAR referral or prerequisite chains
 *    (strongly connected components), plus warnings for stale or unsourced data;
 *  - change it only through reviewed drafts (the author cannot publish their own draft,
 *    a draft with errors cannot be published, a stale base is rejected), keeping every
 *    published version immutable with a diff and a rollback that publishes an older
 *    version as a new one;
 *  - answer questions: referral paths, the documents a handoff needs, and the impact of
 *    retiring a node;
 *  - run referrals at case level with consent, loop prevention and a hop limit, with
 *    every suggestion advisory until a caseworker confirms it;
 *  - keep a hash-chained audit and a citizen/staff issue queue for wrong or broken links.
 *
 * No storage, network or UI. The clock is injectable. All data in tests is synthetic;
 * real department data must come from the owning departments with a source reference.
 */

export const SCHEMA_VERSION = 1;

export const NODE_KINDS = Object.freeze(['service', 'department', 'document']);
export const EDGE_TYPES = Object.freeze(['owned_by', 'requires_document', 'referral', 'prerequisite']);
/** Which node kinds each edge type may connect: [from kind, to kind]. */
export const EDGE_SHAPES = Object.freeze({
  owned_by: ['service', 'department'],
  requires_document: ['service', 'document'],
  referral: ['service', 'service'],
  prerequisite: ['service', 'service'],
});
export const SOURCE_KINDS = Object.freeze(['official_notice', 'department_confirmation', 'staff_entry']);

export const DEFAULT_CONFIG = Object.freeze({
  staleDays: 180,
  maxDepth: 4,
  maxHops: 3,
  maxNodes: 5000,
  maxEdges: 20000,
  maxOps: 500,
  referralRetentionDays: 90,
});

const DAY_MS = 86400000;
const ID_RE = /^[a-z][a-z0-9_.-]{1,63}$/;
const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });

const PERMISSIONS = {
  editor: ['draft', 'view_drafts', 'resolve_issue'],
  approver: ['publish', 'reject', 'rollback', 'view_drafts', 'resolve_issue'],
  caseworker: ['referral', 'confirm_referral', 'view_graph'],
  auditor: ['export_audit', 'view_graph', 'view_drafts'],
  public: ['view_graph', 'report_issue'],
};

export function can(actor, permission) {
  return Boolean(
    actor &&
      typeof actor.role === 'string' &&
      Object.hasOwn(PERMISSIONS, actor.role) &&
      PERMISSIONS[actor.role].includes(permission),
  );
}

/* ---------------------------------------------------------------- hashing */

const K = new Uint32Array(64);
{
  const primes = [];
  for (let n = 2; primes.length < 64; n += 1) if (primes.every((p) => n % p)) primes.push(n);
  primes.forEach((p, i) => {
    K[i] = Math.floor((Math.cbrt(p) % 1) * 0x100000000);
  });
}

/** SHA-256 of a string as lower-case hex. */
export function sha256Hex(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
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
    if (e.prevHash !== prev || e.seq !== i + 1 || e.hash !== hashAuditEvent(e, prev)) return { ok: false, brokenAt: i + 1 };
    prev = e.hash;
  }
  return { ok: true, brokenAt: null };
}

/* ------------------------------------------------------------ graph basics */

export const emptyGraph = () => ({ version: 0, publishedAt: null, nodes: {}, edges: {} });

export const edgeId = (type, from, to) => `${type}:${from}>${to}`;

const cleanLabel = (s) =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);

function normaliseSource(src) {
  if (!src || !SOURCE_KINDS.includes(src.kind) || typeof src.ref !== 'string') return null;
  const ref = cleanLabel(src.ref).slice(0, 80);
  return ref ? { kind: src.kind, ref } : null;
}

function normaliseNode(n) {
  if (!n || typeof n.id !== 'string' || !ID_RE.test(n.id) || !NODE_KINDS.includes(n.kind)) return fail('invalid_node');
  const label = cleanLabel(n.label);
  if (!label) return fail('invalid_node', 'label');
  const verifiedAt = n.verifiedAt ?? null;
  if (verifiedAt !== null && (!Number.isInteger(verifiedAt) || verifiedAt <= 0)) return fail('invalid_node', 'verifiedAt');
  const source = n.source == null ? null : normaliseSource(n.source);
  if (n.source != null && !source) return fail('invalid_node', 'source');
  return {
    ok: true,
    node: { id: n.id, kind: n.kind, label, status: n.status === 'retired' ? 'retired' : 'active', entry: Boolean(n.entry), source, verifiedAt },
  };
}

function normaliseEdge(e) {
  if (!e || !EDGE_TYPES.includes(e.type) || typeof e.from !== 'string' || typeof e.to !== 'string') return fail('invalid_edge');
  if (!ID_RE.test(e.from) || !ID_RE.test(e.to)) return fail('invalid_edge');
  const verifiedAt = e.verifiedAt ?? null;
  if (verifiedAt !== null && (!Number.isInteger(verifiedAt) || verifiedAt <= 0)) return fail('invalid_edge', 'verifiedAt');
  const source = e.source == null ? null : normaliseSource(e.source);
  if (e.source != null && !source) return fail('invalid_edge', 'source');
  const edge = { id: edgeId(e.type, e.from, e.to), type: e.type, from: e.from, to: e.to, source, verifiedAt };
  if (e.type === 'referral') {
    edge.condition = typeof e.condition === 'string' && ID_RE.test(e.condition) ? e.condition : null;
    edge.consentRequired = e.consentRequired !== false;
  }
  return { ok: true, edge };
}

/** Apply change operations to a graph copy. Returns { ok, graph } or an error. */
export function applyChanges(graph, ops, config = DEFAULT_CONFIG) {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > config.maxOps) return fail('invalid_ops');
  const g = JSON.parse(JSON.stringify(graph));
  for (const [i, op] of ops.entries()) {
    const at = `op_${i}`;
    if (!op || typeof op.op !== 'string') return fail('invalid_op', at);
    if (op.op === 'add_node') {
      const r = normaliseNode(op.node);
      if (!r.ok) return fail(r.error, `${at}:${r.detail ?? ''}`);
      if (Object.hasOwn(g.nodes, r.node.id)) return fail('duplicate_node', r.node.id);
      g.nodes[r.node.id] = r.node;
    } else if (op.op === 'update_node') {
      if (typeof op.id !== 'string' || !Object.hasOwn(g.nodes, op.id)) return fail('unknown_node', at);
      const r = normaliseNode({ ...g.nodes[op.id], ...(op.patch || {}), id: op.id, kind: g.nodes[op.id].kind });
      if (!r.ok) return fail(r.error, at);
      g.nodes[op.id] = r.node;
    } else if (op.op === 'retire_node') {
      if (typeof op.id !== 'string' || !Object.hasOwn(g.nodes, op.id)) return fail('unknown_node', at);
      g.nodes[op.id].status = 'retired';
    } else if (op.op === 'add_edge') {
      const r = normaliseEdge(op.edge);
      if (!r.ok) return fail(r.error, `${at}:${r.detail ?? ''}`);
      if (Object.hasOwn(g.edges, r.edge.id)) return fail('duplicate_edge', r.edge.id);
      g.edges[r.edge.id] = r.edge;
    } else if (op.op === 'remove_edge') {
      if (typeof op.id !== 'string' || !Object.hasOwn(g.edges, op.id)) return fail('unknown_edge', at);
      delete g.edges[op.id];
    } else {
      return fail('invalid_op', at);
    }
    if (Object.keys(g.nodes).length > config.maxNodes || Object.keys(g.edges).length > config.maxEdges) return fail('graph_too_large');
  }
  return { ok: true, graph: g };
}

/* ------------------------------------------------------------- algorithms */

/** Tarjan strongly connected components, iterative, over the given edge types. */
export function findCycles(graph, types) {
  const adj = new Map();
  for (const id of Object.keys(graph.nodes)) adj.set(id, []);
  for (const e of Object.values(graph.edges)) {
    if (types.includes(e.type) && adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  }
  for (const list of adj.values()) list.sort();
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const out = [];
  for (const start of [...adj.keys()].sort()) {
    if (idx.has(start)) continue;
    const work = [[start, 0]];
    while (work.length) {
      const [v, i] = work[work.length - 1];
      if (i === 0) {
        idx.set(v, index); low.set(v, index); index += 1;
        stack.push(v); onStack.add(v);
      }
      const nbrs = adj.get(v);
      if (i < nbrs.length) {
        work[work.length - 1][1] += 1;
        const w = nbrs[i];
        if (!idx.has(w)) work.push([w, 0]);
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1][0];
          low.set(parent, Math.min(low.get(parent), low.get(v)));
        }
        if (low.get(v) === idx.get(v)) {
          const comp = [];
          let w;
          do {
            w = stack.pop(); onStack.delete(w); comp.push(w);
          } while (w !== v);
          if (comp.length > 1) out.push(comp.sort());
        }
      }
    }
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

function longestReferralChain(graph) {
  const adj = new Map();
  for (const e of Object.values(graph.edges)) {
    if (e.type === 'referral' && e.from !== e.to) {
      if (!adj.has(e.from)) adj.set(e.from, []);
      adj.get(e.from).push(e.to);
    }
  }
  const memo = new Map();
  const visiting = new Set();
  const depth = (v) => {
    if (memo.has(v)) return memo.get(v);
    if (visiting.has(v)) return 0; // cycles are reported separately
    visiting.add(v);
    let best = 0;
    for (const w of adj.get(v) || []) best = Math.max(best, 1 + depth(w));
    visiting.delete(v);
    memo.set(v, best);
    return best;
  };
  let max = 0;
  for (const v of Object.keys(graph.nodes)) max = Math.max(max, depth(v));
  return max;
}

/**
 * Validate a graph. Errors block publishing; warnings do not.
 * Returns { ok, errors: [{code, ref, detail}], warnings: [...], stats }.
 */
export function validateGraph(graph, { now = Date.now(), config = DEFAULT_CONFIG } = {}) {
  const errors = [];
  const warnings = [];
  const E = (code, ref, detail) => errors.push({ code, ref, ...(detail ? { detail } : {}) });
  const W = (code, ref, detail) => warnings.push({ code, ref, ...(detail ? { detail } : {}) });
  const nodes = graph.nodes;
  const owners = new Map();
  const inboundReferral = new Set();
  const requiredBy = new Set();

  for (const e of Object.values(graph.edges)) {
    const from = nodes[e.from];
    const to = nodes[e.to];
    if (!from || !to) { E('dangling_edge', e.id, !from ? e.from : e.to); continue; }
    const [fk, tk] = EDGE_SHAPES[e.type];
    if (from.kind !== fk || to.kind !== tk) { E('wrong_edge_kinds', e.id); continue; }
    if (e.type === 'owned_by') owners.set(e.from, [...(owners.get(e.from) || []), e.to]);
    if (e.type === 'requires_document') requiredBy.add(e.to);
    if (e.type === 'referral') {
      if (e.from === e.to) E('self_referral', e.id);
      else inboundReferral.add(e.to);
    }
    if (e.type === 'prerequisite' && e.from === e.to) E('self_prerequisite', e.id);
    if ((e.type === 'referral' || e.type === 'prerequisite') && to.status === 'retired' && from.status === 'active') {
      E('link_to_retired', e.id, e.to);
    }
    if (!e.source) W('missing_source', e.id);
    else if (e.verifiedAt && now - e.verifiedAt > config.staleDays * DAY_MS) W('stale_verification', e.id);
  }

  for (const n of Object.values(nodes)) {
    if (n.kind === 'service' && n.status === 'active') {
      const list = owners.get(n.id) || [];
      if (list.length === 0) E('service_without_owner', n.id);
      if (list.length > 1) E('service_with_multiple_owners', n.id);
      if (!n.entry && !inboundReferral.has(n.id)) W('unreachable_service', n.id);
    }
    if (n.kind === 'document' && n.status === 'active' && !requiredBy.has(n.id)) W('orphan_document', n.id);
    if (!n.source) W('missing_source', n.id);
    else if (n.verifiedAt && now - n.verifiedAt > config.staleDays * DAY_MS) W('stale_verification', n.id);
  }

  for (const comp of findCycles(graph, ['referral'])) E('referral_cycle', comp[0], comp.join(','));
  for (const comp of findCycles(graph, ['prerequisite'])) E('prerequisite_cycle', comp[0], comp.join(','));
  const depth = longestReferralChain(graph);
  if (depth > config.maxDepth) W('deep_referral_chain', null, String(depth));

  const sort = (a, b) => (`${a.code}${a.ref}` < `${b.code}${b.ref}` ? -1 : 1);
  errors.sort(sort);
  warnings.sort(sort);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: { nodes: Object.keys(nodes).length, edges: Object.keys(graph.edges).length, longestReferralChain: depth },
  };
}

/** Shortest referral paths (by hop count) from a service to a target, skipping retired services. */
export function findReferralPath(graph, fromId, toId, { maxHops = DEFAULT_CONFIG.maxHops } = {}) {
  if (!graph.nodes[fromId] || !graph.nodes[toId]) return fail('unknown_service');
  if (fromId === toId) return { ok: true, path: [fromId], edges: [] };
  const adj = new Map();
  for (const e of Object.values(graph.edges)) {
    if (e.type !== 'referral' || graph.nodes[e.to]?.status === 'retired') continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push(e);
  }
  for (const l of adj.values()) l.sort((a, b) => (a.to < b.to ? -1 : 1));
  const prev = new Map([[fromId, null]]);
  let frontier = [fromId];
  for (let hop = 1; hop <= maxHops && frontier.length; hop += 1) {
    const next = [];
    for (const v of frontier) {
      for (const e of adj.get(v) || []) {
        if (prev.has(e.to)) continue;
        prev.set(e.to, e);
        if (e.to === toId) {
          const edges = [];
          for (let cur = prev.get(toId); cur; cur = prev.get(cur.from)) edges.unshift(cur);
          return { ok: true, path: [fromId, ...edges.map((x) => x.to)], edges: edges.map((x) => x.id) };
        }
        next.push(e.to);
      }
    }
    frontier = next;
  }
  return fail('no_path');
}

const docsOf = (graph, serviceId) =>
  Object.values(graph.edges)
    .filter((e) => e.type === 'requires_document' && e.from === serviceId)
    .map((e) => e.to)
    .sort();

const ownerOf = (graph, serviceId) =>
  Object.values(graph.edges).find((e) => e.type === 'owned_by' && e.from === serviceId)?.to ?? null;

/**
 * What a handoff to the target needs: its department, the documents it requires, which of
 * those the citizen already holds, and the prerequisites. Advisory only.
 */
export function planHandoff(graph, toServiceId, heldDocuments = []) {
  const n = graph.nodes[toServiceId];
  if (!n || n.kind !== 'service') return fail('unknown_service');
  const held = new Set(Array.isArray(heldDocuments) ? heldDocuments.filter((d) => typeof d === 'string') : []);
  const required = docsOf(graph, toServiceId);
  return {
    ok: true,
    advisory: true,
    service: { id: n.id, label: n.label, status: n.status },
    department: ownerOf(graph, toServiceId),
    requiredDocuments: required,
    missingDocuments: required.filter((d) => !held.has(d)),
    prerequisites: Object.values(graph.edges).filter((e) => e.type === 'prerequisite' && e.from === toServiceId).map((e) => e.to).sort(),
  };
}

/** Which services would be affected if a node were retired: everything that reaches it. */
export function impactOf(graph, nodeId) {
  if (!graph.nodes[nodeId]) return fail('unknown_node');
  const rev = new Map();
  for (const e of Object.values(graph.edges)) {
    if (!rev.has(e.to)) rev.set(e.to, []);
    rev.get(e.to).push(e.from);
  }
  const seen = new Set([nodeId]);
  const queue = [nodeId];
  while (queue.length) {
    const v = queue.shift();
    for (const u of rev.get(v) || []) {
      if (!seen.has(u)) { seen.add(u); queue.push(u); }
    }
  }
  seen.delete(nodeId);
  const affected = [...seen].filter((id) => graph.nodes[id]?.kind === 'service').sort();
  return { ok: true, affectedServices: affected, count: affected.length };
}

/** Diff two graphs by node and edge ids (and changed node fields). */
export function diffGraphs(a, b) {
  const keys = (o) => Object.keys(o).sort();
  const changed = keys(b.nodes).filter((id) => a.nodes[id] && canonicalJson(a.nodes[id]) !== canonicalJson(b.nodes[id]));
  return {
    addedNodes: keys(b.nodes).filter((id) => !a.nodes[id]),
    removedNodes: keys(a.nodes).filter((id) => !b.nodes[id]),
    changedNodes: changed,
    addedEdges: keys(b.edges).filter((id) => !a.edges[id]),
    removedEdges: keys(a.edges).filter((id) => !b.edges[id]),
  };
}

/* ------------------------------------------------------------------ store */

export function createServiceReferralStore(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const versions = [emptyGraph()]; // index = version number
  const drafts = new Map();
  const issues = new Map();
  const referrals = new Map();
  const cases = new Map(); // case hash -> visited service ids
  const audit = [];
  const metrics = { published: 0, rejectedDrafts: 0, referrals: 0, blockedLoops: 0, denied: 0, issues: 0 };
  let counter = 0;

  const nextId = (p) => {
    counter += 1;
    return `${p}_${sha256Hex(`${p}|${counter}|${now()}`).slice(0, 12)}`;
  };
  const ref = (actor) => (actor?.id ? sha256Hex(`actor|${actor.id}`).slice(0, 12) : null);
  const current = () => versions[versions.length - 1];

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
        options.onEvent({ type, at: e.at, role: e.actorRole });
      } catch {
        /* observers must not break the store */
      }
    }
  };

  const deny = (actor, action, targetId, error = 'forbidden') => {
    metrics.denied += 1;
    emit('access_denied', actor, targetId, { action, error });
    return fail(error);
  };

  const check = (graph) => validateGraph(graph, { now: now(), config });

  /** Editors propose a change set. The result carries the validation preview. */
  function propose(actor, ops, summary) {
    if (!can(actor, 'draft')) return deny(actor, 'propose', null);
    const base = current();
    const applied = applyChanges(base, ops, config);
    if (!applied.ok) { emit('draft_rejected', actor, null, { error: applied.error }); return applied; }
    const id = nextId('draft');
    const validation = check(applied.graph);
    drafts.set(id, {
      id, baseVersion: base.version, ops: JSON.parse(JSON.stringify(ops)), author: actor.id, status: 'open',
      summary: cleanLabel(summary).slice(0, 200), createdAt: now(), graph: applied.graph,
    });
    emit('draft_created', actor, id, { baseVersion: base.version, ops: ops.length, errors: validation.errors.length });
    return { ok: true, draftId: id, validation, diff: diffGraphs(base, applied.graph) };
  }

  /** A different approver publishes a clean draft as the next immutable version. */
  function publish(actor, draftId, reason) {
    if (!can(actor, 'publish')) return deny(actor, 'publish', draftId ?? null);
    const d = drafts.get(draftId);
    if (!d) return fail('not_found');
    if (d.status !== 'open') return fail('not_open');
    if (d.author === actor.id) return deny(actor, 'publish', draftId, 'separation_of_duties');
    if (typeof reason !== 'string' || !cleanLabel(reason)) return fail('reason_required');
    if (d.baseVersion !== current().version) return fail('stale_base');
    const validation = check(d.graph);
    if (!validation.ok) return fail('validation_failed', validation.errors.length);
    const graph = { ...d.graph, version: versions.length, publishedAt: now() };
    versions.push(graph);
    d.status = 'published';
    metrics.published += 1;
    emit('version_published', actor, draftId, { version: graph.version, warnings: validation.warnings.length });
    return { ok: true, version: graph.version, warnings: validation.warnings };
  }

  function reject(actor, draftId, reason) {
    if (!can(actor, 'reject')) return deny(actor, 'reject', draftId ?? null);
    const d = drafts.get(draftId);
    if (!d) return fail('not_found');
    if (d.status !== 'open') return fail('not_open');
    if (typeof reason !== 'string' || !cleanLabel(reason)) return fail('reason_required');
    d.status = 'rejected';
    metrics.rejectedDrafts += 1;
    emit('draft_rejected_by_reviewer', actor, draftId, { reasonLength: cleanLabel(reason).length });
    return { ok: true };
  }

  /** Publish an older version again as a new version. It is validated like any other. */
  function rollback(actor, toVersion, reason) {
    if (!can(actor, 'rollback')) return deny(actor, 'rollback', null);
    if (!Number.isInteger(toVersion) || toVersion < 1 || toVersion >= versions.length) return fail('unknown_version');
    if (typeof reason !== 'string' || !cleanLabel(reason)) return fail('reason_required');
    const validation = check(versions[toVersion]);
    if (!validation.ok) return fail('validation_failed', validation.errors.length);
    const graph = { ...JSON.parse(JSON.stringify(versions[toVersion])), version: versions.length, publishedAt: now() };
    versions.push(graph);
    emit('version_rolled_back', actor, String(graph.version), { to: toVersion, version: graph.version });
    return { ok: true, version: graph.version };
  }

  function getGraph(actor, version) {
    if (!can(actor, 'view_graph')) return deny(actor, 'view_graph', null);
    const v = version === undefined ? current().version : version;
    if (!Number.isInteger(v) || v < 0 || v >= versions.length) return fail('unknown_version');
    return { ok: true, graph: JSON.parse(JSON.stringify(versions[v])), asOf: versions[v].publishedAt };
  }

  function getDraft(actor, draftId) {
    if (!can(actor, 'view_drafts')) return deny(actor, 'view_draft', draftId ?? null);
    const d = drafts.get(draftId);
    if (!d) return fail('not_found');
    return { ok: true, status: d.status, baseVersion: d.baseVersion, summary: d.summary, validation: check(d.graph), diff: diffGraphs(versions[d.baseVersion], d.graph) };
  }

  /* ---- case-level referral ---- */

  const caseKey = (caseRef) => sha256Hex(`case|${caseRef}`).slice(0, 20);

  /**
   * Propose a referral between two services for a case. Needs a direct referral link in
   * the published graph, consent when the link requires it, no revisit of a service the
   * case has already been through, and at most `maxHops` referrals per case.
   */
  function startReferral(actor, { caseRef, fromServiceId, toServiceId, consent, heldDocuments } = {}) {
    if (!can(actor, 'referral')) return deny(actor, 'referral', null);
    if (typeof caseRef !== 'string' || !ID_RE.test(caseRef.toLowerCase()) || caseRef.length < 4) return fail('invalid_case_ref');
    const g = current();
    const edge = g.edges[edgeId('referral', fromServiceId, toServiceId)];
    if (!edge) return fail('no_referral_link');
    if (g.nodes[toServiceId].status === 'retired' || g.nodes[fromServiceId].status === 'retired') return fail('service_retired');
    const key = caseKey(caseRef);
    const visited = cases.get(key) || [fromServiceId];
    if (visited.includes(toServiceId)) {
      metrics.blockedLoops += 1;
      emit('referral_loop_blocked', actor, key, { to: toServiceId });
      return fail('circular_referral');
    }
    if (visited.length - 1 >= config.maxHops) {
      emit('referral_hop_limit', actor, key, { hops: visited.length - 1 });
      return { ok: false, error: 'too_many_hops', escalate: 'manual_triage' };
    }
    const plan = planHandoff(g, toServiceId, heldDocuments);
    if (edge.consentRequired) {
      if (!consent || consent.given !== true || !Array.isArray(consent.documentTypes)) return fail('consent_required');
      const allowed = new Set(plan.requiredDocuments);
      if (!consent.documentTypes.every((d) => allowed.has(d))) return fail('consent_exceeds_need');
    }
    const id = nextId('ref');
    referrals.set(id, {
      id, caseKey: key, from: fromServiceId, to: toServiceId, graphVersion: g.version, status: 'proposed',
      proposedBy: actor.id, consentDocs: edge.consentRequired ? [...consent.documentTypes].sort() : [], createdAt: now(),
    });
    cases.set(key, [...visited, toServiceId]);
    metrics.referrals += 1;
    emit('referral_proposed', actor, id, { from: fromServiceId, to: toServiceId, graphVersion: g.version });
    return { ok: true, referralId: id, advisory: true, status: 'proposed', plan, graphVersion: g.version };
  }

  /** A caseworker other than the proposer confirms, so the suggestion is never self-approved. */
  function confirmReferral(actor, referralId) {
    if (!can(actor, 'confirm_referral')) return deny(actor, 'confirm_referral', referralId ?? null);
    const r = referrals.get(referralId);
    if (!r) return fail('not_found');
    if (r.status !== 'proposed') return fail('not_proposed');
    if (r.proposedBy === actor.id) return deny(actor, 'confirm_referral', referralId, 'separation_of_duties');
    r.status = 'confirmed';
    emit('referral_confirmed', actor, referralId);
    return { ok: true, status: 'confirmed', sharedDocumentTypes: [...r.consentDocs] };
  }

  /* ---- issues (correction route) ---- */

  const ISSUE_CODES = ['broken_link', 'wrong_department', 'wrong_document', 'service_closed', 'unclear', 'other'];

  function reportIssue(actor, { targetId, code } = {}) {
    if (!can(actor, 'report_issue')) return deny(actor, 'report_issue', null);
    if (!ISSUE_CODES.includes(code)) return fail('invalid_code');
    const g = current();
    if (typeof targetId !== 'string' || !(Object.hasOwn(g.nodes, targetId) || Object.hasOwn(g.edges, targetId))) return fail('unknown_target');
    const id = nextId('iss');
    issues.set(id, { id, targetId, code, status: 'open', createdAt: now(), resolution: null });
    metrics.issues += 1;
    emit('issue_reported', actor, id, { targetId, code });
    return { ok: true, issueId: id };
  }

  function resolveIssue(actor, issueId, outcome, reason) {
    if (!can(actor, 'resolve_issue')) return deny(actor, 'resolve_issue', issueId ?? null);
    const i = issues.get(issueId);
    if (!i) return fail('not_found');
    if (i.status !== 'open') return fail('not_open');
    if (!['fixed', 'not_a_problem'].includes(outcome)) return fail('invalid_outcome');
    if (typeof reason !== 'string' || !cleanLabel(reason)) return fail('reason_required');
    i.status = 'closed';
    i.resolution = { outcome, at: now() };
    emit('issue_resolved', actor, issueId, { outcome });
    return { ok: true };
  }

  const listIssues = (actor) => (can(actor, 'view_drafts') ? { ok: true, issues: [...issues.values()].map((x) => ({ ...x })) } : deny(actor, 'list_issues', null));

  /* ---- retention, audit ---- */

  /** Drop referral records past the retention window and forget their case history. */
  function purgeReferrals(actor) {
    if (!can(actor, 'publish')) return deny(actor, 'purge', null);
    const cutoff = now() - config.referralRetentionDays * DAY_MS;
    let removed = 0;
    for (const [id, r] of referrals) {
      if (r.createdAt < cutoff) {
        referrals.delete(id);
        cases.delete(r.caseKey);
        removed += 1;
      }
    }
    emit('referrals_purged', actor, null, { removed });
    return { ok: true, removed };
  }

  function exportAudit(actor) {
    if (!can(actor, 'export_audit')) return deny(actor, 'export_audit', null);
    emit('audit_exported', actor, null, { events: audit.length });
    return { ok: true, chainOk: verifyAuditChain(audit).ok, events: JSON.parse(JSON.stringify(audit)) };
  }

  return {
    config, propose, publish, reject, rollback, getGraph, getDraft, startReferral, confirmReferral,
    reportIssue, resolveIssue, listIssues, purgeReferrals, exportAudit,
    currentVersion: () => current().version,
    verifyAudit: () => verifyAuditChain(audit),
    metrics: () => ({ ...metrics }),
  };
}
