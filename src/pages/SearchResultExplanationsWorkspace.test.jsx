import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import SearchResultExplanationsWorkspace from './SearchResultExplanationsWorkspace.jsx';

describe('SearchResultExplanationsWorkspace', () => {
  it('renders accessible search explanation form and results section', () => {
    const html = renderToStaticMarkup(<SearchResultExplanationsWorkspace />);
    expect(html).toContain('Service Directory Search Result Explanations');
    expect(html).toContain('Search &amp; Explain Results');
    expect(html).toContain('Explained Results');
  });
});
