import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import GuidedChecklistBuilderPage from './GuidedChecklistBuilderPage.jsx';

describe('GuidedChecklistBuilderPage', () => {
  it('renders the four stages with an empty document list', () => {
    const html = renderToStaticMarkup(<GuidedChecklistBuilderPage />);
    for (const text of ['Choose applications', 'Gather documents', 'Follow the steps', 'Your own reminders']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Choose an application to see its documents.');
  });
});
