import { useState, useEffect, useCallback } from 'react';
import {
  runAdminCitationAudit,
  reviewServiceCitation,
} from '../services/adminSourceCitationCheckerService.js';

export default function AdminSourceCitationCheckerWorkspace({
  actorId = 'admin-demo',
  role = 'admin',
}) {
  const [audit, setAudit] = useState(() => runAdminCitationAudit({ actorId, role }));
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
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

  const refreshAudit = useCallback(() => {
    setLoading(true);
    setError('');
    const res = runAdminCitationAudit({ actorId, role });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setAudit(res);
  }, [actorId, role]);

  const handleReviewSubmit = (e) => {
    e.preventDefault();
    setError('');
    const res = reviewServiceCitation({
      actorId,
      role,
      serviceId: selectedServiceId,
      sourceUrl,
      jurisdiction,
      effectiveDate,
      decision: 'approved',
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSelectedServiceId('');
    setSourceUrl('');
    setJurisdiction('');
    setEffectiveDate('');
    refreshAudit();
  };

  const findings = audit?.ok
    ? audit.findings.filter((f) => statusFilter === 'all' || f.citationStatus === statusFilter)
    : [];

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '1.5rem' }} aria-label="Admin Source Citation Checker">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        <div>
          <h1>Admin Source Citation Checker</h1>
          <p>
            Audit official service records for valid government source URLs, jurisdiction, effective dates, and
            verification timestamps. Only admin/reviewer/maintainer roles can approve citations.
          </p>
        </div>
        <button type="button" onClick={refreshAudit} disabled={loading}>
          {loading ? 'Auditing...' : 'Retry / Run Citation Audit'}
        </button>
      </header>

      {isOffline && (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem', background: '#fef3c7', border: '1px solid #f59e0b', marginBottom: '1rem' }}>
          Offline mode: auditing locally cached service catalog records.
        </div>
      )}

      {(error || !audit?.ok) && (
        <div role="alert" style={{ padding: '0.75rem', background: '#fee2e2', border: '1px solid #ef4444', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between' }}>
          <span>{error || audit?.error}</span>
          <button type="button" onClick={refreshAudit}>Retry</button>
        </div>
      )}

      {loading && <p role="status" aria-live="polite">Running source citation audit...</p>}

      {audit?.ok && (
        <>
          <section aria-label="Citation Audit Summary" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            <div><strong>Total Scanned:</strong> {audit.totalScanned}</div>
            <div><strong>Valid Official:</strong> {audit.validCount}</div>
            <div><strong>Needs Review:</strong> {audit.needsReviewCount}</div>
            <div><strong>Missing / Invalid:</strong> {audit.criticalCount}</div>
            <label>
              Filter:{' '}
              <select aria-label="Citation Status Filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All</option>
                <option value="valid_official">Valid Official</option>
                <option value="needs_review">Needs Review</option>
                <option value="missing_or_invalid">Missing / Invalid</option>
              </select>
            </label>
          </section>

          <section aria-label="Approve Official Citation" style={{ marginBottom: '1.5rem' }}>
            <h2>Approve / Update Service Citation</h2>
            <form onSubmit={handleReviewSubmit} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input aria-label="Service ID" type="text" value={selectedServiceId} onChange={(e) => setSelectedServiceId(e.target.value)} placeholder="Service ID" required />
              <input aria-label="Official Source URL" type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://example.gov.in" required />
              <input aria-label="Jurisdiction" type="text" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} placeholder="Jurisdiction" required />
              <input aria-label="Effective Date" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} required />
              <button type="submit">Approve Citation</button>
            </form>
          </section>

          <section aria-label="Citation Findings">
            <h2>Findings ({findings.length})</h2>
            {findings.length === 0 ? (
              <p>No service records match the selected citation filter.</p>
            ) : (
              <ul>
                {findings.slice(0, 12).map((f) => (
                  <li key={f.serviceId} style={{ marginBottom: '0.5rem' }}>
                    <strong>{f.name}</strong> (<code>{f.serviceId}</code>) — <code>{f.citationStatus}</code> [{f.provenance}]
                    {f.issues.length > 0 && (
                      <ul>
                        {f.issues.map((iss, idx) => (
                          <li key={idx}>{iss.severity}: {iss.message}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
