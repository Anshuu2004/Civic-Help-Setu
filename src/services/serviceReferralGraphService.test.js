import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  can,
  createServiceReferralStore,
  diffGraphs,
  edgeId,
  emptyGraph,
  findCycles,
  findReferralPath,
  impactOf,
  planHandoff,
  sha256Hex,
  validateGraph,
  verifyAuditChain,
} from './serviceReferralGraphService.js';

// Every department, service and document below is synthetic test data, not a real
// civic service or office.
const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);
const src = { kind: 'staff_entry', ref: 'fixture-1' };

const editor = { id: 'editor-1', role: 'editor' };
const approver = { id: 'approver-1', role: 'approver' };
const approver2 = { id: 'approver-2', role: 'approver' };
const worker = { id: 'worker-1', role: 'caseworker' };
const worker2 = { id: 'worker-2', role: 'caseworker' };
const auditor = { id: 'auditor-1', role: 'auditor' };
const pub = { id: 'anon', role: 'public' };

const node = (id, kind, extra = {}) => ({ op: 'add_node', node: { id, kind, label: id.toUpperCase(), source: src, verifiedAt: T0, ...extra } });
const edge = (type, from, to, extra = {}) => ({ op: 'add_edge', edge: { type, from, to, source: src, verifiedAt: T0, ...extra } });

const BASE_OPS = [
  node('dept_water', 'department'),
  node('dept_revenue', 'department'),
  node('doc_id', 'document'),
  node('doc_address', 'document'),
  node('svc_a', 'service', { entry: true }),
  node('svc_b', 'service'),
  node('svc_c', 'service'),
  edge('owned_by', 'svc_a', 'dept_water'),
  edge('owned_by', 'svc_b', 'dept_revenue'),
  edge('owned_by', 'svc_c', 'dept_revenue'),
  edge('requires_document', 'svc_a', 'doc_id'),
  edge('requires_document', 'svc_b', 'doc_id'),
  edge('requires_document', 'svc_b', 'doc_address'),
  edge('referral', 'svc_a', 'svc_b', { condition: 'needs_revenue_record' }),
  edge('referral', 'svc_b', 'svc_c'),
  edge('prerequisite', 'svc_c', 'svc_b'),
];

function build(ops = BASE_OPS) {
  const r = applyChanges(emptyGraph(), ops);
  if (!r.ok) throw new Error(`fixture failed ${r.error}`);
  return r.graph;
}

function setup(config = {}) {
  let t = T0;
  const store = createServiceReferralStore({ now: () => t, config });
  return { store, advance: (ms) => { t += ms; } };
}

function published(ctx = setup()) {
  const d = ctx.store.propose(editor, BASE_OPS, 'initial');
  const p = ctx.store.publish(approver, d.draftId, 'initial import');
  if (!p.ok) throw new Error(`publish failed ${p.error}`);
  return ctx;
}

describe('helpers', () => {
  it('sha256 vectors and edge ids', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(edgeId('referral', 'a', 'b')).toBe('referral:a>b');
  });

  it('role matrix ignores prototype keys', () => {
    expect(can({ role: 'editor' }, 'draft')).toBe(true);
    expect(can({ role: 'editor' }, 'publish')).toBe(false);
    expect(can({ role: '__proto__' }, 'draft')).toBe(false);
    expect(can(null, 'draft')).toBe(false);
  });
});

