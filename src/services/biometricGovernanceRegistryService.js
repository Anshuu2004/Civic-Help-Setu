/**
 * Biometric data governance and consent registry (#2764).
 *
 * A pure, dependency-free core with an injectable clock. It is a default-deny policy
 * layer: a biometric use is refused unless an approved proposal, a matching consent
 * version, a purpose match and a live review chain all exist. It never holds biometric
 * data: only governance records (proposals, reviews, consent receipts, deletion and
 * grievance records) and a hash-chained audit.
 *
 * What it covers:
 *  - proposals with a fixed design contract (purpose, modality, storage form, retention,
 *    deletion method, consent version, non-biometric alternative, grievance channel);
 *  - hard prohibitions that no role can override: public biometric search, a central raw
 *    biometric repository, on-chain personal data, and automated denial or penalty;
 *  - a three-part review (vendor, privacy, security) by distinct people, then a final
 *    approval by a fourth person, valid for a limited time;
 *  - consent receipts tied to a consent version, with withdrawal and a deletion deadline;
 *  - use authorisation that fails closed (degraded vendor, kill switch, expired approval,
 *    consent mismatch) and points to a manual fallback instead of denying a service;
 *  - match outcomes that are advisory only: a no-match or error always goes to a human;
 *  - retention sweeps, idempotent deletion records with an evidence reference;
 *  - grievances with a second-person appeal;
 *  - an operator kill switch that is itself audited.
 *
 * No storage, network or UI. Nothing here is a real vendor, law or statistic; the
 * purpose list and day limits are operator settings with stated defaults, to be set by
 * the owning department and its legal reviewer. Subjects are opaque references.
 */

import { canonicalJson, sha256Hex, hashAuditEvent, verifyAuditChain } from './serviceReferralGraphService.js';

export { verifyAuditChain };

export const SCHEMA_VERSION = 1;

export const MODALITIES = Object.freeze(['face', 'fingerprint', 'iris', 'voice']);
export const STORAGE_FORMS = Object.freeze(['on_device_template', 'salted_template_hash']);
export const DELETION_METHODS = Object.freeze(['crypto_erase', 'overwrite', 'vendor_certified_deletion']);
export const REVIEW_KINDS = Object.freeze(['vendor', 'privacy', 'security']);
export const MODES = Object.freeze(['enrol', 'verify']);
export const MATCH_RESULTS = Object.freeze(['match', 'no_match', 'error']);
export const PROPOSAL_STATES = Object.freeze([
  'draft', 'submitted', 'approved', 'rejected', 'suspended', 'retired',
]);

/** Design flags that are refused for every proposal and cannot be overridden by any role. */
export const PROHIBITED_FLAGS = Object.freeze({
  publicSearch: 'public_biometric_search',
  centralRawRepository: 'central_raw_biometric_repository',
  onChain: 'on_chain_personal_data',
  automatedDenial: 'automated_denial_or_penalty',
});

export const DEFAULT_CONFIG = Object.freeze({
  // Operator setting. The owning department sets the real list; these are placeholders.
  allowedPurposes: Object.freeze(['counter_identity_verification', 'duplicate_enrolment_check', 'account_recovery_liveness']),
  maxRetentionDays: 180,
  maxApprovalDays: 365,
  withdrawalDeletionDays: 7,
  grievanceResponseDays: 15,
  appealResponseDays: 30,
  maxRecords: 20000,
});

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const SUBJECT_RE = /^subj_[a-z0-9]{16,64}$/;
const CODE_RE = /^[a-z][a-z0-9_]{1,63}$/;
const CONSENT_VERSION_RE = /^v[0-9]{1,3}(\.[0-9]{1,3}){0,2}$/;
/** Keys that would carry biometric material or identifiers. Their presence anywhere is refused. */
const FORBIDDEN_KEY_RE = /(template|image|photo|fingerprint|minutiae|embedding|iris|faceprint|voiceprint|raw|sample|aadhaar|phone|email|name|address|dob|birth)/i;

