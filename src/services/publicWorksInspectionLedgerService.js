/**
 * Public-works inspection and measurement ledger (#2759)
 *
 * A pure, in-process, dependency-free engine that keeps a tamper-evident,
 * hash-linked record of tender milestones, inspections, measurements and
 * certifications for a public-works project.
 *
 * Design points
 *  - Append-only. Nothing is edited. A correction is a new event that points at
 *    an earlier one, and readers see the corrected value plus the history.
 *  - Per-project hash chain. Each event hash covers the header and a salted
 *    digest of the payload, so a redacted export still verifies end to end.
 *  - Evidence is stored as SHA-256 hashes only. Raw files, names, phone numbers
 *    and identifier numbers never enter the ledger.
 *  - Role separation: contractors submit progress, inspectors record inspections
 *    and measurements, a project authority certifies, and nobody certifies a
 *    milestone they took part in.
 *  - The engine only advises. Certification, rework decisions, correction and
 *    dispute resolution are human decisions with a reason.
 *  - Confidentiality classes with crypto-erasure: a restricted payload can be
 *    erased after retention while the chain stays valid.
 *
 * Distinct from the workflow trackers publicWorksMilestoneEvidenceService and
 * publicWorksMilestoneEvidenceV2Service (state machines, no hash-linked ledger).
 * No existing code is changed and nothing imports this module yet.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const LEDGER_SCHEMA_VERSION = 'mwl-1';
export const POLICY_VERSION = 'works-ledger-policy-2026.12.1';
export const CHECKPOINT_VERSION = 'mwl-cp-1';

export const ROLES = Object.freeze({
  CONTRACTOR: 'contractor',
  SITE_ENGINEER: 'site_engineer',
  INSPECTOR: 'inspector',
  PROJECT_AUTHORITY: 'project_authority',
  AUDITOR: 'auditor',
  RECORDS_ADMIN: 'records_admin',
  PUBLIC: 'public',
});

export const EVENT_TYPES = Object.freeze({
  PROJECT_OPENED: 'PROJECT_OPENED',
  MILESTONE_DEFINED: 'MILESTONE_DEFINED',
  PROGRESS_SUBMITTED: 'PROGRESS_SUBMITTED',
  INSPECTION_RECORDED: 'INSPECTION_RECORDED',
  MEASUREMENT_RECORDED: 'MEASUREMENT_RECORDED',
  MILESTONE_DECISION: 'MILESTONE_DECISION',
  CORRECTION_RECORDED: 'CORRECTION_RECORDED',
  DISPUTE_RAISED: 'DISPUTE_RAISED',
  DISPUTE_RESOLVED: 'DISPUTE_RESOLVED',
  PAYLOAD_ERASED: 'PAYLOAD_ERASED',
});

export const CONFIDENTIALITY = Object.freeze({ PUBLIC: 'PUBLIC', RESTRICTED: 'RESTRICTED', CONFIDENTIAL: 'CONFIDENTIAL' });
const CONF_RANK = Object.freeze({ PUBLIC: 0, RESTRICTED: 1, CONFIDENTIAL: 2 });

const DEFAULT_CONF = Object.freeze({
  PROJECT_OPENED: 'PUBLIC',
  MILESTONE_DEFINED: 'PUBLIC',
  PROGRESS_SUBMITTED: 'PUBLIC',
  INSPECTION_RECORDED: 'PUBLIC',
  MEASUREMENT_RECORDED: 'PUBLIC',
  MILESTONE_DECISION: 'PUBLIC',
  CORRECTION_RECORDED: 'PUBLIC',
  DISPUTE_RAISED: 'RESTRICTED',
  DISPUTE_RESOLVED: 'RESTRICTED',
  PAYLOAD_ERASED: 'PUBLIC',
});

export const UNITS = Object.freeze(['m', 'm2', 'm3', 'kg', 'tonne', 'count', 'percent', 'mm']);
export const INSPECTION_OUTCOMES = Object.freeze(['PASS', 'PASS_WITH_OBSERVATIONS', 'FAIL', 'NOT_ACCESSIBLE']);
export const DECISIONS = Object.freeze(['CERTIFIED', 'RETURNED_FOR_REWORK']);
export const CORRECTION_REASONS = Object.freeze(['TYPO', 'WRONG_UNIT', 'WRONG_VALUE', 'WRONG_EVIDENCE', 'RECHECK_ON_SITE', 'OTHER']);
export const DISPUTE_CATEGORIES = Object.freeze(['MEASUREMENT_DISPUTED', 'DECISION_DISPUTED', 'PROCESS_CONCERN', 'SAFETY_CONCERN']);
export const RESOLUTIONS = Object.freeze(['UPHELD', 'PARTIALLY_UPHELD', 'NOT_UPHELD', 'WITHDRAWN']);

export const DEFAULT_POLICY = Object.freeze({
  maxEventsPerProject: 5000,
  maxEvidencePerEvent: 10,
  maxPayloadChars: 4000,
  maxOpenDisputesPerActor: 3,
  retentionDays: Object.freeze({ RESTRICTED: 1095, CONFIDENTIAL: 365 }),
});

const PERMISSIONS = Object.freeze({
  openProject: ['project_authority'],
  defineMilestone: ['project_authority'],
  submitProgress: ['contractor', 'site_engineer'],
  recordInspection: ['inspector'],
  recordMeasurement: ['inspector', 'site_engineer'],
  decide: ['project_authority'],
  correct: ['contractor', 'site_engineer', 'inspector', 'project_authority'],
  raiseDispute: ['contractor', 'site_engineer', 'inspector', 'project_authority', 'auditor', 'public'],
  resolveDispute: ['project_authority', 'auditor', 'contractor', 'site_engineer', 'inspector', 'public'],
  checkpoint: ['project_authority', 'auditor', 'records_admin'],
  retention: ['records_admin'],
  readOps: ['auditor', 'records_admin'],
});

const READ_RANK = Object.freeze({
  public: 0,
  contractor: 1,
  site_engineer: 1,
  inspector: 1,
  project_authority: 2,
  auditor: 2,
  records_admin: 2,
});

const DAY_MS = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPrintable = (s) => /^[\x20-\x7e]*$/.test(s);

/* ------------------------------------------------------------------ */
/* Messages shown to people. Plain language, with a next step.         */
/* ------------------------------------------------------------------ */

