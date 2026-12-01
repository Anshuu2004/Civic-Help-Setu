import { useState, useMemo } from 'react';
import {
  JURISDICTION_SLA_RULES,
  listGrievanceSlaPlans,
  createGrievanceSlaPlan,
  confirmGrievanceResolution,
  hasForbiddenPII,
} from '../services/grievanceSlaBreachPlannerService';
import { safeHttpUrl } from '../utils/safeContent';

export default function GrievanceSlaPlannerWorkspace() {
  const [grievanceId, setGrievanceId] = useState('grv-2026-001');
  const [jurisdiction, setJurisdiction] = useState('National (CPGRAMS)');
  const [filingDate, setFilingDate] = useState('2026-11-01');
  const [acknowledgementDate, setAcknowledgementDate] = useState('');
  const [responseDate, setResponseDate] = useState('');
  const [pausedDays, setPausedDays] = useState(0);
  const [pauseReason, setPauseReason] = useState('');
  const [citizenNotes, setCitizenNotes] = useState('');
  const [confirmCheckById, setConfirmCheckById] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { plans, error } = useMemo(() => {
    void refreshNonce;
    try {
      return { plans: listGrievanceSlaPlans(), error: null };
    } catch (err) {
      return { plans: [], error: err.message || 'Unable to load grievance SLA plans.' };
    }
  }, [refreshNonce]);

  const reload = () => setRefreshNonce((n) => n + 1);
  const activeRule = JURISDICTION_SLA_RULES[jurisdiction] || null;

  const handleCalculate = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(grievanceId) || hasForbiddenPII(pauseReason) || hasForbiddenPII(citizenNotes)) {
      setFeedback({
        type: 'error',
        text: 'Inputs must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.',
      });
      return;
    }

    try {
      const plan = createGrievanceSlaPlan({
        grievanceId,
        jurisdiction,
        filingDate,
        acknowledgementDate,
        responseDate,
        pausedDays,
        pauseReason,
        citizenNotes,
      });
      setFeedback({
        type: plan.clock.breached ? 'error' : 'success',
        text: `Evaluated "${plan.grievanceId}": ${plan.clock.clockStatus} (${plan.clock.netElapsedDays}/${plan.clock.slaDays} net days).`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to compute SLA breach plan.' });
    }
  };

  const handleResolve = (id) => {
    setFeedback(null);
    try {
      const updated = confirmGrievanceResolution({
        grievanceId: id,
        userConfirmed: Boolean(confirmCheckById[id]),
        resolutionNote: 'Confirmed resolved by citizen.',
      });
      setFeedback({
        type: 'success',
        text: `Marked "${updated.grievanceId}" resolved after explicit user confirmation.`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Resolution confirmation required.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          Civic Grievance SLA Breach &amp; Escalation Planner
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Track filing, acknowledgement, and pause dates against published jurisdiction SLA clocks.
          Grievances are never marked resolved without your explicit confirmation.
        </p>
      </header>

      {activeRule && (
        <section
          aria-label="Official SLA rule summary"
          style={{
            padding: '0.9rem 1rem',
            borderRadius: '0.75rem',
            border: '1px solid #bfdbfe',
            backgroundColor: '#eff6ff',
            marginBottom: '1rem',
            fontSize: '0.85rem',
          }}
        >
          <strong>Official SLA Rule ({activeRule.jurisdiction}):</strong> {activeRule.slaDays} days ·{' '}
          <strong>Escalation Authority:</strong> {activeRule.escalationAuthority} ·{' '}
          <strong>Effective:</strong> {activeRule.effectiveDate} · <strong>Last Verified:</strong>{' '}
          {activeRule.lastVerified}{' '}
          {safeHttpUrl(activeRule.officialSourceUrl) && (
            <a href={safeHttpUrl(activeRule.officialSourceUrl)} target="_blank" rel="noopener noreferrer">
              Official Portal
            </a>
          )}
        </section>
      )}

      <form
        onSubmit={handleCalculate}
        aria-label="Grievance SLA tracker form"
        style={{
          display: 'grid',
          gap: '0.85rem',
          padding: '1.25rem',
          borderRadius: '0.75rem',
          border: '1px solid var(--color-border, #e2e8f0)',
          backgroundColor: 'var(--color-surface, #ffffff)',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label htmlFor="gs-id" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Grievance reference ID (opaque)
            </label>
            <input
              id="gs-id"
              type="text"
              value={grievanceId}
              onChange={(e) => setGrievanceId(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor="gs-jur" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Jurisdiction portal
            </label>
            <select
              id="gs-jur"
              value={jurisdiction}
              onChange={(e) => setJurisdiction(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {Object.keys(JURISDICTION_SLA_RULES).map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
              <option value="Other / Unverified">Other / Unverified</option>
            </select>
          </div>

          <div>
            <label htmlFor="gs-filing" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Filing date
            </label>
            <input
              id="gs-filing"
              type="date"
              value={filingDate}
              onChange={(e) => setFilingDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor="gs-ack" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Acknowledgement date (optional)
            </label>
            <input
              id="gs-ack"
              type="date"
              value={acknowledgementDate}
              onChange={(e) => setAcknowledgementDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="gs-resp" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Response date (optional)
            </label>
            <input
              id="gs-resp"
              type="date"
              value={responseDate}
              onChange={(e) => setResponseDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="gs-pause" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Paused days (if applicable)
            </label>
            <input
              id="gs-pause"
              type="number"
              min={0}
              value={pausedDays}
              onChange={(e) => setPausedDays(Number(e.target.value) || 0)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label htmlFor="gs-pause-reason" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Pause rule / reason (optional, no PII)
            </label>
            <input
              id="gs-pause-reason"
              type="text"
              value={pauseReason}
              onChange={(e) => setPauseReason(e.target.value)}
              placeholder="e.g., Clarification awaited"
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="gs-notes" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Citizen notes (unofficial, no PII)
            </label>
            <input
              id="gs-notes"
              type="text"
              value={citizenNotes}
              onChange={(e) => setCitizenNotes(e.target.value)}
              placeholder="Follow-up log..."
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>
        </div>

        <div>
          <button type="submit">Evaluate SLA Clock &amp; Escalation Plan</button>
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

      {error && (
        <div role="alert" style={{ padding: '1rem', border: '1px solid #fecaca', borderRadius: '0.75rem', marginBottom: '1rem' }}>
          <p style={{ margin: '0 0 0.5rem 0', color: '#b91c1c' }}>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      <section aria-label="Tracked grievance SLA plans">
        <h2 style={{ fontSize: '1.15rem', marginBottom: '0.65rem' }}>Tracked Grievances ({plans.length})</h2>
        {plans.length === 0 ? (
          <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
            No grievance SLA plans evaluated yet. Submit a filing date above to calculate your escalation timeline.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {plans.map((p) => (
              <article
                key={p.grievanceId}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: `1px solid ${p.clock.breached ? '#fecaca' : '#e2e8f0'}`,
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <strong>
                    {p.grievanceId} — {p.officialRuleSection.jurisdiction}
                  </strong>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    {p.clock.clockStatus} · {p.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: '0.84rem', color: '#475569', marginTop: '0.3rem' }}>
                  Net elapsed: {p.clock.netElapsedDays} / {p.clock.slaDays} days
                  {p.clock.breached ? ` (${p.clock.daysOverdue} day(s) overdue)` : ` (${p.clock.remainingDays} day(s) remaining)`}
                </div>
                <ol style={{ margin: '0.5rem 0', paddingLeft: '1.25rem', fontSize: '0.84rem' }}>
                  {p.escalationSteps.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ol>
                {p.status !== 'resolved' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(confirmCheckById[p.grievanceId])}
                        onChange={(e) =>
                          setConfirmCheckById((prev) => ({ ...prev, [p.grievanceId]: e.target.checked }))
                        }
                      />
                      <span>I confirm this grievance has been satisfactorily resolved.</span>
                    </label>
                    <button type="button" onClick={() => handleResolve(p.grievanceId)}>
                      Confirm Resolved
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
