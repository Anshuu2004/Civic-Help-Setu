import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SelectedServicesCsvExportControl from './SelectedServicesCsvExportControl.jsx';

describe('SelectedServicesCsvExportControl (#1975)', () => {
  it('renders accessible export button with record count and disabled state when empty', () => {
    const html = renderToStaticMarkup(
      <SelectedServicesCsvExportControl
        services={[{ id: 'svc-1', name: 'Service One' }, { id: 'svc-2', name: 'Service Two' }]}
      />
    );
    expect(html).toContain('Export CSV (2)');
    expect(html).toContain('aria-label="Export 2 selected public service records as CSV"');

    const emptyHtml = renderToStaticMarkup(<SelectedServicesCsvExportControl services={[]} />);
    expect(emptyHtml).toContain('Export CSV (0)');
    expect(emptyHtml).toContain('disabled=""');
  });
});
