import { useState, useMemo } from 'react';
import {
  CHANGE_REASON_CATEGORIES,
  MIN_CHANGE_REASON_LENGTH,
  MAX_CHANGE_REASON_LENGTH,
  listCatalogServicesForUpdate,
  getCatalogChangeReasonHistory,
  recordCatalogUpdateWithReason,
  validateChangeReason,
} from '../services/catalogChangeReasonService';
import { safeHttpUrl } from '../utils/safeContent';

export default function CatalogChangeReasonWorkspace({ initialServices = null }) {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [category, setCategory] = useState('policy_update');
  const [reason, setReason] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [updatedFee, setUpdatedFee] = useState('');
  const [actorRole, setActorRole] = useState('maintainer');
  const [feedback, setFeedback] = useState(null);

  const { services, history, error } = useMemo(() => {
    void refreshNonce;
    try {
      const list = listCatalogServicesForUpdate({ services: initialServices });
      const log = getCatalogChangeReasonHistory();
      return { services: list, history: log, error: null };
    } catch (err) {
      return {
        services: [],
        history: [],
        error: err.message || 'Unable to load catalog services.',
      };
    }
  }, [initialServices, refreshNonce]);

  const activeService = useMemo(() => {
    if (services.length === 0) return null;
    return services.find((s) => s.id === selectedServiceId) || services[0];
  }, [services, selectedServiceId]);

  const liveValidation = useMemo(() => {
    if (!reason.trim()) return null;
    return validateChangeReason({ category, reason });
  }, [category, reason]);

  const handleSubmit = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!activeService) return;

    const validation = validateChangeReason({ category, reason });
    if (!validation.valid) {
      setFeedback({ type: 'error', text: validation.error });
      return;
    }

    try {
      const updates = updatedFee.trim() ? { fees: updatedFee.trim() } : {};
      const result = recordCatalogUpdateWithReason({
        serviceId: activeService.id,
        updates,
        category,
        reason,
        sourceUrl: sourceUrl.trim(),
        actor: { role: actorRole },
        services: initialServices,
      });
      setFeedback({
        type: 'success',
        text: `Recorded "${result.changeEntry.category}" change reason for "${result.changeEntry.serviceName}".`,
      });
      setReason('');
      setUpdatedFee('');
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to record catalog change reason.',
      });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1040px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Admin Change-Reason for Catalog Updates
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Require structured, PII-free change reasons and official source context whenever service
          catalog entries are updated.
        </p>
      </header>

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={() => setRefreshNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}

      {!error && services.length === 0 && (
        <div role="status" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          No catalog services available to update.
        </div>
      )}

      {!error && services.length > 0 && (
        <form
          onSubmit={handleSubmit}
          aria-label="Catalog update change-reason form"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
            padding: '1.25rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
            marginBottom: '1.5rem',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="cr-service" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
                Service entry
              </label>
              <select
                id="cr-service"
                value={activeService?.id || ''}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              >
                {services.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name || svc.title || svc.id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cr-category" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
                Change-reason category
              </label>
              <select
                id="cr-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              >
                {CHANGE_REASON_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cr-role" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
                Reviewer role
              </label>
              <select
                id="cr-role"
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

          <div>
            <label htmlFor="cr-reason" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
              Change reason (required, {MIN_CHANGE_REASON_LENGTH}-{MAX_CHANGE_REASON_LENGTH} chars, no PII)
            </label>
            <textarea
              id="cr-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain what official update or verification triggered this catalog change..."
              style={{ width: '100%', padding: '0.5rem 0.65rem', marginTop: '0.25rem' }}
              required
            />
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
              {reason.trim().length}/{MAX_CHANGE_REASON_LENGTH} characters
              {liveValidation && !liveValidation.valid ? ` · ${liveValidation.error}` : ''}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="cr-source" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
                Official source URL (optional override)
              </label>
              <input
                id="cr-source"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={safeHttpUrl(activeService?.sourceUrl || activeService?.officialUrl) || 'https://...'}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>

            <div>
              <label htmlFor="cr-fee" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600 }}>
                Updated fee note (optional)
              </label>
              <input
                id="cr-fee"
                type="text"
                value={updatedFee}
                onChange={(e) => setUpdatedFee(e.target.value)}
                placeholder="e.g., INR 50 per copy"
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>
          </div>

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              style={{
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
                color: feedback.type === 'error' ? '#b91c1c' : '#166534',
                border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
              }}
            >
              {feedback.text}
            </div>
          )}

          <div>
            <button type="submit">Save Catalog Update &amp; Change Reason</button>
          </div>
        </form>
      )}

      <section aria-label="Change reason audit history">
        <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '0.65rem' }}>
          Recent Catalog Change Reasons ({history.length})
        </h2>
        {history.length === 0 ? (
          <p style={{ color: '#64748b' }}>No catalog change reasons recorded yet.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {history.map((item, idx) => (
              <li
                key={`${item.serviceId}-${item.updatedAt}-${idx}`}
                style={{
                  padding: '0.75rem',
                  borderRadius: '0.5rem',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                }}
              >
                <strong>{item.serviceName}</strong> ({item.category.replace(/_/g, ' ')}) — {item.reason}
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
                  Role: {item.actorRole} · Verified: {item.lastVerified}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
