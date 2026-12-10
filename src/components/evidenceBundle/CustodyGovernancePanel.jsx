import { useMemo, useState } from 'react';
import { IDENTITY_AND_AUTHENTICITY_NOTICE } from '../../data/verifiableEvidenceBundleContract.js';
import {
  CUSTODY_EVENT_TYPES,
  CONSENT_PURPOSES,
  CONSENT_PURPOSE_LABELS,
  CONSENT_SCOPES,
  CONSENT_STATUS,
  REVIEW_DECISIONS,
  APPEAL_OUTCOMES,
  DELETABLE_ARTIFACTS,
  MANUAL_EVENT_TYPES,
  RESERVED_ACTOR_IDS,
  verifyCustodyGovernance,
  getEffectiveEntries,
  getEntryVersionHistory,
  grantEvidenceConsent,
  withdrawEvidenceConsent,
  exportBundleForPurpose,
  recordReviewDecision,
  recordReviewOverride,
  fileEvidenceAppeal,
  recordAppealOutcome,
  recordEvidenceCorrection,
  deleteEvidenceArtifact,
  getCustodyPersistenceStatus,
  requestPersistentCustodyStorage,
  createCustodyLedgerBackup,
  restoreCustodyLedgerFromBackup,
  verifyBundleWithServerFallback,
  recordManualCustodyEntry,
} from '../../services/evidenceCustodyLedgerExtension.js';

/**
 * Consent, human review, corrections, deletion, storage recovery and paper fallback for one
 * evidence bundle (#2766). Every action is a custody event in the existing ledger; the rules are
 * enforced by the service, and this panel only shows the outcome in plain language.
 */

const REVIEW_STATUS_LABELS = Object.freeze({
  UNREVIEWED: 'Not reviewed',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CORRECTION_REQUESTED: 'Correction requested',
});

const CONSENT_STATUS_LABELS = {
  [CONSENT_STATUS.ACTIVE]: 'Active',
  [CONSENT_STATUS.WITHDRAWN]: 'Withdrawn',
  [CONSENT_STATUS.SUPERSEDED]: 'Replaced by a newer version',
  [CONSENT_STATUS.EXPIRED]: 'Expired',
};

const REVIEW_ACTIONS = [
  { value: 'REVIEW', label: 'Record a review decision (reviewer)' },
  { value: 'OVERRIDE', label: 'Override the current decision (supervisor)' },
  { value: 'APPEAL', label: 'Appeal the current decision (evidence owner)' },
  { value: 'APPEAL_OUTCOME', label: 'Decide a pending appeal (appeal officer)' },
];

const RESTORE_MESSAGES = {
  INVALID_JSON: 'That text is not valid JSON.',
  NOT_A_CUSTODY_BACKUP: 'That file is not a custody backup from this app.',
  BUNDLE_NOT_FOUND: 'The bundle in that backup is not stored on this device. Import the bundle first.',
  BACKUP_FAILED_VERIFICATION: 'The backup failed the hash-chain check, so it was not restored.',
  ALREADY_UP_TO_DATE: 'This device already has every event in that backup.',
  LOCAL_IS_NEWER: 'This device has newer custody events than the backup, so nothing was replaced.',
  LEDGER_FORK: 'The backup and this device disagree about earlier events. Nothing was replaced; keep both copies and ask a reviewer.',
};

