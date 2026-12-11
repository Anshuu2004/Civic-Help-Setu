import { describe, expect, it } from 'vitest';
import {
  INTAKE_DB_NAME,
  SecureQueueError,
  createMemoryBackend,
  deleteIntakeDatabase,
  localStaffRef,
  openSecureIntakeQueue,
  secureStorageSupport,
  sealIntakeText,
  unsealIntakeText,
} from './handwrittenIntakeSecureQueue';
import { createHandwrittenIntakeWorkflow } from './handwrittenIntakeWorkflow';
import { createMemoryIntakeStore } from './handwrittenIntakeMemoryStore';
import { createFakeIndexedDB } from '../../tests/helpers/fakeIndexedDb';
import { FIXTURE_NOW, SAMPLE_VALUES, buildVerifiedPayload, newTestIntakeId } from '../../tests/helpers/handwrittenIntakeFixtures';

// Security tests for the encrypted device queue (#2756). Web Crypto is Node's real
// implementation; IndexedDB is the in-memory double in tests/helpers/fakeIndexedDb.js.
// All records are synthetic.
const DAY = 24 * 3600 * 1000;
const OWNER = 'stf-aaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'stf-bbbbbbbbbbbbbbbbbbbbbbbb';
const valueText = [SAMPLE_VALUES.applicantName, SAMPLE_VALUES.address, SAMPLE_VALUES.mobileNumber, 'Demo Nagar', 'Asha'];
const holdsNoValues = (data) => valueText.every((v) => !JSON.stringify(data).includes(v));

function clock(start = FIXTURE_NOW) {
  let t = start;
  return { now: () => t, tick: (ms) => { t += ms; } };
}

function rows(idb, store) {
  return idb.rows(INTAKE_DB_NAME, store);
}

function storedItems(idb) {
  return idb.databases.get(INTAKE_DB_NAME).stores.get('items');
}

async function openWith(idb, extra = {}) {
  return openSecureIntakeQueue({ ownerRef: OWNER, indexedDBImpl: idb, ...extra });
}

describe('fails closed', () => {
  it('refuses to open without Web Crypto, and never writes plaintext instead', async () => {
    const idb = createFakeIndexedDB();
    for (const cryptoImpl of [null, {}, { subtle: {} }, { subtle: { generateKey() {} } }]) {
      await expect(openWith(idb, { cryptoImpl })).rejects.toMatchObject({ code: 'crypto_unavailable' });
    }
    expect(idb.databases.size).toBe(0);
    expect(secureStorageSupport({ cryptoImpl: null, indexedDBImpl: idb }).mode).toBe('unavailable');
    expect(secureStorageSupport({ indexedDBImpl: null }).mode).toBe('session');
    expect(secureStorageSupport({ indexedDBImpl: idb }).mode).toBe('persistent');
  });

  it('refuses a missing or malformed owner', async () => {
    await expect(openSecureIntakeQueue({ ownerRef: '', backend: createMemoryBackend() })).rejects.toBeInstanceOf(SecureQueueError);
    await expect(openSecureIntakeQueue({ ownerRef: 'a b', backend: createMemoryBackend() })).rejects.toMatchObject({ code: 'bad_owner' });
  });

  it('keeps the same encrypted queue in memory when IndexedDB is missing', async () => {
    const q = await openSecureIntakeQueue({ ownerRef: OWNER, indexedDBImpl: null });
    expect(q.mode).toBe('session');
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    expect(q.unsentCount()).toBe(1);
  });
});

