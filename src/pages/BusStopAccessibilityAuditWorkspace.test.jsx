import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import BusStopAccessibilityAuditWorkspace from './BusStopAccessibilityAuditWorkspace';

describe('BusStopAccessibilityAuditWorkspace', () => {
  it('renders non-map accessible list interface, wheelchair/stroller filters, and photo privacy controls', () => {
    const html = renderToStaticMarkup(<BusStopAccessibilityAuditWorkspace />);
    expect(html).toContain('Public Bus Stop Accessibility &amp; Amenity Audit');
    expect(html).toContain('Wheelchair ramp / level curb');
    expect(html).toContain('Stroller-accessible boarding');
    expect(html).toContain('Photo Privacy Controls');
  });
});
