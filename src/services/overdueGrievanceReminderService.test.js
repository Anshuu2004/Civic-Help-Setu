import { describe, it, expect, beforeEach } from 'vitest';
import {
  REMINDER_STORE_KEY,
  DEFAULT_REMINDER_CONFIG,
  seedSyntheticGrievances,
  evaluateCase,
  getReminderDashboard,
  validateReminderNote,
  previewReminder,
  sendReminder,
  listReminders,
  updateReminderConfig,
  getReminderAuditLog,
  resetReminderStore,
  containsSensitiveContent,
} from './overdueGrievanceReminderService.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    raw: () => data,
  };
}

const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 86_400_000;
const admin = { role: 'admin', id: 'demo-admin' };
const supervisor = { role: 'supervisor', id: 'demo-supervisor' };
const reviewer = { role: 'reviewer', id: 'demo-reviewer' };
const citizen = { role: 'citizen', id: 'demo-citizen' };

let storage;
let opts;

beforeEach(() => {
  storage = memoryStorage();
  opts = { storage, now: NOW };
  seedSyntheticGrievances(opts);
});

describe('evaluateCase', () => {
  const cfg = DEFAULT_REMINDER_CONFIG;
  const rec = (days, category = 'Water supply', status = 'open') => ({ category, status, filedAt: new Date(NOW - days * DAY).toISOString() });

  it('classifies on track, approaching and overdue', () => {
    expect(evaluateCase(rec(5), cfg, NOW).dueState).toBe('on_track');
    expect(evaluateCase(rec(13), cfg, NOW).dueState).toBe('approaching');
    expect(evaluateCase(rec(20), cfg, NOW)).toMatchObject({ dueState: 'overdue', daysOverdue: 5 });
  });

  it('treats the exact due moment as not yet overdue and one millisecond later as overdue', () => {
    expect(evaluateCase(rec(15), cfg, NOW).dueState).toBe('approaching');
    expect(evaluateCase(rec(15), cfg, NOW + 1).dueState).toBe('overdue');
  });

  it('uses the approaching window boundary', () => {
    expect(evaluateCase(rec(13), cfg, NOW).dueState).toBe('approaching');
    expect(evaluateCase(rec(12), cfg, NOW).dueState).toBe('on_track');
  });

  it('gives closed cases no due state', () => {
    expect(evaluateCase(rec(99, 'Water supply', 'closed'), cfg, NOW).dueState).toBeNull();
  });

  it('flags categories with no configured target instead of guessing', () => {
    expect(evaluateCase(rec(99, 'Unknown thing'), cfg, NOW)).toMatchObject({ dueState: null, noTarget: true });
  });
});

describe('dashboard', () => {
  it('lists open cases most urgent first and excludes closed ones', () => {
    const d = getReminderDashboard({ actor: reviewer }, opts);
    expect(d.rows.map((r) => r.caseId)).toEqual(['GRV-3004', 'GRV-3006', 'GRV-3001', 'GRV-3002', 'GRV-3003']);
    expect(d.counts).toEqual({ overdue: 3, approaching: 1, on_track: 1 });
    expect(d.closedCases).toBe(1);
  });

  it('filters by state and department', () => {
    expect(getReminderDashboard({ actor: admin, dueState: 'approaching' }, opts).rows.map((r) => r.caseId)).toEqual(['GRV-3002']);
    const sanitation = getReminderDashboard({ actor: admin, department: 'Sanitation (demo)' }, opts).rows.map((r) => r.caseId);
    expect(sanitation.sort()).toEqual(['GRV-3003', 'GRV-3006']);
  });

  it('allows viewing for reviewer, supervisor and admin only', () => {
    expect(getReminderDashboard({ actor: supervisor }, opts).canSend).toBe(true);
    expect(getReminderDashboard({ actor: reviewer }, opts).canSend).toBe(false);
    expect(getReminderDashboard({ actor: citizen }, opts).status).toBe(403);
    expect(getReminderDashboard({}, opts).status).toBe(401);
  });

  it('shows an empty list on an empty store', () => {
    const d = getReminderDashboard({ actor: admin }, { storage: memoryStorage(), now: NOW });
    expect(d.rows).toEqual([]);
  });

  it('seeds only once', () => {
    expect(seedSyntheticGrievances(opts).seeded).toBe(false);
  });
});

