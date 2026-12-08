import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  EMERGENCY_TERMS,
  HazardReportError,
  INTERIM_MEASURES,
  ROLES,
  SAFEGUARDING_TERMS,
  STATES,
  STATUS_MESSAGES,
  TRANSITIONS,
  cellOf,
  cleanDescription,
  createHazardService,
  findForbiddenFields,
  mentionsEmergency,
  mentionsSafeguardingConcern,
  missingLocaleKeys,
  sha256Hex,
  verifyAuditChain,
} from './childSafeHazardReportService';

// All fixtures are SYNTHETIC: made-up coordinates near (10.000, 20.000); no real place or person.
const NOW = Date.UTC(2026, 11, 8, 6, 0, 0);
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const SALT = 'synthetic-test-salt-0001';
const DUTY = { id: 'duty-1', role: 'duty_officer' };
const SUP = { id: 'sup-1', role: 'supervisor' };
const SUP_B = { id: 'sup-2', role: 'supervisor' };
const CREW = { id: 'crew-1', role: 'field_crew' };
const INSPECTOR = { id: 'insp-1', role: 'inspector' };
const COUNTER = { id: 'counter-1', role: 'counter_staff' };
const SYSTEM = { id: 'rules', role: 'system' };
const HASH = 'b'.repeat(64);

function make(extra = {}) {
  let t = NOW;
  const clock = { advance: (ms) => { t += ms; } };
  const svc = createHazardService({ now: () => t, salt: SALT, ...extra });
  return { svc, clock };
}

const report = (over = {}) => ({
  category: 'broken_playground_asset',
  siteType: 'playground',
  lat: 10.0004,
  lng: 20.0004,
  reporterIsAdult: true,
  description: 'The slide has a sharp broken edge at the top.',
  ...over,
});

const plain = (over = {}) => report({ category: 'missing_signage', siteType: 'street', ...over });
const critical = (over = {}) => report({ category: 'exposed_wires', siteType: 'street', description: 'Live-looking wire hangs low over the footpath.', ...over });
const idOf = (svc, out) => svc.listIds().find((id) => svc.getRaw(id).ref === out.ref);
const photo = (over = {}) => ({ kind: 'hazard_photo', noPeopleVisible: true, noChildrenVisible: true, contentHash: HASH, capturedAt: NOW - HOUR, ...over });

