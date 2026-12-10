import { describe, expect, it } from 'vitest';
import {
  DISCLAIMER,
  TEST_STANDARD_PACK,
  createAuditLog,
  listStandards,
  stableHash,
} from './buildingAccessibilityWalkthroughService.js';
import {
  SYNTHETIC_PACK_CONFIG,
  packContentHash,
  packNotice,
  packSummary,
  packsForJurisdiction,
  parsePackConfigsJson,
  registerPackConfigs,
  validatePackConfig,
} from './buildingAccessibilityStandardsConfig.js';
import {
  DEMO_BUILDINGS,
  GUIDED_STEPS,
  applySignOff,
  buildAuditReport,
  chainAuditEntry,
  checkText,
  createBuildingAccessibilityAuditWorkflow,
  describeRecord,
  letterId,
  normaliseAnswer,
  resolveAuditJurisdiction,
  resolveAuditRole,
  resolveAuditorCredential,
  verifyAuditWindow,
} from './buildingAccessibilityAuditWorkflow.js';
import { createMemoryAuditStore } from './buildingAccessibilityAuditMemoryStore.js';
import { CONFIGURED_STANDARD_PACKS } from '../data/buildingAccessibilityStandardPacks.js';

// SYNTHETIC fixtures only: staff refs, buildings, packs and measurements are invented.
const NOW_MS = Date.parse('2026-12-09T10:00:00Z');
const SYN_KEY = 'SYNTHETIC-TEST-PACK@1.0.0';
const surveyor = { ref: 'stf-surveyor-a', role: 'surveyor', jurisdiction: 'demo-ward-a' };
const surveyor2 = { ref: 'stf-surveyor-other', role: 'surveyor', jurisdiction: 'demo-ward-a' };
const surveyorB = { ref: 'stf-surveyor-b', role: 'surveyor', jurisdiction: 'demo-ward-b' };
const auditor = { ref: 'stf-auditor-a', role: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'REG-SYN-001' };
const auditor2 = { ref: 'stf-auditor-two', role: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'REG-SYN-002' };
const auditorNoCred = { ref: 'stf-auditor-nocred', role: 'auditor', jurisdiction: 'demo-ward-a' };
const coordinator = { ref: 'stf-coordinator', role: 'coordinator', jurisdiction: '*' };

const measured = (checkId, value, unit, extra = {}) => ({ checkId, value, unit, source: 'tape', uncertainty: 1, ...extra });
const STEP_ANSWERS = {
  entrance: [measured('ent.door_width', 95, 'cm'), { checkId: 'ent.step_free', value: false }],
  ramp: [measured('ramp.slope', 8.5, 'percent', { uncertainty: 1 }), { checkId: 'ramp.handrail', value: true }],
  lift: [{ checkId: 'lift.car_width', notAssessed: true, reason: 'Lift locked for maintenance' }, { checkId: 'lift.audio_call', value: false }],
  accessible_toilet: [measured('toilet.clear_turn', 140, 'cm', { source: 'laser', uncertainty: 2 }), { checkId: 'toilet.grab_bar', exception: { note: 'Heritage wall, fixing not permitted by the trust' } }],
  tactile_path: [{ checkId: 'tactile.continuous', value: true }, measured('tactile.contrast', 45, 'percent')],
};

function setup({ allowSynthetic = true, packConfigs } = {}) {
  const store = createMemoryAuditStore();
  let n = 0;
  const wf = createBuildingAccessibilityAuditWorkflow({
    store,
    allowSynthetic,
    ...(packConfigs ? { packConfigs } : {}),
    now: () => new Date(NOW_MS + n * 1000).toISOString(),
    nowMs: () => NOW_MS + (n++) * 1000,
  });
  return { store, wf };
}

async function recordAll(wf, actor, auditId) {
  for (const step of GUIDED_STEPS) {
    const r = await wf.saveAnswers(actor, auditId, { answers: STEP_ANSWERS[step] });
    expect(r.ok, `${step}: ${JSON.stringify(r)}`).toBe(true);
  }
}

