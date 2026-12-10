import { describe, it, expect } from 'vitest';
import { findForbiddenContent, verifyAuditChain } from './dumpingHotspotService.js';
import {
  DUMPING_WARDS, WARD_IDS, MAX_REPORTS_PER_REPORTER_PER_DAY, buildService, buildSyntheticDemoState, citizenReportView,
  collectChanges, inWardScope, letterDigest, locationInWard, normalizeWardScope, notificationsFromAudit, pseudonymFor,
  publicConfig, publicSummary, recentReportCount, reportIdFor, reportStatusFor, resolveStaffRole, staffCan, staffDashboard,
  verifyAuditWindow, workflowMessages,
} from './illegalDumpingWorkflowService.js';

// All records here are SYNTHETIC: invented accounts, pseudonyms, places and descriptions.
const NOW = Date.parse('2026-12-09T10:00:00Z');
const iso = new Date(NOW).toISOString();
const clock = { now: () => iso, nowMs: () => NOW };
const EMPTY = { version: 0, auditHead: null, reports: [], hotspots: [], tasks: [], reviewItems: [] };
const SITE = { lat: 12.9784, lon: 77.6408 }; // inside ward-101 (Indiranagar) in the heatmap ward data
const rev = { id: 'st-reviewer', role: 'reviewer' };
const sup = { id: 'st-supervisor', role: 'supervisor' };
const report = (n, bucket, observedOn, over = {}) => ({
  reportId: reportIdFor(bucket, `submission-${n}`), wardId: 'ward-101', location: SITE, observedOn, wasteType: 'construction_debris',
  description: `Synthetic test report ${n}: debris pile beside the drain.`, ...over,
});

/** Run one operation the way the API does: load, operate, collect changes, merge into a plain state. */
function step(state, op) {
  const svc = buildService(state, clock);
  const result = op(svc);
  const changes = collectChanges(state, svc.exportState(), { nowIso: iso });
  const merge = (list, items, key) => {
    const m = new Map(list.map((x) => [x[key], x]));
    for (const x of items) m.set(x[key], x);
    return [...m.values()];
  };
  const next = {
    version: state.version + 1, auditHead: changes.auditHead,
    reports: merge(state.reports, changes.reports, 'reportId'), hotspots: merge(state.hotspots, changes.hotspots, 'key'),
    tasks: merge(state.tasks, changes.tasks, 'id'), reviewItems: merge(state.reviewItems, changes.reviewItems, 'id'),
    audit: [...(state.audit || []), ...changes.auditEntries], notes: [...(state.notes || []), ...changes.notifications],
  };
  return { state: next, result, changes };
}

function seededHotspot() {
  let s = { ...EMPTY };
  const rows = [[1, 'rb-alpha', '2026-12-06'], [2, 'rb-bravo', '2026-12-07'], [3, 'rb-charlie', '2026-12-08']];
  for (const [n, b, d] of rows) s = step(s, (svc) => svc.submitCitizenReport(report(n, b, d), { reporterBucket: b })).state;
  s = step(s, (svc) => {
    svc.reviewReport(rev, reportIdFor('rb-alpha', 'submission-1'), 'dumping');
    svc.reviewReport(rev, reportIdFor('rb-bravo', 'submission-2'), 'dumping');
    return svc.analyze();
  }).state;
  return s;
}