describe('applyChanges', () => {
  it('builds the fixture graph and does not mutate the input', () => {
    const base = emptyGraph();
    const r = applyChanges(base, BASE_OPS);
    expect(r.ok).toBe(true);
    expect(Object.keys(r.graph.nodes)).toHaveLength(7);
    expect(Object.keys(base.nodes)).toHaveLength(0);
  });

  it.each([
    ['no ops', [], 'invalid_ops'],
    ['not array', null, 'invalid_ops'],
    ['bad op', [{ op: 'drop_everything' }], 'invalid_op'],
    ['proto op', [{ op: '__proto__' }], 'invalid_op'],
    ['bad id', [node('Bad Id', 'service')], 'invalid_node'],
    ['bad kind', [node('x1', 'building')], 'invalid_node'],
    ['no label', [{ op: 'add_node', node: { id: 'abc', kind: 'service', label: '<>' } }], 'invalid_node'],
    ['bad source', [node('abc', 'service', { source: { kind: 'rumour', ref: 'x' } })], 'invalid_node'],
    ['bad verifiedAt', [node('abc', 'service', { verifiedAt: -1 })], 'invalid_node'],
    ['unknown update', [{ op: 'update_node', id: 'zz', patch: {} }], 'unknown_node'],
    ['unknown retire', [{ op: 'retire_node', id: 'zz' }], 'unknown_node'],
    ['unknown edge removal', [{ op: 'remove_edge', id: 'zz' }], 'unknown_edge'],
    ['bad edge type', [edge('likes', 'a1', 'b1')], 'invalid_edge'],
  ])('rejects %s', (_n, ops, error) => {
    expect(applyChanges(emptyGraph(), ops).error).toBe(error);
  });

  it('rejects duplicates and enforces size limits', () => {
    const g = build();
    expect(applyChanges(g, [node('svc_a', 'service')]).error).toBe('duplicate_node');
    expect(applyChanges(g, [edge('referral', 'svc_a', 'svc_b')]).error).toBe('duplicate_edge');
    expect(applyChanges(emptyGraph(), [node('aa', 'service'), node('bb', 'service')], { maxNodes: 1, maxEdges: 9, maxOps: 5 }).error).toBe('graph_too_large');
    expect(applyChanges(emptyGraph(), [node('aa', 'service'), node('bb', 'service')], { maxNodes: 9, maxEdges: 9, maxOps: 1 }).error).toBe('invalid_ops');
  });

  it('strips markup and control characters from labels; update keeps the kind', () => {
    const g = applyChanges(emptyGraph(), [{ op: 'add_node', node: { id: 'dept_x', kind: 'department', label: '<b>Water\u0000 Dept</b>' } }]).graph;
    expect(g.nodes.dept_x.label).toBe('b Water Dept /b');
    const u = applyChanges(g, [{ op: 'update_node', id: 'dept_x', patch: { kind: 'service', label: 'New' } }]).graph;
    expect(u.nodes.dept_x.kind).toBe('department');
    expect(u.nodes.dept_x.label).toBe('New');
  });
});

