/**
 * Tests for the participatory budget secret-ballot engine (#2760).
 * Wards, proposals, officers and voter records are synthetic fixtures.
 */
import { describe, it, expect } from 'vitest';
import {
  PbElection,
  PHASES,
  PRIME,
  TrusteeLedger,
  allocate,
  buildBallotShares,
  merkleProof,
  merkleRoot,
  verifyMerkleProof,
} from './participatoryBudgetSecretBallotService';
import { sha256Hex } from './privacyIntegrityService';

const T0 = Date.parse('2026-12-08T09:00:00.000Z');
const HOUR = 3600000;
const DAY = 86400000;

const admin = { id: 'adm-1', role: 'election_admin' };
const reg = { id: 'reg-1', role: 'registrar' };
const sup = { id: 'sup-1', role: 'registrar_supervisor' };
const sup2 = { id: 'sup-2', role: 'registrar_supervisor' };
const aud = { id: 'aud-1', role: 'auditor' };
const aud2 = { id: 'aud-2', role: 'auditor' };
const voterA = { id: 'v-1', role: 'voter' };

const TRUSTEES = ['TR-A', 'TR-B', 'TR-C'];
const PROPOSALS = [
  { id: 'P-ROAD', title: 'Resurface lane 4', costUnits: 40 },
  { id: 'P-PARK', title: 'Pocket park lighting', costUnits: 30 },
  { id: 'P-WELL', title: 'Community well repair', costUnits: 50 },
  { id: 'P-BENCH', title: 'Bus stop benches', costUnits: 10 },
  { id: 'P-LIB', title: 'Library shelving', costUnits: 20 },
];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function make(overrides = {}) {
  const clock = { t: T0 };
  const r = rng(overrides.seed || 7);
  const randomInt = (max) => Math.floor(r() * max);
  const el = new PbElection({
    electionId: 'PB-SYN-2026',
    wardCode: 'W-12',
    proposals: PROPOSALS,
    budgetUnits: 100,
    maxApprovals: 3,
    trusteeIds: TRUSTEES,
    votingOpensAt: T0 + DAY,
    votingClosesAt: T0 + 8 * DAY,
    now: () => clock.t,
    randomInt,
    ...overrides.config,
  });
  return { el, clock, randomInt };
}

const commit = (n) => sha256Hex(`synthetic voter record ${n}`);
const goodClaims = { wardResident: true, meetsAgeRule: true, notRegisteredElsewhere: true };

/** Opens registration and returns helpers. */
function open(overrides) {
  const ctx = make(overrides);
  const { el } = ctx;
  expect(el.generateCredentials(40, admin).ok).toBe(true);
  expect(el.advance(PHASES.REGISTRATION, admin).ok).toBe(true);
  return ctx;
}

function slipFor(el, n) {
  expect(el.submitEligibility({ eligibilityCommitment: commit(n), claims: goodClaims }, reg).ok).toBe(true);
  const r = el.issueCredential(commit(n), reg);
  expect(r.ok).toBe(true);
  return r.slip;
}

function startVoting(ctx) {
  ctx.clock.t = T0 + DAY + HOUR;
  expect(ctx.el.advance(PHASES.VOTING, admin).ok).toBe(true);
}

function vote(ctx, slip, approvals) {
  const shares = buildBallotShares({ approvals, proposalIds: ctx.el.proposalIds, trusteeCount: TRUSTEES.length, maxApprovals: ctx.el.maxApprovals, randomInt: ctx.randomInt });
  return ctx.el.castBallot({ credential: slip, shares });
}

/** Runs a small synthetic election with known ballots. */
const BALLOTS = [
  ['P-ROAD', 'P-BENCH'], ['P-ROAD', 'P-PARK', 'P-LIB'], ['P-PARK', 'P-BENCH'], ['P-ROAD'], ['P-ROAD', 'P-BENCH', 'P-LIB'],
  ['P-WELL', 'P-PARK'], ['P-PARK', 'P-BENCH', 'P-LIB'], ['P-ROAD', 'P-PARK'], ['P-BENCH'], ['P-ROAD', 'P-WELL', 'P-BENCH'], ['P-PARK'], ['P-LIB', 'P-BENCH'],
];

function voted() {
  const ctx = open();
  const slips = BALLOTS.map((_, i) => slipFor(ctx.el, i));
  startVoting(ctx);
  BALLOTS.forEach((b, i) => expect(vote(ctx, slips[i], b).ok).toBe(true));
  return { ...ctx, slips };
}

function closed(extra = {}) {
  const ctx = voted();
  ctx.clock.t = T0 + 8 * DAY + HOUR;
  expect(ctx.el.advance(PHASES.CLOSED, admin).ok).toBe(true);
  if (extra.skipPartials) return ctx;
  for (const id of TRUSTEES) expect(ctx.el.publishPartial(id, { id: `t-${id}`, role: 'trustee' }).ok).toBe(true);
  return ctx;
}

const EXPECTED = { 'P-ROAD': 6, 'P-PARK': 6, 'P-WELL': 2, 'P-BENCH': 7, 'P-LIB': 4 };

