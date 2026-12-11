/**
 * The signed-in resident's own requests (#2754): status, the latest advice, the
 * officer's decision and reason, correction, review (appeal) and deletion.
 */
import { useCallback, useState } from 'react';
import ResultPanel from './ResultPanel.jsx';
import { errorMessage, formatDate, normaliseResult, usePolicyData } from './policyUiHelpers.js';

function CaseCard({ c, client, t, language, serviceName, onChanged, onCorrect }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [mode, setMode] = useState(''); // '', 'appeal', 'delete'
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const idBase = `epw-case-${c.caseId}`;

  async function act(work, message) {
    setBusy(true);
    setError(null);
    try {
      const res = await work();
      setMode('');
      setReason('');
      onChanged(typeof message === 'function' ? message(res) : message);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function toggleDetails() {
    if (open) {
      setOpen(false);
      return;
    }
    setError(null);
    try {
      setDetail(await client.getCase(c.caseId));
      setOpen(true);
    } catch (err) {
      setError(err);
    }
  }

  const canCorrect = !c.minimised && ['awaiting_decision', 'more_information'].includes(c.status);
  const canAppeal = c.status === 'decided' && c.decision && ['approved', 'denied'].includes(c.decision.decision) && !c.appeal;
  const canDelete = c.status !== 'appealed';
  const latest = c.evaluations[c.evaluations.length - 1];

  return (
    <li className="epw-card">
      <h4 id={`${idBase}-title`}>{serviceName(c.service)}</h4>
      <p>
        <strong>{t(`case.status.${c.status}`)}</strong>
      </p>
      <p className="epw-help">{t('case.sent', { date: formatDate(c.createdAtMs, language), state: c.state })}</p>
      {latest ? <p>{t('case.advice', { outcome: t(`outcome.${latest.outcome}`) })}</p> : null}
      {c.decision ? (
        <div className="epw-decision">
          <p>{t(`case.decision.${c.decision.decision}`)}</p>
          {c.decision.reason ? <p>{t('case.reason', { reason: c.decision.reason })}</p> : null}
        </div>
      ) : null}
      {c.appeal ? (
        <div className="epw-decision">
          <p>{t(`case.appeal.${c.appeal.status}`)}</p>
          {c.appeal.resolution ? <p>{t('case.reason', { reason: c.appeal.resolution })}</p> : null}
        </div>
      ) : null}
      {c.minimised ? <p className="epw-help">{t('case.minimised')}</p> : null}
      <p className="epw-help">{t('case.expires', { date: formatDate(c.expiresAtMs, language) })}</p>

      {error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, error)}
        </p>
      ) : null}

      <div className="epw-button-row">
        {!c.minimised ? (
          <button type="button" className="epw-button" aria-expanded={open} aria-controls={`${idBase}-detail`} onClick={toggleDetails}>
            {t('result.title')}
          </button>
        ) : null}
        {canCorrect ? (
          <button type="button" className="epw-button" disabled={busy} onClick={() => onCorrect(c)}>
            {t('case.correct')}
          </button>
        ) : null}
        {canAppeal ? (
          <button type="button" className="epw-button" disabled={busy} aria-expanded={mode === 'appeal'} onClick={() => setMode(mode === 'appeal' ? '' : 'appeal')}>
            {t('case.appeal')}
          </button>
        ) : null}
        {canDelete ? (
          <button type="button" className="epw-button epw-button--danger" disabled={busy} aria-expanded={mode === 'delete'} onClick={() => setMode(mode === 'delete' ? '' : 'delete')}>
            {t('case.delete')}
          </button>
        ) : null}
      </div>

      {mode === 'appeal' ? (
        <form
          className="epw-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => client.appealCase(c.caseId, { reason }), t('msg.appealed'));
          }}
        >
          <label htmlFor={`${idBase}-appeal`} className="epw-label">
            {t('case.appealReason')}
          </label>
          <textarea id={`${idBase}-appeal`} className="epw-input" rows={3} maxLength={500} value={reason} aria-describedby={`${idBase}-appeal-help`} onChange={(e) => setReason(e.target.value)} />
          <p id={`${idBase}-appeal-help`} className="epw-help">
            {t('form.noteHelp')}
          </p>
          <button type="submit" className="epw-button epw-button--primary" disabled={busy}>
            {t('case.appealSend')}
          </button>
        </form>
      ) : null}

      {mode === 'delete' ? (
        <div className="epw-inline-form" role="group" aria-labelledby={`${idBase}-delete-q`}>
          <p id={`${idBase}-delete-q`}>{t('case.deleteConfirm')}</p>
          <div className="epw-button-row">
            <button
              type="button"
              className="epw-button epw-button--danger"
              disabled={busy}
              onClick={() => act(() => client.deleteCase(c.caseId), (res) => (res?.minimised ? t('msg.minimised') : t('msg.deleted')))}
            >
              {t('case.deleteYes')}
            </button>
            <button type="button" className="epw-button" onClick={() => setMode('')}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : null}

      <div id={`${idBase}-detail`} hidden={!open}>
        {open && detail?.policy ? (
          <ResultPanel result={normaliseResult({ caseLatest: detail.latest, caseTree: detail.tree })} policy={detail.policy} language={language} t={t} idPrefix={`${idBase}-result`} />
        ) : null}
      </div>
    </li>
  );
}

export default function CitizenCases({ client, t, language, refreshKey, onChanged, onCorrect, serviceName, headingId }) {
  const load = useCallback(() => client.listMyCases(), [client]);
  const state = usePolicyData(load, refreshKey);
  const cases = state.data?.cases || [];
  return (
    <div>
      {state.error ? (
        <p role="alert" className="epw-alert epw-alert--error">
          {errorMessage(t, state.error)}
        </p>
      ) : null}
      {state.loading && !state.data ? <p role="status">{t('loading')}</p> : null}
      {state.data && !cases.length ? <p>{t('cases.none')}</p> : null}
      {cases.length ? (
        <ul className="epw-list" aria-labelledby={headingId}>
          {cases.map((c) => (
            <CaseCard key={c.caseId} c={c} client={client} t={t} language={language} serviceName={serviceName} onChanged={onChanged} onCorrect={onCorrect} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
