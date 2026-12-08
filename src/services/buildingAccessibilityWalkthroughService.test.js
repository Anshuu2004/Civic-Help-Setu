import { beforeAll, describe, expect, it } from 'vitest';
import {
  AccessibilityAuditError,
  DISCLAIMER,
  REVIEW_ROLES,
  RULES_VERSION,
  TEST_STANDARD_PACK,
  assertMediaExportable,
  buildRemediationReport,
  createAuditLog,
  createAuditSession,
  createReviewQueue,
  evaluateChecklist,
  evaluatePredictions,
  listStandards,
  proposeObservation,
  registerStandard,
  renderReportHtml,
  renderReportText,
  resolveObservation,
  resolveStandard,
  stableHash,
  validateAnswer,
} from './buildingAccessibilityWalkthroughService';

// SYNTHETIC fixtures only. The pack and all measurements are invented for tests.
const NOW = '2026-12-08T10:00:00.000Z';
const H = (c) => c.repeat(14);
const surveyor = { type: 'human', id: 'surveyor-1', role: 'surveyor' };
const auditor = { type: 'human', id: 'auditor-1', role: 'auditor', credentialRef: 'cred-77' };
const pack = TEST_STANDARD_PACK;
const check = (id) => pack.checks.find((c) => c.id === id);
const measured = (checkId, value, over = {}) => ({ checkId, value, unit: check(checkId).unit, source: 'tape', uncertainty: 1, ...over });

beforeAll(() => {
  registerStandard(TEST_STANDARD_PACK);
});

const goodAnswers = () => [
  measured('ent.door_width', 95),
  { checkId: 'ent.step_free', value: true },
  measured('ramp.slope', 6),
  { checkId: 'ramp.handrail', value: false },
  measured('lift.car_width', 120),
  { checkId: 'lift.audio_call', value: true },
  measured('toilet.clear_turn', 140),
  { checkId: 'toilet.grab_bar', notAssessed: true, reason: 'door was locked' },
  { checkId: 'tactile.continuous', exception: { note: 'building has no tactile path by design, see plan' } },
];

describe('standards packs', () => {
  it('registers a pack once and refuses to replace it', () => {
    expect(listStandards()).toContain('SYNTHETIC-TEST-PACK@1.0.0');
    expect(() => registerStandard(TEST_STANDARD_PACK)).toThrow(/cannot be replaced/);
  });
  it('resolves exact versions and the latest effective version', () => {
    registerStandard({ ...TEST_STANDARD_PACK, version: '1.1.0', effectiveFrom: '2027-06-01' });
    expect(resolveStandard('SYNTHETIC-TEST-PACK', '1.0.0').version).toBe('1.0.0');
    expect(resolveStandard('SYNTHETIC-TEST-PACK', undefined, NOW).version).toBe('1.0.0');
    expect(resolveStandard('SYNTHETIC-TEST-PACK', undefined, '2027-07-01T00:00:00Z').version).toBe('1.1.0');
    expect(() => resolveStandard('SYNTHETIC-TEST-PACK', '9.9.9')).toThrow(/no pack/);
    expect(() => resolveStandard('nope', undefined, NOW)).toThrow(/no effective pack/);
    expect(() => resolveStandard('SYNTHETIC-TEST-PACK', undefined, '2020-01-01T00:00:00Z')).toThrow(AccessibilityAuditError);
  });
  it('rejects malformed packs', () => {
    const base = { id: 'p1', version: '1.0.0', effectiveFrom: '2026-01-01', checks: [{ ...pack.checks[0] }] };
    expect(() => registerStandard(null)).toThrow(/pack id/);
    expect(() => registerStandard({ ...base, version: '1' })).toThrow(/x.y.z/);
    expect(() => registerStandard({ ...base, effectiveFrom: 'x' })).toThrow(/effectiveFrom/);
    expect(() => registerStandard({ ...base, checks: [] })).toThrow(/needs checks/);
    expect(() => registerStandard({ ...base, checks: [base.checks[0], base.checks[0]] })).toThrow(/duplicate/);
    expect(() => registerStandard({ ...base, checks: [{ ...base.checks[0], element: 'roof' }] })).toThrow(/unknown element/);
    expect(() => registerStandard({ ...base, checks: [{ ...base.checks[0], impact: 'huge' }] })).toThrow(/unknown impact/);
    expect(() => registerStandard({ ...base, checks: [{ ...base.checks[0], unit: 'furlong' }] })).toThrow(/bad value or unit/);
    expect(() => registerStandard({ ...base, checks: [{ ...base.checks[0], type: 'weird' }] })).toThrow(/unknown type/);
    expect(() => registerStandard({ ...base, checks: [{ ...base.checks[0], remediation: ' ' }] })).toThrow(/remediation/);
    expect(() => registerStandard({ ...base, checks: [{ id: 'b', element: 'ramp', type: 'boolean', expected: 'yes', impact: 'minor', remediation: 'x' }] })).toThrow(/boolean/);
  });
  it('labels the bundled pack as synthetic', () => {
    expect(TEST_STANDARD_PACK.title).toMatch(/not a real standard/);
  });
});

