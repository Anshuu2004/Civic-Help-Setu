/**
 * Participatory budget secret-ballot engine (#2760)
 *
 * A pure, in-process, dependency-free engine for a community-budget proposal
 * vote with municipal eligibility rules, a secret ballot, one-response controls,
 * an offline route, an independent audit and a recount process.
 *
 * How the secrecy and one-response controls work
 *  - Eligibility is checked against a commitment of a voter record, never a name
 *    or ID number. A voter record can be issued one credential, once.
 *  - Credentials are drawn from a pre-shuffled pool of random slips. The registry
 *    only stores "issued", so no table links a voter to a credential.
 *  - A ballot is an approval set. The voter client splits each 0/1 value into
 *    additive shares, one vector per trustee. No single trustee, and not the
 *    ballot box, sees a ballot. Only the sums are combined at the end.
 *  - A spent-credential nullifier stops a second ballot from the same slip.
 *  - A public bulletin board lists receipts in sorted order with a Merkle root, so
 *    a voter can check that their ballot is counted without revealing it.
 *  - A recount recomputes sums from the stored shares and checks them against the
 *    published digests.
 *
 * Honest limits (see the doc): there are no zero-knowledge range proofs, so a
 * modified client could send a ballot that is not 0/1; the engine bounds the
 * aggregate and flags impossible totals for human review, but cannot catch a
 * small inflation. If all trustees collude they can open every ballot. Use the
 * output as an advisory recommendation for the municipal body.
 *
 * Distinct from commitRevealBallotService (non-binding polls where a voter reveals
 * the choice) and wardBudgetService. Nothing existing is changed and nothing
 * imports this module yet.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const ENGINE_VERSION = 'pbsb-1';
export const POLICY_VERSION = 'pb-vote-policy-2026.12.1';
export const PRIME = 2147483647;

export const PHASES = Object.freeze({
  SETUP: 'SETUP',
  REGISTRATION: 'REGISTRATION',
  VOTING: 'VOTING',
  CLOSED: 'CLOSED',
  TALLIED: 'TALLIED',
  CERTIFIED: 'CERTIFIED',
});
const PHASE_ORDER = [PHASES.SETUP, PHASES.REGISTRATION, PHASES.VOTING, PHASES.CLOSED, PHASES.TALLIED, PHASES.CERTIFIED];

export const ROLES = Object.freeze({
  ELECTION_ADMIN: 'election_admin',
  REGISTRAR: 'registrar',
  SUPERVISOR: 'registrar_supervisor',
  TRUSTEE: 'trustee',
  AUDITOR: 'auditor',
  VOTER: 'voter',
});

const PERMISSIONS = Object.freeze({
  admin: ['election_admin'],
  register: ['registrar'],
  supervise: ['registrar_supervisor'],
  trustee: ['trustee'],
  audit: ['auditor'],
  appeal: ['voter', 'registrar'],
  object: ['voter', 'auditor', 'registrar', 'registrar_supervisor', 'election_admin', 'trustee'],
});

export const ELIGIBILITY_CLAIMS = Object.freeze(['wardResident', 'meetsAgeRule', 'notRegisteredElsewhere']);
export const DEFAULT_POLICY = Object.freeze({
  minTrustees: 3,
  maxTrustees: 7,
  maxProposals: 40,
  timeBucketMinutes: 60,
  reprintWindowMinutes: 10,
  appealDays: 30,
  minOfflineBoxSize: 10,
  maxFailedCredentialAttemptsPerBucket: 20,
  closeMarginPct: 1,
  retentionDaysAfterCertification: 180,
});

const MIN = 60000;
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPrintable = (s) => /^[\x20-\x7e]*$/.test(s);
const HEX64 = /^[0-9a-f]{64}$/;
const CRED_RE = /^[0-9a-f]{32}$/;

const EXPLAIN = Object.freeze({
  FORBIDDEN: ['Your role may not do this.', 'Ask an election official, or use the paper route at the ward office.'],
  INVALID_INPUT: ['Some fields are missing or in the wrong format.', 'Fix the listed fields and send again.'],
  WRONG_PHASE: ['This step is not open right now.', 'Check the dates on the notice board or ask the ward office.'],
  VOTING_CLOSED: ['Voting is not open at this time.', 'Check the voting dates. The paper route runs on the same dates.'],
  INVALID_CREDENTIAL: ['The voting slip code was not recognised.', 'Check the code on your slip. If it still fails, go to the ward office for help. Nothing was counted.'],
  ALREADY_VOTED: ['A ballot from this slip is already counted.', 'Each slip counts once. If you did not vote, tell an election official.'],
  ALREADY_ISSUED: ['A voting slip was already issued for this record.', 'Ask the registrar. A lost slip may be replaced at the supervised paper station.'],
  NOT_ELIGIBLE_YET: ['Eligibility for this record has not been confirmed.', 'A registrar will review it. You can appeal a refusal.'],
  NEEDS_REVIEW: ['A person must review this record before a slip is issued.', 'A supervisor will decide and give you a reason. You can appeal.'],
  SEPARATION_OF_DUTIES: ['The same person cannot take two linked decisions.', 'Another officer must act.'],
  TRUSTEE_UNAVAILABLE: ['The ballot could not be stored safely. It was not counted.', 'Try again shortly. The same slip can be used again.'],
  OFFLINE_BOX_TOO_SMALL: ['This paper box is too small to count without revealing how people voted.', 'Combine it with another box and count them together.'],
  POOL_EMPTY: ['No more voting slips are available.', 'Ask the election admin to generate more slips before issuing.'],
  OBJECTION_OPEN: ['An objection is still open.', 'Resolve it, or certify with a written reason.'],
  RECOUNT_REQUIRED: ['A recount is needed before certification.', 'An auditor should run the recount.'],
  INTEGRITY_ALERT: ['The totals are not consistent.', 'A human review and a paper recount are required. No result is published.'],
});

function fail(code, message, extra = {}) {
  const [explanation, nextStep] = EXPLAIN[code] || ['The request could not be completed.', 'Retry or use the manual route.'];
  return { ok: false, code, message, explanation, nextStep, ...extra };
}

function defaultRandomInt(max) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('randomInt must be provided when Web Crypto is unavailable');
  if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) throw new Error('max out of range');
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do { c.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}

/* ------------------------------------------------------------------ */
/* Voter client helper: split a ballot into additive shares             */
/* ------------------------------------------------------------------ */