describe('encryption at rest', () => {
  it('stores only AES-GCM ciphertext, and the key cannot be exported', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    expect(q.mode).toBe('persistent');
    const intakeId = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), intakeId);
    const [item] = rows(idb, 'items');
    expect(item).toMatchObject({ id: intakeId, status: 'pending', sealed: { v: 1, alg: 'A256GCM' } });
    expect(Object.keys(item).sort()).toEqual(['attempts', 'createdAt', 'id', 'lastError', 'nextAttemptAt', 'sealed', 'status']);
    for (const store of ['items', 'meta', 'keys']) expect(holdsNoValues(rows(idb, store))).toBe(true);
    const [keyRow] = rows(idb, 'keys');
    expect(keyRow.key.extractable).toBe(false);
    expect(keyRow.key.algorithm.name).toBe('AES-GCM');
    expect(keyRow.key.usages.sort()).toEqual(['decrypt', 'encrypt']);
    await expect(globalThis.crypto.subtle.exportKey('raw', keyRow.key)).rejects.toThrow();
    await expect(globalThis.crypto.subtle.exportKey('jwk', keyRow.key)).rejects.toThrow();
  });

  it('uses a fresh IV for every payload', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const payload = buildVerifiedPayload();
    await q.enqueue(payload, newTestIntakeId());
    await q.enqueue(payload, newTestIntakeId());
    const [a, b] = rows(idb, 'items');
    expect(a.sealed.iv).not.toBe(b.sealed.iv);
    expect(a.sealed.ct).not.toBe(b.sealed.ct);
    expect(atob(a.sealed.iv).length).toBe(12);
  });

  it('binds each ciphertext to its item id', async () => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const sealed = await sealIntakeText(crypto, key, 'hci-one', 'secret text');
    expect(await unsealIntakeText(crypto, key, 'hci-one', sealed)).toBe('secret text');
    await expect(unsealIntakeText(crypto, key, 'hci-two', sealed)).rejects.toThrow();
    await expect(unsealIntakeText(crypto, key, 'hci-one', { ...sealed, v: 2 })).rejects.toMatchObject({ code: 'unseal_failed' });
    const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await expect(unsealIntakeText(crypto, other, 'hci-one', sealed)).rejects.toThrow();
  });

  it('a tampered ciphertext is never sent and goes to needs_attention', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const intakeId = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), intakeId);
    q.lock();
    const row = storedItems(idb).get(intakeId);
    const bytes = atob(row.sealed.ct);
    row.sealed.ct = btoa(String.fromCharCode(bytes.charCodeAt(0) ^ 1) + bytes.slice(1));
    const again = await openWith(idb);
    const sent = [];
    const res = await again.sync(async (payload) => { sent.push(payload); return { ok: true }; });
    expect(sent).toEqual([]);
    expect(res.failed).toEqual([intakeId]);
    expect(again.list()[0]).toMatchObject({ status: 'needs_attention', lastError: 'unseal_failed' });
  });

  it('ciphertexts swapped between items do not decrypt', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const a = newTestIntakeId();
    const b = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), a);
    await q.enqueue(buildVerifiedPayload({ values: { purpose: 'Other purpose' } }), b);
    q.lock();
    const items = storedItems(idb);
    const sa = items.get(a).sealed;
    items.get(a).sealed = items.get(b).sealed;
    items.get(b).sealed = sa;
    const again = await openWith(idb);
    let calls = 0;
    await again.sync(async () => { calls += 1; return { ok: true }; });
    expect(calls).toBe(0);
    expect(again.stats().needs_attention).toBe(2);
  });

  it('records sealed under a lost key are flagged for a person, not retried', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    q.lock();
    idb.databases.get(INTAKE_DB_NAME).stores.get('keys').clear();
    const again = await openWith(idb);
    await again.sync(async () => ({ ok: true }));
    expect(again.list()[0]).toMatchObject({ status: 'needs_attention', lastError: 'unseal_failed', attempts: 1 });
  });
});