describe('note validation', () => {
  it('accepts empty and plain notes and trims', () => {
    expect(validateReminderNote('')).toEqual({ valid: true, clean: '' });
    expect(validateReminderNote(undefined).valid).toBe(true);
    expect(validateReminderNote('  please check  ').clean).toBe('please check');
  });

  it('enforces the length limit exactly', () => {
    expect(validateReminderNote('a'.repeat(300)).valid).toBe(true);
    expect(validateReminderNote('a'.repeat(301)).valid).toBe(false);
  });

  it('rejects non-text', () => {
    expect(validateReminderNote({ a: 1 }).valid).toBe(false);
  });

  it.each(['write a@b.org', 'call 98765 43210', 'id 123412341234', 'ABCDE1234F', 'otp: 1234', 'password=x'])('rejects sensitive note %s', (n) => {
    expect(validateReminderNote(n).valid).toBe(false);
    expect(containsSensitiveContent(n)).toBe(true);
  });

  it('does not flag ordinary text', () => {
    expect(containsSensitiveContent('Second follow-up after 10 days.')).toBe(false);
  });
});

describe('previewReminder (draft)', () => {
  it('returns text without recording anything', () => {
    const p = previewReminder({ actor: supervisor, caseId: 'GRV-3001', note: 'Second follow-up' }, opts);
    expect(p).toMatchObject({ ok: true, draft: true });
    expect(p.message).toContain('5 day(s) past its 15-day response target');
    expect(p.message).toContain('does not close the case');
    expect(p.message).toContain('Second follow-up');
    expect(listReminders({ actor: admin }, opts).reminders).toEqual([]);
    expect(getReminderAuditLog({ actor: admin }, opts).entries.map((e) => e.action)).not.toContain('reminder_recorded');
  });

  it('words an approaching case differently', () => {
    expect(previewReminder({ actor: admin, caseId: 'GRV-3002' }, opts).message).toContain('due for a response within 1 day(s)');
  });
});

