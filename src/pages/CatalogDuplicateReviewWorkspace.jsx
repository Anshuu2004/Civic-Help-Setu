import { useState, useMemo } from 'react';
import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  hasForbiddenPII,
} from '../services/catalogDuplicateReviewService';
import { REVIEW_STATUS, DEFAULT_SIMILARITY_THRESHOLD } from '../services/duplicateServiceDetector';
import { safeHttpUrl } from '../utils/safeContent';

export default function CatalogDuplicateReviewWorkspace({ initialServices = null }) {
  const [threshold, setThreshold] = useState(DEFAULT_SIMILARITY_THRESHOLD);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [actorRole, setActorRole] = useState('maintainer');
  const [notesByPair, setNotesByPair] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { candidates, error } = useMemo(() => {
    void refreshNonce;
    try {
      const results = listDuplicateReviewCandidates({
        services: initialServices,
        threshold,
        statusFilter,
        jurisdiction: jurisdictionFilter,
        search: searchQuery,
      });
      return { candidates: results, error: null };
    } catch (err) {
      return {
        candidates: [],
        error: err.message || 'Unable to scan service catalog for duplicate candidates.',
      };
    }
  }, [initialServices, threshold, statusFilter, jurisdictionFilter, searchQuery, refreshNonce]);

  const loading = false;
  const loadCandidates = () => setRefreshNonce((n) => n + 1);

  const jurisdictions = useMemo(() => {
    const set = new Set(['all']);
    candidates.forEach((c) => {
      if (c.serviceA?.jurisdiction) set.add(c.serviceA.jurisdiction);
      if (c.serviceB?.jurisdiction) set.add(c.serviceB.jurisdiction);
    });
    return Array.from(set);
  }, [candidates]);

  const handleDecision = (candidate, decision) => {
    setFeedback(null);
    const note = notesByPair[candidate.pairId] || '';
    if (hasForbiddenPII(note)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in reviewer notes.',
      });
      return;
    }

    try {
      const result = submitDuplicateReviewDecision({
        pairId: candidate.pairId,
        decision,
        notes: note,
        jurisdiction: candidate.serviceA?.jurisdiction || null,
        actor: { role: actorRole },
      });
      setFeedback({
        type: 'success',
        text: `Recorded "${result.status}" for ${candidate.serviceA.title} vs ${candidate.serviceB.title}. Catalog records remain unchanged.`,
      });
      loadCandidates();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to record duplicate review decision.',
      });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Service Catalog Duplicate-Candidate Review Tool
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Inspect side-by-side candidate pairs, verify official source context, and record auditable review
          decisions without auto-deleting or auto-merging catalog entries.
        </p>
      </header>

      <section
        aria-label="Duplicate review filters"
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
          <label htmlFor="dup-search" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Search services
          </label>
          <input
            id="dup-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Title, department, jurisdiction..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="dup-threshold" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Similarity threshold: {Math.round(threshold * 100)}%
          </label>
          <input
            id="dup-threshold"
            type="range"
            min="0.3"
            max="0.95"
            step="0.05"
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            style={{ width: '100%', marginTop: '0.5rem' }}
          />
        </div>

        <div>
          <label htmlFor="dup-status" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Review status
          </label>
          <select
            id="dup-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="ALL">All candidates</option>
            <option value={REVIEW_STATUS.PENDING}>Pending</option>
            <option value={REVIEW_STATUS.CONFIRMED_DUPLICATE}>Confirmed Duplicate</option>
            <option value={REVIEW_STATUS.MARKED_DISTINCT}>Marked Distinct</option>
          </select>
        </div>

        <div>
          <label htmlFor="dup-jurisdiction" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Jurisdiction
          </label>
          <select
            id="dup-jurisdiction"
            value={jurisdictionFilter}
            onChange={(e) => setJurisdictionFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            {jurisdictions.map((jur) => (
              <option key={jur} value={jur}>
                {jur === 'all' ? 'All jurisdictions' : jur}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="dup-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Reviewer role
          </label>
          <select
            id="dup-role"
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

      {loading && (
        <div role="status" aria-live="polite" style={{ padding: '2rem', textAlign: 'center' }}>
          Scanning service catalog for duplicate candidates...
        </div>
      )}

      {!loading && error && (
        <div role="alert" style={{ padding: '1.25rem', border: '1px solid #fecaca', borderRadius: '0.75rem' }}>
          <p style={{ margin: '0 0 0.75rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={loadCandidates}>
            Retry Scan
          </button>
        </div>
      )}

      {!loading && !error && candidates.length === 0 && (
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
            No duplicate candidates matched your current threshold or filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setThreshold(0.5);
              setStatusFilter('ALL');
              setSearchQuery('');
              setJurisdictionFilter('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      )}

      {!loading && !error && candidates.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {candidates.map((candidate) => {
            const urlA = safeHttpUrl(candidate.serviceA?.officialUrl);
            const urlB = safeHttpUrl(candidate.serviceB?.officialUrl);
            return (
              <article
                key={candidate.pairId}
                style={{
                  border: '1px solid var(--color-border, #e2e8f0)',
                  borderRadius: '0.75rem',
                  padding: '1rem',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <strong>
                    Similarity: {Math.round((candidate.similarity?.score || 0) * 100)}% ({candidate.reviewStatus})
                  </strong>
                  <span style={{ fontSize: '0.85rem', color: '#475569' }}>
                    Reasons: {candidate.similarity?.reasons?.join(', ') || 'Multi-field match'}
                  </span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: '0.75rem',
                    marginTop: '0.75rem',
                  }}
                >
                  {[
                    { label: 'Record A', svc: candidate.serviceA, safeUrl: urlA },
                    { label: 'Record B', svc: candidate.serviceB, safeUrl: urlB },
                  ].map(({ label, svc, safeUrl }) => (
                    <div
                      key={svc.id}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '0.5rem',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>{label}</div>
                      <div style={{ fontWeight: 600 }}>{svc.title}</div>
                      <div style={{ fontSize: '0.85rem' }}>
                        Dept: {svc.department || 'Unspecified'} · Jurisdiction: {svc.jurisdiction || 'National'}
                      </div>
                      {svc.lastVerified && (
                        <div style={{ fontSize: '0.8rem', color: '#334155' }}>
                          Verified: {svc.lastVerified}
                        </div>
                      )}
                      {safeUrl && (
                        <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>
                          Official Source
                        </a>
                      )}
                    </div>
                  ))}
                </div>

                {candidate.canonicalRecommendation && (
                  <p style={{ fontSize: '0.85rem', margin: '0.75rem 0 0.5rem 0', color: '#1e293b' }}>
                    <strong>Recommended canonical record:</strong>{' '}
                    {candidate.canonicalRecommendation.recommendedTitle} (
                    {candidate.canonicalRecommendation.rationale.join('; ') || 'Higher metadata completeness'})
                  </p>
                )}

                <div style={{ marginTop: '0.5rem' }}>
                  <label htmlFor={`note-${candidate.pairId}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    Reviewer notes (no personal data)
                  </label>
                  <input
                    id={`note-${candidate.pairId}`}
                    type="text"
                    value={notesByPair[candidate.pairId] || ''}
                    onChange={(e) =>
                      setNotesByPair((prev) => ({ ...prev, [candidate.pairId]: e.target.value }))
                    }
                    placeholder="Reason for duplicate confirmation or distinction..."
                    style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <button
                    type="button"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.CONFIRMED_DUPLICATE)}
                  >
                    Confirm Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.MARKED_DISTINCT)}
                  >
                    Mark Distinct
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.PENDING)}
                  >
                    Reset Pending
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