describe('persistence and recovery', () => {
  it('survives closing the page and sends the decrypted record later', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const payload = buildVerifiedPayload();
    const intakeId = newTestIntakeId();
    await q.enqueue(payload, intakeId);
    q.lock();
    const again = await openWith(idb);
    expect(again.restoreReport).toEqual({ loaded: 1, rejected: 0 });
    const sent = [];
    await again.sync(async (body, id) => { sent.push([id, body]); return { ok: true }; });
    expect(sent).toEqual([[intakeId, payload]]);
    expect(rows(idb, 'items')[0]).toMatchObject({ status: 'synced', sealed: null });
  });

  it('a submission whose answer was lost is sent again and stored once', async () => {
    const store = createMemoryIntakeStore();
    const workflow = createHandwrittenIntakeWorkflow({ store, nowMs: () => FIXTURE_NOW });
    const actor = { ref: 'stf-server', role: 'counter_staff', officeId: 'delhi-south-collectorate' };
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const intakeId = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), intakeId);
    let dropAnswer = true;
    const send = async (record, id) => {
      const res = await workflow.submit(actor, { intakeId: id, record });
      if (dropAnswer) {
        dropAnswer = false;
        throw new Error('connection reset after the server saved the record');
      }
      return res;
    };
    const first = await q.sync(send);
    expect(first.failed).toEqual([intakeId]);
    expect(q.list()[0]).toMatchObject({ status: 'failed', lastError: 'send_threw' });
    q.lock();
    const again = await openWith(idb);
    const second = await again.sync(send, { ignoreBackoff: true });
    expect(second.synced).toEqual([intakeId]);
    expect((await store.listRecords()).length).toBe(1);
    expect((await store.listAudit()).map((e) => e.type)).toEqual(['intake_received', 'intake_duplicate']);
  });

  it('reports a failed disk write and writes the item on the next change', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    const intakeId = newTestIntakeId();
    idb.failNextWrite = true;
    const err = await q.enqueue(buildVerifiedPayload(), intakeId).catch((e) => e);
    expect(err).toMatchObject({ code: 'storage_failed', item: { id: intakeId } });
    expect(rows(idb, 'items')).toEqual([]);
    await q.sync(async () => ({ ok: false, error: 'network_error' }));
    expect(rows(idb, 'items').map((r) => r.id)).toEqual([intakeId]);
  });

  it('counts unreadable stored rows instead of loading them', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    q.lock();
    storedItems(idb).set('junk', { id: 'junk', status: 'sending', sealed: 'plain text' });
    const again = await openWith(idb);
    expect(again.restoreReport).toEqual({ loaded: 1, rejected: 1 });
  });

  it('runs one operation at a time', async () => {
    const q = await openSecureIntakeQueue({ ownerRef: OWNER, backend: createMemoryBackend() });
    const ids = [newTestIntakeId(), newTestIntakeId(), newTestIntakeId()];
    const payload = buildVerifiedPayload();
    await Promise.all([...ids.map((id) => q.enqueue(payload, id)), q.sync(async () => ({ ok: true }))]);
    expect(q.stats()).toMatchObject({ synced: 3, pending: 0 });
  });
});

