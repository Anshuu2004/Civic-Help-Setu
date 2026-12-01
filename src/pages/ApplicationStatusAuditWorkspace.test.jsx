import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ApplicationStatusAuditWorkspace from './ApplicationStatusAuditWorkspace.jsx';

describe('ApplicationStatusAuditWorkspace', () => {
  it('renders citizen-visible audit trail workspace with distinct official and citizen forms', () => {
    const html = renderToStaticMarkup(<ApplicationStatusAuditWorkspace initialApplicationId="app-demo-001" />);

    expect(html).toContain('Citizen-Visible Application Status Audit Trail');
    expect(html).toContain('Add Citizen Note (Unofficial)');
    expect(html).toContain('Record Official Status Change (Staff Only)');
    expect(html).toContain('No status audit entries recorded for this application reference yet.');
  });
});