describe('no child data and adult-only reporting', () => {
  it('requires the adult declaration and stores nothing about the reporter beyond a hash', () => {
    const { svc } = make();
    expect(() => svc.submitReport(report({ reporterIsAdult: false }))).toThrow(/adults/);
    expect(() => svc.submitReport(report({ reporterIsAdult: undefined }))).toThrow(/adults/);
    const out = svc.submitReport(report());
    const raw = svc.getRaw(idOf(svc, out));
    expect(raw.reporter).toMatchObject({ adultDeclared: true });
    expect(Object.keys(raw.reporter).sort()).toEqual(['adultDeclared', 'language', 'secretHash']);
    expect(JSON.stringify(raw)).not.toContain(out.followUpSecret);
  });

  it('rejects child, school, guardian, personal and image-data fields at any depth', () => {
    const { svc } = make();
    const bad = [{ childName: 'x' }, { childAge: 7 }, { school: 'x' }, { studentId: 'x' }, { guardian: 'x' }, { parent: 'x' }, { name: 'x' }, { phone: '1' }, { photo: 'x' }, { image: 'x' }, { base64: 'x' }, { meta: { child: 1 } }, { gps: 1 }];
    for (const b of bad) expect(() => svc.submitReport(report(b))).toThrow(HazardReportError);
    expect(findForbiddenFields({ a: { studentName: 1, ok: 2 } })).toEqual(['a.studentName']);
  });

  it('evidence must be a hazard photo declared free of people AND children, and only metadata is kept', () => {
    const { svc } = make();
    expect(() => svc.submitReport(report({ evidence: [photo({ noChildrenVisible: false })] }))).toThrow(/people and children/);
    expect(() => svc.submitReport(report({ evidence: [photo({ noPeopleVisible: false })] }))).toThrow(/people and children/);
    expect(() => svc.submitReport(report({ evidence: [photo({ noChildrenVisible: undefined })] }))).toThrow(/people and children/);
    expect(() => svc.submitReport(report({ evidence: [photo({ kind: 'child_photo' })] }))).toThrow(/hazard itself/);
    expect(() => svc.submitReport(report({ evidence: [photo({ contentHash: 'abc' })] }))).toThrow(/SHA-256/);
    expect(() => svc.submitReport(report({ evidence: [photo(), photo(), photo(), photo()] }))).toThrow(/At most/);
    expect(() => svc.submitReport(report({ evidence: 'x' }))).toThrow(/list/);
    expect(() => svc.submitReport(report({ evidence: [null] }))).toThrow(/object/);
    const out = svc.submitReport(report({ evidence: [photo()] }));
    const raw = svc.getRaw(idOf(svc, out));
    expect(raw.evidence[0]).toMatchObject({ contentHash: HASH, reviewerCheckedNoPeople: false, problems: [] });
    expect(raw.flags.map((f) => f.code)).toContain('reviewer_must_confirm_no_people_in_photo');
  });

  it('flags stale (7 day edge), future and missing capture times without rejecting', () => {
    const { svc } = make();
    const codes = (o) => svc.getRaw(idOf(svc, o)).flags.map((f) => f.code);
    expect(codes(svc.submitReport(report({ evidence: [photo({ capturedAt: NOW - 8 * DAY })] })))).toContain('evidence_stale');
    expect(codes(svc.submitReport(report({ lat: 11, evidence: [photo({ capturedAt: NOW - 7 * DAY })] })))).not.toContain('evidence_stale');
    expect(codes(svc.submitReport(report({ lat: 12, evidence: [photo({ capturedAt: NOW + HOUR })] })))).toContain('capture_time_in_future');
    expect(codes(svc.submitReport(report({ lat: 13, evidence: [photo({ capturedAt: 'x' })] })))).toContain('capture_time_missing');
  });

  it('keeps only a coarse cell, never the exact point', () => {
    const { svc } = make();
    const raw = svc.getRaw(idOf(svc, svc.submitReport(report({ lat: 10.00049, lng: 20.00051 }))));
    expect(raw.site.id).toBe('10000:20001');
    expect(JSON.stringify(raw)).not.toMatch(/10\.0004|20\.0005/);
    expect(() => cellOf(100, 0, 3)).toThrow(/lat/);
    expect(() => cellOf(0, 'x', 3)).toThrow(/lat/);
  });
});

describe('safeguarding and emergency redirects', () => {
  it('does not store text about a child being harmed and points to the safeguarding route', () => {
    const { svc } = make();
    for (const term of SAFEGUARDING_TERMS) {
      let err;
      try { svc.submitReport(report({ description: `I think there is ${term} near the slide` })); } catch (e) { err = e; }
      expect(err.code).toBe('safeguarding_redirect');
    }
    expect(svc.listIds()).toHaveLength(0);
  });

  it('does not store text about an injury or emergency and advises emergency services first', () => {
    const { svc } = make();
    for (const term of EMERGENCY_TERMS) {
      let err;
      try { svc.submitReport(report({ description: `Someone ${term} at the site` })); } catch (e) { err = e; }
      expect(err.code).toBe('emergency_redirect');
      expect(err.message).toMatch(/emergency services/);
    }
    expect(svc.listIds()).toHaveLength(0);
    expect(mentionsEmergency('The wire is hanging low')).toBe(false);
    expect(mentionsSafeguardingConcern('Ordinary broken swing')).toBe(false);
  });

  it('emergency check runs before safeguarding so the urgent advice wins', () => {
    let err;
    try { cleanDescription('child is hurt and there is abuse', 280); } catch (e) { err = e; }
    expect(err.code).toBe('emergency_redirect');
  });

  it('validates text, category, site type, channel and secret', () => {
    const { svc } = make();
    expect(() => svc.submitReport(report({ description: '<b>x</b>' }))).toThrow(/markup/);
    expect(() => svc.submitReport(report({ description: 'call 98765 43210' }))).toThrow(/phone|identity/);
    expect(() => svc.submitReport(report({ description: 'x'.repeat(281) }))).toThrow(/longer/);
    expect(() => svc.submitReport(report({ description: 3 }))).toThrow(HazardReportError);
    expect(() => svc.submitReport(report({ category: 'nope' }))).toThrow(/category/);
    expect(() => svc.submitReport(report({ siteType: 'moon' }))).toThrow(/site type/);
    expect(() => svc.submitReport(report({ channel: 'fax' }))).toThrow(/channel/);
    expect(() => svc.submitReport(report({ followUpSecret: 'short' }))).toThrow(/followUpSecret/);
    expect(() => svc.submitReport(null)).toThrow(HazardReportError);
    expect(() => createHazardService({ salt: 'x' }).submitReport(report())).toThrow(/salt/);
  });
});