/** A pending-review configuration used only to test the validator. Values are not real. */
const fixturePendingPack = (over = {}) => ({
  pack: {
    id: 'TEST-FIXTURE-PENDING',
    version: '0.1.0',
    title: 'Test fixture for the pack validator (values not real)',
    effectiveFrom: '2026-01-01',
    checks: [{ ...TEST_STANDARD_PACK.checks[0], label: 'Door clear width', citation: { sourceId: 'src-a', clause: '1.2.3', page: 4 } }],
  },
  status: 'pending_review',
  appliesTo: ['demo-ward-a'],
  jurisdictionLabel: 'Demo ward A (test fixture)',
  sources: [{ id: 'src-a', title: 'Fixture source', publisher: 'Fixture publisher', url: 'https://example.org/fixture.pdf', edition: '2026' }],
  review: null,
  ...over,
});

describe('standards configuration (#2751 item 5)', () => {
  it('bundles no real pack and labels the core pack as synthetic', () => {
    expect(CONFIGURED_STANDARD_PACKS).toEqual([]);
    expect(validatePackConfig(SYNTHETIC_PACK_CONFIG).ok).toBe(true);
    expect(packNotice(packSummary(SYNTHETIC_PACK_CONFIG))).toMatch(/SYNTHETIC TEST PACK.*not a real accessibility standard/);
  });

  it('requires official sources, a citation per check and a review record for reviewed packs', () => {
    expect(validatePackConfig(fixturePendingPack()).ok).toBe(true);
    const noCite = fixturePendingPack();
    delete noCite.pack.checks[0].citation;
    expect(validatePackConfig(noCite).errors.join(' ')).toMatch(/citation/);
    expect(validatePackConfig(fixturePendingPack({ sources: [] })).errors.join(' ')).toMatch(/official source/);
    expect(validatePackConfig(fixturePendingPack({ sources: [{ id: 'src-a', title: 't', publisher: 'p', url: 'http://insecure', edition: '1' }] })).errors.join(' ')).toMatch(/https/);
    expect(validatePackConfig(fixturePendingPack({ status: 'reviewed' })).errors.join(' ')).toMatch(/review/);
    expect(validatePackConfig(fixturePendingPack({ status: 'reviewed', review: { reviewedOn: '2026-11-30', reviewerRef: 'REV-1', reference: 'Committee minute 4' } })).ok).toBe(true);
    expect(validatePackConfig(fixturePendingPack({ review: { reviewedOn: '2026-11-30', reviewerRef: 'REV-1', reference: 'x' } })).ok).toBe(false);
    expect(validatePackConfig({ ...SYNTHETIC_PACK_CONFIG, status: 'reviewed' }).errors.join(' ')).toMatch(/SYNTHETIC cannot be marked as a real standard/);
    expect(validatePackConfig({ ...fixturePendingPack(), status: 'synthetic' }).errors.join(' ')).toMatch(/must contain "SYNTHETIC"/);
  });

  it('registers idempotently, refuses changed content under the same version and filters by jurisdiction', () => {
    const first = registerPackConfigs([SYNTHETIC_PACK_CONFIG, fixturePendingPack()]);
    expect(first.ok).toBe(true);
    expect(registerPackConfigs([SYNTHETIC_PACK_CONFIG]).ok).toBe(true);
    expect(listStandards()).toEqual(expect.arrayContaining([SYN_KEY, 'TEST-FIXTURE-PENDING@0.1.0']));
    const changed = fixturePendingPack();
    changed.pack.checks[0].value = 120;
    expect(registerPackConfigs([changed]).errors[0]).toMatch(/different pack with this id and version/);
    expect(packContentHash(changed.pack)).not.toBe(first.configs[1].contentHash);
    // Labels and citations are metadata: they do not change the evaluated content.
    const relabelled = fixturePendingPack();
    relabelled.pack.checks[0].label = 'Other label';
    expect(packContentHash(relabelled.pack)).toBe(first.configs[1].contentHash);
    expect(packsForJurisdiction(first.configs, 'demo-ward-a').map((c) => c.key)).toEqual(['TEST-FIXTURE-PENDING@0.1.0']);
    expect(packsForJurisdiction(first.configs, 'demo-ward-b')).toEqual([]);
    expect(packsForJurisdiction(first.configs, 'demo-ward-b', { allowSynthetic: true }).map((c) => c.key)).toEqual([SYN_KEY]);
    expect(packNotice(packSummary(first.configs[1]))).toMatch(/PENDING REVIEW/);
  });

  it('parses the server JSON setting and rejects broken JSON instead of ignoring it', () => {
    expect(parsePackConfigsJson('')).toEqual({ ok: true, configs: [] });
    expect(parsePackConfigsJson('{"a":1}').ok).toBe(false);
    expect(parsePackConfigsJson('[oops').ok).toBe(false);
    expect(parsePackConfigsJson(JSON.stringify([fixturePendingPack()])).configs).toHaveLength(1);
  });

  it('a workflow with an invalid configuration refuses to start', () => {
    const bad = fixturePendingPack();
    delete bad.pack.checks[0].citation;
    expect(() => createBuildingAccessibilityAuditWorkflow({ store: createMemoryAuditStore(), packConfigs: [bad] })).toThrow(/invalid standards configuration/);
  });
});