/**
 * Runs on the voter device. Returns one vector of shares per trustee.
 * Adding the vectors modulo PRIME gives the 0/1 ballot vector.
 */
export function buildBallotShares({ approvals, proposalIds, trusteeCount, maxApprovals, randomInt = defaultRandomInt }) {
  if (!Array.isArray(proposalIds) || !proposalIds.length) throw new Error('proposalIds required');
  if (!Array.isArray(approvals)) throw new Error('approvals must be a list');
  if (!Number.isInteger(trusteeCount) || trusteeCount < 2 || trusteeCount > 16) throw new Error('trusteeCount out of range');
  const set = new Set(approvals);
  if (set.size !== approvals.length) throw new Error('duplicate approval');
  if (approvals.some((a) => !proposalIds.includes(a))) throw new Error('unknown proposal');
  if (set.size > maxApprovals) throw new Error('too many approvals');
  const shares = Array.from({ length: trusteeCount }, () => new Array(proposalIds.length).fill(0));
  proposalIds.forEach((id, j) => {
    let sum = 0;
    for (let t = 0; t < trusteeCount - 1; t += 1) {
      const r = randomInt(PRIME);
      shares[t][j] = r;
      sum = (sum + r) % PRIME;
    }
    const value = set.has(id) ? 1 : 0;
    shares[trusteeCount - 1][j] = (((value - sum) % PRIME) + PRIME) % PRIME;
  });
  return shares;
}

/* ------------------------------------------------------------------ */
/* Trustee ledger: holds one share vector per ballot                    */
/* ------------------------------------------------------------------ */

export class TrusteeLedger {
  constructor(id, width) {
    this.id = id;
    this.width = width;
    this.shares = new Map();
    this.acc = new Array(width).fill(0);
    this.failing = false;
  }

  accept(receiptId, vector) {
    if (this.failing) throw new Error('trustee offline');
    if (this.shares.has(receiptId)) return;
    this.shares.set(receiptId, vector.slice());
    for (let j = 0; j < this.width; j += 1) this.acc[j] = (this.acc[j] + vector[j]) % PRIME;
  }

  remove(receiptId) {
    const v = this.shares.get(receiptId);
    if (!v) return;
    this.shares.delete(receiptId);
    for (let j = 0; j < this.width; j += 1) this.acc[j] = (((this.acc[j] - v[j]) % PRIME) + PRIME) % PRIME;
  }

  digestOf(receiptId) {
    const v = this.shares.get(receiptId);
    return v ? sha256Hex(`${this.id}|${receiptId}|${v.join(',')}`) : null;
  }

  partial() {
    return { trusteeId: this.id, ballotCount: this.shares.size, sums: this.acc.slice() };
  }

  /** Recomputes sums from the stored vectors, independently of the running accumulator. */
  recompute() {
    const sums = new Array(this.width).fill(0);
    for (const v of this.shares.values()) for (let j = 0; j < this.width; j += 1) sums[j] = (sums[j] + v[j]) % PRIME;
    return { trusteeId: this.id, ballotCount: this.shares.size, sums };
  }

  erase() { this.shares.clear(); }
}

/* ------------------------------------------------------------------ */
/* Merkle helpers                                                       */
/* ------------------------------------------------------------------ */

const leaf = (x) => sha256Hex(`L|${x}`);
const node = (l, r) => sha256Hex(`N|${l}|${r}`);

export function merkleRoot(items) {
  if (!items.length) return sha256Hex('N|empty');
  let level = items.map(leaf);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(node(level[i], level[i + 1] ?? level[i]));
    level = next;
  }
  return level[0];
}

export function merkleProof(items, index) {
  const proof = [];
  let level = items.map(leaf);
  let i = index;
  while (level.length > 1) {
    const sib = i % 2 === 0 ? (level[i + 1] ?? level[i]) : level[i - 1];
    proof.push({ hash: sib, left: i % 2 === 1 });
    const next = [];
    for (let j = 0; j < level.length; j += 2) next.push(node(level[j], level[j + 1] ?? level[j]));
    level = next;
    i = Math.floor(i / 2);
  }
  return proof;
}

export function verifyMerkleProof(item, proof, root) {
  let h = leaf(item);
  for (const step of proof) h = step.left ? node(step.hash, h) : node(h, step.hash);
  return h === root;
}

/* ------------------------------------------------------------------ */
/* Allocation rule (advisory)                                           */
/* ------------------------------------------------------------------ */

/**
 * Greedy approval rule with skip. Proposals are ordered by approvals, then lower
 * cost, then id. A proposal is funded if it meets the support floor and fits the
 * remaining budget; otherwise it is skipped and the next one is tried.
 */
export function allocate({ proposals, approvals, ballots, budgetUnits, minApprovalShare, closeMarginPct }) {
  const rows = proposals.map((p) => ({ id: p.id, costUnits: p.costUnits, approvals: approvals[p.id] || 0 }));
  rows.sort((a, b) => b.approvals - a.approvals || a.costUnits - b.costUnits || (a.id < b.id ? -1 : 1));
  const floor = Math.ceil(ballots * minApprovalShare);
  let remaining = budgetUnits;
  const funded = [];
  const skipped = [];
  for (const r of rows) {
    if (ballots > 0 && r.approvals >= Math.max(floor, 1) && r.costUnits <= remaining) {
      funded.push(r.id);
      remaining -= r.costUnits;
    } else {
      skipped.push({ id: r.id, reason: r.approvals < Math.max(floor, 1) ? 'BELOW_SUPPORT_FLOOR' : 'DOES_NOT_FIT_REMAINING_BUDGET' });
    }
  }
  const slack = Math.max(1, Math.floor((ballots * closeMarginPct) / 100));
  const fundedRows = rows.filter((r) => funded.includes(r.id));
  const unfundedRows = rows.filter((r) => !funded.includes(r.id) && r.approvals >= Math.max(floor, 1));
  const close = fundedRows.some((f) => unfundedRows.some((u) => Math.abs(f.approvals - u.approvals) <= slack));
  return { ranking: rows, funded, skipped, remainingUnits: remaining, supportFloor: floor, recountRecommended: close };
}

