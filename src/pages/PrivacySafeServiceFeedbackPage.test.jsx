import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PrivacySafeServiceFeedbackPage from './PrivacySafeServiceFeedbackPage.jsx';

describe('PrivacySafeServiceFeedbackPage (#1947)', () => {
  it('renders privacy notice, allowed categories, length limits, and sensitive-data warning', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PrivacySafeServiceFeedbackPage initialRecordRef="birth-certificate (Birth Certificate)" />
      </MemoryRouter>
    );

    expect(html).toContain('Report Incorrect Service Information');
    expect(html).toContain('Do not enter identity numbers');
    expect(html).toContain('Outdated or broken official link');
    expect(html).toContain('Incorrect office hours or availability');
    expect(html).toContain('Unclear or incomplete instructions');
    expect(html).toContain('0/300 characters');
    expect(html).toContain('Submit Directory Feedback');
  });
});
