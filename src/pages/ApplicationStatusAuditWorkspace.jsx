import { useState, useMemo } from 'react';
import {
  VALID_APPLICATION_STATUSES,
  getCitizenVisibleAuditTrail,
  recordOfficialStatusChange,
  addCitizenStatusNote,
  hasForbiddenPII,
} from '../services/applicationStatusAuditService';
import { safeHttpUrl } from '../utils/safeContent';

export default function ApplicationStatusAuditWorkspace({ initialApplicationId = 'app-demo-001' }) {
  const [applicationId, setApplicationId] = useState(initialApplicationId);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [toStatus, setToStatus] = useState('under_review');
  const [officialReason, setOfficialReason] = useState('');
  const [officialSourceUrl, setOfficialSourceUrl] = useState('');
  const [actorRole, setActorRole] = useState('citizen');
  const [citizenNote, setCitizenNote] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { trail, error } = useMemo(() => {
    void refreshNonce;
    try {
      return {
        trail: getCitizenVisibleAuditTrail({ applicationId, sourceFilter }),
        error: null,
      };
    } catch (err) {
      return {
        trail: { total: 0, officialCount: 0, citizenNoteCount: 0, entries: [] },
        error: err.message || 'Unable to load application status audit trail.',
      };
    }
  }, [applicationId, sourceFilter, refreshNonce]);

  const reload = () => setRefreshNonce((n) => n + 1);

  const handleAddCitizenNote = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(citizenNote)) {
      setFeedback({ type: 'error', text: 'Citizen notes must not contain personal data (email, phone, or 12-digit ID).' });
      return;
    }
    try {
      addCitizenStatusNote({ applicationId, note: citizenNote });
      setCitizenNote('');
      setFeedback({ type: 'success', text: 'Citizen note added (marked separately from official records).' });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Unable to add citizen note.' });
    }
  };

  const handleOfficialTransition = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(officialReason)) {
      setFeedback({ type: 'error', text: 'Official reason must not contain personal data.' });
      return;
    }
    try {
      const entry = recordOfficialStatusChange({
        applicationId,
        toStatus,
        reason: officialReason,
        sourceUrl: officialSourceUrl,
        actor: { role: actorRole },
      });
      setOfficialReason('');
      setFeedback({ type: 'success', text: `Recorded official status "${entry.toStatus}".` });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Official status change denied.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Citizen-Visible Application Status Audit Trail
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Inspect an append-only timeline of official application status changes, clearly separated
          from citizen-entered notes.
        </p>
      </header>

      <section
        aria-label="Audit trail filters"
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
          <label htmlFor="audit-app-id" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Application reference ID (opaque)
          </label>
          <input
            id="audit-app-id"
            type="text"
            value={applicationId}
            onChange={(e) => setApplicationId(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <label htmlFor="audit-source-filter" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Record provenance
          </label>
          <select
            id="audit-source-filter"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="all">All entries ({trail.total})</option>
            <option value="official">Official records only ({trail.officialCount})</option>
            <option value="citizen_note">Citizen notes only ({trail.citizenNoteCount})</option>
          </select>
        </div>

        <div>
          <label htmlFor="audit-role" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Current role
          </label>
          <select
            id="audit-role"
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          >
            <option value="citizen">Citizen (View &amp; Notes)</option>
            <option value="officer">Officer</option>
            <option value="maintainer">Maintainer</option>
            <option value="admin">Admin</option>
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        <form
          onSubmit={handleAddCitizenNote}
          style={{
            padding: '1rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
          }}
        >
          <h2 style={{ fontSize: '1rem', marginTop: 0 }}>Add Citizen Note (Unofficial)</h2>
          <label htmlFor="audit-citizen-note" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Personal tracking note (no PII)
          </label>
          <input
            id="audit-citizen-note"
            type="text"
            value={citizenNote}
            onChange={(e) => setCitizenNote(e.target.value)}
            placeholder="e.g., Submitted physical copy at ward counter"
            style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.7rem 0' }}
            required
          />
          <button type="submit">Add Citizen Note</button>
        </form>

        <form
          onSubmit={handleOfficialTransition}
          style={{
            padding: '1rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--color-border, #e2e8f0)',
            backgroundColor: 'var(--color-surface, #ffffff)',
          }}
        >
          <h2 style={{ fontSize: '1rem', marginTop: 0 }}>Record Official Status Change (Staff Only)</h2>
          <label htmlFor="audit-to-status" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            New official status
          </label>
          <select
            id="audit-to-status"
            value={toStatus}
            onChange={(e) => setToStatus(e.target.value)}
            style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.5rem 0' }}
          >
            {VALID_APPLICATION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <label htmlFor="audit-official-reason" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Official reason (no PII)
          </label>
          <input
            id="audit-official-reason"
            type="text"
            value={officialReason}
            onChange={(e) => setOfficialReason(e.target.value)}
            placeholder="e.g., Verified uploaded domicile documents"
            style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.5rem 0' }}
            required
          />

          <label htmlFor="audit-source-url" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>
            Official portal URL (optional)
          </label>
          <input
            id="audit-source-url"
            type="url"
            value={officialSourceUrl}
            onChange={(e) => setOfficialSourceUrl(e.target.value)}
            placeholder="https://..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', margin: '0.25rem 0 0.7rem 0' }}
          />
          <button type="submit">Record Official Transition</button>
        </form>
      </div>

      <section aria-label="Application audit timeline">
        <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '0.65rem' }}>
          Audit Timeline ({trail.entries.length})
        </h2>
        {trail.entries.length === 0 ? (
          <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
            No status audit entries recorded for this application reference yet.
          </div>
        ) : (
          <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {trail.entries.map((entry) => {
              const safeUrl = safeHttpUrl(entry.sourceUrl);
              return (
                <li
                  key={entry.entryId}
                  style={{
                    padding: '0.85rem',
                    borderRadius: '0.65rem',
                    border: `1px solid ${entry.isOfficial ? '#bfdbfe' : '#e2e8f0'}`,
                    backgroundColor: entry.isOfficial ? '#eff6ff' : '#f8fafc',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <strong>
                      {entry.isOfficial ? `Official: ${entry.toStatus}` : 'Citizen Note (Unofficial)'}
                    </strong>
                    <span style={{ fontSize: '0.78rem', color: '#475569' }}>
                      {entry.timestamp} · Role: {entry.actorRole}
                    </span>
                  </div>
                  <p style={{ margin: '0.3rem 0', fontSize: '0.86rem' }}>{entry.reason}</p>
                  {safeUrl && (
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem' }}>
                      Official Source
                    </a>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </main>
  );
}
