import { useState, useMemo } from 'react';
import {
  DEFAULT_STALE_DAYS,
  listStaleServiceQueue,
  resolveStaleServiceReview,
  hasForbiddenPII,
} from '../services/staleServiceReviewQueueService';

export default function StaleServiceReviewQueueWorkspace({ initialServices = null }) {
  const [staleDays, setStaleDays] = useState(DEFAULT_STALE_DAYS);
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [actorRole, setActorRole] = useState('maintainer');
  const [notesById, setNotesById] = useState({});
  const [sourceOverrides, setSourceOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { queue, error } = useMemo(() => {
    void refreshNonce;
    try {
      const items = listStaleServiceQueue({
        services: initialServices,
        staleThresholdDays: staleDays,
        severity: severityFilter,
        status: statusFilter,
        search: searchQuery,
      });
      return { queue: items, error: null };
    } catch (err) {
      return {
        queue: [],
        error: err.message || 'Unable to load stale service review queue.',
      };
    }
  }, [initialServices, staleDays, severityFilter, statusFilter, searchQuery, refreshNonce]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const handleResolve = (item, action) => {
    setFeedback(null);
    const notes = notesById[item.serviceId] || '';
    const sourceUrl = sourceOverrides[item.serviceId] || '';
    if (hasForbiddenPII(notes)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in reviewer notes.',
      });
      return;
    }

    try {
      const res = resolveStaleServiceReview({
        serviceId: item.serviceId,
        action,
        sourceUrl,
        notes,
        actor: { role: actorRole },
        services: initialServices,
      });
      setFeedback({
        type: 'success',
        text: `Updated "${item.serviceName}" to "${res.queueStatus}". Decision is recoverable and audited.`,
      });
      reload();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update stale review queue item.',
      });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Admin Review Queue for Stale Service Records
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Prioritize aging or unverified service entries, confirm official source URLs, and record
          recoverable, auditable re-verification decisions.
        </p>
      </header>

      <section
        aria-label="Stale queue filters"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label htmlFor="sq-search" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Search queue
          </label>
          <input
            id="sq-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Name, ID, department..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="sq-severity" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Severity
          </label>
          <select
            id="sq-severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="all">All non-fresh</option>
            <option value="critical">Critical</option>
            <option value="stale">Stale</option>
            <option value="aging">Aging</option>
            <option value="fresh">Fresh</option>
          </select>
        </div>

        <div>
          <label htmlFor="sq-status" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Queue status
          </label>
          <select
            id="sq-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="reverified">Reverified</option>
            <option value="snoozed">Snoozed</option>
            <option value="needs_update">Needs Update</option>
          </select>
        </div>

        <div>
          <label htmlFor="sq-days" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Stale threshold (days)
          </label>
          <input
            id="sq-days"
            type="number"
            min={30}
            max={730}
            value={staleDays}
            onChange={(e) => setStaleDays(Number(e.target.value) || DEFAULT_STALE_DAYS)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="sq-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Reviewer role
          </label>
          <select
            id="sq-role"
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="maintainer">Maintainer</option>
            <option value="admin">Admin</option>
            <option value="citizen">Citizen (Read-only)</option>
          </select>
        </div>
      </section>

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

      {error && (
        <div role="alert" style={{ padding: '1.25rem', border: '1px solid #fecaca', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.75rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {!error && queue.length === 0 && (
        <div
          role="status"
          style={{
            padding: '2rem',
            textAlign: 'center',
            border: '1px dashed var(--color-border, #cbd5e1)',
            borderRadius: '0.75rem',
          }}
        >
          <p style={{ margin: '0 0 0.75rem 0' }}>
            No stale service records matched your current filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSeverityFilter('all');
              setStatusFilter('all');
              setSearchQuery('');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!error && queue.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {queue.map((item) => (
            <article
              key={item.serviceId}
              style={{
                border: '1px solid var(--color-border, #e2e8f0)',
                borderRadius: '0.75rem',
                padding: '1rem',
                backgroundColor: 'var(--color-surface, #ffffff)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <strong>{item.serviceName}</strong>{' '}
                  <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    ({item.serviceId}) · {item.department} · {item.jurisdiction}
                  </span>
                </div>
                <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                  {item.severity.toUpperCase()} · {item.queueStatus}
                </span>
              </div>

              <div style={{ fontSize: '0.84rem', color: '#334155', marginTop: '0.35rem' }}>
                Last verified: {item.lastVerified || 'Never'} ·{' '}
                {item.officialUrl ? (
                  <a href={item.officialUrl} target="_blank" rel="noopener noreferrer">
                    Official Source
                  </a>
                ) : (
                  'No valid official URL'
                )}
              </div>

              {item.reasons.length > 0 && (
                <ul style={{ margin: '0.4rem 0', paddingLeft: '1.25rem', fontSize: '0.82rem', color: '#475569' }}>
                  {item.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.6rem', marginTop: '0.5rem' }}>
                <div>
                  <label htmlFor={`sq-src-${item.serviceId}`} style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                    Verified official URL (optional)
                  </label>
                  <input
                    id={`sq-src-${item.serviceId}`}
                    type="url"
                    value={sourceOverrides[item.serviceId] || ''}
                    onChange={(e) =>
                      setSourceOverrides((prev) => ({ ...prev, [item.serviceId]: e.target.value }))
                    }
                    placeholder="https://..."
                    style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                  />
                </div>
                <div>
                  <label htmlFor={`sq-note-${item.serviceId}`} style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                    Reviewer notes (no PII)
                  </label>
                  <input
                    id={`sq-note-${item.serviceId}`}
                    type="text"
                    value={notesById[item.serviceId] || ''}
                    onChange={(e) =>
                      setNotesById((prev) => ({ ...prev, [item.serviceId]: e.target.value }))
                    }
                    placeholder="Verification summary..."
                    style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                <button type="button" onClick={() => handleResolve(item, 'reverified')}>
                  Mark Reverified
                </button>
                <button type="button" onClick={() => handleResolve(item, 'needs_update')}>
                  Flag Needs Update
                </button>
                <button type="button" onClick={() => handleResolve(item, 'snoozed')}>
                  Snooze Review
                </button>
                {item.queueStatus !== 'pending' && (
                  <button type="button" onClick={() => handleResolve(item, 'reopen')}>
                    Reopen
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
