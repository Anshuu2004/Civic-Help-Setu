/**
 * Tests for the public-works inspection ledger (#2759).
 * All projects, people, hashes and quantities below are synthetic fixtures.
 */
import { describe, it, expect } from 'vitest';
import {
  WorksInspectionLedger,
  createKeyRing,
  verifyChain,
  verifyCheckpoint,
  verifyRevealedPayload,
  computeMeasurement,
  looksIdentifying,
  merkleRoot,
  macHex,
  EVENT_TYPES,
} from './publicWorksInspectionLedgerService';

const T0 = Date.parse('2026-12-08T09:00:00.000Z');
const DAY = 86400000;
const PID = 'PW-SYN-0001';
const SECRET = 'synthetic-secret-key-0001';

const authority = { id: 'auth-1', role: 'project_authority' };
const authority2 = { id: 'auth-2', role: 'project_authority' };
const contractor = { id: 'con-1', role: 'contractor' };
const inspector = { id: 'ins-1', role: 'inspector' };
const inspector2 = { id: 'ins-2', role: 'inspector' };
const auditor = { id: 'aud-1', role: 'auditor' };
const admin = { id: 'adm-1', role: 'records_admin' };
const citizen = { id: 'pub-1', role: 'public' };

const h = (n) => String(n).padStart(2, '0').repeat(32);
const ev1 = [{ sha256: h(11), label: 'slab photo set A', mediaType: 'photo', bytes: 1200 }];

function makeLedger(extra = {}) {
  const clock = { t: T0 };
  let n = 0;
  const randomHex = () => { n += 1; return String(n).padStart(32, '0'); };
  const keyRing = createKeyRing([{ id: 'k-2026a', secret: SECRET, status: 'active', notBefore: T0 - DAY }]);
  const ledger = new WorksInspectionLedger({ keyRing, now: () => clock.t, randomHex, actorSalt: 'fixed-salt', ...extra });
  return { ledger, clock };
}

let keyN = 0;
const k = () => { keyN += 1; return `key-${String(keyN).padStart(8, '0')}`; };

function seeded(extra) {
  const ctx = makeLedger(extra);
  const { ledger } = ctx;
  expect(ledger.openProject({ projectId: PID, title: 'Synthetic culvert rebuild', tenderRef: 'TND/SYN/001', idempotencyKey: k() }, authority).ok).toBe(true);
  expect(ledger.defineMilestone(PID, { milestoneId: 'MS-FOUNDATION', title: 'Foundation complete', requiredItems: ['SLAB_THICKNESS'], defaultTolerancePct: 5 }, authority, { idempotencyKey: k() }).ok).toBe(true);
  expect(ledger.defineMilestone(PID, { milestoneId: 'MS-DECK', title: 'Deck complete', dependsOn: ['MS-FOUNDATION'] }, authority, { idempotencyKey: k() }).ok).toBe(true);
  return ctx;
}

function readyFoundation(ledger) {
  expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 100, evidence: ev1 }, contractor, { idempotencyKey: k() }).ok).toBe(true);
  expect(ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'PASS' }, inspector, { idempotencyKey: k() }).ok).toBe(true);
  const m = ledger.recordMeasurement(PID, { milestoneId: 'MS-FOUNDATION', item: 'SLAB_THICKNESS', unit: 'mm', measured: 198, design: 200 }, inspector, { idempotencyKey: k() });
  expect(m.ok).toBe(true);
  return m;
}

describe('opening and defining', () => {
  it('opens a project and chains the first events', () => {
    const { ledger } = seeded();
    const out = ledger.exportEvents(PID);
    expect(out.ok).toBe(true);
    expect(out.events.map((e) => e.type)).toEqual(['PROJECT_OPENED', 'MILESTONE_DEFINED', 'MILESTONE_DEFINED']);
    expect(out.chain.ok).toBe(true);
  });

  it('refuses a duplicate project and a malformed project code', () => {
    const { ledger } = seeded();
    expect(ledger.openProject({ projectId: PID, title: 'Again', tenderRef: 'TND/SYN/002', idempotencyKey: k() }, authority).code).toBe('ALREADY_EXISTS');
    expect(ledger.openProject({ projectId: 'bad id', title: 'Again', tenderRef: 'TND/SYN/002', idempotencyKey: k() }, authority).code).toBe('INVALID_INPUT');
  });

  it('rejects unknown dependencies and duplicate milestones', () => {
    const { ledger } = seeded();
    expect(ledger.defineMilestone(PID, { milestoneId: 'MS-X1', title: 'Needs ghost', dependsOn: ['MS-GHOST'] }, authority, { idempotencyKey: k() }).code).toBe('INVALID_INPUT');
    expect(ledger.defineMilestone(PID, { milestoneId: 'MS-DECK', title: 'Duplicate', }, authority, { idempotencyKey: k() }).code).toBe('INVALID_INPUT');
  });

  it('rejects unknown fields so payloads cannot smuggle data', () => {
    const { ledger } = seeded();
    const r = ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10, contractorPhone: '9876543210' }, contractor, { idempotencyKey: k() });
    expect(r.ok).toBe(false);
    expect(r.errors.join(' ')).toContain('unknown fields');
  });
});

