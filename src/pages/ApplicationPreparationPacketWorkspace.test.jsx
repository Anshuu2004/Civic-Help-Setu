import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ApplicationPreparationPacketWorkspace from './ApplicationPreparationPacketWorkspace.jsx';

describe('ApplicationPreparationPacketWorkspace', () => {
  it('renders official facts, checklist, printable preview, and print button', () => {
    const html = renderToStaticMarkup(
      <ApplicationPreparationPacketWorkspace
        initialServices={[
          {
            id: 'svc-1',
            name: 'Domicile Certificate',
            department: 'Revenue',
            jurisdiction: 'Maharashtra',
            officialUrl: 'https://aaplesarkar.mahaonline.gov.in',
            lastVerified: '2026-10-15',
            documents: ['Proof of Residence'],
            steps: ['Submit online'],
          },
        ]}
      />
    );

    expect(html).toContain('Printable Application Preparation Packet');
    expect(html).toContain('Official Service Facts: Domicile Certificate');
    expect(html).toContain('Proof of Residence');
    expect(html).toContain('Print Preparation Packet');
  });

  it('renders empty state when no services are available', () => {
    const html = renderToStaticMarkup(<ApplicationPreparationPacketWorkspace initialServices={[]} />);
    expect(html).toContain('No catalog services available to prepare a packet.');
    expect(html).toContain('Retry');
  });
});
