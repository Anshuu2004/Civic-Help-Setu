import { describe, it, expect, beforeEach } from 'vitest';
import {
  FormAutosaveRecoveryHistoryService,
  AUTOSAVE_STATUS
} from './formAutosaveRecoveryHistoryService';

describe('FormAutosaveRecoveryHistoryService', () => {
  let service;

  beforeEach(() => {
    service = new FormAutosaveRecoveryHistoryService({ maxRevisions: 3 });
  });

  it('records sequential autosave revisions and emits SAVED status', () => {
    const rev1 = service.commitAutosave('user_1', 'FORM-SCHOLARSHIP', { name: 'Aarav' });
    expect(rev1.status).toBe(AUTOSAVE_STATUS.SAVED);
    expect(rev1.revisionNumber).toBe(1);

    const rev2 = service.commitAutosave('user_1', 'FORM-SCHOLARSHIP', { name: 'Aarav', college: 'IIT Varanasi' });
    expect(rev2.revisionNumber).toBe(2);
    expect(rev2.totalRevisions).toBe(2);
  });

  it('caps history list at maxRevisions by evicting oldest revisions', () => {
    service.commitAutosave('user_1', 'FORM-A', { step: 1 });
    service.commitAutosave('user_1', 'FORM-A', { step: 2 });
    service.commitAutosave('user_1', 'FORM-A', { step: 3 });
    service.commitAutosave('user_1', 'FORM-A', { step: 4 }); // Should evict step 1

    const history = service.getRecoveryHistory('user_1', 'FORM-A');
    expect(history.revisionCount).toBe(3);
    expect(history.revisions[0].revisionNumber).toBe(2);
    expect(history.revisions[2].revisionNumber).toBe(4);
  });

  it('restores snapshot data for a selected revision ID', () => {
    const r1 = service.commitAutosave('user_1', 'FORM-B', { field: 'initial value' });
    service.commitAutosave('user_1', 'FORM-B', { field: 'overwritten value' });

    const restored = service.restoreRevision('user_1', 'FORM-B', r1.revisionId);
    expect(restored.success).toBe(true);
    expect(restored.snapshot.field).toBe('initial value');
  });
});