describe('role separation', () => {
  it('blocks roles that may not perform an action', () => {
    const { ledger } = seeded();
    expect(ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'PASS' }, contractor, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 50 }, inspector, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    expect(ledger.defineMilestone(PID, { milestoneId: 'MS-NEW', title: 'Nope' }, contractor, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    expect(ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, contractor, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
  });

  it('rejects missing or malformed actors', () => {
    const { ledger } = seeded();
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 50 }, null, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 50 }, { id: '', role: 'contractor' }, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 50 }, { id: 'x', role: 'root' }, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
  });

  it('bars a decider who took part in the milestone', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 100 }, { id: 'auth-1', role: 'site_engineer' }, { idempotencyKey: k() });
    ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'PASS' }, inspector, { idempotencyKey: k() });
    ledger.recordMeasurement(PID, { milestoneId: 'MS-FOUNDATION', item: 'SLAB_THICKNESS', unit: 'mm', measured: 200, design: 200 }, inspector, { idempotencyKey: k() });
    const r = ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    expect(r.code).toBe('SEPARATION_OF_DUTIES');
    expect(ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority2, { idempotencyKey: k() }).ok).toBe(true);
  });
});

describe('measurements and advisory assessment', () => {
  it('computes deviation and tolerance deterministically', () => {
    expect(computeMeasurement({ measured: 198, design: 200, tolerancePct: 5 })).toEqual({ deviationPct: -1, withinTolerance: true });
    expect(computeMeasurement({ measured: 210, design: 200, tolerancePct: 5 })).toEqual({ deviationPct: 5, withinTolerance: true });
    expect(computeMeasurement({ measured: 210.1, design: 200, tolerancePct: 5 }).withinTolerance).toBe(false);
  });

  it('ignores client supplied computed fields by rejecting them', () => {
    const { ledger } = seeded();
    const r = ledger.recordMeasurement(PID, { milestoneId: 'MS-FOUNDATION', item: 'SLAB_THICKNESS', unit: 'mm', measured: 100, design: 200, withinTolerance: true }, inspector, { idempotencyKey: k() });
    expect(r.ok).toBe(false);
  });

  it('validates numeric bounds, units and item codes', () => {
    const { ledger } = seeded();
    const bad = [
      { measured: -1 }, { measured: NaN }, { measured: Infinity }, { design: 0 }, { design: -5 }, { unit: 'furlong' }, { item: 'slab thickness' }, { tolerancePct: 80 }, { measured: '198' },
    ];
    for (const patch of bad) {
      const body = { milestoneId: 'MS-FOUNDATION', item: 'SLAB_THICKNESS', unit: 'mm', measured: 198, design: 200, ...patch };
      expect(ledger.recordMeasurement(PID, body, inspector, { idempotencyKey: k() }).ok).toBe(false);
    }
  });

  it('recommends certification when every check is met', () => {
    const { ledger } = seeded();
    readyFoundation(ledger);
    const a = ledger.assessMilestone(PID, 'MS-FOUNDATION');
    expect(a.recommendation).toBe('RECOMMEND_CERTIFY');
    expect(a.reasons).toEqual([]);
    expect(a.note).toContain('Advisory only');
  });

  it('refers for review with plain reason codes when checks fail', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 60 }, contractor, { idempotencyKey: k() });
    ledger.recordMeasurement(PID, { milestoneId: 'MS-FOUNDATION', item: 'SLAB_THICKNESS', unit: 'mm', measured: 150, design: 200 }, inspector, { idempotencyKey: k() });
    const a = ledger.assessMilestone(PID, 'MS-FOUNDATION');
    expect(a.recommendation).toBe('REFER_FOR_REVIEW');
    expect(a.reasons).toEqual(expect.arrayContaining(['PROGRESS_NOT_COMPLETE', 'NO_INSPECTION', 'OUT_OF_TOLERANCE_SLAB_THICKNESS']));
  });

  it('flags a missing required measurement and a failed inspection', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 100 }, contractor, { idempotencyKey: k() });
    ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'FAIL', observationCodes: ['CRACKING'] }, inspector, { idempotencyKey: k() });
    const a = ledger.assessMilestone(PID, 'MS-FOUNDATION');
    expect(a.reasons).toEqual(expect.arrayContaining(['LATEST_INSPECTION_FAILED', 'MISSING_MEASUREMENT_SLAB_THICKNESS']));
  });

  it('requires an observation code with a FAIL outcome', () => {
    const { ledger } = seeded();
    expect(ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'FAIL' }, inspector, { idempotencyKey: k() }).ok).toBe(false);
  });
});

