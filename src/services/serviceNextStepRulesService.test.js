import { describe, it, expect } from 'vitest';
import {
  evaluateNextSteps,
  updateNextStepRule,
  getNextStepAuditLog,
  hasForbiddenPII,
} from './serviceNextStepRulesService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const SAMPLE_SERVICE = {
  id: 'birth-certificate',
  name: 'Birth Certificate',
  category: 'Certificates',
  department: 'Registrar of Births and Deaths',
  jurisdiction: { level: 'state', states: ['Tamil Nadu'] },
  type: 'Online / Offline',
  documents: ['Hospital Birth Record', 'Form 14'],
  documentRequirements: {
    'Hospital Birth Record': { type: 'unverified' },
  },
  steps: [{ title: 'Identify Registrar' }],
};

describe('serviceNextStepRulesService', () => {
  it('evaluates explainable next steps based on citizen context and flags unverified docs', () => {
    const storage = makeMemoryStorage();

    // Not applied, missing documents -> jurisdiction, gather_documents (UNVERIFIED), choose_submission_channel
    const res1 = evaluateNextSteps({
      serviceId: 'birth-certificate',
      serviceOverride: SAMPLE_SERVICE,
      context: { hasRequiredDocuments: false, submissionMode: 'offline', applicationStatus: 'none' },
      storage,
    });
    expect(res1.ok).toBe(true);
    expect(res1.nextSteps.map((s) => s.ruleId)).toEqual([
      'verify_jurisdiction',
      'gather_documents',
      'choose_submission_channel',
    ]);
    expect(res1.nextSteps.find((s) => s.ruleId === 'gather_documents').verificationStatus).toBe('UNVERIFIED');

    // Already applied & delayed -> track_or_escalate triggered
    const res2 = evaluateNextSteps({
      serviceId: 'birth-certificate',
      serviceOverride: SAMPLE_SERVICE,
      context: { hasRequiredDocuments: true, applicationStatus: 'delayed' },
      storage,
    });
    expect(res2.ok).toBe(true);
    expect(res2.nextSteps.some((s) => s.ruleId === 'track_or_escalate')).toBe(true);
  });

  it('enforces admin authorization on rule overrides and rejects unknown services or PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const unknownSvc = evaluateNextSteps({ serviceId: 'nonexistent-service-999', serviceOverride: null, storage });
    expect(unknownSvc.ok).toBe(false);
    expect(unknownSvc.code).toBe(404);

    const citizenRule = updateNextStepRule({
      ruleId: 'gather_documents',
      actorId: 'citizen-1',
      role: 'citizen',
      enabled: false,
      storage,
    });
    expect(citizenRule.ok).toBe(false);
    expect(citizenRule.code).toBe(403);

    const adminRule = updateNextStepRule({
      ruleId: 'gather_documents',
      actorId: 'admin-1',
      role: 'admin',
      enabled: true,
      priority: 'next',
      storage,
    });
    expect(adminRule.ok).toBe(true);

    const audit = getNextStepAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries).toHaveLength(1);
  });
});
