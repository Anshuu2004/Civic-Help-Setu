import { useState, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  XCircle,
  Sliders,
  ExternalLink,
  ShieldCheck,
  Search,
  RotateCcw,
  Sparkles,
  GitMerge,
  KeyRound,
} from 'lucide-react';
import {
  findDuplicateCandidates,
  setPairReviewStatus,
  extractTitleText,
  extractDescriptionText,
  extractJurisdictionText,
  extractOfficialUrls,
  REVIEW_STATUS,
  DEFAULT_SIMILARITY_THRESHOLD,
} from '../../services/duplicateServiceDetector';
import {
  countCorrectionFeedbackByService,
  mergeDuplicateRecords,
  previewDuplicateMerge,
} from '../../services/catalogDuplicateReviewService';
import { safeHttpUrl } from '../../utils/safeContent';

export default function DuplicateServiceDetectorPanel({ services = [], onRefresh }) {
  const [threshold, setThreshold] = useState(DEFAULT_SIMILARITY_THRESHOLD);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [notesByPair, setNotesByPair] = useState({});
  const [primarySelectionByPair, setPrimarySelectionByPair] = useState({});
  const [pendingMergePairId, setPendingMergePairId] = useState(null);
  const [feedbackMsg, setFeedbackMsg] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const feedbackCounts = useMemo(() => {
    void refreshTick;
    return countCorrectionFeedbackByService();
  }, [refreshTick]);

  // Compute duplicate candidates dynamically
  const candidates = useMemo(() => {
    void refreshTick;
    return findDuplicateCandidates(services, {
      threshold,
      statusFilter,
    });
  }, [services, threshold, statusFilter, refreshTick]);

  // Filter candidates by search term
  const filteredCandidates = useMemo(() => {
    if (!searchQuery.trim()) return candidates;
    const q = searchQuery.toLowerCase();
    return candidates.filter((c) => {
      const titleA = extractTitleText(c.serviceA).toLowerCase();
      const titleB = extractTitleText(c.serviceB).toLowerCase();
      const deptA = (c.serviceA.department || '').toLowerCase();
      const deptB = (c.serviceB.department || '').toLowerCase();
      const idA = (c.serviceA.id || '').toLowerCase();
      const idB = (c.serviceB.id || '').toLowerCase();
      return (
        titleA.includes(q) ||
        titleB.includes(q) ||
        deptA.includes(q) ||
        deptB.includes(q) ||
        idA.includes(q) ||
        idB.includes(q)
      );
    });
  }, [candidates, searchQuery]);

  const handleStatusChange = (pairId, newStatus) => {
    const note = notesByPair[pairId] || '';
    const success = setPairReviewStatus(
      pairId,
      newStatus,
      note,
      'Administrator'
    );
    if (success) {
      setPendingMergePairId(null);
      setFeedbackMsg({
        type: 'success',
        text: `Pair updated to "${newStatus.replace(/_/g, ' ')}". No catalogue records were deleted or altered.`,
      });
      setRefreshTick((t) => t + 1);
      if (onRefresh) onRefresh();
    }
  };

  const handleConfirmMerge = (candidate) => {
    const { pairId, serviceA, serviceB } = candidate;
    const chosenPrimaryId = primarySelectionByPair[pairId] || serviceA.id;
    const secondaryId = chosenPrimaryId === serviceA.id ? serviceB.id : serviceA.id;

    if (!serviceA.id || !serviceB.id) {
      setFeedbackMsg({
        type: 'error',
        text: 'Both records must have a stable ID before merging. Assign an ID or dismiss as distinct.',
      });
      return;
    }

    try {
      const result = mergeDuplicateRecords({
        pairId,
        primaryId: chosenPrimaryId,
        secondaryId,
        services,
        notes: notesByPair[pairId] || '',
        jurisdiction: extractJurisdictionText(serviceA),
        actor: { role: 'admin' },
        confirmed: true,
        persistToCatalog: true,
      });

      setPendingMergePairId(null);
      setFeedbackMsg({
        type: 'success',
        text: `Merged "${secondaryId}" into "${chosenPrimaryId}". Preserved ${result.preservedSources.length} source attribution(s), consolidated ${result.relinkedReportCount} correction feedback item(s), and archived duplicate without deleting records.`,
      });
      setRefreshTick((t) => t + 1);
      if (onRefresh) onRefresh();
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text: err.message || 'Merge could not be completed.',
      });
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case REVIEW_STATUS.CONFIRMED_DUPLICATE:
        return (
          <span style={{ backgroundColor: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
            Confirmed Duplicate
          </span>
        );
      case REVIEW_STATUS.MARKED_DISTINCT:
        return (
          <span style={{ backgroundColor: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
            Marked Distinct (Retained)
          </span>
        );
      case REVIEW_STATUS.MERGED:
        return (
          <span style={{ backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
            Merged (Archived Duplicate)
          </span>
        );
      default:
        return (
          <span style={{ backgroundColor: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
            Review Pending
          </span>
        );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header & Policy Notice */}
      <div style={{ backgroundColor: 'var(--color-surface, #ffffff)', border: '1px solid var(--color-border, #e2e8f0)', borderRadius: '0.75rem', padding: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
          <Sparkles style={{ width: '1.4rem', height: '1.4rem', color: 'var(--color-primary, #2563eb)' }} />
          <h2 style={{ fontSize: '1.25rem', fontWeight: '700', margin: 0 }}>
            Duplicate & Near-Duplicate Service Detector
          </h2>
        </div>
        <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary, #64748b)', margin: '0 0 0.75rem 0' }}>
          Flags overlapping civic service directory entries using stable identifiers and multi-field matching so maintainers can compare key fields side-by-side before deciding to merge or retain them.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.65rem 0.85rem', backgroundColor: '#f8fafc', borderLeft: '4px solid #3b82f6', borderRadius: '0.35rem', fontSize: '0.8125rem', color: '#334155' }}>
          <ShieldCheck style={{ width: '1.1rem', height: '1.1rem', color: '#2563eb', flexShrink: 0 }} />
          <span>
            <strong>Safety Guardrail:</strong> The detector is strictly advisory. It will never auto-delete, auto-merge, or modify services without explicit administrative review and confirmation. Merges archive the secondary entry and preserve all source attributions and feedback references.
          </span>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'var(--color-surface, #ffffff)', border: '1px solid var(--color-border, #e2e8f0)', borderRadius: '0.75rem', padding: '1rem' }}>
        {/* Search */}
        <div style={{ position: 'relative', minWidth: '240px', flex: 1 }}>
          <Search style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', width: '1rem', height: '1rem', color: '#94a3b8' }} />
          <input
            type="text"
            placeholder="Filter by ID, title, or department..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '100%', padding: '0.5rem 0.75rem 0.5rem 2.2rem', borderRadius: '0.375rem', border: '1px solid var(--color-border, #cbd5e1)', fontSize: '0.875rem' }}
          />
        </div>

        {/* Threshold Slider */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Sliders style={{ width: '1rem', height: '1rem', color: '#64748b' }} />
          <label htmlFor="dup-threshold" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text, #1e293b)' }}>
            Sensitivity Threshold: {Math.round(threshold * 100)}%
          </label>
          <input
            id="dup-threshold"
            type="range"
            min="0.40"
            max="0.95"
            step="0.05"
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value))}
            style={{ width: '120px', cursor: 'pointer' }}
          />
        </div>

        {/* Review Status Tabs */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', backgroundColor: '#f1f5f9', padding: '0.25rem', borderRadius: '0.5rem' }}>
          {['ALL', 'PENDING', 'CONFIRMED_DUPLICATE', 'MARKED_DISTINCT', 'MERGED'].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              style={{
                border: 'none',
                background: statusFilter === status ? '#ffffff' : 'transparent',
                fontWeight: statusFilter === status ? 600 : 500,
                color: statusFilter === status ? '#0f172a' : '#64748b',
                padding: '0.35rem 0.65rem',
                borderRadius: '0.375rem',
                fontSize: '0.75rem',
                cursor: 'pointer',
                boxShadow: statusFilter === status ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              {status.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </div>

      {feedbackMsg && (
        <div role={feedbackMsg.type === 'error' ? 'alert' : 'status'} style={{ padding: '0.75rem 1rem', borderRadius: '0.5rem', backgroundColor: feedbackMsg.type === 'success' ? '#f0fdf4' : '#fef2f2', border: `1px solid ${feedbackMsg.type === 'success' ? '#bbf7d0' : '#fecaca'}`, color: feedbackMsg.type === 'success' ? '#166534' : '#991b1b', fontSize: '0.875rem' }}>
          {feedbackMsg.text}
        </div>
      )}

      {/* Candidate List */}
      {filteredCandidates.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '3rem 1rem', backgroundColor: 'var(--color-surface, #ffffff)', border: '1px solid var(--color-border, #e2e8f0)', borderRadius: '0.75rem' }}>
          <CheckCircle style={{ width: '2.5rem', height: '2.5rem', color: '#16a34a', margin: '0 auto 0.75rem auto' }} />
          <h3 style={{ fontSize: '1.1rem', fontWeight: 600, margin: '0 0 0.35rem 0' }}>
            No Duplicate Candidates Found
          </h3>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary, #64748b)', margin: 0 }}>
            {statusFilter !== 'ALL'
              ? `No pairs match the "${statusFilter.replace(/_/g, ' ')}" filter at ${Math.round(threshold * 100)}% threshold.`
              : `All catalogued services appear distinct above the ${Math.round(threshold * 100)}% similarity threshold.`}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {filteredCandidates.map((candidate) => {
            const { pairId, serviceA, serviceB, similarity, fieldComparison = [], reviewStatus, reviewNotes } = candidate;
            const scorePercent = Math.round(similarity.score * 100);
            const selectedPrimaryId = primarySelectionByPair[pairId] || serviceA.id || '';
            const selectedSecondaryId = selectedPrimaryId === serviceA.id ? serviceB.id : serviceA.id;
            const showMergePreview = pendingMergePairId === pairId;
            let mergePreview = null;
            if (showMergePreview && serviceA.id && serviceB.id) {
              try {
                mergePreview = previewDuplicateMerge({
                  primaryId: selectedPrimaryId,
                  secondaryId: selectedSecondaryId,
                  services,
                });
              } catch {
                mergePreview = null;
              }
            }

            return (
              <div
                key={pairId}
                style={{
                  backgroundColor: 'var(--color-surface, #ffffff)',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  borderRadius: '0.75rem',
                  padding: '1.25rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem',
                }}
              >
                {/* Pair Header */}
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border, #f1f5f9)', paddingBottom: '0.75rem', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                    <div style={{
                      backgroundColor: similarity.confidenceLevel === 'HIGH' ? '#fee2e2' : '#fef3c7',
                      color: similarity.confidenceLevel === 'HIGH' ? '#991b1b' : '#92400e',
                      padding: '0.25rem 0.6rem',
                      borderRadius: '0.375rem',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}>
                      <AlertTriangle style={{ width: '0.9rem', height: '0.9rem' }} />
                      {scorePercent}% Similarity ({similarity.confidenceLevel})
                    </div>
                    {getStatusBadge(reviewStatus)}
                    {similarity.matchedIdentifiers?.length > 0 && (
                      <span style={{ backgroundColor: '#ede9fe', color: '#5b21b6', border: '1px solid #ddd6fe', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <KeyRound style={{ width: '0.75rem', height: '0.75rem' }} />
                        Identifier Match: {similarity.matchedIdentifiers.join(', ')}
                      </span>
                    )}
                    {similarity.hasMissingIdentifier && (
                      <span style={{ backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '0.2rem 0.5rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
                        Missing Stable ID Warning
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                    Pair ID: {pairId}
                  </span>
                </div>

                {/* Side-by-Side Comparison Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                  {[
                    { label: 'Candidate Service 1', svc: serviceA },
                    { label: 'Candidate Service 2', svc: serviceB },
                  ].map(({ label, svc }) => {
                    const urls = extractOfficialUrls(svc);
                    const safeUrl = safeHttpUrl(urls[0]);
                    const reportCount = svc.id ? (feedbackCounts[svc.id] || 0) : 0;
                    return (
                      <div key={svc.id || label} style={{ padding: '0.85rem', backgroundColor: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', gap: '0.5rem' }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                            {label} (ID: {svc.id || 'Missing'})
                          </span>
                          <span style={{ fontSize: '0.7rem', color: '#475569', backgroundColor: '#e2e8f0', padding: '0.1rem 0.4rem', borderRadius: '999px' }}>
                            Feedback: {reportCount}
                          </span>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a', marginBottom: '0.35rem' }}>
                          {extractTitleText(svc) || 'Untitled Service'}
                        </div>
                        <div style={{ fontSize: '0.8125rem', color: '#475569', marginBottom: '0.25rem' }}>
                          <strong>Dept:</strong> {svc.department || 'Not listed'}
                        </div>
                        <div style={{ fontSize: '0.8125rem', color: '#475569', marginBottom: '0.25rem' }}>
                          <strong>Jurisdiction:</strong> {extractJurisdictionText(svc)}
                        </div>
                        <div style={{ fontSize: '0.8125rem', color: '#475569', marginBottom: '0.25rem' }}>
                          <strong>Attribution:</strong> {svc.attribution || svc.source || svc.sourceUrl || 'Not recorded'}
                        </div>
                        {safeUrl && (
                          <div style={{ fontSize: '0.8125rem', color: '#2563eb', marginBottom: '0.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: '#2563eb', textDecoration: 'underline' }}>
                              Official URL <ExternalLink style={{ width: '0.75rem', height: '0.75rem' }} />
                            </a>
                          </div>
                        )}
                        <p style={{ fontSize: '0.775rem', color: '#64748b', margin: 0, maxHeight: '4.5rem', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {extractDescriptionText(svc) || 'No description provided.'}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Key Fields Side-by-Side Diff Table */}
                {fieldComparison.length > 0 && (
                  <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.775rem' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f8fafc', textAlign: 'left', color: '#475569' }}>
                          <th style={{ padding: '0.45rem 0.65rem', borderBottom: '1px solid #e2e8f0' }}>Key Field</th>
                          <th style={{ padding: '0.45rem 0.65rem', borderBottom: '1px solid #e2e8f0' }}>Candidate 1</th>
                          <th style={{ padding: '0.45rem 0.65rem', borderBottom: '1px solid #e2e8f0' }}>Candidate 2</th>
                          <th style={{ padding: '0.45rem 0.65rem', borderBottom: '1px solid #e2e8f0' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fieldComparison.map((row) => (
                          <tr key={row.field} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.4rem 0.65rem', fontWeight: 600, color: '#334155' }}>{row.label}</td>
                            <td style={{ padding: '0.4rem 0.65rem', color: '#475569' }}>{row.valueA}</td>
                            <td style={{ padding: '0.4rem 0.65rem', color: '#475569' }}>{row.valueB}</td>
                            <td style={{ padding: '0.4rem 0.65rem', fontWeight: 600, color: row.matches ? '#15803d' : '#b45309' }}>
                              {row.matches ? 'Matches' : 'Differs'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Similarity Breakdown & Reasons */}
                <div style={{ backgroundColor: '#ffffff', border: '1px solid #f1f5f9', borderRadius: '0.5rem', padding: '0.75rem' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '0.4rem' }}>
                    Match Assessment & Field Breakdown:
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.5rem' }}>
                    {similarity.matchedFields.map((f) => (
                      <span key={f} style={{ backgroundColor: '#dcfce7', color: '#166534', padding: '0.15rem 0.45rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
                        ✓ Matched {f}
                      </span>
                    ))}
                    {similarity.differingFields.map((f) => (
                      <span key={f} style={{ backgroundColor: '#fee2e2', color: '#991b1b', padding: '0.15rem 0.45rem', borderRadius: '0.25rem', fontSize: '0.75rem', fontWeight: 600 }}>
                        ✕ Differing {f}
                      </span>
                    ))}
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.775rem', color: '#475569' }}>
                    {similarity.reasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>

                {/* Primary Selection + Human Decision Merge Confirmation */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', borderTop: '1px solid var(--color-border, #f1f5f9)', paddingTop: '0.75rem' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem', flex: 1 }}>
                    <label htmlFor={`primary-select-${pairId}`} style={{ fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}>
                      Primary record to keep:
                    </label>
                    <select
                      id={`primary-select-${pairId}`}
                      value={selectedPrimaryId}
                      onChange={(e) =>
                        setPrimarySelectionByPair((prev) => ({ ...prev, [pairId]: e.target.value }))
                      }
                      style={{ padding: '0.35rem 0.5rem', borderRadius: '0.375rem', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                    >
                      <option value={serviceA.id || ''}>
                        1: {extractTitleText(serviceA)} ({serviceA.id || 'missing ID'})
                      </option>
                      <option value={serviceB.id || ''}>
                        2: {extractTitleText(serviceB)} ({serviceB.id || 'missing ID'})
                      </option>
                    </select>
                    <input
                      type="text"
                      placeholder="Maintainer review notes / merge rationale..."
                      value={notesByPair[pairId] ?? reviewNotes ?? ''}
                      onChange={(e) =>
                        setNotesByPair((prev) => ({ ...prev, [pairId]: e.target.value }))
                      }
                      style={{ flex: 1, minWidth: '200px', padding: '0.4rem 0.65rem', borderRadius: '0.375rem', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                    />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingMergePairId(showMergePreview ? null : pairId)
                      }
                      disabled={!serviceA.id || !serviceB.id || reviewStatus === REVIEW_STATUS.MERGED}
                      style={{
                        padding: '0.4rem 0.75rem',
                        borderRadius: '0.375rem',
                        backgroundColor: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: !serviceA.id || !serviceB.id ? 'not-allowed' : 'pointer',
                        opacity: !serviceA.id || !serviceB.id || reviewStatus === REVIEW_STATUS.MERGED ? 0.6 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                      }}
                    >
                      <GitMerge style={{ width: '0.85rem', height: '0.85rem' }} />
                      Review Merge
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(pairId, REVIEW_STATUS.CONFIRMED_DUPLICATE)}
                      style={{
                        padding: '0.4rem 0.75rem',
                        borderRadius: '0.375rem',
                        backgroundColor: '#ef4444',
                        color: '#ffffff',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                      }}
                    >
                      <CheckCircle style={{ width: '0.85rem', height: '0.85rem' }} />
                      Confirm Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(pairId, REVIEW_STATUS.MARKED_DISTINCT)}
                      style={{
                        padding: '0.4rem 0.75rem',
                        borderRadius: '0.375rem',
                        backgroundColor: '#10b981',
                        color: '#ffffff',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                      }}
                    >
                      <XCircle style={{ width: '0.85rem', height: '0.85rem' }} />
                      Mark Distinct
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(pairId, REVIEW_STATUS.PENDING)}
                      title="Reset to Pending"
                      style={{
                        padding: '0.4rem 0.5rem',
                        borderRadius: '0.375rem',
                        backgroundColor: '#f1f5f9',
                        color: '#475569',
                        border: '1px solid #cbd5e1',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      <RotateCcw style={{ width: '0.85rem', height: '0.85rem' }} />
                    </button>
                  </div>
                </div>

                {showMergePreview && mergePreview && (
                  <div style={{ padding: '0.85rem', borderRadius: '0.5rem', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '0.8rem', color: '#1e3a8a' }}>
                    <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                      Human Merge Confirmation Required (No Records Deleted)
                    </div>
                    <p style={{ margin: '0 0 0.4rem 0' }}>
                      Keeping <strong>{mergePreview.primaryId}</strong> as canonical. Archiving{' '}
                      <strong>{mergePreview.secondaryId}</strong> with redirect reference (<code>mergedIntoId</code>).
                      Preserving <strong>{mergePreview.preservedSources.length}</strong> official source(s) and consolidating{' '}
                      <strong>{mergePreview.relinkableFeedbackCount}</strong> correction feedback report(s).
                    </p>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => handleConfirmMerge(candidate)}
                        style={{ padding: '0.4rem 0.8rem', borderRadius: '0.375rem', border: 'none', backgroundColor: '#1d4ed8', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Confirm Merge & Preserve Sources
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingMergePairId(null)}
                        style={{ padding: '0.4rem 0.8rem', borderRadius: '0.375rem', border: '1px solid #93c5fd', backgroundColor: '#ffffff', color: '#1e3a8a', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
