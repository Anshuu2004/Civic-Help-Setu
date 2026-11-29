import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import MultilingualGlossaryPage from './MultilingualGlossaryPage.jsx';

describe('MultilingualGlossaryPage', () => {
  it('renders the search, language picker, examples and sources', () => {
    const html = renderToStaticMarkup(<MultilingualGlossaryPage />);
    for (const text of ['Search a word', 'Language', 'Affidavit', 'Example:', 'Last verified']) {
      expect(html).toContain(text);
    }
  });
});