describe('validateGraph', () => {
  it('a clean fixture has only expected warnings', () => {
    const v = validateGraph(build(), { now: T0 });
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.warnings.map((w) => w.code)).toEqual([]);
    expect(v.stats).toMatchObject({ nodes: 7, edges: 9, longestReferralChain: 2 });
  });

  it('reports dangling links and wrong kinds', () => {
    const g = build();
    g.edges['referral:svc_a>ghost'] = { id: 'referral:svc_a>ghost', type: 'referral', from: 'svc_a', to: 'ghost' };
    g.edges['owned_by:svc_a>doc_id'] = { id: 'owned_by:svc_a>doc_id', type: 'owned_by', from: 'svc_a', to: 'doc_id' };
    g.edges['owned_by:svc_a>dept_revenue'] = { id: 'owned_by:svc_a>dept_revenue', type: 'owned_by', from: 'svc_a', to: 'dept_revenue' };
    const codes = validateGraph(g, { now: T0 }).errors.map((e) => e.code);
    expect(codes).toContain('dangling_edge');
    expect(codes).toContain('wrong_edge_kinds');
    expect(codes).toContain('service_with_multiple_owners');
  });

  it('reports a service without an owner', () => {
    const g = applyChanges(build(), [node('svc_d', 'service', { entry: true })]).graph;
    expect(validateGraph(g, { now: T0 }).errors).toEqual([{ code: 'service_without_owner', ref: 'svc_d' }]);
  });

  it('detects self referral, referral cycles and prerequisite cycles', () => {
    let g = applyChanges(build(), [edge('referral', 'svc_c', 'svc_a'), edge('referral', 'svc_a', 'svc_a')]).graph;
    let codes = validateGraph(g, { now: T0 }).errors.map((e) => e.code);
    expect(codes).toContain('self_referral');
    expect(codes).toContain('referral_cycle');
    const cyc = validateGraph(g, { now: T0 }).errors.find((e) => e.code === 'referral_cycle');
    expect(cyc.detail).toBe('svc_a,svc_b,svc_c');
    g = applyChanges(build(), [edge('prerequisite', 'svc_b', 'svc_c')]).graph;
    codes = validateGraph(g, { now: T0 }).errors.map((e) => e.code);
    expect(codes).toEqual(['prerequisite_cycle']);
  });

  it('referral edges do not create a prerequisite cycle by themselves', () => {
    expect(findCycles(build(), ['prerequisite'])).toEqual([]);
    expect(findCycles(build(), ['referral', 'prerequisite'])).toEqual([['svc_b', 'svc_c']]);
  });

  it('finds several separate cycles and handles a large chain without recursion limits', () => {
    const ops = [];
    for (let i = 0; i < 3000; i += 1) ops.push(node(`s${i}x`, 'service', { entry: true }));
    for (let i = 0; i < 2999; i += 1) ops.push(edge('referral', `s${i}x`, `s${i + 1}x`));
    const g = applyChanges(emptyGraph(), ops, { maxOps: 9000, maxNodes: 9000, maxEdges: 9000 }).graph;
    expect(findCycles(g, ['referral'])).toEqual([]);
    g.edges['referral:s2999x>s0x'] = { id: 'x', type: 'referral', from: 's2999x', to: 's0x' };
    expect(findCycles(g, ['referral'])[0]).toHaveLength(3000);
  });

  it('flags links to retired services but allows retired-to-retired', () => {
    let g = applyChanges(build(), [{ op: 'retire_node', id: 'svc_c' }]).graph;
    expect(validateGraph(g, { now: T0 }).errors.map((e) => e.code)).toEqual(['link_to_retired']);
    g = applyChanges(g, [{ op: 'retire_node', id: 'svc_b' }, { op: 'retire_node', id: 'svc_a' }]).graph;
    const errs = validateGraph(g, { now: T0 }).errors;
    expect(errs.every((e) => e.code !== 'self_referral')).toBe(true);
    expect(errs).toEqual([]);
  });

  it('warns about stale data at the exact boundary, missing sources, orphans, unreachable and deep chains', () => {
    const g = build();
    expect(validateGraph(g, { now: T0 + 180 * DAY }).warnings).toEqual([]);
    const stale = validateGraph(g, { now: T0 + 180 * DAY + 1 }).warnings;
    expect(stale.length).toBeGreaterThan(0);
    expect(new Set(stale.map((w) => w.code))).toEqual(new Set(['stale_verification']));
    const g2 = applyChanges(build(), [
      { op: 'add_node', node: { id: 'doc_unused', kind: 'document', label: 'Unused' } },
      node('svc_lonely', 'service'),
      edge('owned_by', 'svc_lonely', 'dept_water'),
    ]).graph;
    const codes = validateGraph(g2, { now: T0 }).warnings.map((w) => `${w.code}:${w.ref}`);
    expect(codes).toContain('orphan_document:doc_unused');
    expect(codes).toContain('missing_source:doc_unused');
    expect(codes).toContain('unreachable_service:svc_lonely');
    const deep = validateGraph(build(), { now: T0, config: { staleDays: 180, maxDepth: 1 } });
    expect(deep.warnings.map((w) => w.code)).toEqual(['deep_referral_chain']);
  });

  it('is deterministic regardless of insertion order', () => {
    const a = validateGraph(build(), { now: T0 });
    const b = validateGraph(build([...BASE_OPS].reverse().filter((o) => o.op === 'add_node').concat(BASE_OPS.filter((o) => o.op === 'add_edge'))), { now: T0 });
    expect(a).toEqual(b);
  });
});

