import { describe, it, expect } from 'vitest';
import {
  scanStaleDataAlerts,
  updateVerificationWindow,
  reverifyStaleRecord,
  submitCitizenStalenessTip,
  getStaleAlertsAuditLog,
  hasForbiddenPII,
} from './staleDataAlertService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('staleDataAlertService', () => {
  it('classifies fresh, warning, stale, and missing-timestamp records using configurable windows', () => {
    const storage = makeMemoryStorage();
    const nowMs = Date.parse('2026-11-29T00:00:00Z');
    const records = [
      { id: 'rec-fresh', name: 'Fresh Guide', lastVerifiedAt: '2026-11-20T00:00:00Z' },
      { id: 'rec-warn', name: 'Warning Guide', lastVerifiedAt: '2026-09-20T00:00:00Z' },
      { id: 'rec-stale', name: 'Stale Guide', lastVerifiedAt: '2026-07-01T00:00:00Z' },
      { id: 'rec-missing', name: 'Unverified Guide' },
    ];

    const scan1 = scanStaleDataAlerts({ records, category: 'service_guides', nowMs, storage });
    expect(scan1.totalScanned).toBe(4);
    expect(scan1.alertCount).toBe(3);
    expect(scan1.alerts.find((a) => a.recordId === 'rec-warn').alertLevel).toBe('warning_due_soon');
    expect(scan1.alerts.find((a) => a.recordId === 'rec-stale').alertLevel).toBe('stale');
    expect(scan1.alerts.find((a) => a.recordId === 'rec-missing').verificationStatus).toBe('UNVERIFIED');

    // Reverify rec-stale -> drops out of alerts
    const rev = reverifyStaleRecord({
      recordId: 'rec-stale',
      actorId: 'maint-1',
      role: 'maintainer',
      nowMs,
      storage,
    });
    expect(rev.ok).toBe(true);

    const scan2 = scanStaleDataAlerts({ records, category: 'service_guides', nowMs, storage });
    expect(scan2.alertCount).toBe(2);
  });

  it('enforces role authorization, validates window bounds, and keeps citizen tips distinct', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenWin = updateVerificationWindow({
      category: 'service_guides',
      actorId: 'citizen-1',
      role: 'citizen',
      warningDays: 10,
      staleDays: 20,
      criticalDays: 30,
      storage,
    });
    expect(citizenWin.ok).toBe(false);
    expect(citizenWin.code).toBe(403);

    const badBounds = updateVerificationWindow({
      category: 'service_guides',
      actorId: 'maint-1',
      role: 'maintainer',
      warningDays: 50,
      staleDays: 40,
      criticalDays: 90,
      storage,
    });
    expect(badBounds.ok).toBe(false);
    expect(badBounds.code).toBe(400);

    const tip = submitCitizenStalenessTip({
      actorId: 'citizen-1',
      recordId: 'rec-fresh',
      note: 'Fee increased at local counter',
      storage,
    });
    expect(tip.ok).toBe(true);
    expect(tip.tip.provenance).toBe('citizen_entered');

    const citizenAudit = getStaleAlertsAuditLog({ actorId: 'citizen-1', role: 'citizen', storage });
    expect(citizenAudit.ok).toBe(false);
    expect(citizenAudit.code).toBe(403);
  });
});
