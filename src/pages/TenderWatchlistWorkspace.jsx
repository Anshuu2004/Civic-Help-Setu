import { useState, useMemo } from 'react';
import {
  listTenderWatchlist,
  subscribeToTenderWatchlist,
  recordTenderCorrigendum,
  listWatchlistAlerts,
  hasForbiddenPII,
} from '../services/tenderChangeWatchlistService';
import { safeHttpUrl } from '../utils/safeContent';

export default function TenderWatchlistWorkspace({ initialTenders = null }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [subscriberHandle, setSubscriberHandle] = useState('vendor-watch-01');
  const [selectedTenderId, setSelectedTenderId] = useState('');
  const [revisedClosingDate, setRevisedClosingDate] = useState('');
  const [clauseChangeSummary, setClauseChangeSummary] = useState('');
  const [corrigendumSourceUrl, setCorrigendumSourceUrl] = useState('');
  const [actorRole, setActorRole] = useState('maintainer');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { items, alerts, error } = useMemo(() => {
    void refreshNonce;
    try {
      const list = listTenderWatchlist({
        search: searchQuery,
        jurisdiction: jurisdictionFilter,
        tenders: initialTenders,
      });
      const alertList = listWatchlistAlerts({ subscriberHandle });
      return { items: list, alerts: alertList, error: null };
    } catch (err) {
      return {
        items: [],
        alerts: [],
        error: err.message || 'Unable to load tender watchlist.',
      };
    }
  }, [searchQuery, jurisdictionFilter, subscriberHandle, initialTenders, refreshNonce]);

  const jurisdictions = useMemo(() => {
    const set = new Set(['all']);
    items.forEach((i) => {
      if (i.jurisdiction) set.add(i.jurisdiction);
    });
    return Array.from(set);
  }, [items]);

  const activeTenderId = selectedTenderId || items[0]?.tenderId || '';
  const reload = () => setRefreshNonce((n) => n + 1);

  const handleSubscribe = (tenderId) => {
    setFeedback(null);
    if (hasForbiddenPII(subscriberHandle)) {
      setFeedback({ type: 'error', text: 'Subscriber handle must be opaque and not contain PII.' });
      return;
    }
    try {
      const sub = subscribeToTenderWatchlist({ tenderId, subscriberHandle });
      setFeedback({
        type: 'success',
        text: `Subscribed "${sub.subscriberHandle}" to deadline and corrigendum alerts for "${sub.tenderId}".`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Subscription failed.' });
    }
  };

  const handlePublishCorrigendum = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(clauseChangeSummary)) {
      setFeedback({ type: 'error', text: 'Corrigendum summary must not contain personal data.' });
      return;
    }
    try {
      const res = recordTenderCorrigendum({
        tenderId: activeTenderId,
        revisedClosingDate,
        clauseChangeSummary,
        corrigendumSourceUrl,
        actor: { role: actorRole },
        tenders: initialTenders,
      });
      setClauseChangeSummary('');
      setRevisedClosingDate('');
      setCorrigendumSourceUrl('');
      setFeedback({
        type: 'success',
        text: `Recorded corrigendum v${res.version.version} for "${res.tenderId}" (${res.notifiedSubscribers} subscriber(s) notified).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Corrigendum update denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Public Procurement &amp; Tender Change Watchlist
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Monitor official tender notices, versioned corrigenda, and closing-date extensions with
          factual field diffs and cited source documents. No automated bidder scoring or allegations.
        </p>
      </header>

      <section
        aria-label="Watchlist filters"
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
          <label htmlFor="tw-search" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Search tenders
          </label>
          <input
            id="tw-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Ref number, title, authority..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="tw-jur" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Jurisdiction
          </label>
          <select
            id="tw-jur"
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
          <label htmlFor="tw-handle" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Opaque subscriber handle (no PII)
          </label>
          <input
            id="tw-handle"
            type="text"
            value={subscriberHandle}
            onChange={(e) => setSubscriberHandle(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="tw-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Role (for corrigendum)
          </label>
          <select
            id="tw-role"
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
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {alerts.length > 0 && (
        <section aria-label="Deadline change alerts" style={{ marginBottom: '1rem', padding: '0.85rem', borderRadius: '0.65rem', backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}>
          <strong>Watchlist Alerts ({alerts.length}):</strong>
          <ul style={{ margin: '0.3rem 0 0 0', paddingLeft: '1.2rem', fontSize: '0.84rem' }}>
            {alerts.map((a) => (
              <li key={a.alertId}>{a.message}</li>
            ))}
          </ul>
        </section>
      )}

      {!error && items.length === 0 ? (
        <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.5rem 0' }}>No tenders matched your watchlist filters.</p>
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
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', marginBottom: '1.5rem' }}>
          {items.map((item) => {
            const safeUrl = safeHttpUrl(item.latestVersion.sourceUrl);
            return (
              <article
                key={item.tenderId}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <strong>
                    {item.tenderRefNumber} — {item.title}
                  </strong>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    v{item.latestVersion.version} · Closing: {item.latestVersion.closingDate}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '0.25rem' }}>
                  Authority: {item.authority} · Jurisdiction: {item.jurisdiction} · Effective:{' '}
                  {item.latestVersion.effectiveDate} · Last Verified: {item.latestVersion.lastVerified}
                  {safeUrl && (
                    <>
                      {' · '}
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                        Official Notice
                      </a>
                    </>
                  )}
                </div>
                {item.latestVersion.diffs.length > 0 && (
                  <ul style={{ margin: '0.4rem 0', paddingLeft: '1.2rem', fontSize: '0.82rem' }}>
                    {item.latestVersion.diffs.map((d) => (
                      <li key={d.field}>
                        <code>{d.field}</code>: {String(d.before)} → {String(d.after)}
                      </li>
                    ))}
                  </ul>
                )}
                <div style={{ marginTop: '0.5rem' }}>
                  <button type="button" onClick={() => handleSubscribe(item.tenderId)}>
                    Watch Tender Changes
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {items.length > 0 && (
        <section
          aria-label="Publish official corrigendum"
          style={{
            padding: '1.25rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
          }}
        >
          <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>Record Official Corrigendum (Staff Only)</h2>
          <form onSubmit={handlePublishCorrigendum} style={{ display: 'grid', gap: '0.65rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.65rem' }}>
              <div>
                <label htmlFor="tw-corr-tender" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                  Tender
                </label>
                <select
                  id="tw-corr-tender"
                  value={activeTenderId}
                  onChange={(e) => setSelectedTenderId(e.target.value)}
                  style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                >
                  {items.map((i) => (
                    <option key={i.tenderId} value={i.tenderId}>
                      {i.tenderRefNumber}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tw-corr-date" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                  Revised closing date (optional)
                </label>
                <input
                  id="tw-corr-date"
                  type="date"
                  value={revisedClosingDate}
                  onChange={(e) => setRevisedClosingDate(e.target.value)}
                  style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                />
              </div>
              <div>
                <label htmlFor="tw-corr-url" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                  Official corrigendum URL (required)
                </label>
                <input
                  id="tw-corr-url"
                  type="url"
                  value={corrigendumSourceUrl}
                  onChange={(e) => setCorrigendumSourceUrl(e.target.value)}
                  placeholder="https://gem.gov.in/..."
                  style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="tw-corr-summary" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Factual clause change summary (min 5 chars, no PII)
              </label>
              <input
                id="tw-corr-summary"
                type="text"
                value={clauseChangeSummary}
                onChange={(e) => setClauseChangeSummary(e.target.value)}
                placeholder="e.g., Extended bid submission deadline by 14 days via Corrigendum II."
                style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                required
              />
            </div>
            <div>
              <button type="submit">Publish Corrigendum &amp; Notify Watchers</button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