describe('queries', () => {
  it('finds the shortest referral path within the hop limit', () => {
    const g = build();
    expect(findReferralPath(g, 'svc_a', 'svc_c')).toEqual({ ok: true, path: ['svc_a', 'svc_b', 'svc_c'], edges: ['referral:svc_a>svc_b', 'referral:svc_b>svc_c'] });
    expect(findReferralPath(g, 'svc_a', 'svc_c', { maxHops: 1 }).error).toBe('no_path');
    expect(findReferralPath(g, 'svc_c', 'svc_a').error).toBe('no_path');
    expect(findReferralPath(g, 'svc_a', 'svc_a').path).toEqual(['svc_a']);
    expect(findReferralPath(g, 'svc_a', 'nope').error).toBe('unknown_service');
  });

  it('skips retired services as hops', () => {
    const g = applyChanges(build(), [{ op: 'retire_node', id: 'svc_b' }]).graph;
    expect(findReferralPath(g, 'svc_a', 'svc_c').error).toBe('no_path');
  });

  it('plans a handoff with missing documents, department and prerequisites', () => {
    const g = build();
    const p = planHandoff(g, 'svc_b', ['doc_id', 5, null]);
    expect(p).toMatchObject({ ok: true, advisory: true, department: 'dept_revenue', requiredDocuments: ['doc_address', 'doc_id'], missingDocuments: ['doc_address'], prerequisites: [] });
    expect(planHandoff(g, 'svc_c').prerequisites).toEqual(['svc_b']);
    expect(planHandoff(g, 'dept_water').error).toBe('unknown_service');
    expect(planHandoff(g, 'svc_b', 'not-a-list').missingDocuments).toHaveLength(2);
  });

  it('computes the impact of retiring a node', () => {
    const g = build();
    expect(impactOf(g, 'doc_address')).toEqual({ ok: true, affectedServices: ['svc_a', 'svc_b', 'svc_c'], count: 3 });
    expect(impactOf(g, 'dept_water')).toEqual({ ok: true, affectedServices: ['svc_a'], count: 1 });
    expect(impactOf(g, 'svc_c').affectedServices).toEqual(['svc_a', 'svc_b']);
    expect(impactOf(g, 'x').error).toBe('unknown_node');
  });

  it('diffs two graphs', () => {
    const a = build();
    const b = applyChanges(a, [node('svc_d', 'service'), { op: 'remove_edge', id: 'referral:svc_b>svc_c' }, { op: 'update_node', id: 'svc_a', patch: { label: 'Renamed' } }]).graph;
    expect(diffGraphs(a, b)).toEqual({ addedNodes: ['svc_d'], removedNodes: [], changedNodes: ['svc_a'], addedEdges: [], removedEdges: ['referral:svc_b>svc_c'] });
  });
});