describe('sendReminder', () => {
  it('records a reminder, marks delivery as record-only and leaves case status unchanged', () => {
    const r = sendReminder({ actor: supervisor, caseId: 'GRV-3004', note: 'Third chase' }, opts);
    expect(r.ok).toBe(true);
    expect(r.reminder).toMatchObject({ caseId: 'GRV-3004', delivery: 'recorded_only', dueStateAtSend: 'overdue', daysOverdueAtSend: 10, sentByRole: 'supervisor' });
    expect(r.caseStatus).toBe('in_progress');
    const row = getReminderDashboard({ actor: admin }, opts).rows.find((x) => x.caseId === 'GRV-3004');
    expect(row).toMatchObject({ status: 'in_progress', reminderCount: 1, cooldownActive: true });
  });

  it('never auto-closes any case, even after reminders', () => {
    sendReminder({ actor: admin, caseId: 'GRV-3001' }, opts);
    sendReminder({ actor: admin, caseId: 'GRV-3006' }, opts);
    const stored = JSON.parse(storage.raw()[REMINDER_STORE_KEY]);
    expect(Object.values(stored.cases).map((c) => c.status)).toEqual(['open', 'open', 'open', 'in_progress', 'closed', 'open']);
  });

  it('allows approaching cases', () => {
    expect(sendReminder({ actor: admin, caseId: 'GRV-3002' }, opts).ok).toBe(true);
  });

  it('rejects on-track, closed, unknown and no-target cases', () => {
    expect(sendReminder({ actor: admin, caseId: 'GRV-3003' }, opts)).toMatchObject({ status: 409, error: 'not_due' });
    expect(sendReminder({ actor: admin, caseId: 'GRV-3005' }, opts)).toMatchObject({ status: 409, error: 'case_closed' });
    expect(sendReminder({ actor: admin, caseId: 'NOPE' }, opts).status).toBe(404);
    updateReminderConfig({ actor: admin, patch: { targetDays: { 'Road repair': 365 } } }, opts);
    expect(sendReminder({ actor: admin, caseId: 'GRV-3004' }, opts).error).toBe('not_due');
  });

  it('enforces permissions', () => {
    expect(sendReminder({ actor: reviewer, caseId: 'GRV-3001' }, opts).status).toBe(403);
    expect(sendReminder({ actor: citizen, caseId: 'GRV-3001' }, opts).status).toBe(403);
    expect(sendReminder({ caseId: 'GRV-3001' }, opts).status).toBe(401);
    expect(previewReminder({ actor: reviewer, caseId: 'GRV-3001' }, opts).status).toBe(403);
    expect(listReminders({ actor: admin }, opts).reminders).toEqual([]);
  });

  it('blocks a second reminder inside the cooldown and allows it after', () => {
    sendReminder({ actor: admin, caseId: 'GRV-3001' }, opts);
    const again = sendReminder({ actor: admin, caseId: 'GRV-3001' }, { storage, now: NOW + 23 * HOUR });
    expect(again).toMatchObject({ ok: false, status: 429, error: 'cooldown_active' });
    expect(again.cooldownEndsAt).toBe(new Date(NOW + 24 * HOUR).toISOString());
    expect(sendReminder({ actor: admin, caseId: 'GRV-3001' }, { storage, now: NOW + 24 * HOUR + 1 }).ok).toBe(true);
    expect(listReminders({ actor: admin, caseId: 'GRV-3001' }, opts).reminders).toHaveLength(2);
  });

  it('applies a changed cooldown', () => {
    updateReminderConfig({ actor: admin, patch: { cooldownHours: 1 } }, opts);
    sendReminder({ actor: admin, caseId: 'GRV-3001' }, opts);
    expect(sendReminder({ actor: admin, caseId: 'GRV-3001' }, { storage, now: NOW + 2 * HOUR }).ok).toBe(true);
  });

  it('rejects an invalid or sensitive note without recording', () => {
    const bad = sendReminder({ actor: admin, caseId: 'GRV-3001', note: 'mail a@b.org' }, opts);
    expect(bad).toMatchObject({ status: 400, error: 'validation_failed' });
    expect(bad.errors.note).toBeTruthy();
    expect(listReminders({ actor: admin }, opts).reminders).toEqual([]);
  });

  it('reports a storage write failure', () => {
    const broken = { getItem: () => storage.getItem(REMINDER_STORE_KEY), setItem: () => { throw new Error('full'); } };
    expect(sendReminder({ actor: admin, caseId: 'GRV-3001' }, { storage: broken, now: NOW })).toMatchObject({ status: 500, error: 'storage_unavailable' });
  });
});

