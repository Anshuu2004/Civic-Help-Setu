import { describe, expect, it } from 'vitest';
import { CounterIntakeError, createCounterRecord, createOfflineQueue } from './handwrittenCounterIntakeService';

// Tests for the optional queue additions used by the encrypted device queue (#2756):
// item id passed to seal/unseal, async sealing, snapshot/restore, remove, ignoreBackoff
// and permanent failures. The original behaviour is covered by
// handwrittenCounterIntakeService.test.js, which is unchanged. All data is synthetic.
const NOW = Date.parse('2026-12-09T10:00:00Z');
const schema = { id: 'demo-counter-form', version: 1, fields: [{ key: 'fullName', label: 'Full name', type: 'text' }, { key: 'village', label: 'Village', type: 'text' }] };
const staff = { id: 'staff-1', role: 'counter_staff' };

function completed(name = 'Demo Person') {
  const rec = createCounterRecord(schema, null, { now: () => NOW });
  rec.edit(staff, 'fullName', name);
  rec.edit(staff, 'village', 'Demo Nagar');
  rec.verify(staff, 'fullName');
  rec.verify(staff, 'village');
  return rec.complete(staff);
}

// A reversible stand-in for encryption that records the id it was given.
function sealers() {
  const calls = { seal: [], unseal: [] };
  return {
    calls,
    seal: (text, id) => {
      calls.seal.push(id);
      return `S:${id}:${encodeURIComponent(text)}`;
    },
    unseal: (sealed, id) => {
      calls.unseal.push(id);
      const [, boundId, body] = sealed.split(':');
      if (boundId !== id) throw new Error('wrong item');
      return decodeURIComponent(body);
    },
  };
}

function setup(extra = {}) {
  let t = NOW;
  const s = sealers();
  const q = createOfflineQueue({ seal: s.seal, unseal: s.unseal, now: () => t, ...extra });
  return { q, s, tick: (ms) => { t += ms; } };
}