describe('versioned publishing', () => {
  it('only editors propose, only approvers publish, and a draft shows validation and diff', () => {
    const { store } = setup();
    expect(store.propose(approver, BASE_OPS).error).toBe('forbidden');
    expect(store.propose(pub, BASE_OPS).error).toBe('forbidden');
    const d = store.propose(editor, BASE_OPS, '<i>first</i> import');
    expect(d.ok).toBe(true);
    expect(d.validation.ok).toBe(true);
    expect(d.diff.addedNodes).toHaveLength(7);
    expect(store.publish(editor, d.draftId, 'x').error).toBe('forbidden');
    expect(store.currentVersion()).toBe(0);
  });

  it('separation of duties: the author cannot publish their own draft', () => {
    const { store } = setup();
    const self = { id: 'both-1', role: 'approver' };
    const d = store.propose({ id: 'both-1', role: 'editor' }, BASE_OPS);
    expect(store.publish(self, d.draftId, 'ok').error).toBe('separation_of_duties');
    expect(store.publish(approver, d.draftId, 'ok').ok).toBe(true);
  });

  it('refuses drafts with errors, missing reasons, unknown or finished drafts', () => {
    const { store } = setup();
    const bad = store.propose(editor, [...BASE_OPS, edge('referral', 'svc_c', 'svc_a')]);
    expect(bad.validation.ok).toBe(false);
    expect(store.publish(approver, bad.draftId, 'try')).toMatchObject({ ok: false, error: 'validation_failed' });
    const good = store.propose(editor, BASE_OPS);
    expect(store.publish(approver, good.draftId, ' ').error).toBe('reason_required');
    expect(store.publish(approver, 'draft_none', 'x').error).toBe('not_found');
    expect(store.publish(approver, good.draftId, 'ok').ok).toBe(true);
    expect(store.publish(approver, good.draftId, 'again').error).toBe('not_open');
  });

  it('rejects stale drafts after another version was published', () => {
    const ctx = published();
    const a = ctx.store.propose(editor, [node('svc_d', 'service', { entry: true }), edge('owned_by', 'svc_d', 'dept_water')]);
    const b = ctx.store.propose(editor, [node('svc_e', 'service', { entry: true }), edge('owned_by', 'svc_e', 'dept_water')]);
    expect(ctx.store.publish(approver, a.draftId, 'ok').version).toBe(2);
    expect(ctx.store.publish(approver, b.draftId, 'ok').error).toBe('stale_base');
  });

  it('rejecting a draft needs a reason and closes it', () => {
    const { store } = setup();
    const d = store.propose(editor, BASE_OPS);
    expect(store.reject(editor, d.draftId, 'x').error).toBe('forbidden');
    expect(store.reject(approver, d.draftId, '').error).toBe('reason_required');
    expect(store.reject(approver, d.draftId, 'wrong department').ok).toBe(true);
    expect(store.publish(approver2, d.draftId, 'ok').error).toBe('not_open');
    expect(store.metrics().rejectedDrafts).toBe(1);
  });

  it('versions are immutable, views are copies and rollback re-publishes an older version', () => {
    const ctx = published();
    const d = ctx.store.propose(editor, [node('svc_d', 'service', { entry: true }), edge('owned_by', 'svc_d', 'dept_water')]);
    ctx.store.publish(approver, d.draftId, 'add d');
    const v1 = ctx.store.getGraph(pub, 1).graph;
    v1.nodes.svc_a.label = 'tampered';
    expect(ctx.store.getGraph(pub, 1).graph.nodes.svc_a.label).toBe('SVC_A');
    expect(Object.keys(ctx.store.getGraph(pub, 2).graph.nodes)).toContain('svc_d');
    expect(ctx.store.rollback(editor, 1, 'x').error).toBe('forbidden');
    expect(ctx.store.rollback(approver, 9, 'x').error).toBe('unknown_version');
    expect(ctx.store.rollback(approver, 0, 'x').error).toBe('unknown_version');
    expect(ctx.store.rollback(approver, 1, '').error).toBe('reason_required');
    expect(ctx.store.rollback(approver, 1, 'bad data in v2')).toEqual({ ok: true, version: 3 });
    expect(Object.keys(ctx.store.getGraph(pub).graph.nodes)).not.toContain('svc_d');
    expect(ctx.store.getGraph(pub, 9).error).toBe('unknown_version');
    expect(ctx.store.getGraph(auditor).asOf).toBe(T0);
  });

  it('draft detail is staff only', () => {
    const { store } = setup();
    const d = store.propose(editor, BASE_OPS);
    expect(store.getDraft(pub, d.draftId).error).toBe('forbidden');
    expect(store.getDraft(auditor, d.draftId).validation.ok).toBe(true);
    expect(store.getDraft(editor, 'nope').error).toBe('not_found');
  });
});