describe('severity and urgent human review', () => {
  it('lists every factor, stays in range and says automation may only raise', () => {
    const { svc } = make();
    const s = svc.assessSeverity({ category: 'unsafe_crossing', siteType: 'school_approach', highTrafficRoad: true }, 2);
    expect(s.factors.map((f) => f.factor)).toEqual(['category_base', 'child_use_site', 'high_traffic_road', 'corroborated_by_other_reports']);
    expect(s.severity).toBe(3);
    expect(s.urgentReview).toBe(true);
    expect(s.use).toBe('ordering_and_escalation_only');
    expect(s.confidence).toBeLessThanOrEqual(1);
  });

  it('severity boundaries and caps', () => {
    const { svc } = make();
    expect(svc.assessSeverity({ category: 'missing_signage' }).severityName).toBe('medium');
    expect(svc.assessSeverity({ category: 'missing_signage', siteType: 'playground' }).severityName).toBe('high');
    expect(svc.assessSeverity({ category: 'exposed_wires' }).severityName).toBe('critical');
    expect(svc.assessSeverity({ category: 'exposed_wires', siteType: 'playground', wetConditions: true }, 5).severity).toBe(3);
    expect(svc.assessSeverity({ category: 'debris_or_glass', immediateDangerNow: true }).severity).toBe(3);
    expect(svc.assessSeverity({ category: 'debris_or_glass' }).severity).toBe(1);
  });

  it('a critical report goes straight to urgent review, pages the duty officer and returns safety advice', () => {
    const pages = [];
    const { svc } = make({ page: (m) => pages.push(m) });
    const out = svc.submitReport(critical());
    expect(out.state).toBe(STATES.URGENT_REVIEW);
    expect(out.advice).toMatch(/emergency services/);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ role: 'duty_officer', severity: 'critical' });
    expect(JSON.stringify(pages)).not.toMatch(/lamps|10000|secret/);
    const raw = svc.getRaw(idOf(svc, out));
    expect(Date.parse(raw.ack.dueAt) - NOW).toBe(30 * MIN);
  });

  it('a non-critical report goes to normal triage with no advice and no page', () => {
    const pages = [];
    const { svc } = make({ page: (m) => pages.push(m) });
    const out = svc.submitReport(report({ category: 'missing_signage', siteType: 'street' }));
    expect(out.state).toBe(STATES.TRIAGE);
    expect(out.advice).toBeNull();
    expect(pages).toHaveLength(0);
  });

  it('automation can raise severity but never lower it; lowering critical needs a supervisor and a reason', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    expect(() => svc.changeSeverity(id, 1, { reason: 'looks fine' }, SYSTEM)).toThrow(/never lower/);
    expect(() => svc.changeSeverity(id, 1, { reason: 'checked: dead cable' }, DUTY)).toThrow(/supervisor/);
    expect(() => svc.changeSeverity(id, 1, { reason: '' }, SUP)).toThrow(/reason/);
    expect(() => svc.changeSeverity(id, 9, { reason: 'x' }, SUP)).toThrow(/0 to 3/);
    expect(() => svc.changeSeverity(id, 1, { reason: 'x' }, CREW)).toThrow(/Only a duty/);
    svc.changeSeverity(id, 1, { reason: 'Inspected: cable is dead and capped.' }, SUP);
    expect(svc.getRaw(id).severity.severity).toBe(1);
    expect(svc.getRaw(id).decisions.at(-1)).toMatchObject({ kind: 'severity_change', from: 3, to: 1, byId: 'sup-1' });
    svc.changeSeverity(id, 3, { reason: 'Wire exposed again after storm.' }, SYSTEM);
    expect(svc.getRaw(id).severity.severity).toBe(3);
  });

  it('only a supervisor can set a critical report aside', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    expect(() => svc.transition(id, STATES.NOT_ACTIONABLE, { actor: DUTY, reasonCode: 'x', reason: 'r' })).toThrow(/may not/);
    for (const targets of Object.values(TRANSITIONS)) if (targets.not_actionable) expect(targets.not_actionable).not.toContain('system');
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: SUP, reasonCode: 'not_public_land', reason: 'This is inside private property; counter will advise the owner.' });
    expect(svc.getRaw(id).decisions.at(-1)).toMatchObject({ reviewRouteShown: true, nonDigitalAlternativeShown: true });
  });
});