describe('ward data and identities', () => {
  it('uses the existing heatmap wards and checks a place against the ward box', () => {
    expect(WARD_IDS).toContain('ward-101');
    expect(DUMPING_WARDS.every((w) => w.bounds.north > w.bounds.south && w.bounds.east > w.bounds.west)).toBe(true);
    expect(locationInWard('ward-101', SITE)).toBe(true);
    expect(locationInWard('ward-101', { lat: 12.9352, lon: 77.6245 })).toBe(false); // Koramangala centre
    expect(locationInWard('ward-999', SITE)).toBe(false);
    expect(locationInWard('ward-101', { lat: NaN, lon: 77.64 })).toBe(false);
  });

  it('pseudonyms are stable, salted, opaque and never contain a phone-like digit run', () => {
    const a = pseudonymFor('reporter', 'user_2abc', 'salt-1');
    expect(a).toBe(pseudonymFor('reporter', 'user_2abc', 'salt-1'));
    expect(a).not.toBe(pseudonymFor('reporter', 'user_2abc', 'salt-2'));
    expect(a).not.toBe(pseudonymFor('staff', 'user_2abc', 'salt-1'));
    expect(a).toMatch(/^rb-[a-p]{24}$/);
    expect(a).not.toContain('user_2abc');
    expect(pseudonymFor('staff', 'user_2abc', 'salt-1')).toMatch(/^st-[a-p]{24}$/);
    expect(reportIdFor(a, 'submission-1')).toMatch(/^dr-[a-p]{24}$/);
    expect(letterDigest('x')).not.toMatch(/\d/);
    expect(findForbiddenContent({ id: reportIdFor(a, 'submission-1') })).toEqual([]);
    expect(() => pseudonymFor('reporter', '', 's')).toThrow();
  });

  it('staff roles come from an administrator account only, and ward scopes are limited to known wards', () => {
    expect(resolveStaffRole({ appRole: 'citizen', requestedRole: 'supervisor' })).toBeNull();
    expect(resolveStaffRole({ appRole: 'admin' })).toBe('reviewer');
    expect(resolveStaffRole({ appRole: 'admin', requestedRole: ' Supervisor ' })).toBe('supervisor');
    expect(resolveStaffRole({ appRole: 'admin', requestedRole: 'superuser' })).toBe('reviewer');
    expect(normalizeWardScope(null)).toEqual(['*']);
    expect(normalizeWardScope(['ward-101', 'ward-x', 5, 'ward-101'])).toEqual(['ward-101']);
    expect(inWardScope(['ward-101'], 'ward-102')).toBe(false);
    expect(inWardScope(['*'], 'ward-102')).toBe(true);
    expect(staffCan('inspector', 'update_task')).toBe(true);
    expect(staffCan('inspector', 'create_task')).toBe(false);
    expect(staffCan('auditor', 'decide')).toBe(false);
  });
});

