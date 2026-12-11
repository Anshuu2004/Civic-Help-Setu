import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Merging or archiving catalogue records is an admin action, so both paths sit behind the admin
// route guard (#1973). The data layer checks the signed-in role as well.
describe('duplicate review routes (#1973)', () => {
  const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');

  it.each(['/catalog-duplicate-review', '/duplicate-review'])('%s is for admins only', (path) => {
    const start = app.indexOf(`<Route path="${path}"`);
    expect(start).toBeGreaterThan(-1);
    const route = app.slice(start, app.indexOf('} />', start));
    expect(route).toMatch(/<ProtectedRoute requiredRole="admin">\s*<CatalogDuplicateReviewWorkspace \/>\s*<\/ProtectedRoute>/);
  });
});
