import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import DocumentChecklistPrintView from './DocumentChecklistPrintView.jsx';

describe('DocumentChecklistPrintView (#1943)', () => {
  it('renders print-friendly checklist with hidden controls, source URLs, reminder, and long-list page breaks', () => {
    const longDocuments = Array.from({ length: 30 }, (_, idx) => `Public Requirement Document #${idx + 1}`);
    const service = {
      id: 'long-list-service',
      name: 'Comprehensive Licensing Checklist',
      department: 'Municipal Licensing Department',
      jurisdiction: { level: 'state', states: ['Maharashtra'], districts: ['Pune'] },
      documents: longDocuments,
      officialSources: [
        {
          name: 'State Civic Portal',
          url: 'https://portal.example.gov.in/services/comprehensive-licensing-checklist',
          lastVerified: '2026-11-20'
        }
      ]
    };

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DocumentChecklistPrintView initialService={service} />
      </MemoryRouter>
    );

    expect(html).toContain('Comprehensive Licensing Checklist');
    expect(html).toContain('Maharashtra · Pune (state)');
    expect(html).toContain('2026-11-20');
    expect(html).toContain('checklist-print-controls print:hidden');
    expect(html).toContain('checklist-print-item');
    expect(html).toContain('Public Requirement Document #30');
    expect(html).toContain('https://portal.example.gov.in/services/comprehensive-licensing-checklist');
    expect(html).toContain('break-all');
    expect(html).toContain('Verify current requirements, fees, and office timings');
  });

  it('handles empty selected requirements cleanly without crashing', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DocumentChecklistPrintView
          initialService={{ id: 'svc-empty', name: 'Empty Checklist Service', documents: [] }}
          initialSelectedDocs={[]}
        />
      </MemoryRouter>
    );
    expect(html).toContain('Empty Checklist Service');
    expect(html).toContain('No requirements selected.');
  });
});