describe('acknowledgement and escalation ladder', () => {
  it('escalates one step per missed interval, once, and stops when acknowledged', () => {
    const pages = [];
    const { svc, clock } = make({ page: (m) => pages.push(m.role) });
    const id = idOf(svc, svc.submitReport(critical()));
    expect(svc.runEscalation()).toEqual([]);
    clock.advance(29 * MIN);
    expect(svc.runEscalation()).toEqual([]);
    clock.advance(1 * MIN); // exactly at due time: late = 0
    expect(svc.runEscalation()).toHaveLength(1);
    expect(svc.getRaw(id).escalation.level).toBe(1);
    expect(svc.runEscalation()).toEqual([]); // idempotent at the same time
    clock.advance(30 * MIN);
    expect(svc.runEscalation()[0]).toMatchObject({ level: 2, role: 'department_head' });
    clock.advance(10 * HOUR);
    expect(svc.runEscalation()[0]).toMatchObject({ level: 3, role: 'senior_management' });
    expect(svc.runEscalation()).toEqual([]);
    expect(pages).toEqual(['duty_officer', 'supervisor', 'department_head', 'senior_management']);
    svc.acknowledge(id, DUTY);
    expect(svc.getRaw(id).ack.acknowledgedAt).not.toBeNull();
  });

  it('an acknowledged or closed report is not escalated', () => {
    const { svc, clock } = make();
    const a = idOf(svc, svc.submitReport(critical()));
    svc.acknowledge(a, DUTY);
    const b = idOf(svc, svc.submitReport(critical({ lat: 30 })));
    svc.transition(b, STATES.CONFIRMED, { actor: DUTY }); // confirming counts as acknowledging
    clock.advance(5 * HOUR);
    expect(svc.runEscalation()).toEqual([]);
  });

  it('only duty officers or supervisors can acknowledge; a late acknowledgement is recorded as late', () => {
    const { svc, clock } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    expect(() => svc.acknowledge(id, COUNTER)).toThrow(/Only a duty/);
    clock.advance(2 * HOUR);
    svc.acknowledge(id, DUTY);
    expect(svc.getRaw(id).audit.find((e) => e.type === 'acknowledged').late).toBe(true);
    svc.acknowledge(id, SUP); // second call changes nothing
    expect(svc.getRaw(id).ack.byId).toBe('duty-1');
  });

  it('a failing pager never blocks the report and is flagged for the phone tree', () => {
    const { svc } = make({ page: () => { throw new Error('pager down'); } });
    const out = svc.submitReport(critical());
    const raw = svc.getRaw(idOf(svc, out));
    expect(out.state).toBe(STATES.URGENT_REVIEW);
    expect(raw.flags.map((f) => f.code)).toContain('page_not_delivered_use_phone_tree');
    expect(raw.escalation.history[0].delivered).toBe(false);
  });

  it('runs without any pager configured', () => {
    const { svc } = make();
    expect(svc.submitReport(critical()).state).toBe(STATES.URGENT_REVIEW);
  });
});