describe('configuration', () => {
  it('is admin only', () => {
    expect(updateReminderConfig({ actor: supervisor, patch: { cooldownHours: 2 } }, opts).status).toBe(403);
    expect(updateReminderConfig({ patch: { cooldownHours: 2 } }, opts).status).toBe(401);
  });

  it('validates every field', () => {
    expect(updateReminderConfig({ actor: admin, patch: { dueSoonWindowDays: 0 } }, opts).errors.dueSoonWindowDays).toBeTruthy();
    expect(updateReminderConfig({ actor: admin, patch: { cooldownHours: 169 } }, opts).errors.cooldownHours).toBeTruthy();
    expect(updateReminderConfig({ actor: admin, patch: { maxNoteLength: 10 } }, opts).errors.maxNoteLength).toBeTruthy();
    expect(updateReminderConfig({ actor: admin, patch: { targetDays: { Drainage: 0 } } }, opts).errors['targetDays.Drainage']).toBeTruthy();
    expect(updateReminderConfig({ actor: admin, patch: { targetDays: 'x' } }, opts).errors.targetDays).toBeTruthy();
    expect(updateReminderConfig({ actor: admin, patch: { targetDays: { 'a@b.org': 5 } } }, opts).status).toBe(400);
    expect(updateReminderConfig({ actor: admin, patch: {} }, opts).error).toBe('no_changes');
  });

  it('changes dashboard states and records old and new values', () => {
    updateReminderConfig({ actor: admin, patch: { targetDays: { 'Water supply': 22 }, dueSoonWindowDays: 3 } }, opts);
    const d = getReminderDashboard({ actor: admin }, opts);
    expect(d.rows.find((r) => r.caseId === 'GRV-3001').dueState).toBe('approaching');
    const entry = getReminderAuditLog({ actor: admin }, opts).entries.find((e) => e.action === 'config_changed');
    expect(entry.detail).toContain('dueSoonWindowDays: 2 -> 3');
    expect(entry.detail).toContain('target Water supply: 15 -> 22');
  });

  it('can add a target for a new category', () => {
    updateReminderConfig({ actor: admin, patch: { targetDays: { Parks: 10 } } }, opts);
    expect(getReminderDashboard({ actor: admin }, opts).config.targetDays.Parks).toBe(10);
  });
});

describe('audit log and reset', () => {
  it('records reminders with role and detail but not note text', () => {
    sendReminder({ actor: supervisor, caseId: 'GRV-3001', note: 'Distinct note words' }, opts);
    const log = getReminderAuditLog({ actor: reviewer }, opts).entries;
    expect(log[0]).toMatchObject({ action: 'reminder_recorded', caseId: 'GRV-3001', actorRole: 'supervisor' });
    expect(JSON.stringify(log)).not.toMatch(/Distinct note/);
  });

  it('does not log rejected attempts and restricts access', () => {
    sendReminder({ actor: reviewer, caseId: 'GRV-3001' }, opts);
    sendReminder({ actor: admin, caseId: 'GRV-3003' }, opts);
    expect(getReminderAuditLog({ actor: admin }, opts).entries.some((e) => e.action === 'reminder_recorded')).toBe(false);
    expect(getReminderAuditLog({ actor: citizen }, opts).status).toBe(403);
    expect(listReminders({ actor: citizen }, opts).status).toBe(403);
  });

  it('resets only for admins', () => {
    expect(resetReminderStore({ actor: supervisor }, opts).status).toBe(403);
    expect(resetReminderStore({ actor: admin }, opts).ok).toBe(true);
    expect(getReminderDashboard({ actor: admin }, opts).rows).toEqual([]);
  });
});

describe('storage resilience', () => {
  it('recovers from corrupt and malformed data', () => {
    const bad = memoryStorage({ [REMINDER_STORE_KEY]: '{oops' });
    expect(getReminderDashboard({ actor: admin }, { storage: bad, now: NOW }).rows).toEqual([]);
    const odd = memoryStorage({ [REMINDER_STORE_KEY]: JSON.stringify({ cases: 3, reminders: 'x', config: { targetDays: 5 } }) });
    const d = getReminderDashboard({ actor: admin }, { storage: odd, now: NOW });
    expect(d.ok).toBe(true);
    expect(d.config.targetDays['Water supply']).toBe(15);
  });

  it('works with no storage at all', () => {
    const o = { storage: null, now: NOW };
    resetReminderStore({ actor: admin }, o);
    expect(seedSyntheticGrievances(o).seeded).toBe(true);
    expect(sendReminder({ actor: admin, caseId: 'GRV-3001' }, o).ok).toBe(true);
  });

  it('reports a failed seed write', () => {
    const broken = { getItem: () => null, setItem: () => { throw new Error('x'); } };
    expect(seedSyntheticGrievances({ storage: broken, now: NOW }).status).toBe(500);
  });
});