const EXPLAIN = Object.freeze({
  FORBIDDEN: ['Your role may not do this.', 'Ask the project authority to act, or use the paper register at the works office.'],
  INVALID_INPUT: ['Some fields are missing or in the wrong format.', 'Fix the listed fields and send again.'],
  UNKNOWN_PROJECT: ['This project is not in the ledger.', 'Check the project code or ask the project authority to open it.'],
  UNKNOWN_MILESTONE: ['This milestone is not defined for the project.', 'Ask the project authority to define it first.'],
  UNKNOWN_EVENT: ['The event you refer to does not exist.', 'Check the sequence number in the timeline.'],
  ALREADY_EXISTS: ['This item already exists.', 'Use the existing record, or file a correction.'],
  IDENTIFYING_DATA_REJECTED: ['Text must not contain names, phone numbers, emails or identifier numbers.', 'Remove them and describe the work only. Keep personal details in the paper file.'],
  IDEMPOTENCY_CONFLICT: ['That request key was already used for different content.', 'Use a new key for a new entry.'],
  SEPARATION_OF_DUTIES: ['You took part in this milestone, so you cannot decide it.', 'Another officer must make this decision.'],
  OVERRIDE_REASON_REQUIRED: ['The checks advise against this decision. A written reason is needed to go ahead.', 'Add a reason of at least 15 characters or choose another decision.'],
  NOT_TARGET_AUTHOR: ['Only the person who made the entry, or the project authority, may correct it.', 'File a dispute if you think the entry is wrong.'],
  CORRECTION_NOT_ALLOWED: ['This kind of event cannot be corrected.', 'File a dispute or a new entry instead.'],
  TOO_MANY_OPEN_DISPUTES: ['You have reached the limit of open concerns.', 'Wait for an open concern to be resolved or contact the works office.'],
  DISPUTE_CLOSED: ['This concern is already resolved.', 'Raise a new concern if the issue continues.'],
  NOT_RAISER: ['Only the person who raised the concern can withdraw it.', 'Choose another resolution.'],
  CONFLICT_OF_INTEREST: ['You cannot resolve a concern about your own work or one you raised.', 'Another officer must resolve it.'],
  STORE_UNAVAILABLE: ['The record could not be saved. Nothing was changed.', 'Retry shortly. If it keeps failing, write the entry in the paper register and enter it later.'],
  LEDGER_FULL: ['This project ledger has reached its size limit.', 'Contact the records office to open a continuation ledger.'],
  SIGNING_UNAVAILABLE: ['No signing key is available right now.', 'Write the head code in the paper register and publish the checkpoint when a key is active.'],
  PAYLOAD_TOO_LARGE: ['The entry is too large.', 'Shorten the text or reduce the number of attachments.'],
});

function fail(code, message, extra = {}) {
  const [explanation, nextStep] = EXPLAIN[code] || ['The request could not be completed.', 'Retry or use the manual route.'];
  return { ok: false, code, message, explanation, nextStep, ...extra };
}

/* ------------------------------------------------------------------ */
/* Hash-based keyed MAC for checkpoint signing                          */
/* ------------------------------------------------------------------ */

/**
 * Keyed MAC with the HMAC structure (ipad, opad, nested hash) built on the
 * shared string SHA-256. The inner digest is passed on as a hex string, so this
 * is not byte-for-byte RFC 2104 output. It is a reference signer behind the key
 * ring seam; production should use an asymmetric signer.
 */
export function macHex(secret, message) {
  const key = String(secret);
  if (key.length < 16 || key.length > 64 || !isPrintable(key)) throw new Error('secret must be 16-64 printable ASCII characters');
  const block = key.padEnd(64, '\0');
  const xor = (b) => Array.from(block, (c) => String.fromCharCode(c.charCodeAt(0) ^ b)).join('');
  const inner = sha256Hex(xor(0x36) + String(message));
  return sha256Hex(xor(0x5c) + inner);
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Versioned signing keys for checkpoints. status: active | retired | revoked.
 * A retired key still verifies checkpoints dated inside its window. A revoked key never verifies.
 */
export function createKeyRing(keys = []) {
  const map = new Map();
  for (const k of keys) {
    if (!k || !/^[A-Za-z0-9_-]{3,24}$/.test(k.id || '')) throw new Error('key id must be 3-24 URL-safe characters');
    if (map.has(k.id)) throw new Error(`duplicate key id ${k.id}`);
    if (!['active', 'retired', 'revoked'].includes(k.status)) throw new Error('key status must be active, retired or revoked');
    macHex(k.secret, 'check');
    map.set(k.id, { id: k.id, secret: k.secret, status: k.status, notBefore: k.notBefore ?? 0, notAfter: k.notAfter ?? Infinity });
  }
  const inWindow = (k, t) => t >= k.notBefore && t <= k.notAfter;
  return Object.freeze({
    signingKey(t) {
      const live = [...map.values()].filter((k) => k.status === 'active' && inWindow(k, t));
      return live.length ? live.sort((a, b) => b.notBefore - a.notBefore)[0] : null;
    },
    verifyingKey(id, t) {
      const k = map.get(id);
      if (!k) return { key: null, reason: 'UNKNOWN_KEY' };
      if (k.status === 'revoked') return { key: null, reason: 'KEY_REVOKED' };
      if (!inWindow(k, t)) return { key: null, reason: 'KEY_OUT_OF_WINDOW' };
      return { key: k, reason: null };
    },
    describe() {
      return [...map.values()].map(({ id, status, notBefore, notAfter }) => ({ id, status, notBefore, notAfter }));
    },
  });
}

/* ------------------------------------------------------------------ */
/* Screening and validation                                             */
/* ------------------------------------------------------------------ */

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LONG_DIGITS_RE = /\d(?:[\s-]?\d){8,}/;
const PII_WORDS_RE = /\b(aadhaar|aadhar|passport|biometric|fingerprint|iris|selfie|bank account|ifsc)\b/i;

/** Returns true when free text looks like it carries personal data. */
export function looksIdentifying(text) {
  const s = String(text);
  return EMAIL_RE.test(s) || LONG_DIGITS_RE.test(s) || PII_WORDS_RE.test(s);
}

function text(value, label, min, max, errors, { optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (!optional) errors.push(`${label} is required`);
    return optional ? '' : undefined;
  }
  if (typeof value !== 'string') { errors.push(`${label} must be text`); return undefined; }
  const v = value.trim();
  if (!isPrintable(v)) { errors.push(`${label} must be plain ASCII text`); return undefined; }
  if (v.length < min || v.length > max) { errors.push(`${label} must be ${min}-${max} characters`); return undefined; }
  if (looksIdentifying(v)) { errors.push(`${label} appears to contain personal data`); return undefined; }
  return v;
}

const oneOf = (value, list, label, errors) => {
  if (!list.includes(value)) { errors.push(`${label} must be one of ${list.join(', ')}`); return undefined; }
  return value;
};

const idOf = (value, re, label, errors) => {
  if (typeof value !== 'string' || !re.test(value)) { errors.push(`${label} has an invalid format`); return undefined; }
  return value;
};

const MS_RE = /^MS-[A-Z0-9-]{2,24}$/;
const PROJECT_RE = /^PW-[A-Z0-9-]{3,24}$/;
const ITEM_RE = /^[A-Z][A-Z0-9_]{1,31}$/;
const CODE_RE = /^[A-Z][A-Z0-9_]{1,31}$/;

function cleanEvidence(list, max, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > max) { errors.push(`evidence must be a list of at most ${max} items`); return []; }
  const seen = new Set();
  const out = [];
  list.forEach((e, i) => {
    if (!isObj(e)) { errors.push(`evidence[${i}] must be an object`); return; }
    const extra = Object.keys(e).filter((k) => !['sha256', 'label', 'bytes', 'mediaType'].includes(k));
    if (extra.length) errors.push(`evidence[${i}] has unknown fields: ${extra.join(', ')}`);
    if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)) { errors.push(`evidence[${i}].sha256 must be 64 lowercase hex characters`); return; }
    if (seen.has(e.sha256)) { errors.push(`evidence[${i}] repeats a hash`); return; }
    seen.add(e.sha256);
    const label = text(e.label, `evidence[${i}].label`, 2, 60, errors);
    const mediaType = oneOf(e.mediaType, ['photo', 'video', 'document', 'measurement_sheet', 'other'], `evidence[${i}].mediaType`, errors);
    let bytes = 0;
    if (e.bytes !== undefined) {
      if (!Number.isInteger(e.bytes) || e.bytes < 0 || e.bytes > 2 ** 40) errors.push(`evidence[${i}].bytes must be a non-negative integer`);
      else bytes = e.bytes;
    }
    out.push({ sha256: e.sha256, label, mediaType, bytes });
  });
  return out;
}

