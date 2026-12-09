/**
 * Civic service API contract registry and integration health monitor (#2793).
 *
 * A pure, in-process engine that keeps a registry of the department APIs the platform
 * depends on (owner, schema contract, authentication scopes, uptime target, deprecation
 * dates, fallback path) and evaluates their health with deterministic rules.
 *
 *  - Records are strict: unknown fields are rejected, URLs must be public https, scopes
 *    must be explicit, owners are team or role labels (no personal contact details).
 *  - Lifecycle: DRAFT -> IN_REVIEW -> ACTIVE -> DEPRECATED -> RETIRED. A different person
 *    must approve (four eyes). Only VERIFIED sources can become ACTIVE.
 *  - Changes to a live record go through a proposal that an approver accepts or rejects
 *    (human correction workflow). Every applied change is a new, hash-chained version.
 *  - Health comes from injected probe results and contract checks. Rules (not a model)
 *    derive HEALTHY, DEGRADED, DOWN, STALE, DEPRECATED, UNKNOWN and list findings with the
 *    fallback path. "Operational" is never claimed without fresh telemetry.
 *  - No network, storage or timers: time, the probe function and sleep are injected.
 *
 * The registry stores department metadata only. It never stores credentials, response
 * bodies or personal data.
 */

import { sha256Hex } from './documentTransparencyLogService.js';

export const SCHEMA_VERSION = 'civic-api-registry/1';
export const SERVICE_VERSION = '1.0.0';

export const LIFECYCLE = Object.freeze({ DRAFT: 'DRAFT', IN_REVIEW: 'IN_REVIEW', ACTIVE: 'ACTIVE', DEPRECATED: 'DEPRECATED', RETIRED: 'RETIRED' });
export const HEALTH = Object.freeze({ HEALTHY: 'HEALTHY', DEGRADED: 'DEGRADED', DOWN: 'DOWN', STALE: 'STALE', DEPRECATED: 'DEPRECATED', RETIRED: 'RETIRED', UNKNOWN: 'UNKNOWN', NOT_ACTIVE: 'NOT_ACTIVE' });
export const ROLES = Object.freeze(['viewer', 'editor', 'approver', 'monitor']);
export const AUTH_TYPES = Object.freeze(['OAUTH2', 'API_KEY', 'MTLS', 'NONE']);
export const DATA_CLASSES = Object.freeze(['PUBLIC', 'PERSONAL', 'SENSITIVE']);
export const MODES = Object.freeze(['READ_ONLY', 'READ_WRITE']);
export const SOURCE_CONFIDENCE = Object.freeze(['VERIFIED', 'REPORTED', 'UNVERIFIED']);
export const FALLBACK_KINDS = Object.freeze(['CACHED_DATA', 'MANUAL_FORM', 'OFFICE_VISIT', 'ALTERNATE_API']);
export const FIELD_TYPES = Object.freeze(['string', 'number', 'boolean', 'object', 'array', 'date']);
export const SEVERITY = Object.freeze({ CRITICAL: 'CRITICAL', HIGH: 'HIGH', MEDIUM: 'MEDIUM', LOW: 'LOW' });
const SEVERITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const HOUR = 3600000;
const DAY = 86400000;

export const DEFAULT_CONFIG = Object.freeze({
  staleVerificationDays: 90,
  noTelemetryAfterMs: 24 * HOUR,
  minSamples24h: 5,
  minSamples30d: 20,
  downAfterConsecutiveFailures: 3,
  minSunsetNoticeDays: 90,
  sunsetWarnDays: 30,
  maxProbes: 2000,
  maxVersions: 50,
  maxIntegrations: 1000,
  probeRetentionMs: 90 * DAY,
  decidedProposalRetentionMs: 365 * DAY,
  clockSkewMs: 5 * 60000,
  probeAttempts: 2,
  writesPerHour: 60,
  probesPerMinute: 60,
});

const ID_RE = /^[a-z0-9][a-z0-9-]{2,47}$/;
const SCOPE_RE = /^[a-z][a-z0-9_]{1,30}:[a-z][a-z0-9_.]{1,30}$/;
const SEMVER_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const PII_RE = /(?:\d[ -]?){10,}|[\w.+-]+@[\w-]+\.[\w.-]+/;
const SECRETISH_RE = /(secret|password|passwd|token|apikey|api_key|bearer|private_key)/i;
const SECRET_BLOB_RE = /[A-Za-z0-9+/_-]{32,}/;
const FIELD_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

const RECORD_KEYS = ['id', 'name', 'department', 'ownerTeam', 'escalationRole', 'baseUrl', 'healthCheckPath', 'mode', 'authType', 'authScopes', 'dataClass', 'contract', 'slaTargetPct', 'latencyBudgetMs', 'source', 'lastVerifiedAt', 'fallback', 'deprecation'];

const MESSAGES = Object.freeze({
  HEALTHY: 'Live data is available. Last check passed.',
  DEGRADED: 'This service is slow or unreliable right now. Results may be delayed or incomplete.',
  DOWN: 'This service is not responding. Do not rely on live data.',
  STALE: 'We cannot confirm this service is working. Information may be out of date.',
  DEPRECATED: 'This service is being replaced. Check the replacement or the fallback below.',
  RETIRED: 'This service has been retired.',
  UNKNOWN: 'No health information yet. Use the fallback below.',
  NOT_ACTIVE: 'This service is not yet approved for use.',
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v) && Number.isFinite(Date.parse(v));

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObj(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value === undefined ? null : value);
}

