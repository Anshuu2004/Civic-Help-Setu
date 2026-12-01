import { useState, useMemo } from 'react';
import {
  queryOfflineServiceDirectory,
  syncOfflineServiceDirectoryCache,
  purgeOfflineServiceDirectoryCache,
} from '../services/offlineServiceDirectoryCacheService';
import { safeHttpUrl } from '../utils/safeContent';

export default function OfflineDirectoryCacheWorkspace({ initialServices = null }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [actorRole, setActorRole] = useState('citizen');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { directory, error } = useMemo(() => {
    void refreshNonce;
    try {
      const res = queryOfflineServiceDirectory({
        search: searchQuery,
        jurisdiction: jurisdictionFilter,
        fallbackServices: initialServices,
      });
      return { directory: res, error: null };
    } catch (err) {
      return {
        directory: { items: [], count: 0, totalCached: 0, readOnly: true, cachedAt: null, isStale: false },
        error: err.message || 'Unable to load offline service directory cache.',
      };
    }
  }, [searchQuery, jurisdictionFilter, initialServices, refreshNonce]);

  const jurisdictions = useMemo(() => {
    const set = new Set(['all']);
    directory.items.forEach((item) => {
      if (item.jurisdiction) set.add(item.jurisdiction);
    });
    return Array.from(set);
  }, [directory.items]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const handleSync = () => {
    setFeedback(null);
    try {
      const snap = syncOfflineServiceDirectoryCache({
        services: initialServices,
        actor: { role: actorRole },
      });
      setFeedback({
        type: 'success',
        text: `Refreshed read-only offline cache (${snap.entryCount} service entries).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to sync offline directory cache.' });
    }
  };

  const handlePurge = () => {
    setFeedback(null);
    try {
      purgeOfflineServiceDirectoryCache({ actor: { role: actorRole } });
      setFeedback({
        type: 'success',
        text: 'Cleared local offline directory cache snapshot.',
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Purge denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '1.6rem', fontWeight: 700, margin: 0 }}>
            Offline-Friendly Read-Only Service Directory
          </h1>
          <span
            style={{
              fontSize: '0.78rem',
              fontWeight: 700,
              padding: '0.2rem 0.6rem',
              borderRadius: '999px',
              backgroundColor: '#e0f2fe',
              color: '#0369a1',
            }}
          >
            Read-Only Snapshot · Zero PII
          </span>
        </div>
        <p style={{ color: 'var(--color-text-secondary, #475569)', marginTop: '0.35rem', marginBottom: 0 }}>
          Browse public civic service guides offline from a sanitized, read-only local cache.
          Cached {directory.totalCached} entries
          {directory.cachedAt ? ` · Last synced: ${directory.cachedAt}` : ''}
          {directory.isStale ? ' (Stale — refresh when online)' : ''}.
        </p>
      </header>

      <section
        aria-label="Offline directory controls"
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
          <label htmlFor="od-search" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Search offline directory
          </label>
          <input
            id="od-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Service name, department..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="od-jurisdiction" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Jurisdiction
          </label>
          <select
            id="od-jurisdiction"
            value={jurisdictionFilter}
            onChange={(e) => setJurisdictionFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            {jurisdictions.map((j) => (
              <option key={j} value={j}>
                {j === 'all' ? 'All jurisdictions' : j}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="od-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Role (for cache purge)
          </label>
          <select
            id="od-role"
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="citizen">Citizen (Read &amp; Sync)</option>
            <option value="maintainer">Maintainer</option>
            <option value="admin">Admin</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={handleSync}>
            Sync Snapshot
          </button>
          <button type="button" onClick={handlePurge}>
            Purge Cache
          </button>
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
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {!error && directory.items.length === 0 && (
        <div role="status" style={{ padding: '2rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.75rem 0' }}>
            No cached service directory entries matched your search.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setJurisdictionFilter('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!error && directory.items.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '0.85rem' }}>
          {directory.items.map((item) => {
            const safeUrl = safeHttpUrl(item.officialUrl);
            return (
              <article
                key={item.id}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <h2 style={{ fontSize: '1rem', margin: '0 0 0.3rem 0' }}>{item.name}</h2>
                <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: '0.4rem' }}>
                  {item.department} · {item.jurisdiction}
                  {item.lastVerified ? ` · Verified: ${item.lastVerified}` : ''}
                </div>
                {item.description && (
                  <p style={{ fontSize: '0.84rem', margin: '0 0 0.5rem 0', color: '#334155' }}>
                    {item.description}
                  </p>
                )}
                {safeUrl && (
                  <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>
                    Official Portal
                  </a>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
