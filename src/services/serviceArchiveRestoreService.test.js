import { describe, it, expect, beforeEach } from 'vitest';
import {
  archiveServiceEntry,
  restoreServiceEntry,
  listLifecycleServices,
  getServiceArchiveAuditLog,
  clearArchiveOverridesForTesting,
  hasForbiddenPII,
} from './serviceArchiveRestoreService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-scholarship-1',
    name: 'State Scholarship Portal',
    department: 'Higher Education',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://mahadbt.maharashtra.gov.in',
    lastVerified: '2026-09-15',
    archived: false,
  },
  {
    id: 'svc-tax-1',
    name: 'Property Tax Assessment',
    department: 'Urban Development',
    jurisdiction: 'Delhi',
    officialUrl: 'https://mcdonline.nic.in',
    archived: false,
  },
];

describe('serviceArchiveRestoreService', () => {
  beforeEach(() => {
    clearArchiveOverridesForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('archives and reversibly restores a service entry while preserving source context', () => {
    const archivedRes = archiveServiceEntry({
      serviceId: 'svc-scholarship-1',
      reason: 'Seasonal application window closed until next academic year.',
      actor: { role: 'maintainer', jurisdiction: 'Maharashtra' },
      services: SAMPLE_SERVICES,
    });
    expect(archivedRes.service.archived).toBe(true);
    expect(archivedRes.service.officialUrl).toBe('https://mahadbt.maharashtra.gov.in');
    expect(archivedRes.service.lastVerified).toBe('2026-09-15');
    expect(archivedRes.reversible).toBe(true);

    const archivedList = listLifecycleServices({ services: SAMPLE_SERVICES, filter: 'archived' });
    expect(archivedList.map((s) => s.id)).toContain('svc-scholarship-1');

    const restoredRes = restoreServiceEntry({
      serviceId: 'svc-scholarship-1',
      reason: 'Application window reopened.',
      actor: { role: 'admin' },
      services: SAMPLE_SERVICES,
    });
    expect(restoredRes.service.archived).toBe(false);
    expect(restoredRes.service.officialUrl).toBe('https://mahadbt.maharashtra.gov.in');

    const log = getServiceArchiveAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(2);
    expect(log[0].action).toBe('RESTORE');
    expect(log[1].action).toBe('ARCHIVE');
  });

  it('enforces role/jurisdiction controls, reason validation, and PII rejection', () => {
    expect(hasForbiddenPII('Contact help@example.com')).toBe(true);

    expect(() =>
      archiveServiceEntry({
        serviceId: 'svc-scholarship-1',
        reason: 'ok',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/at least 3 characters/i);

    expect(() =>
      archiveServiceEntry({
        serviceId: 'svc-scholarship-1',
        reason: 'Valid reason for citizen test',
        actor: { role: 'citizen' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      archiveServiceEntry({
        serviceId: 'svc-scholarship-1',
        reason: 'Valid reason for wrong state',
        actor: { role: 'maintainer', jurisdiction: 'Delhi' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/Jurisdiction mismatch/i);

    expect(() =>
      archiveServiceEntry({
        serviceId: 'svc-scholarship-1',
        reason: 'Call +91 9876543210 before archiving',
        actor: { role: 'admin' },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/personal data/i);
  });
});