const rejectUnknown = (body, allowed, errors) => {
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) errors.push(`unknown fields: ${extra.join(', ')}`);
};

const round4 = (n) => Math.round(n * 10000) / 10000;

export function computeMeasurement({ measured, design, tolerancePct }) {
  const deviationPct = round4(((measured - design) / design) * 100);
  return { deviationPct, withinTolerance: Math.abs(deviationPct) <= tolerancePct };
}

const VALIDATORS = {
  PROJECT_OPENED(body, ctx, errors) {
    rejectUnknown(body, ['title', 'tenderRef'], errors);
    return {
      title: text(body.title, 'title', 3, 120, errors),
      tenderRef: idOf(body.tenderRef, /^[A-Z0-9][A-Z0-9/-]{2,31}$/, 'tenderRef', errors),
    };
  },
  MILESTONE_DEFINED(body, ctx, errors) {
    rejectUnknown(body, ['milestoneId', 'title', 'dependsOn', 'defaultTolerancePct', 'requiredItems'], errors);
    const milestoneId = idOf(body.milestoneId, MS_RE, 'milestoneId', errors);
    if (milestoneId && ctx.project.milestones.has(milestoneId)) errors.push('milestoneId already defined');
    const dependsOn = body.dependsOn === undefined ? [] : body.dependsOn;
    if (!Array.isArray(dependsOn) || dependsOn.length > 8) errors.push('dependsOn must be a list of at most 8 milestones');
    else dependsOn.forEach((d) => { if (!ctx.project.milestones.has(d)) errors.push(`dependsOn ${String(d).slice(0, 30)} is not defined`); });
    let tol = 5;
    if (body.defaultTolerancePct !== undefined) {
      if (typeof body.defaultTolerancePct !== 'number' || !Number.isFinite(body.defaultTolerancePct) || body.defaultTolerancePct < 0 || body.defaultTolerancePct > 25) errors.push('defaultTolerancePct must be a number from 0 to 25');
      else tol = body.defaultTolerancePct;
    }
    const required = body.requiredItems === undefined ? [] : body.requiredItems;
    if (!Array.isArray(required) || required.length > 20 || required.some((r) => typeof r !== 'string' || !ITEM_RE.test(r))) errors.push('requiredItems must be up to 20 item codes');
    return {
      milestoneId,
      title: text(body.title, 'title', 3, 120, errors),
      dependsOn: Array.isArray(dependsOn) ? [...new Set(dependsOn)] : [],
      defaultTolerancePct: tol,
      requiredItems: Array.isArray(required) ? [...new Set(required)] : [],
    };
  },
  PROGRESS_SUBMITTED(body, ctx, errors) {
    rejectUnknown(body, ['milestoneId', 'percentComplete', 'note', 'evidence'], errors);
    const milestoneId = idOf(body.milestoneId, MS_RE, 'milestoneId', errors);
    if (milestoneId && !ctx.project.milestones.has(milestoneId)) errors.push('milestoneId is not defined');
    if (!Number.isInteger(body.percentComplete) || body.percentComplete < 0 || body.percentComplete > 100) errors.push('percentComplete must be an integer from 0 to 100');
    return {
      milestoneId,
      percentComplete: body.percentComplete,
      note: text(body.note, 'note', 0, 280, errors, { optional: true }),
      evidence: cleanEvidence(body.evidence, ctx.policy.maxEvidencePerEvent, errors),
    };
  },
  INSPECTION_RECORDED(body, ctx, errors) {
    rejectUnknown(body, ['milestoneId', 'outcome', 'observationCodes', 'note', 'evidence'], errors);
    const milestoneId = idOf(body.milestoneId, MS_RE, 'milestoneId', errors);
    if (milestoneId && !ctx.project.milestones.has(milestoneId)) errors.push('milestoneId is not defined');
    const codes = body.observationCodes === undefined ? [] : body.observationCodes;
    if (!Array.isArray(codes) || codes.length > 10 || codes.some((c) => typeof c !== 'string' || !CODE_RE.test(c))) errors.push('observationCodes must be up to 10 codes');
    const outcome = oneOf(body.outcome, INSPECTION_OUTCOMES, 'outcome', errors);
    if (outcome === 'FAIL' && (!Array.isArray(codes) || codes.length === 0)) errors.push('a FAIL outcome needs at least one observation code');
    return {
      milestoneId,
      outcome,
      observationCodes: Array.isArray(codes) ? [...new Set(codes)] : [],
      note: text(body.note, 'note', 0, 280, errors, { optional: true }),
      evidence: cleanEvidence(body.evidence, ctx.policy.maxEvidencePerEvent, errors),
    };
  },
  MEASUREMENT_RECORDED(body, ctx, errors) {
    rejectUnknown(body, ['milestoneId', 'item', 'unit', 'measured', 'design', 'tolerancePct', 'note', 'evidence'], errors);
    const milestoneId = idOf(body.milestoneId, MS_RE, 'milestoneId', errors);
    const ms = milestoneId ? ctx.project.milestones.get(milestoneId) : null;
    if (milestoneId && !ms) errors.push('milestoneId is not defined');
    const item = idOf(body.item, ITEM_RE, 'item', errors);
    const unit = oneOf(body.unit, UNITS, 'unit', errors);
    const finite = (v) => typeof v === 'number' && Number.isFinite(v);
    if (!finite(body.measured) || body.measured < 0 || body.measured > 1e12) errors.push('measured must be a number from 0 to 1e12');
    if (!finite(body.design) || body.design <= 0 || body.design > 1e12) errors.push('design must be a number above 0 and at most 1e12');
    let tolerancePct = ms ? ms.defaultTolerancePct : 5;
    if (body.tolerancePct !== undefined) {
      if (!finite(body.tolerancePct) || body.tolerancePct < 0 || body.tolerancePct > 50) errors.push('tolerancePct must be a number from 0 to 50');
      else tolerancePct = body.tolerancePct;
    }
    const out = {
      milestoneId, item, unit, measured: body.measured, design: body.design, tolerancePct,
      note: text(body.note, 'note', 0, 280, errors, { optional: true }),
      evidence: cleanEvidence(body.evidence, ctx.policy.maxEvidencePerEvent, errors),
    };
    if (!errors.length) Object.assign(out, computeMeasurement(out));
    return out;
  },
  MILESTONE_DECISION(body, ctx, errors) {
    rejectUnknown(body, ['milestoneId', 'decision', 'reasonCode', 'note', 'overrideReason'], errors);
    const milestoneId = idOf(body.milestoneId, MS_RE, 'milestoneId', errors);
    if (milestoneId && !ctx.project.milestones.has(milestoneId)) errors.push('milestoneId is not defined');
    return {
      milestoneId,
      decision: oneOf(body.decision, DECISIONS, 'decision', errors),
      reasonCode: idOf(body.reasonCode, CODE_RE, 'reasonCode', errors),
      note: text(body.note, 'note', 0, 280, errors, { optional: true }),
      overrideReason: text(body.overrideReason, 'overrideReason', 15, 280, errors, { optional: true }),
    };
  },
  CORRECTION_RECORDED(body, ctx, errors) {
    rejectUnknown(body, ['targetSeq', 'reasonCode', 'explanation', 'replacement'], errors);
    if (!Number.isInteger(body.targetSeq) || body.targetSeq < 1) errors.push('targetSeq must be a positive integer');
    if (!isObj(body.replacement)) errors.push('replacement must be an object');
    return {
      targetSeq: body.targetSeq,
      reasonCode: oneOf(body.reasonCode, CORRECTION_REASONS, 'reasonCode', errors),
      explanation: text(body.explanation, 'explanation', 5, 280, errors),
      replacement: isObj(body.replacement) ? body.replacement : {},
    };
  },
  DISPUTE_RAISED(body, ctx, errors) {
    rejectUnknown(body, ['targetSeq', 'category', 'statement', 'evidence'], errors);
    if (!Number.isInteger(body.targetSeq) || body.targetSeq < 1) errors.push('targetSeq must be a positive integer');
    return {
      targetSeq: body.targetSeq,
      category: oneOf(body.category, DISPUTE_CATEGORIES, 'category', errors),
      statement: text(body.statement, 'statement', 10, 400, errors),
      evidence: cleanEvidence(body.evidence, ctx.policy.maxEvidencePerEvent, errors),
    };
  },
  PAYLOAD_ERASED(body, ctx, errors) {
    rejectUnknown(body, ['count', 'seqsDigest'], errors);
    return { count: body.count, seqsDigest: body.seqsDigest };
  },
  DISPUTE_RESOLVED(body, ctx, errors) {
    rejectUnknown(body, ['disputeSeq', 'resolution', 'explanation'], errors);
    if (!Number.isInteger(body.disputeSeq) || body.disputeSeq < 1) errors.push('disputeSeq must be a positive integer');
    return {
      disputeSeq: body.disputeSeq,
      resolution: oneOf(body.resolution, RESOLUTIONS, 'resolution', errors),
      explanation: text(body.explanation, 'explanation', 10, 400, errors),
    };
  },
};