describe('setup validation', () => {
  it('rejects bad configurations', () => {
    const base = {
      electionId: 'PB-SYN-1', wardCode: 'W-1', proposals: PROPOSALS, budgetUnits: 100, maxApprovals: 3, trusteeIds: TRUSTEES, votingOpensAt: 1, votingClosesAt: 2,
    };
    const bad = [
      { electionId: 'x' }, { wardCode: '' }, { proposals: [PROPOSALS[0]] }, { proposals: [PROPOSALS[0], PROPOSALS[0]] },
      { proposals: [{ id: 'P-A1', title: 'ok title', costUnits: 0 }, PROPOSALS[1]] }, { proposals: [{ id: 'bad', title: 'ok title', costUnits: 5 }, PROPOSALS[1]] },
      { proposals: [{ id: 'P-A1', title: 'x', costUnits: 5 }, PROPOSALS[1]] },
      { budgetUnits: 0 }, { maxApprovals: 0 }, { maxApprovals: 9 }, { trusteeIds: ['A', 'B'] }, { trusteeIds: ['A', 'A', 'B'] },
      { votingClosesAt: 1 }, { minApprovalShare: 0.9 },
    ];
    for (const patch of bad) expect(() => new PbElection({ ...base, ...patch })).toThrow();
    expect(() => new PbElection({ ...base, randomInt: () => 0 })).not.toThrow();
  });

  it('starts in SETUP with a chained audit trail', () => {
    const { el } = make();
    expect(el.phase).toBe(PHASES.SETUP);
    expect(el.verifyAuditChain().ok).toBe(true);
    expect(el.audit[0].action).toBe('ELECTION_CREATED');
  });
});

describe('ballot shares (voter client)', () => {
  it('adds up to the approval vector modulo the prime', () => {
    const { randomInt } = make();
    const ids = PROPOSALS.map((p) => p.id);
    const shares = buildBallotShares({ approvals: ['P-PARK', 'P-LIB'], proposalIds: ids, trusteeCount: 3, maxApprovals: 3, randomInt });
    const sums = ids.map((_, j) => shares.reduce((a, v) => (a + v[j]) % PRIME, 0));
    expect(sums).toEqual([0, 1, 0, 0, 1]);
    for (const v of shares) for (const x of v) { expect(Number.isInteger(x)).toBe(true); expect(x >= 0 && x < PRIME).toBe(true); }
  });

  it('keeps any single share and any strict subset independent of the ballot', () => {
    const { randomInt } = make();
    const ids = PROPOSALS.map((p) => p.id);
    let single = 0;
    let pair = 0;
    for (let i = 0; i < 50; i += 1) {
      const s = buildBallotShares({ approvals: ['P-ROAD'], proposalIds: ids, trusteeCount: 3, maxApprovals: 3, randomInt });
      if (s[0].every((x) => x === 0 || x === 1)) single += 1;
      if (s[0].map((x, j) => (x + s[1][j]) % PRIME).every((x) => x === 0 || x === 1)) pair += 1;
    }
    expect(single).toBe(0);
    expect(pair).toBe(0);
  });

  it('refuses invalid ballots on the client', () => {
    const { randomInt } = make();
    const ids = PROPOSALS.map((p) => p.id);
    const go = (approvals, extra = {}) => () => buildBallotShares({ approvals, proposalIds: ids, trusteeCount: 3, maxApprovals: 2, randomInt, ...extra });
    expect(go(['P-ROAD', 'P-PARK', 'P-LIB'])).toThrow('too many');
    expect(go(['P-ROAD', 'P-ROAD'])).toThrow('duplicate');
    expect(go(['P-NOPE'])).toThrow('unknown');
    expect(go('P-ROAD')).toThrow();
    expect(go([], { trusteeCount: 1 })).toThrow();
    expect(go([], { proposalIds: [] })).toThrow();
    expect(go([])).not.toThrow();
  });
});

describe('credentials and phases', () => {
  it('generates a shuffled pool only before voting and only for admins', () => {
    const { el } = make();
    expect(el.generateCredentials(10, reg).code).toBe('FORBIDDEN');
    expect(el.generateCredentials(0, admin).code).toBe('INVALID_INPUT');
    expect(el.generateCredentials(10, admin).poolSize).toBe(10);
    expect(el.generateCredentials(5, admin).poolSize).toBe(15);
    expect(new Set(el.pool).size).toBe(15);
    const sorted = [...el.pool].sort();
    expect(el.pool).not.toEqual(sorted);
  });

  it('will not open registration without slips and enforces the phase order', () => {
    const { el } = make();
    expect(el.advance(PHASES.REGISTRATION, admin).code).toBe('POOL_EMPTY');
    el.generateCredentials(5, admin);
    expect(el.advance(PHASES.VOTING, admin).code).toBe('WRONG_PHASE');
    expect(el.advance(PHASES.REGISTRATION, reg).code).toBe('FORBIDDEN');
    expect(el.advance(PHASES.REGISTRATION, admin).ok).toBe(true);
    expect(el.advance(PHASES.TALLIED, admin).code).toBe('WRONG_PHASE');
    expect(el.advance(PHASES.VOTING, admin).code).toBe('WRONG_PHASE');
    expect(el.generateCredentials(5, admin).ok).toBe(true);
  });

  it('needs a written reason to close early and logs it', () => {
    const ctx = open();
    startVoting(ctx);
    expect(ctx.el.advance(PHASES.CLOSED, admin).code).toBe('WRONG_PHASE');
    expect(ctx.el.advance(PHASES.CLOSED, admin, { overrideReason: 'short' }).code).toBe('WRONG_PHASE');
    expect(ctx.el.advance(PHASES.CLOSED, admin, { overrideReason: 'Flood warning, ward office shutting early.' }).ok).toBe(true);
    expect(ctx.el.audit.some((e) => e.action === 'OPERATOR_OVERRIDE')).toBe(true);
  });
});

