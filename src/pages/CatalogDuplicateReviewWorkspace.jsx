import { useState, useMemo } from 'react';
import {
  listDuplicateReviewCandidates,
  submitDuplicateReviewDecision,
  mergeDuplicateRecords,
  previewDuplicateMerge,
  hasForbiddenPII,
  reviewerFromUser,
} from '../services/catalogDuplicateReviewService';
import {
  REVIEW_STATUS,
  DEFAULT_SIMILARITY_THRESHOLD,
  extractTitleText,
  extractJurisdictionText,
  extractOfficialUrls,
} from '../services/duplicateServiceDetector';
import { safeHttpUrl } from '../utils/safeContent';
import { useAuth } from '../context/AuthContext';

export default function CatalogDuplicateReviewWorkspace({ initialServices = null }) {
  const [threshold, setThreshold] = useState(DEFAULT_SIMILARITY_THRESHOLD);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  // The reviewer is the signed-in account, never a role picked on the page (#1973).
  const { user } = useAuth();
  const reviewer = reviewerFromUser(user);
  const canDecide = reviewer?.role === 'admin';
  const [notesByPair, setNotesByPair] = useState({});
  const [primaryByPair, setPrimaryByPair] = useState({});
  const [previewPairId, setPreviewPairId] = useState(null);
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
      const jA = extractJurisdictionText(c.serviceA);
      const jB = extractJurisdictionText(c.serviceB);
      if (jA) set.add(jA);
      if (jB) set.add(jB);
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
        jurisdiction: extractJurisdictionText(candidate.serviceA),
        actor: reviewer,
        confirmed: true,
      });
      setPreviewPairId(null);
      setFeedback({
        type: 'success',
        text: `Recorded "${result.status}" for ${extractTitleText(candidate.serviceA)} vs ${extractTitleText(candidate.serviceB)}. Catalog records remain unchanged.`,
      });
      loadCandidates();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to record duplicate review decision.',
      });
    }
  };

  const handleMergeConfirm = (candidate) => {
    setFeedback(null);
    const note = notesByPair[candidate.pairId] || '';
    if (hasForbiddenPII(note)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in reviewer notes.',
      });
      return;
    }

    const primaryId =
      primaryByPair[candidate.pairId] ||
      candidate.canonicalRecommendation?.recommendedCanonicalId ||
      candidate.serviceA?.id;
    const secondaryId = primaryId === candidate.serviceA?.id ? candidate.serviceB?.id : candidate.serviceA?.id;

    if (!primaryId || !secondaryId) {
      setFeedback({
        type: 'error',
        text: 'Both records must have a stable record ID before they can be merged.',
      });
      return;
    }

    try {
      const result = mergeDuplicateRecords({
        pairId: candidate.pairId,
        primaryId,
        secondaryId,
        services: initialServices,
        notes: note,
        jurisdiction: extractJurisdictionText(candidate.serviceA),
        actor: reviewer,
        confirmed: true,
        persistToCatalog: !Array.isArray(initialServices),
      });
      setPreviewPairId(null);
      setFeedback({
        type: 'success',
        text: `Merged "${secondaryId}" into "${primaryId}" with ${result.preservedSources.length} source attribution(s) preserved and ${result.relinkedReportCount} feedback report(s) consolidated. No records were deleted.`,
      });
      loadCandidates();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Failed to merge duplicate records.',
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
          Inspect side-by-side candidate pairs using stable identifiers and matching fields, verify official source
          attribution, and require an explicit human decision before merging or retaining records (never auto-deleted).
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
            placeholder="ID, title, department, jurisdiction..."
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
            <option value={REVIEW_STATUS.MARKED_DISTINCT}>Marked Distinct (Retained)</option>
            <option value={REVIEW_STATUS.MERGED}>Merged (Archived Duplicate)</option>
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
          <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>Reviewer</span>
          <p id="dup-reviewer" style={{ margin: '0.35rem 0 0', fontSize: '0.85rem' }}>
            {canDecide
              ? `${user.username || user.fullName || 'Signed-in admin'} (admin)`
              : 'Read-only: only a signed-in admin can record decisions or merge records.'}
          </p>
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
            const urlA = safeHttpUrl(extractOfficialUrls(candidate.serviceA)[0]);
            const urlB = safeHttpUrl(extractOfficialUrls(candidate.serviceB)[0]);
            const chosenPrimaryId =
              primaryByPair[candidate.pairId] ||
              candidate.canonicalRecommendation?.recommendedCanonicalId ||
              candidate.serviceA?.id ||
              '';
            const chosenSecondaryId =
              chosenPrimaryId === candidate.serviceA?.id ? candidate.serviceB?.id : candidate.serviceA?.id;
            const isPreviewingMerge = previewPairId === candidate.pairId;
            let mergePreview = null;
            if (isPreviewingMerge && chosenPrimaryId && chosenSecondaryId) {
              try {
                mergePreview = previewDuplicateMerge({
                  primaryId: chosenPrimaryId,
                  secondaryId: chosenSecondaryId,
                  services: initialServices,
                });
              } catch {
                mergePreview = null;
              }
            }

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
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                    <strong>
                      Similarity: {Math.round((candidate.similarity?.score || 0) * 100)}% ({candidate.reviewStatus})
                    </strong>
                    {candidate.similarity?.matchedIdentifiers?.length > 0 && (
                      <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.45rem', borderRadius: '0.25rem', backgroundColor: '#ede9fe', color: '#5b21b6', fontWeight: 600 }}>
                        Identifier match: {candidate.similarity.matchedIdentifiers.join(', ')}
                      </span>
                    )}
                    {candidate.similarity?.hasMissingIdentifier && (
                      <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.45rem', borderRadius: '0.25rem', backgroundColor: '#fef3c7', color: '#92400e', fontWeight: 600 }}>
                        Missing stable ID warning
                      </span>
                    )}
                  </div>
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
                    {
                      label: 'Record A',
                      svc: candidate.serviceA,
                      safeUrl: urlA,
                      feedbackCount: candidate.feedbackCounts?.serviceA || 0,
                    },
                    {
                      label: 'Record B',
                      svc: candidate.serviceB,
                      safeUrl: urlB,
                      feedbackCount: candidate.feedbackCounts?.serviceB || 0,
                    },
                  ].map(({ label, svc, safeUrl, feedbackCount }, idx) => (
                    <div
                      key={svc.id || `${label}-${idx}`}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '0.5rem',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>
                        <span>{label} (ID: {svc.id || 'Missing'})</span>
                        <span>Feedback reports: {feedbackCount}</span>
                      </div>
                      <div style={{ fontWeight: 600 }}>{extractTitleText(svc)}</div>
                      <div style={{ fontSize: '0.85rem' }}>
                        Dept: {svc.department || 'Unspecified'} · Jurisdiction: {extractJurisdictionText(svc)}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#334155' }}>
                        Attribution: {svc.attribution || svc.source || svc.sourceUrl || 'Not recorded'}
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

                {Array.isArray(candidate.fieldComparison) && candidate.fieldComparison.length > 0 && (
                  <div style={{ marginTop: '0.75rem', overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f8fafc', textAlign: 'left' }}>
                          <th style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid #e2e8f0' }}>Field</th>
                          <th style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid #e2e8f0' }}>Record A</th>
                          <th style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid #e2e8f0' }}>Record B</th>
                          <th style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid #e2e8f0' }}>Comparison</th>
                        </tr>
                      </thead>
                      <tbody>
                        {candidate.fieldComparison.map((row) => (
                          <tr key={row.field} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.35rem 0.6rem', fontWeight: 600 }}>{row.label}</td>
                            <td style={{ padding: '0.35rem 0.6rem' }}>{row.valueA}</td>
                            <td style={{ padding: '0.35rem 0.6rem' }}>{row.valueB}</td>
                            <td style={{ padding: '0.35rem 0.6rem', color: row.matches ? '#15803d' : '#b45309', fontWeight: 600 }}>
                              {row.matches ? 'Matches' : 'Differs'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {candidate.canonicalRecommendation && (
                  <p style={{ fontSize: '0.85rem', margin: '0.75rem 0 0.5rem 0', color: '#1e293b' }}>
                    <strong>Recommended canonical record:</strong>{' '}
                    {candidate.canonicalRecommendation.recommendedTitle} (
                    {candidate.canonicalRecommendation.rationale.join('; ') || 'Higher metadata completeness'})
                  </p>
                )}

                <div style={{ marginTop: '0.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.5rem' }}>
                  <div>
                    <label htmlFor={`primary-${candidate.pairId}`} style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                      Primary record to retain on merge
                    </label>
                    <select
                      id={`primary-${candidate.pairId}`}
                      value={chosenPrimaryId}
                      onChange={(e) =>
                        setPrimaryByPair((prev) => ({ ...prev, [candidate.pairId]: e.target.value }))
                      }
                      style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                    >
                      <option value={candidate.serviceA?.id || ''}>
                        Record A: {extractTitleText(candidate.serviceA)} ({candidate.serviceA?.id || 'missing ID'})
                      </option>
                      <option value={candidate.serviceB?.id || ''}>
                        Record B: {extractTitleText(candidate.serviceB)} ({candidate.serviceB?.id || 'missing ID'})
                      </option>
                    </select>
                  </div>
                  <div>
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
                      placeholder="Reason for duplicate confirmation, merge, or dismissal..."
                      style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <button
                    type="button"
                    disabled={!canDecide || !candidate.serviceA?.id || !candidate.serviceB?.id || candidate.reviewStatus === REVIEW_STATUS.MERGED}
                    onClick={() => setPreviewPairId(isPreviewingMerge ? null : candidate.pairId)}
                  >
                    Preview Merge &amp; Attribution
                  </button>
                  <button
                    type="button"
                    disabled={!canDecide}
                    aria-describedby="dup-reviewer"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.CONFIRMED_DUPLICATE)}
                  >
                    Confirm Duplicate
                  </button>
                  <button
                    type="button"
                    disabled={!canDecide}
                    aria-describedby="dup-reviewer"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.MARKED_DISTINCT)}
                  >
                    Mark Distinct
                  </button>
                  <button
                    type="button"
                    disabled={!canDecide}
                    aria-describedby="dup-reviewer"
                    onClick={() => handleDecision(candidate, REVIEW_STATUS.PENDING)}
                  >
                    Reset Pending
                  </button>
                </div>

                {isPreviewingMerge && mergePreview && (
                  <div
                    role="region"
                    aria-label="Merge confirmation preview"
                    style={{
                      marginTop: '0.75rem',
                      padding: '0.75rem',
                      borderRadius: '0.5rem',
                      backgroundColor: '#eff6ff',
                      border: '1px solid #bfdbfe',
                    }}
                  >
                    <p style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem' }}>
                      Confirming merge keeps <strong>{mergePreview.primaryId}</strong> active, archives{' '}
                      <strong>{mergePreview.secondaryId}</strong> (never deleted), preserves{' '}
                      <strong>{mergePreview.preservedSources.length}</strong> official source(s), and consolidates{' '}
                      <strong>{mergePreview.relinkableFeedbackCount}</strong> correction feedback report(s).
                    </p>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button type="button" disabled={!canDecide} onClick={() => handleMergeConfirm(candidate)}>
                        Confirm Human-Reviewed Merge
                      </button>
                      <button type="button" onClick={() => setPreviewPairId(null)}>
                        Cancel Merge
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
