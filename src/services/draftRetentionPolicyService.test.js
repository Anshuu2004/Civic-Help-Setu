import { describe, it, expect } from 'vitest';
import {
  listDraftRetentionPolicies,
  registerDraftForRetention,
  setDraftLegalHold,
  runDraftCleanupJob,
  getDraftRetentionAuditLog,
  hasForbiddenPII,
} from './draftRetentionPolicyService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('draftRetentionPolicyService', () => {
  it('supports dry-run preview, enforce cleanup, and legal-hold exemptions', () => {
    const storage = makeMemoryStorage();
    expect(listDraftRetentionPolicies(storage).length).toBeGreaterThanOrEqual(3);

    const oldIso = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const freshIso = new Date().toISOString();

    const d1 = registerDraftForRetention({
      draftId: 'd-expired',
      ownerId: 'user-1',
      policyId: 'application_drafts',
      title: 'Expired Income Draft',
      updatedAt: oldIso,
      storage,
    });
    const d2 = registerDraftForRetention({
      draftId: 'd-held',
      ownerId: 'user-1',
      policyId: 'application_drafts',
      title: 'Held Draft',
      legalHold: true,
      updatedAt: oldIso,
      storage,
    });
    const d3 = registerDraftForRetention({
      draftId: 'd-fresh',
      ownerId: 'user-1',
      policyId: 'application_drafts',
      title: 'Fresh Draft',
      updatedAt: freshIso,
      storage,
    });
    expect(d1.ok && d2.ok && d3.ok).toBe(true);

    // Dry-run does not purge
    const dry = runDraftCleanupJob({ actorId: 'user-1', role: 'citizen', mode: 'dry-run', storage });
    expect(dry.ok).toBe(true);
    expect(dry.eligibleForCleanup).toEqual(['d-expired']);
    expect(dry.skippedLegalHold).toEqual(['d-held']);
    expect(dry.purgedCount).toBe(0);
    expect(dry.retainedCount).toBe(3);

    // Citizen cannot run enforce cleanup
    const citizenEnforce = runDraftCleanupJob({ actorId: 'user-1', role: 'citizen', mode: 'enforce', storage });
    expect(citizenEnforce.ok).toBe(false);
    expect(citizenEnforce.code).toBe(403);

    // Maintainer enforces cleanup -> d-expired purged, d-held & d-fresh retained
    const enf = runDraftCleanupJob({ actorId: 'maint-1', role: 'maintainer', mode: 'enforce', storage });
    expect(enf.ok).toBe(true);
    expect(enf.purgedCount).toBe(1);
    expect(enf.retainedCount).toBe(2);
    expect(enf.skippedLegalHold).toEqual(['d-held']);
  });

  it('enforces owner checks on legal hold, role checks on audit logs, and rejects PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const reg = registerDraftForRetention({
      draftId: 'd-own',
      ownerId: 'user-1',
      title: 'My Draft',
      storage,
    });
    expect(reg.ok).toBe(true);

    const crossHold = setDraftLegalHold({ draftId: 'd-own', actorId: 'user-2', legalHold: true, storage });
    expect(crossHold.ok).toBe(false);
    expect(crossHold.code).toBe(403);

    const citizenAudit = getDraftRetentionAuditLog({ actorId: 'user-1', role: 'citizen', storage });
    expect(citizenAudit.ok).toBe(false);
    expect(citizenAudit.code).toBe(403);
  });
});