describe('answer validation', () => {
  it('accepts measured, boolean, not-assessed and exception answers', () => {
    expect(validateAnswer(check('ent.door_width'), measured('ent.door_width', 100))).toEqual({ ok: true, kind: 'measured' });
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', value: false })).toEqual({ ok: true, kind: 'boolean' });
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', notAssessed: true, reason: 'no access' }).kind).toBe('not_assessed');
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', exception: { note: 'documented exception reason' } }).kind).toBe('exception');
  });
  it('refuses a dimension taken from an image estimate', () => {
    const v = validateAnswer(check('ent.door_width'), measured('ent.door_width', 100, { source: 'cv_estimate' }));
    expect(v.ok).toBe(false);
    expect(v.errors).toContain('source:image_estimates_not_allowed');
  });
  it('rejects wrong unit, range, uncertainty, missing reasons and wrong ids', () => {
    expect(validateAnswer(check('ent.door_width'), measured('ent.door_width', 100, { unit: 'percent' })).errors).toContain('unit');
    expect(validateAnswer(check('ent.door_width'), measured('ent.door_width', -3)).errors).toContain('value');
    expect(validateAnswer(check('ent.door_width'), measured('ent.door_width', 100, { uncertainty: 99999 })).errors).toContain('uncertainty');
    expect(validateAnswer(check('ent.door_width'), measured('ent.door_width', 100, { source: 'guess' })).errors).toContain('source');
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', value: 'yes' }).errors).toEqual(['value']);
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', notAssessed: true }).errors).toEqual(['reason']);
    expect(validateAnswer(check('ent.step_free'), { checkId: 'ent.step_free', exception: { note: 'short' } }).errors).toEqual(['exception.note']);
    expect(validateAnswer(check('ent.step_free'), { checkId: 'other' }).errors).toEqual(['checkId']);
    expect(validateAnswer(check('ent.step_free'), null).ok).toBe(false);
  });
});

describe('checklist evaluation', () => {
  const ev = (answers) => evaluateChecklist(pack, answers);
  const row = (e, id) => e.rows.find((r) => r.checkId === id);
  it('evaluates min and max limits and booleans', () => {
    const e = ev(goodAnswers());
    expect(row(e, 'ent.door_width').result).toBe('meets_listed_requirement');
    expect(row(e, 'ramp.slope').result).toBe('meets_listed_requirement');
    expect(row(e, 'ramp.handrail').result).toBe('does_not_meet');
    expect(row(e, 'toilet.clear_turn').result).toBe('does_not_meet');
    expect(row(e, 'toilet.grab_bar')).toMatchObject({ result: 'not_assessed', reason: 'auditor_marked_not_assessed' });
    expect(row(e, 'tactile.continuous').result).toBe('exception_recorded');
    expect(e.standard).toEqual({ id: 'SYNTHETIC-TEST-PACK', version: '1.0.0' });
  });
  it('treats a measurement inside its uncertainty of the limit as inconclusive', () => {
    expect(row(ev([measured('ent.door_width', 91, { uncertainty: 2 })]), 'ent.door_width').result).toBe('inconclusive_remeasure');
    expect(row(ev([measured('ent.door_width', 93, { uncertainty: 2 })]), 'ent.door_width').result).toBe('meets_listed_requirement');
    expect(row(ev([measured('ramp.slope', 9, { uncertainty: 1 })]), 'ramp.slope').result).toBe('inconclusive_remeasure');
    expect(row(ev([measured('ramp.slope', 12, { uncertainty: 1 })]), 'ramp.slope').result).toBe('does_not_meet');
  });
  it('never counts a missing answer as a pass', () => {
    const e = ev([]);
    expect(e.summary.not_assessed).toBe(pack.checks.length);
    expect(e.summary.meets_listed_requirement).toBe(0);
  });
  it('marks an invalid answer instead of guessing', () => {
    expect(row(ev([measured('ent.door_width', 100, { source: 'cv_estimate' })]), 'ent.door_width').result).toBe('invalid_answer');
  });
  it('summarises per element and is deterministic', () => {
    const e = ev(goodAnswers());
    expect(e.byElement.ramp).toEqual({ checks: 2, doesNotMeet: 1, openItems: 0 });
    expect(JSON.stringify(ev(goodAnswers()))).toBe(JSON.stringify(e));
    expect(e.rulesVersion).toBe(RULES_VERSION);
  });
  it('never uses the word compliant in results', () => {
    expect(JSON.stringify(ev(goodAnswers())).toLowerCase()).not.toContain('compliant');
  });
});

