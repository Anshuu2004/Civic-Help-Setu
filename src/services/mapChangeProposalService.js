/**
 * Open civic map change proposals with provenance and multi-role review (#2823).
 *
 * A pure, in-memory, dependency-free engine. Residents propose corrections to public
 * facility / road / service map data. The engine validates and sanitises the proposal,
 * detects likely duplicates, attaches an advisory and explainable risk assessment, and
 * routes the proposal through a multi-role human review with appeal, override, apply and
 * rollback. Every step is written to a hash-chained audit log.
 *
 * Boundaries (see docs/map-change-proposals.md):
 *  - Nothing is decided automatically. The risk score and duplicate matches are advisory
 *    and only decide how much human review is required, never accept or reject.
 *  - The submitter is stored as a salted pseudonymous reference. Public views and audit
 *    exports never contain it.
 *  - No storage, network or UI here. Persistence and screens are wired later.
 *  - The audit hash is FNV-1a 64 bit. It detects accidental or casual edits; it is not a
 *    cryptographic signature. A deployment should anchor the chain head in a store the
 *    application cannot rewrite.
 */

export const CONFIG_SCHEMA_VERSION = 1;
export const EARTH_RADIUS_M = 6371000;

export const ROLES = Object.freeze(['resident', 'reviewer', 'senior_reviewer', 'admin']);
export const KINDS = Object.freeze(['facility', 'road', 'service']);
export const ACTIONS = Object.freeze(['add', 'move', 'update', 'remove']);
export const STATES = Object.freeze([
  'in_review',
  'needs_info',
  'approved',
  'rejected',
  'appealed',
  'applied',
  'rolled_back',
  'withdrawn',
]);

/** Editable attribute allow-list per kind. Anything else is rejected, not ignored. */
export const ATTRIBUTE_FIELDS = Object.freeze({
  facility: ['name', 'category', 'openingHours', 'accessibility', 'website'],
  road: ['name', 'surface', 'oneWay', 'speedLimitKmh', 'accessibility'],
  service: ['name', 'category', 'openingHours', 'accessibility', 'website'],
});
const SENSITIVE_FIELDS = new Set(['name', 'oneWay', 'speedLimitKmh']);

export const SOURCE_TYPES = Object.freeze(['site_visit', 'official_notice', 'published_dataset', 'photo_reference', 'other']);

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  version: '1.0.0',
  pseudonymSalt: 'synthetic-dev-salt-change-in-deployment',
  duplicateRadiusM: Object.freeze({ facility: 75, road: 40, service: 75 }),
  nameSimilarityMin: 0.6,
  requiredApprovals: 2,
  requiredDistinctRoles: 2,
  maxOpenPerSubmitter: 5,
  maxTextLength: 200,
  maxMoveDistanceM: 500,
  appealWindowDays: 14,
  seniorRequiredAtRisk: 0.6,
  riskWeights: Object.freeze({
    noOfficialSource: 0.2,
    removal: 0.25,
    largeMove: 0.25,
    sensitiveAttribute: 0.15,
    duplicateOfOpenProposal: 0.15,
    scorerBlendCap: 0.15,
  }),
});

export class MapProposalError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'MapProposalError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;

export function haversineMeters(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** FNV-1a 64 bit over UTF-16 code units, hex. Not cryptographic. */
export function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < text.length; i += 1) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

/** Stable JSON: sorted keys, so equal objects hash equally. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const clamp01 = (n) => Math.min(1, Math.max(0, n));

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const PII_PATTERNS = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, // email
  /(?:\+?\d[\s-]?){10,13}/, // phone-like digit run
  /\b\d{4}\s?\d{4}\s?\d{4}\b/, // 12 digit national-id-like run
];

export function normalizeName(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Jaccard similarity of normalised name tokens, 0..1. */
export function nameSimilarity(a, b) {
  const sa = new Set(normalizeName(a));
  const sb = new Set(normalizeName(b));
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared += 1;
  return shared / (sa.size + sb.size - shared);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function cleanText(value, max, field, errors) {
  if (typeof value !== 'string') {
    errors.push({ field, code: 'not_text' });
    return null;
  }
  const text = value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
  if (text.length === 0) {
    errors.push({ field, code: 'empty' });
    return null;
  }
  if (text.length > max) {
    errors.push({ field, code: 'too_long' });
    return null;
  }
  if (PII_PATTERNS.some((re) => re.test(text))) {
    // Never echo the offending value back.
    errors.push({ field, code: 'pii_detected' });
    return null;
  }
  return text;
}

function validCoords(c) {
  return (
    c &&
    typeof c === 'object' &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lng) &&
    c.lat >= -90 &&
    c.lat <= 90 &&
    c.lng >= -180 &&
    c.lng <= 180
  );
}