describe('eligibility, review and appeal', () => {
  it('advises ready for clean claims and refers others to a human', () => {
    const { el } = open();
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: goodClaims }, reg).status).toBe('READY');
    const r = el.submitEligibility({ eligibilityCommitment: commit(2), claims: { ...goodClaims, wardResident: false } }, reg);
    expect(r.status).toBe('PENDING_REVIEW');
    expect(r.advisory.recommendation).toBe('REFER_FOR_REVIEW');
    expect(el.issueCredential(commit(2), reg).code).toBe('NEEDS_REVIEW');
    expect(el.eligibilityStatus(commit(2)).text).toContain('A person is reviewing');
  });

  it('validates commitments and claim shapes', () => {
    const { el } = open();
    expect(el.submitEligibility({ eligibilityCommitment: 'Asha Verma', claims: goodClaims }, reg).code).toBe('INVALID_INPUT');
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: { wardResident: true } }, reg).code).toBe('INVALID_INPUT');
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: { ...goodClaims, name: 'x' } }, reg).code).toBe('INVALID_INPUT');
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: { ...goodClaims, wardResident: 'yes' } }, reg).code).toBe('INVALID_INPUT');
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: goodClaims }, voterA).code).toBe('FORBIDDEN');
    expect(el.submitEligibility(null, reg).code).toBe('INVALID_INPUT');
  });

  it('treats a repeated submission as the same record', () => {
    const { el } = open();
    el.submitEligibility({ eligibilityCommitment: commit(1), claims: goodClaims }, reg);
    const again = el.submitEligibility({ eligibilityCommitment: commit(1), claims: { ...goodClaims, wardResident: false } }, reg);
    expect(again.duplicate).toBe(true);
    expect(again.status).toBe('READY');
  });

  it('lets a different supervisor decide with a reason, and gives an appeal route', () => {
    const { el } = open();
    el.submitEligibility({ eligibilityCommitment: commit(2), claims: { ...goodClaims, meetsAgeRule: false } }, reg);
    const body = { eligibilityCommitment: commit(2), decision: 'NOT_ELIGIBLE', reasonCode: 'AGE_RULE_NOT_MET', explanation: 'Record shows the age rule is not met.' };
    expect(el.decideEligibility(body, reg).code).toBe('FORBIDDEN');
    expect(el.decideEligibility({ ...body, explanation: 'short' }, sup).code).toBe('INVALID_INPUT');
    expect(el.decideEligibility({ ...body, reasonCode: 'lower' }, sup).code).toBe('INVALID_INPUT');
    expect(el.decideEligibility({ ...body, decision: 'MAYBE' }, sup).code).toBe('INVALID_INPUT');
    const r = el.decideEligibility(body, sup);
    expect(r.ok).toBe(true);
    expect(r.appeal.until).toBe(new Date(T0 + 30 * DAY).toISOString());
    expect(r.appeal.note).toContain('different officer');
    expect(el.issueCredential(commit(2), reg).code).toBe('NOT_ELIGIBLE_YET');
  });

  it('runs an appeal to a third officer and then allows a slip', () => {
    const { el } = open();
    el.submitEligibility({ eligibilityCommitment: commit(2), claims: { ...goodClaims, notRegisteredElsewhere: false } }, reg);
    el.decideEligibility({ eligibilityCommitment: commit(2), decision: 'NOT_ELIGIBLE', reasonCode: 'DUPLICATE_ROLL', explanation: 'Appears on another ward roll.' }, sup);
    expect(el.appealEligibility({ eligibilityCommitment: commit(2), statement: 'I moved wards last year and was removed from the old roll.' }, voterA).ok).toBe(true);
    expect(el.issueCredential(commit(2), reg).code).toBe('NEEDS_REVIEW');
    const res = { eligibilityCommitment: commit(2), decision: 'ELIGIBLE', explanation: 'Old roll removal confirmed in the register.' };
    expect(el.resolveEligibilityAppeal(res, sup).code).toBe('SEPARATION_OF_DUTIES');
    expect(el.resolveEligibilityAppeal(res, sup2).ok).toBe(true);
    expect(el.issueCredential(commit(2), reg).ok).toBe(true);
  });

  it('keeps a refusal final only after a second human review and explains it', () => {
    const { el } = open();
    el.submitEligibility({ eligibilityCommitment: commit(2), claims: { ...goodClaims, wardResident: false } }, reg);
    el.decideEligibility({ eligibilityCommitment: commit(2), decision: 'NOT_ELIGIBLE', reasonCode: 'NOT_RESIDENT', explanation: 'Address is outside this ward.' }, sup);
    el.appealEligibility({ eligibilityCommitment: commit(2), statement: 'My house is inside the ward boundary on the map.' }, voterA);
    const r = el.resolveEligibilityAppeal({ eligibilityCommitment: commit(2), decision: 'NOT_ELIGIBLE', explanation: 'Boundary map confirms address is outside.' }, sup2);
    expect(r.ok).toBe(true);
    expect(r.note).toContain('final review');
    expect(el.eligibilityStatus(commit(2)).text).toContain('did not change');
  });

  it('closes the appeal window', () => {
    const { el, clock } = open();
    el.submitEligibility({ eligibilityCommitment: commit(2), claims: { ...goodClaims, wardResident: false } }, reg);
    el.decideEligibility({ eligibilityCommitment: commit(2), decision: 'NOT_ELIGIBLE', reasonCode: 'NOT_RESIDENT', explanation: 'Address is outside this ward.' }, sup);
    clock.t += 31 * DAY;
    expect(el.appealEligibility({ eligibilityCommitment: commit(2), statement: 'Please look at this again.' }, voterA).code).toBe('WRONG_PHASE');
    expect(el.appealEligibility({ eligibilityCommitment: commit(99), statement: 'Please look at this again.' }, voterA).code).toBe('INVALID_INPUT');
  });
});