describe('certification decisions', () => {
  it('certifies only with human action and logs the advisory it saw', () => {
    const { ledger } = seeded();
    readyFoundation(ledger);
    const r = ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    expect(r.ok).toBe(true);
    const ev = ledger.exportEvents(PID, authority).events.at(-1);
    expect(ev.payload.advisory.recommendation).toBe('RECOMMEND_CERTIFY');
    expect(ev.payload.override).toBe(false);
    expect(ledger.milestoneStatus(PID, 'MS-FOUNDATION').status).toBe('CERTIFIED');
  });

  it('needs an override reason to certify against the advisory and logs it', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 100 }, contractor, { idempotencyKey: k() });
    const body = { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'SITE_VISIT_OK' };
    const refused = ledger.decideMilestone(PID, body, authority, { idempotencyKey: k() });
    expect(refused.code).toBe('OVERRIDE_REASON_REQUIRED');
    expect(refused.reasons).toContain('NO_INSPECTION');
    expect(refused.explanation).toBeTruthy();
    const ok = ledger.decideMilestone(PID, { ...body, overrideReason: 'Inspector unavailable, engineer site visit logged on paper.' }, authority, { idempotencyKey: k() });
    expect(ok.ok).toBe(true);
    const ops = ledger.exportOps(auditor);
    expect(ops.entries.some((e) => e.action === 'OPERATOR_OVERRIDE')).toBe(true);
    expect(ops.chain.ok).toBe(true);
  });

  it('lets the authority return work for rework without an override', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 40 }, contractor, { idempotencyKey: k() });
    const r = ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'RETURNED_FOR_REWORK', reasonCode: 'INCOMPLETE', note: 'Finish curing records.' }, authority, { idempotencyKey: k() });
    expect(r.ok).toBe(true);
    expect(ledger.milestoneStatus(PID, 'MS-FOUNDATION').status).toBe('RETURNED_FOR_REWORK');
  });

  it('blocks a dependent milestone until its dependency is certified', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-DECK', percentComplete: 100 }, contractor, { idempotencyKey: k() });
    ledger.recordInspection(PID, { milestoneId: 'MS-DECK', outcome: 'PASS' }, inspector, { idempotencyKey: k() });
    expect(ledger.assessMilestone(PID, 'MS-DECK').reasons).toContain('DEPENDENCY_NOT_CERTIFIED_MS-FOUNDATION');
    readyFoundation(ledger);
    ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    expect(ledger.assessMilestone(PID, 'MS-DECK').recommendation).toBe('RECOMMEND_CERTIFY');
  });

  it('marks a certification stale when evidence changes afterwards', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'RECHECK_ON_SITE', explanation: 'Re-measured on site.', replacement: { measured: 170 } }, inspector, { idempotencyKey: k() });
    expect(ledger.milestoneStatus(PID, 'MS-FOUNDATION').status).toBe('CERTIFIED_STALE');
    expect(ledger.assessMilestone(PID, 'MS-DECK').reasons).toContain('DEPENDENCY_NOT_CERTIFIED_MS-FOUNDATION');
  });
});

describe('corrections', () => {
  it('keeps the original, shows the corrected value and records what changed', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    const c = ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'WRONG_VALUE', explanation: 'Typed 198 instead of 189.', replacement: { measured: 189 } }, inspector, { idempotencyKey: k() });
    expect(c.ok).toBe(true);
    const events = ledger.exportEvents(PID, authority).events;
    expect(events[m.seq - 1].payload.measured).toBe(198);
    expect(events[c.seq - 1].payload.changedFields).toEqual(['measured']);
    expect(ledger.effectivePayload(PID, m.seq).measured).toBe(189);
    expect(ledger.effectivePayload(PID, m.seq).deviationPct).toBe(-5.5);
    expect(ledger.effectivePayload(PID, m.seq).withinTolerance).toBe(false);
    expect(ledger.exportEvents(PID).chain.ok).toBe(true);
  });

  it('allows only the author or the project authority, and flags authority edits', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    const body = { targetSeq: m.seq, reasonCode: 'TYPO', explanation: 'Fix unit typo.', replacement: { note: 'checked twice' } };
    expect(ledger.correctEvent(PID, body, inspector2, { idempotencyKey: k() }).code).toBe('NOT_TARGET_AUTHOR');
    expect(ledger.correctEvent(PID, body, contractor, { idempotencyKey: k() }).code).toBe('NOT_TARGET_AUTHOR');
    const ok = ledger.correctEvent(PID, body, authority, { idempotencyKey: k() });
    expect(ok.ok).toBe(true);
    expect(ledger.exportEvents(PID, authority).events[ok.seq - 1].payload.byOtherParty).toBe(true);
    expect(ledger.exportOps(auditor).entries.some((e) => e.action === 'OPERATOR_OVERRIDE')).toBe(true);
    expect(ledger.pullNotifications().some((n) => n.template === 'ENTRY_CORRECTED_BY_AUTHORITY')).toBe(true);
  });

  it('refuses to change the milestone or computed fields and to correct other event types', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    expect(ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'TYPO', explanation: 'Move it.', replacement: { milestoneId: 'MS-DECK' } }, inspector, { idempotencyKey: k() }).ok).toBe(false);
    expect(ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'TYPO', explanation: 'Force it.', replacement: { withinTolerance: true } }, inspector, { idempotencyKey: k() }).ok).toBe(false);
    expect(ledger.correctEvent(PID, { targetSeq: 2, reasonCode: 'TYPO', explanation: 'Edit def.', replacement: { title: 'x' } }, authority, { idempotencyKey: k() }).code).toBe('CORRECTION_NOT_ALLOWED');
    expect(ledger.correctEvent(PID, { targetSeq: 999, reasonCode: 'TYPO', explanation: 'Ghost entry.', replacement: {} }, authority, { idempotencyKey: k() }).code).toBe('UNKNOWN_EVENT');
  });

  it('screens corrected values for personal data', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    const r = ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'OTHER', explanation: 'Add a note.', replacement: { note: 'call 98765 43210 for access' } }, inspector, { idempotencyKey: k() });
    expect(r.code).toBe('IDENTIFYING_DATA_REJECTED');
  });
});

