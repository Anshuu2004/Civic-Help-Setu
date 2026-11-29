import { describe, it, expect, beforeEach } from 'vitest';
import handler from '../api/_lib/handlers/role-scoped-catalog-permissions.js';
import { clearRoleScopedPermissionsForTesting } from '../src/services/roleScopedCatalogPermissionService.js';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('role-scoped-catalog-permissions API handler', () => {
  beforeEach(() => {
    clearRoleScopedPermissionsForTesting();
  });

  it('returns role matrix on GET and evaluates permissions on POST /evaluate', async () => {
    const getRes = makeRes();
    await handler({ method: 'GET', url: '/api/role-scoped-catalog-permissions', headers: {} }, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.roles.jurisdiction_editor).toBeDefined();

    const deniedRes = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/role-scoped-catalog-permissions/evaluate',
        headers: { 'x-actor-role': 'reviewer', 'x-actor-jurisdiction': 'National' },
        body: { action: 'delete', targetJurisdiction: 'National' },
      },
      deniedRes
    );
    expect(deniedRes.statusCode).toBe(403);
    expect(deniedRes.body.ok).toBe(false);
  });

  it('enforces admin-only role assignment and logs it to audit-log', async () => {
    const forbiddenAssign = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/role-scoped-catalog-permissions/assign',
        headers: { 'x-actor-role': 'jurisdiction_editor', 'x-actor-jurisdiction': 'Maharashtra' },
        body: { targetActorId: 'editor-01', role: 'reviewer', jurisdictions: ['Maharashtra'] },
      },
      forbiddenAssign
    );
    expect(forbiddenAssign.statusCode).toBe(403);

    const okAssign = makeRes();
    await handler(
      {
        method: 'POST',
        url: '/api/role-scoped-catalog-permissions/assign',
        headers: { 'x-actor-role': 'admin' },
        body: { targetActorId: 'editor-01', role: 'jurisdiction_editor', jurisdictions: ['Maharashtra'] },
      },
      okAssign
    );
    expect(okAssign.statusCode).toBe(200);
    expect(okAssign.body.assignment.role).toBe('jurisdiction_editor');

    const logRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/role-scoped-catalog-permissions/audit-log',
        headers: { 'x-actor-role': 'admin' },
      },
      logRes
    );
    expect(logRes.statusCode).toBe(200);
    expect(logRes.body.entries.length).toBe(1);
  });
});