describe('computer-vision proposals', () => {
  const raw = (over = {}) => ({ observationId: 'o-1', element: 'ramp', kind: 'handrail_visible', confidence: 0.9, modelVersion: 'test-model-0', frame: { mediaHash: H('a'), maskingStatus: 'masked' }, ...over });
  it('records a proposal that cannot affect the checklist', () => {
    const p = proposeObservation(raw(), NOW);
    expect(p.ok).toBe(true);
    expect(p.observation).toMatchObject({ status: 'proposed', affectsChecklist: false, modelVersion: 'test-model-0' });
    expect(proposeObservation(raw({ confidence: 0.3 }), NOW).observation.status).toBe('proposed_low_confidence');
  });
  it('lists invalid fields', () => {
    const p = proposeObservation(raw({ observationId: '../', element: 'roof', kind: 'x', confidence: 5, frame: { mediaHash: 'z', maskingStatus: 'maybe' } }), NOW);
    expect(p.errors).toEqual(['observationId', 'element', 'kind', 'confidence', 'frame.mediaHash', 'frame.maskingStatus']);
    expect(proposeObservation(null, NOW).ok).toBe(false);
  });
  it('lets only a human auditor resolve a proposal, once, with a reason', () => {
    const o = proposeObservation(raw(), NOW).observation;
    expect(() => resolveObservation(o, { type: 'system', id: 'm', role: 'auditor' }, 'confirm', 'looks right', NOW)).toThrow(/human/);
    expect(() => resolveObservation(o, surveyor, 'confirm', 'looks right', NOW)).toThrow(/cannot decide/);
    expect(() => resolveObservation(o, auditor, 'maybe', 'looks right', NOW)).toThrow(/confirm or reject/);
    expect(() => resolveObservation(o, auditor, 'confirm', 'no', NOW)).toThrow(/reason/);
    const done = resolveObservation(o, auditor, 'confirm', 'matches photo 3', NOW);
    expect(done).toMatchObject({ status: 'confirmed', resolvedBy: 'auditor-1' });
    expect(() => resolveObservation(done, auditor, 'reject', 'changed my mind', NOW)).toThrow(/already resolved/);
  });
});

describe('media privacy gate', () => {
  it('blocks export while any media is unmasked', () => {
    const a = proposeObservation({ observationId: 'o-1', element: 'ramp', kind: 'ramp_visible', confidence: 0.9, frame: { mediaHash: H('a'), maskingStatus: 'pending' } }, NOW).observation;
    const b = proposeObservation({ observationId: 'o-2', element: 'ramp', kind: 'ramp_visible', confidence: 0.9, frame: { mediaHash: H('b'), maskingStatus: 'masked' } }, NOW).observation;
    expect(() => assertMediaExportable([a, b])).toThrow(/o-1/);
    expect(assertMediaExportable([b])).toEqual({ ok: true, mediaCount: 1 });
  });
});

