import { useState, useEffect, useCallback, useMemo } from 'react';
import { getAllServices } from '../services/serviceCatalog.js';
import {
  PUBLIC_EXPORT_FIELDS,
  ADMIN_ONLY_EXPORT_FIELDS,
  exportServiceCatalog,
} from '../services/serviceCatalogExportService.js';

// The page sits on a dark background, so buttons and the preview set their own colours.
const buttonStyle = {
  background: '#e2e8f0',
  color: '#0f172a',
  border: '1px solid #94a3b8',
  borderRadius: 4,
  padding: '0.35rem 0.75rem',
  cursor: 'pointer',
};

const PREVIEW_LIMIT = 5;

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
  const [scope, setScope] = useState('all');
  const [pickedIds, setPickedIds] = useState([]);
  const pickableServices = useMemo(() => getAllServices(), []);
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
        selectedIds: scope === 'selected' ? pickedIds : null,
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
  }, [actorId, role, selectedFields, category, format, scope, pickedIds]);

  const chooseScope = (next) => {
    setScope(next);
    setExportOutput(null);
    setError('');
  };

  const togglePicked = (id) => {
    setPickedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setExportOutput(null);
    setError('');
  };

  const setAllPicked = (all) => {
    setPickedIds(all ? pickableServices.map((svc) => svc.id) : []);
    setExportOutput(null);
    setError('');
  };

  const nothingPicked = scope === 'selected' && pickedIds.length === 0;

  // Saves what was generated. The CSV gets a byte-order mark so spreadsheets read non-English text correctly.
  const downloadExport = () => {
    if (!exportOutput) return;
    const isCsv = exportOutput.format === 'csv';
    const body = isCsv
      ? `\uFEFF${exportOutput.content}`
      : JSON.stringify(
          { exportedAt: exportOutput.exportedAt, notice: exportOutput.notice, records: exportOutput.records },
          null,
          2
        );
    const blob = new Blob([body], { type: isCsv ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `service-catalog-${scope === 'selected' ? 'selected' : 'all'}-${exportOutput.exportedAt.slice(0, 10)}.${isCsv ? 'csv' : 'json'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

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

        <fieldset style={{ marginBottom: '1rem' }}>
          <legend>Records to export</legend>
          <label style={{ display: 'block' }}>
            <input
              type="radio"
              name="export-scope"
              value="all"
              checked={scope === 'all'}
              onChange={() => chooseScope('all')}
            />{' '}
            Every record that matches the category
          </label>
          <label style={{ display: 'block' }}>
            <input
              type="radio"
              name="export-scope"
              value="selected"
              checked={scope === 'selected'}
              onChange={() => chooseScope('selected')}
            />{' '}
            Only the records I choose
          </label>

          {scope === 'selected' && (
            <div style={{ marginTop: '0.75rem' }}>
              <p role="status" aria-live="polite" style={{ margin: '0 0 0.5rem' }}>
                {pickedIds.length} of {pickableServices.length} records selected
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <button type="button" style={buttonStyle} onClick={() => setAllPicked(true)}>Select all</button>
                <button
                  type="button"
                  style={{ ...buttonStyle, opacity: pickedIds.length === 0 ? 0.5 : 1 }}
                  onClick={() => setAllPicked(false)}
                  disabled={pickedIds.length === 0}
                >
                  Clear selection
                </button>
              </div>
              <ul
                aria-label="Service records to export"
                style={{ listStyle: 'none', margin: 0, padding: '0.5rem', maxHeight: 260, overflowY: 'auto', border: '1px solid #cbd5e1' }}
              >
                {pickableServices.map((svc) => (
                  <li key={svc.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={pickedIds.includes(svc.id)}
                        onChange={() => togglePicked(svc.id)}
                      />{' '}
                      {svc.name}
                      {svc.category ? <small> ({svc.category})</small> : null}
                    </label>
                  </li>
                ))}
              </ul>
              {nothingPicked && <p id="export-pick-hint">Choose at least one record to export.</p>}
            </div>
          )}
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
          <button
            type="button"
            style={{ ...buttonStyle, opacity: loading || nothingPicked ? 0.5 : 1 }}
            onClick={runExport}
            disabled={loading || nothingPicked}
            aria-describedby={nothingPicked ? 'export-pick-hint' : undefined}
          >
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
            {exportOutput.missingIds?.length > 0 && (
              <p role="alert">
                {exportOutput.missingIds.length} selected record(s) could not be exported: {exportOutput.missingIds.join(', ')}.
              </p>
            )}
            {exportOutput.notice && (
              <p>
                {exportOutput.notice} Exported {new Date(exportOutput.exportedAt).toLocaleString()}.
              </p>
            )}
            <button type="button" style={{ ...buttonStyle, marginBottom: '0.75rem' }} onClick={downloadExport}>
              Download {exportOutput.format === 'csv' ? 'CSV' : 'JSON'} file
            </button>
            {exportOutput.format === 'json' && exportOutput.recordCount > PREVIEW_LIMIT && (
              <p>
                Showing the first {PREVIEW_LIMIT} of {exportOutput.recordCount} records. The downloaded file has all of them.
              </p>
            )}
            <pre aria-label="Exported Data" style={{ background: '#f8fafc', color: '#0f172a', padding: '0.75rem', overflowX: 'auto', maxHeight: 360 }}>
              {exportOutput.format === 'csv'
                ? exportOutput.content
                : JSON.stringify(exportOutput.records.slice(0, PREVIEW_LIMIT), null, 2)}
            </pre>
          </>
        )}
      </section>
    </main>
  );
}