describe('interim protection and repair sign-off', () => {
  it('lists high or critical hazards with no interim protection after the deadline', () => {
    const { svc, clock } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    expect(svc.interimOverdue()).toEqual([]);
    clock.advance(121 * MIN);
    expect(svc.interimOverdue()[0]).toMatchObject({ id, severity: 'critical' });
    expect(() => svc.recordInterim(id, { measure: 'magic', note: 'x' }, CREW)).toThrow(/measure/);
    expect(() => svc.recordInterim(id, { measure: 'cordon', note: 'x' }, COUNTER)).toThrow(/Only staff/);
    svc.recordInterim(id, { measure: 'power_isolated', note: 'Feeder switched off at the box.' }, CREW);
    expect(svc.interimOverdue()).toEqual([]);
    expect(INTERIM_MEASURES).toContain('cordon');
  });

  it('repair needs a work order and the inspection is signed off by someone other than the repairer', () => {
    const { svc } = make();
    const out = svc.submitReport(critical());
    const id = idOf(svc, out);
    svc.transition(id, STATES.CONFIRMED, { actor: DUTY });
    svc.transition(id, STATES.ASSIGNED, { actor: SYSTEM });
    svc.transition(id, STATES.IN_REPAIR, { actor: CREW });
    expect(() => svc.transition(id, STATES.INSPECTION, { actor: CREW })).toThrow(/work order/);
    svc.transition(id, STATES.INSPECTION, { actor: CREW, evidence: { workOrderRef: 'WO-77', afterEvidence: [photo()] } });
    expect(() => svc.transition(id, STATES.RESOLVED, { actor: { id: 'crew-1', role: 'inspector' } })).toThrow(/cannot sign off/);
    svc.transition(id, STATES.RESOLVED, { actor: INSPECTOR });
    const raw = svc.getRaw(id);
    expect(raw.resolution).toMatchObject({ workOrderRef: 'WO-77', repairedById: 'crew-1', inspectedById: 'insp-1' });
    expect(svc.statusView(out.ref, out.followUpSecret).canRequestReview).toBe(true);
    // A failed inspection sends it back to repair.
    const { svc: s2 } = make();
    const id2 = idOf(s2, s2.submitReport(critical()));
    s2.transition(id2, STATES.CONFIRMED, { actor: DUTY });
    s2.transition(id2, STATES.ASSIGNED, { actor: DUTY });
    s2.transition(id2, STATES.IN_REPAIR, { actor: CREW });
    s2.transition(id2, STATES.INSPECTION, { actor: CREW, evidence: { workOrderRef: 'WO-78' } });
    s2.transition(id2, STATES.IN_REPAIR, { actor: INSPECTOR, reasonCode: 'failed_inspection' });
    expect(s2.getRaw(id2).state).toBe(STATES.IN_REPAIR);
  });

  it('overdue repairs are listed by hours late and never auto-closed', () => {
    const { svc, clock } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    clock.advance(23 * HOUR);
    expect(svc.repairOverdue()).toEqual([]);
    clock.advance(2 * HOUR);
    expect(svc.repairOverdue()[0]).toMatchObject({ id, hoursLate: 1 });
    expect(svc.getRaw(id).state).toBe(STATES.URGENT_REVIEW);
  });
});

