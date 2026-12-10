import { describe, it, expect } from 'vitest';
import {
  displayOrder,
  findPack,
  latestVerified,
  loadPacks,
  moveStep,
  scoreRound,
  seededShuffle,
  startingOrder,
  summarise,
  validatePack,
} from './civicLearningGameService.js';

const packs = loadPacks();

const sample = () => ({
  slug: 'sample-game',
  issue: 1,
  title: 'Sample',
  summary: 'A sample.',
  jurisdiction: 'India. Rules differ by State.',
  fictional: 'Invented people.',
  sources: [{ label: 'Official', url: 'https://eci.gov.in/', checkedOn: '2026-12-10' }],
  rounds: [
    { type: 'choose', prompt: 'Pick', options: [{ id: 'a', text: 'A', explain: 'a' }, { id: 'b', text: 'B', explain: 'b' }], answer: 'a', why: 'w' },
    { type: 'match', prompt: 'Sort', bins: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], items: [{ id: '1', text: 'one', bin: 'x', explain: 'e' }, { id: '2', text: 'two', bin: 'y', explain: 'e' }, { id: '3', text: 'three', bin: 'x', explain: 'e' }], why: 'w' },
    { type: 'order', prompt: 'Order', steps: [{ id: 's1', text: 'first' }, { id: 's2', text: 'second' }, { id: 's3', text: 'third' }], orderNote: 'Differs by State.', why: 'w' },
    { type: 'choose', prompt: 'Pick', options: [{ id: 'a', text: 'A', explain: 'a' }, { id: 'b', text: 'B', explain: 'b' }], answer: 'b', why: 'w' },
    { type: 'choose', prompt: 'Pick', options: [{ id: 'a', text: 'A', explain: 'a' }, { id: 'b', text: 'B', explain: 'b' }], answer: 'a', why: 'w' },
  ],
});

describe('every published game pack', () => {
  it('finds at least the Document Detective pack', () => {
    expect(findPack('document-detective', packs)).not.toBeNull();
  });

  it('has unique slugs and unique issue numbers', () => {
    expect(new Set(packs.map((p) => p.slug)).size).toBe(packs.length);
    expect(new Set(packs.map((p) => p.issue)).size).toBe(packs.length);
  });

  for (const pack of packs) {
    describe(pack.slug, () => {
      it('passes validation', () => {
        expect(validatePack(pack)).toEqual([]);
      });

      it('shows jurisdiction and a last-verified date', () => {
        expect(pack.jurisdiction.length).toBeGreaterThan(10);
        expect(latestVerified(pack)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      it('never asks the player to type anything', () => {
        expect(JSON.stringify(pack)).not.toMatch(/\b(enter|type|write) your\b/i);
      });
    });
  }
});

describe('validatePack', () => {
  it('accepts a well formed pack', () => {
    expect(validatePack(sample())).toEqual([]);
  });

  it('rejects a pack that claims one document is accepted everywhere', () => {
    const p = sample();
    p.rounds[0].options[0].explain = 'This card is universally accepted.';
    expect(validatePack(p).join(' ')).toContain('over-claim');
  });

  it('rejects non-government or non-https sources and bad dates', () => {
    const p = sample();
    p.sources = [
      { label: 'Blog', url: 'https://example.com/', checkedOn: '2026-12-10' },
      { label: 'Plain', url: 'http://eci.gov.in/', checkedOn: '2026-12-10' },
      { label: 'Undated', url: 'https://eci.gov.in/', checkedOn: 'yesterday' },
    ];
    expect(validatePack(p)).toHaveLength(3);
  });

  it('rejects angle brackets so a pack cannot carry markup', () => {
    const p = sample();
    p.rounds[0].prompt = 'Pick <b>one</b>';
    expect(validatePack(p).join(' ')).toContain('prompt');
  });

  it('rejects too few rounds, a bad answer id, an empty category and a missing order note', () => {
    const p = sample();
    p.rounds = p.rounds.slice(0, 3);
    p.rounds[0].answer = 'zzz';
    p.rounds[1].bins.push({ id: 'z', label: 'Z' });
    delete p.rounds[2].orderNote;
    const text = validatePack(p).join(' | ');
    expect(text).toContain('at least 5 rounds');
    expect(text).toContain('answer must be');
    expect(text).toContain('category "z"');
    expect(text).toContain('orderNote');
  });

  it('requires a match or order round', () => {
    const p = sample();
    p.rounds = p.rounds.filter((r) => r.type === 'choose');
    while (p.rounds.length < 5) p.rounds.push(p.rounds[0]);
    expect(validatePack(p).join(' ')).toContain('more than a quiz');
  });

  it('handles a missing pack', () => {
    expect(validatePack(null)).toEqual(['pack is missing']);
  });
});

describe('shuffling', () => {
  it('is repeatable for the same seed and never returns the answer order', () => {
    const list = ['a', 'b', 'c', 'd', 'e'];
    expect(seededShuffle(list, 4)).toEqual(seededShuffle(list, 4));
    for (let seed = 0; seed < 40; seed += 1) {
      expect(displayOrder(list, seed)).not.toEqual(list);
      expect([...displayOrder(list, seed)].sort()).toEqual(list);
    }
  });

  it('leaves a one-item list alone', () => {
    expect(displayOrder(['a'], 3)).toEqual(['a']);
  });
});

describe('scoring', () => {
  const p = sample();

  it('scores a choose round, and returns null when nothing is picked', () => {
    expect(scoreRound(p.rounds[0], null)).toBeNull();
    expect(scoreRound(p.rounds[0], 'a')).toMatchObject({ correct: true, score: 1, total: 1 });
    expect(scoreRound(p.rounds[0], 'b')).toMatchObject({ correct: false, score: 0 });
  });

  it('scores a match round per item and names the right category for wrong ones', () => {
    expect(scoreRound(p.rounds[1], { 1: 'x' })).toBeNull();
    const r = scoreRound(p.rounds[1], { 1: 'x', 2: 'x', 3: 'x' });
    expect(r).toMatchObject({ correct: false, score: 2, total: 3 });
    expect(r.lines.join(' ')).toContain('two: goes under "Y"');
  });

  it('scores an order round by position and adds the order note', () => {
    expect(scoreRound(p.rounds[2], ['s1'])).toBeNull();
    const r = scoreRound(p.rounds[2], ['s1', 's3', 's2']);
    expect(r).toMatchObject({ correct: false, score: 1, total: 3 });
    expect(r.lines.join(' ')).toContain('Differs by State.');
    expect(scoreRound(p.rounds[2], ['s1', 's2', 's3']).correct).toBe(true);
  });

  it('adds up a whole game and reports whether it is complete', () => {
    const s = summarise(p, { 0: 'a', 1: { 1: 'x', 2: 'y', 3: 'x' }, 2: ['s1', 's2', 's3'], 3: 'a' });
    expect(s).toMatchObject({ score: 1 + 3 + 3 + 0, total: 1 + 3 + 3 + 1 + 1, answered: 4, roundsRight: 3, complete: false });
  });
});

describe('order helpers', () => {
  it('starts an order round shuffled and moves steps without leaving the list', () => {
    const round = sample().rounds[2];
    expect(startingOrder(round, 2)).not.toEqual(['s1', 's2', 's3']);
    expect(moveStep(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveStep(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveStep(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});
