import { describe, it, expect } from 'vitest';
import { buildCategoryBreadcrumbs } from './categoryBreadcrumbService.js';

describe('categoryBreadcrumbService (#1949)', () => {
  it('returns an empty array for flat directory views without a hierarchy', () => {
    expect(buildCategoryBreadcrumbs({ category: 'All', department: 'All' })).toEqual([]);
    expect(buildCategoryBreadcrumbs({})).toEqual([]);
  });

  it('builds nested category and department trails while preserving search and filter context', () => {
    const searchParams = new URLSearchParams('q=birth&mode=Online&sort=speed-asc&cat=Certificates');
    const trail = buildCategoryBreadcrumbs({
      category: 'Certificates',
      department: 'Civil Registration',
      serviceName: 'Birth Certificate',
      searchParams
    });

    expect(trail.map((item) => item.label)).toEqual([
      'Services',
      'Certificates',
      'Civil Registration',
      'Birth Certificate'
    ]);

    expect(trail[0].to).toContain('/services?q=birth&mode=Online&sort=speed-asc');
    expect(trail[1].to).toContain('cat=Certificates');
    expect(trail[1].to).toContain('q=birth');
    expect(trail[2].to).toContain('dept=Civil+Registration');
    expect(trail[3].isCurrent).toBe(true);
    expect(trail[3].to).toBeNull();
  });

  it('handles null/invalid inputs safely and excludes sensitive/non-allowlisted query params (#1969)', () => {
    expect(buildCategoryBreadcrumbs(undefined)).toEqual([]);

    const trail = buildCategoryBreadcrumbs({
      category: 'Health',
      searchParams: 'q=clinic&token=secret_jwt&elig=private_case_note'
    });
    expect(trail).toHaveLength(2);
    expect(trail[0].to).toBe('/services?q=clinic');
    expect(trail[0].to).not.toContain('token');
    expect(trail[0].to).not.toContain('elig');
    expect(trail[1].isCurrent).toBe(true);
  });
});