describe('offline queue additions (#2756)', () => {
  it('passes the item id to seal and unseal', async () => {
    const { q, s } = setup();
    q.enqueue(completed(), 'hci-a');
    await q.sync(async () => ({ ok: true }));
    expect(s.calls.seal).toEqual(['hci-a']);
    expect(s.calls.unseal).toEqual(['hci-a']);
  });

  it('accepts an unseal that returns a promise', async () => {
    const q = createOfflineQueue({ seal: (x) => `P:${x}`, unseal: async (x) => x.slice(2), now: () => NOW });
    q.enqueue(completed(), 'k1');
    const seen = [];
    const res = await q.sync(async (payload) => { seen.push(payload.values.fullName); return { ok: true }; });
    expect(res.synced).toEqual(['k1']);
    expect(seen).toEqual(['Demo Person']);
  });

  it('enqueue refuses an asynchronous seal instead of storing a promise', () => {
    const q = createOfflineQueue({ seal: async (x) => x, unseal: async (x) => x });
    expect(() => q.enqueue(completed(), 'k1')).toThrow(CounterIntakeError);
    expect(q.list()).toEqual([]);
  });

  it('enqueueAsync seals with a promise, keeps the same checks and is idempotent', async () => {
    let resolveSeal;
    const q = createOfflineQueue({
      seal: (text, id) => new Promise((resolve) => { resolveSeal = () => resolve(`A:${id}:${text.length}`); }),
      unseal: async () => '{}',
      now: () => NOW,
    });
    await expect(q.enqueueAsync({ values: {} }, 'k1')).rejects.toThrow(/completed/);
    await expect(q.enqueueAsync(completed(), 'bad key!')).rejects.toThrow(/idempotency/);
    const first = q.enqueueAsync(completed(), 'k1');
    const firstResolve = resolveSeal;
    const second = q.enqueueAsync(completed('Other'), 'k1');
    resolveSeal();
    firstResolve();
    const [a, b] = await Promise.all([first, second]);
    expect(a.id).toBe('k1');
    expect(b.id).toBe('k1');
    expect(q.list()).toHaveLength(1);
    expect(q.snapshot()[0].sealed).toMatch(/^A:k1:/);
  });

  it('enqueueAsync refuses an empty seal result and a full queue', async () => {
    const empty = createOfflineQueue({ seal: async () => null, unseal: async () => '{}' });
    await expect(empty.enqueueAsync(completed(), 'k1')).rejects.toMatchObject({ code: 'no_seal' });
    const small = createOfflineQueue({ seal: async (x) => x, unseal: async (x) => x, config: { maxQueue: 1 } });
    await small.enqueueAsync(completed(), 'k1');
    await expect(small.enqueueAsync(completed(), 'k2')).rejects.toMatchObject({ code: 'queue_full' });
  });

  it('snapshot holds only sealed payloads, and restore brings the queue back', async () => {
    const { q, s, tick } = setup();
    q.enqueue(completed(), 'k1');
    tick(5);
    q.enqueue(completed('Second Person'), 'k2');
    await q.sync(async (_p, id) => ({ ok: id === 'k1' }));
    const snap = q.snapshot();
    expect(snap.map((i) => [i.id, i.status])).toEqual([['k1', 'synced'], ['k2', 'failed']]);
    expect(snap[0].sealed).toBeNull();
    expect(JSON.stringify(snap)).not.toContain('Second Person');

    const again = createOfflineQueue({ seal: s.seal, unseal: s.unseal, now: () => NOW + 10 ** 6, restore: snap });
    expect(again.restored()).toEqual({ loaded: 2, rejected: 0 });
    expect(again.list()).toEqual(q.list());
    const sent = [];
    await again.sync(async (payload, id) => { sent.push([id, payload.values.fullName]); return { ok: true }; });
    expect(sent).toEqual([['k2', 'Second Person']]);
  });

  it('restore skips malformed entries and counts them', () => {
    const good = { id: 'k1', status: 'pending', attempts: 0, createdAt: NOW, nextAttemptAt: NOW, lastError: null, sealed: 'x' };
    const bad = [
      null,
      'text',
      { ...good, id: 'bad id!' },
      { ...good, id: 'k2', status: 'sending' },
      { ...good, id: 'k3', attempts: -1 },
      { ...good, id: 'k4', createdAt: 'yesterday' },
      { ...good, id: 'k5', sealed: null },
      { ...good, id: 'k6', status: 'synced', sealed: 'still here' },
      { ...good, id: 'k7', lastError: 42 },
      { ...good },
    ];
    const q = createOfflineQueue({ seal: (x) => x, unseal: (x) => x, restore: [good, ...bad] });
    expect(q.restored()).toEqual({ loaded: 1, rejected: bad.length });
    expect(q.list().map((i) => i.id)).toEqual(['k1']);
    expect(createOfflineQueue({ seal: (x) => x, unseal: (x) => x, restore: 'nope' }).restored()).toEqual({ loaded: 0, rejected: 0 });
  });

  it('restore respects the queue size limit', () => {
    const rows = ['k1', 'k2', 'k3'].map((id) => ({ id, status: 'pending', attempts: 0, createdAt: NOW, nextAttemptAt: NOW, lastError: null, sealed: 'x' }));
    const q = createOfflineQueue({ seal: (x) => x, unseal: (x) => x, restore: rows, config: { maxQueue: 2 } });
    expect(q.restored()).toEqual({ loaded: 2, rejected: 1 });
  });

  it('remove only deletes synced or needs_attention items', async () => {
    const { q } = setup({ config: { maxAttempts: 1 } });
    q.enqueue(completed(), 'k1');
    q.enqueue(completed(), 'k2');
    expect(() => q.remove('k1')).toThrow(/synced or needs_attention/);
    expect(() => q.remove('missing')).toThrow(CounterIntakeError);
    await q.sync(async (_p, id) => ({ ok: id === 'k1', error: 'down' }));
    expect(q.stats()).toMatchObject({ synced: 1, needs_attention: 1 });
    expect(q.remove('k1').id).toBe('k1');
    expect(q.remove('k2').status).toBe('needs_attention');
    expect(q.list()).toEqual([]);
  });

  it('ignoreBackoff sends items that are still waiting for their next attempt', async () => {
    const { q } = setup({ config: { baseBackoffMs: 60000 } });
    q.enqueue(completed(), 'k1');
    await q.sync(async () => ({ ok: false, error: 'offline' }));
    expect((await q.sync(async () => ({ ok: true }))).synced).toEqual([]);
    expect((await q.sync(async () => ({ ok: true }), { ignoreBackoff: true })).synced).toEqual(['k1']);
  });

  it('a permanent failure goes straight to needs_attention', async () => {
    const { q } = setup();
    q.enqueue(completed(), 'k1');
    q.enqueue(completed(), 'k2');
    await q.sync(async (_p, id) => (id === 'k1' ? { ok: false, error: 'not_verified', permanent: true } : { ok: false, error: 'network_error' }));
    const byId = Object.fromEntries(q.list().map((i) => [i.id, i]));
    expect(byId.k1).toMatchObject({ status: 'needs_attention', attempts: 1, lastError: 'not_verified' });
    expect(byId.k2).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('skips an item another sync settled while an earlier send was in flight', async () => {
    const { q } = setup();
    q.enqueue(completed(), 'k1');
    q.enqueue(completed(), 'k2');
    const sent = [];
    let release;
    const slow = q.sync(async (_p, id) => {
      sent.push(`slow:${id}`);
      if (id === 'k1') await new Promise((resolve) => { release = resolve; });
      return { ok: true };
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await q.sync(async (_p, id) => { sent.push(`fast:${id}`); return { ok: true }; });
    release();
    await slow;
    expect(sent.filter((s) => s.endsWith('k2'))).toEqual(['fast:k2']);
    expect(q.stats().synced).toBe(2);
  });
});
