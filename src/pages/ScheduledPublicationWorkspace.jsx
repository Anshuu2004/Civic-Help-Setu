import { useState, useMemo } from 'react';
import {
  listCatalogServicesForScheduling,
  listScheduledPublications,
  scheduleVerifiedServiceUpdate,
  cancelScheduledPublication,
  publishDueScheduledUpdates,
  hasForbiddenPII,
} from '../services/scheduledPublicationService';
import { safeHttpUrl } from '../utils/safeContent';

export default function ScheduledPublicationWorkspace({ initialServices = null }) {
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [publishAt, setPublishAt] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [updatedFee, setUpdatedFee] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actorRole, setActorRole] = useState('maintainer');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { services, schedules, error } = useMemo(() => {
    void refreshNonce;
    try {
      return {
        services: listCatalogServicesForScheduling({ services: initialServices }),
        schedules: listScheduledPublications({ status: statusFilter }),
        error: null,
      };
    } catch (err) {
      return {
        services: [],
        schedules: [],
        error: err.message || 'Unable to load scheduled publications.',
      };
    }
  }, [initialServices, statusFilter, refreshNonce]);

  const activeService = useMemo(() => {
    if (services.length === 0) return null;
    return services.find((s) => s.id === selectedServiceId) || services[0];
  }, [services, selectedServiceId]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const handleSchedule = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!activeService) return;
    if (hasForbiddenPII(changeSummary) || hasForbiddenPII(updatedFee)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in scheduled updates.',
      });
      return;
    }

    try {
      const updates = updatedFee.trim() ? { fees: updatedFee.trim() } : {};
      const res = scheduleVerifiedServiceUpdate({
        serviceId: activeService.id,
        updates,
        publishAt,
        sourceUrl: sourceUrl.trim(),
        changeSummary,
        actor: { role: actorRole },
        services: initialServices,
      });
      setFeedback({
        type: 'success',
        text: `Scheduled "${res.schedule.serviceName}" for ${res.schedule.publishAt}. Live catalog remains unchanged until publication.`,
      });
      setChangeSummary('');
      setUpdatedFee('');
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to schedule update.' });
    }
  };

  const handleCancel = (scheduleId) => {
    setFeedback(null);
    try {
      cancelScheduledPublication({ scheduleId, actor: { role: actorRole } });
      setFeedback({ type: 'success', text: `Cancelled scheduled update "${scheduleId}".` });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to cancel scheduled update.' });
    }
  };

  const handlePublishDue = () => {
    setFeedback(null);
    try {
      const res = publishDueScheduledUpdates({ actor: { role: actorRole }, services: initialServices });
      setFeedback({
        type: 'success',
        text: `Published ${res.publishedCount} due scheduled update(s) to the catalog.`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to publish due updates.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Scheduled Publication for Verified Service Updates
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Stage verified service updates with an official source URL for future publication. Live
          catalog records remain untouched until the scheduled time or explicit cancellation.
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
          No catalog services available to schedule.
        </div>
      )}

      {!error && services.length > 0 && (
        <form
          onSubmit={handleSchedule}
          aria-label="Schedule verified service update"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
            padding: '1.25rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
            marginBottom: '1.25rem',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="sp-service" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Service entry
              </label>
              <select
                id="sp-service"
                value={activeService?.id || ''}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name || s.title || s.id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sp-publish-at" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Publish timestamp (ISO / future)
              </label>
              <input
                id="sp-publish-at"
                type="datetime-local"
                value={publishAt}
                onChange={(e) => setPublishAt(e.target.value)}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                required
              />
            </div>

            <div>
              <label htmlFor="sp-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Publisher role
              </label>
              <select
                id="sp-role"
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

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="sp-source" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Official source URL
              </label>
              <input
                id="sp-source"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={safeHttpUrl(activeService?.sourceUrl || activeService?.officialUrl) || 'https://...'}
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>

            <div>
              <label htmlFor="sp-fee" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
                Staged fee update (optional)
              </label>
              <input
                id="sp-fee"
                type="text"
                value={updatedFee}
                onChange={(e) => setUpdatedFee(e.target.value)}
                placeholder="e.g., INR 100 effective next quarter"
                style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="sp-summary" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Verified change summary (required, no PII)
            </label>
            <input
              id="sp-summary"
              type="text"
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              placeholder="Summarize verified policy or fee update..."
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="submit">Schedule Verified Update</button>
            <button type="button" onClick={handlePublishDue}>
              Publish Due Updates
            </button>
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

      <section aria-label="Scheduled publications queue">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>
            Scheduled Updates ({schedules.length})
          </h2>
          <select
            aria-label="Filter scheduled updates"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ padding: '0.35rem 0.55rem' }}
          >
            <option value="all">All statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="published">Published</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        {schedules.length === 0 ? (
          <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
            No scheduled service updates match this filter.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {schedules.map((item) => (
              <article
                key={item.scheduleId}
                style={{
                  padding: '0.9rem',
                  borderRadius: '0.65rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <strong>{item.serviceName}</strong>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    {item.status.toUpperCase()} · Publish at: {item.publishAt}
                  </span>
                </div>
                <p style={{ margin: '0.35rem 0', fontSize: '0.85rem' }}>{item.changeSummary}</p>
                {item.status === 'scheduled' && (
                  <button type="button" onClick={() => handleCancel(item.scheduleId)}>
                    Cancel Scheduled Update
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