const clone = (v) => JSON.parse(JSON.stringify(v));

function safeText(v, min, max) {
  if (typeof v !== 'string') return false;
  const t = v.trim();
  return t.length >= min && t.length <= max && !/[\p{Cc}\p{Cf}<>`]/u.test(t) && !PII_RE.test(t) && !SECRET_BLOB_RE.test(t);
}

/** Returns the host if the URL is a public https URL, else null. */
export function publicHttpsHost(url) {
  if (typeof url !== 'string' || url.length > 200) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.port) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^\d+(\.\d+){3}$/.test(h) || h.includes(':') || /\.(local|internal|localhost|lan|corp)$/.test(h) || h === 'localhost') return null;
  return h;
}

export const isOfficialHost = (h) => typeof h === 'string' && /(^|\.)(gov|nic)\.in$/.test(h);

function validateFields(list, label, issues) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 100) { issues.push(`${label} must be a list of 1-100 fields`); return; }
  const seen = new Set();
  for (const f of list) {
    if (!isObj(f) || !FIELD_NAME_RE.test(f.name || '') || !FIELD_TYPES.includes(f.type) || typeof f.required !== 'boolean' || Object.keys(f).some((k) => !['name', 'type', 'required'].includes(k))) { issues.push(`${label} entry invalid`); continue; }
    if (SECRETISH_RE.test(f.name)) issues.push(`${label}.${f.name} looks like a credential field`);
    if (seen.has(f.name)) issues.push(`${label}.${f.name} duplicated`);
    seen.add(f.name);
  }
}

/** Validates a full record. Returns a list of issues (empty when valid). */
export function validateRecord(rec, nowMs) {
  const issues = [];
  if (!isObj(rec)) return ['record must be an object'];
  for (const k of Object.keys(rec)) if (!RECORD_KEYS.includes(k)) issues.push(`unknown field ${k}`);
  if (!ID_RE.test(rec.id || '')) issues.push('id must be a lowercase slug of 3-48 characters');
  if (!safeText(rec.name, 3, 80)) issues.push('name invalid');
  if (!safeText(rec.department, 3, 80)) issues.push('department invalid');
  if (!safeText(rec.ownerTeam, 2, 60)) issues.push('ownerTeam must be a team name (no personal contact details)');
  if (!safeText(rec.escalationRole, 2, 60)) issues.push('escalationRole must be a role label (no personal contact details)');
  const host = publicHttpsHost(rec.baseUrl);
  if (!host) issues.push('baseUrl must be a public https URL without credentials, port, query or fragment');
  if (rec.healthCheckPath !== undefined && !/^\/[A-Za-z0-9/_.-]{0,80}$/.test(rec.healthCheckPath)) issues.push('healthCheckPath must be a plain path');
  if (!MODES.includes(rec.mode)) issues.push('mode invalid');
  if (!AUTH_TYPES.includes(rec.authType)) issues.push('authType invalid');
  if (!DATA_CLASSES.includes(rec.dataClass)) issues.push('dataClass invalid');
  if (!Array.isArray(rec.authScopes) || rec.authScopes.length > 20 || !rec.authScopes.every((s) => SCOPE_RE.test(s))) issues.push('authScopes must be explicit resource:action names (no wildcards)');
  else if (rec.authType === 'NONE' && rec.authScopes.length > 0) issues.push('authType NONE cannot declare scopes');
  else if (rec.authType !== 'NONE' && rec.authScopes.length === 0) issues.push('authenticated integrations must declare at least one scope');
  if (rec.authType === 'NONE' && rec.dataClass !== 'PUBLIC') issues.push('only PUBLIC data may use authType NONE');
  if (rec.dataClass === 'SENSITIVE' && !['OAUTH2', 'MTLS'].includes(rec.authType)) issues.push('SENSITIVE data requires OAUTH2 or MTLS');
  if (rec.mode === 'READ_ONLY' && Array.isArray(rec.authScopes) && rec.authScopes.some((s) => /:(write|admin|delete)/.test(s))) issues.push('READ_ONLY integration declares a write scope');
  if (!isObj(rec.contract) || !SEMVER_RE.test(rec.contract.version || '') || Object.keys(rec.contract).some((k) => !['version', 'requestFields', 'responseFields'].includes(k))) issues.push('contract needs version x.y.z, requestFields and responseFields');
  else {
    validateFields(rec.contract.requestFields, 'contract.requestFields', issues);
    validateFields(rec.contract.responseFields, 'contract.responseFields', issues);
  }
  if (typeof rec.slaTargetPct !== 'number' || rec.slaTargetPct < 50 || rec.slaTargetPct > 100) issues.push('slaTargetPct must be 50-100');
  if (!Number.isInteger(rec.latencyBudgetMs) || rec.latencyBudgetMs < 50 || rec.latencyBudgetMs > 60000) issues.push('latencyBudgetMs must be 50-60000');
  if (!isObj(rec.source) || Object.keys(rec.source).some((k) => !['officialUrl', 'retrievedAt', 'confidence'].includes(k))) issues.push('source needs officialUrl, retrievedAt, confidence');
  else {
    if (!isOfficialHost(publicHttpsHost(rec.source.officialUrl))) issues.push('source.officialUrl must be an https .gov.in or .nic.in URL');
    if (!isIso(rec.source.retrievedAt)) issues.push('source.retrievedAt must be an ISO date');
    if (!SOURCE_CONFIDENCE.includes(rec.source.confidence)) issues.push('source.confidence invalid');
  }
  if (!isIso(rec.lastVerifiedAt)) issues.push('lastVerifiedAt must be an ISO date');
  else if (Date.parse(rec.lastVerifiedAt) > nowMs + DEFAULT_CONFIG.clockSkewMs) issues.push('lastVerifiedAt is in the future');
  if (rec.fallback !== null && rec.fallback !== undefined) {
    const f = rec.fallback;
    if (!isObj(f) || !FALLBACK_KINDS.includes(f.kind) || !safeText(f.text, 5, 160) || Object.keys(f).some((k) => !['kind', 'text', 'alternateId'].includes(k))) issues.push('fallback needs kind and text');
    else if (f.kind === 'ALTERNATE_API' && !ID_RE.test(f.alternateId || '')) issues.push('ALTERNATE_API fallback needs alternateId');
  }
  if (rec.deprecation !== null && rec.deprecation !== undefined) {
    const d = rec.deprecation;
    if (!isObj(d) || !isIso(d.announcedAt) || !isIso(d.sunsetAt) || Object.keys(d).some((k) => !['announcedAt', 'sunsetAt', 'replacementId', 'reason'].includes(k))) issues.push('deprecation needs announcedAt and sunsetAt');
    else {
      if (Date.parse(d.sunsetAt) <= Date.parse(d.announcedAt)) issues.push('sunsetAt must be after announcedAt');
      if (d.replacementId !== undefined && d.replacementId !== null && !ID_RE.test(d.replacementId)) issues.push('replacementId invalid');
      if (d.reason !== undefined && !safeText(d.reason, 3, 160)) issues.push('deprecation.reason invalid');
    }
  }
  return issues;
}

function diffFields(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].filter((k) => canonical(a?.[k]) !== canonical(b?.[k])).sort();
}

export function validateResponseSample(responseFields, sample) {
  const issues = [];
  if (!isObj(sample)) return [{ field: '(root)', problem: 'response is not an object' }];
  const typeOf = (v) => {
    if (Array.isArray(v)) return 'array';
    if (v === null) return 'null';
    if (typeof v === 'string' && isIso(v)) return 'date';
    return typeof v;
  };
  for (const f of responseFields) {
    if (!(f.name in sample) || sample[f.name] === undefined) { if (f.required) issues.push({ field: f.name, problem: 'missing' }); continue; }
    const t = typeOf(sample[f.name]);
    const ok = t === f.type || (f.type === 'date' && t === 'string' && isIso(sample[f.name])) || (f.type === 'string' && t === 'date');
    if (!ok) issues.push({ field: f.name, problem: `expected ${f.type}, got ${t}` });
  }
  const known = new Set(responseFields.map((f) => f.name));
  for (const k of Object.keys(sample)) if (!known.has(k)) issues.push({ field: k, problem: 'unexpected field' });
  return issues;
}

/**
 * @param {object} options
 * @param {Function} [options.now] clock in ms
 * @param {Function} [options.sleep] async sleep(ms) between probe retries
 * @param {object} [options.config] overrides of DEFAULT_CONFIG
 */
export function createApiContractRegistry(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  for (const [k, v] of Object.entries(DEFAULT_CONFIG)) {
    if (!Number.isInteger(config[k]) || config[k] <= 0) throw new Error(`config.${k} must be a positive integer (default ${v})`);
  }
  const now = options.now || (() => Date.now());
  const sleep = options.sleep || (async () => {});

  const records = new Map();
  const proposals = new Map();
  const auditLog = [];
  const counters = new Map();
  const writeLog = new Map();
  const probeLog = new Map();
  let proposalSeq = 0;
  let auditSeq = 0;

  const bump = (n) => counters.set(n, (counters.get(n) || 0) + 1);
  const iso = (ms) => new Date(ms).toISOString();

  function audit(type, actor, subject, outcome, detail = {}) {
    const safe = {};
    for (const [k, v] of Object.entries(detail)) if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 60)) safe[k] = v;
    const prev = auditLog.length ? auditLog[auditLog.length - 1].hash : 'GENESIS';
    auditSeq += 1;
    const e = { seq: auditSeq, at: now(), type, actor: actor && typeof actor.id === 'string' ? actor.id.slice(0, 40) : null, role: actor?.role || null, subject: subject || null, outcome, detail: safe, prevHash: prev };
    e.hash = sha256Hex(canonical([e.seq, e.at, e.type, e.actor, e.role, e.subject, e.outcome, e.detail, e.prevHash]));
    auditLog.push(e);
    bump(`audit.${type}`);
  }

  function verifyAuditChain() {
    let prev = null;
    for (const e of auditLog) {
      if (prev === null) prev = e.prevHash;
      const expect = sha256Hex(canonical([e.seq, e.at, e.type, e.actor, e.role, e.subject, e.outcome, e.detail, e.prevHash]));
      if (e.prevHash !== prev || e.hash !== expect) return { valid: false, brokenAt: e.seq };
      prev = e.hash;
    }
    return { valid: true, brokenAt: null, length: auditLog.length };
  }

  const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

  function rate(map, key, limit, windowMs) {
    const t = now();
    const arr = (map.get(key) || []).filter((x) => x > t - windowMs);
    if (arr.length >= limit) { map.set(key, arr); return false; }
    arr.push(t);
    map.set(key, arr);
    return true;
  }

  /** Common guard: role check, actor id check and per-actor write limit. */
  function guard(actor, roles, action, { write = true } = {}) {
    if (!actor || typeof actor.id !== 'string' || actor.id.length === 0 || actor.id.length > 60 || !roles.includes(actor.role)) {
      audit('DENIED', actor, null, 'FORBIDDEN', { action });
      bump('denied');
      return fail('FORBIDDEN');
    }
    if (write && !rate(writeLog, actor.id, config.writesPerHour, HOUR)) {
      audit('DENIED', actor, null, 'RATE_LIMITED', { action });
      bump('ratelimit.writes');
      return fail('RATE_LIMITED');
    }
    return null;
  }

  function addVersion(rec, actor, changeType, changed) {
    const snapshot = clone(rec.data);
    const prev = rec.versions.length ? rec.versions[rec.versions.length - 1].hash : 'GENESIS';
    const v = { version: rec.versions.length ? rec.versions[rec.versions.length - 1].version + 1 : 1, at: now(), by: actor.id, changeType, changedFields: changed, state: rec.state, snapshot, prevHash: prev };
    v.hash = sha256Hex(canonical([v.version, v.at, v.by, v.changeType, v.changedFields, v.state, v.snapshot, v.prevHash]));
    rec.versions.push(v);
    while (rec.versions.length > config.maxVersions) rec.versions.shift();
    rec.version = v.version;
    return v;
  }

  /* ------------------------------------------------------------ writes */
  function register(actor, data) {
    const denied = guard(actor, ['editor'], 'register');
    if (denied) return denied;
    const issues = validateRecord(data, now());
    if (isObj(data) && data.deprecation) issues.push('deprecation can only be set through deprecate()');
    if (issues.length) { audit('REGISTER', actor, data?.id, 'INVALID', { issues: issues.length }); return fail('INVALID', { issues }); }
    if (records.has(data.id)) return fail('ALREADY_EXISTS');
    if (records.size >= config.maxIntegrations) return fail('REGISTRY_FULL');
    const rec = { data: { ...clone(data), healthCheckPath: data.healthCheckPath || '/health', fallback: data.fallback || null, deprecation: data.deprecation || null }, state: LIFECYCLE.DRAFT, version: 0, versions: [], editedBy: actor.id, submittedBy: null, probes: [], lastContractCheck: null };
    records.set(data.id, rec);
    addVersion(rec, actor, 'REGISTERED', Object.keys(rec.data));
    audit('REGISTER', actor, data.id, 'OK');
    return { ok: true, id: data.id, version: rec.version, state: rec.state };
  }

  function updateDraft(actor, id, patch) {
    const denied = guard(actor, ['editor'], 'updateDraft');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.DRAFT) return fail('NOT_DRAFT');
    return applyPatch(actor, rec, patch, 'DRAFT_EDIT');
  }

  function applyPatch(actor, rec, patch, changeType) {
    if (!isObj(patch) || Object.keys(patch).length === 0) return fail('INVALID', { issues: ['patch must be a non-empty object'] });
    if ('id' in patch || 'deprecation' in patch) return fail('INVALID', { issues: ['id and deprecation cannot be changed this way'] });
    const next = { ...rec.data, ...clone(patch) };
    const issues = validateRecord(next, now());
    if (issues.length) return fail('INVALID', { issues });
    const changed = diffFields(rec.data, next);
    if (changed.length === 0) return fail('NO_CHANGE');
    rec.data = next;
    rec.editedBy = actor.id;
    if (rec.state === LIFECYCLE.IN_REVIEW) rec.state = LIFECYCLE.DRAFT;
    const v = addVersion(rec, actor, changeType, changed);
    audit(changeType, actor, rec.data.id, 'OK', { version: v.version, fields: changed.join(',').slice(0, 55) });
    return { ok: true, id: rec.data.id, version: v.version, changedFields: changed };
  }

  function submitForReview(actor, id) {
    const denied = guard(actor, ['editor'], 'submit');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.DRAFT) return fail('BAD_STATE');
    rec.state = LIFECYCLE.IN_REVIEW;
    rec.submittedBy = actor.id;
    addVersion(rec, actor, 'SUBMITTED', []);
    audit('SUBMIT_REVIEW', actor, id, 'OK');
    return { ok: true, state: rec.state };
  }

  function approve(actor, id) {
    const denied = guard(actor, ['approver'], 'approve');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.IN_REVIEW) return fail('BAD_STATE');
    if (actor.id === rec.submittedBy || actor.id === rec.editedBy) return fail('FOUR_EYES_REQUIRED');
    if (rec.data.source.confidence !== 'VERIFIED') return fail('SOURCE_NOT_VERIFIED');
    const age = now() - Date.parse(rec.data.lastVerifiedAt);
    if (age > config.staleVerificationDays * DAY) return fail('VERIFICATION_STALE');
    rec.state = LIFECYCLE.ACTIVE;
    addVersion(rec, actor, 'APPROVED', []);
    audit('APPROVE', actor, id, 'OK');
    return { ok: true, state: rec.state };
  }

  function rejectReview(actor, id, reason) {
    const denied = guard(actor, ['approver'], 'reject');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.IN_REVIEW) return fail('BAD_STATE');
    if (!safeText(reason, 3, 160)) return fail('REASON_REQUIRED');
    rec.state = LIFECYCLE.DRAFT;
    addVersion(rec, actor, 'REJECTED', []);
    audit('REJECT_REVIEW', actor, id, 'OK');
    return { ok: true, state: rec.state };
  }

  function proposeChange(actor, id, patch, reason) {
    const denied = guard(actor, ['editor'], 'propose');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state === LIFECYCLE.RETIRED) return fail('BAD_STATE');
    if (!safeText(reason, 3, 160)) return fail('REASON_REQUIRED');
    if (!isObj(patch) || 'id' in patch || 'deprecation' in patch) return fail('INVALID', { issues: ['patch must be an object without id or deprecation'] });
    const issues = validateRecord({ ...rec.data, ...clone(patch) }, now());
    if (issues.length) return fail('INVALID', { issues });
    if (diffFields(rec.data, { ...rec.data, ...patch }).length === 0) return fail('NO_CHANGE');
    proposalSeq += 1;
    const pid = `P-${String(proposalSeq).padStart(5, '0')}`;
    proposals.set(pid, { id: pid, integrationId: id, patch: clone(patch), reason: reason.trim(), proposedBy: actor.id, proposedAt: now(), baseVersion: rec.version, status: 'OPEN' });
    audit('PROPOSE', actor, id, 'OK', { proposal: pid });
    return { ok: true, proposalId: pid };
  }

  function reviewChange(actor, proposalId, { decision, note } = {}) {
    const denied = guard(actor, ['approver'], 'reviewChange');
    if (denied) return denied;
    const p = proposals.get(proposalId);
    if (!p) return fail('NOT_FOUND');
    if (p.status !== 'OPEN') return fail('ALREADY_DECIDED');
    if (p.proposedBy === actor.id) return fail('FOUR_EYES_REQUIRED');
    if (decision !== 'ACCEPT' && decision !== 'REJECT') return fail('BAD_DECISION');
    if (!safeText(note, 3, 160)) return fail('REASON_REQUIRED');
    const rec = records.get(p.integrationId);
    p.status = decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
    p.decidedBy = actor.id;
    p.decidedAt = now();
    p.note = note.trim();
    if (decision === 'REJECT') { audit('REVIEW_CHANGE', actor, p.integrationId, 'REJECTED', { proposal: proposalId }); return { ok: true, status: p.status }; }
    if (rec.version !== p.baseVersion) { p.status = 'STALE'; audit('REVIEW_CHANGE', actor, p.integrationId, 'STALE', { proposal: proposalId }); return fail('PROPOSAL_STALE'); }
    const res = applyPatch({ id: p.proposedBy, role: 'editor' }, rec, p.patch, 'CHANGE_ACCEPTED');
    if (!res.ok) { p.status = 'INVALID'; return res; }
    rec.versions[rec.versions.length - 1].approvedBy = actor.id;
    audit('REVIEW_CHANGE', actor, p.integrationId, 'ACCEPTED', { proposal: proposalId, version: res.version });
    return { ok: true, status: p.status, version: res.version };
  }

  function deprecate(actor, id, { sunsetAt, replacementId = null, reason } = {}) {
    const denied = guard(actor, ['approver'], 'deprecate');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.ACTIVE) return fail('BAD_STATE');
    const dep = { announcedAt: iso(now()), sunsetAt, replacementId, reason };
    if (reason === undefined) delete dep.reason;
    const issues = validateRecord({ ...rec.data, deprecation: dep }, now());
    if (issues.length) return fail('INVALID', { issues });
    if (!replacementId && !rec.data.fallback) return fail('REPLACEMENT_OR_FALLBACK_REQUIRED');
    if (replacementId && !records.has(replacementId)) return fail('REPLACEMENT_NOT_FOUND');
    rec.data.deprecation = dep;
    rec.state = LIFECYCLE.DEPRECATED;
    const v = addVersion(rec, actor, 'DEPRECATED', ['deprecation']);
    audit('DEPRECATE', actor, id, 'OK', { version: v.version });
    return { ok: true, state: rec.state };
  }

  function retire(actor, id) {
    const denied = guard(actor, ['approver'], 'retire');
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (rec.state !== LIFECYCLE.DEPRECATED) return fail('BAD_STATE');
    if (Date.parse(rec.data.deprecation.sunsetAt) > now()) return fail('BEFORE_SUNSET');
    rec.state = LIFECYCLE.RETIRED;
    addVersion(rec, actor, 'RETIRED', []);
    audit('RETIRE', actor, id, 'OK');
    return { ok: true, state: rec.state };
  }

  /* ------------------------------------------------------- telemetry */
  function recordProbe(actor, id, probe) {
    const denied = guard(actor, ['monitor'], 'probe', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (!rate(probeLog, id, config.probesPerMinute, 60000)) { bump('ratelimit.probes'); return fail('RATE_LIMITED'); }
    if (!isObj(probe) || typeof probe.probeId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(probe.probeId) || typeof probe.ok !== 'boolean') return fail('INVALID');
    const at = typeof probe.at === 'number' ? probe.at : Date.parse(probe.at);
    if (!Number.isFinite(at) || at > now() + config.clockSkewMs || at < now() - config.probeRetentionMs) return fail('INVALID_TIME');
    const latency = probe.latencyMs === undefined ? null : probe.latencyMs;
    if (latency !== null && (!Number.isFinite(latency) || latency < 0 || latency > 600000)) return fail('INVALID');
    if (rec.probes.some((p) => p.probeId === probe.probeId)) { bump('probe.duplicate'); return { ok: true, duplicate: true }; }
    rec.probes.push({ probeId: probe.probeId, at, ok: probe.ok, latencyMs: latency, statusCode: Number.isInteger(probe.statusCode) ? probe.statusCode : null });
    rec.probes.sort((a, b) => a.at - b.at || (a.probeId < b.probeId ? -1 : 1));
    while (rec.probes.length > config.maxProbes) rec.probes.shift();
    bump(probe.ok ? 'probe.ok' : 'probe.failed');
    return { ok: true, duplicate: false };
  }

  /** Runs an injected probe function with bounded retries and records ONE result. */
  async function runProbe(actor, id, probeFn) {
    const denied = guard(actor, ['monitor'], 'runProbe', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    if (typeof probeFn !== 'function') return fail('INVALID');
    let last = { ok: false, statusCode: null, latencyMs: null };
    for (let attempt = 1; attempt <= config.probeAttempts; attempt += 1) {
      try {
        const r = await probeFn({ id, url: `${rec.data.baseUrl.replace(/\/$/, '')}${rec.data.healthCheckPath}`, attempt });
        last = { ok: Boolean(r && r.ok), statusCode: r?.statusCode ?? null, latencyMs: Number.isFinite(r?.latencyMs) ? r.latencyMs : null };
      } catch {
        last = { ok: false, statusCode: null, latencyMs: null };
      }
      if (last.ok) break;
      if (attempt < config.probeAttempts) await sleep(Math.min(2000, 200 * 2 ** (attempt - 1)));
    }
    const t = now();
    return recordProbe(actor, id, { probeId: `${id}-${Math.floor(t / 1000)}`, at: t, ...last });
  }

  function checkContract(actor, id, sample) {
    const denied = guard(actor, ['monitor'], 'contractCheck', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    const issues = validateResponseSample(rec.data.contract.responseFields, sample);
    const breaking = issues.filter((i) => i.problem !== 'unexpected field');
    rec.lastContractCheck = { at: now(), conforms: breaking.length === 0, breaking: breaking.length, additive: issues.length - breaking.length, contractVersion: rec.data.contract.version };
    audit('CONTRACT_CHECK', actor, id, breaking.length ? 'DRIFT' : 'OK', { breaking: breaking.length, additive: rec.lastContractCheck.additive });
    return { ok: true, conforms: breaking.length === 0, issues };
  }

  /* ----------------------------------------------------------- health */
  function windowStats(rec, windowMs) {
    const t = now();
    const inWin = rec.probes.filter((p) => p.at > t - windowMs && p.at <= t + config.clockSkewMs);
    const okCount = inWin.filter((p) => p.ok).length;
    return { samples: inWin.length, uptimePct: inWin.length ? Number(((okCount / inWin.length) * 100).toFixed(2)) : null };
  }

  function p95(rec) {
    const t = now();
    const l = rec.probes.filter((p) => p.ok && p.latencyMs !== null && p.at > t - DAY).map((p) => p.latencyMs).sort((a, b) => a - b);
    return l.length ? l[Math.ceil(0.95 * l.length) - 1] : null;
  }

  function evaluate(id) {
    const rec = records.get(id);
    if (!rec) return null;
    const d = rec.data;
    const t = now();
    const findings = [];
    const add = (code, severity, message) => findings.push({ code, severity, message });
    const w24 = windowStats(rec, DAY);
    const w7 = windowStats(rec, 7 * DAY);
    const w30 = windowStats(rec, 30 * DAY);
    const latest = rec.probes.filter((p) => p.at <= t + config.clockSkewMs);
    let consecutive = 0;
    for (let i = latest.length - 1; i >= 0 && !latest[i].ok; i -= 1) consecutive += 1;
    const lastProbeAt = latest.length ? latest[latest.length - 1].at : null;
    const latency = p95(rec);
    const live = rec.state === LIFECYCLE.ACTIVE || rec.state === LIFECYCLE.DEPRECATED;

    if (live) {
      if (consecutive >= config.downAfterConsecutiveFailures) add('CONSECUTIVE_FAILURES', SEVERITY.CRITICAL, `Last ${consecutive} probes failed.`);
      if (lastProbeAt === null) add('NO_TELEMETRY', SEVERITY.HIGH, 'No probe has ever been recorded.');
      else if (t - lastProbeAt > config.noTelemetryAfterMs) add('TELEMETRY_STALE', SEVERITY.HIGH, 'No probe in the last 24 hours.');
      if (w24.samples >= config.minSamples24h && w24.uptimePct < d.slaTargetPct) add('UPTIME_24H_BELOW_TARGET', SEVERITY.MEDIUM, `24h uptime ${w24.uptimePct}% is below the ${d.slaTargetPct}% target.`);
      if (w30.samples >= config.minSamples30d && w30.uptimePct < d.slaTargetPct) add('UPTIME_30D_BELOW_TARGET', SEVERITY.MEDIUM, `30d uptime ${w30.uptimePct}% is below the ${d.slaTargetPct}% target.`);
      if (latency !== null && latency > d.latencyBudgetMs) add('LATENCY_OVER_BUDGET', SEVERITY.MEDIUM, `p95 latency ${latency} ms is over the ${d.latencyBudgetMs} ms budget.`);
      if (rec.lastContractCheck && !rec.lastContractCheck.conforms) add('CONTRACT_DRIFT', SEVERITY.HIGH, `Last contract check found ${rec.lastContractCheck.breaking} breaking difference(s).`);
      const ageDays = (t - Date.parse(d.lastVerifiedAt)) / DAY;
      if (ageDays > config.staleVerificationDays) add('VERIFICATION_STALE', SEVERITY.HIGH, `Not re-verified for ${Math.floor(ageDays)} days.`);
      if (d.source.confidence !== 'VERIFIED') add('SOURCE_NOT_VERIFIED', SEVERITY.HIGH, 'Source is not marked VERIFIED.');
      if (d.fallback && d.fallback.kind === 'ALTERNATE_API' && !records.has(d.fallback.alternateId)) add('FALLBACK_TARGET_MISSING', SEVERITY.MEDIUM, 'Alternate API is not registered.');
    }
    if (d.deprecation && rec.state !== LIFECYCLE.RETIRED) {
      const sunset = Date.parse(d.deprecation.sunsetAt);
      const noticeDays = (sunset - Date.parse(d.deprecation.announcedAt)) / DAY;
      const daysLeft = (sunset - t) / DAY;
      if (noticeDays < config.minSunsetNoticeDays) add('SUNSET_NOTICE_SHORT', SEVERITY.MEDIUM, `Only ${Math.floor(noticeDays)} days notice, policy minimum is ${config.minSunsetNoticeDays}.`);
      if (daysLeft < 0) add('SUNSET_PASSED', SEVERITY.CRITICAL, 'Sunset date has passed and the integration is not retired.');
      else if (daysLeft <= config.sunsetWarnDays) add('SUNSET_SOON', SEVERITY.HIGH, `Sunset in ${Math.ceil(daysLeft)} days.`);
      else if (daysLeft <= config.minSunsetNoticeDays) add('SUNSET_APPROACHING', SEVERITY.MEDIUM, `Sunset in ${Math.ceil(daysLeft)} days.`);
      const rep = d.deprecation.replacementId;
      if (rep && !records.has(rep)) add('REPLACEMENT_NOT_FOUND', SEVERITY.HIGH, 'Replacement integration is not registered.');
      else if (rep && records.get(rep).state !== LIFECYCLE.ACTIVE) add('REPLACEMENT_NOT_ACTIVE', SEVERITY.HIGH, 'Replacement integration is not ACTIVE yet.');
    }

    let state;
    if (rec.state === LIFECYCLE.RETIRED) state = HEALTH.RETIRED;
    else if (!live) state = HEALTH.NOT_ACTIVE;
    else if (rec.state === LIFECYCLE.DEPRECATED) state = HEALTH.DEPRECATED;
    else if (consecutive >= config.downAfterConsecutiveFailures) state = HEALTH.DOWN;
    else if (lastProbeAt === null) state = HEALTH.UNKNOWN;
    else if (findings.some((f) => ['TELEMETRY_STALE', 'VERIFICATION_STALE', 'SOURCE_NOT_VERIFIED'].includes(f.code))) state = HEALTH.STALE;
    else if (findings.some((f) => ['UPTIME_24H_BELOW_TARGET', 'LATENCY_OVER_BUDGET', 'CONTRACT_DRIFT'].includes(f.code)) || (latest.length && !latest[latest.length - 1].ok)) state = HEALTH.DEGRADED;
    else state = HEALTH.HEALTHY;

    const degradedLike = [HEALTH.DOWN, HEALTH.STALE, HEALTH.DEGRADED, HEALTH.DEPRECATED, HEALTH.UNKNOWN].includes(state);
    if (live && degradedLike && !d.fallback) add('FALLBACK_MISSING', SEVERITY.HIGH, 'No fallback path is registered for a degraded integration.');

    findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (a.code < b.code ? -1 : 1));
    return {
      id, state, lifecycle: rec.state, version: rec.version, evaluatedAt: t, advisory: true, findings,
      metrics: { uptime24h: w24, uptime7d: w7, uptime30d: w30, p95LatencyMs: latency, consecutiveFailures: consecutive, lastProbeAt },
      fallback: d.fallback ? { ...d.fallback } : null,
    };
  }

  function citizenView(id) {
    const e = evaluate(id);
    if (!e) return fail('NOT_FOUND');
    const rec = records.get(id);
    const d = rec.data;
    if (rec.state === LIFECYCLE.DRAFT || rec.state === LIFECYCLE.IN_REVIEW) return fail('NOT_FOUND');
    return {
      ok: true, id, name: d.name, department: d.department, state: e.state, message: MESSAGES[e.state], asOf: iso(e.evaluatedAt),
      lastVerifiedAt: d.lastVerifiedAt, fallback: d.fallback ? { kind: d.fallback.kind, text: d.fallback.text } : null,
      replacement: d.deprecation?.replacementId || null, sunsetAt: d.deprecation?.sunsetAt || null,
    };
  }

  function report() {
    const items = [...records.keys()].sort().map((id) => evaluate(id));
    const byState = {};
    for (const e of items) byState[e.state] = (byState[e.state] || 0) + 1;
    const attention = items.filter((e) => e.findings.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH')).map((e) => ({ id: e.id, state: e.state, worst: e.findings[0].severity, codes: e.findings.map((f) => f.code) }));
    return { schema: SCHEMA_VERSION, generatedAt: now(), total: items.length, byState, attention };
  }

  /* ----------------------------------------------------------- reads */
  function get(actor, id) {
    const denied = guard(actor, ROLES, 'get', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    return { ok: true, record: clone(rec.data), lifecycle: rec.state, version: rec.version, lastContractCheck: rec.lastContractCheck ? { ...rec.lastContractCheck } : null };
  }

  function list(actor, { lifecycle, department } = {}) {
    const denied = guard(actor, ROLES, 'list', { write: false });
    if (denied) return denied;
    const items = [...records.entries()].filter(([, r]) => (!lifecycle || r.state === lifecycle) && (!department || r.data.department === department)).map(([id, r]) => ({ id, name: r.data.name, department: r.data.department, lifecycle: r.state, version: r.version })).sort((a, b) => (a.id < b.id ? -1 : 1));
    return { ok: true, items };
  }

  function history(actor, id) {
    const denied = guard(actor, ROLES, 'history', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    return { ok: true, versions: rec.versions.map((v) => ({ version: v.version, at: v.at, by: v.by, approvedBy: v.approvedBy || null, changeType: v.changeType, changedFields: [...v.changedFields], state: v.state, hash: v.hash })) };
  }

  function diff(actor, id, fromVersion, toVersion) {
    const denied = guard(actor, ROLES, 'diff', { write: false });
    if (denied) return denied;
    const rec = records.get(id);
    if (!rec) return fail('NOT_FOUND');
    const a = rec.versions.find((v) => v.version === fromVersion);
    const b = rec.versions.find((v) => v.version === toVersion);
    if (!a || !b) return fail('VERSION_NOT_FOUND');
    return { ok: true, changedFields: diffFields(a.snapshot, b.snapshot) };
  }

  function listProposals(actor, { status } = {}) {
    const denied = guard(actor, ['editor', 'approver', 'viewer'], 'listProposals', { write: false });
    if (denied) return denied;
    return { ok: true, items: [...proposals.values()].filter((p) => !status || p.status === status).map((p) => ({ id: p.id, integrationId: p.integrationId, status: p.status, reason: p.reason, proposedBy: p.proposedBy, fields: Object.keys(p.patch).sort() })) };
  }

  function exportAudit(actor) {
    const denied = guard(actor, ['approver', 'viewer'], 'exportAudit', { write: false });
    if (denied) return denied;
    return { ok: true, entries: auditLog.map((e) => ({ ...e, detail: { ...e.detail } })), chain: verifyAuditChain() };
  }

  /* -------------------------------------------------------- retention */
  function purgeExpired() {
    const t = now();
    let removed = 0;
    for (const rec of records.values()) {
      const before = rec.probes.length;
      rec.probes = rec.probes.filter((p) => p.at > t - config.probeRetentionMs);
      removed += before - rec.probes.length;
    }
    for (const [id, p] of proposals) if (p.status !== 'OPEN' && t - p.decidedAt > config.decidedProposalRetentionMs) { proposals.delete(id); removed += 1; }
    for (const [k, v] of writeLog) if (!v.some((x) => x > t - HOUR)) writeLog.delete(k);
    for (const [k, v] of probeLog) if (!v.some((x) => x > t - 60000)) probeLog.delete(k);
    audit('PURGE', null, null, 'OK', { removed });
    return { removed };
  }

  const getMetrics = () => ({
    schema: SCHEMA_VERSION,
    counters: Object.fromEntries([...counters].sort()),
    gauges: { integrations: records.size, openProposals: [...proposals.values()].filter((p) => p.status === 'OPEN').length, auditEntries: auditLog.length, probes: [...records.values()].reduce((n, r) => n + r.probes.length, 0) },
  });

  return { register, updateDraft, submitForReview, approve, rejectReview, proposeChange, reviewChange, deprecate, retire, recordProbe, runProbe, checkContract, evaluate, citizenView, report, get, list, history, diff, listProposals, exportAudit, verifyAuditChain, purgeExpired, getMetrics, version: SERVICE_VERSION, schema: SCHEMA_VERSION };
}
