import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import DocumentExpiryCalendarPage from './DocumentExpiryCalendarPage.jsx';

describe('DocumentExpiryCalendarPage', () => {
  it('renders the form, reminder choices and an empty state', () => {
    const html = renderToStaticMarkup(<DocumentExpiryCalendarPage />);
    for (const text of ['Document name', 'Expiry date', 'Remind me this many days before', 'No documents added yet']) {
      expect(html).toContain(text);
    }
    expect(html.match(/type="checkbox"/g)).toHaveLength(7);
  });
});
