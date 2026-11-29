import { describe, it, expect } from 'vitest';
import {
  getServiceAvailabilitySnapshot,
  publishMaintainerIncident,
  resolveMaintainerIncident,
  submitCitizenOutageSignal,
  getStatusAuditLog,
  hasForbiddenPII,
} from './serviceAvailabilityStatusPageService.js';
import { CRITICAL_FEATURE, FeatureAvailabilitySloService } from './featureAvailabilitySloService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('serviceAvailabilityStatusPageService', () => {
  it('computes SLO-backed component status and keeps official incidents distinct from citizen signals', () => {
    const storage = makeMemoryStorage();
    const slo = new FeatureAvailabilitySloService();
    slo.recordEvent(CRITICAL_FEATURE.CIVIC_SEARCH, false, 900);
    slo.recordEvent(CRITICAL_FEATURE.CIVIC_SEARCH, false, 950);

    const snap1 = getServiceAvailabilitySnapshot({ sloService: slo, storage });
    expect(snap1.overallStatus).toBe('degraded');
    expect(snap1.components.find((c) => c.componentId === CRITICAL_FEATURE.CIVIC_SEARCH).status).toBe('degraded');

    // Citizen signal does not alter official component status
    const sig = submitCitizenOutageSignal({
      actorId: 'citizen-1',
      componentId: CRITICAL_FEATURE.SERVICE_DISCOVERY,
      note: 'Search filter timed out',
      storage,
    });
    expect(sig.ok).toBe(true);
    expect(sig.signal.provenance).toBe('citizen_entered');

    const snap2 = getServiceAvailabilitySnapshot({ storage });
    expect(snap2.overallStatus).toBe('operational');
    expect(snap2.citizenSignals).toHaveLength(1);
  });

  it('enforces maintainer/admin authorization on incidents and rejects PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenInc = publishMaintainerIncident({
      actorId: 'citizen-1',
      role: 'citizen',
      componentId: CRITICAL_FEATURE.CIVIC_SEARCH,
      title: 'Outage',
      storage,
    });
    expect(citizenInc.ok).toBe(false);
    expect(citizenInc.code).toBe(403);

    const pub = publishMaintainerIncident({
      actorId: 'maint-1',
      role: 'maintainer',
      componentId: CRITICAL_FEATURE.CIVIC_SEARCH,
      title: 'Scheduled Index Maintenance',
      summary: 'Rebuilding search index',
      componentStatus: 'degraded',
      storage,
    });
    expect(pub.ok).toBe(true);

    const snapDuring = getServiceAvailabilitySnapshot({ storage });
    expect(snapDuring.overallStatus).toBe('degraded');

    const res = resolveMaintainerIncident({
      actorId: 'maint-1',
      role: 'maintainer',
      incidentId: pub.incident.incidentId,
      storage,
    });
    expect(res.ok).toBe(true);

    const snapAfter = getServiceAvailabilitySnapshot({ storage });
    expect(snapAfter.overallStatus).toBe('operational');

    const audit = getStatusAuditLog({ actorId: 'maint-1', role: 'maintainer', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(2);
  });
});

