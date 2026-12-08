import { useState, useMemo } from 'react';
import {
  DISCREPANCY_TYPES,
  listFeeReceiptDirectory,
  reportFeeOrReceiptDiscrepancy,
  listFeeDiscrepancyReports,
  moderateFeeDiscrepancyReport,
  hasForbiddenPII,
} from '../services/feeReceiptDirectoryService';
import { safeHttpUrl } from '../utils/safeContent';

export default function FeeReceiptDirectoryWorkspace({ initialServices = null }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [reportServiceId, setReportServiceId] = useState('');
  const [discrepancyType, setDiscrepancyType] = useState(DISCREPANCY_TYPES[0]);
  const [reportedAmountInr, setReportedAmountInr] = useState('');
  const [paymentChannel, setPaymentChannel] = useState('');
  const [description, setDescription] = useState('');
  const [actorRole, setActorRole] = useState('citizen');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { entries, reports, error } = useMemo(() => {
    void refreshNonce;
    try {
      const dir = listFeeReceiptDirectory({
        search: searchQuery,
        jurisdiction: jurisdictionFilter,
        services: initialServices,
      });
      const reps = listFeeDiscrepancyReports();
      return { entries: dir, reports: reps, error: null };
    } catch (err) {
      return {
        entries: [],
        reports: [],
        error: err.message || 'Unable to load fee and receipt verification directory.',
      };
    }
  }, [searchQuery, jurisdictionFilter, initialServices, refreshNonce]);

  const jurisdictions = useMemo(() => {
    const set = new Set(['all']);
    entries.forEach((e) => {
      if (e.jurisdiction) set.add(e.jurisdiction);
    });
    return Array.from(set);
  }, [entries]);

  const activeReportServiceId = reportServiceId || entries[0]?.serviceId || '';
  const reload = () => setRefreshNonce((n) => n + 1);

  const handleReportSubmit = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(description) || hasForbiddenPII(paymentChannel)) {
      setFeedback({
        type: 'error',
        text: 'Reports must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.',
      });
      return;
    }

    try {
      const created = reportFeeOrReceiptDiscrepancy({
        serviceId: activeReportServiceId,
        discrepancyType,
        reportedAmountInr,
        paymentChannel,
        description,
      });
      setDescription('');
      setReportedAmountInr('');
      setPaymentChannel('');
      setFeedback({
        type: created.unofficialPaymentWarning ? 'error' : 'success',
        text: created.unofficialPaymentWarning
          ? `${created.warnings.join(' ')} Report "${created.reportId}" recorded for moderator review.`
          : `Recorded discrepancy report "${created.reportId}" (marked as user-entered content).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to submit discrepancy report.' });
    }
  };

  const handleModerate = (reportId, status) => {
    setFeedback(null);
    try {
      moderateFeeDiscrepancyReport({ reportId, status, actor: { role: actorRole } });
      setFeedback({ type: 'success', text: `Moderated report "${reportId}" as "${status}".` });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Moderation denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Public Service Fee &amp; Receipt Verification Directory
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Verify statutory fees, optional assistance charges, accepted official payment modes, and
          receipt requirements. Never pay via personal UPI or unreceipted cash channels.
        </p>
      </header>

      <div
        role="note"
        style={{
          padding: '0.75rem 1rem',
          borderRadius: '0.5rem',
          backgroundColor: '#fffbeb',
          border: '1px solid #fde68a',
          color: '#92400e',
          marginBottom: '1rem',
          fontSize: '0.86rem',
        }}
      >
        <strong>Unofficial Payment Warning:</strong> Statutory fees are payable only through
        official <code>.gov.in</code> / <code>.nic.in</code> portals or authorized counters with an
        itemized receipt.
      </div>

      <section
        aria-label="Directory filters"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '0.75rem',
          padding: '1rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label htmlFor="fr-search" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Search services
          </label>
          <input
            id="fr-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Service name, jurisdiction..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="fr-jur" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Jurisdiction
          </label>
          <select
            id="fr-jur"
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
          <label htmlFor="fr-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Role (for moderation)
          </label>
          <select
            id="fr-role"
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="citizen">Citizen</option>
            <option value="moderator">Moderator</option>
            <option value="maintainer">Maintainer</option>
            <option value="admin">Admin</option>
          </select>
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

      {!error && entries.length === 0 && (
        <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0' }}>No fee directory entries matched your search.</p>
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

      {!error && entries.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.9rem', marginBottom: '1.5rem' }}>
          {entries.map((item) => {
            const safeUrl = safeHttpUrl(item.officialUrl);
            return (
              <article
                key={item.serviceId}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <h2 style={{ fontSize: '1rem', margin: 0 }}>{item.serviceName}</h2>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: item.isVerified ? '#15803d' : '#b45309' }}>
                    {item.isVerified ? 'Official Record' : 'Unverified'}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '0.35rem' }}>
                  <div><strong>Jurisdiction:</strong> {item.jurisdiction}</div>
                  <div><strong>Statutory Fee:</strong> {String(item.statutoryFee)}</div>
                  <div><strong>Optional Assistance Cap:</strong> {String(item.optionalAssistanceCap)}</div>
                  <div><strong>Effective:</strong> {item.effectiveDate} · <strong>Last Verified:</strong> {item.lastVerified}</div>
                  <div><strong>Payment Modes:</strong> {item.paymentModes.join(', ')}</div>
                </div>
                {safeUrl && (
                  <div style={{ marginTop: '0.4rem' }}>
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>
                      Official Source
                    </a>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <section
        aria-label="Report fee or receipt discrepancy"
        style={{
          padding: '1.25rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1.25rem',
        }}
      >
        <h2 style={{ fontSize: '1.1rem', marginTop: 0 }}>Report a Fee or Receipt Discrepancy (User-Entered)</h2>
        <form onSubmit={handleReportSubmit} style={{ display: 'grid', gap: '0.7rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.7rem' }}>
            <div>
              <label htmlFor="fr-rep-svc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Service
              </label>
              <select
                id="fr-rep-svc"
                value={activeReportServiceId}
                onChange={(e) => setReportServiceId(e.target.value)}
                style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
              >
                {entries.map((e) => (
                  <option key={e.serviceId} value={e.serviceId}>
                    {e.serviceName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fr-rep-type" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Discrepancy type
              </label>
              <select
                id="fr-rep-type"
                value={discrepancyType}
                onChange={(e) => setDiscrepancyType(e.target.value)}
                style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
              >
                {DISCREPANCY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fr-rep-amt" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
                Charged amount INR (optional)
              </label>
              <input
                id="fr-rep-amt"
                type="number"
                min={0}
                value={reportedAmountInr}
                onChange={(e) => setReportedAmountInr(e.target.value)}
                style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
              />
            </div>
          </div>

          <div>
            <label htmlFor="fr-rep-channel" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Payment channel observed (no PII)
            </label>
            <input
              id="fr-rep-channel"
              type="text"
              value={paymentChannel}
              onChange={(e) => setPaymentChannel(e.target.value)}
              placeholder="e.g., Official portal, CSC counter, or Personal UPI"
              style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
            />
          </div>

          <div>
            <label htmlFor="fr-rep-desc" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
              Description (5-350 chars, no PII)
            </label>
            <textarea
              id="fr-rep-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the fee or receipt discrepancy..."
              style={{ width: '100%', padding: '0.4rem 0.55rem', marginTop: '0.2rem' }}
              required
            />
          </div>

          <div>
            <button type="submit">Submit Discrepancy Report</button>
          </div>
        </form>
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

      {reports.length > 0 && (
        <section aria-label="Community discrepancy reports">
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.6rem' }}>
            Community Discrepancy Reports ({reports.length})
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {reports.map((rep) => (
              <article
                key={rep.reportId}
                style={{
                  padding: '0.85rem',
                  borderRadius: '0.65rem',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                }}
              >
                <strong>
                  [{rep.discrepancyType.replace(/_/g, ' ')}] {rep.serviceId}
                </strong>{' '}
                <span style={{ fontSize: '0.78rem' }}>({rep.status})</span>
                <p style={{ margin: '0.25rem 0', fontSize: '0.85rem' }}>{rep.description}</p>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" onClick={() => handleModerate(rep.reportId, 'verified_issue')}>
                    Verify Issue
                  </button>
                  <button type="button" onClick={() => handleModerate(rep.reportId, 'resolved')}>
                    Mark Resolved
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