describe('case referrals', () => {
  const consent = (docs) => ({ given: true, documentTypes: docs });
  const start = (ctx, from, to, extra = {}) =>
    ctx.store.startReferral(worker, { caseRef: 'case-0001', fromServiceId: from, toServiceId: to, consent: consent(['doc_id']), heldDocuments: ['doc_id'], ...extra });

  it('proposes an advisory referral with a plan, and a different caseworker confirms', () => {
    const ctx = published();
    const r = start(ctx, 'svc_a', 'svc_b');
    expect(r).toMatchObject({ ok: true, advisory: true, status: 'proposed', graphVersion: 1 });
    expect(r.plan.missingDocuments).toEqual(['doc_address']);
    expect(ctx.store.confirmReferral(worker, r.referralId).error).toBe('separation_of_duties');
    expect(ctx.store.confirmReferral(pub, r.referralId).error).toBe('forbidden');
    expect(ctx.store.confirmReferral(worker2, r.referralId)).toEqual({ ok: true, status: 'confirmed', sharedDocumentTypes: ['doc_id'] });
    expect(ctx.store.confirmReferral(worker2, r.referralId).error).toBe('not_proposed');
    expect(ctx.store.confirmReferral(worker2, 'ref_none').error).toBe('not_found');
  });

  it('needs a real link, consent, and shares only documents the target needs', () => {
    const ctx = published();
    expect(start(ctx, 'svc_a', 'svc_c').error).toBe('no_referral_link');
    expect(ctx.store.startReferral(worker, { caseRef: 'case-0001', fromServiceId: 'svc_a', toServiceId: 'svc_b' }).error).toBe('consent_required');
    expect(start(ctx, 'svc_a', 'svc_b', { consent: { given: false, documentTypes: [] } }).error).toBe('consent_required');
    expect(start(ctx, 'svc_a', 'svc_b', { consent: consent(['doc_id', 'doc_passport']) }).error).toBe('consent_exceeds_need');
    expect(start(ctx, 'svc_a', 'svc_b', { caseRef: 'x' }).error).toBe('invalid_case_ref');
    expect(ctx.store.startReferral(pub, { caseRef: 'case-0001' }).error).toBe('forbidden');
  });

  it('blocks circular referrals at case level even if the graph was changed later', () => {
    const ctx = published();
    start(ctx, 'svc_a', 'svc_b');
    const d = ctx.store.propose(editor, [{ op: 'remove_edge', id: 'prerequisite:svc_c>svc_b' }, edge('referral', 'svc_b', 'svc_a')]);
    expect(d.validation.errors.map((e) => e.code)).toEqual(['referral_cycle']);
    expect(ctx.store.publish(approver, d.draftId, 'x').error).toBe('validation_failed');
    // Even with a legitimate return link, the case cannot revisit a service.
    const ctx2 = published(setup());
    ctx2.store.startReferral(worker, { caseRef: 'case-0002', fromServiceId: 'svc_a', toServiceId: 'svc_b', consent: consent([]) });
    ctx2.store.startReferral(worker, { caseRef: 'case-0002', fromServiceId: 'svc_b', toServiceId: 'svc_c', consent: consent([]) });
    expect(ctx2.store.metrics().referrals).toBe(2);
    expect(ctx2.store.startReferral(worker, { caseRef: 'case-0002', fromServiceId: 'svc_a', toServiceId: 'svc_b', consent: consent([]) }).error).toBe('circular_referral');
    expect(ctx2.store.metrics().blockedLoops).toBe(1);
  });

  it('stops after the hop limit and escalates to manual triage', () => {
    const ctx = published(setup({ maxHops: 1 }));
    expect(ctx.store.startReferral(worker, { caseRef: 'case-0003', fromServiceId: 'svc_a', toServiceId: 'svc_b', consent: consent([]) }).ok).toBe(true);
    expect(ctx.store.startReferral(worker, { caseRef: 'case-0003', fromServiceId: 'svc_b', toServiceId: 'svc_c', consent: consent([]) })).toEqual({ ok: false, error: 'too_many_hops', escalate: 'manual_triage' });
  });

  it('refuses retired services', () => {
    const ctx = published();
    const d = ctx.store.propose(editor, [{ op: 'retire_node', id: 'svc_b' }, { op: 'retire_node', id: 'svc_c' }, { op: 'retire_node', id: 'svc_a' }]);
    ctx.store.publish(approver, d.draftId, 'closing services');
    expect(start(ctx, 'svc_a', 'svc_b').error).toBe('service_retired');
  });

  it('purges old referral records and forgets the case history', () => {
    const ctx = published(setup({ referralRetentionDays: 1 }));
    start(ctx, 'svc_a', 'svc_b');
    expect(ctx.store.purgeReferrals(editor).error).toBe('forbidden');
    expect(ctx.store.purgeReferrals(approver).removed).toBe(0);
    ctx.advance(DAY + 1);
    expect(ctx.store.purgeReferrals(approver).removed).toBe(1);
    expect(start(ctx, 'svc_a', 'svc_b').ok).toBe(true);
  });
});