/* ------------------------------------------------------------------ */
/* Election                                                             */
/* ------------------------------------------------------------------ */

export class PbElection {
  constructor({
    electionId, wardCode, proposals, budgetUnits, maxApprovals, trusteeIds, votingOpensAt, votingClosesAt,
    minApprovalShare = 0.05, now = Date.now, randomInt = defaultRandomInt, randomHex = null, trustees = null, policy = {},
  } = {}) {
    if (!/^PB-[A-Z0-9-]{3,24}$/.test(electionId || '')) throw new Error('electionId must look like PB-XXXX');
    if (!/^[A-Z0-9-]{2,16}$/.test(wardCode || '')) throw new Error('wardCode must be 2-16 chars of A-Z, 0-9, -');
    this.policy = { ...DEFAULT_POLICY, ...policy };
    if (!Array.isArray(proposals) || proposals.length < 2 || proposals.length > this.policy.maxProposals) throw new Error('proposals must be 2..maxProposals');
    const ids = new Set();
    for (const p of proposals) {
      if (!isObj(p) || !/^P-[A-Z0-9-]{2,16}$/.test(p.id || '') || ids.has(p.id)) throw new Error('proposal ids must be unique and look like P-XXX');
      if (typeof p.title !== 'string' || !isPrintable(p.title) || p.title.length < 3 || p.title.length > 100) throw new Error('proposal title must be 3-100 ASCII characters');
      if (!Number.isInteger(p.costUnits) || p.costUnits < 1) throw new Error('proposal costUnits must be a positive integer');
      ids.add(p.id);
    }
    if (!Number.isInteger(budgetUnits) || budgetUnits < 1) throw new Error('budgetUnits must be a positive integer');
    if (!Number.isInteger(maxApprovals) || maxApprovals < 1 || maxApprovals > proposals.length) throw new Error('maxApprovals must be between 1 and the number of proposals');
    if (!Array.isArray(trusteeIds) || trusteeIds.length < this.policy.minTrustees || trusteeIds.length > this.policy.maxTrustees || new Set(trusteeIds).size !== trusteeIds.length) throw new Error('trusteeIds must be unique and within the policy range');
    if (!Number.isFinite(votingOpensAt) || !Number.isFinite(votingClosesAt) || votingClosesAt <= votingOpensAt) throw new Error('voting window is invalid');
    if (typeof minApprovalShare !== 'number' || minApprovalShare < 0 || minApprovalShare > 0.5) throw new Error('minApprovalShare must be 0..0.5');
    this.electionId = electionId;
    this.wardCode = wardCode;
    this.proposals = proposals.map((p) => ({ id: p.id, title: p.title, costUnits: p.costUnits }));
    this.proposalIds = this.proposals.map((p) => p.id);
    this.budgetUnits = budgetUnits;
    this.maxApprovals = maxApprovals;
    this.minApprovalShare = minApprovalShare;
    this.votingOpensAt = votingOpensAt;
    this.votingClosesAt = votingClosesAt;
    this.clock = now;
    this.randomInt = randomInt;
    this.randomHex = randomHex || ((bytes) => Array.from({ length: bytes }, () => randomInt(256).toString(16).padStart(2, '0')).join(''));
    this.trusteeIds = trusteeIds.slice();
    this.trustees = trustees || trusteeIds.map((id) => new TrusteeLedger(id, this.proposals.length));
    this.phase = PHASES.SETUP;
    this.pool = [];
    this.validCredentials = new Set();
    this.spent = new Map();
    this.board = new Map();
    this.eligibility = new Map();
    this.transient = new Map();
    this.partials = new Map();
    this.offlineBoxes = [];
    this.objections = new Map();
    this.audit = [];
    this.outbox = [];
    this.outboxSeq = 0;
    this.failedBuckets = new Map();
    this.issuedBuckets = new Map();
    this.castBuckets = new Map();
    this.result = null;
    this.recountResult = null;
    this.certifiedAt = null;
    this.certification = null;
    this.erased = false;
    this.record('ELECTION_CREATED', null, this.electionId, { wardCode, proposals: this.proposals.length, trustees: this.trusteeIds.length, maxApprovals, budgetUnits, engine: ENGINE_VERSION });
  }

  now() { return typeof this.clock === 'function' ? this.clock() : this.clock; }

  can(actor, permission) {
    return isObj(actor) && typeof actor.id === 'string' && actor.id.length > 0 && actor.id.length <= 64 && (PERMISSIONS[permission] || []).includes(actor.role);
  }

  ref(actor) { return `o-${sha256Hex(`${this.electionId}|actor|${actor.id}`).slice(0, 12)}`; }

  bucket(ms = this.now()) {
    const size = this.policy.timeBucketMinutes * MIN;
    return Math.floor(ms / size) * size;
  }

  /* ---- audit chain ---- */

  record(action, actor, target, detail = {}, { coarse = false } = {}) {
    const body = {
      seq: this.audit.length + 1,
      at: iso(coarse ? this.bucket() : this.now()),
      action,
      actorRole: actor ? actor.role : 'system',
      actorRef: actor ? this.ref(actor) : 'system',
      target,
      phase: this.phase,
      policyVersion: POLICY_VERSION,
      detail,
    };
    const prev = this.audit.length ? this.audit[this.audit.length - 1].hash : sha256Hex(`audit|${this.electionId}`);
    this.audit.push({ ...body, prevHash: prev, hash: sha256Hex(`${prev}|${canonicalStringify(body)}`) });
  }

  verifyAuditChain() {
    let prev = sha256Hex(`audit|${this.electionId}`);
    for (const e of this.audit) {
      const { prevHash, hash, ...body } = e;
      if (prevHash !== prev || sha256Hex(`${prev}|${canonicalStringify(body)}`) !== hash) return { ok: false, brokenAt: e.seq };
      prev = hash;
    }
    return { ok: true, brokenAt: null, head: prev };
  }

