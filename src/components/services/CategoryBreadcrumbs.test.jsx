import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import CategoryBreadcrumbs from './CategoryBreadcrumbs.jsx';

describe('CategoryBreadcrumbs (#1949)', () => {
  it('renders nothing for flat views without a category hierarchy', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CategoryBreadcrumbs category="All" department="All" />
      </MemoryRouter>
    );
    expect(html).toBe('');
  });

  it('renders semantic breadcrumbs with aria-current="page" and mobile wrapping for long category names', () => {
    const longDepartment =
      'Department of Municipal Revenue, Civil Registration, and Urban Local Body Administration';
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CategoryBreadcrumbs
          category="Social Welfare & Disability Support Services"
          department={longDepartment}
          serviceName="Senior Citizen Pension Verification"
          searchParams={new URLSearchParams('q=pension&mode=Online')}
        />
      </MemoryRouter>
    );

    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('flex-wrap');
    expect(html).toContain('break-words');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('Senior Citizen Pension Verification');
    expect(html).toContain('/services?q=pension&amp;mode=Online');
    expect(html).toContain('cat=Social+Welfare+%26+Disability+Support+Services');
  });
});