describe('session, sign-off and report', () => {
  function build({ withObs = false } = {}) {
    const s = createAuditSession({ buildingRef: 'bld-1', surveyor, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '1.0.0', now: NOW });
    for (const a of goodAnswers()) s.recordAnswer(surveyor, a);
    if (withObs) s.addObservation(proposeObservation({ observationId: 'o-1', element: 'ramp', kind: 'handrail_visible', confidence: 0.9, frame: { mediaHash: H('a'), maskingStatus: 'masked' } }, NOW).observation);
    return s;
  }
  it('rejects bad creation inputs', () => {
    expect(() => createAuditSession({ buildingRef: '../x', surveyor, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '1.0.0', now: NOW })).toThrow(/buildingRef/);
    expect(() => createAuditSession({ buildingRef: 'b', surveyor: { type: 'system', id: 'x', role: 'surveyor' }, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '1.0.0', now: NOW })).toThrow(/human/);
    expect(() => createAuditSession({ buildingRef: 'b', surveyor, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '7.0.0', now: NOW })).toThrow(/no pack/);
  });
  it('rejects unknown checks, invalid answers and non-human recorders', () => {
    const s = createAuditSession({ buildingRef: 'bld-1', surveyor, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '1.0.0', now: NOW });
    expect(() => s.recordAnswer(surveyor, { checkId: 'nope', value: true })).toThrow(/not in the standards pack/);
    expect(() => s.recordAnswer(surveyor, measured('ent.door_width', 100, { source: 'cv_estimate' }))).toThrow(/image_estimates/);
    expect(() => s.recordAnswer({ type: 'human', id: 'x', role: 'citizen' }, { checkId: 'ent.step_free', value: true })).toThrow(/cannot decide/);
  });
  it('blocks sign-off before submission, by the surveyor, without credentials or statement', () => {
    const s = build();
    expect(() => s.signOff(auditor, 'I reviewed all items')).toThrow(/submitted/);
    s.submit(surveyor);
    expect(() => s.signOff({ ...auditor, id: 'surveyor-1' }, 'I reviewed all items')).toThrow(/must not be the person/);
    expect(() => s.signOff({ type: 'human', id: 'a2', role: 'auditor' }, 'I reviewed all items')).toThrow(/credential/);
    expect(() => s.signOff(auditor, 'ok')).toThrow(/statement/);
    expect(() => s.signOff(surveyor, 'I reviewed all items')).toThrow(/cannot decide|must not/);
  });
  it('blocks sign-off while a proposed observation is unresolved', () => {
    const s = build({ withObs: true });
    s.submit(surveyor);
    expect(() => s.signOff(auditor, 'I reviewed all items')).toThrow(/unresolved observations: o-1/);
  });
  it('signs off once complete, freezes the session and hashes the content', () => {
    const s = build({ withObs: true });
    s.resolveObservation(auditor, 'o-1', 'confirm', 'handrail visible in photo');
    s.submit(surveyor);
    const so = s.signOff(auditor, 'I reviewed all items and photos');
    expect(so).toMatchObject({ by: 'auditor-1', credentialRef: 'cred-77' });
    expect(so.contentHash).toMatch(/^[0-9a-f]{14}$/);
    expect(s.status()).toBe('signed_off');
    expect(() => s.recordAnswer(surveyor, { checkId: 'ent.step_free', value: true })).toThrow(/signed_off/);
    expect(() => s.reopen(auditor, 'trying to edit')).toThrow(/only a submitted/);
    expect(s.snapshot().events.map((e) => e.event)).toContain('signed_off');
  });
  it('lets an auditor return a submitted session to draft with a reason', () => {
    const s = build();
    s.submit(surveyor);
    expect(() => s.reopen(auditor, 'no')).toThrow(/reason/);
    s.reopen(auditor, 'door width needs remeasuring');
    expect(s.status()).toBe('draft');
  });
  it('produces an unsigned report for a draft and a signed one after sign-off', () => {
    const s = build();
    const draft = buildRemediationReport(s, 'Test Hall');
    expect(draft.status).toBe('unsigned');
    expect(draft.signOff).toBeNull();
    s.submit(surveyor);
    s.signOff(auditor, 'I reviewed all items');
    const final = buildRemediationReport(s, 'Test Hall');
    expect(final.status).toBe('signed_off');
    expect(final.signOff.by).toBe('auditor-1');
  });
  it('orders actions by impact and lists open items', () => {
    const r = buildRemediationReport(build(), 'Test Hall');
    expect(r.actions.map((a) => a.checkId)).toEqual(['ramp.handrail', 'toilet.clear_turn']);
    expect(r.actions[0].action).toMatch(/handrails/);
    expect(r.openItems.map((o) => o.checkId)).toContain('toilet.grab_bar');
    expect(r.disclaimer).toBe(DISCLAIMER);
    expect(JSON.stringify(r).toLowerCase()).not.toContain('"compliant');
  });
  it('refuses to build a report that references unmasked media', () => {
    const s = build();
    s.addObservation(proposeObservation({ observationId: 'o-9', element: 'ramp', kind: 'ramp_visible', confidence: 0.9, frame: { mediaHash: H('c'), maskingStatus: 'pending' } }, NOW).observation);
    expect(() => buildRemediationReport(s)).toThrow(/not masked/);
  });
  it('reports only hashes and counts for evidence', () => {
    const s = build({ withObs: true });
    s.resolveObservation(auditor, 'o-1', 'confirm', 'handrail visible in photo');
    const r = buildRemediationReport(s);
    expect(r.evidence).toEqual({ confirmedObservations: 1, rejectedObservations: 0, mediaHashes: [H('a')] });
  });
});

