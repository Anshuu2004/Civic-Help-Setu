import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import AppointmentPrepChecklistPage from './AppointmentPrepChecklistPage.jsx';

describe('AppointmentPrepChecklistPage', () => {
  it('renders the service picker, checklist, progress and source note', () => {
    const html = renderToStaticMarkup(<AppointmentPrepChecklistPage />);
    for (const text of ['Service', 'Original:', 'packed', 'Clear ticks', 'Last verified', 'Name a document file', 'Files are read only in this browser', 'Appointment preparation reminder']) {
      expect(html).toContain(text);
    }
  });
});
