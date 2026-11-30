import { describe, it, expect, afterEach } from 'vitest';
import {
  LIMIT,
  REVIEW_KEY,
  analyse,
  changedFigures,
  decide,
  loadReviews,
  saveReviews,
  submitReview,
} from './plainLanguageReviewService.js';
import { setCurrentActor } from './accessControl';

const entry = {
  original: 'The applicant shall furnish the form within 15 days.',
  revision: 'Give us the form within 15 days.',
  sourceUrl: 'https://example.gov.in/rule',
};
const author = { id: 'asha', role: 'citizen' };
const reviewer = { id: 'ravi', role: 'admin' };
const approve = { approve: true, meaning: true, source: true };
const submitted = (value = entry) => {
  setCurrentActor(author);
  return submitReview({ reviews: [] }, value).state;
};

describe('plainLanguageReviewService', () => {
  afterEach(() => setCurrentActor(null));

  it('gives a reason for each signal', () => {
    const signals = analyse(`The fee is paid to the DM. ${'word '.repeat(21)}. Please furnish it.`);
    expect(signals.map((s) => s.kind).sort()).toEqual([
      'formal word',
      'long sentence',
      'possible passive voice',
      'unexplained short form',
    ]);
    expect(signals.every((s) => s.why)).toBe(true);
    expect(analyse('District Magistrate (DM) signs. DM keeps a copy.')).toEqual([]);
    expect(analyse('')).toEqual([]);
    expect(analyse('word '.repeat(20))).toEqual([]);
    expect(analyse('constructor toString')).toEqual([]);
  });

  it('finds changed numbers and dates', () => {
    expect(changedFigures('Pay 500 by 31/12/2026.', 'Pay 50 by 31/12/2026.')).toEqual({
      removed: ['500'],
      added: ['50'],
    });
  });

  it('keeps the original and starts every revision unapproved', () => {
    const [review] = submitted().reviews;
    expect(review).toMatchObject({ original: entry.original, status: 'needs review' });
  });

  it('rejects incomplete, oversized and signed-out submissions', () => {
    const empty = { reviews: [] };
    expect(submitReview(empty, entry).ok).toBe(false);
    setCurrentActor(author);
    expect(submitReview(empty, { ...entry, revision: ' ' }).ok).toBe(false);
    expect(submitReview(empty, { ...entry, revision: entry.original }).ok).toBe(false);
    expect(submitReview(empty, { ...entry, sourceUrl: 'javascript:alert(1)' }).ok).toBe(false);
    expect(submitReview(empty, { ...entry, original: 'a'.repeat(LIMIT + 1) }).ok).toBe(false);
  });

  it('needs a different, authorised reviewer and both confirmations', () => {
    const state = submitted();
    expect(decide(state, 'review-1', approve).error).toContain('authorised');
    setCurrentActor({ id: 'asha', role: 'admin' });
    expect(decide(state, 'review-1', approve).error).toContain('other than the author');
    setCurrentActor(reviewer);
    expect(decide(state, 'review-1', { ...approve, source: false }).ok).toBe(false);
    expect(decide(state, 'review-1', { approve: false, note: '' }).ok).toBe(false);
    const done = decide(state, 'review-1', approve).state;
    expect(done.reviews[0].status).toBe('approved, not published');
    expect(decide(done, 'review-1', approve).ok).toBe(false);
  });

  it('asks for an extra confirmation when figures differ', () => {
    const state = submitted({ ...entry, revision: 'Give us the form within 5 days.' });
    setCurrentActor(reviewer);
    expect(decide(state, 'review-1', approve).error).toContain('Numbers');
    expect(decide(state, 'review-1', { ...approve, figuresChecked: true }).ok).toBe(true);
  });

  it('does not overwrite saved data it cannot read', () => {
    const store = new Map([[REVIEW_KEY, 'nope']]);
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect(loadReviews(storage).ok).toBe(false);
    expect(saveReviews(submitted(), storage).ok).toBe(false);
    expect(store.get(REVIEW_KEY)).toBe('nope');
  });
});