describe('accessible export', () => {
  const report = () => {
    const s = createAuditSession({ buildingRef: 'bld-1', surveyor, standardId: 'SYNTHETIC-TEST-PACK', standardVersion: '1.0.0', now: NOW });
    for (const a of goodAnswers()) s.recordAnswer(surveyor, a);
    return buildRemediationReport(s, 'Test Hall');
  };
  it('text export states status in words and includes the disclaimer', () => {
    const t = renderReportText(report());
    expect(t).toContain('unsigned draft, not final');
    expect(t).toContain('Actions needed (2)');
    expect(t).toContain('not a certificate');
    expect(t).not.toMatch(/\bcompliant\b/i);
  });
  it('html export has language, one h1, captioned scoped table and escaped text', () => {
    const r = { ...report(), buildingLabel: '<img src=x onerror=alert(1)>' };
    const h = renderReportHtml(r, { lang: 'en-IN' });
    expect(h).toContain('lang="en-IN"');
    expect(h.match(/<h1/g)).toHaveLength(1);
    expect(h).toContain('<caption>');
    expect(h).toContain('scope="col"');
    expect(h).toContain('scope="row"');
    expect(h).not.toContain('<img');
    expect(h).toContain('&lt;img');
  });
  it('falls back to a safe lang attribute and handles empty actions', () => {
    const r = { ...report(), actions: [], openItems: [] };
    const h = renderReportHtml(r, { lang: '"><script>' });
    expect(h).toContain('lang="en"');
    expect(h).toContain('No actions recorded.');
    expect(renderReportText(r)).toContain('None recorded.');
  });
});

describe('review queue for disputes and evaluation', () => {
  it('lets a building owner appeal an auditor decision and a different auditor resolve it', () => {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: NOW, roles: REVIEW_ROLES });
    queue.enqueue({ subjectId: 'finding-ramp-slope', requiredRole: 'auditor', summary: { checkId: 'ramp.slope' } });
    queue.decide('finding-ramp-slope', auditor, 'approve', 'measurement confirmed twice');
    queue.appeal('finding-ramp-slope', 'owner-ref-1', 'measured at the wrong point');
    expect(() => queue.resolveAppeal('finding-ramp-slope', auditor, 'overturn')).toThrow(/different person/);
    queue.resolveAppeal('finding-ramp-slope', { type: 'human', id: 'auditor-2', role: 'auditor' }, 'overturn');
    expect(queue.get('finding-ramp-slope').status).toBe('rejected');
    expect(audit.verify().ok).toBe(true);
    expect(stableHash('a')).toHaveLength(14);
  });
  it('evaluates synthetic observation proposals with slice and support guards', () => {
    const samples = Array.from({ length: 30 }, (_, i) => ({ truth: i % 3 ? 'present' : 'absent', predicted: i % 10 === 0 ? 'absent' : i % 3 ? 'present' : 'absent', subgroup: i < 20 ? 'indoor' : 'outdoor', quality: i % 4 ? 'ok' : 'low' }));
    const r = evaluatePredictions(samples, { minSupport: 10 });
    expect(r.bySubgroup.outdoor.insufficientSupport).toBeUndefined();
    expect(r.overall.perClass.present.recall).toBeGreaterThan(0.5);
    expect(evaluatePredictions(samples.slice(0, 5), { minSupport: 10 }).overall.insufficientSupport).toBe(true);
  });
});