const box = {
  padding: '1.25rem',
  borderRadius: '0.75rem',
  background: 'var(--bg-card, #fff)',
  border: '1px solid var(--border-light, #e2e8f0)',
};
const fieldStyle = {
  width: '100%',
  minHeight: '44px',
  padding: '0.5rem 0.65rem',
  borderRadius: '0.375rem',
  border: '1px solid var(--border-light, #cbd5e1)',
  background: 'var(--bg-card, #fff)',
  color: 'var(--text-primary)',
  fontSize: '0.85rem',
  boxSizing: 'border-box',
};
const buttonStyle = {
  minHeight: '44px',
  padding: '0.5rem 0.9rem',
  borderRadius: '0.375rem',
  border: '1px solid var(--border-light, #cbd5e1)',
  background: 'var(--bg-card, #fff)',
  color: 'var(--text-primary)',
  fontSize: '0.82rem',
  fontWeight: 600,
  cursor: 'pointer',
};
const labelStyle = { display: 'block', fontSize: '0.8rem', fontWeight: 600, margin: '0.5rem 0 0.25rem' };
const hintStyle = { margin: '0.25rem 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' };
const sectionTitle = { margin: '0 0 0.35rem', fontSize: '0.95rem', fontWeight: 700 };

function downloadText(text, fileName) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function formatTime(iso) {
  return iso ? new Date(iso).toLocaleString() : '';
}

function entryLabel(entry) {
  return `#${entry.sequence} ${entry.title || entry.entryId}`;
}