describe('workflow through the existing service', () => {
  it('collects only what changed, stamps new reports and keeps the audit chain continuous', () => {
    const first = step(EMPTY, (svc) => svc.submitCitizenReport(report(1, 'rb-alpha', '2026-12-08'), { reporterBucket: 'rb-alpha' }));
    expect(first.result.ok).toBe(true);
    expect(first.changes.reports).toHaveLength(1);
    expect(first.changes.reports[0].submittedAt).toBe(iso);
    expect(first.changes.auditEntries[0].seq).toBe(1);
    const second = step(first.state, (svc) => svc.submitCitizenReport(report(2, 'rb-bravo', '2026-12-08'), { reporterBucket: 'rb-bravo' }));
    expect(second.changes.reports.map((r) => r.reportId)).toEqual([reportIdFor('rb-bravo', 'submission-2')]);
    expect(verifyAuditChain(second.state.audit).ok).toBe(true);
    const nothing = step(second.state, (svc) => svc.heatmap());
    expect(nothing.changes.empty).toBe(true);
  });

  it('notifies reporters and ward staff as a hotspot is reviewed and inspected, without ids of people', () => {
    let s = seededHotspot();
    expect(s.hotspots).toHaveLength(1);
    const key = s.hotspots[0].key;
    expect(s.notes.filter((n) => n.kind === 'report_reviewed').map((n) => n.recipient).sort()).toEqual(['rb-alpha', 'rb-bravo']);
    expect(s.notes.find((n) => n.kind === 'hotspot_proposed')).toMatchObject({ recipient: 'staff:ward-101', audience: 'staff' });
    s = step(s, (svc) => {
      svc.queue.claim(rev, `rev-${key}`);
      return svc.registry.applyReview(key, svc.queue.decide(rev, `rev-${key}`, { decision: 'confirmed' }).item);
    }).state;
    const confirmed = s.notes.filter((n) => n.kind === 'hotspot_confirmed');
    expect(confirmed.map((n) => n.recipient).sort()).toEqual(['rb-alpha', 'rb-bravo', 'rb-charlie', 'staff:ward-101']);
    s = step(s, (svc) => svc.createInspectionTask(sup, key)).state;
    const taskId = s.tasks[0].id;
    s = step(s, (svc) => svc.registry.updateTaskStatus(sup, taskId, { status: 'in_progress' })).state;
    const progress = s.notes.filter((n) => n.kind === 'task_status');
    expect(progress).toHaveLength(4);
    expect(progress[0].text).toBe('Inspection task in Indiranagar: inspection in progress.');
    for (const n of s.notes) {
      expect(n.text).not.toMatch(/rb-|st-|dr-|user_/);
      expect(/^[\x20-\x7e]+$/.test(n.text)).toBe(true);
    }
    expect(new Set(s.notes.map((n) => n.id)).size).toBe(s.notes.length);
    expect(notificationsFromAudit([{ type: 'unknown.event', seq: 1, hash: 'h', at: iso, data: {} }])).toEqual([]);
  });

  it('gives a reporter a plain status at every stage', () => {
    let s = seededHotspot();
    const [alpha, , charlie] = s.reports;
    const status = (r) => reportStatusFor(s.reports.find((x) => x.reportId === r.reportId), s.hotspots, s.tasks).code;
    expect(status(alpha)).toBe('in_suggested_hotspot');
    const lone = { reportId: 'x', humanLabel: null };
    expect(reportStatusFor(lone).code).toBe('awaiting_review');
    expect(reportStatusFor({ ...lone, humanLabel: 'dumping' }).code).toBe('confirmed');
    expect(reportStatusFor({ ...lone, humanLabel: 'not_dumping' }).code).toBe('not_confirmed');
    const key = s.hotspots[0].key;
    s = step(s, (svc) => {
      svc.queue.claim(rev, `rev-${key}`);
      svc.registry.applyReview(key, svc.queue.decide(rev, `rev-${key}`, { decision: 'confirmed' }).item);
      return svc.createInspectionTask(sup, key);
    }).state;
    expect(status(charlie)).toBe('inspection_open');
    s = step(s, (svc) => {
      svc.registry.updateTaskStatus(sup, s.tasks[0].id, { status: 'in_progress' });
      return svc.registry.updateTaskStatus(sup, s.tasks[0].id, { status: 'completed', outcome: 'site_cleared' });
    }).state;
    const view = citizenReportView(s.reports.find((r) => r.reportId === charlie.reportId), s.hotspots, s.tasks);
    expect(view).toMatchObject({ status: 'inspection_completed', statusText: 'Inspection completed: Site cleared.', wardName: 'Indiranagar' });
    expect(view.reporterBucket).toBeUndefined();
  });

  it('builds a ward-scoped staff dashboard without reporter pseudonyms', () => {
    const s = seededHotspot();
    const all = staffDashboard(s, { actorId: rev.id, staffRole: 'reviewer', wardScope: ['*'] });
    expect(all.reportsToReview).toHaveLength(1); // charlie's report is not reviewed yet
    expect(all.hotspots[0]).toMatchObject({ status: 'proposed', memberCount: 3, review: { status: 'pending', claimed: false } });
    expect(all.can).toMatchObject({ reviewReports: true, decide: true, createTask: false, editBoundary: false, updateTask: false });
    expect(JSON.stringify(all)).not.toMatch(/rb-alpha|rb-bravo|rb-charlie/);
    const other = staffDashboard(s, { actorId: sup.id, staffRole: 'supervisor', wardScope: ['ward-102'] });
    expect(other.reportsToReview).toEqual([]);
    expect(other.hotspots).toEqual([]);
    expect(other.can.createTask).toBe(true);
  });

  it('public summary uses the heatmap suppression rule and shows only confirmed hotspots', () => {
    let s = seededHotspot();
    let pub = publicSummary(s, NOW);
    expect(pub.hotspots).toEqual([]); // a suggestion is not public
    const w101 = pub.wards.find((w) => w.wardId === 'ward-101');
    expect(w101.cells).toHaveLength(1); // three distinct reporters in one coarse cell
    expect(w101.mappedReports).toBe(3);
    expect(pub.minDistinctReporters).toBe(3);
    const key = s.hotspots[0].key;
    s = step(s, (svc) => {
      svc.queue.claim(rev, `rev-${key}`);
      return svc.registry.applyReview(key, svc.queue.decide(rev, `rev-${key}`, { decision: 'confirmed' }).item);
    }).state;
    pub = publicSummary(s, NOW);
    expect(pub.hotspots).toHaveLength(1);
    expect(Object.keys(pub.hotspots[0]).sort()).toEqual(['outcome', 'point', 'status', 'statusLabel', 'wardId']);
    expect(pub.wards.find((w) => w.wardId === 'ward-101').confirmedHotspots).toBe(1);
    const text = JSON.stringify(pub);
    expect(text).not.toMatch(/rb-|dr-|st-|description|debris pile/);
    // Two reporters in a cell are withheld.
    const thin = publicSummary({ ...EMPTY, reports: s.reports.slice(0, 2) }, NOW);
    expect(thin.wards.find((w) => w.wardId === 'ward-101').cells).toEqual([]);
    expect(thin.suppressedCells).toBe(1);
  });

  it('counts a reporter\'s reports in the last 24 hours for the daily cap', () => {
    const reports = [
      { reporterBucket: 'rb-a', submittedAt: new Date(NOW - 3600000).toISOString() },
      { reporterBucket: 'rb-a', submittedAt: new Date(NOW - 2 * 86400000).toISOString() },
      { reporterBucket: 'rb-b', submittedAt: new Date(NOW - 60000).toISOString() },
    ];
    expect(recentReportCount(reports, 'rb-a', NOW)).toBe(1);
    expect(MAX_REPORTS_PER_REPORTER_PER_DAY).toBe(5);
  });

  it('verifies a window of audit entries and spots a changed entry', () => {
    const s = seededHotspot();
    const window = s.audit.slice(3, 9);
    expect(verifyAuditWindow(window).ok).toBe(true);
    expect(verifyAuditWindow([]).ok).toBe(true);
    const tampered = window.map((e) => ({ ...e }));
    tampered[2] = { ...tampered[2], type: 'x.changed' };
    expect(verifyAuditWindow(tampered).ok).toBe(false);
  });

  it('public config lists wards, categories and the privacy notes; messages are plain ASCII', () => {
    const c = publicConfig();
    expect(c.wards).toHaveLength(DUMPING_WARDS.length);
    expect(c.wasteTypes.map((w) => w.id)).toContain('construction_debris');
    expect(c.thresholds).toEqual({ minDistinctReporters: 3, minDistinctDays: 2, minStrongReports: 2 });
    expect(c.privacy[0]).toMatch(/Do not include names, phone numbers/);
    expect(workflowMessages.missingKeys('en')).toEqual([]);
    expect(workflowMessages.t('en', 'notify.task_created', { ward: 'Indiranagar' })).toBe('An inspection of a dumping hotspot in Indiranagar was approved.');
  });

  it('synthetic demo state is built through the service and proposes one hotspot', () => {
    const demo = buildSyntheticDemoState(NOW);
    expect(demo.synthetic).toBe(true);
    expect(demo.reports).toHaveLength(5);
    expect(demo.reports.every((r) => r.description.startsWith('Synthetic demo'))).toBe(true);
    expect(demo.hotspots).toHaveLength(1);
    expect(demo.hotspots[0].status).toBe('proposed');
    expect(verifyAuditChain(demo.auditEntries).ok).toBe(true);
    expect(demo.auditEntries.some((e) => e.type === 'report.rejected')).toBe(false);
  });
});