describe('roles, ids and input checks', () => {
  it('reads role, jurisdiction and credential from server metadata only', () => {
    expect(resolveAuditRole({ accessibilityAuditRole: ' Auditor ' }, 'citizen')).toBe('auditor');
    expect(resolveAuditRole({ accessibilityAuditRole: 'root' }, 'citizen')).toBeNull();
    expect(resolveAuditRole({}, 'admin')).toBe('coordinator');
    expect(resolveAuditJurisdiction({ jurisdiction: 'demo-ward-a' }, 'citizen')).toBe('demo-ward-a');
    expect(resolveAuditJurisdiction({}, 'admin')).toBe('*');
    expect(resolveAuditJurisdiction({}, 'citizen')).toBe('');
    expect(resolveAuditorCredential({ accessibilityAuditCredentialRef: 'REG-SYN-001' })).toBe('REG-SYN-001');
    expect(resolveAuditorCredential({ accessibilityAuditCredentialRef: 'has spaces' })).toBeNull();
  });

  it('makes letter-only ids and rejects contact or identity numbers in free text', () => {
    expect(letterId('ntf-', 'x')).toMatch(/^ntf-[a-p]{24}$/);
    expect(checkText('Ramp blocked by parked cycles')).toEqual({ ok: true, value: 'Ramp blocked by parked cycles' });
    for (const bad of ['call 9876543210', 'mail a@b.co', 'id 2345 6789 0123', 'PAN ABCDE1234F']) expect(checkText(bad).code).toBe('personal_data_rejected');
    expect(checkText('ok', { min: 5 }).code).toBe('note_required');
  });

  it('normalises answers through the core validator and never accepts an image estimate as a measurement', () => {
    const door = TEST_STANDARD_PACK.checks.find((c) => c.id === 'ent.door_width');
    expect(normaliseAnswer(door, measured('ent.door_width', 95, 'cm'))).toMatchObject({ ok: true, kind: 'measured' });
    expect(normaliseAnswer(door, measured('ent.door_width', 95, 'cm', { source: 'cv_estimate' })).errors).toEqual(['ent.door_width: source:image_estimates_not_allowed']);
    expect(normaliseAnswer(door, { ...measured('ent.door_width', 95, 'cm'), photo: 'x' }).errors[0]).toMatch(/unknown field photo/);
    expect(normaliseAnswer(door, { checkId: 'ent.door_width', exception: { note: 'too short' } }).errors).toEqual(['ent.door_width: exception.note']);
    expect(normaliseAnswer(door, { checkId: 'ent.door_width', notAssessed: true, reason: 'no' }).errors).toEqual(['ent.door_width: reason']);
    expect(normaliseAnswer(door, { checkId: 'ent.door_width', notAssessed: true, reason: 'call 9876543210 first' }).errors).toEqual(['ent.door_width: personal_data']);
    expect(normaliseAnswer(door, measured('ent.door_width', 95, 'mm')).ok).toBe(false);
  });
});