describe('shared review queue, appeal and audit', () => {
  const T = '2026-12-08T10:00:00.000Z';
  const roles = { reviewer: ['reviewer', 'supervisor'], supervisor: ['supervisor'] };
  const human = (role, id = 'person-1') => ({ type: 'human', id, role });
  function setup() {
    const audit = createAuditLog();
    const queue = createReviewQueue({ audit, now: T, roles });
    queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer', summary: { kind: 'synthetic', score: 0.4 } });
    return { audit, queue };
  }

  it('enqueues, lists and gets items', () => {
    const { queue } = setup();
    expect(queue.list('pending')).toHaveLength(1);
    expect(queue.get('case-1').status).toBe('pending');
    expect(queue.get('nope')).toBeNull();
  });
  it('rejects bad ids, unknown roles and duplicates', () => {
    const { queue } = setup();
    expect(() => queue.enqueue({ subjectId: '../x', requiredRole: 'reviewer' })).toThrow(/subjectId/);
    expect(() => queue.enqueue({ subjectId: 'c2', requiredRole: 'wizard' })).toThrow(/unknown required role/);
    expect(() => queue.enqueue({ subjectId: 'case-1', requiredRole: 'reviewer' })).toThrow(/already queued/);
  });
  it('accepts only human actors in an allowed role, with a reason', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', { type: 'system', id: 'model', role: 'reviewer' }, 'approve', 'auto approve')).toThrow(/human/);
    expect(() => queue.decide('case-1', human('citizen'), 'approve', 'not allowed')).toThrow(/cannot decide/);
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'no')).toThrow(/reason/);
    expect(() => queue.decide('case-1', human('reviewer'), 'maybe', 'long enough')).toThrow(/decision/);
    expect(() => queue.decide('missing', human('reviewer'), 'approve', 'long enough')).toThrow(/no such item/);
  });
  it('supports correction and refuses a second decision', () => {
    const { queue } = setup();
    expect(() => queue.decide('case-1', human('reviewer'), 'correct', 'wrong class')).toThrow(/correction/);
    const done = queue.decide('case-1', human('reviewer'), 'correct', 'wrong class', { label: 'other' });
    expect(done.status).toBe('corrected');
    expect(done.correction).toEqual({ label: 'other' });
    expect(() => queue.decide('case-1', human('reviewer'), 'approve', 'second try')).toThrow(/corrected/);
  });
  it('allows an appeal that a different person resolves', () => {
    const { queue } = setup();
    expect(() => queue.appeal('case-1', 'ref-1', 'too early to appeal')).toThrow(/decided/);
    queue.decide('case-1', human('reviewer', 'person-1'), 'reject', 'not enough evidence');
    queue.appeal('case-1', 'ref-1', 'new evidence is available');
    expect(() => queue.appeal('case-1', 'ref-1', 'a second appeal')).toThrow(/already exists/);
    expect(() => queue.resolveAppeal('case-1', human('supervisor', 'person-1'), 'overturn')).toThrow(/different person/);
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'overturn')).not.toThrow();
    expect(queue.get('case-1').status).toBe('approved');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-3'), 'uphold')).toThrow(/no open appeal/);
  });
  it('validates appeal outcomes and text', () => {
    const { queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'looks right');
    expect(() => queue.appeal('case-1', 'r', 'x')).toThrow(/reason/);
    queue.appeal('case-1', 'r', 'please look again');
    expect(() => queue.resolveAppeal('case-1', human('reviewer', 'person-2'), 'maybe')).toThrow(/uphold or overturn/);
  });
  it('writes a verifiable audit chain without free text', () => {
    const { audit, queue } = setup();
    queue.decide('case-1', human('reviewer'), 'approve', 'a private free text note');
    const events = audit.all();
    expect(events.map((e) => e.type)).toEqual(['review.enqueued', 'review.approved']);
    expect(JSON.stringify(events)).not.toContain('private free text');
    expect(audit.verify()).toEqual({ ok: true, brokenAt: null });
  });
  it('detects a signer mismatch as a broken chain', () => {
    let calls = 0;
    const log = createAuditLog({ sign: (s) => (calls++ < 2 ? `h${s.length}` : 'changed') });
    log.append('some.event', 'a', 's', {}, T);
    log.append('some.event', 'a', 's', {}, T);
    expect(log.verify().ok).toBe(false);
  });
  it('drops personal-looking keys, truncates strings and rejects bad event names', () => {
    const log = createAuditLog();
    const e = log.append('privacy.check', 'a', 's', { email: 'x@y.z', phoneNumber: '1', photoUrl: 'u', gpsLat: 1, bodyText: 'secret', level: 'watch', note: 'n'.repeat(500), nested: { a: 1 } }, T);
    expect(Object.keys(e.detail).sort()).toEqual(['level', 'note']);
    expect(e.detail.note.length).toBe(200);
    expect(() => log.append('Bad Type', 'a', 's', {}, T)).toThrow(/snake_case/);
    expect(() => log.append('ok.type', 'a', 's', {}, 'not a time')).toThrow(/valid time/);
  });
  it('hashes deterministically', () => {
    expect(stableHash('abc')).toBe(stableHash('abc'));
    expect(stableHash('abc')).not.toBe(stableHash('abd'));
    expect(stableHash('abc')).toMatch(/^[0-9a-f]{14}$/);
  });
});

