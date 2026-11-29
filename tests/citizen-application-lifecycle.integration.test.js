import { describe, it, expect, beforeEach } from 'vitest';
import { setCurrentActor } from '../src/services/accessControl.js';
import {
  readChecklist,
  writeChecklist,
  deleteChecklist,
} from '../src/services/checklistStorage.js';
import {
  createApplication,
  addManualApplication,
  getApplicationById,
  addNoteToApplication,
  linkDocumentToApplication,
  resolveApplicationPendingAction,
  getTrackingMetrics,
  DUPLICATE_APPLICATION,
  buildStages,
  getCurrentStageIndex,
} from '../src/services/trackingService.js';
import { InMemoryCivicDraftSyncStore } from '../api/_lib/civicDraftSyncStore.js';
import {
  createApplicationEventsHandler,
  createMemoryApplicationEventRepository,
} from '../api/_lib/applicationEvents.js';

function installMemoryLocalStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  return globalThis.localStorage;
}

describe('Citizen Application Lifecycle Integration (#1585)', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    setCurrentActor({ id: 'citizen-1', role: 'citizen' });
  });

  it('executes full lifecycle: checklist -> draft sync -> submission -> tracking -> application events', async () => {
    // 1. Checklist preparation with optimistic concurrency & cross-user protection
    const appChecklistId = 'birth-certificate-prep';
    const w1 = writeChecklist(appChecklistId, ['Hospital Discharge Slip'], 0);
    expect(w1.ok).toBe(true);
    expect(w1.state.rev).toBe(1);

    // Stale revision conflict
    const staleWrite = writeChecklist(appChecklistId, ['Hospital Discharge Slip', 'Form 14'], 0);
    expect(staleWrite.ok).toBe(false);
    expect(staleWrite.reason).toBe('conflict');

    // Cross-user access denied
    setCurrentActor({ id: 'citizen-2', role: 'citizen' });
    const crossWrite = writeChecklist(appChecklistId, [], 1);
    expect(crossWrite.ok).toBe(false);
    expect(crossWrite.reason).toBe('forbidden');
    expect(deleteChecklist(appChecklistId)).toBe(false);

    // Restore citizen-1 and finish checklist
    setCurrentActor({ id: 'citizen-1', role: 'citizen' });
    const w2 = writeChecklist(appChecklistId, ['Hospital Discharge Slip', 'Form 14'], 1);
    expect(w2.ok).toBe(true);
    expect(readChecklist(appChecklistId).checked).toHaveLength(2);

    // 2. Draft sync store persistence
    const draftStore = new InMemoryCivicDraftSyncStore();
    const draftRes = draftStore.upsertDraft({
      draftId: 'draft-bc-1',
      userId: 'citizen-1',
      entityType: 'service_application',
      schemaVersion: '1.0',
      payload: { serviceId: 'birth-certificate', revision: 1 },
      idempotencyKey: 'idem-1',
    });
    expect(draftRes.draftId).toBe('draft-bc-1');

    // 3. Application creation, document linking, notes, duplicate guard & stage progression
    const created = createApplication({
      serviceId: 'birth-certificate',
      serviceName: 'Birth Certificate',
      category: 'Certificates',
      applicantName: 'Citizen One',
    });
    expect(created.id).toMatch(/^SRV-/);
    expect(created.status).toBe('submitted');

    // Duplicate manual reference guard
    const manual1 = addManualApplication({
      referenceId: 'TN-BC-2026-1001',
      serviceName: 'Birth Certificate',
      status: 'in-progress',
    });
    expect(manual1.id).toBe('TN-BC-2026-1001');

    let dupErr = null;
    try {
      addManualApplication({
        referenceId: 'TN-BC-2026-1001',
        serviceName: 'Birth Certificate',
        status: 'submitted',
      });
    } catch (err) {
      dupErr = err;
    }
    expect(dupErr?.code).toBe(DUPLICATE_APPLICATION);

    // Link document, add note, resolve pending action
    linkDocumentToApplication(created.id, { id: 'doc-1', name: 'Hospital Slip' });
    addNoteToApplication(created.id, 'Submitted at local registrar counter');
    resolveApplicationPendingAction(created.id, 'Verification completed');

    const fetched = getApplicationById(created.id);
    expect(fetched.linkedDocs).toHaveLength(1);
    expect(fetched.notes.length).toBeGreaterThanOrEqual(1);

    const stages = buildStages('completed', [{ name: 'Submitted' }, { name: 'Review' }, { name: 'Completed' }]);
    expect(getCurrentStageIndex('completed', stages.length)).toBe(2);
    expect(getTrackingMetrics().total).toBeGreaterThanOrEqual(2);

    // 4. Application Events API: auth, PII rejection, and official event creation
    const repo = createMemoryApplicationEventRepository();
    const eventsHandler = createApplicationEventsHandler({
      verifySession: async (tok) => (tok === 'valid-citizen-token' ? { userId: 'citizen-1' } : null),
      repository: repo,
    });

    const unauth = await eventsHandler({ method: 'GET', headers: {} });
    expect(unauth.status).toBe(401);

    const piiEvent = await eventsHandler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-citizen-token' },
      body: {
        applicationId: created.id,
        category: 'submission',
        sourceType: 'official_portal',
        sourceTimestamp: new Date().toISOString(),
        status: 'submitted',
        payload: { summary: 'Aadhaar 2345 6789 0123 attached' },
      },
    });
    expect(piiEvent.status).toBe(400);

    const spoofOfficial = await eventsHandler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-citizen-token' },
      body: {
        applicationId: created.id,
        category: 'acknowledgement',
        sourceType: 'official_portal',
        sourceTimestamp: new Date().toISOString(),
        status: 'in-progress',
        payload: { summary: 'Attempted official status spoof' },
      },
    });
    expect(spoofOfficial.status).toBe(403);

    const okEvent = await eventsHandler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-citizen-token' },
      body: {
        applicationId: created.id,
        category: 'acknowledgement',
        sourceType: 'citizen_note',
        sourceTimestamp: new Date().toISOString(),
        status: 'in-progress',
        payload: { summary: 'Citizen recorded acknowledgement slip' },
        sourceUrl: 'https://crstn.org/',
      },
    });
    expect(okEvent.status).toBe(201);

    const listRes = await eventsHandler({
      method: 'GET',
      headers: { authorization: 'Bearer valid-citizen-token' },
      query: { applicationId: created.id },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
  });
});