describe('disputes and appeals', () => {
  function withMeasurement() {
    const ctx = seeded();
    const m = readyFoundation(ctx.ledger);
    return { ...ctx, m };
  }

  it('lets any stakeholder, including a member of the public, raise a concern', () => {
    const { ledger, m } = withMeasurement();
    const r = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'MEASUREMENT_DISPUTED', statement: 'The slab looks thinner than reported near the east edge.' }, citizen, { idempotencyKey: k() });
    expect(r.ok).toBe(true);
    expect(ledger.assessMilestone(PID, 'MS-FOUNDATION').reasons).toContain('OPEN_DISPUTE');
    expect(ledger.pullNotifications().some((n) => n.template === 'CONCERN_RECEIVED')).toBe(true);
  });

  it('keeps concern text away from the public view', () => {
    const { ledger, m } = withMeasurement();
    ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'MEASUREMENT_DISPUTED', statement: 'The slab looks thinner than reported near the east edge.' }, contractor, { idempotencyKey: k() });
    const pub = ledger.exportEvents(PID);
    const d = pub.events.find((e) => e.type === 'DISPUTE_RAISED');
    expect(d.payload).toBeNull();
    expect(d.redacted).toBe(true);
    expect(JSON.stringify(pub)).not.toContain('thinner');
    expect(pub.chain.ok).toBe(true);
  });

  it('caps open concerns per person', () => {
    const { ledger, m } = withMeasurement();
    for (let i = 0; i < 3; i += 1) expect(ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: `Process concern number ${i} about site access.` }, citizen, { idempotencyKey: k() }).ok).toBe(true);
    expect(ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'One more concern about site access.' }, citizen, { idempotencyKey: k() }).code).toBe('TOO_MANY_OPEN_DISPUTES');
  });

  it('resolves by a different officer, never the raiser or the author of the entry', () => {
    const { ledger, m } = withMeasurement();
    const d = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'MEASUREMENT_DISPUTED', statement: 'Measurement seems too high for the slab.' }, auditor, { idempotencyKey: k() });
    const body = { disputeSeq: d.seq, resolution: 'NOT_UPHELD', explanation: 'Re-measured by second inspector, value confirmed.' };
    expect(ledger.resolveDispute(PID, body, auditor, { idempotencyKey: k() }).code).toBe('CONFLICT_OF_INTEREST');
    expect(ledger.resolveDispute(PID, body, inspector, { idempotencyKey: k() }).code).toBe('CONFLICT_OF_INTEREST');
    expect(ledger.resolveDispute(PID, body, citizen, { idempotencyKey: k() }).code).toBe('FORBIDDEN');
    const ok = ledger.resolveDispute(PID, body, authority, { idempotencyKey: k() });
    expect(ok.ok).toBe(true);
    expect(ledger.assessMilestone(PID, 'MS-FOUNDATION').reasons).not.toContain('OPEN_DISPUTE');
    expect(ledger.resolveDispute(PID, body, authority2, { idempotencyKey: k() }).code).toBe('DISPUTE_CLOSED');
  });

  it('lets only the raiser withdraw', () => {
    const { ledger, m } = withMeasurement();
    const d = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Signage missing at the site gate.' }, citizen, { idempotencyKey: k() });
    const body = { disputeSeq: d.seq, resolution: 'WITHDRAWN', explanation: 'Signage was fixed this week.' };
    expect(ledger.resolveDispute(PID, body, authority, { idempotencyKey: k() }).code).toBe('NOT_RAISER');
    expect(ledger.resolveDispute(PID, body, citizen, { idempotencyKey: k() }).ok).toBe(true);
  });

  it('gives a contractor a way to dispute a rework decision', () => {
    const { ledger } = seeded();
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 90 }, contractor, { idempotencyKey: k() });
    const dec = ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'RETURNED_FOR_REWORK', reasonCode: 'INCOMPLETE' }, authority, { idempotencyKey: k() });
    const d = ledger.raiseDispute(PID, { targetSeq: dec.seq, category: 'DECISION_DISPUTED', statement: 'The remaining work is cosmetic and was done on the same day.' }, contractor, { idempotencyKey: k() });
    expect(d.ok).toBe(true);
    expect(ledger.resolveDispute(PID, { disputeSeq: d.seq, resolution: 'PARTIALLY_UPHELD', explanation: 'Second officer reviewed; one item needs rework.' }, auditor, { idempotencyKey: k() }).ok).toBe(true);
  });
});