const CORRECTABLE = ['PROGRESS_SUBMITTED', 'INSPECTION_RECORDED', 'MEASUREMENT_RECORDED'];

/* ------------------------------------------------------------------ */
/* Chain helpers                                                        */
/* ------------------------------------------------------------------ */

const genesisHash = (projectId) => sha256Hex(`genesis|${LEDGER_SCHEMA_VERSION}|${projectId}`);
const payloadDigestOf = (salt, payload) => sha256Hex(`${salt}|${canonicalStringify(payload)}`);

function headerHash(e) {
  return sha256Hex(canonicalStringify({
    v: e.v, projectId: e.projectId, seq: e.seq, type: e.type, at: e.at, actorRole: e.actorRole, actorRef: e.actorRef,
    confidentiality: e.confidentiality, payloadDigest: e.payloadDigest, prevHash: e.prevHash, policyVersion: e.policyVersion,
  }));
}

const leaf = (x) => sha256Hex(`L|${x}`);
const node = (l, r) => sha256Hex(`N|${l}|${r}`);

export function merkleRoot(hashes) {
  if (!hashes.length) return sha256Hex('N|empty');
  let level = hashes.map(leaf);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(node(level[i], level[i + 1] ?? level[i]));
    level = next;
  }
  return level[0];
}

/**
 * Verifies a list of events (full or redacted). Returns { ok, brokenAt, reason }.
 * With a checkpoint it also detects truncation and a changed history prefix.
 */
export function verifyChain(events, { projectId, checkpoint = null } = {}) {
  if (!Array.isArray(events)) return { ok: false, brokenAt: 0, reason: 'NOT_A_LIST' };
  let prev = projectId ? genesisHash(projectId) : null;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (!isObj(e)) return { ok: false, brokenAt: i + 1, reason: 'MALFORMED_EVENT' };
    if (e.seq !== i + 1) return { ok: false, brokenAt: i + 1, reason: 'SEQUENCE_GAP' };
    if (projectId && e.projectId !== projectId) return { ok: false, brokenAt: e.seq, reason: 'WRONG_PROJECT' };
    if (prev === null) prev = genesisHash(e.projectId);
    if (e.prevHash !== prev) return { ok: false, brokenAt: e.seq, reason: 'LINK_BROKEN' };
    if (headerHash(e) !== e.hash) return { ok: false, brokenAt: e.seq, reason: 'HASH_MISMATCH' };
    if (e.payload !== null && e.payload !== undefined && e.salt) {
      if (payloadDigestOf(e.salt, e.payload) !== e.payloadDigest) return { ok: false, brokenAt: e.seq, reason: 'PAYLOAD_DIGEST_MISMATCH' };
    }
    prev = e.hash;
  }
  if (checkpoint) {
    if (events.length < checkpoint.count) return { ok: false, brokenAt: events.length + 1, reason: 'TRUNCATED_BEFORE_CHECKPOINT' };
    if (checkpoint.count > 0 && events[checkpoint.count - 1].hash !== checkpoint.headHash) return { ok: false, brokenAt: checkpoint.count, reason: 'CHECKPOINT_HEAD_MISMATCH' };
  }
  return { ok: true, brokenAt: null, reason: null, count: events.length, headHash: events.length ? events[events.length - 1].hash : null };
}

/** Verifies a signed checkpoint with a key ring. */
export function verifyCheckpoint(cp, keyRing) {
  if (!isObj(cp) || cp.v !== CHECKPOINT_VERSION) return { ok: false, reason: 'MALFORMED' };
  const at = Date.parse(cp.at);
  const { key, reason } = keyRing.verifyingKey(cp.keyId, at);
  if (!key) return { ok: false, reason };
  const { signature, ...body } = cp;
  return safeEqual(macHex(key.secret, canonicalStringify(body)), signature) ? { ok: true, reason: null } : { ok: false, reason: 'INVALID_SIGNATURE' };
}

