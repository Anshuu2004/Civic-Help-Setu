import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import AccessibleOfficeDirectoryPage from './AccessibleOfficeDirectoryPage.jsx';

describe('AccessibleOfficeDirectoryPage', () => {
  it('renders filters, offices and verification notes', () => {
    const html = renderToStaticMarkup(<AccessibleOfficeDirectoryPage />);
    for (const text of ['Facilities you need', 'All states', 'Wheelchair ramp', 'Last verified', 'Phone:']) {
      expect(html).toContain(text);
    }
  });
});
