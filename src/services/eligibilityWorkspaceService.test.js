import { describe, it, expect } from 'vitest';
import {
  ELIGIBILITY_STORAGE_KEY,
  MAX_COMPARED,
  answerKey,
  buildWorkspace,
  comparableServices,
  loadWorkspace,
  saveWorkspace,
} from './eligibilityWorkspaceService.js';

const memory = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

describe('eligibilityWorkspaceService', () => {
  const all = comparableServices();
  const ids = all.map((service) => service.id);

  it('needs two services before comparing and caps the selection', () => {
    expect(buildWorkspace([ids[0]]).comparison).toBeNull();
    expect(buildWorkspace([ids[0], ids[0]]).comparison).toBeNull();
    expect(buildWorkspace([ids[0], ids[1]]).comparison.services).toHaveLength(2);
    expect(buildWorkspace(ids).services).toHaveLength(MAX_COMPARED);
  });

  it('keeps every criterion visible', () => {
    const view = buildWorkspace(ids.slice(0, 3));
    for (const service of view.services) {
      const inTable = view.comparison.dimensions.flatMap(
        (dimension) => dimension.serviceEntries.find((entry) => entry.serviceId === service.id).rules,
      );
      expect(inTable.length + service.uncategorised.length).toBe(service.criteria.length);
    }
  });

  it('tallies only the visitor answers and defaults to not sure', () => {
    const [first] = all;
    const [criterion] = buildWorkspace([first.id]).services[0].criteria;
    const { tally, criteria } = buildWorkspace([first.id], { [answerKey(first.id, criterion)]: 'meets' }).services[0];
    expect(tally).toEqual({ meets: 1, not: 0, unsure: criteria.length - 1 });
  });

  it('saves, reloads and rejects bad data', () => {
    const storage = memory();
    saveWorkspace({ serviceIds: [ids[0]], answers: { a: 'meets', b: 'maybe' } }, storage);
    expect(loadWorkspace(storage).draft.answers).toEqual({ a: 'meets' });
    expect(loadWorkspace(memory({ [ELIGIBILITY_STORAGE_KEY]: '{bad' })).ok).toBe(false);
    expect(loadWorkspace(null).ok).toBe(false);
    expect(saveWorkspace({ serviceIds: [], answers: {} }, null).ok).toBe(false);
  });
});
