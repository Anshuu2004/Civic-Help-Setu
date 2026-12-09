/**
 * Complaint root-cause graph across departments (#2771).
 *
 * A pure, deterministic, dependency-free core (it only reuses sha256Hex and
 * canonicalStringify from privacyIntegrityService). No storage, no network, no UI.
 * Nothing imports it yet.
 *
 *  - Input is an aggregated, minimised complaint record: an opaque id, ward, category,
 *    department, optional asset and contractor references, a report date and the source
 *    system. Records with any other field are rejected (strict allow-list), and field
 *    names that look like personal data get a specific rejection code.
 *  - The graph links complaints to assets, contractors and departments. Recurrence, cross
 *    department spread and contractor concentration are scored by fixed, configurable
 *    rules; every score carries the rules that fired, the values behind them and a
 *    Wilson interval on the asset's share of the ward's complaints.
 *  - Entity resolution only SUGGESTS merges (name normalisation plus token and bigram
 *    similarity). A merge changes the graph only after a reviewer verifies it, and it can
 *    be reverted. Rejected pairs are not suggested again.
 *  - Output is advisory. Candidates are for human review; nothing here triggers an
 *    enforcement, penalty or resource decision.
 *  - Role based access, small-cell suppression for the public view, a hash-chained audit
 *    log, a correction workflow with manual overrides (the original score is kept), and a
 *    last-good fallback when a source fails.
 *
 * Fixtures used by the tests are synthetic.
 */

import { canonicalStringify, sha256Hex } from './privacyIntegrityService.js';

export const SCHEMA_VERSION = 1;
export const RULE_VERSION = 'rcg-rules-1';
export const GENESIS_HASH = '0'.repeat(64);
export const CATEGORIES = Object.freeze([
  'road_damage',
  'drainage',
  'water_supply',
  'streetlight',
  'solid_waste',
  'sewerage',
  'other',
]);
export const ROLES = Object.freeze(['public', 'ward_officer', 'analyst', 'reviewer', 'admin']);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const WARD_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;
const ALLOWED_FIELDS = new Set([
  'id',
  'ward',
  'category',
  'departmentId',
  'asset',
  'contractor',
  'reportedAt',
]);
const PERSONAL_KEY_RE =
  /(name|phone|mobile|email|address|aadhaar|aadhar|pan|complainant|reporter|citizen|contact|photo|lat|lng|lon)/i;
const DAY_MS = 86400000;

export const DEFAULT_CONFIG = Object.freeze({
  recurrenceWindowDays: 90,
  minRecurrence: 3,
  minDepartments: 2,
  contractorShareThreshold: 0.5,
  weights: Object.freeze({ recurrence: 0.4, crossDepartment: 0.25, contractor: 0.2, persistence: 0.15 }),
  freshness: Object.freeze({ freshDays: 7, staleDays: 30 }),
  suppressBelow: 5,
  mergeSuggestAt: 0.72,
  maxComplaints: 50000,
  maxEntities: 5000,
  maxSuggestions: 500,
  sourceTimeoutMs: 5000,
});

export class RootCauseGraphError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'RootCauseGraphError';
    this.code = code;
  }
}

/* ---------------------------------------------------------------- config */

export function validateConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') {
    throw new RootCauseGraphError('config must be an object', 'invalid_config');
  }
  const cfg = {
    ...DEFAULT_CONFIG,
    ...overrides,
    weights: { ...DEFAULT_CONFIG.weights, ...(overrides.weights || {}) },
    freshness: { ...DEFAULT_CONFIG.freshness, ...(overrides.freshness || {}) },
  };
  const posInt = (k, max) => {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1 || cfg[k] > max) {
      throw new RootCauseGraphError(`${k} must be an integer from 1 to ${max}`, 'invalid_config');
    }
  };
  posInt('recurrenceWindowDays', 3650);
  posInt('minRecurrence', 1000);
  posInt('minDepartments', 50);
  posInt('suppressBelow', 1000);
  posInt('maxComplaints', 1000000);
  posInt('maxEntities', 100000);
  posInt('maxSuggestions', 10000);
  posInt('sourceTimeoutMs', 600000);
  for (const k of ['contractorShareThreshold', 'mergeSuggestAt']) {
    if (typeof cfg[k] !== 'number' || !(cfg[k] > 0 && cfg[k] <= 1)) {
      throw new RootCauseGraphError(`${k} must be in (0, 1]`, 'invalid_config');
    }
  }
  const keys = ['recurrence', 'crossDepartment', 'contractor', 'persistence'];
  let total = 0;
  for (const k of keys) {
    const w = cfg.weights[k];
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new RootCauseGraphError(`weights.${k} must be a non-negative number`, 'invalid_config');
    }
    total += w;
  }
  if (Math.abs(total - 1) > 1e-9) {
    throw new RootCauseGraphError('weights must sum to 1', 'invalid_config');
  }
  const { freshDays, staleDays } = cfg.freshness;
  if (!(Number.isInteger(freshDays) && Number.isInteger(staleDays) && freshDays >= 1 && staleDays > freshDays)) {
    throw new RootCauseGraphError('freshness needs integer freshDays >= 1 and staleDays > freshDays', 'invalid_config');
  }
  return cfg;
}

