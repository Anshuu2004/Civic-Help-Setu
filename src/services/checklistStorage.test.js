import { beforeEach, describe, it, expect, vi } from 'vitest';
import {
  CHECKLIST_STORAGE_KEY,
  clearAllServiceChecklists,
  clearCorruptedChecklists,
  createChecklistSession,
  inspectChecklist,
  listSavedServiceChecklists,
  readChecklist,
  writeChecklist,
} from './checklistStorage';
import { setCurrentActor, subscribeActor } from './accessControl';

const makeStorage = () => {
  const data = new Map();
  return {
    getItem: vi.fn((k) => (data.has(k) ? data.get(k) : null)),
    setItem: vi.fn((k, v) => data.set(k, String(v))),
  };
};

const ITEMS = ['Aadhaar Card', 'Salary slips', 'Affidavit'];

beforeEach(() => {
  setCurrentActor(null);
});

// Manual scheduler so tests decide when the pending write happens.
const makeSession = (storage, extra = {}) => {
  const queue = [];
  const session = createChecklistSession({
    id: 'SRV-1',
    items: ITEMS,
    storage,
    schedule: (fn) => queue.push(fn),
    ...extra,
  });
  const flush = () => queue.splice(0).forEach((fn) => fn());
  return { session, flush, queue };
};

describe('readChecklist / writeChecklist', () => {
  it('returns an empty list for unknown or corrupted data', () => {
    const storage = makeStorage();
    expect(readChecklist('x', storage)).toEqual({ checked: [], rev: 0 });
    storage.setItem(CHECKLIST_STORAGE_KEY, '{not json');
    expect(readChecklist('x', storage)).toEqual({ checked: [], rev: 0 });
  });

  it('saves, bumps the revision and drops duplicates', () => {
    const storage = makeStorage();
    const res = writeChecklist('x', ['a', 'a', 'b'], 0, storage);
    expect(res.ok).toBe(true);
    expect(readChecklist('x', storage)).toEqual({ checked: ['a', 'b'], rev: 1 });
  });

  it('reports a conflict instead of overwriting a newer revision', () => {
    const storage = makeStorage();
    writeChecklist('x', ['a'], 0, storage);
    const res = writeChecklist('x', ['b'], 0, storage);
    expect(res).toMatchObject({ ok: false, reason: 'conflict' });
    expect(res.state.checked).toEqual(['a']);
    expect(readChecklist('x', storage).checked).toEqual(['a']);
  });

  it('reports an error when storage throws or is missing', () => {
    const storage = makeStorage();
    storage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(writeChecklist('x', ['a'], 0, storage)).toEqual({ ok: false, reason: 'error' });
    expect(writeChecklist('x', ['a'], 0, null)).toEqual({ ok: false, reason: 'error' });
  });

  it('binds new checklist progress to the active account and rejects another account writing it', () => {
    const storage = makeStorage();
    setCurrentActor({ id: 'alice' });
    expect(writeChecklist('private-list', ['Task'], 0, storage).ok).toBe(true);
    const stored = JSON.parse(storage.getItem(CHECKLIST_STORAGE_KEY));
    expect(stored['private-list'].ownerUserId).toBe('alice');

    setCurrentActor({ id: 'bob' });
    expect(writeChecklist('private-list', ['Other task'], 1, storage)).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    setCurrentActor({ id: 'alice' });
    expect(readChecklist('private-list', storage).checked).toEqual(['Task']);
  });
});

