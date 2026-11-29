import { describe, it, expect } from 'vitest';
import { QUICK_PRESETS } from './quickPresets';
import services from '../../data/services';
import { parseServiceFilters } from '../../utils/searchParams';
import { rankAndFilterServices } from '../../services/searchRankingEngine';

const known = { categories: [...new Set(services.map((s) => s.category))] };
const parsedKey = { cat: 'category', mode: 'mode', fee: 'fee', speed: 'speed' };

describe('quick preset filters', () => {
  it.each(QUICK_PRESETS)('$id survives URL parsing unchanged', (preset) => {
    const filters = parseServiceFilters(new URLSearchParams(preset.filterParams), known);
    for (const [key, value] of Object.entries(preset.filterParams)) {
      expect(filters[parsedKey[key]]).toBe(value);
    }
  });

  it.each(QUICK_PRESETS)('$id narrows the directory to some of the services', (preset) => {
    const filters = parseServiceFilters(new URLSearchParams(preset.filterParams), known);
    const results = rankAndFilterServices(services, { ...filters, feeType: filters.fee, speedFilter: filters.speed });
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThan(services.length);
  });
});
