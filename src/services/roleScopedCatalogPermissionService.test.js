import { describe, it, expect, beforeEach } from 'vitest';
import {
  evaluateCatalogPermission,
  applyScopedCatalogEdit,
  assignCatalogRoleScope,
  getCatalogPermissionAuditLog,
  clearRoleScopedPermissionsForTesting,
} from './roleScopedCatalogPermissionService.js';

const SAMPLE_SERVICES = [
  {
    id: 'svc-mh-1',
    name: 'Maharashtra Domicile Certificate',
    jurisdiction: 'Maharashtra',
    officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
  },
];

describe('roleScopedCatalogPermissionService', () => {
  beforeEach(() => {
    clearRoleScopedPermissionsForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('allows scoped jurisdiction_editor edits and admin role assignments with audit logging', () => {
    const evalOk = evaluateCatalogPermission({
      actor: { role: 'jurisdiction_editor', jurisdictions: ['Maharashtra'] },
      action: 'edit',
      targetJurisdiction: 'Maharashtra',
    });
    expect(evalOk.allowed).toBe(true);

    const edited = applyScopedCatalogEdit({
      serviceId: 'svc-mh-1',
      updates: { description: 'Verified domicile portal instructions.' },
      action: 'edit',
      actor: { role: 'jurisdiction_editor', jurisdictions: ['Maharashtra'] },
      services: SAMPLE_SERVICES,
    });
    expect(edited.service.lastEditedByRole).toBe('jurisdiction_editor');

    const assigned = assignCatalogRoleScope({
      targetActorId: 'editor-mh-02',
      role: 'reviewer',
      jurisdictions: ['Maharashtra'],
      actor: { role: 'admin' },
    });
    expect(assigned.role).toBe('reviewer');

    const log = getCatalogPermissionAuditLog({ actor: { role: 'admin' } });
    expect(log.length).toBe(2);
  });

  it('denies cross-jurisdiction edits, privilege escalation, and PII payloads', () => {
    const crossJur = evaluateCatalogPermission({
      actor: { role: 'jurisdiction_editor', jurisdictions: ['Delhi'] },
      action: 'edit',
      targetJurisdiction: 'Maharashtra',
    });
    expect(crossJur.allowed).toBe(false);
    expect(crossJur.status).toBe(403);

    expect(() =>
      applyScopedCatalogEdit({
        serviceId: 'svc-mh-1',
        updates: { description: 'Deleted by reviewer' },
        action: 'delete',
        actor: { role: 'reviewer', jurisdictions: ['Maharashtra'] },
        services: SAMPLE_SERVICES,
      })
    ).toThrow(/not permitted/i);

    expect(() =>
      assignCatalogRoleScope({
        targetActorId: 'user@example.com',
        role: 'reviewer',
        jurisdictions: ['Maharashtra'],
        actor: { role: 'admin' },
      })
    ).toThrow(/not contain PII/i);
  });
});
