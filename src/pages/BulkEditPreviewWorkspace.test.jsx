import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import BulkEditPreviewWorkspace from './BulkEditPreviewWorkspace.jsx';

describe('BulkEditPreviewWorkspace', () => {
  it('renders selectable service records and bulk-edit preview form', () => {
    const html = renderToStaticMarkup(
      <BulkEditPreviewWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Birth Certificate',
            department: 'Health',
            jurisdiction: 'State',
          },
        ]}
      />
    );

    expect(html).toContain('Admin Bulk-Edit Preview &amp; Per-Record Validation');
    expect(html).toContain('Birth Certificate');
    expect(html).toContain('Preview Bulk Edit');
  });

  it('renders empty state when no services exist', () => {
    const html = renderToStaticMarkup(<BulkEditPreviewWorkspace initialServices={[]} />);
    expect(html).toContain('No catalog services available for bulk editing.');
  });
});
