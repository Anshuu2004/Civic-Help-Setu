import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import BiharBalikaProtsahanPage from './BiharBalikaProtsahanPage.jsx';

describe('BiharBalikaProtsahanPage (#2222)', () => {
  it('renders English and Hindi guidance, historical cycles, scheme separation, and printable checklist', () => {
    const enHtml = renderToStaticMarkup(<BiharBalikaProtsahanPage initialLanguage="en" />);
    expect(enHtml).toContain('Mukhyamantri Kanya Utthan Yojana');
    expect(enHtml).toContain('https://medhasoft.bihar.gov.in');
    expect(enHtml).toContain('historical');
    expect(enHtml).toContain('Scholarships');
    expect(enHtml).toContain('Print Checklist');

    const hiHtml = renderToStaticMarkup(<BiharBalikaProtsahanPage initialLanguage="hi" />);
    expect(hiHtml).toContain('अविवाहित छात्राएँ');
    expect(hiHtml).toContain('aria-pressed="true"');
  });
});