describe('privacy and abuse', () => {
  it('detects identifying text', () => {
    expect(looksIdentifying('call 98765 43210')).toBe(true);
    expect(looksIdentifying('1234-5678-9012')).toBe(true);
    expect(looksIdentifying('a.b@example.org')).toBe(true);
    expect(looksIdentifying('Aadhaar copy attached')).toBe(true);
    expect(looksIdentifying('biometric log')).toBe(true);
    expect(looksIdentifying('Rebar spacing checked at 150 mm')).toBe(false);
  });

  it('rejects personal data in every free text field', () => {
    const { ledger } = seeded();
    const bad = 'reach me at someone@example.org';
    expect(ledger.openProject({ projectId: 'PW-SYN-0002', title: bad, tenderRef: 'TND/SYN/009', idempotencyKey: k() }, authority).code).toBe('IDENTIFYING_DATA_REJECTED');
    expect(ledger.defineMilestone(PID, { milestoneId: 'MS-PII', title: bad }, authority, { idempotencyKey: k() }).code).toBe('IDENTIFYING_DATA_REJECTED');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 5, note: bad }, contractor, { idempotencyKey: k() }).code).toBe('IDENTIFYING_DATA_REJECTED');
    expect(ledger.recordInspection(PID, { milestoneId: 'MS-FOUNDATION', outcome: 'PASS', note: bad }, inspector, { idempotencyKey: k() }).code).toBe('IDENTIFYING_DATA_REJECTED');
    expect(ledger.raiseDispute(PID, { targetSeq: 1, category: 'PROCESS_CONCERN', statement: bad }, citizen, { idempotencyKey: k() }).code).toBe('IDENTIFYING_DATA_REJECTED');
  });

  it('stores evidence as hashes only and validates them', () => {
    const { ledger } = seeded();
    const base = { milestoneId: 'MS-FOUNDATION', percentComplete: 20 };
    const ok = ledger.submitProgress(PID, { ...base, evidence: ev1 }, contractor, { idempotencyKey: k() });
    expect(ok.ok).toBe(true);
    const bads = [
      [{ sha256: 'abc', label: 'short hash', mediaType: 'photo' }],
      [{ sha256: 'AB'.repeat(32), label: 'upper hash', mediaType: 'photo' }],
      [{ sha256: h(5), label: 'bad type', mediaType: 'exe' }],
      [{ sha256: h(5), label: 'extra field', mediaType: 'photo', url: 'http://x.invalid/a.jpg' }],
      [{ sha256: h(5), label: 'dup a', mediaType: 'photo' }, { sha256: h(5), label: 'dup b', mediaType: 'photo' }],
      Array.from({ length: 11 }, (_, i) => ({ sha256: h(10 + i), label: `file ${i}`, mediaType: 'photo' })),
      'not-a-list',
    ];
    for (const evidence of bads) expect(ledger.submitProgress(PID, { ...base, evidence }, contractor, { idempotencyKey: k() }).ok).toBe(false);
  });

  it('survives prototype pollution style and oversized inputs', () => {
    const { ledger } = seeded();
    const evil = JSON.parse('{"milestoneId":"MS-FOUNDATION","percentComplete":10,"__proto__":{"admin":true},"constructor":{"x":1}}');
    expect(ledger.submitProgress(PID, evil, contractor, { idempotencyKey: k() }).ok).toBe(false);
    expect({}.admin).toBeUndefined();
    const big = 'x'.repeat(5000);
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10, note: big }, contractor, { idempotencyKey: k() }).ok).toBe(false);
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10, note: 'caf\u00e9' }, contractor, { idempotencyKey: k() }).ok).toBe(false);
    expect(ledger.submitProgress(PID, null, contractor, { idempotencyKey: k() }).code).toBe('INVALID_INPUT');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10.5 }, contractor, { idempotencyKey: k() }).ok).toBe(false);
  });

  it('never lets confidentiality be lowered below the default', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    const d = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'SAFETY_CONCERN', statement: 'Exposed rebar near the school path.' }, citizen, { idempotencyKey: k(), confidentiality: 'PUBLIC' });
    expect(d.ok).toBe(false);
    const c = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'SAFETY_CONCERN', statement: 'Exposed rebar near the school path.' }, citizen, { idempotencyKey: k(), confidentiality: 'CONFIDENTIAL' });
    expect(c.ok).toBe(true);
    expect(ledger.exportEvents(PID, contractor).events.find((e) => e.seq === c.seq).payload).toBeNull();
    expect(ledger.exportEvents(PID, auditor).events.find((e) => e.seq === c.seq).payload.statement).toContain('rebar');
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10 }, contractor, { idempotencyKey: k(), confidentiality: 'secret' }).ok).toBe(false);
    expect(ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10 }, contractor, { idempotencyKey: k(), confidentiality: 'constructor' }).ok).toBe(false);
  });

  it('uses pseudonymous actor references that change with the ledger salt', () => {
    const a = seeded().ledger.exportEvents(PID).events[0].actorRef;
    const b = seeded({ actorSalt: 'other-salt' }).ledger.exportEvents(PID).events[0].actorRef;
    expect(a).toMatch(/^a-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('auth-1');
  });
});