describe('guided audit workflow over the memory store', () => {
  it('runs create, guided steps, observation review, submit, independent sign-off and report', async () => {
    const { store, wf } = setup();
    const created = await wf.createAudit(surveyor, { auditId: 'aud-flow', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    expect(created).toMatchObject({ ok: true, duplicate: false });
    expect(created.audit).toMatchObject({ status: 'draft', revision: 1, standard: { key: SYN_KEY, status: 'synthetic' } });
    expect((await wf.createAudit(surveyor, { auditId: 'aud-flow', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY })).duplicate).toBe(true);
    expect((await wf.createAudit(surveyor, { auditId: 'aud-flow', buildingId: 'BLD-DEMO-A2', standardKey: SYN_KEY })).code).toBe('conflict');

    expect((await wf.submit(surveyor, 'aud-flow', {})).code).toBe('nothing_recorded');
    await recordAll(wf, surveyor, 'aud-flow');
    const bad = await wf.saveAnswers(surveyor, 'aud-flow', { answers: [measured('ramp.slope', 6, 'percent', { source: 'cv_estimate' })] });
    expect(bad).toMatchObject({ ok: false, code: 'invalid_answer', errors: ['ramp.slope: source:image_estimates_not_allowed'] });
    expect((await wf.saveAnswers(surveyor, 'aud-flow', { answers: [{ checkId: 'nope.check', value: true }] })).errors).toEqual(['nope.check: unknown_check']);
    expect((await wf.saveAnswers(surveyor, 'aud-flow', { answers: [measured('ramp.slope', 6, 'percent')], revision: 1 })).code).toBe('stale');

    const obs = await wf.addObservation(surveyor, 'aud-flow', { observationId: 'obs-ramp-one', element: 'ramp', kind: 'obstruction', note: 'Cycles parked across the ramp landing' });
    expect(obs.observation).toMatchObject({ status: 'proposed', source: 'manual' });
    expect((await wf.addObservation(surveyor, 'aud-flow', { observationId: 'obs-ramp-two', element: 'ramp', kind: 'other', note: 'x', photo: 'data:' })).code).toBe('media_not_accepted');
    const blocked = await wf.submit(surveyor, 'aud-flow', {});
    expect(blocked).toMatchObject({ ok: false, code: 'observations_unresolved', errors: ['obs-ramp-one'] });

    expect((await wf.resolveObservation(surveyor, 'aud-flow', 'obs-ramp-one', { decision: 'confirm', note: 'Seen on site' })).code).toBe('forbidden');
    expect((await wf.resolveObservation(auditor, 'aud-flow', 'obs-ramp-one', { decision: 'confirm', note: 'no' })).code).toBe('note_required');
    const resolved = await wf.resolveObservation(auditor, 'aud-flow', 'obs-ramp-one', { decision: 'confirm', note: 'Matches the walkthrough' });
    expect(resolved).toMatchObject({ ok: true, decision: 'confirmed' });
    expect((await wf.resolveObservation(auditor2, 'aud-flow', 'obs-ramp-one', { decision: 'reject', note: 'Changed my mind' })).code).toBe('already_resolved');

    const submitted = await wf.submit(surveyor, 'aud-flow', {});
    expect(submitted.audit.status).toBe('submitted');
    expect((await wf.saveAnswers(surveyor, 'aud-flow', { answers: [{ checkId: 'ent.step_free', value: true }] })).code).toBe('not_draft');

    const view = await wf.getAudit(auditor, 'aud-flow');
    expect(view.evaluation.rows.find((r) => r.checkId === 'ramp.slope').result).toBe('inconclusive_remeasure');
    expect(view.evaluation.rows.find((r) => r.checkId === 'ent.step_free').result).toBe('does_not_meet');
    expect(view.evaluation.rows.find((r) => r.checkId === 'toilet.grab_bar').result).toBe('exception_recorded');
    expect(view.evaluation.rows.find((r) => r.checkId === 'lift.car_width').result).toBe('not_assessed');
    expect(view.blockers).toEqual([]);
    expect(view.independentSignOffPossible).toBe(true);

    expect((await wf.signOff(auditorNoCred, 'aud-flow', { statement: 'Checked all five elements on site.' })).code).toBe('credential_required');
    expect((await wf.signOff(auditor, 'aud-flow', { statement: 'short' })).code).toBe('statement_required');
    expect((await wf.signOff(auditor, 'aud-flow', { statement: 'Checked all five elements on site.', credentialRef: 'X' })).code).toBe('invalid_body');
    const signed = await wf.signOff(auditor, 'aud-flow', { statement: 'Checked all five elements on site.' });
    expect(signed.audit).toMatchObject({ status: 'signed_off', signOff: { byRef: auditor.ref, credentialRef: 'REG-SYN-001' } });
    expect(signed.audit.signOff.contentHash).toMatch(/^[0-9a-f]{14}$/);
    expect((await wf.returnToDraft(auditor2, 'aud-flow', { reason: 'Reopen please' })).code).toBe('invalid_transition');
    expect((await wf.getAudit(coordinator, 'aud-flow')).integrity).toBe('verified');

    const report = await wf.report(coordinator, 'aud-flow');
    expect(report.report.status).toBe('signed_off');
    expect(report.report.actions.map((a) => [a.priority, a.checkId, a.impact])).toEqual([
      [1, 'ent.step_free', 'blocks_access'],
      [2, 'toilet.clear_turn', 'makes_access_difficult'],
      [3, 'lift.audio_call', 'minor'],
    ]);
    expect(report.report.openItems.map((o) => o.checkId)).toEqual(['lift.car_width', 'ramp.slope']);
    expect(report.report.confirmedObservations).toEqual([{ observationId: 'obs-ramp-one', element: 'ramp', kind: 'obstruction' }]);
    expect(report.report.evidence.mediaHashes).toEqual([]);
    expect(report.text).toContain(DISCLAIMER);
    expect(report.text).toMatch(/SYNTHETIC TEST PACK/);
    expect(report.html).toMatch(/^<!DOCTYPE html>\n<html lang="en">/);
    expect(report.html).toContain('<h2 id="pack-notice">');
    for (const out of [report.text, report.html]) expect(out.toLowerCase()).not.toMatch(/\bcompliant\b|certificate of compliance|certified/);

    const surveyorNotes = (await wf.listNotifications(surveyor)).items.map((n) => n.type);
    expect(surveyorNotes).toEqual(['audit_signed_off', 'observation_resolved']);
    expect((await wf.listNotifications(auditor2)).items.map((n) => n.type)).toEqual(['audit_submitted', 'observation_recorded']);
    expect((await wf.listNotifications(coordinator)).items.map((n) => n.type)).toEqual(['audit_signed_off']);

    const log = await wf.auditLog(coordinator);
    expect(log.verify.ok).toBe(true);
    expect(log.entries.map((e) => e.type)).toContain('audit.signed_off');
    const logText = JSON.stringify(log.entries);
    expect(logText).not.toMatch(/Cycles parked|Matches the walkthrough|Checked all five/);
    expect((await store.listAudits()).length).toBe(1);
  });

  it('keeps sign-off independent of everyone who recorded data or submitted', async () => {
    const { wf } = setup();
    await wf.createAudit(surveyor, { auditId: 'aud-indep', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    await recordAll(wf, surveyor, 'aud-indep');
    // An auditor who records an answer cannot later sign off.
    expect((await wf.saveAnswers(auditor, 'aud-indep', { answers: [{ checkId: 'ramp.handrail', value: true }] })).ok).toBe(true);
    await wf.submit(surveyor, 'aud-indep', {});
    expect((await wf.signOff(auditor, 'aud-indep', { statement: 'All checks reviewed on site.' })).code).toBe('not_independent');
    // The core four-eyes rule: an auditor who submitted cannot sign.
    const own = setup().wf;
    await own.createAudit(surveyor, { auditId: 'aud-own', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    await recordAll(own, surveyor, 'aud-own');
    const submittedByAuditor = await own.submit({ ...auditor2 }, 'aud-own', {});
    expect(submittedByAuditor.audit.submittedByRef).toBe(auditor2.ref);
    expect((await own.signOff(auditor2, 'aud-own', { statement: 'All checks reviewed on site.' })).code).toBe('four_eyes');
    expect((await own.signOff(auditor, 'aud-own', { statement: 'All checks reviewed on site.' })).ok).toBe(true);
    const denied = (await own.auditLog(coordinator)).entries.filter((e) => e.type === 'access.denied').map((e) => e.detail.reason);
    expect(denied).toEqual(['four_eyes']);
  });

  it('lets an auditor return a submitted audit with a reason and notifies the surveyor', async () => {
    const { wf } = setup();
    await wf.createAudit(surveyor, { auditId: 'aud-ret', buildingId: 'BLD-DEMO-A2', standardKey: SYN_KEY });
    await recordAll(wf, surveyor, 'aud-ret');
    await wf.submit(surveyor, 'aud-ret', {});
    expect((await wf.returnToDraft(surveyor, 'aud-ret', { reason: 'Please remeasure' })).code).toBe('forbidden');
    expect((await wf.returnToDraft(auditor, 'aud-ret', { reason: 'no' })).code).toBe('note_required');
    const back = await wf.returnToDraft(auditor, 'aud-ret', { reason: 'Remeasure the ramp slope with a level' });
    expect(back.audit).toMatchObject({ status: 'draft', submittedByRef: null });
    expect(back.audit.returns).toHaveLength(1);
    expect((await wf.saveAnswers(surveyor, 'aud-ret', { answers: [measured('ramp.slope', 6, 'percent')] })).audit.summary.openItems).toBe(1);
    expect((await wf.listNotifications(surveyor)).items[0].type).toBe('audit_returned');
    expect(back.audit.history.map((h) => h.event)).toContain('returned_to_draft');
  });

  it('scopes reading and writing by role and jurisdiction', async () => {
    const { wf } = setup();
    await wf.createAudit(surveyor, { auditId: 'aud-scope', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    expect((await wf.createAudit(surveyorB, { auditId: 'aud-b', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY })).code).toBe('wrong_jurisdiction');
    expect((await wf.getAudit(surveyorB, 'aud-scope')).code).toBe('wrong_jurisdiction');
    expect((await wf.getAudit(surveyor2, 'aud-scope')).code).toBe('forbidden');
    expect((await wf.saveAnswers(surveyor2, 'aud-scope', { answers: [{ checkId: 'ent.step_free', value: true }] })).code).toBe('forbidden');
    expect((await wf.listAudits(surveyor2)).items).toEqual([]);
    expect((await wf.listAudits(auditor)).items.map((a) => a.auditId)).toEqual(['aud-scope']);
    expect((await wf.listAudits(auditor)).items[0].answers).toBeUndefined();
    expect((await wf.createAudit(coordinator, { auditId: 'aud-c', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY })).code).toBe('forbidden');
    expect((await wf.auditLog(surveyor)).code).toBe('forbidden');
    expect((await wf.listBuildings(surveyorB)).buildings.map((b) => b.id)).toEqual(['BLD-DEMO-B1']);
    const history = await wf.buildingHistory(auditor, 'BLD-DEMO-A1');
    expect(history.audits.map((a) => a.status)).toEqual(['draft']);
    expect((await wf.buildingHistory(surveyorB, 'BLD-DEMO-A1')).code).toBe('wrong_jurisdiction');
    expect((await wf.listAudits(auditor, { status: 'weird' })).code).toBe('invalid_query');
  });

  it('never offers the synthetic pack where synthetic packs are not allowed', async () => {
    const { wf } = setup({ allowSynthetic: false });
    expect((await wf.listStandards(auditor)).standards).toEqual([]);
    expect((await wf.listStandards(auditor)).configuredRealPacks).toBe(0);
    expect((await wf.createAudit(surveyor, { auditId: 'aud-syn', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY })).code).toBe('standard_unavailable');
    const real = setup({ allowSynthetic: false, packConfigs: [SYNTHETIC_PACK_CONFIG, fixturePendingPack()] }).wf;
    expect((await real.listStandards(auditor)).standards.map((s) => [s.key, s.status])).toEqual([['TEST-FIXTURE-PENDING@0.1.0', 'pending_review']]);
    const created = await real.createAudit(surveyor, { auditId: 'aud-pend', buildingId: 'BLD-DEMO-A1', standardKey: 'TEST-FIXTURE-PENDING@0.1.0' });
    expect(created.audit.standard.status).toBe('pending_review');
    await real.saveAnswers(surveyor, 'aud-pend', { answers: [measured('ent.door_width', 80, 'cm')] });
    const report = await real.report(auditor, 'aud-pend');
    expect(report.text).toMatch(/PENDING REVIEW/);
    expect(report.text).toContain('ent.door_width: Fixture source, clause 1.2.3, page 4');
    expect(report.report.actions[0].citation).toMatchObject({ clause: '1.2.3', url: 'https://example.org/fixture.pdf' });
  });
});

describe('stored records are re-checked by the core', () => {
  async function signedRecord() {
    const { store, wf } = setup();
    await wf.createAudit(surveyor, { auditId: 'aud-int', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    await recordAll(wf, surveyor, 'aud-int');
    await wf.submit(surveyor, 'aud-int', {});
    await wf.signOff(auditor, 'aud-int', { statement: 'All checks reviewed on site.' });
    return { store, wf, record: await store.getAudit('aud-int') };
  }

  it('reports a mismatch when a signed record was changed afterwards', async () => {
    const { record } = await signedRecord();
    expect(describeRecord(record).integrity).toBe('verified');
    const tampered = JSON.parse(JSON.stringify(record));
    tampered.answers.find((a) => a.checkId === 'ent.step_free').answer.value = true;
    expect(describeRecord(tampered).integrity).toBe('mismatch');
    const report = buildAuditReport(tampered, { ...SYNTHETIC_PACK_CONFIG, key: SYN_KEY, contentHash: packContentHash(TEST_STANDARD_PACK) });
    expect(report.report.integrity).toBe('mismatch');
    expect(report.text).toMatch(/does not match the stored answers/);
    const otherPack = { ...record, standard: { ...record.standard, contentHash: 'ffffffffffffff' } };
    expect(describeRecord(otherPack)).toMatchObject({ ok: false, code: 'standard_changed' });
  });

  it('the core blocks sign-off of a stored submitted record with an unresolved observation', async () => {
    const { record } = await signedRecord();
    const crafted = {
      ...JSON.parse(JSON.stringify(record)),
      status: 'submitted',
      signOff: null,
      observations: [{ observationId: 'obs-open', element: 'lift', kind: 'other', note: 'Left open on purpose', status: 'proposed', recordedByRef: surveyor.ref, recordedAt: record.createdAt }],
    };
    const r = applySignOff(crafted, { statement: 'All checks reviewed on site.' }, { actor: auditor2, now: new Date(NOW_MS + 99000).toISOString(), nowMs: NOW_MS + 99000 });
    expect(r).toMatchObject({ ok: false, code: 'unresolved_observations' });
  });

  it('writes nothing when a step fails inside the transaction', async () => {
    const { store, wf } = setup();
    await wf.createAudit(surveyor, { auditId: 'aud-rb', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    const before = (await store.listAuditLog()).length;
    await expect(store.runInTransaction(async (tx) => {
      tx.putAudit({ ...(await tx.getAudit('aud-rb')), status: 'signed_off' });
      tx.appendAudit({ type: 'audit.signed_off', actorId: 'x', subjectId: 'aud-rb', at: new Date(NOW_MS).toISOString() });
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect((await store.getAudit('aud-rb')).status).toBe('draft');
    expect((await store.listAuditLog()).length).toBe(before);
  });
});

describe('audit chain', () => {
  it('uses the core createAuditLog format, so the same events give the same hashes', () => {
    const core = createAuditLog();
    const at = '2026-12-09T10:00:00.000Z';
    const events = [
      ['audit.created', 'stf-a', 'aud-1', { buildingId: 'BLD-DEMO-A1', count: 2, phone: '9876543210' }],
      ['audit.signed_off', 'stf-b', 'aud-1', { contentHash: 'abc', ok: true }],
    ];
    let head = null;
    const mine = events.map(([type, actorId, subjectId, detail]) => {
      head = chainAuditEntry(head, { type, actorId, subjectId, detail, at });
      return head;
    });
    events.forEach(([type, actorId, subjectId, detail]) => core.append(type, actorId, subjectId, detail, at));
    expect(mine).toEqual(core.all());
    expect(mine[0].detail.phone).toBeUndefined();
    expect(verifyAuditWindow(mine).ok).toBe(true);
    expect(verifyAuditWindow(mine.slice(1)).ok).toBe(true);
    const broken = [mine[0], { ...mine[1], detail: { contentHash: 'changed' } }];
    expect(verifyAuditWindow(broken)).toMatchObject({ ok: false, brokenAt: 2 });
    expect(stableHash('x')).toMatch(/^[0-9a-f]{14}$/);
  });

  it('demo buildings are synthetic and cover two jurisdictions', () => {
    expect(DEMO_BUILDINGS.every((b) => /synthetic/i.test(b.label))).toBe(true);
    expect(new Set(DEMO_BUILDINGS.map((b) => b.jurisdiction))).toEqual(new Set(['demo-ward-a', 'demo-ward-b']));
  });
});