describe('createChecklistSession', () => {
  it('toggles on and off and reports saving then saved', () => {
    const { session, flush } = makeSession(makeStorage());
    session.toggle('Aadhaar Card');
    expect(session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'saving' });
    flush();
    expect(session.getState().status).toBe('saved');
    session.toggle('Aadhaar Card');
    flush();
    expect(session.getState()).toEqual({ checked: [], status: 'saved' });
  });

  it('restores saved progress and ignores labels that are no longer items', () => {
    const storage = makeStorage();
    writeChecklist('SRV-1', ['Salary slips', 'Old item'], 0, storage);
    const { session } = makeSession(storage);
    expect(session.getState().checked).toEqual(['Salary slips']);
  });

  it('collapses rapid toggles into one write that matches the final UI', () => {
    const storage = makeStorage();
    const { session, flush, queue } = makeSession(storage);
    session.toggle('Affidavit');
    session.toggle('Affidavit');
    session.toggle('Affidavit');
    session.toggle('Salary slips');
    expect(queue).toHaveLength(1);
    expect(storage.setItem).not.toHaveBeenCalled();
    flush();
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(session.getState()).toEqual({
      checked: ['Affidavit', 'Salary slips'],
      status: 'saved',
    });
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Affidavit', 'Salary slips']);
  });

  it('ignores unknown labels and never stores duplicates', () => {
    const { session, flush } = makeSession(makeStorage());
    session.toggle('Not a real item');
    expect(session.getState().status).toBe('idle');
    session.toggle('Affidavit');
    flush();
    expect(session.getState().checked).toEqual(['Affidavit']);
  });

  it('shows an error without claiming success, keeps ticks, and retries', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    session.toggle('Aadhaar Card');
    flush();
    expect(session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'error' });
    session.retry();
    expect(session.getState().status).toBe('saving');
    flush();
    expect(session.getState().status).toBe('saved');
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Aadhaar Card']);
  });

  it('detects a change from another tab and does not overwrite it', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    writeChecklist('SRV-1', ['Salary slips'], 0, storage); // other tab
    session.toggle('Aadhaar Card');
    flush();
    expect(session.getState().status).toBe('conflict');
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Salary slips']);
    session.toggle('Affidavit'); // blocked while in conflict
    expect(session.getState().checked).toEqual(['Aadhaar Card']);
  });

  it('can reload the latest version after a conflict', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    writeChecklist('SRV-1', ['Salary slips'], 0, storage);
    session.toggle('Aadhaar Card');
    flush();
    session.reloadLatest();
    expect(session.getState()).toEqual({ checked: ['Salary slips'], status: 'updated' });
    session.toggle('Affidavit');
    flush();
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Salary slips', 'Affidavit']);
  });

  it('can keep local changes after a conflict', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    writeChecklist('SRV-1', ['Salary slips'], 0, storage);
    session.toggle('Aadhaar Card');
    flush();
    session.overwrite();
    flush();
    expect(session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'saved' });
    expect(readChecklist('SRV-1', storage)).toMatchObject({ checked: ['Aadhaar Card'], rev: 2 });
  });

  it('can delete checklist data from storage completely', () => {
    const storage = makeStorage();
    writeChecklist('BEREAVEMENT-1', ['Hospital Death Slip'], 0, storage);
    expect(readChecklist('BEREAVEMENT-1', storage).checked).toEqual(['Hospital Death Slip']);
    
    const { session } = makeSession(storage, { id: 'BEREAVEMENT-1' });
    session.deleteChecklistData();
    expect(session.getState().checked).toEqual([]);
    expect(readChecklist('BEREAVEMENT-1', storage).checked).toEqual([]);
  });

  it('saves normally again after the data is deleted', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    session.toggle('Affidavit');
    flush();
    session.deleteChecklistData();
    session.toggle('Aadhaar Card');
    flush();
    expect(session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'saved' });
    expect(readChecklist('SRV-1', storage)).toMatchObject({ checked: ['Aadhaar Card'], rev: 1 });
  });

  it('drops a pending save when the data is deleted first', () => {
    const storage = makeStorage();
    const { session, flush } = makeSession(storage);
    session.toggle('Affidavit');
    session.deleteChecklistData();
    flush();
    expect(session.getState()).toEqual({ checked: [], status: 'idle' });
    expect(readChecklist('SRV-1', storage).checked).toEqual([]);
  });

  it('reports an error when the stored entry cannot be removed', () => {
    const storage = makeStorage();
    writeChecklist('SRV-1', ['Affidavit'], 0, storage);
    const { session } = makeSession(storage);
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    session.deleteChecklistData();
    expect(session.getState().status).toBe('error');
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Affidavit']);
  });

  it('picks up another tab quietly when nothing is unsaved', () => {
    const storage = makeStorage();
    const { session } = makeSession(storage);
    writeChecklist('SRV-1', ['Affidavit'], 0, storage);
    session.refresh();
    expect(session.getState()).toEqual({ checked: ['Affidavit'], status: 'updated' });
  });

  it('works in memory without an id', () => {
    const storage = makeStorage();
    const { session, queue } = makeSession(storage, { id: undefined });
    session.toggle('Affidavit');
    expect(session.getState()).toEqual({ checked: ['Affidavit'], status: 'idle' });
    expect(queue).toHaveLength(0);
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

describe('saved progress across accounts', () => {
  const savedByAlice = () => {
    const storage = makeStorage();
    setCurrentActor({ id: 'alice' });
    writeChecklist('SRV-1', ['Affidavit'], 0, storage);
    return storage;
  };

  it('comes back for the same account in a new session', () => {
    const storage = savedByAlice();
    expect(makeSession(storage).session.getState()).toEqual({ checked: ['Affidavit'], status: 'idle' });
  });

  it('is not removed, or reported as removed, by another account', () => {
    const storage = savedByAlice();
    setCurrentActor({ id: 'bob' });
    const { session } = makeSession(storage);
    session.deleteChecklistData();
    expect(session.getState().status).toBe('forbidden');
    setCurrentActor({ id: 'alice' });
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Affidavit']);
  });

  it.each([['another account', { id: 'bob' }], ['a signed-out visitor', null]])(
    'is hidden from %s',
    (_, actor) => {
      const storage = savedByAlice();
      setCurrentActor(actor);
      expect(readChecklist('SRV-1', storage)).toEqual({ checked: [], rev: 0 });
      expect(makeSession(storage).session.getState()).toEqual({ checked: [], status: 'forbidden' });
    }
  );

  it('keeps ticks in memory without overwriting the owner', () => {
    const storage = savedByAlice();
    setCurrentActor({ id: 'bob' });
    const { session, queue } = makeSession(storage);
    session.toggle('Salary slips');

    expect(session.getState()).toEqual({ checked: ['Salary slips'], status: 'forbidden' });
    expect(queue).toHaveLength(0);
    setCurrentActor({ id: 'alice' });
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Affidavit']);
  });

  it('tells subscribers when the account changes, but not on a repeat', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeActor(listener);
    setCurrentActor({ id: 'alice' });
    await Promise.resolve();
    setCurrentActor({ id: 'alice' });
    await Promise.resolve();
    unsubscribe();
    setCurrentActor({ id: 'bob' });
    await Promise.resolve();

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('save/resume, diagnostics, privacy, and storage failure (#1938)', () => {
  it('saves and resumes without requiring an account', () => {
    setCurrentActor(null);
    const storage = makeStorage();
    const first = makeSession(storage, { id: 'service_birth-certificate' });
    first.session.toggle('Aadhaar Card');
    first.session.saveNow();

    expect(first.session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'saved' });
    expect(first.session.getMeta()).toMatchObject({ hasSavedEntry: true, storageIssue: null });

    const second = makeSession(storage, { id: 'service_birth-certificate' });
    expect(second.session.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'idle' });
    expect(second.session.getMeta()).toMatchObject({
      resumedFromStorage: true,
      hasSavedEntry: true,
      storageIssue: null,
    });
  });

  it('supports explicit resume() to reload saved progress after local unchecks', () => {
    const storage = makeStorage();
    writeChecklist('SRV-1', ['Salary slips'], 0, storage);
    const { session } = makeSession(storage);
    session.toggle('Salary slips'); // uncheck locally without flushing
    expect(session.getState().checked).toEqual([]);

    session.resume();
    expect(session.getState()).toEqual({ checked: ['Salary slips'], status: 'updated' });
  });

  it('detects unavailable and malformed storage cleanly and clears corrupted data', () => {
    const unavailable = {
      getItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
      setItem: vi.fn(() => {
        throw new Error('SecurityError');
      }),
    };
    expect(inspectChecklist('SRV-1', unavailable).storageStatus).toBe('unavailable');
    const unavailableSession = makeSession(unavailable).session;
    expect(unavailableSession.getMeta().storageIssue).toBe('unavailable');
    unavailableSession.toggle('Aadhaar Card');
    unavailableSession.saveNow();
    expect(unavailableSession.getState()).toEqual({ checked: ['Aadhaar Card'], status: 'error' });

    const malformed = makeStorage();
    malformed.setItem(CHECKLIST_STORAGE_KEY, '{corrupted json');
    expect(inspectChecklist('SRV-1', malformed).storageStatus).toBe('malformed');
    const malformedSession = makeSession(malformed).session;
    expect(malformedSession.getMeta().storageIssue).toBe('malformed');
    expect(malformedSession.getState().checked).toEqual([]);

    malformedSession.clearCorruptedData();
    expect(malformedSession.getMeta().storageIssue).toBeNull();
    expect(inspectChecklist('SRV-1', malformed).storageStatus).toBe('ok');
  });

  it('detects malformed entry shapes (non-object or non-array checked)', () => {
    const storage = makeStorage();
    storage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify({ 'SRV-1': { checked: 'invalid', rev: 1 } }));
    expect(inspectChecklist('SRV-1', storage).storageStatus).toBe('malformed');
  });

  it('rejects sensitive identity values or raw document payloads from checklist storage', () => {
    const storage = makeStorage();
    const res = writeChecklist(
      'SRV-1',
      [
        'Aadhaar Card',
        '1234 5678 9012',
        'data:application/pdf;base64,JVBERi0xLjQKJcOkw7zDtsOfCjIgMCBvYmoKPDwKL0xlbmd0aCAzIDAgUgo+Pg==',
      ],
      0,
      storage
    );
    expect(res.ok).toBe(true);
    expect(readChecklist('SRV-1', storage).checked).toEqual(['Aadhaar Card']);
  });

  it('lists and clears saved service checklists without touching non-service entries', () => {
    const storage = makeStorage();
    writeChecklist('service_birth-certificate', ['Hospital birth proof'], 0, storage);
    writeChecklist('service_passport', ['Address proof', 'PAN Card'], 0, storage);
    writeChecklist('APP-999', ['Track item'], 0, storage);

    const listed = listSavedServiceChecklists(storage);
    expect(listed.map((e) => e.serviceId).sort()).toEqual(['birth-certificate', 'passport']);

    expect(clearAllServiceChecklists(storage)).toBe(true);
    expect(listSavedServiceChecklists(storage)).toEqual([]);
    expect(readChecklist('APP-999', storage).checked).toEqual(['Track item']);
    expect(clearCorruptedChecklists(null)).toBe(false);
  });
});
