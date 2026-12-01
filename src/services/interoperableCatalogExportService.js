/**
 * Interoperable Civic Service Catalog Export (#1892)
 *
 * Exports civic service directories into Open311 / DCAT-style interoperable
 * JSON-LD and CSV-ready schemas with license provenance and zero citizen PII.
 */

export const EXPORT_FORMATS = Object.freeze({
  OPEN_CIVIC_JSON: 'OPEN_CIVIC_JSON',
  CSV_TABULAR: 'CSV_TABULAR',
});

export function exportInteroperableCatalog(services = [], format = EXPORT_FORMATS.OPEN_CIVIC_JSON) {
  if (!Array.isArray(services)) {
    throw new Error('Services must be an array.');
  }

  const normalized = services.map((s) => ({
    id: String(s.id || '').trim(),
    title: String(s.title || '').trim(),
    department: String(s.department || 'General').trim(),
    jurisdiction: String(s.jurisdiction || 'National').trim(),
    officialUrl: String(s.officialUrl || '').trim(),
    license: 'CC-BY-4.0',
  }));

  if (format === EXPORT_FORMATS.CSV_TABULAR) {
    const header = 'id,title,department,jurisdiction,officialUrl,license';
    const rows = normalized.map(
      (r) => `"${r.id}","${r.title}","${r.department}","${r.jurisdiction}","${r.officialUrl}","${r.license}"`
    );
    return {
      format,
      recordCount: normalized.length,
      payload: [header, ...rows].join('\n'),
    };
  }

  return {
    format: EXPORT_FORMATS.OPEN_CIVIC_JSON,
    schema: 'https://civic-help-setu.gov.in/schemas/catalog-v1.json',
    recordCount: normalized.length,
    exportedAt: new Date().toISOString(),
    records: normalized,
  };
}
