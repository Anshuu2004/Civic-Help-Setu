import { getCurrentActor } from './accessControl';

export const REVIEW_KEY = 'civic_plain_language_reviews_v1';
export const LIMIT = 5000;
export const LONG_SENTENCE = 20;

export const SIMPLER = {
  commence: 'start',
  terminate: 'end',
  utilise: 'use',
  utilize: 'use',
  endeavour: 'try',
  aforementioned: 'this',
  henceforth: 'from now on',
  heretofore: 'until now',
  pursuant: 'under',
  remittance: 'payment',
  furnish: 'give',
  notwithstanding: 'despite',
  prior: 'before',
};

const sentences = (text) => String(text).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const words = (text) => text.match(/[\p{L}\p{N}'-]+/gu) || [];

/** Each signal says what was found and why it can make text harder to read. They are not a score. */
export function analyse(text) {
  const signals = [];
  for (const sentence of sentences(text)) {
    const count = words(sentence).length;
    if (count > LONG_SENTENCE) {
      signals.push({
        kind: 'long sentence',
        found: sentence,
        why: `${count} words. Readers lose the thread above about ${LONG_SENTENCE}.`,
      });
    }
    if (/\b(is|are|was|were|be|been|being)\s+(\w+(ed|en)|paid|made|sent|held|told|done)\b/i.test(sentence)) {
      signals.push({
        kind: 'possible passive voice',
        found: sentence,
        why: 'It may not say who has to act. This check can be wrong.',
      });
    }
  }
  const seen = new Set();
  for (const word of words(String(text))) {
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (Object.hasOwn(SIMPLER, key)) {
      signals.push({ kind: 'formal word', found: word, why: `"${SIMPLER[key]}" is more familiar.` });
    } else if (/^[A-Z]{2,6}$/.test(word) && !String(text).includes(`(${word})`)) {
      signals.push({ kind: 'unexplained short form', found: word, why: 'Write it out in full the first time.' });
    }
  }
  return signals;
}

const figures = (text) => String(text).match(/\d+(?:[.,/-]\d+)*/g) || [];

/** Numbers, dates and amounts that appear on one side only. A change here can change meaning. */
export function changedFigures(original, revision) {
  const before = figures(original);
  const after = figures(revision);
  return {
    removed: [...new Set(before.filter((item) => !after.includes(item)))],
    added: [...new Set(after.filter((item) => !before.includes(item)))],
  };
}

const empty = () => ({ reviews: [] });
const fail = (state, error) => ({ ok: false, error, state });

export function submitReview(state, { original, revision, sourceUrl }, now = new Date().toISOString()) {
  const actor = getCurrentActor();
  if (!actor?.id) return fail(state, 'Sign in to submit a revision.');
  if (!original?.trim() || !revision?.trim()) return fail(state, 'Enter both the original and your revision.');
  if (original.length > LIMIT || revision.length > LIMIT) return fail(state, `Keep each text under ${LIMIT} characters.`);
  if (original.trim() === revision.trim()) return fail(state, 'The revision is the same as the original.');
  if (!/^https:\/\/\S+$/.test(sourceUrl || '')) return fail(state, 'Give the https link of the source.');
  const review = {
    id: `review-${state.reviews.length + 1}`,
    original,
    revision,
    sourceUrl,
    author: actor.id,
    submittedAt: now,
    status: 'needs review',
  };
  return { ok: true, state: { ...state, reviews: [...state.reviews, review] } };
}

/**
 * A second person records the decision. Approval needs both confirmations and, when figures
 * differ, a third. Approval does not publish anything.
 */
export function decide(state, id, { approve, meaning, source, figuresChecked, note }, now = new Date().toISOString()) {
  const actor = getCurrentActor();
  if (actor?.role !== 'admin') return fail(state, 'Only an authorised reviewer can decide.');
  const review = state.reviews.find((item) => item.id === id);
  if (!review || review.status !== 'needs review') return fail(state, 'There is nothing to review here.');
  if (review.author === actor.id) return fail(state, 'Someone other than the author must review it.');
  if (approve) {
    if (!meaning || !source) return fail(state, 'Confirm both meaning and source alignment first.');
    const changes = changedFigures(review.original, review.revision);
    if ((changes.removed.length || changes.added.length) && !figuresChecked) {
      return fail(state, 'Numbers or dates differ. Confirm you checked them.');
    }
  } else if (!note?.trim()) {
    return fail(state, 'Say why it is being sent back.');
  }
  const decided = {
    ...review,
    status: approve ? 'approved, not published' : 'sent back',
    reviewer: actor.id,
    decidedAt: now,
    note: note?.trim() || '',
  };
  return { ok: true, state: { ...state, reviews: state.reviews.map((r) => (r.id === id ? decided : r)) } };
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function loadReviews(storage = defaultStorage()) {
  if (!storage) return { ok: false, state: empty(), error: 'This browser does not allow saving.' };
  try {
    const raw = storage.getItem(REVIEW_KEY);
    if (!raw) return { ok: true, state: empty() };
    const state = JSON.parse(raw);
    if (!Array.isArray(state?.reviews)) throw new Error('bad data');
    return { ok: true, state };
  } catch {
    return { ok: false, state: empty(), error: 'Saved reviews could not be read. They have not been overwritten.' };
  }
}

export function saveReviews(state, storage = defaultStorage()) {
  const current = loadReviews(storage);
  if (!current.ok) return { ok: false, error: current.error };
  try {
    storage.setItem(REVIEW_KEY, JSON.stringify(state));
    return { ok: true };
  } catch {
    return { ok: false, error: 'The review could not be saved.' };
  }
}
