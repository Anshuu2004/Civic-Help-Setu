import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import OfficeQueueObservatoryWorkspace from './OfficeQueueObservatoryWorkspace';

describe('OfficeQueueObservatoryWorkspace', () => {
  it('renders accessible headings, counter filters, and opt-in zero-PII observation form', () => {
    const html = renderToStaticMarkup(<OfficeQueueObservatoryWorkspace />);
    expect(html).toContain('Government Office Queue &amp; Token Wait-Time Observatory');
    expect(html).toContain('Service Counter');
    expect(html).toContain('Share an Opt-In Anonymized Queue Observation');
    expect(html).toContain('Never enter Aadhaar numbers');
  });
});