describe('accounts, sign-out and deletion', () => {
  it('another account cannot open a device queue with unsent records', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    await q.saveProfile({ role: 'counter_staff', officeId: 'delhi-south-collectorate' });
    q.lock();
    const err = await openSecureIntakeQueue({ ownerRef: OTHER, indexedDBImpl: idb }).catch((e) => e);
    expect(err).toMatchObject({ code: 'owner_mismatch', unsent: 1 });
    // The owner can still open it.
    const back = await openWith(idb);
    expect(back.unsentCount()).toBe(1);
    expect(await back.getProfile()).toMatchObject({ role: 'counter_staff', officeId: 'delhi-south-collectorate' });
  });

  it('a queue with nothing unsent is reset for the next account, with a new key', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    await q.saveProfile({ role: 'supervisor', officeId: '*' });
    await q.sync(async () => ({ ok: true }));
    q.lock();
    const keyBefore = rows(idb, 'keys')[0].createdAt;
    const clk = clock(FIXTURE_NOW + 1000);
    const next = await openSecureIntakeQueue({ ownerRef: OTHER, indexedDBImpl: idb, now: clk.now });
    expect(next.list()).toEqual([]);
    expect(await next.getProfile()).toBeNull();
    expect(rows(idb, 'meta').find((r) => r.id === 'owner').ownerRef).toBe(OTHER);
    expect(rows(idb, 'keys')[0].createdAt).not.toBe(keyBefore);
  });

  it('lock drops the key from memory; later calls fail', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    q.lock();
    expect(q.isOpen()).toBe(false);
    await expect(q.enqueue(buildVerifiedPayload(), newTestIntakeId())).rejects.toMatchObject({ code: 'locked' });
    await expect(q.sync(async () => ({ ok: true }))).rejects.toMatchObject({ code: 'locked' });
  });

  it('destroy deletes the queue and the key from the device', async () => {
    const idb = createFakeIndexedDB();
    const q = await openWith(idb);
    await q.enqueue(buildVerifiedPayload(), newTestIntakeId());
    await q.destroy();
    expect(idb.databases.has(INTAKE_DB_NAME)).toBe(false);
    expect(q.isOpen()).toBe(false);
    const fresh = await openWith(idb);
    expect(fresh.list()).toEqual([]);
  });

  it('deleteIntakeDatabase removes a closed queue, and closes open connections first', async () => {
    const idb = createFakeIndexedDB();
    await openWith(idb);
    expect(await deleteIntakeDatabase(idb)).toBe(true);
    expect(idb.databases.size).toBe(0);
    expect(await deleteIntakeDatabase(null)).toBe(false);
  });

  it('only stores a valid profile', async () => {
    const q = await openSecureIntakeQueue({ ownerRef: OWNER, backend: createMemoryBackend() });
    await expect(q.saveProfile({ role: 'Counter Staff', officeId: 'x' })).rejects.toMatchObject({ code: 'bad_profile' });
    await expect(q.saveProfile({ role: 'counter_staff', officeId: '../x' })).rejects.toMatchObject({ code: 'bad_profile' });
    expect(await q.getProfile()).toBeNull();
  });

  it('localStaffRef is a stable pseudonym, not the account id', async () => {
    const a = await localStaffRef('user_2abcDEF');
    expect(a).toMatch(/^stf-[0-9a-f]{24}$/);
    expect(a).toBe(await localStaffRef('user_2abcDEF'));
    expect(a).not.toBe(await localStaffRef('user_2abcDEG'));
    expect(a).not.toContain('2abc');
    await expect(localStaffRef('x', null)).rejects.toMatchObject({ code: 'crypto_unavailable' });
  });
});

describe('retention on the device', () => {
  it('flags stale records, deletes them after the retention period, and purges synced metadata', async () => {
    const clk = clock();
    const idb = createFakeIndexedDB();
    const q = await openWith(idb, { now: clk.now });
    const stale = newTestIntakeId();
    const sent = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), stale);
    await q.enqueue(buildVerifiedPayload(), sent);
    await q.sync(async (_p, id) => (id === sent ? { ok: true } : { ok: false, error: 'network_error' }));
    expect(q.list().find((i) => i.id === stale).deleteAfter).toBe(FIXTURE_NOW + 30 * DAY);

    expect(q.list().find((i) => i.id === stale).stale).toBe(false);
    clk.tick(15 * DAY);
    expect(await q.enforceRetention()).toEqual({ movedToAttention: 1, purgedSynced: 1, expired: 0 });
    expect(q.list().map((i) => [i.id, i.status, i.stale])).toEqual([[stale, 'needs_attention', true]]);

    clk.tick(16 * DAY);
    q.lock();
    // Retention also runs when the queue is opened.
    const later = await openWith(idb, { now: clk.now });
    expect(later.list()).toEqual([]);
    expect(rows(idb, 'items')).toEqual([]);
  });

  it('never deletes before the stale limit has flagged an item', async () => {
    const q = await openSecureIntakeQueue({ ownerRef: OWNER, backend: createMemoryBackend(), retentionMs: DAY });
    expect(q.retentionMs).toBe(14 * DAY);
  });

  it('a person can retry or delete an item that needs attention, not a pending one', async () => {
    const q = await openSecureIntakeQueue({ ownerRef: OWNER, backend: createMemoryBackend() });
    const id = newTestIntakeId();
    await q.enqueue(buildVerifiedPayload(), id);
    await expect(q.discard(id)).rejects.toMatchObject({ code: 'bad_state' });
    await q.sync(async () => ({ ok: false, error: 'not_verified', permanent: true }));
    expect(q.list()[0].status).toBe('needs_attention');
    await q.retry(id);
    expect(q.list()[0]).toMatchObject({ status: 'pending', attempts: 0 });
    await q.sync(async () => ({ ok: false, error: 'not_verified', permanent: true }));
    await q.discard(id);
    expect(q.list()).toEqual([]);
  });
});
