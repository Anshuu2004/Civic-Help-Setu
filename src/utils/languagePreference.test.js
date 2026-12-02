import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  LANGUAGE_KEY,
  SOURCE_LANGUAGE,
  loadLanguage,
  normalizeLanguage,
  saveLanguage,
  resetLanguage
} from './languagePreference.js';

describe('languagePreference (#1948)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('restores supported language preference and falls back safely for unsupported values', () => {
    const store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k)
    });

    expect(loadLanguage()).toBe(SOURCE_LANGUAGE);

    expect(saveLanguage('hi')).toBe('hi');
    expect(loadLanguage()).toBe('hi');

    // Unsupported saved code falls back to English
    store.set(LANGUAGE_KEY, 'fr');
    expect(loadLanguage()).toBe('en');

    // Unsupported save input normalizes to English
    expect(saveLanguage('xx')).toBe('en');
    expect(store.get(LANGUAGE_KEY)).toBe('en');

    // Reset clears key and returns English
    expect(resetLanguage()).toBe('en');
    expect(store.has(LANGUAGE_KEY)).toBe(false);
  });

  it('handles storage failures gracefully without throwing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError: storage blocked');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      }
    });

    expect(loadLanguage()).toBe('en');
    expect(saveLanguage('ta')).toBe('ta');
    expect(resetLanguage()).toBe('en');
  });

  it('normalizes null, undefined, and non-string inputs and handles missing localStorage (#1968)', () => {
    expect(normalizeLanguage(null)).toBe('en');
    expect(normalizeLanguage(undefined)).toBe('en');
    expect(normalizeLanguage(123)).toBe('en');
    expect(normalizeLanguage({ code: 'hi' })).toBe('en');

    vi.stubGlobal('localStorage', undefined);
    expect(loadLanguage()).toBe('en');
    expect(saveLanguage('bn')).toBe('bn');
    expect(resetLanguage()).toBe('en');
  });
});
