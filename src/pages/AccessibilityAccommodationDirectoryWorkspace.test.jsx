import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import AccessibilityAccommodationDirectoryWorkspace from './AccessibilityAccommodationDirectoryWorkspace';

describe('AccessibilityAccommodationDirectoryWorkspace', () => {
  it('renders accessible headings, stale evidence filter, and privacy-safe correction form', () => {
    const html = renderToStaticMarkup(<AccessibilityAccommodationDirectoryWorkspace />);
    expect(html).toContain('Civic Service Accessibility Accommodation Directory');
    expect(html).toContain('Include stale evidence (&gt;180 days)');
    expect(html).toContain('Submit an Accommodation Correction (Human-Reviewed)');
    expect(html).toContain('Never enter personal disability details');
  });
});
