import { describe, it, expect } from 'vitest';
import { EXPORT_FORMATS, exportInteroperableCatalog } from './interoperableCatalogExportService';

describe('Interoperable Civic Service Catalog Export (#1892)', () => {
  const sample = [
    { id: 'svc-1', title: 'Ration Card', department: 'Food', jurisdiction: 'DL', officialUrl: 'https://nfs.delhi.gov.in' },
  ];

  it('exports interoperable JSON catalog with CC-BY-4.0 license', () => {
    const res = exportInteroperableCatalog(sample, EXPORT_FORMATS.OPEN_CIVIC_JSON);
    expect(res.recordCount).toBe(1);
    expect(res.records[0].license).toBe('CC-BY-4.0');
  });

  it('exports CSV tabular format', () => {
    const res = exportInteroperableCatalog(sample, EXPORT_FORMATS.CSV_TABULAR);
    expect(res.format).toBe(EXPORT_FORMATS.CSV_TABULAR);
    expect(res.payload).toContain('id,title,department,jurisdiction,officialUrl,license');
    expect(res.payload).toContain('"svc-1","Ration Card"');
  });
});