/**
 * Validate and normalise a proposal body. Returns { ok, errors, value }. Unknown fields,
 * prototype-pollution keys and personal data in free text are rejected.
 */
export function validateProposalInput(input, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ field: 'body', code: 'not_object' }], value: null };
  }
  const allowedTop = new Set(['kind', 'action', 'targetId', 'coordinates', 'attributes', 'source', 'clientRequestId']);
  for (const key of Object.keys(input)) {
    if (!allowedTop.has(key)) errors.push({ field: key, code: 'unknown_field' });
  }
  if (!KINDS.includes(input.kind)) errors.push({ field: 'kind', code: 'invalid' });
  if (!ACTIONS.includes(input.action)) errors.push({ field: 'action', code: 'invalid' });

  const value = { kind: input.kind, action: input.action };

  if (input.action !== 'add') {
    if (typeof input.targetId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.targetId)) {
      errors.push({ field: 'targetId', code: 'invalid' });
    } else value.targetId = input.targetId;
  } else if (input.targetId !== undefined) {
    errors.push({ field: 'targetId', code: 'not_allowed_for_add' });
  }

  if (input.action === 'add' || input.action === 'move') {
    if (!validCoords(input.coordinates)) errors.push({ field: 'coordinates', code: 'invalid' });
    else value.coordinates = { lat: round(input.coordinates.lat, 6), lng: round(input.coordinates.lng, 6) };
  } else if (input.coordinates !== undefined) {
    errors.push({ field: 'coordinates', code: 'not_allowed_for_action' });
  }

  const attrs = {};
  if (input.attributes !== undefined) {
    if (!input.attributes || typeof input.attributes !== 'object' || Array.isArray(input.attributes)) {
      errors.push({ field: 'attributes', code: 'not_object' });
    } else {
      const allowed = ATTRIBUTE_FIELDS[input.kind] || [];
      for (const key of Object.keys(input.attributes)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' || !allowed.includes(key)) {
          errors.push({ field: `attributes.${key === '__proto__' ? '(blocked)' : key}`, code: 'attribute_not_allowed' });
          continue;
        }
        const v = input.attributes[key];
        if (typeof v === 'boolean') attrs[key] = v;
        else if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 300) attrs[key] = v;
        else {
          const t = cleanText(v, config.maxTextLength, `attributes.${key}`, errors);
          if (t !== null) attrs[key] = t;
        }
      }
    }
  }
  if (input.action === 'add' || input.action === 'update') {
    if (Object.keys(attrs).length === 0) errors.push({ field: 'attributes', code: 'required' });
  }
  if (input.action === 'add' && !('name' in attrs)) errors.push({ field: 'attributes.name', code: 'required' });
  if (Object.keys(attrs).length > 0) value.attributes = attrs;

  // Provenance is mandatory: where does the resident say this came from?
  const s = input.source;
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    errors.push({ field: 'source', code: 'required' });
  } else {
    if (!SOURCE_TYPES.includes(s.type)) errors.push({ field: 'source.type', code: 'invalid' });
    const note = cleanText(s.note, config.maxTextLength, 'source.note', errors);
    let ref = null;
    if (s.ref !== undefined) {
      ref = cleanText(s.ref, config.maxTextLength, 'source.ref', errors);
    }
    if (s.observedOn !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(s.observedOn))) {
      errors.push({ field: 'source.observedOn', code: 'invalid' });
    }
    if (note !== null && SOURCE_TYPES.includes(s.type)) {
      value.source = { type: s.type, note };
      if (ref !== null) value.source.ref = ref;
      if (s.observedOn) value.source.observedOn = s.observedOn;
    }
  }

  if (input.clientRequestId !== undefined) {
    if (typeof input.clientRequestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(input.clientRequestId)) {
      errors.push({ field: 'clientRequestId', code: 'invalid' });
    } else value.clientRequestId = input.clientRequestId;
  }

  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value };
}

