import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ServiceCatalogExportWorkspace from './ServiceCatalogExportWorkspace.jsx';

describe('ServiceCatalogExportWorkspace', () => {
  it('renders accessible field-level controls and export preview section', () => {
    const html = renderToStaticMarkup(<ServiceCatalogExportWorkspace actorId="citizen-ssr" role="citizen" />);
    expect(html).toContain('Service Catalog Export with Field-Level Controls');
    expect(html).toContain('Public Catalog Fields (Official Record)');
    expect(html).toContain('Maintainer / Admin-Only Fields');
    expect(html).toContain('Generate Catalog Export');
  });
});
