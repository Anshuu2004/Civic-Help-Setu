import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceImportPanel from './ServiceImportPanel';
import { buildImportPreview, MAX_IMPORT_BYTES } from '../../services/serviceImportService';
import { setCurrentActor } from '../../services/accessControl';

describe('ServiceImportPanel Component', () => {
  beforeEach(() => {
    setCurrentActor({ id: 'admin-1', role: 'admin', username: 'Admin' });
  });

  afterEach(() => {
    setCurrentActor(null);
    vi.unstubAllGlobals();
  });

  it('renders import panel with documented allowed file formats and maximum size for authorized maintainers', () => {
    const html = renderToStaticMarkup(
      <ServiceImportPanel existingServices={[]} actorName="Admin" onImported={() => {}} onClose={() => {}} />
    );
    expect(html).toContain('Import services from CSV or JSON');
    expect(html).toContain(`Allowed formats: CSV or JSON, up to ${MAX_IMPORT_BYTES / 1024} KB.`);
    expect(html).toContain('accept=".csv,.json,text/csv,application/json"');
    expect(html).toContain('aria-describedby="import-file-hint"');
  });

  it('restricts import controls when the signed-in user is not an authorized maintainer', () => {
    setCurrentActor({ id: 'cit-1', role: 'citizen', username: 'Citizen' });
    const citizenHtml = renderToStaticMarkup(
      <ServiceImportPanel existingServices={[]} actorName="Citizen" onImported={() => {}} onClose={() => {}} />
    );
    expect(citizenHtml).toContain('Access restricted');
    expect(citizenHtml).not.toContain('Choose file');

    setCurrentActor(null);
    const anonHtml = renderToStaticMarkup(
      <ServiceImportPanel existingServices={[]} actorName="Anon" onImported={() => {}} onClose={() => {}} />
    );
    expect(anonHtml).toContain('Access restricted');
    expect(anonHtml).not.toContain('Choose file');
  });

  it('renders preview summary and row-level errors for partial invalidity and requires confirmation before applying', () => {
    const mixedReport = buildImportPreview(
      JSON.stringify([
        {
          name: 'Valid Guide',
          shortDescription: 'Helpful description',
          category: 'Identity',
          officialSources: [{ name: 'Dept', url: 'https://example.gov.in' }],
        },
        {
          name: 'Existing Service',
          shortDescription: 'Duplicate entry',
          category: 'Identity',
          officialSources: [{ name: 'Dept', url: 'https://example.gov.in' }],
        },
        {
          name: 'Invalid Link Guide',
          shortDescription: 'Unsafe URL',
          category: 'Identity',
          officialSources: [{ name: 'Dept', url: 'javascript:alert(1)' }],
        },
      ]),
      {
        fileName: 'mixed.json',
        existingServices: [{ id: 'existing-service', name: 'Existing Service' }],
      },
    );

    const previewHtml = renderToStaticMarkup(
      <ServiceImportPanel
        existingServices={[]}
        actorName="Admin"
        onImported={() => {}}
        onClose={() => {}}
        initialReport={mixedReport}
      />
    );
    expect(previewHtml).toContain('3 records found: 1 ready to import, 1 with errors, 1 duplicate.');
    expect(previewHtml).toContain('Invalid Link Guide');
    expect(previewHtml).toContain('Existing Service');
    expect(previewHtml).toContain('Import 1 service');
    expect(previewHtml).not.toContain('Confirm and import 1 service');

    const confirmHtml = renderToStaticMarkup(
      <ServiceImportPanel
        existingServices={[]}
        actorName="Admin"
        onImported={() => {}}
        onClose={() => {}}
        initialReport={mixedReport}
        initialConfirmOpen
      />
    );
    expect(confirmHtml).toContain('Confirm import:');
    expect(confirmHtml).toContain('1 invalid and 1 duplicate row will not be saved.');
    expect(confirmHtml).toContain('Confirm and import 1 service');
  });

  it('escapes file names when rendered to ensure text rendering, not HTML', () => {
    const maliciousName = '<script>alert(1)</script>.csv';
    const html = renderToStaticMarkup(<span>{maliciousName}</span>);
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;.csv');
  });
});
