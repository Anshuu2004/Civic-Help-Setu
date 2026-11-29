import { useState, useEffect, useCallback } from 'react';
import {
  PUBLIC_EXPORT_FIELDS,
  ADMIN_ONLY_EXPORT_FIELDS,
  exportServiceCatalog,
} from '../services/serviceCatalogExportService.js';

export default function ServiceCatalogExportWorkspace({ actorId = 'citizen-demo', role = 'citizen' }) {
  const [selectedFields, setSelectedFields] = useState([
    'id',
    'name',
    'category',
    'jurisdiction',
    'fees',
    'officialUrl',
    'verificationStatus',
    'provenance',
  ]);
  const [format, setFormat] = useState('json');
  const [category, setCategory] = useState('all');
  const [exportOutput, setExportOutput] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
    return undefined;
  }, []);

  const runExport = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      const res = exportServiceCatalog({
        actorId,
        role,
        selectedFields,
        category,
        format,
      });
      if (!res.ok) {
        setError(res.error);
        setExportOutput(null);
        return;
      }
      setExportOutput(res);
    } catch (err) {
      setError(err?.message || 'Failed to generate service catalog export.');
    } finally {
      setLoading(false);
    }
  }, [actorId, role, selectedFields, category, format]);

  const toggleField = (field) => {
    setSelectedFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Service Catalog Export Workspace">
      <header style={{ marginBottom: '1.5rem' }}>
        <h1>Service Catalog Export with Field-Level Controls</h1>
        <p>
          Select exact fields to export from the Civic Help Setu service catalog in JSON or CSV format.
          Official records and unverified metadata are explicitly tagged; restricted admin fields require maintainer authorization.
        </p>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: exporting from locally cached service catalog guides.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={runExport}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Generating export...</p>}

      <section aria-label="Field-Level Export Controls" style={{ marginBottom: '1.5rem' }}>
        <fieldset style={{ marginBottom: '1rem' }}>
          <legend>Public Catalog Fields (Official Record)</legend>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            {PUBLIC_EXPORT_FIELDS.map((f) => (
              <label key={f}>
                <input
                  type="checkbox"
                  checked={selectedFields.includes(f)}
                  onChange={() => toggleField(f)}
                />{' '}
                {f}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset style={{ marginBottom: '1rem' }}>
          <legend>Maintainer / Admin-Only Fields</legend>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            {ADMIN_ONLY_EXPORT_FIELDS.map((f) => (
              <label key={f}>
                <input
                  type="checkbox"
                  checked={selectedFields.includes(f)}
                  onChange={() => toggleField(f)}
                />{' '}
                {f}
              </label>
            ))}
          </div>
        </fieldset>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label>
            Format:{' '}
            <select aria-label="Export Format" value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="json">JSON</option>
              <option value="csv">CSV (Formula-Safe)</option>
            </select>
          </label>
          <label>
            Category:{' '}
            <input aria-label="Category Filter" type="text" value={category} onChange={(e) => setCategory(e.target.value)} />
          </label>
          <button type="button" onClick={runExport} disabled={loading}>
            Generate Catalog Export
          </button>
        </div>
      </section>

      <section aria-label="Export Output">
        <h2>Export Preview</h2>
        {!exportOutput ? (
          <p>Select fields above and click &quot;Generate Catalog Export&quot; to preview or download.</p>
        ) : exportOutput.recordCount === 0 ? (
          <p>No service catalog records matched the selected filter.</p>
        ) : (
          <>
            <p>
              Exported <strong>{exportOutput.recordCount}</strong> record(s) in <code>{exportOutput.format}</code> format.
            </p>
            <pre aria-label="Exported Data" style={{ background: '#f8fafc', padding: '0.75rem', overflowX: 'auto', maxHeight: 360 }}>
              {exportOutput.format === 'csv'
                ? exportOutput.content
                : JSON.stringify(exportOutput.records.slice(0, 5), null, 2)}
            </pre>
          </>
        )}
      </section>
    </main>
  );
}