describe('issuing slips', () => {
  it('issues one slip per record and never twice', () => {
    const { el } = open();
    const slip = slipFor(el, 1);
    expect(slip).toMatch(/^[0-9a-f]{32}$/);
    expect(el.issueCredential(commit(1), reg).code).toBe('ALREADY_ISSUED');
    expect(el.issueCredential(commit(404), reg).code).toBe('NOT_ELIGIBLE_YET');
    expect(el.issueCredential(commit(1), voterA).code).toBe('FORBIDDEN');
  });

  it('stores no table that links a voter record to a slip once the reprint window ends', () => {
    const { el, clock } = open();
    const slip = slipFor(el, 1);
    expect(el.reprintSlip(commit(1), reg).slip).toBe(slip);
    clock.t += 11 * 60000;
    expect(el.reprintSlip(commit(1), reg).code).toBe('ALREADY_ISSUED');
    el.purgeTransient();
    const dump = JSON.stringify({ eligibility: [...el.eligibility], transient: [...el.transient], audit: el.audit });
    expect(dump).not.toContain(slip);
    expect(dump).not.toContain(sha256Hex(`cred|PB-SYN-2026|${slip}`));
  });

  it('reports an empty pool plainly', () => {
    const ctx = make();
    ctx.el.generateCredentials(1, admin);
    ctx.el.advance(PHASES.REGISTRATION, admin);
    slipFor(ctx.el, 1);
    ctx.el.submitEligibility({ eligibilityCommitment: commit(2), claims: goodClaims }, reg);
    const r = ctx.el.issueCredential(commit(2), reg);
    expect(r.code).toBe('POOL_EMPTY');
    expect(r.nextStep).toBeTruthy();
  });

  it('issues nothing outside registration and voting', () => {
    const { el } = make();
    expect(el.submitEligibility({ eligibilityCommitment: commit(1), claims: goodClaims }, reg).code).toBe('WRONG_PHASE');
    expect(el.issueCredential(commit(1), reg).code).toBe('WRONG_PHASE');
  });
});