describe('review, merge and duplicates', () => {
  it('review of a not-actionable decision needs a different officer', () => {
    const { svc } = make();
    const out = svc.submitReport(report({ category: 'missing_signage', siteType: 'street' }));
    const id = idOf(svc, out);
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: DUTY, reasonCode: 'dup', reason: 'Seems to be a duplicate of another report.' });
    svc.requestReview(out.ref, out.followUpSecret, { reason: 'This sign is on a different road.' });
    expect(() => svc.transition(id, STATES.CONFIRMED, { actor: DUTY })).toThrow(/Cannot move|may not/);
    expect(() => svc.transition(id, STATES.CONFIRMED, { actor: SUP_B, reasonCode: 'upheld' })).not.toThrow();
    expect(svc.getRaw(id).state).toBe(STATES.CONFIRMED);
  });

  it('a supervisor who decided cannot decide the review of their own decision', () => {
    const { svc } = make();
    const out = svc.submitReport(critical());
    const id = idOf(svc, out);
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: SUP, reasonCode: 'x', reason: 'Private land, advised owner.' });
    svc.requestReview(out.ref, out.followUpSecret, { reason: 'It is public footpath.' });
    expect(() => svc.transition(id, STATES.CONFIRMED, { actor: SUP })).toThrow(/different officer/);
    expect(() => svc.transition(id, STATES.CLOSED, { actor: SUP })).toThrow(/different officer/);
    svc.transition(id, STATES.CONFIRMED, { actor: SUP_B });
  });

  it('links nearby same-category reports and merging can only raise the target severity', () => {
    const { svc } = make();
    const a = idOf(svc, svc.submitReport(report({ category: 'damaged_railing', siteType: 'street' })));
    const b = idOf(svc, svc.submitReport(report({ category: 'damaged_railing', siteType: 'street', lat: 10.001 })));
    const c = idOf(svc, svc.submitReport(report({ category: 'damaged_railing', siteType: 'street', lat: 10.01 })));
    expect(svc.getRaw(b).duplicates).toEqual([a]);
    expect(svc.getRaw(c).duplicates).toEqual([]);
    const before = svc.getRaw(a).severity.severity;
    expect(() => svc.mergeInto(b, a, COUNTER)).toThrow(/may not/);
    expect(() => svc.mergeInto(a, a, DUTY)).toThrow(/itself/);
    svc.mergeInto(b, a, DUTY);
    expect(svc.getRaw(b).state).toBe(STATES.MERGED);
    expect(svc.getRaw(a).severity.severity).toBeGreaterThanOrEqual(before);
  });

  it('does not link outside the duplicate window', () => {
    const { svc, clock } = make();
    svc.submitReport(report());
    clock.advance(31 * DAY);
    expect(svc.getRaw(idOf(svc, svc.submitReport(report()))).duplicates).toEqual([]);
  });

  it('rejects illegal transitions, missing actors, unknown ids', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    expect(() => svc.transition(id, STATES.RESOLVED, { actor: INSPECTOR })).toThrow(/Cannot move/);
    expect(() => svc.transition(id, STATES.CONFIRMED, {})).toThrow(/actor/);
    expect(() => svc.transition('x', STATES.CONFIRMED, { actor: DUTY })).toThrow(/No such/);
    expect(() => svc.transition(id, STATES.CONFIRMED, { actor: CREW })).toThrow(/may not/);
  });
});