  exportAudit(actor) {
    if (!this.can(actor, 'audit') && !this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not read the audit trail.');
    return { ok: true, events: this.audit.map((e) => ({ ...e })), chain: this.verifyAuditChain() };
  }

  notify(template, detail = {}) {
    this.outboxSeq += 1;
    this.outbox.push({ id: `n-${this.outboxSeq}`, template, detail, delivered: false });
  }

  pullNotifications(limit = 50) { return this.outbox.filter((n) => !n.delivered).slice(0, limit).map((n) => ({ ...n })); }

  ackNotifications(ids) {
    const set = new Set(ids);
    let count = 0;
    for (const n of this.outbox) if (set.has(n.id) && !n.delivered) { n.delivered = true; count += 1; }
    return { ok: true, acknowledged: count };
  }

  /* ---- phases ---- */

  advance(to, actor, { overrideReason } = {}) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not change the phase.');
    const from = PHASE_ORDER.indexOf(this.phase);
    const target = PHASE_ORDER.indexOf(to);
    if (target !== from + 1 || to === PHASES.TALLIED || to === PHASES.CERTIFIED) return fail('WRONG_PHASE', `Cannot move from ${this.phase} to ${to} this way.`);
    const t = this.now();
    if (to === PHASES.REGISTRATION && this.pool.length === 0) return fail('POOL_EMPTY', 'Generate voting slips before registration.');
    if (to === PHASES.VOTING && t < this.votingOpensAt) return fail('WRONG_PHASE', 'Voting window has not started.');
    if (to === PHASES.CLOSED && t < this.votingClosesAt) {
      if (typeof overrideReason !== 'string' || overrideReason.trim().length < 15 || !isPrintable(overrideReason) || overrideReason.length > 280) return fail('WRONG_PHASE', 'Closing before the end time needs a written reason of 15-280 ASCII characters.');
      this.record('OPERATOR_OVERRIDE', actor, 'close-early', { reason: overrideReason.trim() });
    }
    if (to === PHASES.CLOSED) {
      this.record('SLIPS_ISSUED_SUMMARY', actor, this.electionId, { buckets: this.summarise(this.issuedBuckets) });
      this.record('BALLOTS_ACCEPTED_SUMMARY', actor, this.electionId, { total: this.board.size, buckets: this.summarise(this.castBuckets) });
    }
    this.phase = to;
    this.record('PHASE_CHANGED', actor, to, { from: PHASE_ORDER[from] });
    this.notify(`PHASE_${to}`);
    return { ok: true, phase: this.phase };
  }