describe('casting ballots', () => {
  it('accepts a valid ballot and returns a receipt', () => {
    const ctx = open();
    const slip = slipFor(ctx.el, 1);
    startVoting(ctx);
    const r = vote(ctx, slip, ['P-ROAD', 'P-LIB']);
    expect(r.ok).toBe(true);
    expect(r.receiptId).toMatch(/^[0-9a-f]{24}$/);
    expect(r.note).toContain('does not show how you voted');
  });

  it('refuses outside the window and before voting opens', () => {
    const ctx = open();
    const slip = slipFor(ctx.el, 1);
    expect(vote(ctx, slip, ['P-ROAD']).code).toBe('VOTING_CLOSED');
    startVoting(ctx);
    ctx.clock.t = T0 + 9 * DAY;
    expect(vote(ctx, slip, ['P-ROAD']).code).toBe('VOTING_CLOSED');
    ctx.clock.t = T0 + 2 * DAY;
    expect(vote(ctx, slip, ['P-ROAD']).ok).toBe(true);
  });

  it('refuses unknown, malformed and guessed slips and raises an alert on guessing', () => {
    const ctx = open({ config: { policy: { maxFailedCredentialAttemptsPerBucket: 5 } } });
    startVoting(ctx);
    const shares = buildBallotShares({ approvals: [], proposalIds: ctx.el.proposalIds, trusteeCount: 3, maxApprovals: 3, randomInt: ctx.randomInt });
    expect(ctx.el.castBallot({ credential: 'f'.repeat(32), shares }).code).toBe('INVALID_CREDENTIAL');
    expect(ctx.el.castBallot({ credential: 'nope', shares }).code).toBe('INVALID_CREDENTIAL');
    expect(ctx.el.castBallot({ credential: 12345, shares }).code).toBe('INVALID_CREDENTIAL');
    expect(ctx.el.castBallot().code).toBe('INVALID_CREDENTIAL');
    expect(ctx.el.castBallot({ credential: '0'.repeat(32), shares }).code).toBe('INVALID_CREDENTIAL');
    expect(ctx.el.audit.some((e) => e.action === 'CREDENTIAL_GUESSING_ALERT')).toBe(true);
    expect(ctx.el.pullNotifications().some((n) => n.template === 'CREDENTIAL_GUESSING_ALERT')).toBe(true);
  });

  it('validates the share structure and range', () => {
    const ctx = open();
    const slip = slipFor(ctx.el, 1);
    startVoting(ctx);
    const ok = buildBallotShares({ approvals: ['P-ROAD'], proposalIds: ctx.el.proposalIds, trusteeCount: 3, maxApprovals: 3, randomInt: ctx.randomInt });
    const bads = [
      ok.slice(0, 2), ok.map((v) => v.slice(1)), ok.map((v) => v.map((x) => x + 0.5)), ok.map((v) => v.map(() => PRIME)), ok.map((v) => v.map(() => -1)), 'shares', null,
    ];
    for (const shares of bads) expect(ctx.el.castBallot({ credential: slip, shares }).code).toBe('INVALID_INPUT');
    expect(ctx.el.castBallot({ credential: slip, shares: ok }).ok).toBe(true);
  });

  it('counts a slip once, treats an exact retry as the same ballot and refuses a changed one', () => {
    const ctx = open();
    const slip = slipFor(ctx.el, 1);
    startVoting(ctx);
    const shares = buildBallotShares({ approvals: ['P-ROAD'], proposalIds: ctx.el.proposalIds, trusteeCount: 3, maxApprovals: 3, randomInt: ctx.randomInt });
    const a = ctx.el.castBallot({ credential: slip, shares });
    const b = ctx.el.castBallot({ credential: slip, shares });
    expect(b.duplicate).toBe(true);
    expect(b.receiptId).toBe(a.receiptId);
    const other = buildBallotShares({ approvals: ['P-PARK'], proposalIds: ctx.el.proposalIds, trusteeCount: 3, maxApprovals: 3, randomInt: ctx.randomInt });
    const c = ctx.el.castBallot({ credential: slip, shares: other });
    expect(c.code).toBe('ALREADY_VOTED');
    expect(c.explanation).toContain('already counted');
    expect(ctx.el.bulletinBoard().count).toBe(1);
  });

  it('rolls back and allows a retry when a trustee is unavailable', () => {
    const ctx = open();
    const slip = slipFor(ctx.el, 1);
    startVoting(ctx);
    ctx.el.trustees[2].failing = true;
    const r = vote(ctx, slip, ['P-ROAD', 'P-PARK']);
    expect(r.code).toBe('TRUSTEE_UNAVAILABLE');
    expect(r.retryable).toBe(true);
    expect(ctx.el.bulletinBoard().count).toBe(0);
    expect(ctx.el.trustees.every((t) => t.partial().ballotCount === 0 && t.partial().sums.every((x) => x === 0))).toBe(true);
    ctx.el.trustees[2].failing = false;
    expect(vote(ctx, slip, ['P-ROAD', 'P-PARK']).ok).toBe(true);
    expect(ctx.el.trustees.every((t) => t.partial().ballotCount === 1)).toBe(true);
  });

  it('does not log per-ballot or per-slip events, so the log cannot reveal arrival order', () => {
    const ctx = voted();
    const actions = ctx.el.audit.map((e) => e.action);
    expect(actions).not.toContain('BALLOT_ACCEPTED');
    expect(actions).not.toContain('CREDENTIAL_ISSUED');
    ctx.clock.t = T0 + 8 * DAY + HOUR;
    ctx.el.advance(PHASES.CLOSED, admin);
    const summary = ctx.el.audit.find((e) => e.action === 'BALLOTS_ACCEPTED_SUMMARY');
    expect(summary.detail.total).toBe(12);
    for (const b of summary.detail.buckets) expect(Date.parse(b.bucket) % HOUR).toBe(0);
    expect(summary.detail.buckets.reduce((a, b) => a + b.count, 0)).toBe(12);
  });

  it('no trustee stores anything that equals a ballot', () => {
    const ctx = voted();
    for (const tr of ctx.el.trustees.slice(0, 2)) {
      for (const v of tr.shares.values()) expect(v.every((x) => x === 0 || x === 1)).toBe(false);
    }
  });
});

