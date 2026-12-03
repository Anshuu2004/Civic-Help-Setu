import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { rankAndFilterServices } from './searchRankingEngine.js';
import { parseServiceFilters } from '../utils/searchParams.js';
import FilterToolbar from '../components/services/FilterToolbar.jsx';

const sampleServices = [
  {
    id: 'svc-old',
    name: 'Zebra Permit',
    category: 'Business',
    department: 'Municipal',
    type: 'Online',
    difficulty: 'Easy',
    lastReviewedAt: '2026-01-10'
  },
  {
    id: 'svc-tie-b',
    name: 'Beta Certificate',
    category: 'Certificates',
    department: 'Revenue',
    type: 'Online',
    difficulty: 'Easy',
    officialSources: [{ name: 'Portal', url: 'https://example.gov.in', lastVerified: '2026-11-20' }]
  },
  {
    id: 'svc-tie-a',
    name: 'Alpha Certificate',
    category: 'Certificates',
    department: 'Revenue',
    type: 'Online',
    difficulty: 'Easy',
    officialSources: [{ name: 'Portal', url: 'https://example.gov.in', lastVerified: '2026-11-20' }]
  },
  {
    id: 'svc-missing',
    name: 'Undated Service',
    category: 'Health',
    department: 'Health',
    type: 'Offline',
    difficulty: 'Medium'
  },
  {
    id: 'svc-invalid',
    name: 'Invalid Date Service',
    category: 'Health',
    department: 'Health',
    type: 'Offline',
    difficulty: 'Medium',
    lastReviewedAt: 'not-a-date'
  }
];

describe('service directory sorting by recently verified (#1950)', () => {
  it('sorts newest verified first with deterministic tie-breaking and undated records last', () => {
    const sorted = rankAndFilterServices(sampleServices, { sortBy: 'verified-desc' });
    expect(sorted.map((s) => s.id)).toEqual([
      'svc-tie-a',
      'svc-tie-b',
      'svc-old',
      'svc-invalid',
      'svc-missing'
    ]);
  });

  it('sorts oldest verified first while keeping undated records last', () => {
    const sorted = rankAndFilterServices(sampleServices, { sortBy: 'verified-asc' });
    expect(sorted.map((s) => s.id)).toEqual([
      'svc-old',
      'svc-tie-a',
      'svc-tie-b',
      'svc-invalid',
      'svc-missing'
    ]);
  });

  it('handles empty and invalid inputs safely and parses verified sort keys from URL params', () => {
    expect(rankAndFilterServices([], { sortBy: 'verified-desc' })).toEqual([]);
    expect(rankAndFilterServices(null, { sortBy: 'verified-desc' })).toEqual([]);
    expect(parseServiceFilters(new URLSearchParams('sort=verified-desc')).sortBy).toBe('verified-desc');
    expect(parseServiceFilters(new URLSearchParams('sort=verified-asc')).sortBy).toBe('verified-asc');
  });

  it('renders accessible sort control and missing-date ordering notice in FilterToolbar', () => {
    const html = renderToStaticMarkup(
      <FilterToolbar
        searchQuery=""
        onSearchChange={() => {}}
        searchSuggestions={[]}
        selectedMode="All"
        onModeChange={() => {}}
        selectedDifficulty="All"
        onDifficultyChange={() => {}}
        departments={[]}
        selectedDepartment="All"
        onDepartmentChange={() => {}}
        eligibilityQuery=""
        onEligibilityChange={() => {}}
        selectedFee="All"
        onFeeChange={() => {}}
        selectedSpeed="All"
        onSpeedChange={() => {}}
        states={[]}
        selectedState="All"
        onStateChange={() => {}}
        districts={[]}
        selectedDistrict="All"
        onDistrictChange={() => {}}
        sortBy="verified-desc"
        onSortChange={() => {}}
        resultCount={5}
        totalCount={5}
        onResetFilters={() => {}}
      />
    );

    expect(html).toContain('id="directory-sort-select"');
    expect(html).toContain('aria-label="Sort service guides"');
    expect(html).toContain('Recently Verified (Newest first)');
    expect(html).toContain('Oldest Verified First');
    expect(html).toContain('Records without a review date are listed last.');
  });
});
