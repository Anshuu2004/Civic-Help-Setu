import { useState, useMemo } from 'react';
import {
  VALID_VERIFICATION_STATUSES,
  listWardPublicWorks,
  generateDownloadableWardSummary,
  submitCommunityWorkVerification,
  hasForbiddenPII,
} from '../services/wardWorksBudgetOutcomeService';
import { safeHttpUrl } from '../utils/safeContent';

export default function WardWorksExplorerWorkspace() {
  const [wardFilter, setWardFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [verifyWorkId, setVerifyWorkId] = useState('');
  const [verifyStatus, setVerifyStatus] = useState(VALID_VERIFICATION_STATUSES[0]);
  const [observation, setObservation] = useState('');
  const [summaryText, setSummaryText] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { works, error } = useMemo(() => {
    void refreshNonce;
    try {
      return {
        works: listWardPublicWorks({ ward: wardFilter, search: searchQuery }),
        error: null,
      };
    } catch (err) {
      return { works: [], error: err.message || 'Unable to load ward public works ledger.' };
    }
  }, [wardFilter, searchQuery, refreshNonce]);

  const wards = useMemo(() => {
    const all = listWardPublicWorks();
    return ['all', ...Array.from(new Set(all.map((w) => w.ward)))];
  }, []);

  const activeVerifyWorkId = verifyWorkId || works[0]?.workId || '';
  const reload = () => setRefreshNonce((n) => n + 1);

  const handleVerifySubmit = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(observation)) {
      setFeedback({
        type: 'error',
        text: 'Verification must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.',
      });
      return;
    }

    try {
      const created = submitCommunityWorkVerification({
        workId: activeVerifyWorkId,
        status: verifyStatus,
        observation,
      });
      setObservation('');
      setFeedback({
        type: 'success',
        text: `Recorded community verification "${created.verificationId}" (marked separately from official ledger).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to submit verification.' });
    }
  };

  const handleGenerateSummary = () => {
    const res = generateDownloadableWardSummary({ ward: wardFilter });
    setSummaryText(res.textSummary);
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Ward Public Works Budget-to-Outcome Explorer
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Connect ward-wise sanctioned budgets, tender/work-order sources, SHA-256 document hashes,
          and milestones with community verification. Non-comparable spend scopes are never mixed.
        </p>
      </header>

      <section
        aria-label="Ward works filters"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label htmlFor="ww-search" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Search works or tenders
          </label>
          <input
            id="ww-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Work ID, title, tender ref..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="ww-ward" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Ward
          </label>
          <select
            id="ww-ward"
            value={wardFilter}
            onChange={(e) => setWardFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            {wards.map((w) => (
              <option key={w} value={w}>
                {w === 'all' ? 'All wards' : w}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button type="button" onClick={handleGenerateSummary}>
            Generate Downloadable Ward Summary
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {!error && works.length === 0 && (
        <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0' }}>No public works matched your ward or search filters.</p>
          <button
            type="button"
            onClick={() => {
              setWardFilter('all');
              setSearchQuery('');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!error && works.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
          {works.map((w) => {
            const safeUrl = safeHttpUrl(w.sourceUrl);
            return (
              <article
                key={w.workId}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <strong>
                    {w.workId} — {w.title}
                  </strong>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0369a1' }}>
                    Official Ledger · {w.ward}
                  </span>
                </div>

                <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '0.3rem' }}>
                  Tender: {w.tenderRef} · Work Order: {w.workOrderRef} · Published: {w.publicationDate} ·
                  Last Verified: {w.lastVerified}
                  {safeUrl && (
                    <>
                      {' · '}
                      <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                        Official Source
                      </a>
                    </>
                  )}
                </div>

                <div style={{ fontSize: '0.78rem', color: '#334155', marginTop: '0.2rem' }}>
                  Document Hash (SHA-256): <code>{w.documentHash}</code>
                </div>

                <div
                  style={{
                    marginTop: '0.5rem',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '0.5rem',
                    backgroundColor: w.spendSummary.comparable ? '#f0fdf4' : '#fffbeb',
                    fontSize: '0.84rem',
                  }}
                >
                  {w.spendSummary.comparable ? (
                    <span>
                      <strong>Comparable Spend:</strong> Sanctioned INR{' '}
                      {w.spendSummary.sanctionedAmountInr.toLocaleString('en-IN')} vs Reported Spend INR{' '}
                      {w.spendSummary.reportedSpendInr.toLocaleString('en-IN')} (
                      {w.spendSummary.utilizationPercent}%)
                    </span>
                  ) : (
                    <span>
                      <strong>Spend Comparison Omitted:</strong> {w.spendSummary.notice}
                    </span>
                  )}
                </div>

                <ul style={{ margin: '0.5rem 0 0 0', paddingLeft: '1.25rem', fontSize: '0.83rem' }}>
                  {w.milestones.map((m) => (
                    <li key={m.step}>
                      {m.title} — <strong>{m.status}</strong>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      )}

      {summaryText && (
        <section
          aria-label="Downloadable ward summary"
          style={{
            padding: '1rem',
            borderRadius: '0.75rem',
            border: '1px solid #cbd5e1',
            backgroundColor: '#f8fafc',
            marginBottom: '1.25rem',
          }}
        >
          <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>Downloadable Ward Summary</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem', margin: 0 }}>{summaryText}</pre>
        </section>
      )}

      {works.length > 0 && (
        <section
          aria-label="Community milestone verification"
          style={{
            padding: '1.25rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
          }}
        >
          <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>
            Submit Community Verification (User-Entered)
          </h2>
          <form onSubmit={handleVerifySubmit} style={{ display: 'grid', gap: '0.65rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.65rem' }}>
              <div>
                <label htmlFor="ww-ver-work" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                  Public work
                </label>
                <select
                  id="ww-ver-work"
                  value={activeVerifyWorkId}
                  onChange={(e) => setVerifyWorkId(e.target.value)}
                  style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                >
                  {works.map((w) => (
                    <option key={w.workId} value={w.workId}>
                      {w.workId}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ww-ver-status" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                  Observed outcome
                </label>
                <select
                  id="ww-ver-status"
                  value={verifyStatus}
                  onChange={(e) => setVerifyStatus(e.target.value)}
                  style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                >
                  {VALID_VERIFICATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="ww-ver-obs" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Field observation (5-300 chars, no PII)
              </label>
              <input
                id="ww-ver-obs"
                type="text"
                value={observation}
                onChange={(e) => setObservation(e.target.value)}
                placeholder="Describe visible work progress on site..."
                style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
                required
              />
            </div>
            <div>
              <button type="submit">Submit Community Verification</button>
            </div>
          </form>
        </section>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            marginTop: '1rem',
            backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: feedback.type === 'error' ? '#b91c1c' : '#166534',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
          }}
        >
          {feedback.text}
        </div>
      )}
    </main>
  );
}