describe('idempotency, retries and degraded mode', () => {
  it('returns the same event for a repeated request and rejects a changed body', () => {
    const { ledger } = seeded();
    const key = k();
    const body = { milestoneId: 'MS-FOUNDATION', percentComplete: 30 };
    const a = ledger.submitProgress(PID, body, contractor, { idempotencyKey: key });
    const b = ledger.submitProgress(PID, body, contractor, { idempotencyKey: key });
    expect(b.duplicate).toBe(true);
    expect(b.seq).toBe(a.seq);
    expect(ledger.exportEvents(PID).events).toHaveLength(4);
    expect(ledger.submitProgress(PID, { ...body, percentComplete: 31 }, contractor, { idempotencyKey: key }).code).toBe('IDEMPOTENCY_CONFLICT');
    expect(ledger.submitProgress(PID, body, contractor, { idempotencyKey: 'short' }).code).toBe('INVALID_INPUT');
  });

  it('does not record anything when persistence fails and succeeds on retry', () => {
    let down = true;
    const stored = [];
    const sink = { append: (e) => { if (down) throw new Error('disk offline'); stored.push(e); return true; } };
    const { ledger } = makeLedger({ sink });
    const open = { projectId: PID, title: 'Synthetic culvert rebuild', tenderRef: 'TND/SYN/001', idempotencyKey: 'open-key-0001' };
    const r1 = ledger.openProject(open, authority);
    expect(r1.code).toBe('STORE_UNAVAILABLE');
    expect(r1.retryable).toBe(true);
    expect(r1.nextStep).toContain('paper register');
    expect(ledger.getProject(PID)).toBeNull();
    down = false;
    expect(ledger.openProject(open, authority).ok).toBe(true);
    expect(stored).toHaveLength(1);
    expect(ledger.getProject(PID).events).toHaveLength(1);
    const sinkFalse = { append: () => false };
    const { ledger: l2 } = makeLedger({ sink: sinkFalse });
    expect(l2.openProject(open, authority).code).toBe('STORE_UNAVAILABLE');
  });

  it('keeps timestamps monotonic if the clock steps back', () => {
    const { ledger, clock } = seeded();
    clock.t -= 3 * DAY;
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10 }, contractor, { idempotencyKey: k() });
    const times = ledger.exportEvents(PID).events.map((e) => Date.parse(e.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('enforces the per-project size limit without losing data', () => {
    const { ledger } = makeLedger({ policy: { maxEventsPerProject: 3 } });
    ledger.openProject({ projectId: PID, title: 'Synthetic culvert rebuild', tenderRef: 'TND/SYN/001', idempotencyKey: k() }, authority);
    ledger.defineMilestone(PID, { milestoneId: 'MS-A1', title: 'First' }, authority, { idempotencyKey: k() });
    ledger.defineMilestone(PID, { milestoneId: 'MS-A2', title: 'Second' }, authority, { idempotencyKey: k() });
    const r = ledger.defineMilestone(PID, { milestoneId: 'MS-A3', title: 'Third' }, authority, { idempotencyKey: k() });
    expect(r.code).toBe('LEDGER_FULL');
    expect(ledger.exportEvents(PID).events).toHaveLength(3);
  });

  it('queues notifications until acknowledged', () => {
    const { ledger } = seeded();
    readyFoundation(ledger);
    ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    const pending = ledger.pullNotifications();
    expect(pending).toHaveLength(1);
    expect(pending[0].template).toBe('MILESTONE_CERTIFIED');
    expect(ledger.pullNotifications()).toHaveLength(1);
    ledger.ackNotifications([pending[0].id]);
    expect(ledger.pullNotifications()).toHaveLength(0);
  });
});

describe('tamper evidence', () => {
  function fullEvents() {
    const { ledger } = seeded();
    readyFoundation(ledger);
    ledger.decideMilestone(PID, { milestoneId: 'MS-FOUNDATION', decision: 'CERTIFIED', reasonCode: 'CHECKS_MET' }, authority, { idempotencyKey: k() });
    return { ledger, events: ledger.exportEvents(PID, authority).events };
  }
  const clone = (x) => JSON.parse(JSON.stringify(x));

  it('verifies a clean chain', () => {
    const { events } = fullEvents();
    expect(verifyChain(events, { projectId: PID }).ok).toBe(true);
  });

  it('detects an edited payload', () => {
    const { events } = fullEvents();
    const e = clone(events);
    e[5].payload.measured = 200;
    expect(verifyChain(e, { projectId: PID })).toMatchObject({ ok: false, reason: 'PAYLOAD_DIGEST_MISMATCH', brokenAt: 6 });
  });

  it('detects an edited header, a swapped order, a deleted middle event and a wrong project', () => {
    const { events } = fullEvents();
    const edited = clone(events);
    edited[3].actorRole = 'auditor';
    expect(verifyChain(edited).reason).toBe('HASH_MISMATCH');
    const swapped = clone(events);
    [swapped[2], swapped[3]] = [swapped[3], swapped[2]];
    expect(verifyChain(swapped).ok).toBe(false);
    const gap = clone(events);
    gap.splice(3, 1);
    expect(verifyChain(gap).reason).toBe('SEQUENCE_GAP');
    expect(verifyChain(clone(events), { projectId: 'PW-SYN-0099' }).reason).toBe('WRONG_PROJECT');
    expect(verifyChain('nope').ok).toBe(false);
    expect(verifyChain([null]).reason).toBe('MALFORMED_EVENT');
  });

  it('detects a re-hashed forgery through the link to the next event', () => {
    const { events } = fullEvents();
    const e = clone(events);
    e[2].type = 'PROGRESS_SUBMITTED';
    expect(verifyChain(e).ok).toBe(false);
  });

  it('detects tail truncation and a rewritten history with a signed checkpoint', () => {
    const { ledger } = seeded();
    readyFoundation(ledger);
    const cp = ledger.checkpoint(PID, auditor).checkpoint;
    const events = ledger.exportEvents(PID, authority).events;
    expect(verifyChain(events, { projectId: PID, checkpoint: cp }).ok).toBe(true);
    expect(verifyChain(events.slice(0, -1), { projectId: PID, checkpoint: cp }).reason).toBe('TRUNCATED_BEFORE_CHECKPOINT');
    const rewritten = clone(events);
    rewritten[3].hash = h(1).replace(/^../, 'aa').padEnd(64, '0');
    expect(verifyChain(rewritten, { projectId: PID, checkpoint: cp }).ok).toBe(false);
  });

  it('allows appending after a checkpoint', () => {
    const { ledger } = seeded();
    const cp = ledger.checkpoint(PID, auditor).checkpoint;
    ledger.submitProgress(PID, { milestoneId: 'MS-FOUNDATION', percentComplete: 10 }, contractor, { idempotencyKey: k() });
    expect(verifyChain(ledger.exportEvents(PID).events, { projectId: PID, checkpoint: cp }).ok).toBe(true);
  });

  it('verifies a redacted public export and a revealed payload', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Dust control is missing on site.' }, citizen, { idempotencyKey: k() });
    const pub = ledger.exportEvents(PID);
    expect(pub.events.some((e) => e.redacted)).toBe(true);
    expect(pub.chain.ok).toBe(true);
    const full = ledger.exportEvents(PID, auditor).events.find((e) => e.type === 'DISPUTE_RAISED');
    const redacted = pub.events.find((e) => e.type === 'DISPUTE_RAISED');
    expect(verifyRevealedPayload(redacted, full.payload, full.salt)).toBe(true);
    expect(verifyRevealedPayload(redacted, { ...full.payload, statement: 'Changed statement for test.' }, full.salt)).toBe(false);
  });

  it('is deterministic for the same inputs', () => {
    const a = seeded();
    const b = seeded();
    expect(a.ledger.exportEvents(PID).events.map((e) => e.hash)).toEqual(b.ledger.exportEvents(PID).events.map((e) => e.hash));
  });

  it('does not expose internal state through exports', () => {
    const { ledger } = seeded();
    const out = ledger.exportEvents(PID, authority);
    out.events[0].payload.title = 'Mutated';
    expect(ledger.exportEvents(PID, authority).events[0].payload.title).toBe('Synthetic culvert rebuild');
  });
});

describe('checkpoints and keys', () => {
  it('signs and verifies a checkpoint', () => {
    const { ledger } = seeded();
    const cp = ledger.checkpoint(PID, auditor).checkpoint;
    expect(cp.merkleRoot).toBe(merkleRoot(ledger.exportEvents(PID).events.map((e) => e.hash)));
    expect(verifyCheckpoint(cp, ledger.keyRing).ok).toBe(true);
    expect(verifyCheckpoint({ ...cp, count: cp.count - 1 }, ledger.keyRing).reason).toBe('INVALID_SIGNATURE');
    expect(verifyCheckpoint({ ...cp, keyId: 'k-missing' }, ledger.keyRing).reason).toBe('UNKNOWN_KEY');
    expect(verifyCheckpoint(null, ledger.keyRing).ok).toBe(false);
  });

  it('restricts who may publish checkpoints and fails safely without a key', () => {
    const { ledger } = seeded();
    expect(ledger.checkpoint(PID, contractor).code).toBe('FORBIDDEN');
    const bare = new WorksInspectionLedger({ keyRing: createKeyRing([]), now: () => T0, randomHex: () => '0'.repeat(32) });
    bare.openProject({ projectId: PID, title: 'Synthetic culvert rebuild', tenderRef: 'TND/SYN/001', idempotencyKey: k() }, authority);
    const r = bare.checkpoint(PID, auditor);
    expect(r.code).toBe('SIGNING_UNAVAILABLE');
    expect(r.retryable).toBe(true);
  });

  it('handles key rotation, retirement and revocation', () => {
    const ring = createKeyRing([
      { id: 'k-old', secret: 'synthetic-old-secret-0001', status: 'retired', notBefore: T0 - 10 * DAY, notAfter: T0 - DAY },
      { id: 'k-new', secret: 'synthetic-new-secret-0001', status: 'active', notBefore: T0 - DAY },
      { id: 'k-bad', secret: 'synthetic-bad-secret-0001', status: 'revoked', notBefore: T0 - 10 * DAY },
    ]);
    expect(ring.signingKey(T0).id).toBe('k-new');
    expect(ring.verifyingKey('k-old', T0 - 5 * DAY).key.id).toBe('k-old');
    expect(ring.verifyingKey('k-old', T0).reason).toBe('KEY_OUT_OF_WINDOW');
    expect(ring.verifyingKey('k-bad', T0 - 5 * DAY).reason).toBe('KEY_REVOKED');
    expect(ring.describe()).toHaveLength(3);
    expect(() => createKeyRing([{ id: 'k-x1', secret: 'short', status: 'active' }])).toThrow();
    expect(() => createKeyRing([{ id: 'k-x1', secret: SECRET, status: 'weird' }])).toThrow();
    expect(() => createKeyRing([{ id: 'k-x1', secret: SECRET, status: 'active' }, { id: 'k-x1', secret: SECRET, status: 'active' }])).toThrow();
  });

  it('computes a keyed MAC that depends on key and message', () => {
    const a = macHex(SECRET, 'm');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(macHex(SECRET, 'm')).toBe(a);
    expect(macHex(SECRET, 'n')).not.toBe(a);
    expect(macHex('another-secret-key-01', 'm')).not.toBe(a);
  });

  it('computes a stable merkle root', () => {
    expect(merkleRoot([])).toMatch(/^[0-9a-f]{64}$/);
    expect(merkleRoot(['a', 'b', 'c'])).toBe(merkleRoot(['a', 'b', 'c']));
    expect(merkleRoot(['a', 'b', 'c'])).not.toBe(merkleRoot(['a', 'c', 'b']));
  });
});

describe('retention and erasure', () => {
  it('erases restricted payloads after retention and keeps the chain valid', () => {
    const { ledger, clock } = seeded();
    const m = readyFoundation(ledger);
    const d = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Noise after permitted hours.' }, citizen, { idempotencyKey: k() });
    ledger.resolveDispute(PID, { disputeSeq: d.seq, resolution: 'UPHELD', explanation: 'Contractor reminded of hours.' }, auditor, { idempotencyKey: k() });
    clock.t += 1200 * DAY;
    expect(ledger.applyRetention(PID, contractor).code).toBe('FORBIDDEN');
    const r = ledger.applyRetention(PID, admin);
    expect(r.ok).toBe(true);
    expect(r.erased).toBe(2);
    const events = ledger.exportEvents(PID, auditor).events;
    expect(events.find((e) => e.seq === d.seq).erased).toBe(true);
    expect(events.find((e) => e.seq === d.seq).payload).toBeNull();
    expect(events.at(-1).type).toBe(EVENT_TYPES.PAYLOAD_ERASED);
    expect(verifyChain(events, { projectId: PID }).ok).toBe(true);
    expect(ledger.exportOps(auditor).entries.some((e) => e.action === 'RETENTION_ERASURE')).toBe(true);
    expect(ledger.applyRetention(PID, admin).erased).toBe(0);
  });

  it('keeps public events and anything tied to an open concern', () => {
    const { ledger, clock } = seeded();
    const m = readyFoundation(ledger);
    ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'MEASUREMENT_DISPUTED', statement: 'Still contested measurement.' }, citizen, { idempotencyKey: k() });
    clock.t += 5000 * DAY;
    expect(ledger.applyRetention(PID, admin).erased).toBe(0);
    expect(ledger.exportEvents(PID).events.every((e) => !e.erased)).toBe(true);
  });

  it('applies the shorter confidential window', () => {
    const { ledger, clock } = seeded();
    const m = readyFoundation(ledger);
    const c = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'SAFETY_CONCERN', statement: 'Unsafe scaffold near the path.' }, citizen, { idempotencyKey: k(), confidentiality: 'CONFIDENTIAL' });
    ledger.resolveDispute(PID, { disputeSeq: c.seq, resolution: 'UPHELD', explanation: 'Scaffold was fixed and checked.' }, auditor, { idempotencyKey: k() });
    clock.t += 400 * DAY;
    const r = ledger.applyRetention(PID, admin);
    expect(r.seqs).toContain(c.seq);
    expect(r.seqs.length).toBe(1);
  });

  it('shows erased entries honestly in the timeline', () => {
    const { ledger, clock } = seeded();
    const m = readyFoundation(ledger);
    const d = ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Noise after permitted hours.' }, citizen, { idempotencyKey: k() });
    ledger.resolveDispute(PID, { disputeSeq: d.seq, resolution: 'UPHELD', explanation: 'Contractor reminded of hours.' }, auditor, { idempotencyKey: k() });
    clock.t += 1200 * DAY;
    ledger.applyRetention(PID, admin);
    const t = ledger.timeline(PID, auditor);
    expect(t.lines.find((l) => l.seq === d.seq).text).toContain('erased');
  });
});

