import { describe, it, expect } from 'vitest';
import {
  GUIDED_STORAGE_KEY,
  MAX_SERVICES,
  addOwnItem,
  buildGuidedChecklist,
  checklistProgress,
  checklistServices,
  loadDraft,
  saveDraft,
} from './guidedChecklistService.js';

const memory = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};
const blank = { serviceIds: [], done: [], ownItems: [] };

describe('guidedChecklistService', () => {
  const ids = checklistServices().map((service) => service.id);

  it('groups steps by service and lists each document once', () => {
    const list = buildGuidedChecklist([ids[0], ids[1], ids[0]]);
    expect(list.stepGroups.map((group) => group.serviceId)).toEqual([ids[0], ids[1]]);
    const labels = list.documents.map((item) => item.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
    expect(list.documents.every((item) => item.neededFor.length > 0)).toBe(true);
  });

  it('ignores unknown services and caps the selection', () => {
    expect(buildGuidedChecklist(['nope']).documents).toEqual([]);
    expect(buildGuidedChecklist(ids).stepGroups.length).toBeLessThanOrEqual(MAX_SERVICES);
  });

  it('validates own items', () => {
    const first = addOwnItem(blank, '  Carry   a pen ');
    expect(first.draft.ownItems).toEqual(['Carry a pen']);
    expect(addOwnItem(first.draft, 'carry a pen').ok).toBe(false);
    expect(addOwnItem(blank, '   ').ok).toBe(false);
    expect(addOwnItem(blank, 'x'.repeat(121)).ok).toBe(false);
    expect(addOwnItem(blank, 'ID 1234 5678 9012').ok).toBe(false);
  });

  it('counts progress against current items', () => {
    const list = buildGuidedChecklist([ids[0]], ['Pen']);
    const { total } = checklistProgress(list);
    expect(total).toBeGreaterThan(1);
    expect(checklistProgress(list, ['own:pen', 'gone'])).toEqual({ total, done: 1 });
  });

  it('saves, reloads and reports unreadable data', () => {
    const storage = memory();
    saveDraft({ serviceIds: [ids[0]], done: ['own:pen'], ownItems: ['Pen'] }, storage);
    expect(loadDraft(storage).draft.ownItems).toEqual(['Pen']);
    expect(loadDraft(memory({ [GUIDED_STORAGE_KEY]: '{bad' })).ok).toBe(false);
    expect(loadDraft(null).ok).toBe(false);
    expect(saveDraft(blank, null).ok).toBe(false);
  });
});