describe('reporter access and views', () => {
  it('status needs reference and secret and every miss looks the same', () => {
    const { svc } = make();
    const out = svc.submitReport(plain({ followUpSecret: 'my-own-secret-1' }));
    expect(svc.statusView(out.ref, 'my-own-secret-1').state).toBe(STATES.TRIAGE);
    const msgs = new Set();
    for (const [r, s] of [[out.ref, 'wrong-secret-11'], ['HAZ-00000000', 'my-own-secret-1'], [out.ref, undefined]]) {
      try { svc.statusView(r, s); } catch (e) { msgs.add(e.code + e.message); }
    }
    expect(msgs.size).toBe(1);
  });

  it('role views hide the secret hash; reporters see three fields; unknown roles are refused', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    for (const role of Object.values(ROLES)) expect(JSON.stringify(svc.view(id, role))).not.toMatch(/secretHash/);
    expect(Object.keys(svc.view(id, 'reporter')).sort()).toEqual(['category', 'ref', 'state']);
    expect(svc.view(id, 'field_crew').audit).toBeUndefined();
    expect(() => svc.view(id, 'visitor')).toThrow(/Unknown role/);
  });

  it('public status shows protection state, non-digital options and source citations only', () => {
    const { svc } = make();
    const out = svc.submitReport(critical({ evidence: [photo()] }));
    const id = idOf(svc, out);
    expect(svc.statusView(out.ref, out.followUpSecret).protectionInPlace).toBe(false);
    svc.recordInterim(id, { measure: 'cordon', note: 'Area taped off.' }, DUTY);
    const s = svc.statusView(out.ref, out.followUpSecret);
    expect(s.protectionInPlace).toBe(true);
    expect(JSON.stringify(s)).not.toMatch(/Live-looking|10000|bbbb/);
    expect(s.citations.map((c) => c.id)).toEqual(['workflow', 'safeguarding', 'review']);
    for (const c of s.citations) expect(c).toMatchObject({ lastVerified: '2026-12-08', url: null, status: 'unverified-placeholder' });
    expect(s.nonDigitalOptions).toHaveLength(3);
  });

  it('corrections are filed without a state change', () => {
    const { svc } = make();
    const out = svc.submitReport(plain());
    expect(svc.addCorrection(out.ref, out.followUpSecret, { note: 'It is the east gate, not the west.' })).toMatchObject({ openReviews: 1, state: STATES.TRIAGE });
    expect(() => svc.requestReview(out.ref, out.followUpSecret, { reason: '' })).toThrow(/Please say/);
    expect(() => svc.addCorrection(out.ref, 'bad-secret-xxx', { note: 'x' })).toThrow(/No report/);
  });
});

