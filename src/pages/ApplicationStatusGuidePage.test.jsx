import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import ApplicationStatusGuidePage from './ApplicationStatusGuidePage.jsx';

describe('ApplicationStatusGuidePage', () => {
  it('renders a labelled lookup, every status and the source note', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ApplicationStatusGuidePage />
      </MemoryRouter>
    );
    for (const text of ['Submitted', 'In Progress', 'Action Required', 'Completed', 'Last verified']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('for="status-query"');
    expect(html).toContain('not official government decisions');
  });
});
