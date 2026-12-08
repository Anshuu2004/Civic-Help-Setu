import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import MultilingualGlossaryPage from './MultilingualGlossaryPage.jsx';

describe('MultilingualGlossaryPage', () => {
  it('renders the search, language picker, examples and sources', () => {
    const html = renderToStaticMarkup(<MultilingualGlossaryPage />);
    for (const text of ['Search a word', 'Language', 'Affidavit', 'Example:', 'Last verified']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('role="search"');
    expect(html).toContain('maxLength="80"');
    expect(html).toContain('spelling mistakes');
    expect(html).toContain('Source:');
  });

  it('exposes the responsive search form and accessible status region', () => {
    const html = renderToStaticMarkup(<MultilingualGlossaryPage />);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-describedby="glossary-search-help"');
    expect(html).toContain('civic-glossary-entry');
  });
});