/* ------------------------------------------------- normalisation and similarity */

const ABBREVIATIONS = {
  rd: 'road',
  st: 'street',
  ave: 'avenue',
  pvt: 'private',
  ltd: 'limited',
  co: 'company',
  corp: 'corporation',
  dept: 'department',
  mn: 'main',
  nr: 'near',
  cr: 'crossing',
};
const LEGAL_NOISE = new Set(['private', 'limited', 'company', 'corporation', 'the', 'and', 'of']);

export function normalizeName(value) {
  if (typeof value !== 'string') return '';
  const tokens = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((t) => ABBREVIATIONS[t] || t)
    .filter((t) => !LEGAL_NOISE.has(t));
  return tokens.join(' ');
}

function bigrams(s) {
  const t = s.replace(/ /g, '');
  const out = new Map();
  for (let i = 0; i < t.length - 1; i += 1) {
    const g = t.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

export function nameSimilarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return { score: 0, reasons: ['empty_name'] };
  if (na === nb) return { score: 1, reasons: ['same_normalized_name'] };
  const ta = new Set(na.split(' '));
  const tb = new Set(nb.split(' '));
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const jaccard = inter / (ta.size + tb.size - inter);
  const ga = bigrams(na);
  const gb = bigrams(nb);
  let overlap = 0;
  let sa = 0;
  let sb = 0;
  for (const [g, c] of ga) {
    sa += c;
    overlap += Math.min(c, gb.get(g) || 0);
  }
  for (const c of gb.values()) sb += c;
  const dice = sa + sb === 0 ? 0 : (2 * overlap) / (sa + sb);
  const score = Math.round((0.5 * jaccard + 0.5 * dice) * 1000) / 1000;
  const reasons = [];
  if (jaccard >= 0.5) reasons.push('shared_tokens');
  if (dice >= 0.7) reasons.push('similar_spelling');
  return { score, reasons, jaccard: Math.round(jaccard * 1000) / 1000, dice: Math.round(dice * 1000) / 1000 };
}

/* ----------------------------------------------------------------- statistics */

export function wilsonInterval(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) {
    return { low: 0, high: 1, n: Math.max(0, n || 0) };
  }
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    low: Math.round(Math.max(0, centre - half) * 1e4) / 1e4,
    high: Math.round(Math.min(1, centre + half) * 1e4) / 1e4,
    n,
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* --------------------------------------------------------------- access control */

const PERMISSIONS = Object.freeze({
  public: ['view_public'],
  ward_officer: ['view_public', 'view_ward', 'export_ward', 'file_correction'],
  analyst: ['view_public', 'view_ward', 'view_all', 'view_contractor', 'export_ward', 'export_all', 'ingest', 'suggest_merge', 'file_correction'],
  reviewer: [
    'view_public', 'view_ward', 'view_all', 'view_contractor', 'export_ward', 'export_all', 'ingest',
    'suggest_merge', 'file_correction', 'review_merge', 'resolve_correction',
  ],
  admin: [
    'view_public', 'view_ward', 'view_all', 'view_contractor', 'export_ward', 'export_all', 'ingest',
    'suggest_merge', 'file_correction', 'review_merge', 'resolve_correction', 'read_audit',
  ],
});

export function roleHasPermission(role, permission) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(permission);
}

/* ------------------------------------------------------------------ the graph */

