import { useState, useMemo } from 'react';
import {
  issueSubmissionReceipt,
  reissueSubmissionReceipt,
  listSubmissionReceipts,
  hasForbiddenPII,
} from '../services/submissionReceiptNextStepsService';
import { getAllServices } from '../services/serviceCatalog';
import { safeHttpUrl } from '../utils/safeContent';

export default function SubmissionReceiptsWorkspace({ initialServices = null }) {
  const [applicationId, setApplicationId] = useState('app-2026-001');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [citizenNote, setCitizenNote] = useState('');
  const [reissueReason, setReissueReason] = useState('');
  const [actorRole, setActorRole] = useState('citizen');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { services, receipts, error } = useMemo(() => {
    void refreshNonce;
    try {
      const svcList = Array.isArray(initialServices) ? initialServices : getAllServices();
      const recList = listSubmissionReceipts({ applicationId });
      return { services: svcList, receipts: recList, error: null };
    } catch (err) {
      return {
        services: [],
        receipts: [],
        error: err.message || 'Unable to load submission receipts.',
      };
    }
  }, [initialServices, applicationId, refreshNonce]);

  const activeServiceId = selectedServiceId || services[0]?.id || '';
  const reload = () => setRefreshNonce((n) => n + 1);

  const handleIssue = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(applicationId) || hasForbiddenPII(citizenNote)) {
      setFeedback({
        type: 'error',
        text: 'Personal data (emails, phone numbers, or 12-digit IDs) is not allowed in receipt fields.',
      });
      return;
    }

    try {
      const receipt = issueSubmissionReceipt({
        applicationId,
        serviceId: activeServiceId,
        citizenNote,
        services: initialServices,
      });
      setCitizenNote('');
      setFeedback({
        type: 'success',
        text: `Issued receipt "${receipt.receiptNumber}" with ${receipt.nextSteps.length} verified next steps.`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to issue submission receipt.' });
    }
  };

  const handleReissue = (receiptNumber) => {
    setFeedback(null);
    try {
      const res = reissueSubmissionReceipt({
        receiptNumber,
        reason: reissueReason || 'Corrected official next steps',
        actor: { role: actorRole },
        services: initialServices,
      });
      setReissueReason('');
      setFeedback({
        type: 'success',
        text: `Voided "${res.voidedOriginal.receiptNumber}" and issued "${res.reissued.receiptNumber}".`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Reissue denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Submission Receipts with Reference &amp; Next Steps
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Generate verifiable submission receipts with an explicit reference number, SHA-256 seal,
          and official next steps separated from personal tracking notes.
        </p>
      </header>

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      <form
        onSubmit={handleIssue}
        aria-label="Issue submission receipt"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
          padding: '1.25rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label htmlFor="sr-app-id" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Application reference ID (opaque)
            </label>
            <input
              id="sr-app-id"
              type="text"
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor="sr-service" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Civic service
            </label>
            <select
              id="sr-service"
              value={activeServiceId}
              onChange={(e) => setSelectedServiceId(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name || s.title || s.id}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sr-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Actor role (for reissue)
            </label>
            <select
              id="sr-role"
              value={actorRole}
              onChange={(e) => setActorRole(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              <option value="citizen">Citizen</option>
              <option value="officer">Officer</option>
              <option value="maintainer">Maintainer</option>
              <option value="admin">Admin</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="sr-note" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Personal reminder note (optional, unofficial, no PII)
          </label>
          <input
            id="sr-note"
            type="text"
            value={citizenNote}
            onChange={(e) => setCitizenNote(e.target.value)}
            placeholder="e.g., Submitted at ward facilitation counter"
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <button type="submit">Generate Submission Receipt</button>
        </div>
      </form>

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

      <section aria-label="Issued submission receipts">
        <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '0.65rem' }}>
          Receipts for &ldquo;{applicationId}&rdquo; ({receipts.length})
        </h2>

        {receipts.length === 0 ? (
          <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
            No submission receipts issued for this application reference yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {receipts.map((rec) => {
              const safeUrl = safeHttpUrl(rec.officialUrl);
              return (
                <article
                  key={rec.receiptNumber}
                  style={{
                    padding: '1rem',
                    borderRadius: '0.75rem',
                    border: '1px solid var(--color-border, #e2e8f0)',
                    backgroundColor: 'var(--color-surface, #ffffff)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <strong>
                      {rec.receiptNumber} — {rec.serviceName}
                    </strong>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                      {rec.status.toUpperCase()} · {rec.issuedAt}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '0.25rem' }}>
                    SHA-256 Seal: <code>{rec.sha256Digest}</code>
                    {safeUrl && (
                      <>
                        {' · '}
                        <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                          Official Portal
                        </a>
                      </>
                    )}
                  </div>

                  <h3 style={{ fontSize: '0.9rem', margin: '0.65rem 0 0.3rem 0' }}>Official Next Steps</h3>
                  <ol style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.84rem' }}>
                    {rec.nextSteps.map((step) => (
                      <li key={step.step}>
                        <strong>{step.title}:</strong> {step.detail}
                      </li>
                    ))}
                  </ol>

                  {rec.citizenNote && (
                    <p style={{ margin: '0.55rem 0 0 0', fontSize: '0.82rem', color: '#334155' }}>
                      <strong>Citizen Note (Unofficial):</strong> {rec.citizenNote}
                    </p>
                  )}

                  {rec.status === 'active' && (
                    <div style={{ marginTop: '0.65rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        aria-label={`Reissue reason for ${rec.receiptNumber}`}
                        value={reissueReason}
                        onChange={(e) => setReissueReason(e.target.value)}
                        placeholder="Staff reissue reason (min 4 chars)..."
                        style={{ padding: '0.35rem 0.5rem', flex: '1 1 200px' }}
                      />
                      <button type="button" onClick={() => handleReissue(rec.receiptNumber)}>
                        Void &amp; Reissue Receipt
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
