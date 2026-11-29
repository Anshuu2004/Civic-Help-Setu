import { describe, it, expect } from 'vitest';
import {
  PREP_STORAGE_KEY,
  buildPrepPlan,
  loadPrep,
  prepProgress,
  prepServices,
  savePrep,
} from './appointmentPrepChecklistService.js';

const memory = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

describe('appointmentPrepChecklistService', () => {
  const [service] = prepServices();

  it('lists one original per published document', () => {
    const plan = buildPrepPlan(service.id);
    const originals = plan.items.filter((item) => item.type === 'ORIGINAL');
    expect(originals).toHaveLength(service.documents.length);
    expect(originals[0].label).toContain(service.documents[0]);
  });

  it('follows the chosen copy and photo counts', () => {
    const none = buildPrepPlan(service.id, { copies: 0, photos: 0 });
    expect(none.items.some((item) => item.type === 'PHOTOCOPY' || item.type === 'PHOTOGRAPH')).toBe(false);
    const some = buildPrepPlan(service.id, { copies: 3, photos: 2 });
    expect(some.items.find((item) => item.type === 'PHOTOCOPY').label).toContain('(3)');
    expect(some.items.some((item) => item.type === 'PHOTOGRAPH')).toBe(true);
  });

  it('rejects unknown services and out of range counts', () => {
    expect(buildPrepPlan('no-such-service')).toBeNull();
    expect(buildPrepPlan(service.id, { copies: -1, photos: 99 })).toMatchObject({ copies: 1, photos: 0 });
    expect(savePrep('no-such-service', { packed: [] }, memory()).ok).toBe(false);
  });

  it('saves and reloads ticks', () => {
    const storage = memory();
    expect(savePrep(service.id, { packed: ['chk_orig_1'], copies: 2, photos: 1 }, storage).ok).toBe(true);
    expect(loadPrep(service.id, storage)).toMatchObject({ ok: true, packed: ['chk_orig_1'], copies: 2, photos: 1 });
  });

  it('keeps unreadable data and reports the failure', () => {
    const storage = memory({ [PREP_STORAGE_KEY]: '{broken' });
    expect(loadPrep(service.id, storage).ok).toBe(false);
    expect(savePrep(service.id, { packed: [] }, storage).ok).toBe(false);
    expect(storage.data[PREP_STORAGE_KEY]).toBe('{broken');
    expect(loadPrep(service.id, null).ok).toBe(false);
  });

  it('counts progress against the current list only', () => {
    const plan = buildPrepPlan(service.id);
    expect(prepProgress(plan, ['gone'])).toMatchObject({ done: 0, ready: false });
    expect(prepProgress(plan, plan.items.map((item) => item.id)).ready).toBe(true);
    expect(prepProgress(null)).toEqual({ done: 0, total: 0, ready: false });
  });
});
