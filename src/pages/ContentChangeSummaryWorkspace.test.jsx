import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ContentChangeSummaryWorkspace from './ContentChangeSummaryWorkspace.jsx';

describe('ContentChangeSummaryWorkspace (#1957)', () => {
  it('renders before/after field diff for maintainers and blocks non-maintainers', () => {
    const maintHtml = renderToStaticMarkup(
      <ContentChangeSummaryWorkspace
        actor={{ id: 'maint-1', role: 'maintainer' }}
        changedBy={{ actorId: 'maint-1', role: 'maintainer' }}
      />
    );
    expect(maintHtml).toContain('Civic Service Content Change Summary');
    expect(maintHtml).toContain('Previous');
    expect(maintHtml).toContain('Current');
    expect(maintHtml).toContain('Source / Review Metadata');
    expect(maintHtml).toContain('maint-1');

    const citizenHtml = renderToStaticMarkup(
      <ContentChangeSummaryWorkspace actor={{ id: 'cit-1', role: 'citizen' }} />
    );
    expect(citizenHtml).toContain('Maintainer Access Required');
    expect(citizenHtml).not.toContain('Previous');
  });
});
