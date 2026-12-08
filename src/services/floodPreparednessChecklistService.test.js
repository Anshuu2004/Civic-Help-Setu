import { describe, it, expect } from 'vitest';
import {
  FLOOD_ITEMS,
  STORAGE_KEY,
  loadTicks,
  reviewItems,
  saveTicks,
} from './floodPreparednessChecklistService.js';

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

const [first] = FLOOD_ITEMS;

describe('floodPreparednessChecklistService', () => {
  it('ships sourced, current, non-conflicting items', () => {
    expect(reviewItems(FLOOD_ITEMS, '2026-11-30')).toEqual([]);
  });

  it('flags stale items only after the limit', () => {
    expect(reviewItems([first], '2027-05-29')).toEqual([]);
    expect(reviewItems([first], '2027-05-30')).toEqual([{ id: first.id, type: 'stale' }]);
  });

  it('flags missing, invalid and conflicting data', () => {
    expect(reviewItems([{ ...first, source: undefined }])[0].type).toBe('missing-source');
    expect(reviewItems([{ ...first, source: { url: 'http://x', checkedOn: '2026-11-30' } }])[0].type).toBe(
      'missing-source'
    );
    expect(reviewItems([{ ...first, text: '  ' }])[0].type).toBe('invalid');
    expect(reviewItems([first, { ...first, text: 'Different' }], '2026-11-30')).toEqual([
      { id: first.id, type: 'conflict' },
    ]);
  });

  it('saves only known ids and reports unreadable data', () => {
    const storage = memory();
    saveTicks([first.id, 'unknown'], storage);
    expect(loadTicks(storage).ticks).toEqual([first.id]);
    expect(loadTicks(memory({ [STORAGE_KEY]: '{' })).ok).toBe(false);
    expect(loadTicks(null).ok).toBe(false);
    expect(saveTicks([], null).ok).toBe(false);
  });
});