  /** Pre-generates shuffled voting slips. Slips are printed or shown once and then forgotten by the pool. */
  generateCredentials(count, actor) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not generate slips.');
    if (this.phase !== PHASES.SETUP && this.phase !== PHASES.REGISTRATION) return fail('WRONG_PHASE', 'Slips can only be generated before voting.');
    if (!Number.isInteger(count) || count < 1 || count > 100000) return fail('INVALID_INPUT', 'count must be 1..100000.');
    const fresh = [];
    for (let i = 0; i < count; i += 1) {
      const credential = this.randomHex(16);
      if (!CRED_RE.test(credential) || this.validCredentials.has(this.credHash(credential))) return fail('INVALID_INPUT', 'Random source returned an unusable value.');
      fresh.push(credential);
    }
    const all = [...this.pool, ...fresh];
    for (let i = all.length - 1; i > 0; i -= 1) {
      const j = this.randomInt(i + 1);
      [all[i], all[j]] = [all[j], all[i]];
    }
    this.pool = all;
    for (const c of fresh) this.validCredentials.add(this.credHash(c));
    this.record('CREDENTIALS_GENERATED', actor, this.electionId, { added: count, poolSize: this.pool.length });
    return { ok: true, poolSize: this.pool.length };
  }

  credHash(c) { return sha256Hex(`cred|${this.electionId}|${c}`); }

  nullifier(c) { return sha256Hex(`null|${this.electionId}|${c}`); }

  /* ---- eligibility ---- */

  submitEligibility(input, actor) {
    if (!this.can(actor, 'register')) return fail('FORBIDDEN', 'Role may not submit eligibility.');
    if (this.phase !== PHASES.REGISTRATION && this.phase !== PHASES.VOTING) return fail('WRONG_PHASE', 'Registration is not open.');
    if (!isObj(input) || typeof input.eligibilityCommitment !== 'string' || !HEX64.test(input.eligibilityCommitment)) return fail('INVALID_INPUT', 'eligibilityCommitment must be 64 hex characters.');
    const claims = input.claims;
    if (!isObj(claims) || Object.keys(claims).length !== ELIGIBILITY_CLAIMS.length || ELIGIBILITY_CLAIMS.some((c) => typeof claims[c] !== 'boolean')) return fail('INVALID_INPUT', `claims must be exactly these booleans: ${ELIGIBILITY_CLAIMS.join(', ')}.`);
    const key = input.eligibilityCommitment;
    const existing = this.eligibility.get(key);
    if (existing) return { ok: true, duplicate: true, status: existing.status };
    const allTrue = ELIGIBILITY_CLAIMS.every((c) => claims[c]);
    const status = allTrue ? 'READY' : 'PENDING_REVIEW';
    this.eligibility.set(key, { status, claims: { ...claims }, submittedBy: actor.id, decidedBy: null, appeal: null, issued: false, appealDeadline: null });
    this.record('ELIGIBILITY_SUBMITTED', actor, `e-${key.slice(0, 8)}`, { status });
    return {
      ok: true, duplicate: false, status,
      advisory: allTrue ? { recommendation: 'RECOMMEND_ELIGIBLE' } : { recommendation: 'REFER_FOR_REVIEW', note: 'Advisory only. A supervisor decides and gives a reason.' },
    };
  }

  decideEligibility({ eligibilityCommitment, decision, reasonCode, explanation }, actor) {
    if (!this.can(actor, 'supervise')) return fail('FORBIDDEN', 'Role may not decide eligibility.');
    const rec = this.eligibility.get(eligibilityCommitment);
    if (!rec) return fail('INVALID_INPUT', 'Unknown eligibility record.');
    if (rec.status !== 'PENDING_REVIEW') return fail('WRONG_PHASE', 'This record is not waiting for review.');
    if (rec.submittedBy === actor.id) return fail('SEPARATION_OF_DUTIES', 'Submitter cannot decide.');
    if (!['ELIGIBLE', 'NOT_ELIGIBLE'].includes(decision)) return fail('INVALID_INPUT', 'decision must be ELIGIBLE or NOT_ELIGIBLE.');
    if (typeof reasonCode !== 'string' || !/^[A-Z][A-Z0-9_]{2,31}$/.test(reasonCode)) return fail('INVALID_INPUT', 'reasonCode must be a code such as ADDRESS_CONFIRMED.');
    if (typeof explanation !== 'string' || !isPrintable(explanation) || explanation.trim().length < 10 || explanation.length > 280) return fail('INVALID_INPUT', 'explanation must be 10-280 ASCII characters.');
    rec.status = decision;
    rec.decidedBy = actor.id;
    rec.reasonCode = reasonCode;
    rec.explanation = explanation.trim();
    if (decision === 'NOT_ELIGIBLE') rec.appealDeadline = this.now() + this.policy.appealDays * DAY;
    this.record('ELIGIBILITY_DECIDED', actor, `e-${eligibilityCommitment.slice(0, 8)}`, { decision, reasonCode });
    return {
      ok: true, status: rec.status, explanation: rec.explanation,
      appeal: decision === 'NOT_ELIGIBLE' ? { until: iso(rec.appealDeadline), note: 'A different officer reviews every appeal. You may also vote at the supervised paper station while the appeal is open.' } : null,
    };
  }

  appealEligibility({ eligibilityCommitment, statement }, actor) {
    if (!this.can(actor, 'appeal')) return fail('FORBIDDEN', 'Role may not file an appeal.');
    const rec = this.eligibility.get(eligibilityCommitment);
    if (!rec || rec.status !== 'NOT_ELIGIBLE') return fail('INVALID_INPUT', 'There is no refusal to appeal.');
    if (this.now() > rec.appealDeadline) return fail('WRONG_PHASE', 'The appeal window has closed.');
    if (rec.appeal) return { ok: true, duplicate: true };
    if (typeof statement !== 'string' || !isPrintable(statement) || statement.trim().length < 10 || statement.length > 400) return fail('INVALID_INPUT', 'statement must be 10-400 ASCII characters.');
    rec.appeal = { statement: statement.trim(), by: actor.id, resolved: null };
    rec.status = 'APPEAL_PENDING';
    this.record('ELIGIBILITY_APPEALED', actor, `e-${eligibilityCommitment.slice(0, 8)}`, {});
    this.notify('APPEAL_RECEIVED');
    return { ok: true, duplicate: false, status: rec.status };
  }

  resolveEligibilityAppeal({ eligibilityCommitment, decision, explanation }, actor) {
    if (!this.can(actor, 'supervise')) return fail('FORBIDDEN', 'Role may not resolve appeals.');
    const rec = this.eligibility.get(eligibilityCommitment);
    if (!rec || rec.status !== 'APPEAL_PENDING') return fail('INVALID_INPUT', 'No appeal is pending.');
    if (actor.id === rec.decidedBy || actor.id === rec.submittedBy) return fail('SEPARATION_OF_DUTIES', 'A different officer must resolve the appeal.');
    if (!['ELIGIBLE', 'NOT_ELIGIBLE'].includes(decision)) return fail('INVALID_INPUT', 'decision must be ELIGIBLE or NOT_ELIGIBLE.');
    if (typeof explanation !== 'string' || !isPrintable(explanation) || explanation.trim().length < 10 || explanation.length > 280) return fail('INVALID_INPUT', 'explanation must be 10-280 ASCII characters.');
    rec.status = decision === 'ELIGIBLE' ? 'ELIGIBLE' : 'NOT_ELIGIBLE_FINAL';
    rec.appeal.resolved = { by: actor.id, decision, explanation: explanation.trim() };
    this.record('APPEAL_RESOLVED', actor, `e-${eligibilityCommitment.slice(0, 8)}`, { decision });
    return { ok: true, status: rec.status, explanation: rec.appeal.resolved.explanation, note: decision === 'NOT_ELIGIBLE' ? 'The supervised paper route remains available for a final review at the ward office.' : undefined };
  }

  /** Voter-facing status text for a record. */
  eligibilityStatus(eligibilityCommitment) {
    const rec = this.eligibility.get(eligibilityCommitment);
    if (!rec) return fail('NOT_ELIGIBLE_YET', 'No record found.');
    const text = {
      READY: 'Your record passed the automatic checks. You can collect a voting slip.',
      ELIGIBLE: 'You are confirmed as eligible. You can collect a voting slip.',
      PENDING_REVIEW: 'A person is reviewing your record. No decision has been made.',
      NOT_ELIGIBLE: `You were marked not eligible. Reason: ${rec.explanation}. You can appeal.`,
      APPEAL_PENDING: 'Your appeal is waiting for a different officer.',
      NOT_ELIGIBLE_FINAL: 'The appeal did not change the decision. You may ask for a final review at the ward office.',
    }[rec.status];
    return { ok: true, status: rec.status, issued: rec.issued, text, screenReaderText: text };
  }

  /* ---- slips ---- */

  /** Counts per time bucket only. Per-ballot and per-slip events are never logged, so the log cannot reveal order. */
  bump(map) {
    const b = this.bucket();
    map.set(b, (map.get(b) || 0) + 1);
  }

  summarise(map) {
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([b, n]) => ({ bucket: iso(b), count: n }));
  }

  purgeTransient() {
    const t = this.now();
    for (const [k, v] of this.transient) if (v.expires <= t) this.transient.delete(k);
  }

  issueCredential(eligibilityCommitment, actor) {
    if (!this.can(actor, 'register')) return fail('FORBIDDEN', 'Role may not issue slips.');
    if (this.phase !== PHASES.REGISTRATION && this.phase !== PHASES.VOTING) return fail('WRONG_PHASE', 'Slips are not being issued now.');
    this.purgeTransient();
    const rec = this.eligibility.get(eligibilityCommitment);
    if (!rec) return fail('NOT_ELIGIBLE_YET', 'No eligibility record.');
    if (rec.issued) return fail('ALREADY_ISSUED', 'A slip was already issued.');
    if (rec.status === 'PENDING_REVIEW' || rec.status === 'APPEAL_PENDING') return fail('NEEDS_REVIEW', 'Review is pending.');
    if (rec.status !== 'READY' && rec.status !== 'ELIGIBLE') return fail('NOT_ELIGIBLE_YET', 'Record is not eligible.');
    if (!this.pool.length) return fail('POOL_EMPTY', 'No slips left.');
    const credential = this.pool.pop();
    rec.issued = true;
    this.transient.set(eligibilityCommitment, { credential, expires: this.now() + this.policy.reprintWindowMinutes * MIN });
    this.bump(this.issuedBuckets);
    return { ok: true, slip: credential, reprintUntil: iso(this.now() + this.policy.reprintWindowMinutes * MIN), note: 'Show the slip once. The registry does not keep which slip you hold.' };
  }

  /** If printing failed, the registrar can reprint the same slip for a short window. Afterwards the link is gone. */
  reprintSlip(eligibilityCommitment, actor) {
    if (!this.can(actor, 'register')) return fail('FORBIDDEN', 'Role may not reprint slips.');
    this.purgeTransient();
    const t = this.transient.get(eligibilityCommitment);
    if (!t) return fail('ALREADY_ISSUED', 'The reprint window has passed.');
    this.record('SLIP_REPRINTED', actor, 'slip', {}, { coarse: true });
    return { ok: true, slip: t.credential };
  }

  /* ---- casting ---- */

  castBallot({ credential, shares } = {}) {
    if (this.phase !== PHASES.VOTING) return fail('VOTING_CLOSED', 'Voting is not open.');
    const t = this.now();
    if (t < this.votingOpensAt || t > this.votingClosesAt) return fail('VOTING_CLOSED', 'Outside the voting window.');
    if (typeof credential !== 'string' || !CRED_RE.test(credential) || !this.validCredentials.has(this.credHash(credential))) {
      const b = this.bucket();
      const n = (this.failedBuckets.get(b) || 0) + 1;
      this.failedBuckets.set(b, n);
      if (n === this.policy.maxFailedCredentialAttemptsPerBucket) {
        this.record('CREDENTIAL_GUESSING_ALERT', null, 'cast', { attempts: n }, { coarse: true });
        this.notify('CREDENTIAL_GUESSING_ALERT');
      }
      return fail('INVALID_CREDENTIAL', 'Unknown slip code.');
    }
    const width = this.proposals.length;
    const T = this.trustees.length;
    const shapeOk = Array.isArray(shares) && shares.length === T && shares.every((v) => Array.isArray(v) && v.length === width && v.every((x) => Number.isInteger(x) && x >= 0 && x < PRIME));
    if (!shapeOk) return fail('INVALID_INPUT', `shares must be ${T} vectors of ${width} integers in [0, ${PRIME}).`);
    const nul = this.nullifier(credential);
    const receiptId = sha256Hex(`rcpt|${this.electionId}|${nul}`).slice(0, 24);
    const digests = shares.map((v, i) => sha256Hex(`${this.trusteeIds[i]}|${receiptId}|${v.join(',')}`));
    const prior = this.spent.get(nul);
    if (prior) {
      if (prior.digests.join() === digests.join()) return { ok: true, duplicate: true, receiptId };
      this.record('DOUBLE_CAST_REFUSED', null, 'cast', {}, { coarse: true });
      return fail('ALREADY_VOTED', 'This slip already counted a ballot.');
    }
    const accepted = [];
    try {
      this.trustees.forEach((tr, i) => { tr.accept(receiptId, shares[i]); accepted.push(tr); });
    } catch {
      for (const tr of accepted) tr.remove(receiptId);
      this.record('TRUSTEE_UNAVAILABLE', null, 'cast', {}, { coarse: true });
      return fail('TRUSTEE_UNAVAILABLE', 'A trustee could not store its share.', { retryable: true });
    }
    this.spent.set(nul, { receiptId, digests });
    const commitment = sha256Hex(canonicalStringify({ receiptId, digests }));
    this.board.set(receiptId, { receiptId, digests, commitment });
    this.bump(this.castBuckets);
    return { ok: true, duplicate: false, receiptId, commitment, note: 'Keep the receipt code. It lets you check that your ballot is on the public board. It does not show how you voted.' };
  }

  /* ---- bulletin board ---- */

  bulletinBoard() {
    const entries = [...this.board.values()].sort((a, b) => (a.receiptId < b.receiptId ? -1 : 1));
    const commitments = entries.map((e) => e.commitment);
    return { ok: true, count: entries.length, receipts: entries.map((e) => ({ receiptId: e.receiptId, commitment: e.commitment })), root: merkleRoot(commitments), order: 'sorted by receipt code, not by time' };
  }

  inclusionProof(receiptId) {
    const entries = [...this.board.values()].sort((a, b) => (a.receiptId < b.receiptId ? -1 : 1));
    const i = entries.findIndex((e) => e.receiptId === receiptId);
    if (i < 0) return fail('INVALID_INPUT', 'Receipt not found on the board.');
    return { ok: true, commitment: entries[i].commitment, proof: merkleProof(entries.map((e) => e.commitment), i), root: merkleRoot(entries.map((e) => e.commitment)) };
  }

  /* ---- offline route ---- */

  /**
   * Paper ballots from the supervised station. Boxes must be large enough that counts reveal no one's vote.
   * Two named officers count each box; the counts are public addends to the final tally.
   */
  recordOfflineBox({ boxId, ballotCount, counts, officers }, actor) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not record paper boxes.');
    if (this.phase !== PHASES.CLOSED) return fail('WRONG_PHASE', 'Paper boxes are recorded after voting closes.');
    if (typeof boxId !== 'string' || !/^BOX-[A-Z0-9-]{1,16}$/.test(boxId) || this.offlineBoxes.some((b) => b.boxId === boxId)) return fail('INVALID_INPUT', 'boxId must be new and look like BOX-1.');
    if (!Number.isInteger(ballotCount) || ballotCount < 0) return fail('INVALID_INPUT', 'ballotCount must be a non-negative integer.');
    if (ballotCount < this.policy.minOfflineBoxSize) return fail('OFFLINE_BOX_TOO_SMALL', 'Box has too few ballots.', { minimum: this.policy.minOfflineBoxSize });
    if (!Array.isArray(counts) || counts.length !== this.proposals.length || counts.some((c) => !Number.isInteger(c) || c < 0 || c > ballotCount)) return fail('INVALID_INPUT', 'counts must hold one integer per proposal, none above ballotCount.');
    if (counts.reduce((a, b) => a + b, 0) > this.maxApprovals * ballotCount) return fail('INVALID_INPUT', 'counts exceed what the approval limit allows.');
    if (!Array.isArray(officers) || officers.length !== 2 || officers.some((o) => typeof o !== 'string' || o.length < 1 || o.length > 64) || officers[0] === officers[1]) return fail('INVALID_INPUT', 'Two different counting officers are required.');
    this.offlineBoxes.push({ boxId, ballotCount, counts: counts.slice(), officers: officers.map((o) => `o-${sha256Hex(`${this.electionId}|actor|${o}`).slice(0, 12)}`) });
    this.record('OFFLINE_BOX_RECORDED', actor, boxId, { ballotCount });
    return { ok: true, boxes: this.offlineBoxes.length };
  }

  /* ---- tally ---- */

  publishPartial(trusteeId, actor) {
    if (!this.can(actor, 'trustee')) return fail('FORBIDDEN', 'Role may not publish partial sums.');
    if (this.phase !== PHASES.CLOSED) return fail('WRONG_PHASE', 'Partial sums are published after voting closes.');
    const tr = this.trustees.find((x) => x.id === trusteeId);
    if (!tr) return fail('INVALID_INPUT', 'Unknown trustee.');
    const p = tr.partial();
    this.partials.set(trusteeId, p);
    this.record('PARTIAL_PUBLISHED', actor, trusteeId, { ballotCount: p.ballotCount, digest: sha256Hex(p.sums.join(',')) });
    return { ok: true, partial: p };
  }

  tally(actor) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not compute the tally.');
    if (this.phase !== PHASES.CLOSED) return fail('WRONG_PHASE', 'Tally runs after voting closes.');
    if (this.partials.size !== this.trustees.length) return fail('WRONG_PHASE', 'Every trustee must publish a partial sum first.', { missing: this.trusteeIds.filter((id) => !this.partials.has(id)) });
    const width = this.proposals.length;
    const onlineBallots = this.board.size;
    const approvals = new Array(width).fill(0);
    const alerts = [];
    for (const p of this.partials.values()) if (p.ballotCount !== onlineBallots) alerts.push(`TRUSTEE_COUNT_MISMATCH_${p.trusteeId}`);
    for (let j = 0; j < width; j += 1) {
      let s = 0;
      for (const p of this.partials.values()) s = (s + p.sums[j]) % PRIME;
      approvals[j] = s;
    }
    const offlineBallots = this.offlineBoxes.reduce((a, b) => a + b.ballotCount, 0);
    this.offlineBoxes.forEach((b) => b.counts.forEach((c, j) => { approvals[j] += c; }));
    const ballots = onlineBallots + offlineBallots;
    if (approvals.some((a) => a > ballots)) alerts.push('APPROVALS_EXCEED_BALLOTS');
    if (approvals.reduce((a, b) => a + b, 0) > this.maxApprovals * ballots) alerts.push('TOTAL_EXCEEDS_APPROVAL_LIMIT');
    if (alerts.length) {
      this.record('INTEGRITY_ALERT', actor, 'tally', { alerts });
      this.notify('INTEGRITY_ALERT');
      return fail('INTEGRITY_ALERT', 'Totals are inconsistent.', { alerts });
    }
    const byId = {};
    this.proposalIds.forEach((id, j) => { byId[id] = approvals[j]; });
    const allocation = allocate({ proposals: this.proposals, approvals: byId, ballots, budgetUnits: this.budgetUnits, minApprovalShare: this.minApprovalShare, closeMarginPct: this.policy.closeMarginPct });
    this.result = {
      v: ENGINE_VERSION, electionId: this.electionId, ballots: { online: onlineBallots, offline: offlineBallots, total: ballots }, approvals: byId, allocation,
      boardRoot: this.bulletinBoard().root,
      status: 'ADVISORY_RECOMMENDATION',
      note: 'This is a recommendation for the municipal body. It is not a binding decision until the body adopts it.',
    };
    this.phase = PHASES.TALLIED;
    this.record('TALLY_COMPUTED', actor, this.electionId, { ballots, funded: allocation.funded.length, recountRecommended: allocation.recountRecommended });
    this.notify('TALLY_PUBLISHED');
    return { ok: true, result: JSON.parse(JSON.stringify(this.result)) };
  }

  publicResult() {
    if (!this.result) return fail('WRONG_PHASE', 'No result has been published yet.');
    return { ok: true, phase: this.phase, result: JSON.parse(JSON.stringify(this.result)), recount: this.recountResult };
  }

  /* ---- independent recount ---- */

  recount(actor) {
    if (!this.can(actor, 'audit')) return fail('FORBIDDEN', 'Role may not run a recount.');
    if (this.phase !== PHASES.TALLIED) return fail('WRONG_PHASE', 'A recount runs after the tally and before certification.');
    const problems = [];
    const width = this.proposals.length;
    const sums = new Array(width).fill(0);
    for (const tr of this.trustees) {
      const re = tr.recompute();
      const pub = this.partials.get(tr.id);
      if (re.ballotCount !== this.board.size) problems.push(`BALLOT_COUNT_${tr.id}`);
      if (!pub || re.sums.join() !== pub.sums.join()) problems.push(`PARTIAL_MISMATCH_${tr.id}`);
      for (const [rid, entry] of this.board) {
        const i = this.trusteeIds.indexOf(tr.id);
        if (tr.digestOf(rid) !== entry.digests[i]) problems.push(`SHARE_DIGEST_${tr.id}_${rid}`);
      }
      for (let j = 0; j < width; j += 1) sums[j] = (sums[j] + re.sums[j]) % PRIME;
    }
    this.offlineBoxes.forEach((b) => b.counts.forEach((c, j) => { sums[j] += c; }));
    const same = this.proposalIds.every((id, j) => sums[j] === this.result.approvals[id]);
    if (!same) problems.push('TOTALS_DIFFER');
    const boardRootNow = this.bulletinBoard().root;
    if (boardRootNow !== this.result.boardRoot) problems.push('BOARD_CHANGED');
    this.recountResult = { by: this.ref(actor), at: iso(this.now()), match: problems.length === 0, problems: problems.slice(0, 20) };
    this.record('RECOUNT_RUN', actor, this.electionId, { match: this.recountResult.match, problems: problems.length });
    return { ok: true, ...this.recountResult };
  }

  /* ---- objections ---- */

  fileObjection({ category, statement, idempotencyKey } = {}, actor) {
    if (!this.can(actor, 'object')) return fail('FORBIDDEN', 'Role may not file objections.');
    if (!['ELIGIBILITY', 'PROCESS', 'TALLY', 'ACCESSIBILITY'].includes(category)) return fail('INVALID_INPUT', 'category must be ELIGIBILITY, PROCESS, TALLY or ACCESSIBILITY.');
    if (typeof statement !== 'string' || !isPrintable(statement) || statement.trim().length < 10 || statement.length > 400) return fail('INVALID_INPUT', 'statement must be 10-400 ASCII characters.');
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(statement) || /\d(?:[\s-]?\d){8,}/.test(statement)) return fail('INVALID_INPUT', 'Do not include emails or long numbers.');
    const id = `OB-${sha256Hex(`${this.electionId}|${actor.id}|${idempotencyKey || statement}`).slice(0, 10).toUpperCase()}`;
    if (this.objections.has(id)) return { ok: true, duplicate: true, objectionId: id };
    this.objections.set(id, { id, category, statement: statement.trim(), by: actor.id, filedAt: this.now(), resolved: null });
    this.record('OBJECTION_FILED', actor, id, { category });
    this.notify('OBJECTION_RECEIVED');
    return { ok: true, duplicate: false, objectionId: id };
  }

  resolveObjection({ objectionId, outcome, explanation }, actor) {
    if (!this.can(actor, 'audit')) return fail('FORBIDDEN', 'Role may not resolve objections.');
    const ob = this.objections.get(objectionId);
    if (!ob) return fail('INVALID_INPUT', 'Unknown objection.');
    if (ob.resolved) return fail('INVALID_INPUT', 'Objection already resolved.');
    if (ob.by === actor.id) return fail('SEPARATION_OF_DUTIES', 'Cannot resolve your own objection.');
    if (!['UPHELD', 'NOT_UPHELD', 'REFERRED_TO_RECOUNT'].includes(outcome)) return fail('INVALID_INPUT', 'outcome must be UPHELD, NOT_UPHELD or REFERRED_TO_RECOUNT.');
    if (typeof explanation !== 'string' || !isPrintable(explanation) || explanation.trim().length < 10 || explanation.length > 400) return fail('INVALID_INPUT', 'explanation must be 10-400 ASCII characters.');
    ob.resolved = { outcome, explanation: explanation.trim(), by: actor.id, at: this.now() };
    this.record('OBJECTION_RESOLVED', actor, objectionId, { outcome });
    return { ok: true, outcome };
  }

  openObjections() { return [...this.objections.values()].filter((o) => !o.resolved).map((o) => o.id); }

  /* ---- certification ---- */

  certify({ overrideReason } = {}, actor) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not certify.');
    if (this.phase !== PHASES.TALLIED) return fail('WRONG_PHASE', 'Only a tallied election can be certified.');
    const reasons = [];
    if (!this.recountResult) reasons.push('RECOUNT_REQUIRED');
    else if (!this.recountResult.match) reasons.push('RECOUNT_MISMATCH');
    if (this.openObjections().length) reasons.push('OBJECTION_OPEN');
    if (reasons.length) {
      const reasonOk = typeof overrideReason === 'string' && isPrintable(overrideReason) && overrideReason.trim().length >= 15 && overrideReason.length <= 280;
      if (!reasonOk) return fail(reasons.includes('OBJECTION_OPEN') ? 'OBJECTION_OPEN' : 'RECOUNT_REQUIRED', 'Checks advise against certification.', { reasons });
      if (reasons.includes('RECOUNT_MISMATCH')) return fail('INTEGRITY_ALERT', 'A recount mismatch cannot be overridden. Resolve it and recount.', { reasons });
      this.record('OPERATOR_OVERRIDE', actor, 'certify', { reasons, reason: overrideReason.trim() });
    }
    this.phase = PHASES.CERTIFIED;
    this.certifiedAt = this.now();
    this.certification = { by: this.ref(actor), at: iso(this.certifiedAt), overridden: reasons.length > 0 };
    this.record('RESULT_CERTIFIED', actor, this.electionId, { overridden: reasons.length > 0 });
    this.notify('RESULT_CERTIFIED');
    return { ok: true, certification: { ...this.certification }, note: 'Certified as counted correctly. The funding list is still a recommendation for the municipal body.' };
  }

  /* ---- retention ---- */

  applyRetention(actor) {
    if (!this.can(actor, 'admin')) return fail('FORBIDDEN', 'Role may not run retention.');
    if (this.phase !== PHASES.CERTIFIED) return fail('WRONG_PHASE', 'Retention runs after certification.');
    if (this.erased) return { ok: true, erased: false, note: 'Already erased.' };
    if (this.now() - this.certifiedAt < this.policy.retentionDaysAfterCertification * DAY) return fail('WRONG_PHASE', 'Retention period has not passed.');
    for (const tr of this.trustees) tr.erase();
    const counts = { eligibility: this.eligibility.size, pool: this.pool.length };
    this.eligibility.clear();
    this.pool = [];
    this.transient.clear();
    this.spent.clear();
    this.objections.forEach((o) => { o.statement = '[erased]'; });
    this.erased = true;
    this.record('RETENTION_ERASURE', actor, this.electionId, counts);
    return { ok: true, erased: true, kept: 'tallies, receipts, board root and the audit chain' };
  }

  /* ---- plain-language status ---- */

  describe() {
    const text = {
      SETUP: 'The vote is being prepared. Voting slips are not available yet.',
      REGISTRATION: 'Registration is open. Collect a voting slip at the ward office. Paper voting is also available there.',
      VOTING: `Voting is open from ${iso(this.votingOpensAt).slice(0, 10)} to ${iso(this.votingClosesAt).slice(0, 10)}. You can approve up to ${this.maxApprovals} proposals. Your choices are secret.`,
      CLOSED: 'Voting is closed. Counting has not been published yet.',
      TALLIED: 'The count is published and is being checked by independent auditors.',
      CERTIFIED: 'The count is certified. The funding list is a recommendation for the municipal body.',
    }[this.phase];
    return { phase: this.phase, text, screenReaderText: text, manualRoute: 'Ask at the ward office for a paper ballot and a counting officer.', proposals: this.proposals.map((p) => ({ ...p })) };
  }
}
