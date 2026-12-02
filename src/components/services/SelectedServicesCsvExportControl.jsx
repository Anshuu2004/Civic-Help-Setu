import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  MAX_SELECTED_CSV_EXPORT,
  buildSelectedPublicServicesCsv,
  triggerCsvDownload
} from '../../services/selectedServiceCsvExportService';

export default function SelectedServicesCsvExportControl({ services = [], selectedIds = null }) {
  const [status, setStatus] = useState({ message: '', fallbackCsv: '' });
  const exportCount = Math.min(Array.isArray(services) ? services.length : 0, MAX_SELECTED_CSV_EXPORT);

  function handleExport() {
    const built = buildSelectedPublicServicesCsv(services, selectedIds);
    if (!built.ok) {
      setStatus({ message: built.message, fallbackCsv: '' });
      return;
    }

    const dl = triggerCsvDownload(built.csv, built.filename);
    if (!dl.ok) {
      setStatus({ message: dl.message, fallbackCsv: built.csv });
      return;
    }

    const capNote = built.truncated
      ? ` (first ${MAX_SELECTED_CSV_EXPORT} records)`
      : '';
    setStatus({
      message: `Exported ${built.rowCount} public service ${built.rowCount === 1 ? 'record' : 'records'} to ${built.filename}${capNote}.`,
      fallbackCsv: ''
    });
  }

  return (
    <div className="inline-flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={handleExport}
        disabled={exportCount === 0}
        aria-label={`Export ${exportCount} selected public service records as CSV`}
        style={{
          padding: '0.55rem 1.25rem',
          borderRadius: '99px',
          border: '1px solid var(--border-main)',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontWeight: 700,
          fontSize: '0.85rem',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.4rem',
          cursor: exportCount === 0 ? 'not-allowed' : 'pointer',
          opacity: exportCount === 0 ? 0.5 : 1,
        }}
      >
        <Download size={14} aria-hidden="true" />
        <span>Export CSV ({exportCount})</span>
      </button>

      {status.message && (
        <p role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-300">
          {status.message}
        </p>
      )}

      {status.fallbackCsv && (
        <textarea
          readOnly
          aria-label="Fallback CSV output for manual copy"
          value={status.fallbackCsv}
          rows={4}
          className="w-full max-w-md rounded-md border border-slate-300 bg-slate-50 p-2 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
        />
      )}
    </div>
  );
}
