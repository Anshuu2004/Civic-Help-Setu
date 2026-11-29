import { useState, useEffect, useCallback } from 'react';
import {
  validateOfficialServiceUrl,
  runBatchOfficialUrlValidation,
} from '../services/officialUrlValidatorService.js';

export default function OfficialUrlValidatorWorkspace() {
  const [urlInput, setUrlInput] = useState('https://pmkisan.gov.in/');
  const [singleResult, setSingleResult] = useState(null);
  const [batchReport, setBatchReport] = useState(() => runBatchOfficialUrlValidation());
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

  const refreshBatch = useCallback(() => {
    setLoading(true);
    setError('');
    try {
      setBatchReport(runBatchOfficialUrlValidation());
    } catch (err) {
      setError(err?.message || 'Unable to run batch URL validation.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleValidateSingle = (e) => {
    e.preventDefault();
    setError('');
    const res = validateOfficialServiceUrl(urlInput);
    setSingleResult(res);
  };

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '1.5rem' }} aria-label="Automated Official Service URL Validator">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Automated Official Service URL Validator</h1>
          <p>
            Verify that official civic portal links use safe HTTPS URLs, recognized government domains, and no
            embedded credentials, private network hosts, or URL shorteners.
          </p>
        </div>
        <button type="button" onClick={refreshBatch} disabled={loading}>
          {loading ? 'Validating...' : 'Retry / Re-Validate Catalog'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: structural URL safety and domain rules run locally.
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" onClick={refreshBatch}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Validating catalog URLs...</p>}

      <section aria-label="Single URL Validator" style={{ marginBottom: '1.5rem' }}>
        <h2>Validate a Service URL</h2>
        <form onSubmit={handleValidateSingle} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <input
            aria-label="Service URL to Validate"
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.gov.in/"
            style={{ minWidth: 300 }}
            required
          />
          <button type="submit">Validate Official URL</button>
        </form>

        {singleResult && (
          <div role="status" aria-live="polite" style={{ background: '#f8fafc', padding: '0.75rem', borderRadius: 6 }}>
            <strong>Status:</strong> <code>{singleResult.status}</code> | <strong>Valid:</strong> {String(singleResult.valid)} |{' '}
            <strong>Provenance:</strong> {singleResult.provenance}
            {singleResult.issues.length > 0 && (
              <ul>
                {singleResult.issues.map((iss, idx) => (
                  <li key={idx}>{iss.severity}: {iss.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section aria-label="Catalog Batch Validation Summary">
        <h2>Catalog Batch Validation Summary</h2>
        <p>
          Checked: <strong>{batchReport.totalChecked}</strong> | Valid Official:{' '}
          <strong>{batchReport.validOfficialCount}</strong> | Needs Review:{' '}
          <strong>{batchReport.needsReviewCount}</strong> | Invalid: <strong>{batchReport.invalidCount}</strong>
        </p>
      </section>
    </main>
  );
}