describe('reading, accessibility and manual fallback', () => {
  it('builds plain-language timeline lines for screen readers', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    ledger.correctEvent(PID, { targetSeq: m.seq, reasonCode: 'WRONG_VALUE', explanation: 'Rechecked value.', replacement: { measured: 190 } }, inspector, { idempotencyKey: k() });
    const t = ledger.timeline(PID);
    expect(t.lines[0].text).toBe('Entry 1, 2026-12-08: project opened by project authority: project opened: Synthetic culvert rebuild.');
    expect(t.lines.every((l) => l.screenReaderText === l.text)).toBe(true);
    expect(t.lines[m.seq - 1].text).toContain('corrected later');
    expect(t.manualFallback).toContain('printed ledger sheet');
    for (const l of t.lines) expect(l.text).toMatch(/^[\x20-\x7e]+$/);
  });

  it('hides restricted details from a role that may not read them', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Dust control is missing on site.' }, contractor, { idempotencyKey: k() });
    const lines = ledger.timeline(PID, citizen).lines;
    expect(lines.at(-1).text).toContain('not available to your role');
    expect(ledger.timeline(PID, auditor).lines.at(-1).text).toContain('concern raised');
  });

  it('prints a paper sheet for the manual fallback', () => {
    const { ledger } = seeded();
    const s = ledger.paperSheet(PID);
    expect(s.rows).toHaveLength(3);
    expect(s.rows[0]).toMatch(/^0001 2026-12-08 PROJECT_OPENED [0-9a-f]{8}$/);
    expect(s.footer).toContain('Head code');
    expect(ledger.paperSheet('PW-NONE-1').code).toBe('UNKNOWN_PROJECT');
  });

  it('records restricted reads in the operations log and limits who reads it', () => {
    const { ledger } = seeded();
    const m = readyFoundation(ledger);
    ledger.raiseDispute(PID, { targetSeq: m.seq, category: 'PROCESS_CONCERN', statement: 'Dust control is missing on site.' }, contractor, { idempotencyKey: k() });
    ledger.exportEvents(PID, auditor);
    expect(ledger.exportOps(auditor).entries.some((e) => e.action === 'RESTRICTED_READ')).toBe(true);
    expect(ledger.exportOps(citizen).code).toBe('FORBIDDEN');
  });

  it('detects tampering with the operations log', () => {
    const { ledger } = seeded();
    ledger.checkpoint(PID, auditor);
    ledger.checkpoint(PID, auditor);
    expect(ledger.verifyOps().ok).toBe(true);
    ledger.ops[0].detail.count = 99;
    expect(ledger.verifyOps()).toEqual({ ok: false, brokenAt: 1 });
  });

  it('answers unknown projects and milestones with guidance', () => {
    const { ledger } = seeded();
    const r = ledger.assessMilestone('PW-NONE-1', 'MS-X1');
    expect(r.code).toBe('UNKNOWN_PROJECT');
    expect(r.nextStep).toBeTruthy();
    expect(ledger.assessMilestone(PID, 'MS-NOPE').code).toBe('UNKNOWN_MILESTONE');
    expect(ledger.exportEvents('PW-NONE-1').code).toBe('UNKNOWN_PROJECT');
    expect(ledger.timeline('PW-NONE-1').code).toBe('UNKNOWN_PROJECT');
  });
});
