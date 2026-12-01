import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WaterMeterDisputeWorkspace from './WaterMeterDisputeWorkspace';

describe('WaterMeterDisputeWorkspace', () => {
  it('renders accessible headings, water board selector, and offline-capable reading & packet forms', () => {
    const html = renderToStaticMarkup(<WaterMeterDisputeWorkspace />);
    expect(html).toContain('Municipal Water-Bill Meter Reading Dispute Workspace');
    expect(html).toContain('Municipal Water Board');
    expect(html).toContain('Add Timestamped Meter Reading (Offline-Capable)');
    expect(html).toContain('Prepare &amp; Export Inspection Complaint Packet');
  });
});