export function createRootCauseGraph({ config = {}, now = () => Date.now() } = {}) {
  const cfg = validateConfig(config);
  const complaints = new Map(); // id -> record
  const entities = new Map(); // key -> entity
  const merges = new Map(); // suggestion id -> suggestion
  const aliasOf = new Map(); // entity key -> canonical key (verified merges only)
  const corrections = new Map();
  const overrides = new Map(); // candidate key -> override
  const sources = new Map(); // system -> { lastGoodAt, lastAttemptAt, ok, errorCode, count }
  const audit = [];
  let correctionSeq = 0;

  const nowMs = () => {
    const v = now();
    if (!Number.isFinite(v)) throw new RootCauseGraphError('clock returned an invalid time', 'invalid_clock');
    return v;
  };
  const iso = (ms) => new Date(ms).toISOString();

  /* ------------- audit ------------- */
  function record(actor, action, target, detail = {}, outcome = 'ok') {
    const prev = audit.length ? audit[audit.length - 1].hash : GENESIS_HASH;
    const body = {
      seq: audit.length + 1,
      at: iso(nowMs()),
      actorId: actor && ID_RE.test(String(actor.id)) ? String(actor.id) : 'unknown',
      role: actor && ROLES.includes(actor.role) ? actor.role : 'none',
      action,
      target: target || null,
      outcome,
      detail,
      ruleVersion: RULE_VERSION,
      prevHash: prev,
    };
    audit.push({ ...body, hash: sha256Hex(canonicalStringify(body)) });
  }

  function authorize(actor, permission, ward = null) {
    const ok = !!actor && ROLES.includes(actor.role) && roleHasPermission(actor.role, permission);
    let scoped = ok;
    if (ok && actor.role === 'ward_officer' && permission !== 'view_public') {
      const wards = Array.isArray(actor.wards) ? actor.wards : [];
      scoped = ward !== null && wards.includes(ward);
    }
    if (!scoped) {
      record(actor, permission, ward, {}, 'denied');
      throw new RootCauseGraphError(`role cannot perform ${permission}${ward ? ` for ward ${ward}` : ''}`, 'forbidden');
    }
  }

  /* ------------- ingestion ------------- */
  function validateComplaint(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'not_an_object' };
    for (const key of Object.keys(raw)) {
      if (!ALLOWED_FIELDS.has(key)) {
        return { error: PERSONAL_KEY_RE.test(key) ? 'personal_field_rejected' : 'unknown_field' };
      }
    }
    if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return { error: 'bad_id' };
    if (typeof raw.ward !== 'string' || !WARD_RE.test(raw.ward)) return { error: 'bad_ward' };
    if (!CATEGORIES.includes(raw.category)) return { error: 'bad_category' };
    if (typeof raw.departmentId !== 'string' || !ID_RE.test(raw.departmentId)) return { error: 'bad_department' };
    const at = typeof raw.reportedAt === 'string' ? Date.parse(raw.reportedAt) : NaN;
    if (!Number.isFinite(at)) return { error: 'bad_date' };
    if (at > nowMs() + DAY_MS) return { error: 'future_date' };
    const refs = {};
    for (const kind of ['asset', 'contractor']) {
      const ref = raw[kind];
      if (ref === undefined || ref === null) continue;
      if (typeof ref !== 'object' || Array.isArray(ref)) return { error: `bad_${kind}` };
      for (const k of Object.keys(ref)) if (k !== 'id' && k !== 'label') return { error: `bad_${kind}` };
      if (ref.id !== undefined && (typeof ref.id !== 'string' || !ID_RE.test(ref.id))) return { error: `bad_${kind}` };
      if (ref.label !== undefined && (typeof ref.label !== 'string' || ref.label.length > 120 || !normalizeName(ref.label))) {
        return { error: `bad_${kind}` };
      }
      if (ref.id === undefined && ref.label === undefined) return { error: `bad_${kind}` };
      refs[kind] = { id: ref.id, label: ref.label };
    }
    return {
      value: {
        id: raw.id,
        ward: raw.ward,
        category: raw.category,
        departmentId: raw.departmentId,
        reportedAt: iso(at),
        refs,
      },
    };
  }

  function entityFor(kind, ref, ward) {
    const norm = ref.label ? normalizeName(ref.label) : '';
    const key = ref.id
      ? `${kind}:id:${ref.id}`
      : kind === 'asset'
        ? `${kind}:lbl:${ward}:${norm}`
        : `${kind}:lbl:${norm}`;
    if (!entities.has(key)) {
      if (entities.size >= cfg.maxEntities) {
        throw new RootCauseGraphError('entity capacity reached', 'capacity');
      }
      entities.set(key, { key, kind, ward: kind === 'asset' ? ward : null, label: ref.label || ref.id, norm, idBased: !!ref.id });
    }
    return key;
  }

  function ingest(actor, rawRecords, { sourceSystem, fetchedAt } = {}) {
    authorize(actor, 'ingest');
    if (!Array.isArray(rawRecords)) throw new RootCauseGraphError('records must be an array', 'invalid_input');
    if (typeof sourceSystem !== 'string' || !ID_RE.test(sourceSystem)) {
      throw new RootCauseGraphError('sourceSystem is required', 'invalid_input');
    }
    const fetchedMs = fetchedAt === undefined ? nowMs() : Date.parse(fetchedAt);
    if (!Number.isFinite(fetchedMs)) throw new RootCauseGraphError('fetchedAt is invalid', 'invalid_input');
    const result = { accepted: 0, duplicates: 0, rejected: [] };
    rawRecords.forEach((raw, index) => {
      const v = validateComplaint(raw);
      if (v.error) {
        result.rejected.push({ index, reason: v.error });
        return;
      }
      const existing = complaints.get(v.value.id);
      if (existing) {
        const core = (r) => canonicalStringify({ id: r.id, ward: r.ward, category: r.category, departmentId: r.departmentId, reportedAt: r.reportedAt, refs: r.refs });
        if (core(existing) === core(v.value)) {
          result.duplicates += 1;
          return;
        }
        result.rejected.push({ index, reason: 'conflicting_duplicate' });
        return;
      }
      if (complaints.size >= cfg.maxComplaints) {
        result.rejected.push({ index, reason: 'capacity' });
        return;
      }
      try {
        const rec = { ...v.value, source: { system: sourceSystem, fetchedAt: iso(fetchedMs) } };
        if (v.value.refs.asset) rec.assetKey = entityFor('asset', v.value.refs.asset, v.value.ward);
        if (v.value.refs.contractor) rec.contractorKey = entityFor('contractor', v.value.refs.contractor, v.value.ward);
        complaints.set(rec.id, rec);
        result.accepted += 1;
      } catch (e) {
        result.rejected.push({ index, reason: e.code || 'error' });
      }
    });
    const prior = sources.get(sourceSystem) || {};
    sources.set(sourceSystem, {
      ...prior,
      lastGoodAt: iso(fetchedMs),
      lastAttemptAt: iso(nowMs()),
      ok: true,
      errorCode: null,
      count: (prior.count || 0) + result.accepted,
    });
    record(actor, 'ingest', sourceSystem, { accepted: result.accepted, rejected: result.rejected.length, duplicates: result.duplicates });
    return result;
  }

  /**
   * Pulls from injected adapters ({ name, fetch }). A failing or slow adapter never
   * throws out of here: the last good data stays in place and the source is marked
   * degraded.
   */
  async function refreshSources(actor, adapters) {
    authorize(actor, 'ingest');
    const outcome = [];
    for (const adapter of adapters || []) {
      const name = adapter && adapter.name;
      let timer;
      try {
        const records = await Promise.race([
          Promise.resolve().then(() => adapter.fetch()),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new RootCauseGraphError('source timed out', 'timeout')), cfg.sourceTimeoutMs);
          }),
        ]);
        const r = ingest(actor, records, { sourceSystem: name });
        outcome.push({ source: name, ok: true, accepted: r.accepted, rejected: r.rejected.length });
      } catch (e) {
        const code = e && e.code ? e.code : 'source_error';
        const prior = sources.get(name) || {};
        if (typeof name === 'string' && ID_RE.test(name)) {
          sources.set(name, { ...prior, lastAttemptAt: iso(nowMs()), ok: false, errorCode: code });
        }
        record(actor, 'refresh_failed', typeof name === 'string' ? name : null, { code }, 'error');
        outcome.push({ source: name, ok: false, errorCode: code, servingLastGood: !!prior.lastGoodAt });
      } finally {
        clearTimeout(timer);
      }
    }
    return { outcome, degraded: outcome.some((o) => !o.ok) };
  }

  function freshness(asOf = nowMs()) {
    const out = [];
    for (const [system, s] of [...sources.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const ageDays = s.lastGoodAt ? (asOf - Date.parse(s.lastGoodAt)) / DAY_MS : null;
      let status = 'unknown';
      if (ageDays !== null) {
        status = ageDays <= cfg.freshness.freshDays ? 'fresh' : ageDays <= cfg.freshness.staleDays ? 'stale' : 'expired';
      }
      out.push({
        system,
        status,
        lastGoodAt: s.lastGoodAt || null,
        ageDays: ageDays === null ? null : Math.round(ageDays * 10) / 10,
        lastAttemptOk: s.ok,
        errorCode: s.errorCode || null,
        degraded: s.ok === false,
      });
    }
    return out;
  }

  /* ------------- entity resolution ------------- */
  const canonical = (key) => {
    let k = key;
    const seen = new Set();
    while (aliasOf.has(k) && !seen.has(k)) {
      seen.add(k);
      k = aliasOf.get(k);
    }
    return k;
  };

  function suggestMerges(actor, { kind = 'asset' } = {}) {
    authorize(actor, 'suggest_merge');
    if (kind !== 'asset' && kind !== 'contractor') throw new RootCauseGraphError('kind must be asset or contractor');
    const list = [...entities.values()].filter((e) => e.kind === kind && canonical(e.key) === e.key).sort((a, b) => (a.key < b.key ? -1 : 1));
    const created = [];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        if (kind === 'asset' && a.ward !== b.ward) continue;
        const sim = nameSimilarity(a.label, b.label);
        // Two different explicit ids are two assets: never suggest merging them.
        if (a.idBased && b.idBased) continue;
        const score = sim.score;
        if (score < cfg.mergeSuggestAt) continue;
        const id = `mrg-${sha256Hex(`${a.key}|${b.key}`).slice(0, 12)}`;
        if (merges.has(id)) continue;
        if (merges.size >= cfg.maxSuggestions) throw new RootCauseGraphError('suggestion capacity reached', 'capacity');
        const s = {
          id,
          kind,
          a: a.key,
          b: b.key,
          score,
          reasons: sim.reasons,
          ruleVersion: RULE_VERSION,
          status: 'pending',
          suggestedAt: iso(nowMs()),
          review: null,
        };
        merges.set(id, s);
        created.push(s);
      }
    }
    record(actor, 'suggest_merges', kind, { created: created.length });
    return created.map((s) => ({ ...s }));
  }

  function reviewMerge(actor, suggestionId, { decision, reason }) {
    authorize(actor, 'review_merge');
    const s = merges.get(suggestionId);
    if (!s) throw new RootCauseGraphError('unknown suggestion', 'not_found');
    if (!['verify', 'reject', 'revert'].includes(decision)) throw new RootCauseGraphError('decision must be verify, reject or revert');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) {
      throw new RootCauseGraphError('a reason of 5 to 300 characters is required');
    }
    if (decision === 'verify') {
      if (s.status !== 'pending') throw new RootCauseGraphError('only pending suggestions can be verified', 'bad_state');
      const target = canonical(s.a) < canonical(s.b) ? canonical(s.a) : canonical(s.b);
      const other = target === canonical(s.a) ? canonical(s.b) : canonical(s.a);
      if (target !== other) aliasOf.set(other, target);
      s.status = 'verified';
    } else if (decision === 'reject') {
      if (s.status !== 'pending') throw new RootCauseGraphError('only pending suggestions can be rejected', 'bad_state');
      s.status = 'rejected';
    } else {
      if (s.status !== 'verified') throw new RootCauseGraphError('only verified merges can be reverted', 'bad_state');
      s.status = 'reverted';
      aliasOf.clear();
      for (const m of merges.values()) {
        if (m.status === 'verified') {
          const t = canonical(m.a) < canonical(m.b) ? canonical(m.a) : canonical(m.b);
          const o = t === canonical(m.a) ? canonical(m.b) : canonical(m.a);
          if (t !== o) aliasOf.set(o, t);
        }
      }
    }
    s.review = { actorId: actor.id, decision, reason: reason.trim(), at: iso(nowMs()) };
    record(actor, `merge_${decision}`, suggestionId, {});
    return { ...s };
  }

  /* ------------- analysis ------------- */
  function windowed(ward, asOf) {
    const from = asOf - cfg.recurrenceWindowDays * DAY_MS;
    const out = [];
    for (const c of complaints.values()) {
      const t = Date.parse(c.reportedAt);
      if (t < from || t > asOf) continue;
      if (ward && c.ward !== ward) continue;
      out.push(c);
    }
    return out.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  function groupByAsset(list) {
    const groups = new Map();
    for (const c of list) {
      if (!c.assetKey) continue;
      const k = canonical(c.assetKey);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    }
    return groups;
  }

  function mergedLinks(key) {
    return [...merges.values()].some((m) => m.status === 'verified' && (canonical(m.a) === key || canonical(m.b) === key));
  }

  function scoreGroup(key, group, wardTotal, ctx) {
    const n = group.length;
    const departments = new Set(group.map((c) => c.departmentId));
    const days = new Set(group.map((c) => c.reportedAt.slice(0, 10)));
    const contractorCounts = new Map();
    let known = 0;
    for (const c of group) {
      if (!c.contractorKey) continue;
      known += 1;
      const ck = canonical(c.contractorKey);
      contractorCounts.set(ck, (contractorCounts.get(ck) || 0) + 1);
    }
    let topContractor = null;
    let topCount = 0;
    for (const [ck, cnt] of [...contractorCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
      topContractor = ck;
      topCount = cnt;
      break;
    }
    const topShare = known >= 2 ? topCount / known : 0;
    const fired = [];
    const reasons = [];
    if (n >= cfg.minRecurrence) {
      fired.push('recurrence');
      reasons.push(`${n} complaints in ${cfg.recurrenceWindowDays} days (threshold ${cfg.minRecurrence})`);
    }
    if (departments.size >= cfg.minDepartments) {
      fired.push('cross_department');
      reasons.push(`${departments.size} departments received complaints (threshold ${cfg.minDepartments})`);
    }
    if (n >= cfg.minRecurrence && topShare >= cfg.contractorShareThreshold && known >= 2) {
      fired.push('contractor_concentration');
      reasons.push(`one contractor appears on ${Math.round(topShare * 100)}% of the ${known} complaints that name a contractor`);
    }
    if (!fired.length) return null;
    const components = {
      recurrence: Math.min(1, n / (2 * cfg.minRecurrence)),
      crossDepartment: Math.min(1, departments.size / (2 * cfg.minDepartments)),
      contractor: fired.includes('contractor_concentration') ? topShare : 0,
      persistence: Math.min(1, days.size / (2 * cfg.minRecurrence)),
    };
    const w = cfg.weights;
    const score =
      Math.round((w.recurrence * components.recurrence + w.crossDepartment * components.crossDepartment + w.contractor * components.contractor + w.persistence * components.persistence) * 1e4) / 1e4;
    const entity = entities.get(key);
    const latest = group.reduce((m, c) => (c.reportedAt > m ? c.reportedAt : m), '');
    const sourceNames = [...new Set(group.map((c) => c.source.system))].sort();
    const staleSources = ctx.fresh.filter((f) => sourceNames.includes(f.system) && f.status !== 'fresh').map((f) => f.system);
    const caveats = [];
    if (!entity.idBased) caveats.push('asset_matched_by_label_only');
    if (mergedLinks(key)) caveats.push('includes_human_verified_merge');
    if (staleSources.length) caveats.push('source_data_not_fresh');
    if (n < 2 * cfg.minRecurrence) caveats.push('small_sample');
    const confidence = caveats.length === 0 ? 'high' : caveats.length === 1 && caveats[0] === 'includes_human_verified_merge' ? 'high' : caveats.length <= 2 ? 'medium' : 'low';
    return {
      assetKey: key,
      assetLabel: entity.label,
      ward: entity.ward,
      score,
      components,
      firedRules: fired,
      reasons,
      complaintCount: n,
      departmentCount: departments.size,
      activeDays: days.size,
      categories: [...new Set(group.map((c) => c.category))].sort(),
      topContractorKey: topContractor,
      shareOfWardComplaints: { value: Math.round((n / wardTotal) * 1e4) / 1e4, interval: wilsonInterval(n, wardTotal) },
      latestComplaintAt: latest,
      sources: sourceNames,
      confidence,
      caveats,
      advisory: true,
      recommendedAction: 'human_review',
      ruleVersion: RULE_VERSION,
    };
  }

  function analyze(actor, { ward = null, asOf, includeDismissed = false } = {}) {
    authorize(actor, ward ? 'view_ward' : 'view_all', ward);
    const asOfMs = asOf === undefined ? nowMs() : Date.parse(asOf);
    if (!Number.isFinite(asOfMs)) throw new RootCauseGraphError('asOf is invalid');
    const list = windowed(ward, asOfMs);
    const wardTotals = new Map();
    for (const c of list) wardTotals.set(c.ward, (wardTotals.get(c.ward) || 0) + 1);
    const fresh = freshness(asOfMs);
    const candidates = [];
    for (const [key, group] of groupByAsset(list)) {
      const wardKey = entities.get(key).ward;
      const scored = scoreGroup(key, group, wardTotals.get(wardKey) || group.length, { fresh });
      if (!scored) continue;
      const ov = overrides.get(key);
      const view = { ...scored, override: ov ? { ...ov } : null };
      if (ov && ov.type === 'dismiss' && !includeDismissed) continue;
      candidates.push(view);
    }
    candidates.sort((x, y) => y.score - x.score || y.complaintCount - x.complaintCount || (x.assetKey < y.assetKey ? -1 : 1));
    const canSeeContractors = roleHasPermission(actor.role, 'view_contractor');
    const shown = candidates.map((c) => {
      const copy = { ...c };
      if (canSeeContractors && c.topContractorKey) {
        copy.topContractorLabel = entities.get(c.topContractorKey).label;
      }
      delete copy.topContractorKey;
      return copy;
    });
    record(actor, 'analyze', ward, { candidates: shown.length });
    return {
      schemaVersion: SCHEMA_VERSION,
      ruleVersion: RULE_VERSION,
      asOf: iso(asOfMs),
      ward,
      windowDays: cfg.recurrenceWindowDays,
      complaintsConsidered: list.length,
      candidates: shown,
      freshness: fresh,
      degraded: fresh.some((f) => f.degraded || f.status !== 'fresh'),
      advisory: true,
    };
  }

  /** Baseline ranking: raw complaint count per canonical asset, nothing else. */
  function baselineRanking(ward = null, asOf = nowMs()) {
    const rows = [...groupByAsset(windowed(ward, asOf)).entries()].map(([key, g]) => ({ assetKey: key, count: g.length }));
    return rows.sort((a, b) => b.count - a.count || (a.assetKey < b.assetKey ? -1 : 1));
  }

  /* ------------- corrections and overrides ------------- */
  function fileCorrection(actor, { targetType, targetId, requested, reason }) {
    const ward = targetType === 'candidate' && entities.get(targetId) ? entities.get(targetId).ward : null;
    authorize(actor, 'file_correction', ward);
    if (!['candidate', 'merge'].includes(targetType)) throw new RootCauseGraphError('targetType must be candidate or merge');
    if (targetType === 'candidate' && !entities.has(targetId)) throw new RootCauseGraphError('unknown candidate', 'not_found');
    if (targetType === 'merge' && !merges.has(targetId)) throw new RootCauseGraphError('unknown merge', 'not_found');
    if (!['dismiss', 'confirm', 'revert_merge'].includes(requested)) throw new RootCauseGraphError('requested must be dismiss, confirm or revert_merge');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) {
      throw new RootCauseGraphError('a reason of 5 to 300 characters is required');
    }
    correctionSeq += 1;
    const id = `cor-${correctionSeq}`;
    const c = { id, targetType, targetId, requested, reason: reason.trim(), filedBy: actor.id, filedAt: iso(nowMs()), status: 'open', resolution: null };
    corrections.set(id, c);
    record(actor, 'file_correction', id, { targetType, requested });
    return { ...c };
  }

  function resolveCorrection(actor, correctionId, { decision, note }) {
    authorize(actor, 'resolve_correction');
    const c = corrections.get(correctionId);
    if (!c) throw new RootCauseGraphError('unknown correction', 'not_found');
    if (c.status !== 'open') throw new RootCauseGraphError('correction already resolved', 'bad_state');
    if (!['accept', 'reject'].includes(decision)) throw new RootCauseGraphError('decision must be accept or reject');
    if (typeof note !== 'string' || note.trim().length < 5) throw new RootCauseGraphError('a note is required');
    if (c.filedBy === actor.id) {
      record(actor, 'resolve_correction', correctionId, {}, 'denied');
      throw new RootCauseGraphError('a correction cannot be resolved by the person who filed it', 'forbidden');
    }
    if (decision === 'accept') {
      if (c.requested === 'revert_merge') reviewMerge(actor, c.targetId, { decision: 'revert', reason: note });
      else overrides.set(c.targetId, { type: c.requested, correctionId, by: actor.id, at: iso(nowMs()), note: note.trim() });
    }
    c.status = decision === 'accept' ? 'accepted' : 'rejected';
    c.resolution = { by: actor.id, at: iso(nowMs()), note: note.trim() };
    record(actor, 'resolve_correction', correctionId, { decision });
    return { ...c };
  }

  /* ------------- reporting ------------- */
  function publicSummary({ ward = null, asOf } = {}) {
    const asOfMs = asOf === undefined ? nowMs() : Date.parse(asOf);
    const counts = new Map();
    for (const c of windowed(ward, asOfMs)) {
      const k = `${c.ward}|${c.category}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const rows = [...counts.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([k, n]) => {
        const [w, category] = k.split('|');
        return { ward: w, category, count: n >= cfg.suppressBelow ? n : null, display: n >= cfg.suppressBelow ? String(n) : `fewer than ${cfg.suppressBelow}` };
      });
    return { ward, windowDays: cfg.recurrenceWindowDays, suppressBelow: cfg.suppressBelow, rows, entityDetailsIncluded: false };
  }

  const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportReport(actor, { ward = null, format = 'json', asOf } = {}) {
    authorize(actor, ward ? 'export_ward' : 'export_all', ward);
    if (!['json', 'csv'].includes(format)) throw new RootCauseGraphError('format must be json or csv');
    const analysis = analyze(actor, { ward, asOf });
    record(actor, 'export', ward, { format, rows: analysis.candidates.length });
    if (format === 'json') {
      return { format, body: canonicalStringify({ ...analysis, generatedBy: 'complaintRootCauseGraphService', note: 'Advisory candidates for human review.' }) };
    }
    const head = ['asset', 'ward', 'score', 'confidence', 'complaints', 'departments', 'rules', 'caveats', 'override'];
    const lines = [head.join(',')];
    for (const c of analysis.candidates) {
      lines.push(
        [c.assetLabel, c.ward, c.score, c.confidence, c.complaintCount, c.departmentCount, c.firedRules.join(';'), c.caveats.join(';'), c.override ? c.override.type : ''].map(csvCell).join(','),
      );
    }
    return { format, body: lines.join('\n') };
  }

  function buildDashboardModel(actor, { ward = null, asOf } = {}) {
    const analysis = analyze(actor, { ward, asOf });
    const stale = analysis.freshness.filter((f) => f.status !== 'fresh');
    const degraded = analysis.freshness.filter((f) => f.degraded);
    return {
      title: ward ? `Recurring-complaint candidates, ward ${ward}` : 'Recurring-complaint candidates, all permitted wards',
      summary: `${analysis.candidates.length} candidate${analysis.candidates.length === 1 ? '' : 's'} from ${analysis.complaintsConsidered} complaints in the last ${analysis.windowDays} days. These are advisory and need human review.`,
      notices: [
        ...stale.map((f) => `Source ${f.system} is ${f.status}${f.ageDays === null ? '' : ` (${f.ageDays} days old)`}.`),
        ...degraded.map((f) => `Source ${f.system} failed its last refresh (${f.errorCode}); showing the last good data.`),
      ],
      liveRegionMessage: degraded.length ? 'Some data could not be refreshed. Showing the last good data.' : '',
      table: {
        caption: 'Asset candidates ranked by rule score',
        columns: ['Asset', 'Ward', 'Score', 'Confidence', 'Complaints', 'Departments', 'Rules fired', 'Caveats'],
        rows: analysis.candidates.map((c) => [c.assetLabel, c.ward, String(c.score), c.confidence, String(c.complaintCount), String(c.departmentCount), c.firedRules.join(', '), c.caveats.join(', ') || 'none']),
      },
      colorIndependent: true,
    };
  }

  function exportAudit(actor) {
    authorize(actor, 'read_audit');
    return audit.map((e) => ({ ...e }));
  }

  function stats() {
    return { complaints: complaints.size, entities: entities.size, merges: merges.size, audit: audit.length };
  }

  return {
    config: cfg,
    ingest,
    refreshSources,
    freshness,
    suggestMerges,
    reviewMerge,
    analyze,
    baselineRanking,
    fileCorrection,
    resolveCorrection,
    publicSummary,
    exportReport,
    buildDashboardModel,
    exportAudit,
    stats,
    canonicalKey: canonical,
    listMerges: () => [...merges.values()].map((m) => ({ ...m })),
  };
}

export function verifyAuditChain(entries) {
  let prev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (body.prevHash !== prev || body.seq !== i + 1 || sha256Hex(canonicalStringify(body)) !== hash) {
      return { valid: false, brokenAt: i + 1 };
    }
    prev = hash;
  }
  return { valid: true, brokenAt: null };
}

/**
 * Compares the rule score with the count-only baseline on labelled cases.
 * A case is { ward, truth: [assetKey,...], candidates: [{assetKey, score}], baseline: [{assetKey, count}] }.
 * Returns precision@k for both, Wilson intervals on the pooled hits, and a seeded
 * bootstrap interval for the per-case difference.
 */
export function evaluateAgainstBaseline(cases, { k = 3, bootstrap = 400, seed = 7 } = {}) {
  if (!Array.isArray(cases) || cases.length === 0) throw new RootCauseGraphError('cases must be a non-empty array');
  if (!Number.isInteger(k) || k < 1) throw new RootCauseGraphError('k must be a positive integer');
  const perCase = cases.map((c) => {
    const truth = new Set(c.truth);
    const rule = [...c.candidates].sort((a, b) => b.score - a.score || (a.assetKey < b.assetKey ? -1 : 1)).slice(0, k);
    const base = [...c.baseline].sort((a, b) => b.count - a.count || (a.assetKey < b.assetKey ? -1 : 1)).slice(0, k);
    const hits = (list) => list.filter((x) => truth.has(x.assetKey)).length;
    return { ruleHits: hits(rule), ruleN: rule.length, baseHits: hits(base), baseN: base.length };
  });
  const sum = (key) => perCase.reduce((s, c) => s + c[key], 0);
  const ruleHits = sum('ruleHits');
  const ruleN = sum('ruleN');
  const baseHits = sum('baseHits');
  const baseN = sum('baseN');
  const diffs = perCase.map((c) => (c.ruleN ? c.ruleHits / c.ruleN : 0) - (c.baseN ? c.baseHits / c.baseN : 0));
  const rnd = mulberry32(seed);
  const means = [];
  for (let b = 0; b < bootstrap; b += 1) {
    let s = 0;
    for (let i = 0; i < diffs.length; i += 1) s += diffs[Math.floor(rnd() * diffs.length)];
    means.push(s / diffs.length);
  }
  means.sort((a, b) => a - b);
  const meanDiff = diffs.reduce((s, d) => s + d, 0) / diffs.length;
  return {
    k,
    cases: cases.length,
    rule: { precisionAtK: ruleN ? ruleHits / ruleN : 0, interval: wilsonInterval(ruleHits, ruleN) },
    baseline: { precisionAtK: baseN ? baseHits / baseN : 0, interval: wilsonInterval(baseHits, baseN) },
    meanDifference: meanDiff,
    differenceInterval95: { low: means[Math.floor(0.025 * (means.length - 1))], high: means[Math.ceil(0.975 * (means.length - 1))] },
    note: 'Synthetic labelled cases only. Intervals describe sampling uncertainty, not real-world accuracy.',
  };
}