describe('shared evaluation harness', () => {
  // Synthetic labelled samples with a fixed pattern.
  function samples() {
    const out = [];
    for (let i = 0; i < 40; i += 1) {
      const truth = i % 2 === 0 ? 'a' : 'b';
      let predicted = truth;
      if (i % 10 === 0) predicted = 'b';
      if (i % 7 === 1) predicted = 'a';
      if (i % 13 === 3) predicted = null;
      out.push({ truth, predicted, subgroup: i < 30 ? 'group_x' : 'group_y', quality: i % 4 === 0 ? 'low' : 'ok' });
    }
    return out;
  }
  it('computes exact precision and recall on a hand-computed case', () => {
    const r = evaluatePredictions([
      { truth: 'a', predicted: 'a' },
      { truth: 'a', predicted: 'b' },
      { truth: 'b', predicted: 'a' },
      { truth: 'b', predicted: 'b' },
    ], { minSupport: 1 });
    expect(r.overall.perClass.a).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
    expect(r.overall.accuracyOnAnswered).toBe(0.5);
  });
  it('slices by subgroup and quality and is deterministic', () => {
    const r = evaluatePredictions(samples());
    expect(Object.keys(r.bySubgroup)).toEqual(['group_x', 'group_y']);
    expect(r.lowQuality.n).toBe(10);
    expect(r.goodQuality.n).toBe(30);
    expect(JSON.stringify(evaluatePredictions(samples()))).toBe(JSON.stringify(r));
    expect(r.note).toMatch(/not a claim about real-world/);
  });
  it('withholds numbers for slices below minimum support', () => {
    const r = evaluatePredictions(samples(), { minSupport: 20 });
    expect(r.bySubgroup.group_y.insufficientSupport).toBe(true);
    expect(r.bySubgroup.group_y.perClass.a.precision).toBeNull();
    expect(r.bySubgroup.group_y.accuracyOnAnswered).toBeNull();
  });
  it('counts abstentions as lost coverage, not as correct answers', () => {
    const r = evaluatePredictions([{ truth: 'a', predicted: null }, { truth: 'a', predicted: 'a' }], { minSupport: 1 });
    expect(r.overall.abstained).toBe(1);
    expect(r.overall.coverage).toBe(0.5);
    expect(r.overall.perClass.a.recall).toBe(0.5);
  });
  it('rejects empty input', () => {
    expect(() => evaluatePredictions([])).toThrow(/non-empty/);
    expect(() => evaluatePredictions('x')).toThrow(AccessibilityAuditError);
  });
});
