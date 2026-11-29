import { useState, useMemo } from 'react';
import {
  listLifecycleServices,
  archiveServiceEntry,
  restoreServiceEntry,
  hasForbiddenPII,
} from '../services/serviceArchiveRestoreService';
import { safeHttpUrl } from '../utils/safeContent';

export default function ServiceArchiveRestoreWorkspace({ initialServices = null }) {
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [actorRole, setActorRole] = useState('maintainer');
  const [reasonsById, setReasonsById] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { services, error } = useMemo(() => {
    void refreshNonce;
    try {
      const items = listLifecycleServices({
        services: initialServices,
        filter,
        search: searchQuery,
        jurisdiction: jurisdictionFilter,
      });
      return { services: items, error: null };
    } catch (err) {
      return {
        services: [],
        error: err.message || 'Unable to load service entries for archive/restore.',
      };
    }
  }, [initialServices, filter, searchQuery, jurisdictionFilter, refreshNonce]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const handleLifecycleAction = (svc, archiving) => {
    setFeedback(null);
    const reason = reasonsById[svc.id] || '';
    if (hasForbiddenPII(reason)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in archive/restore reasons.',
      });
      return;
    }

    try {
      const result = archiving
        ? archiveServiceEntry({
            serviceId: svc.id,
            reason,
            actor: { role: actorRole },
            services: initialServices,
          })
        : restoreServiceEntry({
            serviceId: svc.id,
            reason,
            actor: { role: actorRole },
            services: initialServices,
          });

      setFeedback({
        type: 'success',
        text: `${archiving ? 'Archived' : 'Restored'} "${result.service.name || result.service.title || result.service.id}". Action is reversible and source context was preserved.`,
      });
      reload();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to update service archive status.',
      });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Reversible Service Archive &amp; Restore
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Safely archive outdated or seasonal service entries and restore them at any time while
          preserving official source URLs, verification timestamps, and an auditable trail.
        </p>
      </header>

      <section
        aria-label="Archive and restore filters"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label htmlFor="arch-search" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Search services
          </label>
          <input
            id="arch-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Name, ID, department..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="arch-filter" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Lifecycle state
          </label>
          <select
            id="arch-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="all">All entries</option>
            <option value="active">Active only</option>
            <option value="archived">Archived only</option>
          </select>
        </div>

        <div>
          <label htmlFor="arch-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Actor role
          </label>
          <select
            id="arch-role"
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

      {!error && services.length === 0 && (
        <div
          role="status"
          style={{
            padding: '2rem',
            textAlign: 'center',
            border: '1px dashed var(--color-border, #cbd5e1)',
            borderRadius: '0.75rem',
          }}
        >
          <p style={{ margin: '0 0 0.75rem 0' }}>No service entries matched your current filter.</p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearchQuery('');
              setJurisdictionFilter('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!error && services.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {services.map((svc) => {
            const isArchived = svc.archived === true;
            const officialUrl = safeHttpUrl(svc.officialUrl || svc.applyUrl || svc.sourceUrl);
            return (
              <article
                key={svc.id}
                style={{
                  border: '1px solid var(--color-border, #e2e8f0)',
                  borderRadius: '0.75rem',
                  padding: '1rem',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <strong>{svc.name || svc.title || svc.id}</strong>{' '}
                    <span style={{ fontSize: '0.8rem', color: '#64748b' }}>({svc.id})</span>
                  </div>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '0.2rem 0.55rem',
                      borderRadius: '999px',
                      backgroundColor: isArchived ? '#fef3c7' : '#dcfce7',
                      color: isArchived ? '#92400e' : '#166534',
                    }}
                  >
                    {isArchived ? 'Archived (Reversible)' : 'Active'}
                  </span>
                </div>

                <div style={{ fontSize: '0.85rem', color: '#475569', marginTop: '0.35rem' }}>
                  Department: {svc.department || 'Unspecified'} · Jurisdiction:{' '}
                  {typeof svc.jurisdiction === 'string'
                    ? svc.jurisdiction
                    : typeof svc.state === 'string'
                      ? svc.state
                      : 'National'}
                  {svc.lastVerified ? ` · Verified: ${svc.lastVerified}` : ''}
                </div>

                {officialUrl && (
                  <div style={{ marginTop: '0.25rem' }}>
                    <a href={officialUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.82rem' }}>
                      Official Source
                    </a>
                  </div>
                )}

                {isArchived && svc.archiveReason && (
                  <p style={{ fontSize: '0.82rem', color: '#92400e', margin: '0.4rem 0 0 0' }}>
                    Archive reason: {svc.archiveReason}
                  </p>
                )}

                <div style={{ marginTop: '0.6rem' }}>
                  <label htmlFor={`reason-${svc.id}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {isArchived ? 'Restore reason (optional)' : 'Archive reason (required, no PII)'}
                  </label>
                  <input
                    id={`reason-${svc.id}`}
                    type="text"
                    value={reasonsById[svc.id] || ''}
                    onChange={(e) =>
                      setReasonsById((prev) => ({ ...prev, [svc.id]: e.target.value }))
                    }
                    placeholder={
                      isArchived
                        ? 'e.g., Portal reopened for new cycle'
                        : 'e.g., Replaced by updated state portal'
                    }
                    style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                  />
                </div>

                <div style={{ marginTop: '0.65rem' }}>
                  {isArchived ? (
                    <button type="button" onClick={() => handleLifecycleAction(svc, false)}>
                      Restore Service
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleLifecycleAction(svc, true)}>
                      Archive Service
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
