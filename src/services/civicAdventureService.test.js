import { describe, it, expect } from 'vitest';
import {
  STORAGE_KEY,
  clearProgress,
  findAdventure,
  finish,
  isUnlocked,
  loadAdventures,
  loadProgress,
  lockedReason,
  saveProgress,
  validateAdventure,
} from './civicAdventureService.js';

const adventures = loadAdventures();
const adv = findAdventure('life-events', adventures);
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };

describe('published adventure maps', () => {
  for (const a of adventures) {
    it(`${a.slug} passes validation`, () => {
      expect(validateAdventure(a)).toEqual([]);
    });
  }
  it('includes the life events map', () => {
    expect(adv.chapters.map((c) => c.id)).toEqual(['birth', 'school', 'home', 'work', 'retire']);
  });
});

describe('validateAdventure', () => {
  it('rejects a card with no source, a missing prerequisite, a loop and a reward mechanic', () => {
    const a = structuredClone(adv);
    delete a.chapters[1].cards[0].source;
    a.chapters[2].requires = ['ghost'];
    a.chapters[0].requires = ['retire'];
    a.summary = 'Win a prize!';
    const text = validateAdventure(a).join(' | ');
    expect(text).toContain('needs a source');
    expect(text).toContain('does not exist');
    expect(text).toContain('prerequisite loop');
    expect(text).toContain('no paid or random reward');
  });

  it('rejects non-official sources and a map with no starting chapter', () => {
    const a = structuredClone(adv);
    a.sources[0].url = 'https://example.com/';
    a.chapters.forEach((c) => { if (!c.requires.length) c.requires = ['work']; });
    const text = validateAdventure(a).join(' | ');
    expect(text).toContain('gov.in or nic.in');
    expect(text).toContain('no prerequisite to start from');
  });
});

describe('unlocking', () => {
  it('starts with only the first chapter open and explains why the others are locked', () => {
    expect(adv.chapters.filter((c) => isUnlocked(c, [])).map((c) => c.id)).toEqual(['birth']);
    expect(lockedReason(adv, adv.chapters[3], [])).toBe('Finish First day of school and Moving to a new home first.');
  });

  it('needs every prerequisite, not just one', () => {
    const work = adv.chapters.find((c) => c.id === 'work');
    expect(isUnlocked(work, ['birth', 'school'])).toBe(false);
    expect(isUnlocked(work, ['birth', 'school', 'home'])).toBe(true);
  });

  it('only finishes a chapter that is unlocked, and never twice', () => {
    expect(finish(adv, [], 'work')).toEqual([]);
    expect(finish(adv, [], 'birth')).toEqual(['birth']);
    expect(finish(adv, ['birth'], 'birth')).toEqual(['birth']);
    expect(finish(adv, ['birth'], 'nope')).toEqual(['birth']);
  });
});

describe('progress storage', () => {
  it('stores only chapter ids and restores them', () => {
    const s = mem();
    expect(saveProgress(adv, s, ['birth', 'school'])).toBe(true);
    expect(s.m.get(`${STORAGE_KEY}:life-events`)).toBe('["birth","school"]');
    expect(loadProgress(adv, s)).toEqual(['birth', 'school']);
    clearProgress(adv, s);
    expect(loadProgress(adv, s)).toEqual([]);
  });

  it('ignores corrupt data, unknown ids and chapters whose prerequisites are missing', () => {
    const s = mem();
    s.setItem(`${STORAGE_KEY}:life-events`, 'not json');
    expect(loadProgress(adv, s)).toEqual([]);
    s.setItem(`${STORAGE_KEY}:life-events`, '{"a":1}');
    expect(loadProgress(adv, s)).toEqual([]);
    s.setItem(`${STORAGE_KEY}:life-events`, '["retire","ghost","birth"]');
    expect(loadProgress(adv, s)).toEqual(['birth']);
  });

  it('copes with storage that throws', () => {
    const blocked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
    expect(loadProgress(adv, blocked)).toEqual([]);
    expect(saveProgress(adv, blocked, ['birth'])).toBe(false);
    expect(() => clearProgress(adv, blocked)).not.toThrow();
  });
});