export default function CustodyGovernancePanel({ bundle, ledger = [], userId, onChanged, fetchImpl }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [consentPurpose, setConsentPurpose] = useState(CONSENT_PURPOSES.REVIEWER_VERIFICATION);
  const [consentFiles, setConsentFiles] = useState(false);
  const [consentUntil, setConsentUntil] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');

  const [reviewAction, setReviewAction] = useState('REVIEW');
  const [reviewEntryId, setReviewEntryId] = useState('');
  const [reviewDecision, setReviewDecision] = useState(REVIEW_DECISIONS.APPROVED);
  const [appealOutcome, setAppealOutcome] = useState(APPEAL_OUTCOMES.DECISION_CONFIRMED);
  const [reviewReason, setReviewReason] = useState('');

  const [correctionEntryId, setCorrectionEntryId] = useState('');
  const [correctionTitle, setCorrectionTitle] = useState('');
  const [correctionNote, setCorrectionNote] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  const [deleteEntryId, setDeleteEntryId] = useState('');
  const [deleteArtifact, setDeleteArtifact] = useState(DELETABLE_ARTIFACTS.ATTACHMENT_FILE);
  const [deleteReason, setDeleteReason] = useState('');

  const [restoreText, setRestoreText] = useState('');
  const [serverCheck, setServerCheck] = useState(null);

  const [paperType, setPaperType] = useState(CUSTODY_EVENT_TYPES.TRANSFORMED);
  const [paperEntryId, setPaperEntryId] = useState('');
  const [paperReference, setPaperReference] = useState('');
  const [paperObservedAt, setPaperObservedAt] = useState('');
  const [paperNote, setPaperNote] = useState('');

  const governance = useMemo(() => verifyCustodyGovernance(bundle, ledger), [bundle, ledger]);
  const effectiveEntries = useMemo(() => getEffectiveEntries(bundle, ledger), [bundle, ledger]);
  // Re-read whenever the ledger changes: a write may have just failed over to memory.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const storageStatus = useMemo(() => getCustodyPersistenceStatus(), [ledger]);
  const correctedChains = useMemo(
    () =>
      governance.supersessions
        .filter((s) => !governance.supersessions.some((other) => other.supersedingEntryId === s.entryId))
        .map((s) => getEntryVersionHistory(bundle, ledger, s.entryId)),
    [bundle, ledger, governance]
  );

  const allEntries = bundle?.entries || [];
  const reviewTarget = reviewEntryId || effectiveEntries[0]?.entryId || '';
  const correctionTarget = correctionEntryId || effectiveEntries[0]?.entryId || '';
  const deleteTarget = deleteEntryId || allEntries[0]?.entryId || '';
  const activeForPurpose = governance.consentRecords.find(
    (r) => r.purpose === consentPurpose && r.status === CONSENT_STATUS.ACTIVE
  );
  const signedInAsPerson = !RESERVED_ACTOR_IDS.includes(String(userId || '').toLowerCase());

  const run = async (work, describe) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await work();
      const text = typeof describe === 'function' ? describe(result) : describe;
      setMessage(text);
      if (onChanged) await onChanged(text);
      return result || true;
    } catch (err) {
      setError(err?.message || 'That step could not be recorded.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleGrantConsent = async (e) => {
    e.preventDefault();
    const scope = [CONSENT_SCOPES.MANIFEST_AND_CUSTODY, ...(consentFiles ? [CONSENT_SCOPES.ATTACHMENT_FILES] : [])];
    const expiresAt = consentUntil ? new Date(`${consentUntil}T23:59:59`).toISOString() : null;
    await run(
      () => grantEvidenceConsent({ bundleId: bundle.bundleId, ownerId: userId, purpose: consentPurpose, scope, expiresAt }),
      (r) => `Consent version ${r.consent.consentVersion} recorded for ${CONSENT_PURPOSE_LABELS[consentPurpose]}.`
    );
  };

  const handleWithdrawConsent = async () => {
    const done = await run(
      () => withdrawEvidenceConsent({ bundleId: bundle.bundleId, ownerId: userId, purpose: consentPurpose, reason: withdrawReason.trim() }),
      `Consent withdrawn for ${CONSENT_PURPOSE_LABELS[consentPurpose]}. Earlier versions stay in the history.`
    );
    if (done) setWithdrawReason('');
  };

  const handleExportForPurpose = async () => {
    await run(
      async () => {
        const exported = await exportBundleForPurpose({ bundleId: bundle.bundleId, ownerId: userId, purpose: consentPurpose });
        downloadText(exported.jsonString, exported.fileName);
        return exported;
      },
      (r) => `Exported for ${CONSENT_PURPOSE_LABELS[consentPurpose]} ${r.includeFiles ? 'with' : 'without'} attachment files.`
    );
  };

  const handleReview = async (e) => {
    e.preventDefault();
    const base = { bundleId: bundle.bundleId, entryId: reviewTarget, scopeUserId: userId, reason: reviewReason.trim() };
    const done = await run(() => {
      if (reviewAction === 'OVERRIDE') return recordReviewOverride({ ...base, supervisorId: userId, decision: reviewDecision });
      if (reviewAction === 'APPEAL') return fileEvidenceAppeal({ ...base, appellantId: userId });
      if (reviewAction === 'APPEAL_OUTCOME') return recordAppealOutcome({ ...base, officerId: userId, outcome: appealOutcome });
      return recordReviewDecision({ ...base, reviewerId: userId, decision: reviewDecision });
    }, 'Review step recorded in the custody ledger.');
    if (done) setReviewReason('');
  };

  const handleCorrection = async (e) => {
    e.preventDefault();
    const correction = {};
    if (correctionTitle.trim()) correction.title = correctionTitle.trim();
    if (correctionNote.trim()) correction.userAnnotation = correctionNote.trim();
    const state = governance.reviewStates[correctionTarget];
    const reviewEventHash = state?.status === REVIEW_DECISIONS.CORRECTION_REQUESTED ? state.decisionEventHash : null;
    const done = await run(
      () =>
        recordEvidenceCorrection({
          bundleId: bundle.bundleId,
          originalEntryId: correctionTarget,
          correction,
          actorId: userId,
          reason: correctionReason.trim(),
          reviewEventHash,
        }),
      (r) => `Corrected version added as entry #${r.correctedEntry.sequence}. The earlier version is kept unchanged.`
    );
    if (done) {
      setCorrectionTitle('');
      setCorrectionNote('');
      setCorrectionReason('');
      setCorrectionEntryId('');
    }
  };

  const handleDeleteArtifact = async (e) => {
    e.preventDefault();
    const done = await run(
      () =>
        deleteEvidenceArtifact({
          bundleId: bundle.bundleId,
          entryId: deleteTarget,
          artifact: deleteArtifact,
          actorId: userId,
          reason: deleteReason.trim(),
        }),
      'Deleted. A DELETED custody event records what was removed, by whom and why; the entry hash is kept.'
    );
    if (done) setDeleteReason('');
  };

  const handleRequestPersistence = async () => {
    const result = await requestPersistentCustodyStorage();
    setError('');
    setMessage(
      !result.supported
        ? 'This browser cannot promise to keep the data. Download a custody backup.'
        : result.persisted
          ? 'The browser agreed to keep this site’s data when storage runs low.'
          : 'The browser did not agree to keep the data. Download a custody backup.'
    );
  };

  const handleBackup = () => {
    try {
      const { jsonString, fileName } = createCustodyLedgerBackup(bundle.bundleId);
      downloadText(jsonString, fileName);
      setError('');
      setMessage('Custody backup downloaded. Keep it somewhere safe; it holds hashes and reasons, not your files.');
    } catch (err) {
      setError(err?.message || 'The backup could not be created.');
    }
  };

  const handleRestore = async (e) => {
    e.preventDefault();
    await run(async () => {
      const result = await restoreCustodyLedgerFromBackup(restoreText.trim(), { actorId: userId, scopeUserId: userId });
      if (!result.restored) throw new Error(RESTORE_MESSAGES[result.reason] || 'The backup was not restored.');
      setRestoreText('');
      return result;
    }, 'Custody ledger restored from the backup after checking its hash chain. A restore event was recorded.');
  };

  const handleServerCheck = async () => {
    setBusy(true);
    setError('');
    try {
      const outcome = await verifyBundleWithServerFallback({
        manifest: bundle,
        custodyLedger: ledger,
        ...(fetchImpl ? { fetchImpl } : {}),
      });
      setServerCheck(outcome);
      setMessage(
        outcome.mode === 'SERVER'
          ? 'Checked by the server.'
          : `The server could not be reached after ${outcome.attempts.length} tries, so the bundle was checked on this device instead.`
      );
    } catch (err) {
      setError(err?.message || 'The check could not be run.');
    } finally {
      setBusy(false);
    }
  };

  const handlePaperEntry = async (e) => {
    e.preventDefault();
    const observed = paperObservedAt ? new Date(paperObservedAt) : null;
    const done = await run(
      () =>
        recordManualCustodyEntry({
          bundleId: bundle.bundleId,
          entryId: paperEntryId || null,
          eventType: paperType,
          actorId: userId,
          rationale: paperNote.trim(),
          paperReference: paperReference.trim(),
          observedAt: observed && !Number.isNaN(observed.getTime()) ? observed.toISOString() : '',
          scopeUserId: userId,
        }),
      'Paper custody record copied into the ledger and marked as copied from paper.'
    );
    if (done) {
      setPaperReference('');
      setPaperObservedAt('');
      setPaperNote('');
    }
  };

  if (!bundle) return null;

  return (
    <section aria-labelledby="custody-governance-title" style={{ ...box, display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h3 id="custody-governance-title" style={{ margin: '0 0 0.35rem', fontSize: '1rem', fontWeight: 700 }}>
          Consent, review and custody rules
        </h3>
        <p style={hintStyle}>
          Recording as <strong>{userId}</strong>. Each step below is added to the custody ledger and cannot be edited later;
          a later step can only correct or replace it, and the earlier one stays visible.
        </p>
        <p role="note" style={{ ...hintStyle, fontStyle: 'italic' }}>{IDENTITY_AND_AUTHENTICITY_NOTICE}</p>
        <div
          role={governance.isValid ? 'status' : 'alert'}
          style={{
            marginTop: '0.6rem',
            padding: '0.6rem 0.85rem',
            borderRadius: '0.5rem',
            fontSize: '0.82rem',
            background: governance.isValid ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
            color: governance.isValid ? '#166534' : '#991b1b',
          }}
        >
          <strong>{governance.isValid ? 'Rules check: all recorded steps follow the rules.' : `Rules check: ${governance.errors.length} problem(s) found.`}</strong>
          {governance.errors.length > 0 && (
            <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.1rem' }}>
              {governance.errors.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          {governance.warnings.length > 0 && (
            <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.1rem', color: 'var(--text-secondary)' }}>
              {governance.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </div>
        {error && (
          <p role="alert" style={{ margin: '0.6rem 0 0', fontSize: '0.82rem', color: '#b91c1c', fontWeight: 600 }}>
            {error}
          </p>
        )}
        {message && !error && (
          <p role="status" style={{ margin: '0.6rem 0 0', fontSize: '0.82rem', color: '#166534' }}>
            {message}
          </p>
        )}
      </div>

      {/* 1. Consent */}
      <form onSubmit={handleGrantConsent} aria-labelledby="custody-consent-title">
        <h4 id="custody-consent-title" style={sectionTitle}>Consent for sharing</h4>
        <p style={hintStyle}>
          Nothing is shared for review or submission without your consent for that purpose. A new consent replaces the
          previous version; withdrawing stops new exports and reviews but keeps the history.
        </p>
        <label htmlFor="custody-consent-purpose" style={labelStyle}>Purpose</label>
        <select id="custody-consent-purpose" value={consentPurpose} onChange={(e) => setConsentPurpose(e.target.value)} style={fieldStyle}>
          {Object.values(CONSENT_PURPOSES).map((p) => (
            <option key={p} value={p}>{CONSENT_PURPOSE_LABELS[p]}</option>
          ))}
        </select>
        <p style={hintStyle}>
          {activeForPurpose
            ? `Active: version ${activeForPurpose.consentVersion}, given ${formatTime(activeForPurpose.grantedAt)}${activeForPurpose.expiresAt ? `, valid until ${formatTime(activeForPurpose.expiresAt)}` : ''}${activeForPurpose.scope.includes(CONSENT_SCOPES.ATTACHMENT_FILES) ? ', includes attachment files' : ', details and custody record only'}.`
            : 'No active consent for this purpose.'}
        </p>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: '0.5rem', minHeight: '44px' }}>
          <input type="checkbox" checked={consentFiles} onChange={(e) => setConsentFiles(e.target.checked)} style={{ width: '1.1rem', height: '1.1rem' }} />
          Also share the attachment files (photos, receipts)
        </label>
        <label htmlFor="custody-consent-until" style={labelStyle}>Valid until (optional)</label>
        <input id="custody-consent-until" type="date" value={consentUntil} onChange={(e) => setConsentUntil(e.target.value)} style={fieldStyle} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.6rem' }}>
          <button type="submit" disabled={busy} style={buttonStyle}>Give consent</button>
          <button type="button" disabled={busy || !activeForPurpose} onClick={handleExportForPurpose} style={buttonStyle}>
            Export for this purpose
          </button>
        </div>
        <label htmlFor="custody-withdraw-reason" style={labelStyle}>Reason for withdrawing (optional)</label>
        <input id="custody-withdraw-reason" type="text" value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} style={fieldStyle} />
        <button type="button" disabled={busy || !activeForPurpose} onClick={handleWithdrawConsent} style={{ ...buttonStyle, marginTop: '0.5rem' }}>
          Withdraw consent
        </button>
        {governance.consentRecords.length > 0 && (
          <ul aria-label="Consent history" style={{ margin: '0.6rem 0 0', paddingLeft: '1.1rem', fontSize: '0.8rem' }}>
            {governance.consentRecords.map((r) => (
              <li key={r.consentId}>
                {CONSENT_PURPOSE_LABELS[r.purpose]}, version {r.consentVersion}: {CONSENT_STATUS_LABELS[r.status] || r.status}
                {` (given ${formatTime(r.grantedAt)} by ${r.grantedBy}`}
                {r.withdrawnAt ? `; withdrawn ${formatTime(r.withdrawnAt)}${r.withdrawalReason ? `: ${r.withdrawalReason}` : ''}` : ''})
              </li>
            ))}
          </ul>
        )}
      </form>

      {/* 2. Human review and appeals */}
      <form onSubmit={handleReview} aria-labelledby="custody-review-title">
        <h4 id="custody-review-title" style={sectionTitle}>Human review and appeals</h4>
        <p style={hintStyle}>
          Decisions are taken by people, never by the app. A reviewer cannot review evidence they captured, an override
          needs a different person and a reason, and an appeal is decided by someone who took no part in the decision.
        </p>
        {!signedInAsPerson && (
          <p role="note" style={{ ...hintStyle, color: '#92400e' }}>
            Sign in to record review or appeal decisions: a decision must name the person who took it.
          </p>
        )}
        {effectiveEntries.length === 0 ? (
          <p style={hintStyle}>Add an evidence entry first.</p>
        ) : (
          <>
            <ul aria-label="Review status by entry" style={{ margin: '0.5rem 0', paddingLeft: '1.1rem', fontSize: '0.8rem' }}>
              {effectiveEntries.map((entry) => {
                const state = governance.reviewStates[entry.entryId];
                return (
                  <li key={entry.entryId}>
                    {entryLabel(entry)}: {REVIEW_STATUS_LABELS[state?.status] || 'Not reviewed'}
                    {state?.decidedBy ? ` by ${state.decidedBy}` : ''}
                    {state?.decidedBy ? (state.decisionSigned ? ' (signed)' : ' (not signed)') : ''}
                    {state?.appeal ? `; appeal ${state.appeal.status === 'PENDING' ? 'pending' : 'decided'}` : ''}
                  </li>
                );
              })}
            </ul>
            <label htmlFor="custody-review-action" style={labelStyle}>Step</label>
            <select id="custody-review-action" value={reviewAction} onChange={(e) => setReviewAction(e.target.value)} style={fieldStyle}>
              {REVIEW_ACTIONS.map((a) => (
                <option key={a.value} value={a.value}>{a.label}</option>
              ))}
            </select>
            <label htmlFor="custody-review-entry" style={labelStyle}>Evidence entry</label>
            <select id="custody-review-entry" value={reviewTarget} onChange={(e) => setReviewEntryId(e.target.value)} style={fieldStyle}>
              {effectiveEntries.map((entry) => (
                <option key={entry.entryId} value={entry.entryId}>{entryLabel(entry)}</option>
              ))}
            </select>
            {(reviewAction === 'REVIEW' || reviewAction === 'OVERRIDE') && (
              <>
                <label htmlFor="custody-review-decision" style={labelStyle}>Decision</label>
                <select id="custody-review-decision" value={reviewDecision} onChange={(e) => setReviewDecision(e.target.value)} style={fieldStyle}>
                  {Object.values(REVIEW_DECISIONS).map((d) => (
                    <option key={d} value={d}>{REVIEW_STATUS_LABELS[d]}</option>
                  ))}
                </select>
              </>
            )}
            {reviewAction === 'APPEAL_OUTCOME' && (
              <>
                <label htmlFor="custody-appeal-outcome" style={labelStyle}>Appeal outcome</label>
                <select id="custody-appeal-outcome" value={appealOutcome} onChange={(e) => setAppealOutcome(e.target.value)} style={fieldStyle}>
                  <option value={APPEAL_OUTCOMES.DECISION_CONFIRMED}>Decision confirmed</option>
                  <option value={APPEAL_OUTCOMES.DECISION_REVERSED}>Decision reversed (evidence approved)</option>
                </select>
              </>
            )}
            <label htmlFor="custody-review-reason" style={labelStyle}>Reason</label>
            <textarea id="custody-review-reason" rows={2} value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} style={fieldStyle} />
            <p style={hintStyle}>Required for anything except a plain approval. Do not include names, phone numbers or ID numbers.</p>
            <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: '0.5rem' }}>Record step</button>
          </>
        )}
      </form>

      {/* 3. Corrections */}
      <form onSubmit={handleCorrection} aria-labelledby="custody-correction-title">
        <h4 id="custody-correction-title" style={sectionTitle}>Correct an entry</h4>
        <p style={hintStyle}>
          A correction adds a new version and links it to the original. The original entry, its hash and its file stay in
          the bundle and are marked as replaced.
        </p>
        {effectiveEntries.length > 0 && (
          <>
            <label htmlFor="custody-correction-entry" style={labelStyle}>Entry to correct</label>
            <select id="custody-correction-entry" value={correctionTarget} onChange={(e) => setCorrectionEntryId(e.target.value)} style={fieldStyle}>
              {effectiveEntries.map((entry) => (
                <option key={entry.entryId} value={entry.entryId}>{entryLabel(entry)}</option>
              ))}
            </select>
            <label htmlFor="custody-correction-title-input" style={labelStyle}>Corrected title (leave empty to keep)</label>
            <input id="custody-correction-title-input" type="text" value={correctionTitle} onChange={(e) => setCorrectionTitle(e.target.value)} style={fieldStyle} />
            <label htmlFor="custody-correction-note" style={labelStyle}>Corrected note (leave empty to keep)</label>
            <textarea id="custody-correction-note" rows={2} value={correctionNote} onChange={(e) => setCorrectionNote(e.target.value)} style={fieldStyle} />
            <label htmlFor="custody-correction-reason" style={labelStyle}>Reason for the correction</label>
            <input id="custody-correction-reason" type="text" value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} style={fieldStyle} />
            <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: '0.5rem' }}>Add corrected version</button>
          </>
        )}
        {correctedChains.length > 0 && (
          <div aria-label="Version history" style={{ marginTop: '0.6rem', fontSize: '0.8rem' }}>
            {correctedChains.map((chain) => (
              <ol key={chain.rootEntryId} style={{ margin: '0.25rem 0', paddingLeft: '1.1rem' }}>
                {chain.versions.map((v) => (
                  <li key={v.entryId}>
                    Version {v.version}: entry #{v.sequence} {v.title}
                    {v.isCurrent ? ' (current)' : ` (kept for the record; replaced ${formatTime(v.supersededAt)} by ${v.correctedBy}: ${v.correctionReason}${v.requestedBy ? `, asked for by ${v.requestedBy.actorId}` : ''})`}
                  </li>
                ))}
              </ol>
            ))}
          </div>
        )}
      </form>

      {/* 4. Deletion */}
      <form onSubmit={handleDeleteArtifact} aria-labelledby="custody-delete-title">
        <h4 id="custody-delete-title" style={sectionTitle}>Delete a file or redacted copy</h4>
        <p style={hintStyle}>
          Removes the stored file or the redacted copy from this device and records who deleted it and why. The entry and
          its hash stay, so the bundle still verifies. Evidence under a pending appeal cannot be deleted.
        </p>
        {allEntries.length > 0 && (
          <>
            <label htmlFor="custody-delete-entry" style={labelStyle}>Entry</label>
            <select id="custody-delete-entry" value={deleteTarget} onChange={(e) => setDeleteEntryId(e.target.value)} style={fieldStyle}>
              {allEntries.map((entry) => (
                <option key={entry.entryId} value={entry.entryId}>{entryLabel(entry)}</option>
              ))}
            </select>
            <label htmlFor="custody-delete-artifact" style={labelStyle}>What to delete</label>
            <select id="custody-delete-artifact" value={deleteArtifact} onChange={(e) => setDeleteArtifact(e.target.value)} style={fieldStyle}>
              <option value={DELETABLE_ARTIFACTS.ATTACHMENT_FILE}>Original attachment file</option>
              <option value={DELETABLE_ARTIFACTS.REDACTED_VIEW}>Redacted copy</option>
            </select>
            <label htmlFor="custody-delete-reason" style={labelStyle}>Reason</label>
            <input id="custody-delete-reason" type="text" value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} style={fieldStyle} />
            <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: '0.5rem', color: '#b91c1c' }}>Delete and record</button>
          </>
        )}
      </form>

      {/* 5. Storage, backup and server check */}
      <form onSubmit={handleRestore} aria-labelledby="custody-storage-title">
        <h4 id="custody-storage-title" style={sectionTitle}>Storage, backup and checks</h4>
        <p role={storageStatus.durable ? undefined : 'alert'} style={{ ...hintStyle, color: storageStatus.durable ? 'var(--text-secondary)' : '#b91c1c' }}>
          {storageStatus.message}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
          <button type="button" onClick={handleRequestPersistence} style={buttonStyle}>Ask the browser to keep this data</button>
          <button type="button" onClick={handleBackup} style={buttonStyle}>Download custody backup</button>
          <button type="button" disabled={busy} onClick={handleServerCheck} style={buttonStyle}>Check on the server</button>
        </div>
        {serverCheck && (
          <p role="status" style={{ ...hintStyle, marginTop: '0.5rem' }}>
            {serverCheck.mode === 'SERVER' ? 'Server result' : 'Checked on this device (server unavailable)'}:{' '}
            {serverCheck.result?.verified ? 'integrity verified' : 'integrity NOT verified'};{' '}
            {serverCheck.result?.governanceVerification
              ? serverCheck.result.governanceVerification.isValid
                ? 'rules followed'
                : 'rule problems found'
              : 'no custody rules checked'}
            .
          </p>
        )}
        <label htmlFor="custody-restore-text" style={labelStyle}>Restore from a custody backup (paste the file contents)</label>
        <textarea id="custody-restore-text" rows={3} value={restoreText} onChange={(e) => setRestoreText(e.target.value)} style={{ ...fieldStyle, fontFamily: 'monospace' }} />
        <button type="submit" disabled={busy || !restoreText.trim()} style={{ ...buttonStyle, marginTop: '0.5rem' }}>Restore backup</button>
      </form>

      {/* 6. Paper fallback */}
      <form onSubmit={handlePaperEntry} aria-labelledby="custody-paper-title">
        <h4 id="custody-paper-title" style={sectionTitle}>Copy a paper custody record</h4>
        <p style={hintStyle}>
          If the app was unavailable and a step was written on a paper custody form, copy it here once you are back. It is
          marked as copied from paper, with the form reference and the time written on the form.
        </p>
        <label htmlFor="custody-paper-type" style={labelStyle}>Step on the form</label>
        <select id="custody-paper-type" value={paperType} onChange={(e) => setPaperType(e.target.value)} style={fieldStyle}>
          {MANUAL_EVENT_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <label htmlFor="custody-paper-entry" style={labelStyle}>Entry (optional)</label>
        <select id="custody-paper-entry" value={paperEntryId} onChange={(e) => setPaperEntryId(e.target.value)} style={fieldStyle}>
          <option value="">Whole bundle</option>
          {allEntries.map((entry) => (
            <option key={entry.entryId} value={entry.entryId}>{entryLabel(entry)}</option>
          ))}
        </select>
        <label htmlFor="custody-paper-ref" style={labelStyle}>Form reference</label>
        <input id="custody-paper-ref" type="text" value={paperReference} onChange={(e) => setPaperReference(e.target.value)} style={fieldStyle} />
        <label htmlFor="custody-paper-time" style={labelStyle}>Time written on the form</label>
        <input id="custody-paper-time" type="datetime-local" value={paperObservedAt} onChange={(e) => setPaperObservedAt(e.target.value)} style={fieldStyle} />
        <label htmlFor="custody-paper-note" style={labelStyle}>What the form says</label>
        <textarea id="custody-paper-note" rows={2} value={paperNote} onChange={(e) => setPaperNote(e.target.value)} style={fieldStyle} />
        <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: '0.5rem' }}>Copy into the ledger</button>
      </form>
    </section>
  );
}
