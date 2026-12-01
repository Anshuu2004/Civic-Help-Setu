import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionDeniedError, setCurrentActor } from './accessControl';
import { getAuditLogs, saveAdminService } from './adminService';
import { CUSTOM_SERVICES_KEY, getServiceById } from './serviceCatalog';
import { MOCK_SERVICES } from '../data/services';
import {
  APPROVAL_TTL_HOURS,
  BULK_EDITS_KEY,
  LARGE_BATCH_SIZE,
  MAX_BULK_RECORDS,
  MAX_STORED_BATCHES,
  applyBulkEdit,
  canApply,
  decideBulkEdit,
  discardBulkEdit,
  listBulkEdits,
  normalizeSpec,
  previewBulkEdit,
  proposeBulkEdit,
  reviewerCanDecide,
  rollbackBulkEdit,
} from './catalogBulkEditService';

const EDITOR = { id: 'a1', role: 'admin', username: 'Asha Editor' };
const REVIEWER = { id: 'a2', role: 'admin', username: 'Ravi Reviewer' };
const CITIZEN = { id: 'c1', role: 'citizen', username: 'Meena' };
const AUDIT_KEY = 'civicbridge_audit_logs';
const SOURCE = 'Passport Seva fee notice, 1 Dec 2026';

const builtIn = (id) => MOCK_SERVICES.find((s) => s.id === id);

let store;
const makeStorage = () => {
  const data = new Map();
  const failing = new Set();
  const written = new Set();
  return {
    data,
    failing,
    written,
    getItem: vi.fn((k) => (data.has(k) ? data.get(k) : null)),
    setItem: vi.fn((k, v) => {
      if (failing.has(k)) throw new Error('QuotaExceededError');
      written.add(k);
      data.set(k, String(v));
    }),
    removeItem: vi.fn((k) => data.delete(k)),
  };
};

const difficultyEdit = (serviceIds, value = 'Hard') => ({ serviceIds, field: 'difficulty', operation: 'set', value });
const feeEdit = (serviceIds) => ({ serviceIds, field: 'fees', operation: 'set', value: 'Rs 2000 (revised)' });

beforeEach(() => {
  store = makeStorage();
  vi.stubGlobal('localStorage', store);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  setCurrentActor(EDITOR);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setCurrentActor(null);
});

describe('normalizeSpec', () => {
  it('cleans spacing and accepts a listed value', () => {
    expect(normalizeSpec({ field: 'fees', operation: 'set', value: '  Rs 50\n per copy ' })).toEqual({ field: 'fees', operation: 'set', value: 'Rs 50 per copy' });
    expect(normalizeSpec({ field: 'fees', operation: 'replace', find: 'Rs 50', replaceWith: '' })).toEqual({ field: 'fees', operation: 'replace', find: 'Rs 50', replaceWith: '' });
  });

  it('refuses unknown fields, wrong operations, values off the list, markup and no-op replacements', () => {
    expect(() => normalizeSpec({ field: 'officialSources', operation: 'set', value: 'x' })).toThrow('Choose a field');
    expect(() => normalizeSpec({ field: 'category', operation: 'replace', find: 'a', replaceWith: 'b' })).toThrow('cannot be changed that way');
    expect(() => normalizeSpec({ field: 'category', operation: 'set', value: 'Space Travel' })).toThrow('must be one of');
    expect(() => normalizeSpec({ field: 'fees', operation: 'set', value: 'Free <img src=x onerror=alert(1)>' })).toThrow('markup');
    expect(() => normalizeSpec({ field: 'fees', operation: 'set', value: '   ' })).toThrow('empty');
    expect(() => normalizeSpec({ field: 'fees', operation: 'set', value: 'x'.repeat(501) })).toThrow('longer than');
    expect(() => normalizeSpec({ field: 'fees', operation: 'replace', find: 'Free', replaceWith: 'Free' })).toThrow('same as');
  });
});

