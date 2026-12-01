import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import TransportLostAndFoundWorkspace from './TransportLostAndFoundWorkspace';

describe('TransportLostAndFoundWorkspace', () => {
  it('renders accessible headings, official operator handoff desks, and privacy-preserving report form', () => {
    const html = renderToStaticMarkup(<TransportLostAndFoundWorkspace />);
    expect(html).toContain('Public Transport Lost-and-Found Claim Coordination Portal');
    expect(html).toContain('Official Operator &amp; Depot Handoff Desks');
    expect(html).toContain('Report a Lost or Found Item (Privacy-Preserving)');
    expect(html).toContain('Stop Corridor (No exact seat/address)');
  });
});