const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });

const PERMISSIONS = {
  proposer: ['propose', 'submit'],
  vendor_assessor: ['review_vendor'],
  privacy_officer: ['review_privacy', 'handle_grievance'],
  security_reviewer: ['review_security'],
  approver: ['decide', 'suspend', 'retire', 'resume', 'handle_grievance'],
  operator: ['kill_switch', 'complete_deletion', 'sweep', 'authorize_use', 'record_outcome'],
  auditor: ['export_audit'],
};

export function can(actor, permission) {
  return Boolean(actor && typeof actor.id === 'string' && (PERMISSIONS[actor.role] || []).includes(permission));
}

const clean = (v, max = 200) =>
  typeof v === 'string' ? v.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Look for biometric-looking payload fields or blobs anywhere in an input. Returns the path or null. */
export function findForbiddenPayload(value, path = '', depth = 0) {
  if (depth > 6) return path || 'depth';
  if (typeof value === 'string') {
    if (value.length > 400 || /^[A-Za-z0-9+/=_-]{120,}$/.test(value)) return path || 'blob';
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenPayload(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const k of Object.keys(value)) {
      if (FORBIDDEN_KEY_RE.test(k)) return `${path}.${k}`.replace(/^\./, '');
      const hit = findForbiddenPayload(value[k], `${path}.${k}`.replace(/^\./, ''), depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Validate a proposal design. Pure. Returns { ok, errors[], value }.
 * Errors are stable codes so a form can show a message per field.
 */
export function validateProposal(input, config = DEFAULT_CONFIG) {
  const errors = [];
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  // designFlags uses fixed key names that mention 'raw'; scan everything else.
  const { designFlags: scanless, ...scanned } = src; // eslint-disable-line no-unused-vars
  const hit = findForbiddenPayload(scanned);
  if (hit) return { ok: false, errors: [`forbidden_payload:${hit}`], value: null };

  const flags = src.designFlags && typeof src.designFlags === 'object' ? src.designFlags : {};
  for (const [flag, code] of Object.entries(PROHIBITED_FLAGS)) {
    if (flags[flag] !== false) errors.push(`prohibited_design:${code}`);
  }
  const purpose = clean(src.purpose, 64);
  if (!config.allowedPurposes.includes(purpose)) errors.push('purpose_not_allowed');
  const modality = clean(src.modality, 32);
  if (!MODALITIES.includes(modality)) errors.push('modality_invalid');
  const storageForm = clean(src.storageForm, 40);
  if (!STORAGE_FORMS.includes(storageForm)) errors.push('storage_form_invalid');
  const deletionMethod = clean(src.deletionMethod, 40);
  if (!DELETION_METHODS.includes(deletionMethod)) errors.push('deletion_method_invalid');
  const retentionDays = src.retentionDays;
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > config.maxRetentionDays) {
    errors.push('retention_out_of_range');
  }
  const consentVersion = clean(src.consentVersion, 16);
  if (!CONSENT_VERSION_RE.test(consentVersion)) errors.push('consent_version_invalid');
  const alternativePath = clean(src.alternativePath, 64);
  if (!CODE_RE.test(alternativePath)) errors.push('non_biometric_alternative_required');
  const grievanceChannel = clean(src.grievanceChannel, 64);
  if (!CODE_RE.test(grievanceChannel)) errors.push('grievance_channel_required');
  const manualFallback = clean(src.manualFallback, 64);
  if (!CODE_RE.test(manualFallback)) errors.push('manual_fallback_required');
  if (src.humanReviewOfNonMatch !== true) errors.push('human_review_of_non_match_required');
  const accessRoles = Array.isArray(src.accessRoles) ? [...new Set(src.accessRoles.map((r) => clean(r, 40)))] : [];
  if (!accessRoles.length || accessRoles.length > 5 || accessRoles.some((r) => !CODE_RE.test(r))) {
    errors.push('access_roles_invalid');
  }
  const vendorRef = clean(src.vendorRef, 64);
  if (!CODE_RE.test(vendorRef)) errors.push('vendor_ref_required');
  const title = clean(src.title, 120);
  if (!title) errors.push('title_required');
  if (errors.length) return { ok: false, errors: [...new Set(errors)].sort(), value: null };
  return {
    ok: true,
    errors: [],
    value: {
      title, purpose, modality, storageForm, deletionMethod, retentionDays, consentVersion,
      alternativePath, grievanceChannel, manualFallback, humanReviewOfNonMatch: true,
      accessRoles: accessRoles.sort(), vendorRef,
      designFlags: { publicSearch: false, centralRawRepository: false, onChain: false, automatedDenial: false },
    },
  };
}

/**
 * Create a registry. All state is in memory plain JSON so a later change can persist it.
 * options: { now: () => ms, config: partial config }.
 */
export function createBiometricGovernanceRegistry(options = {}) {
  const now = options.now || (() => Date.now());
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const proposals = new Map();
  const consents = new Map(); // `${proposalId}|${subjectRef}` -> consent
  const deletions = new Map();
  const grievances = new Map();
  const outcomes = []; // counters only
  const audit = [];
  const idem = new Map();
  let counter = 0;
  let killSwitch = null; // { by, at, reason } global

  const iso = (ms) => new Date(ms).toISOString();
  const newId = (p) => {
    counter += 1;
    return `${p}_${sha256Hex(`${p}|${counter}|${now()}`).slice(0, 12)}`;
  };
  const actorRef = (a) => (a?.id ? sha256Hex(`actor|${a.id}`).slice(0, 12) : null);
  const subjectRefHash = (s) => sha256Hex(`subject|${s}`).slice(0, 12);

  function log(type, actor, data = {}) {
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const event = { seq: audit.length + 1, at: iso(now()), type, actor: actor ? actorRef(actor) : null, role: actor?.role || null, data, prevHash };
    event.hash = hashAuditEvent(event, prevHash);
    audit.push(event);
    return event;
  }

  function guard(actor, permission) {
    if (!can(actor, permission)) return fail('forbidden');
    return null;
  }
  function withIdem(scope, key, fn) {
    if (key === undefined || key === null) return fn();
    if (typeof key !== 'string' || !ID_RE.test(key)) return fail('idempotency_key_invalid');
    const k = `${scope}|${key}`;
    if (idem.has(k)) return { ...idem.get(k), replayed: true };
    const r = fn();
    if (r.ok) idem.set(k, r);
    return r;
  }
  const capacity = () => (proposals.size + consents.size + deletions.size + grievances.size >= config.maxRecords ? fail('registry_full') : null);

  const publicProposal = (p) => ({ ...p, reviews: p.reviews.map((r) => ({ ...r })) });

  /* --------------------------------------------------------------- proposals */

  function createProposal(actor, input, idempotencyKey) {
    const denied = guard(actor, 'propose');
    if (denied) return denied;
    return withIdem(`create|${actor.id}`, idempotencyKey, () => {
      const full = capacity();
      if (full) return full;
      const v = validateProposal(input, config);
      if (!v.ok) {
        log('proposal_rejected_by_validation', actor, { errors: v.errors.map((e) => e.split(':')[0]) });
        return fail('invalid_proposal', v.errors);
      }
      const id = newId('bp');
      const p = {
        id, schemaVersion: SCHEMA_VERSION, state: 'draft', proposerRef: actorRef(actor), proposerId: actor.id,
        createdAt: iso(now()), design: v.value, reviews: [], decision: null, approvedUntil: null,
        paused: false,
      };
      proposals.set(id, p);
      log('proposal_created', actor, { proposalId: id, purpose: v.value.purpose, modality: v.value.modality });
      return { ok: true, proposal: publicProposal(p) };
    });
  }

  function submitProposal(actor, proposalId) {
    const denied = guard(actor, 'submit');
    if (denied) return denied;
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    if (p.proposerId !== actor.id) return fail('not_proposer');
    if (p.state !== 'draft') return fail('bad_state', p.state);
    p.state = 'submitted';
    log('proposal_submitted', actor, { proposalId });
    return { ok: true, proposal: publicProposal(p) };
  }

  const REVIEW_PERMISSION = { vendor: 'review_vendor', privacy: 'review_privacy', security: 'review_security' };

  function recordReview(actor, proposalId, review = {}) {
    const kind = review.kind;
    if (!REVIEW_KINDS.includes(kind)) return fail('review_kind_invalid');
    const denied = guard(actor, REVIEW_PERMISSION[kind]);
    if (denied) return denied;
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    if (p.state !== 'submitted') return fail('bad_state', p.state);
    if (p.proposerId === actor.id) return fail('conflict_of_interest');
    if (!['pass', 'fail'].includes(review.outcome)) return fail('outcome_invalid');
    const evidenceRef = clean(review.evidenceRef, 64);
    if (!CODE_RE.test(evidenceRef)) return fail('evidence_ref_required');
    if (p.reviews.some((r) => r.reviewerId === actor.id)) return fail('reviewer_already_used');
    const ageOk = p.reviews.filter((r) => r.kind === kind).length === 0;
    if (!ageOk) {
      // A newer review of the same kind replaces the older one, so a failed review can be redone.
      p.reviews = p.reviews.filter((r) => r.kind !== kind);
    }
    p.reviews.push({ kind, outcome: review.outcome, evidenceRef, reviewerId: actor.id, at: iso(now()) });
    log('proposal_reviewed', actor, { proposalId, kind, outcome: review.outcome });
    return { ok: true, proposal: publicProposal(p) };
  }

  function decide(actor, proposalId, decision = {}) {
    const denied = guard(actor, 'decide');
    if (denied) return denied;
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    if (p.state !== 'submitted') return fail('bad_state', p.state);
    if (p.proposerId === actor.id || p.reviews.some((r) => r.reviewerId === actor.id)) return fail('conflict_of_interest');
    const reason = clean(decision.reason, 200);
    if (!reason) return fail('reason_required');
    if (decision.decision === 'reject') {
      p.state = 'rejected';
      p.decision = { outcome: 'rejected', reason, byRef: actorRef(actor), at: iso(now()) };
      log('proposal_rejected', actor, { proposalId });
      return { ok: true, proposal: publicProposal(p) };
    }
    if (decision.decision !== 'approve') return fail('decision_invalid');
    const missing = REVIEW_KINDS.filter((k) => !p.reviews.some((r) => r.kind === k && r.outcome === 'pass'));
    if (missing.length) return fail('reviews_incomplete', missing);
    const days = decision.validDays === undefined ? config.maxApprovalDays : decision.validDays;
    if (!Number.isInteger(days) || days < 1 || days > config.maxApprovalDays) return fail('validity_out_of_range');
    p.state = 'approved';
    p.approvedUntil = iso(now() + days * DAY_MS);
    p.decision = { outcome: 'approved', reason, byRef: actorRef(actor), at: iso(now()) };
    log('proposal_approved', actor, { proposalId, approvedUntil: p.approvedUntil });
    return { ok: true, proposal: publicProposal(p) };
  }

  function changeState(permission, from, to, eventType) {
    return (actor, proposalId, reason) => {
      const denied = guard(actor, permission);
      if (denied) return denied;
      const p = proposals.get(proposalId);
      if (!p) return fail('not_found');
      if (!from.includes(p.state)) return fail('bad_state', p.state);
      const why = clean(reason, 200);
      if (!why) return fail('reason_required');
      p.state = to;
      p.decision = { ...(p.decision || {}), lastChange: { to, reason: why, byRef: actorRef(actor), at: iso(now()) } };
      log(eventType, actor, { proposalId });
      return { ok: true, proposal: publicProposal(p) };
    };
  }
  const suspendProposal = changeState('suspend', ['approved'], 'suspended', 'proposal_suspended');
  const retireProposal = changeState('retire', ['approved', 'suspended', 'rejected'], 'retired', 'proposal_retired');
  const resumeProposal = changeState('resume', ['suspended'], 'approved', 'proposal_resumed');

  /* ----------------------------------------------------------------- consent */

  const consentKey = (proposalId, subject) => `${proposalId}|${subjectRefHash(subject)}`;

  function recordConsent(proposalId, subjectRef, input = {}, idempotencyKey) {
    if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('subject_ref_invalid');
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    return withIdem(`consent|${proposalId}|${subjectRefHash(subjectRef)}`, idempotencyKey, () => {
      const full = capacity();
      if (full) return full;
      if (p.state !== 'approved' || Date.parse(p.approvedUntil) <= now()) return fail('proposal_not_active');
      if (input.consentVersion !== p.design.consentVersion) return fail('consent_version_mismatch');
      if (input.purpose !== p.design.purpose) return fail('purpose_mismatch');
      if (input.explanationShown !== true) return fail('explanation_not_shown');
      if (input.alternativeOffered !== true) return fail('alternative_not_offered');
      if (input.channel && !['self', 'counter_assisted'].includes(input.channel)) return fail('channel_invalid');
      const key = consentKey(proposalId, subjectRef);
      const prev = consents.get(key);
      const at = now();
      const c = {
        id: newId('bc'), proposalId, subjectHash: subjectRefHash(subjectRef),
        consentVersion: p.design.consentVersion, purpose: p.design.purpose,
        channel: input.channel || 'self', grantedAt: iso(at),
        retainUntil: iso(at + p.design.retentionDays * DAY_MS), withdrawnAt: null,
        history: prev ? [...prev.history, { id: prev.id, grantedAt: prev.grantedAt, withdrawnAt: prev.withdrawnAt }] : [],
      };
      consents.set(key, c);
      log('consent_recorded', null, { proposalId, subject: c.subjectHash, version: c.consentVersion, channel: c.channel });
      return { ok: true, consent: viewConsent(c) };
    });
  }

  const viewConsent = (c) => ({ ...c, history: c.history.map((h) => ({ ...h })) });

  function withdrawConsent(proposalId, subjectRef, idempotencyKey) {
    if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('subject_ref_invalid');
    return withIdem(`withdraw|${proposalId}|${subjectRefHash(subjectRef)}`, idempotencyKey, () => {
      const c = consents.get(consentKey(proposalId, subjectRef));
      if (!c) return fail('consent_not_found');
      if (c.withdrawnAt) return { ok: true, consent: viewConsent(c), deletion: deletions.get(c.deletionId) || null, alreadyWithdrawn: true };
      c.withdrawnAt = iso(now());
      const d = scheduleDeletion(proposalId, c.subjectHash, 'consent_withdrawn', now() + config.withdrawalDeletionDays * DAY_MS);
      c.deletionId = d.id;
      log('consent_withdrawn', null, { proposalId, subject: c.subjectHash, deletionId: d.id });
      return { ok: true, consent: viewConsent(c), deletion: d };
    });
  }

  function scheduleDeletion(proposalId, subjectHash, cause, dueMs) {
    const d = {
      id: newId('bd'), proposalId, subjectHash, cause,
      requestedAt: iso(now()), dueAt: iso(dueMs), completedAt: null, evidenceRef: null,
    };
    deletions.set(d.id, d);
    return d;
  }

  /** Subject asks for deletion without withdrawing consent first. Same deadline as withdrawal. */
  function requestDeletion(proposalId, subjectRef, idempotencyKey) {
    if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('subject_ref_invalid');
    return withIdem(`delete|${proposalId}|${subjectRefHash(subjectRef)}`, idempotencyKey, () => {
      const c = consents.get(consentKey(proposalId, subjectRef));
      if (!c) return fail('consent_not_found');
      const existing = [...deletions.values()].find((d) => d.proposalId === proposalId && d.subjectHash === c.subjectHash && !d.completedAt);
      if (existing) return { ok: true, deletion: existing, alreadyScheduled: true };
      if (!c.withdrawnAt) c.withdrawnAt = iso(now());
      const d = scheduleDeletion(proposalId, c.subjectHash, 'subject_request', now() + config.withdrawalDeletionDays * DAY_MS);
      c.deletionId = d.id;
      log('deletion_requested', null, { proposalId, subject: c.subjectHash, deletionId: d.id });
      return { ok: true, deletion: d };
    });
  }

  function completeDeletion(actor, deletionId, evidenceRef) {
    const denied = guard(actor, 'complete_deletion');
    if (denied) return denied;
    const d = deletions.get(deletionId);
    if (!d) return fail('not_found');
    if (d.completedAt) return { ok: true, deletion: { ...d }, alreadyCompleted: true };
    const ev = clean(evidenceRef, 64);
    if (!CODE_RE.test(ev)) return fail('evidence_ref_required');
    d.completedAt = iso(now());
    d.evidenceRef = ev;
    d.late = Date.parse(d.completedAt) > Date.parse(d.dueAt);
    log('deletion_completed', actor, { deletionId, late: d.late });
    return { ok: true, deletion: { ...d } };
  }

  /**
   * Retention sweep. Schedules a deletion for every consent whose retainUntil has passed
   * (once) and reports open deletions that are overdue. It does not delete anything itself.
   */
  function sweepRetention(actor) {
    const denied = guard(actor, 'sweep');
    if (denied) return denied;
    const t = now();
    let scheduled = 0;
    for (const c of consents.values()) {
      if (c.withdrawnAt || Date.parse(c.retainUntil) > t) continue;
      c.withdrawnAt = iso(t);
      const d = scheduleDeletion(c.proposalId, c.subjectHash, 'retention_expired', t + config.withdrawalDeletionDays * DAY_MS);
      c.deletionId = d.id;
      scheduled += 1;
    }
    const overdue = [...deletions.values()].filter((d) => !d.completedAt && Date.parse(d.dueAt) < t).map((d) => d.id).sort();
    log('retention_sweep', actor, { scheduled, overdue: overdue.length });
    return { ok: true, scheduled, overdue };
  }

  /* ------------------------------------------------------------ use decisions */

  const REASON_FALLBACK = Object.freeze({ fallback: 'manual_counter_verification', humanReview: true });

  /**
   * Is this use allowed right now? Fails closed. A refusal never denies the underlying
   * service: it returns the non-biometric alternative and manual fallback for staff to use.
   * request: { proposalId, subjectRef, purpose, mode, accessRole, vendorHealthy, alternativeOffered }
   */
  function authorizeUse(actor, request = {}) {
    const denied = guard(actor, 'authorize_use');
    if (denied) return denied;
    const reasons = [];
    const p = proposals.get(request.proposalId);
    if (killSwitch) reasons.push('kill_switch_active');
    if (!p) reasons.push('proposal_unknown');
    if (!MODES.includes(request.mode)) reasons.push('mode_invalid');
    if (typeof request.subjectRef !== 'string' || !SUBJECT_RE.test(request.subjectRef)) reasons.push('subject_ref_invalid');
    if (p) {
      if (p.state !== 'approved') reasons.push(`proposal_${p.state}`);
      else if (Date.parse(p.approvedUntil) <= now()) reasons.push('approval_expired');
      if (request.purpose !== p.design.purpose) reasons.push('purpose_mismatch');
      if (!p.design.accessRoles.includes(request.accessRole)) reasons.push('role_not_permitted');
      const c = typeof request.subjectRef === 'string' ? consents.get(consentKey(p.id, request.subjectRef)) : null;
      if (!c) reasons.push('no_consent');
      else {
        if (c.withdrawnAt) reasons.push('consent_withdrawn');
        if (c.consentVersion !== p.design.consentVersion) reasons.push('consent_version_stale');
        if (Date.parse(c.retainUntil) <= now()) reasons.push('retention_expired');
      }
    }
    if (request.alternativeOffered !== true) reasons.push('alternative_not_offered');
    if (request.vendorHealthy === false) reasons.push('vendor_unavailable');
    const unique = [...new Set(reasons)].sort();
    const allowed = unique.length === 0;
    log('use_authorised', actor, { proposalId: request.proposalId || null, allowed, reasons: unique, mode: MODES.includes(request.mode) ? request.mode : null });
    return {
      ok: true,
      allowed,
      reasons: unique,
      // Always present so staff know what to do when the answer is no.
      ...(allowed ? {} : { service: 'not_denied', alternativePath: p?.design.alternativePath || null, manualFallback: p?.design.manualFallback || REASON_FALLBACK.fallback }),
    };
  }

  /**
   * Record the result of a match. Advisory only: a match lets the staff member continue,
   * anything else goes to a person. There is no path from this call to a denial.
   */
  function recordMatchOutcome(actor, proposalId, result) {
    const denied = guard(actor, 'record_outcome');
    if (denied) return denied;
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    if (!MATCH_RESULTS.includes(result)) return fail('result_invalid');
    outcomes.push({ proposalId, result });
    log('match_outcome', actor, { proposalId, result });
    if (result === 'match') return { ok: true, next: 'staff_may_continue', advisory: true };
    return {
      ok: true,
      next: 'human_review_and_manual_fallback',
      advisory: true,
      denial: false,
      manualFallback: p.design.manualFallback,
      alternativePath: p.design.alternativePath,
    };
  }

  /** Counts per proposal, so a reviewer can see how often a person had to step in. */
  function outcomeStats(proposalId) {
    const o = outcomes.filter((x) => x.proposalId === proposalId);
    const n = (r) => o.filter((x) => x.result === r).length;
    const total = o.length;
    return { total, match: n('match'), noMatch: n('no_match'), error: n('error'), humanReviewRate: total ? (n('no_match') + n('error')) / total : 0 };
  }

  /* -------------------------------------------------------------- kill switch */

  function engageKillSwitch(actor, reason) {
    const denied = guard(actor, 'kill_switch');
    if (denied) return denied;
    const why = clean(reason, 200);
    if (!why) return fail('reason_required');
    killSwitch = { byRef: actorRef(actor), at: iso(now()), reason: why };
    log('kill_switch_engaged', actor, {});
    return { ok: true, killSwitch: { ...killSwitch } };
  }
  function releaseKillSwitch(actor, reason) {
    const denied = guard(actor, 'resume');
    if (denied) return denied;
    if (!killSwitch) return fail('not_engaged');
    const why = clean(reason, 200);
    if (!why) return fail('reason_required');
    killSwitch = null;
    log('kill_switch_released', actor, {});
    return { ok: true };
  }

  /* --------------------------------------------------------------- grievances */

  function fileGrievance(proposalId, subjectRef, input = {}, idempotencyKey) {
    if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('subject_ref_invalid');
    if (!proposals.has(proposalId)) return fail('not_found');
    return withIdem(`grv|${proposalId}|${subjectRefHash(subjectRef)}`, idempotencyKey, () => {
      const full = capacity();
      if (full) return full;
      const kind = clean(input.kind, 40);
      if (!['wrongly_rejected', 'wrong_data', 'consent_issue', 'deletion_delay', 'other'].includes(kind)) return fail('kind_invalid');
      const g = {
        id: newId('bg'), proposalId, subjectHash: subjectRefHash(subjectRef), kind, state: 'open',
        filedAt: iso(now()), dueAt: iso(now() + config.grievanceResponseDays * DAY_MS),
        resolution: null, appeal: null, handlerId: null,
      };
      grievances.set(g.id, g);
      log('grievance_filed', null, { grievanceId: g.id, kind });
      return { ok: true, grievance: { ...g, handlerId: undefined } };
    });
  }

  function resolveGrievance(actor, grievanceId, input = {}) {
    const denied = guard(actor, 'handle_grievance');
    if (denied) return denied;
    const g = grievances.get(grievanceId);
    if (!g) return fail('not_found');
    const stage = g.state === 'open' ? 'first' : g.state === 'appealed' ? 'appeal' : null;
    if (!stage) return fail('bad_state', g.state);
    if (stage === 'appeal' && g.handlerId === actor.id) return fail('appeal_needs_second_person');
    const outcome = input.outcome;
    if (!['upheld', 'rejected', 'corrected'].includes(outcome)) return fail('outcome_invalid');
    const explanation = clean(input.explanation, 300);
    if (!explanation) return fail('explanation_required');
    const res = { outcome, explanation, byRef: actorRef(actor), at: iso(now()) };
    if (stage === 'first') {
      g.handlerId = actor.id;
      g.resolution = res;
      g.state = 'resolved';
    } else {
      g.appeal = { ...g.appeal, resolution: res };
      g.state = 'closed';
    }
    log('grievance_resolved', actor, { grievanceId, stage, outcome });
    return { ok: true, grievance: { ...g, handlerId: undefined } };
  }

  /** A subject who disagrees with a resolution can appeal once. A different person must decide. */
  function appealGrievance(grievanceId, subjectRef) {
    if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('subject_ref_invalid');
    const g = grievances.get(grievanceId);
    if (!g || g.subjectHash !== subjectRefHash(subjectRef)) return fail('not_found');
    if (g.state !== 'resolved') return fail('bad_state', g.state);
    g.state = 'appealed';
    g.appeal = { filedAt: iso(now()), dueAt: iso(now() + config.appealResponseDays * DAY_MS), resolution: null };
    log('grievance_appealed', null, { grievanceId });
    return { ok: true, grievance: { ...g, handlerId: undefined } };
  }

  /* ------------------------------------------------------------ user wording */

  /** Plain-language notice for a person. Contains no data about them. */
  function explanation(proposalId) {
    const p = proposals.get(proposalId);
    if (!p) return fail('not_found');
    const d = p.design;
    return {
      ok: true,
      version: d.consentVersion,
      lines: [
        `Why: ${d.purpose.replace(/_/g, ' ')}.`,
        `What: a ${d.modality} check. Only a ${d.storageForm.replace(/_/g, ' ')} is kept, never the raw image or recording.`,
        `How long: at most ${d.retentionDays} days, then it is deleted (${d.deletionMethod.replace(/_/g, ' ')}).`,
        'You can say no. You will still get the service through another way: ' + d.alternativePath.replace(/_/g, ' ') + '.',
        'A computer result never decides alone. If the check does not work, a staff member helps you.',
        'You can withdraw consent or ask for deletion at any time. You can complain, and appeal the answer once.',
      ],
    };
  }

  /* ------------------------------------------------------------------- audit */

  function exportAudit(actor) {
    const denied = guard(actor, 'export_audit');
    if (denied) return denied;
    return { ok: true, events: audit.map((e) => ({ ...e })), chain: verifyAuditChain(audit) };
  }

  return {
    createProposal, submitProposal, recordReview, decide,
    suspendProposal, retireProposal, resumeProposal,
    recordConsent, withdrawConsent, requestDeletion, completeDeletion, sweepRetention,
    authorizeUse, recordMatchOutcome, outcomeStats,
    engageKillSwitch, releaseKillSwitch,
    fileGrievance, resolveGrievance, appealGrievance,
    explanation, exportAudit,
    getProposal: (id) => (proposals.has(id) ? publicProposal(proposals.get(id)) : null),
    getDeletion: (id) => (deletions.has(id) ? { ...deletions.get(id) } : null),
    listOpenDeletions: () => [...deletions.values()].filter((d) => !d.completedAt).map((d) => ({ ...d })),
    // Test aid: a canonical dump with no subject references, to prove none are stored in views.
    snapshotForTest: () => canonicalJson({ proposals: [...proposals.values()], consents: [...consents.values()], deletions: [...deletions.values()], grievances: [...grievances.values()], audit }),
  };
}