describe('previewBulkEdit', () => {
  it('shows the exact before and after per guide and writes nothing', () => {
    const plan = previewBulkEdit(difficultyEdit(['passport', 'voter-id', 'driving-license']));
    const byId = Object.fromEntries(plan.entries.map((e) => [e.id, e]));
    expect(byId.passport.status).toBe('change');
    expect(byId.passport.changes).toEqual([
      expect.objectContaining({ key: 'difficulty', kind: 'changed', before: ['Medium'], after: ['Hard'] }),
    ]);
    expect(byId['voter-id'].changes[0]).toMatchObject({ before: ['Easy'], after: ['Hard'] });
    expect(byId['driving-license'].status).toBe('unchanged');
    expect(plan.counts).toMatchObject({ change: 2, unchanged: 1 });
    expect(plan.summary).toBe('Set Difficulty to "Hard"');
    expect(plan.approvalRequired).toBe(false);
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('only touches the chosen field, on every built-in guide', () => {
    const plan = previewBulkEdit({ serviceIds: MOCK_SERVICES.map((s) => s.id), field: 'processingTime', operation: 'set', value: '7 working days' });
    for (const entry of plan.entries.filter((e) => e.status === 'change')) {
      expect(entry.changes.map((c) => c.key), entry.id).toEqual(['processingTime']);
    }
  });

  it('lists list-item changes as added or removed items', () => {
    const plan = previewBulkEdit({ serviceIds: ['passport'], field: 'documents', operation: 'addItem', value: 'Recent passport-size photograph' });
    expect(plan.entries[0].changes[0].addedItems).toEqual(['Recent passport-size photograph']);
    expect(plan.entries[0].changes[0].removedItems).toEqual([]);
  });

  it('skips missing, archived and invalid guides with a reason instead of failing the batch', () => {
    const lone = { ...structuredClone(builtIn('pan-card')), id: 'one-doc-guide', name: 'One document guide', documents: ['Form 49A'] };
    const archived = { ...structuredClone(builtIn('voter-id')), archived: true, archivedAt: '2026-11-01T00:00:00.000Z' };
    store.data.set(CUSTOM_SERVICES_KEY, JSON.stringify([lone, archived]));
    const plan = previewBulkEdit({
      serviceIds: ['one-doc-guide', 'voter-id', 'no-such-guide', 'verifiable-evidence-bundles', 'passport'],
      field: 'documents',
      operation: 'removeItem',
      value: 'form 49a',
    });
    const byId = Object.fromEntries(plan.entries.map((e) => [e.id, e]));
    expect(byId['one-doc-guide']).toMatchObject({ status: 'invalid', problems: ['List at least one required document.'] });
    expect(byId['voter-id'].status).toBe('archived');
    expect(byId['no-such-guide'].status).toBe('missing');
    expect(byId['verifiable-evidence-bundles'].problems[0]).toContain('not stored as a list');
    expect(byId.passport.status).toBe('unchanged');
    expect(plan.counts.change).toBe(0);
  });

  it('needs a second admin and a source for high-impact fields, and a second admin for large batches', () => {
    const fees = previewBulkEdit(feeEdit(['passport']));
    expect(fees).toMatchObject({ highImpact: true, sourceRequired: true, approvalRequired: true });
    const many = MOCK_SERVICES.filter((s) => s.difficulty !== 'Hard').slice(0, LARGE_BATCH_SIZE + 1).map((s) => s.id);
    const large = previewBulkEdit(difficultyEdit(many));
    expect(large.counts.change).toBe(LARGE_BATCH_SIZE + 1);
    expect(large).toMatchObject({ highImpact: false, sourceRequired: false, approvalRequired: true });
    expect(large.approvalReasons[0]).toContain(`more than ${LARGE_BATCH_SIZE}`);
  });

  it('refuses an empty selection and one over the limit', () => {
    expect(() => previewBulkEdit(difficultyEdit([]))).toThrow('at least one');
    const tooMany = Array.from({ length: MAX_BULK_RECORDS + 1 }, (_, i) => `guide-${i}`);
    expect(() => previewBulkEdit(difficultyEdit(tooMany))).toThrow(`at most ${MAX_BULK_RECORDS}`);
  });
});

describe('permissions', () => {
  it('refuses anonymous visitors and citizens at every step, and writes nothing', () => {
    setCurrentActor(EDITOR);
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Counter visits needed' });
    store.setItem.mockClear();
    for (const actor of [null, CITIZEN]) {
      setCurrentActor(actor);
      expect(() => previewBulkEdit(difficultyEdit(['passport']))).toThrow(PermissionDeniedError);
      expect(() => proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'x y z' })).toThrow(PermissionDeniedError);
      expect(() => decideBulkEdit(batch.batchId, 'approved', { reason: 'fine' })).toThrow(PermissionDeniedError);
      expect(() => applyBulkEdit(batch.batchId, { confirm: true })).toThrow(PermissionDeniedError);
      expect(() => rollbackBulkEdit(batch.batchId, { confirm: true })).toThrow(PermissionDeniedError);
      expect(() => discardBulkEdit(batch.batchId)).toThrow(PermissionDeniedError);
      expect(() => listBulkEdits()).toThrow(PermissionDeniedError);
    }
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('never lets the proposer approve their own batch', () => {
    const batch = proposeBulkEdit({ ...feeEdit(['passport']), reason: 'Fee revision', sourceReference: SOURCE });
    expect(reviewerCanDecide(batch, 'asha editor').allowed).toBe(false);
    expect(() => decideBulkEdit(batch.batchId, 'approved', { reason: 'Looks right' })).toThrow('another admin');
    setCurrentActor(REVIEWER);
    expect(reviewerCanDecide(batch, REVIEWER.username).allowed).toBe(true);
    expect(() => decideBulkEdit(batch.batchId, 'approved', { reason: '' })).toThrow('short reason');
  });
});

describe('propose, approve and apply', () => {
  it('applies a low-impact batch directly and records it in the audit trail', () => {
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport', 'driving-license']), reason: 'Biometrics visit added' });
    expect(batch.status).toBe('ready');
    expect(() => applyBulkEdit(batch.batchId)).toThrow('explicit confirmation');
    const result = applyBulkEdit(batch.batchId, { confirm: true });
    expect(result).toEqual({ batchId: batch.batchId, changed: 1, skipped: 1 });
    expect(getServiceById('passport').difficulty).toBe('Hard');
    expect(listBulkEdits()[0].status).toBe('applied');
    expect(getAuditLogs().map((l) => l.action)).toEqual(expect.arrayContaining(['SERVICES_BULK_EDIT_PROPOSED', 'SERVICES_BULK_EDITED']));
    expect([...store.written].sort()).toEqual([AUDIT_KEY, BULK_EDITS_KEY, CUSTOM_SERVICES_KEY].sort());
  });

  it('asks for a reason, a source for high-impact facts, and a fresh preview', () => {
    expect(() => proposeBulkEdit({ ...difficultyEdit(['passport']), reason: '' })).toThrow('Say why');
    expect(() => proposeBulkEdit({ ...feeEdit(['passport']), reason: 'Fee revision' })).toThrow('official notice');
    expect(() => proposeBulkEdit({ ...difficultyEdit(['driving-license']), reason: 'No-op' })).toThrow('would not change any guide');
    const plan = previewBulkEdit(difficultyEdit(['passport']));
    saveAdminService({ ...builtIn('passport'), difficulty: 'Easy' }, 'Other Admin');
    expect(() => proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit', expectedFingerprint: plan.fingerprint })).toThrow(
      'changed after your preview'
    );
  });

  it('holds a high-impact batch until another admin approves it, then applies it', () => {
    const batch = proposeBulkEdit({ ...feeEdit(['passport']), reason: 'Fee revision', sourceReference: SOURCE });
    expect(batch.status).toBe('awaiting-approval');
    expect(() => applyBulkEdit(batch.batchId, { confirm: true })).toThrow('second admin');

    setCurrentActor(REVIEWER);
    const approved = decideBulkEdit(batch.batchId, 'approved', { reason: 'Matches the notice' });
    expect(approved.status).toBe('ready');
    expect(approved.approval).toMatchObject({ by: 'Ravi Reviewer', fingerprint: batch.fingerprint });

    setCurrentActor(EDITOR);
    applyBulkEdit(batch.batchId, { confirm: true });
    expect(getServiceById('passport').fees).toBe('Rs 2000 (revised)');
    expect(getAuditLogs()[0].details).toContain('Approved by Ravi Reviewer: Matches the notice');
  });

  it('does not apply a returned batch or one whose approval expired', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    const returned = proposeBulkEdit({ ...feeEdit(['passport']), reason: 'Fee revision', sourceReference: SOURCE });
    const later = proposeBulkEdit({ ...feeEdit(['pan-card']), reason: 'Fee revision', sourceReference: SOURCE });
    setCurrentActor(REVIEWER);
    decideBulkEdit(returned.batchId, 'returned', { reason: 'Wrong circular' });
    decideBulkEdit(later.batchId, 'approved', { reason: 'Matches the notice' });
    setCurrentActor(EDITOR);
    expect(() => applyBulkEdit(returned.batchId, { confirm: true })).toThrow('Only a batch that is ready');

    vi.setSystemTime(new Date(Date.parse('2026-12-01T09:00:00Z') + (APPROVAL_TTL_HOURS + 1) * 3600000));
    const stored = listBulkEdits().find((b) => b.batchId === later.batchId);
    expect(canApply(stored).allowed).toBe(false);
    expect(() => applyBulkEdit(later.batchId, { confirm: true })).toThrow('expired');
    expect(getServiceById('pan-card').fees).toBe(builtIn('pan-card').fees);
  });
});

describe('concurrent edits', () => {
  it('writes nothing when a guide changed after the batch was proposed', () => {
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport', 'voter-id']), reason: 'Biometrics visit' });
    saveAdminService({ ...builtIn('voter-id'), processingTime: '10 days' }, 'Other Admin');
    const before = store.data.get(CUSTOM_SERVICES_KEY);
    let error;
    try {
      applyBulkEdit(batch.batchId, { confirm: true });
    } catch (e) {
      error = e;
    }
    expect(error.message).toContain(builtIn('voter-id').name);
    expect(error.conflicts).toEqual([{ id: 'voter-id', name: builtIn('voter-id').name }]);
    expect(store.data.get(CUSTOM_SERVICES_KEY)).toBe(before);
    expect(getServiceById('passport').difficulty).toBe('Medium');
  });

  it('refuses to approve a batch whose guides changed after it was proposed', () => {
    const batch = proposeBulkEdit({ ...feeEdit(['passport']), reason: 'Fee revision', sourceReference: SOURCE });
    saveAdminService({ ...builtIn('passport'), fees: 'Rs 1500' }, 'Other Admin');
    setCurrentActor(REVIEWER);
    expect(() => decideBulkEdit(batch.batchId, 'approved', { reason: 'Matches the notice' })).toThrow('cannot be approved');
  });

  it('lets only the first of two overlapping batches through', () => {
    const first = proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' });
    const second = proposeBulkEdit({ ...difficultyEdit(['passport'], 'Easy'), reason: 'Online now' });
    applyBulkEdit(first.batchId, { confirm: true });
    expect(() => applyBulkEdit(second.batchId, { confirm: true })).toThrow('changed after this batch was proposed');
    expect(getServiceById('passport').difficulty).toBe('Hard');
  });
});

describe('partial failures and recovery', () => {
  it('applies the valid guides and leaves skipped ones exactly as they were', () => {
    const lone = { ...structuredClone(builtIn('pan-card')), id: 'one-doc-guide', name: 'One document guide', documents: ['Form 49A'] };
    const passportDocs = builtIn('passport').documents;
    const edit = { serviceIds: ['one-doc-guide', 'passport'], field: 'documents', operation: 'removeItem', value: 'Form 49A' };
    const custom = { ...structuredClone(builtIn('passport')), documents: [...passportDocs, 'Form 49A'] };
    store.data.set(CUSTOM_SERVICES_KEY, JSON.stringify([lone, custom]));
    const batch = proposeBulkEdit({ ...edit, reason: 'Form withdrawn', sourceReference: SOURCE });
    setCurrentActor(REVIEWER);
    decideBulkEdit(batch.batchId, 'approved', { reason: 'Checked' });
    setCurrentActor(EDITOR);
    expect(applyBulkEdit(batch.batchId, { confirm: true })).toMatchObject({ changed: 1, skipped: 1 });
    expect(getServiceById('passport').documents).toEqual(passportDocs);
    expect(getServiceById('one-doc-guide').documents).toEqual(['Form 49A']);
  });

  it('puts the catalogue back when the write fails', () => {
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' });
    store.failing.add(CUSTOM_SERVICES_KEY);
    expect(() => applyBulkEdit(batch.batchId, { confirm: true })).toThrow('put back as it was');
    store.failing.clear();
    expect(store.data.has(CUSTOM_SERVICES_KEY)).toBe(false);
    expect(listBulkEdits()[0].status).toBe('ready');
  });

  it('undoes the edit when the rollback record cannot be saved', () => {
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' });
    store.failing.add(BULK_EDITS_KEY);
    expect(() => applyBulkEdit(batch.batchId, { confirm: true })).toThrow('rollback record');
    store.failing.clear();
    expect(getServiceById('passport').difficulty).toBe('Medium');
    expect(store.data.has(CUSTOM_SERVICES_KEY)).toBe(false);
  });

  it('rolls back to the exact saved copies, and back to the built-in text where there was none', () => {
    const savedVoter = { ...structuredClone(builtIn('voter-id')), processingTime: '45 days', extraNote: 'kept as is' };
    store.data.set(CUSTOM_SERVICES_KEY, JSON.stringify([savedVoter]));
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport', 'voter-id']), reason: 'Biometrics visit' });
    applyBulkEdit(batch.batchId, { confirm: true });
    expect(() => rollbackBulkEdit(batch.batchId)).toThrow('explicit confirmation');
    expect(rollbackBulkEdit(batch.batchId, { confirm: true })).toEqual({ restored: 2, kept: [] });
    expect(JSON.parse(store.data.get(CUSTOM_SERVICES_KEY))).toEqual([savedVoter]);
    expect(getServiceById('passport')).toEqual(builtIn('passport'));
    expect(listBulkEdits()[0].status).toBe('rolled-back');
    expect(getAuditLogs()[0].action).toBe('SERVICES_BULK_EDIT_ROLLED_BACK');
  });

  it('never overwrites a guide edited after the bulk edit', () => {
    const batch = proposeBulkEdit({ ...difficultyEdit(['passport', 'voter-id']), reason: 'Biometrics visit' });
    applyBulkEdit(batch.batchId, { confirm: true });
    saveAdminService({ ...getServiceById('voter-id'), processingTime: '10 days' }, 'Other Admin');
    const before = store.data.get(CUSTOM_SERVICES_KEY);
    expect(() => rollbackBulkEdit(batch.batchId, { confirm: true })).toThrow('Nothing was rolled back');
    expect(store.data.get(CUSTOM_SERVICES_KEY)).toBe(before);

    const result = rollbackBulkEdit(batch.batchId, { confirm: true, keepEditedSince: true });
    expect(result.restored).toBe(1);
    expect(result.kept.map((k) => k.id)).toEqual(['voter-id']);
    expect(getServiceById('passport').difficulty).toBe('Medium');
    expect(getServiceById('voter-id')).toMatchObject({ difficulty: 'Hard', processingTime: '10 days' });
  });

  it('keeps applied batches for rollback and discards the rest', () => {
    const applied = proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' });
    applyBulkEdit(applied.batchId, { confirm: true });
    expect(() => discardBulkEdit(applied.batchId)).toThrow('Roll it back instead');
    const ready = proposeBulkEdit({ ...difficultyEdit(['voter-id']), reason: 'Biometrics visit' });
    discardBulkEdit(ready.batchId);
    expect(listBulkEdits().map((b) => b.batchId)).toEqual([applied.batchId]);
    expect(() => rollbackBulkEdit(ready.batchId, { confirm: true })).toThrow('no longer exists');
  });

  it('drops the oldest finished batch when storage is full, never a waiting one', () => {
    const fake = (i, status) => ({ batchId: `old-${i}`, spec: {}, entries: [], counts: {}, status, proposedAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` });
    store.data.set(BULK_EDITS_KEY, JSON.stringify(Array.from({ length: MAX_STORED_BATCHES }, (_, i) => fake(i, 'ready'))));
    expect(() => proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' })).toThrow('waiting');
    store.data.set(BULK_EDITS_KEY, JSON.stringify(Array.from({ length: MAX_STORED_BATCHES }, (_, i) => fake(i, i < 2 ? 'rolled-back' : 'ready'))));
    proposeBulkEdit({ ...difficultyEdit(['passport']), reason: 'Biometrics visit' });
    const ids = listBulkEdits().map((b) => b.batchId);
    expect(ids).toHaveLength(MAX_STORED_BATCHES);
    expect(ids).not.toContain('old-0');
    expect(ids).toContain('old-1');
  });
});