// ---------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------

/**
 * Compare a candidate against existing features and open proposals. A match needs the
 * same kind, a position inside the duplicate radius (when both have one) and either a
 * similar name or the same target id. Output is sorted by score then ref, so it is
 * deterministic, and every match carries a plain-language explanation.
 *
 * features: [{ id, kind, name, coordinates }]; proposals: stored proposal records.
 */
export function findDuplicates(candidate, { features = [], proposals = [] } = {}, config = DEFAULT_CONFIG) {
  const radius = config.duplicateRadiusM[candidate.kind] ?? 75;
  const candName = candidate.attributes?.name;
  const matches = [];
  const consider = (ref, refKind, kind, name, coords, targetId) => {
    if (kind !== candidate.kind) return;
    const sameTarget = Boolean(candidate.targetId && targetId && candidate.targetId === targetId);
    let distanceM = null;
    if (candidate.coordinates && coords) {
      // Cheap latitude reject before the trig.
      if (Math.abs(candidate.coordinates.lat - coords.lat) > (radius * 4) / 111000) return;
      distanceM = haversineMeters(candidate.coordinates, coords);
    }
    const sim = candName && name ? nameSimilarity(candName, name) : 0;
    const near = distanceM !== null && distanceM <= radius;
    const similar = sim >= config.nameSimilarityMin;
    if (!sameTarget && !(near && similar) && !(near && !candName)) return;
    const closeness = distanceM === null ? 0.5 : 1 - Math.min(1, distanceM / radius);
    const score = round(sameTarget ? 1 : 0.5 * closeness + 0.5 * sim, 3);
    const reasons = [];
    if (sameTarget) reasons.push('Targets the same existing feature id.');
    if (near) reasons.push(`Within ${radius} m (${Math.round(distanceM)} m away).`);
    if (similar) reasons.push(`Name similarity ${round(sim, 2)} meets the ${config.nameSimilarityMin} threshold.`);
    matches.push({ ref, refKind, score, distanceM: distanceM === null ? null : round(distanceM, 1), nameSimilarity: round(sim, 3), reasons });
  };
  for (const f of features) consider(f.id, 'feature', f.kind, f.name, f.coordinates, f.id);
  for (const p of proposals) {
    if (['rejected', 'withdrawn', 'rolled_back'].includes(p.state)) continue;
    consider(p.id, 'proposal', p.kind, p.attributes?.name, p.coordinates, p.targetId);
  }
  return matches.sort((a, b) => b.score - a.score || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Advisory risk assessment
// ---------------------------------------------------------------------------

/**
 * Deterministic, explainable risk assessment. It uses only the content of the proposal
 * and its provenance. It never uses who submitted it, their account age, their area or
 * language, so it cannot penalise a person or a neighbourhood. It only raises how much
 * human review is required.
 *
 * An optional `scorer(proposal) -> { score: 0..1, label }` may add a bounded extra
 * factor. If it throws, returns junk, or is absent, the rule-only result is used and
 * `fallback` says why.
 */
export function assessRisk(proposal, context = {}, config = DEFAULT_CONFIG, scorer = null) {
  const w = config.riskWeights;
  const factors = [];
  const add = (code, weight, why) => factors.push({ code, weight, why });
  if (!['official_notice', 'published_dataset'].includes(proposal.source?.type)) {
    add('no_official_source', w.noOfficialSource, 'The cited source is not an official notice or published dataset.');
  }
  if (proposal.action === 'remove') add('removal', w.removal, 'Removing a feature hides it from everyone.');
  if (proposal.action === 'move' && context.existingCoordinates && proposal.coordinates) {
    const d = haversineMeters(context.existingCoordinates, proposal.coordinates);
    if (d > config.maxMoveDistanceM) {
      add('large_move', w.largeMove, `Moves the feature ${Math.round(d)} m, above the ${config.maxMoveDistanceM} m limit.`);
    }
  }
  const touched = Object.keys(proposal.attributes || {}).filter((k) => SENSITIVE_FIELDS.has(k));
  if (touched.length && proposal.action !== 'add') {
    add('sensitive_attribute', w.sensitiveAttribute, `Changes ${touched.join(', ')}, which other people rely on.`);
  }
  if ((context.duplicates || []).some((d) => d.refKind === 'proposal')) {
    add('duplicate_of_open_proposal', w.duplicateOfOpenProposal, 'Another open proposal overlaps this one.');
  }
  let fallback = null;
  if (typeof scorer === 'function') {
    try {
      const out = scorer(JSON.parse(JSON.stringify(proposal)));
      if (out && Number.isFinite(out.score) && out.score >= 0 && out.score <= 1) {
        add('model_signal', round(out.score * w.scorerBlendCap, 3), `Optional model signal "${String(out.label || 'unlabelled').slice(0, 40)}" (capped).`);
      } else fallback = 'scorer_invalid_output';
    } catch {
      fallback = 'scorer_error';
    }
  }
  const raw = factors.reduce((s, f) => s + f.weight, 0);
  const score = round(clamp01(raw), 3);
  // Uncertainty grows when evidence is thin: no source reference and no coordinates to check.
  let uncertainty = 0.1;
  if (!proposal.source?.ref) uncertainty += 0.2;
  if (proposal.action === 'move' && !context.existingCoordinates) uncertainty += 0.3;
  if (fallback) uncertainty += 0.1;
  return {
    advisory: true,
    score,
    band: score >= config.seniorRequiredAtRisk ? 'high' : score >= 0.3 ? 'medium' : 'low',
    uncertainty: round(clamp01(uncertainty), 2),
    factors,
    fallback,
    configVersion: config.version,
    requiresSeniorReview: score >= config.seniorRequiredAtRisk || proposal.action === 'remove',
  };
}

// ---------------------------------------------------------------------------
// Config versioning
// ---------------------------------------------------------------------------

export function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object') return { ok: false, errors: ['config_not_object'] };
  if (cfg.schemaVersion !== CONFIG_SCHEMA_VERSION) errors.push('schema_version_mismatch');
  if (typeof cfg.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(cfg.version)) errors.push('version_invalid');
  if (!Number.isInteger(cfg.requiredApprovals) || cfg.requiredApprovals < 2) errors.push('requiredApprovals_min_2');
  if (!Number.isInteger(cfg.requiredDistinctRoles) || cfg.requiredDistinctRoles < 2) errors.push('requiredDistinctRoles_min_2');
  if (cfg.requiredDistinctRoles > cfg.requiredApprovals) errors.push('distinct_roles_exceed_approvals');
  if (!(cfg.nameSimilarityMin > 0 && cfg.nameSimilarityMin <= 1)) errors.push('nameSimilarityMin_range');
  if (!Number.isInteger(cfg.maxOpenPerSubmitter) || cfg.maxOpenPerSubmitter < 1) errors.push('maxOpenPerSubmitter_min_1');
  if (typeof cfg.pseudonymSalt !== 'string' || cfg.pseudonymSalt.length < 8) errors.push('pseudonymSalt_short');
  for (const k of KINDS) {
    if (!(cfg.duplicateRadiusM?.[k] > 0 && cfg.duplicateRadiusM[k] <= 1000)) errors.push(`duplicateRadiusM_${k}_range`);
  }
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Registry (state machine, RBAC, audit)
// ---------------------------------------------------------------------------

const CAPABILITIES = Object.freeze({
  submit: ['resident', 'reviewer', 'senior_reviewer', 'admin'],
  review: ['reviewer', 'senior_reviewer', 'admin'],
  decideAppeal: ['senior_reviewer', 'admin'],
  override: ['admin'],
  apply: ['admin'],
  rollback: ['admin'],
  configure: ['admin'],
  exportAudit: ['senior_reviewer', 'admin'],
  viewInternal: ['reviewer', 'senior_reviewer', 'admin'],
});

const DAY_MS = 86400000;

/**
 * createProposalRegistry({ config, features, now, scorer })
 * `now()` returns epoch ms (injectable for tests). `features` is the current map data used
 * for duplicate and move checks; the registry never mutates it, `apply` returns the change
 * for the caller to write.
 */
export function createProposalRegistry({ config = DEFAULT_CONFIG, features = [], now = () => Date.now(), scorer = null } = {}) {
  const initial = validateConfig(config);
  if (!initial.ok) throw new MapProposalError('invalid_config', 'Configuration rejected', initial.errors);

  let activeConfig = config;
  const configHistory = [config];
  const proposals = new Map();
  const featureIndex = new Map(features.map((f) => [f.id, f]));
  const idempotency = new Map();
  const audit = [];
  let counter = 0;
  const iso = () => new Date(now()).toISOString();

  const pseudonym = (actorId) => `u_${fnv1a64(`${activeConfig.pseudonymSalt}|${actorId}`).slice(0, 12)}`;

  const requireRole = (actor, capability) => {
    if (!actor || typeof actor.id !== 'string' || actor.id === '' || !ROLES.includes(actor.role)) {
      throw new MapProposalError('unauthenticated', 'A valid actor is required');
    }
    if (!CAPABILITIES[capability].includes(actor.role)) {
      throw new MapProposalError('forbidden', `Role ${actor.role} may not ${capability}`);
    }
  };

  const record = (type, actor, proposalId, data) => {
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const entry = {
      seq: audit.length + 1,
      at: iso(),
      type,
      proposalId: proposalId || null,
      actorRef: actor ? pseudonym(actor.id) : 'system',
      actorRole: actor ? actor.role : 'system',
      configVersion: activeConfig.version,
      data: data || {},
      prevHash: prev,
    };
    entry.hash = fnv1a64(`${prev}|${stableStringify({ ...entry, hash: undefined })}`);
    audit.push(entry);
    return entry;
  };

  const get = (id) => {
    const p = proposals.get(id);
    if (!p) throw new MapProposalError('not_found', 'Proposal not found');
    return p;
  };

  const expectState = (p, states) => {
    if (!states.includes(p.state)) {
      throw new MapProposalError('invalid_transition', `Cannot act on a proposal in state ${p.state}`);
    }
  };

  const openCount = (ref) =>
    [...proposals.values()].filter((p) => p.submitterRef === ref && ['in_review', 'needs_info', 'appealed'].includes(p.state)).length;

  const projectPublic = (p) => ({
    id: p.id,
    kind: p.kind,
    action: p.action,
    targetId: p.targetId || null,
    coordinates: p.coordinates || null,
    attributes: p.attributes || {},
    source: { type: p.source.type, note: p.source.note, ...(p.source.ref ? { ref: p.source.ref } : {}) },
    state: p.state,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });

  const projectInternal = (p) => ({
    ...projectPublic(p),
    risk: p.risk,
    duplicates: p.duplicates,
    approvals: p.approvals.map((a) => ({ reviewerRef: a.reviewerRef, role: a.role, at: a.at })),
    decisions: p.decisions.map((d) => ({ ...d })),
    needsSeniorApproval: p.risk.requiresSeniorReview,
    appeal: p.appeal ? { ...p.appeal } : null,
  });

  const approvalsMet = (p) => {
    const roles = new Set(p.approvals.map((a) => a.role));
    if (p.approvals.length < activeConfig.requiredApprovals) return false;
    if (roles.size < activeConfig.requiredDistinctRoles) return false;
    if (p.risk.requiresSeniorReview && !p.approvals.some((a) => a.role === 'senior_reviewer' || a.role === 'admin')) return false;
    return true;
  };

  return {
    get config() {
      return activeConfig;
    },

    submit(actor, input) {
      requireRole(actor, 'submit');
      const checked = validateProposalInput(input, activeConfig);
      if (!checked.ok) throw new MapProposalError('validation_failed', 'Proposal rejected by validation', checked.errors);
      const value = checked.value;
      const submitterRef = pseudonym(actor.id);
      if (value.clientRequestId) {
        const prior = idempotency.get(`${submitterRef}|${value.clientRequestId}`);
        if (prior) return projectPublic(proposals.get(prior));
      }
      if (openCount(submitterRef) >= activeConfig.maxOpenPerSubmitter) {
        throw new MapProposalError('rate_limited', 'Too many open proposals; wait for review');
      }
      let existing = null;
      if (value.targetId) {
        existing = featureIndex.get(value.targetId);
        if (!existing) throw new MapProposalError('unknown_target', 'Target feature does not exist');
        if (existing.kind !== value.kind) throw new MapProposalError('kind_mismatch', 'Target feature has a different kind');
      }
      const duplicates = findDuplicates(value, { features, proposals: [...proposals.values()] }, activeConfig).filter(
        (d) => !(d.refKind === 'feature' && d.ref === value.targetId),
      );
      const risk = assessRisk(value, { duplicates, existingCoordinates: existing?.coordinates }, activeConfig, scorer);
      counter += 1;
      const id = `MCP-${String(counter).padStart(6, '0')}`;
      const stamp = iso();
      const p = {
        ...value,
        id,
        submitterRef,
        state: 'in_review',
        duplicates,
        risk,
        approvals: [],
        decisions: [],
        appeal: null,
        createdAt: stamp,
        updatedAt: stamp,
        configVersion: activeConfig.version,
      };
      delete p.clientRequestId;
      proposals.set(id, p);
      if (value.clientRequestId) idempotency.set(`${submitterRef}|${value.clientRequestId}`, id);
      record('proposal.submitted', actor, id, { kind: p.kind, action: p.action, riskBand: risk.band, duplicateCount: duplicates.length });
      return projectPublic(p);
    },

    review(actor, id, decision, note) {
      requireRole(actor, 'review');
      const p = get(id);
      expectState(p, ['in_review']);
      const ref = pseudonym(actor.id);
      if (ref === p.submitterRef) throw new MapProposalError('conflict_of_interest', 'Reviewers cannot review their own proposal');
      if (!['approve', 'reject', 'request_info'].includes(decision)) throw new MapProposalError('invalid_decision', 'Unknown decision');
      const text = cleanText(typeof note === 'string' ? note : '', activeConfig.maxTextLength, 'note', []);
      if ((decision === 'reject' || decision === 'request_info') && !text) {
        throw new MapProposalError('note_required', 'A short reason without personal data is required');
      }
      if (p.approvals.some((a) => a.reviewerRef === ref) || p.decisions.some((d) => d.reviewerRef === ref)) {
        throw new MapProposalError('duplicate_review', 'Each reviewer can act once per round');
      }
      const at = iso();
      p.decisions.push({ reviewerRef: ref, role: actor.role, decision, note: text || null, at });
      if (decision === 'approve') {
        p.approvals.push({ reviewerRef: ref, role: actor.role, at });
        if (approvalsMet(p)) p.state = 'approved';
      } else if (decision === 'reject') p.state = 'rejected';
      else p.state = 'needs_info';
      p.updatedAt = at;
      record(`proposal.review.${decision}`, actor, id, { state: p.state, approvals: p.approvals.length });
      return projectInternal(p);
    },

    /** Submitter supplies the information that was requested; reopens review. */
    respond(actor, id, input) {
      requireRole(actor, 'submit');
      const p = get(id);
      expectState(p, ['needs_info']);
      if (pseudonym(actor.id) !== p.submitterRef) throw new MapProposalError('forbidden', 'Only the submitter can respond');
      const checked = validateProposalInput({ ...input, kind: p.kind, action: p.action, ...(p.targetId ? { targetId: p.targetId } : {}) }, activeConfig);
      if (!checked.ok) throw new MapProposalError('validation_failed', 'Response rejected by validation', checked.errors);
      Object.assign(p, {
        coordinates: checked.value.coordinates,
        attributes: checked.value.attributes,
        source: checked.value.source,
      });
      if (!p.coordinates) delete p.coordinates;
      if (!p.attributes) delete p.attributes;
      p.approvals = [];
      p.risk = assessRisk(p, { duplicates: p.duplicates, existingCoordinates: featureIndex.get(p.targetId)?.coordinates }, activeConfig, scorer);
      p.state = 'in_review';
      p.updatedAt = iso();
      record('proposal.responded', actor, id, { riskBand: p.risk.band });
      return projectPublic(p);
    },

    withdraw(actor, id) {
      requireRole(actor, 'submit');
      const p = get(id);
      expectState(p, ['in_review', 'needs_info', 'rejected']);
      if (pseudonym(actor.id) !== p.submitterRef) throw new MapProposalError('forbidden', 'Only the submitter can withdraw');
      p.state = 'withdrawn';
      p.updatedAt = iso();
      record('proposal.withdrawn', actor, id, {});
      return projectPublic(p);
    },

    /** Appeal a rejection. A different, senior human decides; the engine never does. */
    appeal(actor, id, reason) {
      requireRole(actor, 'submit');
      const p = get(id);
      expectState(p, ['rejected']);
      if (pseudonym(actor.id) !== p.submitterRef) throw new MapProposalError('forbidden', 'Only the submitter can appeal');
      const rejectedAt = Date.parse(p.decisions.filter((d) => d.decision === 'reject').pop().at);
      if (now() - rejectedAt > activeConfig.appealWindowDays * DAY_MS) {
        throw new MapProposalError('appeal_window_closed', 'The appeal window has closed');
      }
      const errors = [];
      const text = cleanText(reason, activeConfig.maxTextLength, 'reason', errors);
      if (!text) throw new MapProposalError('validation_failed', 'Appeal reason invalid', errors);
      p.appeal = { reason: text, at: iso(), outcome: null };
      p.state = 'appealed';
      p.updatedAt = p.appeal.at;
      record('proposal.appealed', actor, id, {});
      return projectPublic(p);
    },

    decideAppeal(actor, id, outcome, note) {
      requireRole(actor, 'decideAppeal');
      const p = get(id);
      expectState(p, ['appealed']);
      const ref = pseudonym(actor.id);
      if (p.decisions.some((d) => d.reviewerRef === ref) || ref === p.submitterRef) {
        throw new MapProposalError('conflict_of_interest', 'The appeal needs a reviewer who has not handled this proposal');
      }
      if (!['uphold', 'overturn'].includes(outcome)) throw new MapProposalError('invalid_decision', 'Unknown outcome');
      const text = cleanText(typeof note === 'string' ? note : '', activeConfig.maxTextLength, 'note', []);
      if (!text) throw new MapProposalError('note_required', 'A short reason is required');
      p.appeal.outcome = outcome;
      p.appeal.decidedBy = ref;
      p.appeal.decisionNote = text;
      p.appeal.decidedAt = iso();
      if (outcome === 'overturn') {
        p.state = 'in_review';
        p.approvals = [];
      } else p.state = 'rejected';
      p.updatedAt = p.appeal.decidedAt;
      record(`proposal.appeal.${outcome}`, actor, id, { state: p.state });
      return projectInternal(p);
    },

    /** Admin human override with a mandatory reason. Always audited. */
    override(actor, id, to, reason) {
      requireRole(actor, 'override');
      const p = get(id);
      expectState(p, ['in_review', 'needs_info', 'rejected', 'approved', 'appealed']);
      if (!['approved', 'rejected'].includes(to)) throw new MapProposalError('invalid_decision', 'Override target must be approved or rejected');
      const text = cleanText(typeof reason === 'string' ? reason : '', activeConfig.maxTextLength, 'reason', []);
      if (!text) throw new MapProposalError('note_required', 'A reason is required for an override');
      const from = p.state;
      p.state = to;
      p.updatedAt = iso();
      p.decisions.push({ reviewerRef: pseudonym(actor.id), role: actor.role, decision: `override_${to}`, note: text, at: p.updatedAt });
      record('proposal.override', actor, id, { from, to });
      return projectInternal(p);
    },

    /** Produce the change for the caller to write; keeps a snapshot for rollback. */
    apply(actor, id) {
      requireRole(actor, 'apply');
      const p = get(id);
      expectState(p, ['approved']);
      const before = p.targetId ? JSON.parse(JSON.stringify(featureIndex.get(p.targetId) || null)) : null;
      const change = {
        proposalId: id,
        op: p.action,
        featureId: p.targetId || `NEW-${id}`,
        kind: p.kind,
        before,
        after: p.action === 'remove' ? null : { ...(before || {}), kind: p.kind, id: p.targetId || `NEW-${id}`, ...(p.attributes || {}), coordinates: p.coordinates || before?.coordinates },
        provenance: { proposalId: id, source: p.source, approvedBy: p.approvals.map((a) => a.reviewerRef), configVersion: p.configVersion },
      };
      if (change.after) featureIndex.set(change.featureId, change.after);
      else featureIndex.delete(change.featureId);
      p.change = change;
      p.state = 'applied';
      p.updatedAt = iso();
      record('proposal.applied', actor, id, { featureId: change.featureId, op: change.op });
      return JSON.parse(JSON.stringify(change));
    },

    rollback(actor, id, reason) {
      requireRole(actor, 'rollback');
      const p = get(id);
      expectState(p, ['applied']);
      const text = cleanText(typeof reason === 'string' ? reason : '', activeConfig.maxTextLength, 'reason', []);
      if (!text) throw new MapProposalError('note_required', 'A reason is required for a rollback');
      const { change } = p;
      if (change.before) featureIndex.set(change.featureId, change.before);
      else featureIndex.delete(change.featureId);
      p.state = 'rolled_back';
      p.updatedAt = iso();
      record('proposal.rolled_back', actor, id, { featureId: change.featureId });
      return { proposalId: id, featureId: change.featureId, restored: change.before ? JSON.parse(JSON.stringify(change.before)) : null };
    },

    getPublic(id) {
      return projectPublic(get(id));
    },

    getInternal(actor, id) {
      requireRole(actor, 'viewInternal');
      return projectInternal(get(id));
    },

    list(actor, { state } = {}) {
      requireRole(actor, 'viewInternal');
      return [...proposals.values()]
        .filter((p) => !state || p.state === state)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map(projectInternal);
    },

    currentFeature(id) {
      const f = featureIndex.get(id);
      return f ? JSON.parse(JSON.stringify(f)) : null;
    },

    setConfig(actor, next) {
      requireRole(actor, 'configure');
      const checked = validateConfig(next);
      if (!checked.ok) throw new MapProposalError('invalid_config', 'Configuration rejected', checked.errors);
      if (configHistory.some((c) => c.version === next.version)) {
        throw new MapProposalError('version_exists', 'Configuration versions are immutable; use a new version');
      }
      const from = activeConfig.version;
      activeConfig = Object.freeze({ ...next });
      configHistory.push(activeConfig);
      record('config.changed', actor, null, { from, to: next.version });
      return activeConfig.version;
    },

    rollbackConfig(actor, version) {
      requireRole(actor, 'configure');
      const target = configHistory.find((c) => c.version === version);
      if (!target) throw new MapProposalError('unknown_version', 'No such configuration version');
      const from = activeConfig.version;
      activeConfig = target;
      record('config.rolled_back', actor, null, { from, to: version });
      return activeConfig.version;
    },

    configVersions() {
      return configHistory.map((c) => c.version);
    },

    verifyAudit() {
      let prev = 'genesis';
      for (const e of audit) {
        const expected = fnv1a64(`${prev}|${stableStringify({ ...e, hash: undefined })}`);
        if (e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: e.seq };
        prev = e.hash;
      }
      return { ok: true, entries: audit.length, head: prev };
    },

    /** Audit export holds pseudonymous refs only, never raw actor ids, notes or contact data. */
    exportAudit(actor) {
      requireRole(actor, 'exportAudit');
      const verification = this.verifyAudit();
      record('audit.exported', actor, null, { entries: audit.length });
      return {
        schema: 'map-change-audit/1',
        exportedAt: iso(),
        verification,
        entries: audit.map((e) => JSON.parse(JSON.stringify(e))),
      };
    },

    /** Test-only visibility into the log for tamper tests. */
    _auditForTest() {
      return audit;
    },
  };
}
