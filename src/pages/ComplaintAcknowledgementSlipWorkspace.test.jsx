import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ComplaintAcknowledgementSlipWorkspace from './ComplaintAcknowledgementSlipWorkspace.jsx';
import { createSlipStore } from '../services/complaintAcknowledgementSlipService.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
};

describe('ComplaintAcknowledgementSlipWorkspace', () => {
  const html = renderToStaticMarkup(<ComplaintAcknowledgementSlipWorkspace store={createSlipStore(memoryStorage())} />);

  it('renders a single h1, labelled fields and the three-state note', () => {
    expect((html.match(/<h1/g) || []).length).toBe(1);
    expect(html).toContain('Complaint acknowledgement slip');
    for (const id of ['slip-ref', 'slip-time', 'slip-cat', 'slip-url', 'slip-status', 'slip-role']) {
      expect(html).toContain(`for="${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('Draft, submitted and official are different.');
  });

  it('shows empty states before any slip exists and hides admin settings from citizens', () => {
    expect(html).toContain('No slip created yet.');
    expect(html).toContain('No activity recorded yet.');
    expect(html).not.toContain('Slip settings (admin only)');
  });

  it('offers the create button and states the privacy promise', () => {
    expect(html).toContain('Create and download PDF');
    expect(html).toContain('never put on the slip');
  });

  it('lists the configured categories and allowed domains in the hints', () => {
    expect(html).toContain('Water supply');
    expect(html).toContain('.gov.in or .nic.in');
  });
});
