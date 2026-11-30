import { describe, it, expect } from 'vitest';
import { gapsToCsv, measureCoverage } from './languageCoverageService.js';

const dictionaries = {
  en: { nav: { home: 'Home', help: '=Help' }, emergency: { call: 'Call' }, extra: { x: 'X' } },
  hi: { nav: { home: 'होम', help: '  ' } },
};

describe('languageCoverageService', () => {
  it('measures each journey and keeps unlisted sections', () => {
    const result = measureCoverage('hi', { dictionaries });
    expect(result.find((j) => j.id === 'finding')).toMatchObject({ total: 2, translated: 1, percent: 50 });
    expect(result.find((j) => j.id === 'emergency').percent).toBe(0);
    expect(result.find((j) => j.id === 'other').missing).toEqual(['extra.x']);
    expect(result.find((j) => j.id === 'service').percent).toBeNull();
  });

  it('returns nothing for English or an unknown language', () => {
    expect(measureCoverage('en', { dictionaries })).toBeNull();
    expect(measureCoverage('xx', { dictionaries })).toBeNull();
  });

  it('only calls a review current when dates support it', () => {
    const reviews = [{ language: 'hi', section: 'nav', reviewer: 'A', reviewedOn: '2026-01-01' }];
    const state = (sourceChanged) =>
      measureCoverage('hi', { dictionaries, reviews, sourceChanged })[0].sections[0].state;
    expect(state({})).toBe('reviewed, source change date unknown');
    expect(state({ nav: '2026-02-01' })).toBe('outdated');
    expect(state({ nav: '2025-12-01' })).toBe('reviewed');
    expect(measureCoverage('hi', { dictionaries })[0].sections[0].state).toBe('not reviewed');
  });

  it('exports gaps and neutralises formula cells', () => {
    const csv = gapsToCsv('hi', measureCoverage('hi', { dictionaries }), dictionaries);
    expect(csv.split('\r\n')[0]).toContain('"journey"');
    expect(csv).toContain(`"nav.help","missing","'=Help"`);
  });

  it('works on the shipped locale files', () => {
    for (const language of ['hi', 'bn', 'ta']) {
      expect(measureCoverage(language).every((j) => j.translated <= j.total)).toBe(true);
    }
  });
});
