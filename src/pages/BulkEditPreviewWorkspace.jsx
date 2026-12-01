import { useState, useMemo } from 'react';
import {
  listCatalogServicesForBulkEdit,
  previewBulkCatalogEdit,
  applyBulkEditPreview,
  rollbackBulkEditBatch,
  hasForbiddenPII,
} from '../services/bulkEditPreviewService';

export default function BulkEditPreviewWorkspace({ initialServices = null }) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [departmentUpdate, setDepartmentUpdate] = useState('');
  const [sourceUrlUpdate, setSourceUrlUpdate] = useState('');
  const [feesUpdate, setFeesUpdate] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [actorRole, setActorRole] = useState('maintainer');
  const [previewResult, setPreviewResult] = useState(null);
  const [lastBatchId, setLastBatchId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { services, error } = useMemo(() => {
    void refreshNonce;
    try {
      return {
        services: listCatalogServicesForBulkEdit({ services: initialServices }),
        error: null,
      };
    } catch (err) {
      return {
        services: [],
        error: err.message || 'Unable to load catalog services for bulk edit.',
      };
    }
  }, [initialServices, refreshNonce]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const toggleSelection = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const buildOperations = () => {
    const updates = {};
    if (departmentUpdate.trim()) updates.department = departmentUpdate.trim();
    if (sourceUrlUpdate.trim()) updates.sourceUrl = sourceUrlUpdate.trim();
    if (feesUpdate.trim()) updates.fees = feesUpdate.trim();
    return selectedIds.map((serviceId) => ({ serviceId, updates }));
  };

  const handlePreview = (e) => {
    e.preventDefault();
    setFeedback(null);
    setPreviewResult(null);

    try {
      const res = previewBulkCatalogEdit({
        operations: buildOperations(),
        actor: { role: actorRole },
        services: initialServices,
      });
      setPreviewResult(res);
      setFeedback({
        type: 'success',
        text: `Dry-run preview ready: ${res.summary.validCount} valid, ${res.summary.invalidCount} invalid. Live catalog has not been modified.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to generate bulk-edit preview.' });
    }
  };

  const handleApply = () => {
    setFeedback(null);
    if (hasForbiddenPII(changeReason)) {
      setFeedback({ type: 'error', text: 'Change reason must not contain personal data.' });
      return;
    }

    try {
      const res = applyBulkEditPreview({
        operations: buildOperations(),
        changeReason,
        confirmed,
        actor: { role: actorRole },
        services: initialServices,
      });
      setLastBatchId(res.batchId);
      setConfirmed(false);
      setPreviewResult(null);
      setFeedback({
        type: 'success',
        text: `Applied ${res.appliedCount} record(s) in batch "${res.batchId}" (${res.skippedCount} skipped).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to apply bulk edit.' });
    }
  };

  const handleRollback = () => {
    if (!lastBatchId) return;
    setFeedback(null);
    try {
      const res = rollbackBulkEditBatch({ batchId: lastBatchId, actor: { role: actorRole } });
      setLastBatchId(null);
      setFeedback({
        type: 'success',
        text: `Rolled back batch "${res.batchId}" (${res.restoredCount} record(s) restored).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Rollback failed.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Admin Bulk-Edit Preview &amp; Per-Record Validation
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Preview field-level diffs and per-record validation before applying bulk updates.
          Requires explicit confirmation, a PII-free change reason, and supports batch rollback.
        </p>
      </header>

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {!error && services.length === 0 && (
        <div role="status" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          No catalog services available for bulk editing.
        </div>
      )}

      {!error && services.length > 0 && (
        <form
          onSubmit={handlePreview}
          aria-label="Bulk edit preview configuration"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.9rem',
            padding: '1.25rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
            marginBottom: '1.25rem',
          }}
        >
          <div>
            <span style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Select target service records ({selectedIds.length} selected)
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.4rem', maxHeight: '180px', overflowY: 'auto' }}>
              {services.map((svc) => (
                <label key={svc.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(svc.id)}
                    onChange={() => toggleSelection(svc.id)}
                  />
                  <span>{svc.name || svc.title || svc.id}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="be-dept" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                New department (optional)
              </label>
              <input
                id="be-dept"
                type="text"
                value={departmentUpdate}
                onChange={(e) => setDepartmentUpdate(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>

            <div>
              <label htmlFor="be-source" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                New official source URL (optional)
              </label>
              <input
                id="be-source"
                type="url"
                value={sourceUrlUpdate}
                onChange={(e) => setSourceUrlUpdate(e.target.value)}
                placeholder="https://..."
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>

            <div>
              <label htmlFor="be-fees" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                New fees note (optional)
              </label>
              <input
                id="be-fees"
                type="text"
                value={feesUpdate}
                onChange={(e) => setFeesUpdate(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>

            <div>
              <label htmlFor="be-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Editor role
              </label>
              <select
                id="be-role"
                value={actorRole}
                onChange={(e) => setActorRole(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              >
                <option value="maintainer">Maintainer</option>
                <option value="admin">Admin</option>
                <option value="citizen">Citizen (Read-only)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="submit">Preview Bulk Edit</button>
            {lastBatchId && (
              <button type="button" onClick={handleRollback}>
                Rollback Last Batch
              </button>
            )}
          </div>
        </form>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            marginBottom: '1rem',
            backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: feedback.type === 'error' ? '#b91c1c' : '#166534',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
          }}
        >
          {feedback.text}
        </div>
      )}

      {previewResult && (
        <section
          aria-label="Per-record validation preview"
          style={{
            padding: '1rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
          }}
        >
          <h2 style={{ fontSize: '1.1rem', marginTop: 0 }}>
            Preview Results ({previewResult.summary.validCount}/{previewResult.summary.total} valid)
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem' }}>
            {previewResult.records.map((rec) => (
              <div
                key={rec.serviceId}
                style={{
                  padding: '0.75rem',
                  borderRadius: '0.5rem',
                  border: `1px solid ${rec.valid ? '#bbf7d0' : '#fecaca'}`,
                  backgroundColor: rec.valid ? '#f0fdf4' : '#fef2f2',
                }}
              >
                <strong>{rec.serviceName || rec.serviceId}</strong> — {rec.valid ? 'VALID' : 'INVALID'}
                {rec.errors.length > 0 && (
                  <div style={{ fontSize: '0.82rem', color: '#b91c1c' }}>
                    Errors: {rec.errors.join('; ')}
                  </div>
                )}
                {rec.diffs.length > 0 && (
                  <ul style={{ margin: '0.3rem 0 0 0', paddingLeft: '1.2rem', fontSize: '0.82rem' }}>
                    {rec.diffs.map((d) => (
                      <li key={d.field}>
                        <code>{d.field}</code>: {String(d.before ?? '—')} → {String(d.after)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <label htmlFor="be-reason" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              Change reason (required, no PII)
            </label>
            <input
              id="be-reason"
              type="text"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Reason for bulk catalog update..."
              style={{ width: '100%', padding: '0.45rem 0.6rem' }}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>I confirm applying the valid changes above to the service catalog.</span>
            </label>
            <div>
              <button type="button" onClick={handleApply}>
                Apply Validated Bulk Edit
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
