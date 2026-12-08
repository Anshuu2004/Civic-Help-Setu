import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import LanguageSwitcher from './LanguageSwitcher';
import { LANGUAGE_KEY } from '../utils/languagePreference';

const withLanguage = (code, ui) => {
  vi.stubGlobal('localStorage', {
    getItem: (k) => (k === LANGUAGE_KEY ? code : null),
    setItem: () => {},
    removeItem: () => {}
  });
  return renderToStaticMarkup(
    <MemoryRouter>
      <LanguageProvider>{ui}</LanguageProvider>
    </MemoryRouter>
  );
};

describe('LanguageSwitcher reset control (#1948)', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('shows Reset to English button only when a non-default language is active and distinguishes UI from source docs', () => {
    const hiHtml = withLanguage('hi', <LanguageSwitcher defaultOpen />);
    expect(hiHtml).toContain('Reset to English (Default)');
    expect(hiHtml).toContain('Only interface labels are translated.');

    const enHtml = withLanguage('en', <LanguageSwitcher defaultOpen />);
    expect(enHtml).not.toContain('Reset to English (Default)');
  });
});