describe('hazard counts', () => {
  it('suppresses small cells, carries no child or person data and is deterministic', () => {
    const { svc } = make();
    for (let i = 0; i < 3; i += 1) svc.submitReport(report({ lat: 10.001 + i * 0.0001 }));
    svc.submitReport(report({ lat: 40 }));
    const map = svc.hazardSummary();
    expect(map.cells).toHaveLength(1);
    expect(map.suppressedCells).toBe(1);
    expect(map.cells[0]).toMatchObject({ category: 'broken_playground_asset', total: 3, open: 3 });
    const text = JSON.stringify(map);
    expect(text).toBe(JSON.stringify(svc.hazardSummary()));
    expect(text).not.toMatch(/HAZ-|hz-|secret|createdAt|siteType|playground"/);
    expect(svc.hazardSummary({ sinceMs: NOW + DAY }).cells).toHaveLength(0);
  });
});

describe('audit, notifications, offline and retention', () => {
  it('audit chain verifies and detects edits', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(critical()));
    svc.acknowledge(id, DUTY);
    const raw = svc.getRaw(id);
    expect(verifyAuditChain(raw).ok).toBe(true);
    raw.audit[2].late = true;
    expect(verifyAuditChain(raw).ok).toBe(false);
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('a notifier outage never blocks the report and messages carry no identity or location', async () => {
    let down = true;
    const sent = [];
    const { svc } = make({ notify: async (m) => { if (down) throw new Error('503'); sent.push(m); } });
    const id = idOf(svc, svc.submitReport(report()));
    expect((await svc.flushNotifications(id)).failed).toBeGreaterThan(0);
    down = false;
    expect((await svc.flushNotifications(id)).failed).toBe(0);
    expect(Object.keys(sent[0]).sort()).toEqual(['language', 'ref', 'state']);
    for (let i = 0; i < 6; i += 1) await svc.flushNotifications(id);
  });

  it('gives up after 5 attempts and points to counter or phone', async () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    for (let i = 0; i < 6; i += 1) await svc.flushNotifications(id);
    expect(svc.getRaw(id).outbox.every((n) => n.status === 'gave_up_use_counter_or_phone')).toBe(true);
  });

  it('offline batch is ordered, idempotent, returns advice, and reports redirects', () => {
    const { svc } = make();
    const ops = [
      { opId: 'op-2', clientSeq: 2, kind: 'submit', capturedAt: '2026-12-07T09:00:00Z', payload: critical({ lat: 11 }) },
      { opId: 'op-1', clientSeq: 1, kind: 'submit', capturedAt: '2026-12-07T08:00:00Z', payload: report() },
      { opId: 'op-3', clientSeq: 3, kind: 'submit', payload: report({ description: 'a child is hurt here' }) },
      { opId: 'op-4', clientSeq: 4, kind: 'x' },
      { opId: 'bad id', clientSeq: 5, kind: 'submit', payload: report() },
    ];
    const first = svc.applyOfflineBatch(ops, COUNTER);
    expect(first.map((r) => `${r.opId}:${r.status}`)).toEqual(['op-1:applied', 'op-2:applied', 'op-3:rejected', 'op-4:rejected', 'bad id:rejected']);
    expect(first[1].advice).toMatch(/emergency services/);
    expect(first.find((r) => r.opId === 'op-3').code).toBe('emergency_redirect');
    expect(svc.applyOfflineBatch(ops, COUNTER).filter((r) => r.status === 'duplicate')).toHaveLength(2);
    expect(svc.listIds()).toHaveLength(2);
  });

  it('purges description, evidence hashes and reporter data after retention', () => {
    const { svc, clock } = make({ config: { retentionDaysAfterClose: 10 } });
    const id = idOf(svc, svc.submitReport(plain({ evidence: [photo()] })));
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: DUTY, reasonCode: 'dup', reason: 'Handled under another report.' });
    svc.transition(id, STATES.CLOSED, { actor: SUP });
    expect(svc.retentionDue()).toEqual([]);
    clock.advance(10 * DAY);
    expect(svc.purgeDue()).toEqual([id]);
    const raw = svc.getRaw(id);
    expect(raw.description).toBe('');
    expect(raw.reporter).toEqual({ adultDeclared: true, purged: true });
    expect(JSON.stringify(raw)).not.toContain(HASH);
    expect(verifyAuditChain(raw).ok).toBe(true);
    expect(svc.purgeDue()).toEqual([]);
  });
});

describe('locale fallback and abuse', () => {
  it('has complete English and pseudo catalogues, falls back otherwise, and keeps text short', () => {
    expect(missingLocaleKeys(STATUS_MESSAGES.en)).toEqual([]);
    expect(missingLocaleKeys(STATUS_MESSAGES['x-pseudo'])).toEqual([]);
    const { svc } = make({ locales: { 'xx-bad': { received: ['a', 'b'] } } });
    const out = svc.submitReport(report());
    expect(svc.statusView(out.ref, out.followUpSecret, 'x-pseudo').language).toBe('x-pseudo');
    expect(svc.statusView(out.ref, out.followUpSecret, 'xx-bad').language).toBe('en');
    for (const [h, n] of Object.values(STATUS_MESSAGES.en)) {
      expect(h.length).toBeLessThanOrEqual(40);
      expect(n.length).toBeLessThanOrEqual(120);
      expect(/^[\x20-\x7e]+$/.test(h + n)).toBe(true);
    }
    for (const c of Object.values(CATEGORIES)) expect(c.base).toBeGreaterThanOrEqual(0);
  });

  it('prototype-pollution keys are inert and references are unique', () => {
    const { svc } = make();
    svc.submitReport(JSON.parse('{"category":"missing_signage","lat":10,"lng":20,"reporterIsAdult":true,"__proto__":{"polluted":true}}'));
    expect({}.polluted).toBeUndefined();
    const refs = new Set();
    for (let i = 0; i < 120; i += 1) refs.add(svc.submitReport(report({ lat: i / 100, category: 'missing_signage' })).ref);
    expect(refs.size).toBe(120);
  });
});