describe('issues, audit and determinism', () => {
  it('anyone can report a problem on a real node or link; editors resolve it', () => {
    const ctx = published();
    expect(ctx.store.reportIssue(pub, { targetId: 'svc_b', code: 'wrong_department' }).ok).toBe(true);
    expect(ctx.store.reportIssue(pub, { targetId: 'referral:svc_a>svc_b', code: 'broken_link' }).ok).toBe(true);
    expect(ctx.store.reportIssue(pub, { targetId: 'nope', code: 'broken_link' }).error).toBe('unknown_target');
    expect(ctx.store.reportIssue(pub, { targetId: '__proto__', code: 'other' }).error).toBe('unknown_target');
    expect(ctx.store.reportIssue(pub, { targetId: 'svc_b', code: 'spam' }).error).toBe('invalid_code');
    expect(ctx.store.reportIssue(worker, { targetId: 'svc_b', code: 'other' }).error).toBe('forbidden');
    const { issues } = ctx.store.listIssues(editor);
    expect(issues).toHaveLength(2);
    expect(ctx.store.listIssues(pub).error).toBe('forbidden');
    expect(ctx.store.resolveIssue(pub, issues[0].id, 'fixed', 'x').error).toBe('forbidden');
    expect(ctx.store.resolveIssue(editor, issues[0].id, 'maybe', 'x').error).toBe('invalid_outcome');
    expect(ctx.store.resolveIssue(editor, issues[0].id, 'fixed', '').error).toBe('reason_required');
    expect(ctx.store.resolveIssue(editor, issues[0].id, 'fixed', 'corrected in v2').ok).toBe(true);
    expect(ctx.store.resolveIssue(editor, issues[0].id, 'fixed', 'again').error).toBe('not_open');
  });

  it('audit chain detects edits, reorders and truncation; export is auditor only and holds no free text', () => {
    const ctx = published();
    ctx.store.startReferral(worker, { caseRef: 'case-9999', fromServiceId: 'svc_a', toServiceId: 'svc_b', consent: { given: true, documentTypes: ['doc_id'] } });
    expect(ctx.store.exportAudit(editor).error).toBe('forbidden');
    const out = ctx.store.exportAudit(auditor);
    expect(out.chainOk).toBe(true);
    const text = JSON.stringify(out.events);
    expect(text).not.toContain('case-9999');
    expect(text).not.toContain('editor-1');
    const log = out.events;
    const edited = structuredClone(log);
    edited[2].data.version = 99;
    expect(verifyAuditChain(edited).ok).toBe(false);
    expect(verifyAuditChain([log[1], log[0], ...log.slice(2)]).ok).toBe(false);
    expect(verifyAuditChain(log.slice(1)).ok).toBe(false);
    expect(ctx.store.verifyAudit().ok).toBe(true);
  });

  it('same calls and clock give identical audit chains', () => {
    const run = () => {
      const ctx = published();
      ctx.store.startReferral(worker, { caseRef: 'case-0001', fromServiceId: 'svc_a', toServiceId: 'svc_b', consent: { given: true, documentTypes: [] } });
      return ctx.store.exportAudit(auditor).events;
    };
    expect(run()).toEqual(run());
  });

  it('observer errors do not break the store', () => {
    const store = createServiceReferralStore({ now: () => T0, onEvent: () => { throw new Error('x'); } });
    expect(store.propose(editor, BASE_OPS).ok).toBe(true);
  });
});