describe('bulletin board', () => {
  it('lists receipts in sorted order and proves inclusion', () => {
    const ctx = voted();
    const board = ctx.el.bulletinBoard();
    expect(board.count).toBe(12);
    const ids = board.receipts.map((r) => r.receiptId);
    expect(ids).toEqual([...ids].sort());
    const proof = ctx.el.inclusionProof(ids[5]);
    expect(verifyMerkleProof(proof.commitment, proof.proof, board.root)).toBe(true);
    expect(verifyMerkleProof('forged', proof.proof, board.root)).toBe(false);
    expect(ctx.el.inclusionProof('0'.repeat(24)).code).toBe('INVALID_INPUT');
  });

  it('has a stable merkle root and proofs for odd sizes', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const root = merkleRoot(items);
    items.forEach((it, i) => expect(verifyMerkleProof(it, merkleProof(items, i), root)).toBe(true));
    expect(merkleRoot([])).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('tally', () => {
  it('computes the exact tally from the shares', () => {
    const ctx = closed();
    const r = ctx.el.tally(admin);
    expect(r.ok).toBe(true);
    expect(r.result.approvals).toEqual(EXPECTED);
    expect(r.result.ballots).toEqual({ online: 12, offline: 0, total: 12 });
    expect(r.result.status).toBe('ADVISORY_RECOMMENDATION');
    expect(ctx.el.phase).toBe(PHASES.TALLIED);
  });

  it('applies the funding rule with skip and reports what was skipped', () => {
    const ctx = closed();
    const { allocation } = ctx.el.tally(admin).result;
    expect(allocation.ranking.map((r) => r.id)).toEqual(['P-BENCH', 'P-PARK', 'P-ROAD', 'P-LIB', 'P-WELL']);
    expect(allocation.funded).toEqual(['P-BENCH', 'P-PARK', 'P-ROAD', 'P-LIB']);
    expect(allocation.skipped).toEqual([{ id: 'P-WELL', reason: 'DOES_NOT_FIT_REMAINING_BUDGET' }]);
    expect(allocation.remainingUnits).toBe(0);
  });

  it('needs every trustee and only runs after close', () => {
    const ctx = closed({ skipPartials: true });
    expect(ctx.el.tally(admin).code).toBe('WRONG_PHASE');
    ctx.el.publishPartial('TR-A', { id: 't-a', role: 'trustee' });
    const r = ctx.el.tally(admin);
    expect(r.missing).toEqual(['TR-B', 'TR-C']);
    expect(ctx.el.publishPartial('TR-Z', { id: 't-z', role: 'trustee' }).code).toBe('INVALID_INPUT');
    expect(ctx.el.publishPartial('TR-A', admin).code).toBe('FORBIDDEN');
    expect(ctx.el.tally(reg).code).toBe('FORBIDDEN');
    expect(voted().el.tally(admin).code).toBe('WRONG_PHASE');
  });

  it('adds supervised paper boxes and refuses boxes too small to keep votes secret', () => {
    const ctx = closed();
    const box = { boxId: 'BOX-1', ballotCount: 10, counts: [4, 5, 1, 6, 3], officers: ['off-1', 'off-2'] };
    expect(ctx.el.recordOfflineBox({ ...box, ballotCount: 4, counts: [1, 1, 0, 2, 1] }, admin).code).toBe('OFFLINE_BOX_TOO_SMALL');
    expect(ctx.el.recordOfflineBox({ ...box, officers: ['off-1', 'off-1'] }, admin).code).toBe('INVALID_INPUT');
    expect(ctx.el.recordOfflineBox({ ...box, counts: [11, 0, 0, 0, 0] }, admin).code).toBe('INVALID_INPUT');
    expect(ctx.el.recordOfflineBox({ ...box, counts: [10, 10, 10, 10, 10] }, admin).code).toBe('INVALID_INPUT');
    expect(ctx.el.recordOfflineBox({ ...box, counts: [1, 2] }, admin).code).toBe('INVALID_INPUT');
    expect(ctx.el.recordOfflineBox(box, reg).code).toBe('FORBIDDEN');
    expect(ctx.el.recordOfflineBox(box, admin).ok).toBe(true);
    expect(ctx.el.recordOfflineBox(box, admin).code).toBe('INVALID_INPUT');
    const r = ctx.el.tally(admin).result;
    expect(r.ballots).toEqual({ online: 12, offline: 10, total: 22 });
    expect(r.approvals['P-BENCH']).toBe(13);
    expect(ctx.el.audit.find((e) => e.action === 'OFFLINE_BOX_RECORDED').detail).toEqual({ ballotCount: 10 });
  });

  it('flags impossible totals instead of publishing a result', () => {
    const ctx = open();
    const slips = [0, 1, 2].map((i) => slipFor(ctx.el, i));
    startVoting(ctx);
    expect(vote(ctx, slips[0], ['P-ROAD']).ok).toBe(true);
    expect(vote(ctx, slips[1], ['P-PARK']).ok).toBe(true);
    const cheat = [new Array(5).fill(0), new Array(5).fill(0), new Array(5).fill(0)];
    cheat[2][0] = 40;
    expect(ctx.el.castBallot({ credential: slips[2], shares: cheat }).ok).toBe(true);
    ctx.clock.t = T0 + 8 * DAY + HOUR;
    ctx.el.advance(PHASES.CLOSED, admin);
    for (const id of TRUSTEES) ctx.el.publishPartial(id, { id: `t-${id}`, role: 'trustee' });
    const r = ctx.el.tally(admin);
    expect(r.code).toBe('INTEGRITY_ALERT');
    expect(r.alerts).toContain('APPROVALS_EXCEED_BALLOTS');
    expect(ctx.el.result).toBeNull();
    expect(ctx.el.phase).toBe(PHASES.CLOSED);
    expect(ctx.el.publicResult().code).toBe('WRONG_PHASE');
  });

  it('keeps allocation deterministic', () => {
    const a = closed().el.tally(admin).result.allocation;
    const b = closed().el.tally(admin).result.allocation;
    expect(a).toEqual(b);
  });
});

describe('allocation rule', () => {
  const props = [
    { id: 'P-A1', costUnits: 60 }, { id: 'P-B1', costUnits: 50 }, { id: 'P-C1', costUnits: 30 }, { id: 'P-D1', costUnits: 30 },
  ];
  const run = (approvals, extra = {}) => allocate({ proposals: props, approvals, ballots: 100, budgetUnits: 100, minApprovalShare: 0.05, closeMarginPct: 1, ...extra });

  it('skips a proposal that does not fit and tries the next', () => {
    const r = run({ 'P-A1': 90, 'P-B1': 80, 'P-C1': 70, 'P-D1': 60 });
    expect(r.funded).toEqual(['P-A1', 'P-C1']);
    expect(r.skipped[0]).toEqual({ id: 'P-B1', reason: 'DOES_NOT_FIT_REMAINING_BUDGET' });
    expect(r.remainingUnits).toBe(10);
  });

  it('breaks ties by lower cost and then id', () => {
    const r = run({ 'P-A1': 50, 'P-B1': 50, 'P-C1': 50, 'P-D1': 50 });
    expect(r.ranking.map((x) => x.id)).toEqual(['P-C1', 'P-D1', 'P-B1', 'P-A1']);
  });

  it('applies the support floor and handles no ballots', () => {
    const r = run({ 'P-A1': 3, 'P-B1': 4, 'P-C1': 5, 'P-D1': 6 });
    expect(r.supportFloor).toBe(5);
    expect(r.skipped.filter((s) => s.reason === 'BELOW_SUPPORT_FLOOR').map((s) => s.id).sort()).toEqual(['P-A1', 'P-B1']);
    const none = run({}, { ballots: 0 });
    expect(none.funded).toEqual([]);
  });

  it('recommends a recount when the margin at the funding boundary is thin', () => {
    expect(run({ 'P-A1': 90, 'P-B1': 80, 'P-C1': 50, 'P-D1': 50 }).recountRecommended).toBe(true);
    expect(run({ 'P-A1': 90, 'P-B1': 40, 'P-C1': 70, 'P-D1': 20 }, { minApprovalShare: 0.3 }).recountRecommended).toBe(false);
  });
});

describe('recount, objections and certification', () => {
  it('matches on an untouched election', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    const r = ctx.el.recount(aud);
    expect(r.match).toBe(true);
    expect(ctx.el.recount(admin).code).toBe('FORBIDDEN');
    expect(ctx.el.publicResult().recount.match).toBe(true);
  });

  it('detects a changed stored share, a changed trustee sum and a changed board', () => {
    const a = closed();
    a.el.tally(admin);
    const [rid, vec] = [...a.el.trustees[0].shares.entries()][0];
    vec[0] = (vec[0] + 1) % PRIME;
    const ra = a.el.recount(aud);
    expect(ra.match).toBe(false);
    expect(ra.problems.some((p) => p.startsWith('SHARE_DIGEST_TR-A'))).toBe(true);
    expect(ra.problems.some((p) => p.startsWith('PARTIAL_MISMATCH_TR-A'))).toBe(true);
    expect(rid).toBeTruthy();

    const b = closed();
    b.el.tally(admin);
    b.el.board.delete([...b.el.board.keys()][0]);
    expect(b.el.recount(aud).problems).toEqual(expect.arrayContaining(['BOARD_CHANGED']));
  });

  it('only runs after the tally', () => {
    expect(closed().el.recount(aud).code).toBe('WRONG_PHASE');
  });

  it('requires a recount to certify, or a written reason', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    const r = ctx.el.certify({}, admin);
    expect(r.code).toBe('RECOUNT_REQUIRED');
    expect(r.reasons).toContain('RECOUNT_REQUIRED');
    expect(ctx.el.certify({ overrideReason: 'Auditor unavailable until Monday, paper count matches.' }, admin).ok).toBe(true);
    expect(ctx.el.audit.some((e) => e.action === 'OPERATOR_OVERRIDE')).toBe(true);
    expect(ctx.el.certification.overridden).toBe(true);
  });

  it('certifies cleanly after a matching recount and keeps the result advisory', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    ctx.el.recount(aud);
    expect(ctx.el.certify({}, reg).code).toBe('FORBIDDEN');
    const r = ctx.el.certify({}, admin);
    expect(r.ok).toBe(true);
    expect(r.note).toContain('recommendation');
    expect(ctx.el.phase).toBe(PHASES.CERTIFIED);
    expect(ctx.el.certify({}, admin).code).toBe('WRONG_PHASE');
  });

  it('never lets an override hide a recount mismatch', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    [...ctx.el.trustees[1].shares.values()][0][2] += 1;
    expect(ctx.el.recount(aud).match).toBe(false);
    const r = ctx.el.certify({ overrideReason: 'Please just certify it, we are late.' }, admin);
    expect(r.code).toBe('INTEGRITY_ALERT');
    expect(ctx.el.phase).toBe(PHASES.TALLIED);
  });

  it('lets anyone object, needs a different auditor to resolve, and blocks certification meanwhile', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    ctx.el.recount(aud);
    const o = ctx.el.fileObjection({ category: 'PROCESS', statement: 'The paper station closed an hour early on the last day.' }, voterA);
    expect(o.ok).toBe(true);
    expect(ctx.el.fileObjection({ category: 'PROCESS', statement: 'The paper station closed an hour early on the last day.' }, voterA).duplicate).toBe(true);
    expect(ctx.el.certify({}, admin).code).toBe('OBJECTION_OPEN');
    const body = { objectionId: o.objectionId, outcome: 'NOT_UPHELD', explanation: 'Station log shows it closed at the scheduled hour.' };
    expect(ctx.el.resolveObjection(body, voterA).code).toBe('FORBIDDEN');
    expect(ctx.el.resolveObjection({ ...body, outcome: 'MAYBE' }, aud).code).toBe('INVALID_INPUT');
    expect(ctx.el.resolveObjection(body, aud).ok).toBe(true);
    expect(ctx.el.resolveObjection(body, aud2).code).toBe('INVALID_INPUT');
    expect(ctx.el.certify({}, admin).ok).toBe(true);
  });

  it('stops an auditor from resolving their own objection and screens objection text', () => {
    const { el } = closed();
    const o = el.fileObjection({ category: 'TALLY', statement: 'The count of the paper box looks wrong to me.' }, aud);
    expect(el.resolveObjection({ objectionId: o.objectionId, outcome: 'UPHELD', explanation: 'Recount will be rerun with both officers.' }, aud).code).toBe('SEPARATION_OF_DUTIES');
    expect(el.fileObjection({ category: 'TALLY', statement: 'Call me on 98765 43210 about it.' }, voterA).code).toBe('INVALID_INPUT');
    expect(el.fileObjection({ category: 'TALLY', statement: 'Write to someone@example.org about it.' }, voterA).code).toBe('INVALID_INPUT');
    expect(el.fileObjection({ category: 'OTHER', statement: 'This is a long enough statement.' }, voterA).code).toBe('INVALID_INPUT');
    expect(el.fileObjection({ category: 'TALLY', statement: 'caf\u00e9 is not ASCII and is long' }, voterA).code).toBe('INVALID_INPUT');
    expect(el.fileObjection({ category: 'TALLY', statement: 'This is a long enough statement.' }, { id: 'x', role: 'root' }).code).toBe('FORBIDDEN');
  });
});

