import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import OfficeClosureCalendarPage from './OfficeClosureCalendarPage.jsx';

describe('OfficeClosureCalendarPage', () => {
  it('renders national holidays, the add form and the source note', () => {
    const html = renderToStaticMarkup(<OfficeClosureCalendarPage />);
    for (const text of ['Republic Day', 'Independence Day', 'Gandhi Jayanti', 'Add closure', 'Last verified']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('National holiday');
  });
});
