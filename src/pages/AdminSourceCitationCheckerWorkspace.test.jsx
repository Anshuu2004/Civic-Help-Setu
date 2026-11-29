import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import AdminSourceCitationCheckerWorkspace from './AdminSourceCitationCheckerWorkspace.jsx';

describe('AdminSourceCitationCheckerWorkspace', () => {
  it('renders accessible admin citation audit summary, filter, and retry button', () => {
    const html = renderToStaticMarkup(<AdminSourceCitationCheckerWorkspace actorId="admin-ssr" role="admin" />);
    expect(html).toContain('Admin Source Citation Checker');
    expect(html).toContain('Total Scanned:');
    expect(html).toContain('Approve / Update Service Citation');
    expect(html).toContain('Retry / Run Citation Audit');
  });
});
