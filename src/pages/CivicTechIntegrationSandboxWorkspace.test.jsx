import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CivicTechIntegrationSandboxWorkspace from './CivicTechIntegrationSandboxWorkspace.jsx';

describe('CivicTechIntegrationSandboxWorkspace (#1916)', () => {
  it('renders accessible sandbox controls, synthetic fixture notices, and production isolation warning', () => {
    const html = renderToStaticMarkup(<CivicTechIntegrationSandboxWorkspace />);
    expect(html).toContain('Civic-Tech Integration Sandbox');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('Issue Test Token');
    expect(html).toContain('Reset Tenant State');
    expect(html).toContain('Synthetic Fixture Catalog');
    expect(html).toContain('Requires human review before external partner go-live.');
  });
});