function defaultRandomHex(bytes) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('randomHex must be provided when Web Crypto is unavailable');
  return Array.from(c.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ */
/* Ledger                                                               */
/* ------------------------------------------------------------------ */

export class WorksInspectionLedger {
  /**
   * @param {object} opts
   * @param {object} [opts.keyRing] checkpoint signing keys
   * @param {Function|number} [opts.now] clock, ms since epoch
   * @param {Function} [opts.randomHex] (bytes) => hex string, injectable for tests
   * @param {{append: Function}} [opts.sink] optional persistence; append(event) must throw or return false on failure
   * @param {object} [opts.policy]
   */
  constructor({ keyRing = null, now = Date.now, randomHex = defaultRandomHex, sink = null, policy = {}, actorSalt = null } = {}) {
    this.keyRing = keyRing;
    this.clock = now;
    this.randomHex = randomHex;
    this.sink = sink;
    this.actorSalt = actorSalt || randomHex(16);
    this.policy = { ...DEFAULT_POLICY, ...policy, retentionDays: { ...DEFAULT_POLICY.retentionDays, ...(policy.retentionDays || {}) } };
    this.projects = new Map();
    this.idempotency = new Map();
    this.ops = [];
    this.outbox = [];
    this.outboxSeq = 0;
  }

  now() { return typeof this.clock === 'function' ? this.clock() : this.clock; }

  can(actor, permission) {
    return isObj(actor) && typeof actor.id === 'string' && actor.id.length > 0 && actor.id.length <= 64 && (PERMISSIONS[permission] || []).includes(actor.role);
  }

  ref(actor) { return `a-${sha256Hex(`actor|${this.actorSalt}|${actor.id}`).slice(0, 12)}`; }

  getProject(projectId) { return this.projects.get(projectId) || null; }

  /* ---- internal log of operator actions ---- */

  op(action, actor, target, detail = {}) {
    const body = { seq: this.ops.length + 1, at: iso(this.now()), action, actorRole: actor ? actor.role : 'system', actorRef: actor ? this.ref(actor) : 'system', target, policyVersion: POLICY_VERSION, detail };
    const prev = this.ops.length ? this.ops[this.ops.length - 1].hash : sha256Hex('ops-genesis');
    this.ops.push({ ...body, prevHash: prev, hash: sha256Hex(`${prev}|${canonicalStringify(body)}`) });
  }

  verifyOps() {
    let prev = sha256Hex('ops-genesis');
    for (const e of this.ops) {
      const { prevHash, hash, ...body } = e;
      if (prevHash !== prev || sha256Hex(`${prev}|${canonicalStringify(body)}`) !== hash) return { ok: false, brokenAt: e.seq };
      prev = hash;
    }
    return { ok: true, brokenAt: null };
  }

  exportOps(actor) {
    if (!this.can(actor, 'readOps')) return fail('FORBIDDEN', 'Role may not read the operations log.');
    return { ok: true, entries: this.ops.map((e) => ({ ...e })), chain: this.verifyOps() };
  }

  notify(projectId, template, seq) {
    this.outboxSeq += 1;
    this.outbox.push({ id: `n-${this.outboxSeq}`, projectId, template, seq, delivered: false });
  }

  pullNotifications(limit = 50) { return this.outbox.filter((n) => !n.delivered).slice(0, limit).map((n) => ({ ...n })); }

  ackNotifications(ids) {
    const set = new Set(ids);
    let count = 0;
    for (const n of this.outbox) if (set.has(n.id) && !n.delivered) { n.delivered = true; count += 1; }
    return { ok: true, acknowledged: count };
  }

  /* ---- the append pipeline ---- */

  commit(actor, permission, projectId, type, body, { idempotencyKey, confidentiality, pre } = {}) {
    if (!this.can(actor, permission)) return fail('FORBIDDEN', 'Role may not perform this action.');
    if (typeof projectId !== 'string' || !PROJECT_RE.test(projectId)) return fail('INVALID_INPUT', 'projectId has an invalid format.');
    const project = this.projects.get(projectId);
    if (type !== 'PROJECT_OPENED' && !project) return fail('UNKNOWN_PROJECT', 'No such project.');
    if (type === 'PROJECT_OPENED' && project) return fail('ALREADY_EXISTS', 'Project already exists.');
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(idempotencyKey)) return fail('INVALID_INPUT', 'idempotencyKey must be 8-64 URL-safe characters.');
    if (!isObj(body)) return fail('INVALID_INPUT', 'Request body is required.');

    const conf = confidentiality === undefined ? DEFAULT_CONF[type] : confidentiality;
    if (!Object.prototype.hasOwnProperty.call(CONF_RANK, conf)) return fail('INVALID_INPUT', 'confidentiality must be PUBLIC, RESTRICTED or CONFIDENTIAL.');
    if (CONF_RANK[conf] < CONF_RANK[DEFAULT_CONF[type]]) return fail('INVALID_INPUT', `confidentiality cannot be lower than ${DEFAULT_CONF[type]} for ${type}.`);

    const digest = sha256Hex(canonicalStringify({ projectId, type, body, conf }));
    const idemKey = `${actor.id}|${idempotencyKey}`;
    const prior = this.idempotency.get(idemKey);
    if (prior) {
      if (prior.digest !== digest) return fail('IDEMPOTENCY_CONFLICT', 'Key reused with different content.');
      return { ok: true, duplicate: true, seq: prior.seq, hash: prior.hash };
    }

    const ctx = { project: project || { milestones: new Map() }, policy: this.policy, actor, ledger: this };
    const errors = [];
    let payload = VALIDATORS[type](body, ctx, errors);
    if (errors.length) {
      const identifying = errors.some((e) => e.includes('personal data'));
      return fail(identifying ? 'IDENTIFYING_DATA_REJECTED' : 'INVALID_INPUT', 'Validation failed.', { errors });
    }
    if (pre) {
      const r = pre(payload, project);
      if (r && r.ok === false) return r;
      if (r && r.payload) payload = r.payload;
    }
    if (canonicalStringify(payload).length > this.policy.maxPayloadChars) return fail('PAYLOAD_TOO_LARGE', 'Payload is too large.');
    if (project && project.events.length >= this.policy.maxEventsPerProject) return fail('LEDGER_FULL', 'Project ledger is full.', { retryable: false });

    const events = project ? project.events : [];
    const last = events.length ? events[events.length - 1] : null;
    const at = Math.max(this.now(), last ? Date.parse(last.at) : 0);
    const salt = this.randomHex(16);
    const event = {
      v: LEDGER_SCHEMA_VERSION, projectId, seq: events.length + 1, type, at: iso(at), actorRole: actor.role, actorRef: this.ref(actor),
      confidentiality: conf, payloadDigest: payloadDigestOf(salt, payload), prevHash: last ? last.hash : genesisHash(projectId), policyVersion: POLICY_VERSION,
    };
    event.hash = headerHash(event);
    event.payload = payload;
    event.salt = salt;
    event.erased = false;

    if (this.sink) {
      let stored;
      try { stored = this.sink.append(JSON.parse(JSON.stringify(event))); } catch { stored = false; }
      if (stored === false) return fail('STORE_UNAVAILABLE', 'Persistence failed; nothing was recorded.', { retryable: true });
    }
    return this.accept(project, event, actor, idemKey, digest);
  }

  accept(project, event, actor, idemKey, digest) {
    let p = project;
    if (!p) {
      p = { id: event.projectId, events: [], milestones: new Map(), corrections: new Map(), disputes: new Map(), owner: actor.id, participants: new Map(), authors: new Map() };
      this.projects.set(event.projectId, p);
    }
    p.events.push(event);
    const pl = event.payload;
    if (event.type === 'MILESTONE_DEFINED') p.milestones.set(pl.milestoneId, { defaultTolerancePct: pl.defaultTolerancePct, dependsOn: pl.dependsOn, requiredItems: pl.requiredItems, seq: event.seq });
    if (pl.milestoneId && ['PROGRESS_SUBMITTED', 'INSPECTION_RECORDED', 'MEASUREMENT_RECORDED'].includes(event.type)) {
      const set = p.participants.get(pl.milestoneId) || new Set();
      set.add(actor.id);
      p.participants.set(pl.milestoneId, set);
    }
    if (event.type === 'CORRECTION_RECORDED') p.corrections.set(pl.targetSeq, event.seq);
    if (event.type === 'DISPUTE_RAISED') p.disputes.set(event.seq, { raisedBy: actor.id, resolvedSeq: null });
    if (event.type === 'DISPUTE_RESOLVED') p.disputes.get(pl.disputeSeq).resolvedSeq = event.seq;
    p.authors.set(event.seq, actor.id);
    this.idempotency.set(idemKey, { digest, seq: event.seq, hash: event.hash });
    return { ok: true, duplicate: false, seq: event.seq, hash: event.hash, at: event.at };
  }

  /* ---- public operations ---- */

  openProject({ projectId, title, tenderRef, idempotencyKey }, actor) {
    return this.commit(actor, 'openProject', projectId, 'PROJECT_OPENED', { title, tenderRef }, { idempotencyKey });
  }

  defineMilestone(projectId, body, actor, { idempotencyKey }) {
    return this.commit(actor, 'defineMilestone', projectId, 'MILESTONE_DEFINED', body, { idempotencyKey });
  }

  submitProgress(projectId, body, actor, { idempotencyKey, confidentiality } = {}) {
    return this.commit(actor, 'submitProgress', projectId, 'PROGRESS_SUBMITTED', body, { idempotencyKey, confidentiality });
  }

  recordInspection(projectId, body, actor, { idempotencyKey, confidentiality } = {}) {
    return this.commit(actor, 'recordInspection', projectId, 'INSPECTION_RECORDED', body, { idempotencyKey, confidentiality });
  }

  recordMeasurement(projectId, body, actor, { idempotencyKey, confidentiality } = {}) {
    return this.commit(actor, 'recordMeasurement', projectId, 'MEASUREMENT_RECORDED', body, { idempotencyKey, confidentiality });
  }

  /** Effective payload of an event after corrections, or null if erased. */
  effectivePayload(projectId, seq) {
    const p = this.projects.get(projectId);
    const ev = p && p.events[seq - 1];
    if (!ev || ev.payload === null) return null;
    const cs = p.corrections.get(seq);
    if (cs) {
      const c = p.events[cs - 1];
      if (c && c.payload && c.payload.corrected) return { ...c.payload.corrected };
    }
    return { ...ev.payload };
  }

  /**
   * Advisory assessment for a milestone. Never decides anything.
   * recommendation: RECOMMEND_CERTIFY or REFER_FOR_REVIEW, with plain reasons.
   */
  assessMilestone(projectId, milestoneId) {
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const ms = p.milestones.get(milestoneId);
    if (!ms) return fail('UNKNOWN_MILESTONE', 'No such milestone.');
    const reasons = [];
    let progress = null;
    let inspection = null;
    const measures = new Map();
    let erased = 0;
    p.events.forEach((ev) => {
      if (!['PROGRESS_SUBMITTED', 'INSPECTION_RECORDED', 'MEASUREMENT_RECORDED'].includes(ev.type)) return;
      const pl = this.effectivePayload(projectId, ev.seq);
      if (!pl) { if (ev.payload === null) erased += 1; return; }
      if (pl.milestoneId !== milestoneId) return;
      if (ev.type === 'PROGRESS_SUBMITTED') progress = pl.percentComplete;
      if (ev.type === 'INSPECTION_RECORDED') inspection = pl;
      if (ev.type === 'MEASUREMENT_RECORDED') measures.set(pl.item, pl);
    });
    if (progress === null || progress < 100) reasons.push('PROGRESS_NOT_COMPLETE');
    if (!inspection) reasons.push('NO_INSPECTION');
    else if (inspection.outcome === 'FAIL') reasons.push('LATEST_INSPECTION_FAILED');
    else if (inspection.outcome === 'NOT_ACCESSIBLE') reasons.push('LATEST_INSPECTION_NOT_ACCESSIBLE');
    for (const item of ms.requiredItems) if (!measures.has(item)) reasons.push(`MISSING_MEASUREMENT_${item}`);
    for (const [item, m] of measures) if (!m.withinTolerance) reasons.push(`OUT_OF_TOLERANCE_${item}`);
    for (const d of ms.dependsOn) if (this.milestoneStatus(projectId, d).status !== 'CERTIFIED') reasons.push(`DEPENDENCY_NOT_CERTIFIED_${d}`);
    const open = this.openDisputes(projectId, milestoneId);
    if (open.length) reasons.push('OPEN_DISPUTE');
    return {
      ok: true,
      milestoneId,
      recommendation: reasons.length ? 'REFER_FOR_REVIEW' : 'RECOMMEND_CERTIFY',
      reasons,
      openDisputes: open,
      erasedEvidenceEvents: erased,
      note: 'Advisory only. The project authority decides, and anyone can raise a concern.',
    };
  }

  openDisputes(projectId, milestoneId) {
    const p = this.projects.get(projectId);
    const out = [];
    for (const [seq, d] of p.disputes) {
      if (d.resolvedSeq) continue;
      const ev = p.events[seq - 1];
      if (!milestoneId || (ev.payload && ev.payload.milestoneId === milestoneId)) out.push(seq);
    }
    return out;
  }

  /** CERTIFIED, RETURNED_FOR_REWORK, CERTIFIED_STALE (changed after decision) or NOT_DECIDED. */
  milestoneStatus(projectId, milestoneId) {
    const p = this.projects.get(projectId);
    let decisionEv = null;
    for (const ev of p.events) if (ev.type === 'MILESTONE_DECISION' && ev.payload && ev.payload.milestoneId === milestoneId) decisionEv = ev;
    if (!decisionEv) return { status: 'NOT_DECIDED', seq: null };
    let status = decisionEv.payload.decision;
    if (status === 'CERTIFIED') {
      for (const ev of p.events) {
        if (ev.seq <= decisionEv.seq) continue;
        if (['PROGRESS_SUBMITTED', 'INSPECTION_RECORDED', 'MEASUREMENT_RECORDED'].includes(ev.type) && ev.payload && ev.payload.milestoneId === milestoneId) status = 'CERTIFIED_STALE';
        if (ev.type === 'CORRECTION_RECORDED' && ev.payload) {
          const t = p.events[ev.payload.targetSeq - 1];
          if (t && t.payload && t.payload.milestoneId === milestoneId) status = 'CERTIFIED_STALE';
        }
      }
    }
    return { status, seq: decisionEv.seq };
  }

  decideMilestone(projectId, body, actor, { idempotencyKey } = {}) {
    const pre = (payload, project) => {
      const a = this.assessMilestone(projectId, payload.milestoneId);
      if (!a.ok) return a;
      const set = project.participants.get(payload.milestoneId);
      if (set && set.has(actor.id)) return fail('SEPARATION_OF_DUTIES', 'Decider took part in this milestone.');
      const against = payload.decision === 'CERTIFIED' && a.recommendation !== 'RECOMMEND_CERTIFY';
      if (against && !payload.overrideReason) return fail('OVERRIDE_REASON_REQUIRED', 'Checks advise against certification.', { reasons: a.reasons });
      const clean = { ...payload, advisory: { recommendation: a.recommendation, reasons: a.reasons }, override: against };
      if (!against) delete clean.overrideReason;
      return { ok: true, payload: clean };
    };
    const r = this.commit(actor, 'decide', projectId, 'MILESTONE_DECISION', body, { idempotencyKey, pre });
    if (r.ok && !r.duplicate) {
      const ev = this.projects.get(projectId).events[r.seq - 1];
      if (ev.payload.override) this.op('OPERATOR_OVERRIDE', actor, `${projectId}#${r.seq}`, { milestoneId: ev.payload.milestoneId, reasons: ev.payload.advisory.reasons });
      this.notify(projectId, ev.payload.decision === 'CERTIFIED' ? 'MILESTONE_CERTIFIED' : 'MILESTONE_RETURNED', r.seq);
    }
    return r;
  }

  correctEvent(projectId, body, actor, { idempotencyKey } = {}) {
    const pre = (payload, project) => {
      const target = project.events[payload.targetSeq - 1];
      if (!target) return fail('UNKNOWN_EVENT', 'No such event.');
      if (!CORRECTABLE.includes(target.type)) return fail('CORRECTION_NOT_ALLOWED', 'Event type cannot be corrected.');
      if (target.payload === null) return fail('CORRECTION_NOT_ALLOWED', 'The payload was erased.');
      const author = project.authors.get(target.seq);
      const byOther = author !== actor.id;
      if (byOther && actor.role !== 'project_authority') return fail('NOT_TARGET_AUTHOR', 'Only the author or the project authority may correct.');
      const current = this.effectivePayload(projectId, target.seq);
      const allowed = Object.keys(target.payload).filter((k) => !['milestoneId', 'deviationPct', 'withinTolerance'].includes(k));
      const badKeys = Object.keys(payload.replacement).filter((k) => !allowed.includes(k));
      if (badKeys.length) return fail('INVALID_INPUT', 'Replacement has fields that cannot change.', { errors: [`cannot change: ${badKeys.join(', ')}`] });
      const merged = { ...current, ...payload.replacement };
      delete merged.deviationPct;
      delete merged.withinTolerance;
      const errors = [];
      const ctx = { project, policy: this.policy, actor, ledger: this };
      const corrected = VALIDATORS[target.type](merged, ctx, errors);
      if (errors.length) return fail(errors.some((e) => e.includes('personal data')) ? 'IDENTIFYING_DATA_REJECTED' : 'INVALID_INPUT', 'Corrected values are not valid.', { errors });
      const changed = Object.keys(payload.replacement).filter((k) => canonicalStringify(current[k]) !== canonicalStringify(corrected[k]));
      return { ok: true, payload: { targetSeq: payload.targetSeq, targetType: target.type, reasonCode: payload.reasonCode, explanation: payload.explanation, changedFields: changed.sort(), byOtherParty: byOther, corrected } };
    };
    const targetConf = this.projects.get(projectId)?.events[body && body.targetSeq - 1]?.confidentiality;
    const r = this.commit(actor, 'correct', projectId, 'CORRECTION_RECORDED', body, { idempotencyKey, confidentiality: targetConf, pre });
    if (r.ok && !r.duplicate) {
      const ev = this.projects.get(projectId).events[r.seq - 1];
      if (ev.payload.byOtherParty) {
        this.op('OPERATOR_OVERRIDE', actor, `${projectId}#${r.seq}`, { correctedSeq: ev.payload.targetSeq, reasonCode: ev.payload.reasonCode });
        this.notify(projectId, 'ENTRY_CORRECTED_BY_AUTHORITY', r.seq);
      }
    }
    return r;
  }

  raiseDispute(projectId, body, actor, { idempotencyKey, confidentiality } = {}) {
    const pre = (payload, project) => {
      const target = project.events[payload.targetSeq - 1];
      if (!target) return fail('UNKNOWN_EVENT', 'No such event.');
      let open = 0;
      for (const d of project.disputes.values()) if (d.raisedBy === actor.id && !d.resolvedSeq) open += 1;
      if (open >= this.policy.maxOpenDisputesPerActor) return fail('TOO_MANY_OPEN_DISPUTES', 'Open concern limit reached.');
      const eff = this.effectivePayload(projectId, target.seq);
      return { ok: true, payload: { ...payload, milestoneId: eff && eff.milestoneId ? eff.milestoneId : null } };
    };
    const r = this.commit(actor, 'raiseDispute', projectId, 'DISPUTE_RAISED', body, { idempotencyKey, confidentiality, pre });
    if (r.ok && !r.duplicate) this.notify(projectId, 'CONCERN_RECEIVED', r.seq);
    return r;
  }

  resolveDispute(projectId, body, actor, { idempotencyKey } = {}) {
    const pre = (payload, project) => {
      const d = project.disputes.get(payload.disputeSeq);
      if (!d) return fail('UNKNOWN_EVENT', 'No such concern.');
      if (d.resolvedSeq) return fail('DISPUTE_CLOSED', 'Concern is already resolved.');
      if (payload.resolution === 'WITHDRAWN') {
        if (d.raisedBy !== actor.id) return fail('NOT_RAISER', 'Only the raiser can withdraw.');
        return { ok: true };
      }
      if (actor.role === 'public' || actor.role === 'contractor') return fail('FORBIDDEN', 'Role may not resolve concerns.');
      const raised = project.events[payload.disputeSeq - 1];
      const targetAuthor = project.authors.get(raised.payload.targetSeq);
      if (d.raisedBy === actor.id || targetAuthor === actor.id) return fail('CONFLICT_OF_INTEREST', 'Resolver is involved.');
      return { ok: true };
    };
    const r = this.commit(actor, 'resolveDispute', projectId, 'DISPUTE_RESOLVED', body, { idempotencyKey, pre });
    if (r.ok && !r.duplicate) this.notify(projectId, 'CONCERN_RESOLVED', r.seq);
    return r;
  }

  /* ---- reading ---- */

  canRead(actor, confidentiality) {
    const rank = isObj(actor) && READ_RANK[actor.role] !== undefined ? READ_RANK[actor.role] : 0;
    if (confidentiality === 'PUBLIC') return true;
    if (confidentiality === 'RESTRICTED') return rank >= 1;
    return rank >= 2;
  }

  view(ev, actor) {
    const base = { v: ev.v, projectId: ev.projectId, seq: ev.seq, type: ev.type, at: ev.at, actorRole: ev.actorRole, actorRef: ev.actorRef, confidentiality: ev.confidentiality, payloadDigest: ev.payloadDigest, prevHash: ev.prevHash, policyVersion: ev.policyVersion, hash: ev.hash };
    if (ev.payload !== null && this.canRead(actor, ev.confidentiality)) return { ...base, payload: JSON.parse(JSON.stringify(ev.payload)), salt: ev.salt, redacted: false, erased: false };
    return { ...base, payload: null, salt: null, redacted: ev.payload !== null, erased: ev.payload === null };
  }

  /** Events as this actor may see them. Redacted events keep their digests so the chain still verifies. */
  exportEvents(projectId, actor = { id: 'anonymous', role: 'public' }) {
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const events = p.events.map((ev) => this.view(ev, actor));
    const restricted = events.filter((e) => !e.redacted && e.confidentiality !== 'PUBLIC').length;
    if (restricted) this.op('RESTRICTED_READ', actor, projectId, { events: restricted });
    return { ok: true, projectId, events, chain: verifyChain(events, { projectId }) };
  }

  /** Corrected view with the history of changes, for UI and screen readers. */
  timeline(projectId, actor = { id: 'anonymous', role: 'public' }) {
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const lines = p.events.map((ev) => {
      const readable = this.canRead(actor, ev.confidentiality) && ev.payload !== null;
      const when = ev.at.slice(0, 10);
      let summary = 'details are not available to your role';
      if (ev.payload === null) summary = 'details were erased after the retention period; the record of the entry remains';
      else if (readable) summary = this.describe(ev, this.effectivePayload(projectId, ev.seq) || ev.payload, p);
      const corrected = p.corrections.has(ev.seq) ? ' (corrected later, see entry ' + p.corrections.get(ev.seq) + ')' : '';
      const text = `Entry ${ev.seq}, ${when}: ${ev.type.toLowerCase().replace(/_/g, ' ')} by ${ev.actorRole.replace(/_/g, ' ')}: ${summary}${corrected}.`;
      return { seq: ev.seq, type: ev.type, at: ev.at, text, screenReaderText: text };
    });
    return { ok: true, projectId, lines, manualFallback: 'Ask the works office for the printed ledger sheet; every entry has a short code you can compare.' };
  }

  describe(ev, pl, p) {
    switch (ev.type) {
      case 'PROJECT_OPENED': return `project opened: ${pl.title}`;
      case 'MILESTONE_DEFINED': return `milestone ${pl.milestoneId} defined: ${pl.title}`;
      case 'PROGRESS_SUBMITTED': return `milestone ${pl.milestoneId} reported ${pl.percentComplete} percent complete`;
      case 'INSPECTION_RECORDED': return `milestone ${pl.milestoneId} inspection outcome ${pl.outcome.toLowerCase().replace(/_/g, ' ')}`;
      case 'MEASUREMENT_RECORDED': return `milestone ${pl.milestoneId} measurement of ${pl.item} is ${pl.deviationPct} percent from design, ${pl.withinTolerance ? 'within' : 'outside'} the ${pl.tolerancePct} percent tolerance`;
      case 'MILESTONE_DECISION': return `milestone ${pl.milestoneId} decision ${pl.decision.toLowerCase().replace(/_/g, ' ')}${pl.override ? ' with a recorded override reason' : ''}`;
      case 'CORRECTION_RECORDED': return `entry ${pl.targetSeq} corrected, reason ${pl.reasonCode.toLowerCase().replace(/_/g, ' ')}`;
      case 'DISPUTE_RAISED': return `concern raised about entry ${pl.targetSeq}, category ${pl.category.toLowerCase().replace(/_/g, ' ')}`;
      case 'DISPUTE_RESOLVED': return `concern ${pl.disputeSeq} resolved as ${pl.resolution.toLowerCase().replace(/_/g, ' ')}`;
      case 'PAYLOAD_ERASED': return `${pl.count} entries had their details erased under the retention rule`;
      default: return p ? 'entry recorded' : '';
    }
  }

  /** Short paper sheet for the manual fallback: seq, date, type, first 8 hash characters. */
  paperSheet(projectId) {
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const rows = p.events.map((e) => `${String(e.seq).padStart(4, '0')} ${e.at.slice(0, 10)} ${e.type} ${e.hash.slice(0, 8)}`);
    return { ok: true, projectId, rows, footer: `Entries: ${rows.length}. Head code: ${p.events[p.events.length - 1].hash.slice(0, 16)}. Compare with the published checkpoint.` };
  }

  /* ---- checkpoints ---- */

  checkpoint(projectId, actor) {
    if (!this.can(actor, 'checkpoint')) return fail('FORBIDDEN', 'Role may not publish checkpoints.');
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const t = this.now();
    const key = this.keyRing && this.keyRing.signingKey(t);
    if (!key) return fail('SIGNING_UNAVAILABLE', 'No valid signing key. Publish the head code on paper and retry later.', { retryable: true });
    const body = { v: CHECKPOINT_VERSION, projectId, count: p.events.length, headHash: p.events[p.events.length - 1].hash, merkleRoot: merkleRoot(p.events.map((e) => e.hash)), at: iso(t), keyId: key.id, policyVersion: POLICY_VERSION };
    this.op('CHECKPOINT_PUBLISHED', actor, projectId, { count: body.count, keyId: key.id });
    return { ok: true, checkpoint: { ...body, signature: macHex(key.secret, canonicalStringify(body)) } };
  }

  /* ---- retention ---- */

  /** Erases payloads of restricted and confidential events past retention. Header and digest stay, so the chain still verifies. */
  applyRetention(projectId, actor) {
    if (!this.can(actor, 'retention')) return fail('FORBIDDEN', 'Role may not run retention.');
    const p = this.projects.get(projectId);
    if (!p) return fail('UNKNOWN_PROJECT', 'No such project.');
    const t = this.now();
    const open = new Set(this.openDisputes(projectId).flatMap((d) => [d, p.events[d - 1].payload.targetSeq]));
    const erase = [];
    for (const ev of p.events) {
      const days = this.policy.retentionDays[ev.confidentiality];
      if (!days || ev.payload === null || open.has(ev.seq)) continue;
      if (t - Date.parse(ev.at) > days * DAY_MS) erase.push(ev.seq);
    }
    if (!erase.length) return { ok: true, erased: 0, seqs: [] };
    const res = this.commit(actor, 'retention', projectId, 'PAYLOAD_ERASED', { count: erase.length, seqsDigest: sha256Hex(canonicalStringify(erase)) }, { idempotencyKey: `ret-${sha256Hex(`${projectId}|${p.events.length}`).slice(0, 16)}`, pre: (payload) => ({ ok: true, payload }) });
    if (!res.ok) return res;
    for (const seq of erase) {
      const ev = p.events[seq - 1];
      ev.payload = null;
      ev.salt = null;
      ev.erased = true;
    }
    this.op('RETENTION_ERASURE', actor, projectId, { count: erase.length });
    return { ok: true, erased: erase.length, seqs: erase, eventSeq: res.seq };
  }
}

/** Convenience check that a revealed payload and salt match a published digest. */
export function verifyRevealedPayload(event, payload, salt) {
  return isObj(event) && payloadDigestOf(salt, payload) === event.payloadDigest;
}