describe('audit, retention and accessibility', () => {
  it('keeps a verifiable audit chain and detects tampering', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    expect(ctx.el.verifyAuditChain().ok).toBe(true);
    expect(ctx.el.exportAudit(reg).code).toBe('FORBIDDEN');
    const out = ctx.el.exportAudit(aud);
    expect(out.chain.ok).toBe(true);
    ctx.el.audit[2].detail = { forged: true };
    expect(ctx.el.verifyAuditChain().ok).toBe(false);
  });

  it('keeps no personal data in the audit trail', () => {
    const ctx = closed();
    const text = JSON.stringify(ctx.el.audit);
    for (let i = 0; i < 12; i += 1) expect(text).not.toContain(commit(i));
    expect(text).not.toContain('adm-1');
    expect(text).not.toContain('reg-1');
  });

  it('erases shares and eligibility after certification and the retention period', () => {
    const ctx = closed();
    ctx.el.tally(admin);
    ctx.el.recount(aud);
    ctx.el.certify({}, admin);
    expect(ctx.el.applyRetention(admin).code).toBe('WRONG_PHASE');
    ctx.clock.t += 181 * DAY;
    expect(ctx.el.applyRetention(reg).code).toBe('FORBIDDEN');
    const r = ctx.el.applyRetention(admin);
    expect(r.erased).toBe(true);
    expect(ctx.el.trustees.every((t) => t.shares.size === 0)).toBe(true);
    expect(ctx.el.eligibility.size).toBe(0);
    expect(ctx.el.publicResult().result.approvals).toEqual(EXPECTED);
    expect(ctx.el.bulletinBoard().count).toBe(12);
    expect(ctx.el.verifyAuditChain().ok).toBe(true);
    expect(ctx.el.applyRetention(admin).erased).toBe(false);
  });

  it('describes every phase in plain ASCII text with a manual route', () => {
    const { el } = make();
    for (const p of Object.values(PHASES)) {
      el.phase = p;
      const d = el.describe();
      expect(d.text).toMatch(/^[\x20-\x7e]+$/);
      expect(d.screenReaderText).toBe(d.text);
      expect(d.manualRoute).toContain('paper ballot');
    }
    el.phase = PHASES.VOTING;
    expect(el.describe().text).toContain('up to 3');
  });

  it('queues notifications until acknowledged', () => {
    const { el } = open();
    const n = el.pullNotifications();
    expect(n.length).toBeGreaterThan(0);
    el.ackNotifications(n.map((x) => x.id));
    expect(el.pullNotifications()).toHaveLength(0);
  });

  it('exposes a trustee ledger that can be injected and recomputed', () => {
    const tr = new TrusteeLedger('TR-X', 2);
    tr.accept('r1', [5, 6]);
    tr.accept('r1', [5, 6]);
    tr.accept('r2', [PRIME - 1, 1]);
    expect(tr.partial()).toEqual({ trusteeId: 'TR-X', ballotCount: 2, sums: [4, 7] });
    expect(tr.recompute().sums).toEqual([4, 7]);
    tr.remove('r2');
    expect(tr.partial().sums).toEqual([5, 6]);
    tr.remove('missing');
    expect(tr.digestOf('missing')).toBeNull();
  });
});
