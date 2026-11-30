import { useMemo, useState } from 'react';
import {
  ShieldCheck,
  GitMerge,
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import {
  CORRECTION_FIELD_LABELS,
  getVerificationStatus,
} from '../../data/publicToiletContract';
import {
  findPotentialDuplicates,
  mergeDuplicateFacilities,
  moderateCorrectionReport,
} from '../../services/publicToiletService';
import { loadCorrectionReports } from '../../services/publicToiletStorage';
import { useToast } from '../../context/ToastContext';

const formatDate = (value) => {
  if (!value) return 'Not recorded';
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? 'Not recorded' : parsed.toLocaleString();
};

export default function ToiletGovernancePanel({ facilities = [], onRefresh }) {
  const { toast } = useToast();
  const [reports, setReports] = useState(() => loadCorrectionReports());
  const [mergeRefresh, setMergeRefresh] = useState(0);
  const [busyId, setBusyId] = useState(null);

  const pendingReports = reports.filter((report) => report.moderationStatus === 'pending');
  const duplicatePairs = useMemo(() => {
    void mergeRefresh;
    void facilities;
    return findPotentialDuplicates();
  }, [mergeRefresh, facilities]);

  const facilityName = (id) => facilities.find((facility) => facility.id === id)?.name || id;

  const handleModerate = (report, decision) => {
    setBusyId(report.id);
    try {
      moderateCorrectionReport(report.id, decision, { role: 'reviewer' });
      setReports(loadCorrectionReports());
      toast?.success?.(`Correction ${decision === 'approved' ? 'approved' : 'dismissed'}.`);
      onRefresh?.();
    } catch (error) {
      toast?.error?.(error.message || 'Unable to review the correction report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMerge = (primaryId, duplicateId) => {
    const key = `${primaryId}->${duplicateId}`;
    setBusyId(key);
    try {
      mergeDuplicateFacilities(primaryId, duplicateId, { role: 'admin' });
      setMergeRefresh((value) => value + 1);
      toast?.success?.('Duplicate facility merged into the primary record.');
      onRefresh?.();
    } catch (error) {
      toast?.error?.(error.message || 'Unable to merge these facilities.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-label="Moderation and duplicate merge queue"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-main)',
        borderRadius: '1rem',
        padding: '1.25rem',
        margin: '0 0 1.5rem',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <ShieldCheck size={16} style={{ color: 'var(--accent-main)' }} /> Moderation, Duplicate Merge &amp; Closure Queue
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Reviewer actions are audited. Correction reports never expose reporter identity or user location history.
          </p>
        </div>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          {pendingReports.length} pending correction{pendingReports.length === 1 ? '' : 's'} • {duplicatePairs.length} duplicate candidate{duplicatePairs.length === 1 ? '' : 's'}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
        <div>
          <h3 style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.35rem', margin: '0 0 0.5rem' }}>
            <ClipboardCheck size={15} /> Correction &amp; Closure Reports
          </h3>
          {pendingReports.length === 0 ? (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>No pending correction or closure reports.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {pendingReports.map((report) => (
                <div key={report.id} style={{ border: '1px solid var(--border-subtle)', borderRadius: '0.6rem', padding: '0.65rem', backgroundColor: 'var(--bg-main)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.78rem' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>{facilityName(report.facilityId)}</strong>
                    <span style={{ color: 'var(--text-muted)' }}>{formatDate(report.createdAt)}</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--accent-main)', margin: '0.2rem 0' }}>
                    {report.field === 'closure' ? 'Facility closure' : CORRECTION_FIELD_LABELS[report.field] || report.field}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>{report.proposedValue}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>{report.reason}</div>
                  {report.field === 'closure' && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      Observed closed: {formatDate(report.observedClosedAt)}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === report.id}
                      onClick={() => handleModerate(report, 'approved')}
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <CheckCircle2 size={12} /> Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busyId === report.id}
                      onClick={() => handleModerate(report, 'rejected')}
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <XCircle size={12} /> Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h3 style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.35rem', margin: '0 0 0.5rem' }}>
            <GitMerge size={15} /> Duplicate Facility Merge
          </h3>
          {duplicatePairs.length === 0 ? (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>No likely duplicate facilities detected in the same district.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {duplicatePairs.map(({ primary, duplicate, reasons }) => {
                const primaryStatus = getVerificationStatus(primary);
                return (
                  <div key={`${primary.id}-${duplicate.id}`} style={{ border: '1px solid var(--border-subtle)', borderRadius: '0.6rem', padding: '0.65rem', backgroundColor: 'var(--bg-main)' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                      <strong>{primary.name}</strong>
                      <span style={{ color: 'var(--text-muted)' }}> ↔ </span>
                      <strong>{duplicate.name}</strong>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      {reasons.join(' • ')} • Primary source: {primaryStatus.label}
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === `${primary.id}->${duplicate.id}`}
                        onClick={() => handleMerge(primary.id, duplicate.id)}
                        style={{ fontSize: '0.72rem', padding: '0.27rem 0.5rem' }}
                      >
                        Merge second into first
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busyId === `${duplicate.id}->${primary.id}`}
                        onClick={() => handleMerge(duplicate.id, primary.id)}
                        style={{ fontSize: '0.72rem', padding: '0.27rem 0.5rem' }}
                      >
                        Merge first into second
                      </button>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', alignSelf: 'center' }}>
                        <AlertTriangle size={11} /> Keeps an auditable tombstone
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
