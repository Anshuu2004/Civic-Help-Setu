import { useState, useMemo } from 'react';
import {
  RTI_RULE_PROFILES,
  VALID_REPLY_OUTCOMES,
  listRtiCases,
  createOrUpdateRtiCase,
  generateFirstAppealDraft,
  hasForbiddenPII,
} from '../services/rtiCaseManagerService';
import { safeHttpUrl } from '../utils/safeContent';

export default function RtiCaseManagerWorkspace() {
  const [caseId, setCaseId] = useState('rti-2026-001');
  const [profileName, setProfileName] = useState('Central (RTI Act 2005)');
  const [publicAuthority, setPublicAuthority] = useState('Public Information Officer (PIO)');
  const [filingDate, setFilingDate] = useState('2026-11-01');
  const [transferDate, setTransferDate] = useState('');
  const [additionalFeeNoticeDate, setAdditionalFeeNoticeDate] = useState('');
  const [additionalFeePaidDate, setAdditionalFeePaidDate] = useState('');
  const [pioReplyDate, setPioReplyDate] = useState('');
  const [replyOutcome, setReplyOutcome] = useState('pending');
  const [lifeAndLiberty, setLifeAndLiberty] = useState(false);
  const [citizenNotes, setCitizenNotes] = useState('');
  const [appealDraft, setAppealDraft] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const { cases, error } = useMemo(() => {
    void refreshNonce;
    try {
      return { cases: listRtiCases(), error: null };
    } catch (err) {
      return { cases: [], error: err.message || 'Unable to load RTI cases.' };
    }
  }, [refreshNonce]);

  const activeRule = RTI_RULE_PROFILES[profileName] || null;
  const reload = () => setRefreshNonce((n) => n + 1);

  const handleSaveCase = (e) => {
    e.preventDefault();
    setFeedback(null);
    if (hasForbiddenPII(caseId) || hasForbiddenPII(publicAuthority) || hasForbiddenPII(citizenNotes)) {
      setFeedback({
        type: 'error',
        text: 'Inputs must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.',
      });
      return;
    }

    try {
      const saved = createOrUpdateRtiCase({
        caseId,
        profileName,
        publicAuthority,
        filingDate,
        lifeAndLiberty,
        transferDate,
        additionalFeeNoticeDate,
        additionalFeePaidDate,
        pioReplyDate,
        replyOutcome,
        citizenNotes,
      });
      setFeedback({
        type: 'success',
        text: `Saved RTI case "${saved.caseId}". PIO deadline: ${saved.deadlines.pioDeadlineDate} · First Appeal deadline: ${saved.deadlines.firstAppealDeadlineDate}.`,
      });
      reload();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to compute RTI deadlines.' });
    }
  };

  const handleGenerateAppeal = (id) => {
    setFeedback(null);
    try {
      const draft = generateFirstAppealDraft({ caseId: id });
      setAppealDraft(draft);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to generate First Appeal draft.' });
    }
  };

  return (
    <main className="page-container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '1.5rem' }}>
      <header style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.35rem' }}>
          RTI Deadline, Transfer &amp; First-Appeal Case Manager
        </h1>
        <p style={{ color: 'var(--color-text-secondary, #475569)', margin: 0 }}>
          Track RTI filing, Section 6(3) transfer, Section 7(3) additional-fee pause, and Section 19(1)
          First Appeal deadlines with explicit legal-rule uncertainty notices.
        </p>
      </header>

      {activeRule && (
        <section
          aria-label="Official RTI rule profile"
          style={{
            padding: '0.9rem 1rem',
            borderRadius: '0.75rem',
            border: '1px solid #bfdbfe',
            backgroundColor: '#eff6ff',
            marginBottom: '1rem',
            fontSize: '0.84rem',
          }}
        >
          <div>
            <strong>Official Rule ({activeRule.profileName}):</strong> {activeRule.citation} ·{' '}
            <strong>Effective:</strong> {activeRule.effectiveDate} · <strong>Last Verified:</strong>{' '}
            {activeRule.lastVerified}{' '}
            {safeHttpUrl(activeRule.sourceUrl) && (
              <a href={safeHttpUrl(activeRule.sourceUrl)} target="_blank" rel="noopener noreferrer">
                Official RTI Portal
              </a>
            )}
          </div>
          <div style={{ marginTop: '0.25rem', color: '#1e3a8a' }}>
            <strong>Rule Uncertainty Notice:</strong> Statutory day counts do not auto-adjust for local
            gazetted holidays or postal transit time; confirm regional office holidays.
          </div>
        </section>
      )}

      <form
        onSubmit={handleSaveCase}
        aria-label="RTI case timeline form"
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
            <label htmlFor="rti-id" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              RTI case reference ID (opaque)
            </label>
            <input
              id="rti-id"
              type="text"
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor="rti-profile" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Rule profile
            </label>
            <select
              id="rti-profile"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {Object.keys(RTI_RULE_PROFILES).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              <option value="Other State (Unverified)">Other State (Unverified)</option>
            </select>
          </div>

          <div>
            <label htmlFor="rti-authority" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Public Authority / PIO
            </label>
            <input
              id="rti-authority"
              type="text"
              value={publicAuthority}
              onChange={(e) => setPublicAuthority(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="rti-filing" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Filing date
            </label>
            <input
              id="rti-filing"
              type="date"
              value={filingDate}
              onChange={(e) => setFilingDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
              required
            />
          </div>

          <div>
            <label htmlFor="rti-transfer" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Sec 6(3) Transfer date (optional)
            </label>
            <input
              id="rti-transfer"
              type="date"
              value={transferDate}
              onChange={(e) => setTransferDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="rti-fee-notice" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Sec 7(3) Fee notice date (optional)
            </label>
            <input
              id="rti-fee-notice"
              type="date"
              value={additionalFeeNoticeDate}
              onChange={(e) => setAdditionalFeeNoticeDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="rti-fee-paid" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Sec 7(3) Fee paid date (optional)
            </label>
            <input
              id="rti-fee-paid"
              type="date"
              value={additionalFeePaidDate}
              onChange={(e) => setAdditionalFeePaidDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="rti-reply" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              PIO reply date (optional)
            </label>
            <input
              id="rti-reply"
              type="date"
              value={pioReplyDate}
              onChange={(e) => setPioReplyDate(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            />
          </div>

          <div>
            <label htmlFor="rti-outcome" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
              Reply outcome
            </label>
            <select
              id="rti-outcome"
              value={replyOutcome}
              onChange={(e) => setReplyOutcome(e.target.value)}
              style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
            >
              {VALID_REPLY_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {o.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem' }}>
          <input
            type="checkbox"
            checked={lifeAndLiberty}
            onChange={(e) => setLifeAndLiberty(e.target.checked)}
          />
          <span>Life or Liberty request (48-hour Sec 7(1) proviso)</span>
        </label>

        <div>
          <label htmlFor="rti-notes" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600 }}>
            Citizen notes (unofficial, no PII)
          </label>
          <input
            id="rti-notes"
            type="text"
            value={citizenNotes}
            onChange={(e) => setCitizenNotes(e.target.value)}
            placeholder="Track postal receipt or portal docket notes..."
            style={{ width: '100%', padding: '0.45rem 0.6rem', marginTop: '0.25rem' }}
          />
        </div>

        <div>
          <button type="submit">Calculate RTI Deadlines &amp; Save Case</button>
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

      <section aria-label="Tracked RTI cases" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ fontSize: '1.15rem', marginBottom: '0.65rem' }}>Tracked RTI Cases ({cases.length})</h2>
        {cases.length === 0 ? (
          <div role="status" style={{ padding: '1.5rem', textAlign: 'center', border: '1px dashed #cbd5e1', borderRadius: '0.75rem' }}>
            No RTI cases tracked yet. Enter a filing date above to compute statutory deadlines.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            {cases.map((c) => (
              <article
                key={c.caseId}
                style={{
                  padding: '1rem',
                  borderRadius: '0.75rem',
                  border: '1px solid var(--color-border, #e2e8f0)',
                  backgroundColor: 'var(--color-surface, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <strong>
                    {c.caseId} — {c.citizenSection.publicAuthority}
                  </strong>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    PIO Due: {c.deadlines.pioDeadlineDate} · Appeal Due: {c.deadlines.firstAppealDeadlineDate}
                  </span>
                </div>
                <ul style={{ margin: '0.45rem 0', paddingLeft: '1.25rem', fontSize: '0.84rem' }}>
                  {c.reminders.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <button type="button" onClick={() => handleGenerateAppeal(c.caseId)}>
                  Prepare First-Appeal Draft
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {appealDraft && (
        <section
          aria-label="Generated First Appeal draft"
          style={{
            padding: '1rem',
            borderRadius: '0.75rem',
            border: '1px solid #cbd5e1',
            backgroundColor: '#f8fafc',
          }}
        >
          <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>
            First-Appeal Draft Suggestion ({appealDraft.caseId})
          </h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.82rem', margin: 0 }}>
            {appealDraft.draftText}
          </pre>
        </section>
      )}
    </main>
  );
}
