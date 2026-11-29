import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RoleScopedCatalogPermissionsWorkspace from './RoleScopedCatalogPermissionsWorkspace.jsx';

describe('RoleScopedCatalogPermissionsWorkspace', () => {
  it('renders role matrix, permission evaluator, and scoped action forms', () => {
    const html = renderToStaticMarkup(
      <RoleScopedCatalogPermissionsWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Domicile Certificate',
            jurisdiction: 'Maharashtra',
          },
        ]}
      />
    );

    expect(html).toContain('Role-Scoped Catalog Permissions');
    expect(html).toContain('jurisdiction_editor');
    expect(html).toContain('ALLOWED');
    expect(html).toContain('Assign Role Scope');
  });

  it('renders empty state when no catalog services are available', () => {
    const html = renderToStaticMarkup(<RoleScopedCatalogPermissionsWorkspace initialServices={[]} />);
    expect(html).toContain('No catalog services available.');
  });
});
