import { describe, it, expect } from 'vitest';
import {
  CHANNELS,
  EVIDENCE_CATEGORIES,
  MAX_ITEMS,
  ORGANIZER_KEY,
  buildManifest,
  deleteAll,
  groupByCategory,
  loadItems,
  makeItem,
  saveItems,
} from './complaintEvidenceOrganizerService.js';

const memory = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
};

const base = { title: 'Receipt', category: EVIDENCE_CATEGORIES[1], channel: CHANNELS[0], note: 'my phone note' };

describe('complaintEvidenceOrganizerService', () => {
  it('validates title, category, channel and dates', () => {
    expect(makeItem({ ...base, title: ' ' }).ok).toBe(false);
    expect(makeItem({ ...base, category: 'x' }).ok).toBe(false);
    expect(makeItem({ ...base, channel: 'x' }).ok).toBe(false);
    expect(makeItem({ ...base, submittedOn: '2026-02-30' }).ok).toBe(false);
    expect(makeItem({ ...base, submittedOn: '2026-03-02' }, '2026-03-01').ok).toBe(false);
    expect(makeItem({ ...base, submittedOn: '2026-03-01' }, '2026-03-01').ok).toBe(true);
  });

  it('keeps only the name and size of a file', () => {
    const result = makeItem({ ...base, type: 'file', fileName: 'a.pdf', sizeBytes: 10, content: 'secret' });
    expect(result.item).toMatchObject({ fileName: 'a.pdf', sizeBytes: 10 });
    expect(result.item).not.toHaveProperty('content');
    expect(makeItem({ ...base, type: 'file' }).ok).toBe(false);
  });

  it('leaves notes out of the manifest unless asked', () => {
    const items = [makeItem(base).item];
    expect(JSON.stringify(buildManifest(items))).not.toContain('my phone note');
    expect(buildManifest(items, { includeNotes: true }).items[0].note).toBe('my phone note');
    expect(buildManifest([]).totals).toEqual({ items: 0, files: 0, submitted: 0 });
  });

  it('saves, groups, reloads and deletes', () => {
    const storage = memory();
    const items = [makeItem(base).item];
    expect(saveItems(items, storage).ok).toBe(true);
    expect(loadItems(storage).items).toHaveLength(1);
    expect(groupByCategory(items)).toHaveLength(1);
    expect(deleteAll(storage).ok).toBe(true);
    expect(storage.data[ORGANIZER_KEY]).toBeUndefined();
  });

  it('does not overwrite unreadable data and enforces the limit', () => {
    const broken = memory({ [ORGANIZER_KEY]: '{oops' });
    expect(saveItems([], broken).ok).toBe(false);
    expect(broken.data[ORGANIZER_KEY]).toBe('{oops');
    expect(saveItems(Array(MAX_ITEMS + 1).fill(makeItem(base).item), memory()).ok).toBe(false);
    expect(loadItems(null).ok).toBe(false);
  });
});
