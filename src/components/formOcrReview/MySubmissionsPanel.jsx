/**
 * The applicant's own submissions (#2755): status, what staff asked to correct, what was
 * sent (on request, audited), resubmission and deletion at any time.
 */
import { useEffect, useState } from 'react';
import { prefillFromPrevious } from '../../services/formOcrReviewSession.js';
import HandoffSummary from './HandoffSummary.jsx';
import { errorMessage, fieldLabel, formDefinition, formTitle, formatDateTime, shownValue, workflowName } from './formReviewUi.js';

export function ValuesList({ t, language, formId, values }) {
  const form = formDefinition(formId);
  if (!form || !values) return null;
  return (
    <dl className="fr-values">
      {form.fields.map((f) => {
        const value = typeof values[f.key] === 'string' ? values[f.key] : '';
        return (
          <div key={f.key} className="fr-values-row">
            <dt>{fieldLabel(formId, f.key, language)}</dt>
            <dd><bdi>{value === '' ? t('field.empty') : shownValue(f, value, language)}</bdi></dd>
          </div>
        );
      })}
    </dl>
  );
}

export default function MySubmissionsPanel({ t, language, client, active, refreshKey, onCorrect, announce }) {
  const [list, setList] = useState({ status: 'loading', items: [], error: null });
  const [reload, setReload] = useState(0);
  const [shown, setShown] = useState({});
  const [confirming, setConfirming] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    client.mySubmissions().then((r) => {
      if (cancelled) return;
      setList(r.ok ? { status: 'ready', items: r.submissions || [], error: null } : { status: 'error', items: [], error: r });
    });
    return () => {
      cancelled = true;
    };
  }, [client, active, refreshKey, reload]);

  const report = (text, tone = 'ok') => {
    setMessage({ text, tone });
    announce(text);
  };

  async function toggleValues(s) {
    if (shown[s.submissionId]) {
      setShown((prev) => ({ ...prev, [s.submissionId]: null }));
      return;
    }
    const r = await client.myValues(s.submissionId);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    setShown((prev) => ({ ...prev, [s.submissionId]: r.values }));
    return undefined;
  }

  async function correct(s) {
    const r = await client.myValues(s.submissionId);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    const form = formDefinition(s.formId);
    if (!form) return report(t('error.request_failed'), 'error');
    onCorrect({ submission: s, ocr: prefillFromPrevious(form, r.values, s.actionRequest ? s.actionRequest.fields : []) });
    return undefined;
  }

  async function remove(s) {
    const r = await client.deleteMine(s.submissionId);
    setConfirming(null);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    setShown((prev) => ({ ...prev, [s.submissionId]: null }));
    report(t('mine.deleted'));
    setReload((n) => n + 1);
    return undefined;
  }

  return (
    <section className="fr-section" aria-labelledby="fr-mine-heading">
      <h2 id="fr-mine-heading">{t('mine.heading')}</h2>
      {message ? <p className={message.tone === 'error' ? 'fr-error' : 'fr-note fr-note-ok'} role="status">{message.text}</p> : null}
      {list.status === 'loading' ? <p>{t('loading')}</p> : null}
      {list.status === 'error' ? <p className="fr-error" role="alert">{errorMessage(t, list.error)}</p> : null}
      {list.status === 'ready' && list.items.length === 0 ? <p>{t('mine.empty')}</p> : null}
      <ul className="fr-list">
        {list.items.map((s) => {
          const values = shown[s.submissionId];
          const request = s.status === 'action_required' && s.actionRequest ? s.actionRequest : null;
          return (
            <li key={s.submissionId} className="fr-card">
              <h3>{formTitle(s.formId, language)}</h3>
              <p className="fr-reference">{t('result.reference', { ref: s.reference })}</p>
              <p>
                <span className={`fr-badge fr-sub fr-sub-${s.status}`}>{t('mine.status', { status: t(`sub.status.${s.status}`) })}</span>
              </p>
              <p className="fr-help">
                {t('mine.updated', { date: formatDateTime(s.updatedAtMs, language) })}. {t('mine.kept', { date: formatDateTime(s.expiresAtMs, language, { time: false }) })}
              </p>
              {s.valuesErased ? <p className="fr-help">{t('mine.erased')}</p> : null}
              {request ? (
                <div className="fr-note fr-note-warn">
                  <p>{t('mine.request', { fields: request.fields.map((k) => fieldLabel(s.formId, k, language)).join(', '), reason: t(`reason.${request.reasonCode}`) })}</p>
                  <button type="button" className="fr-primary" onClick={() => correct(s)}>{t('mine.correct')}</button>
                </div>
              ) : null}
              {s.handoff ? (
                <details className="fr-details">
                  <summary>{t('result.sentTo', { workflow: workflowName(t, s.handoff.workflowId) })}</summary>
                  <HandoffSummary t={t} handoff={s.handoff} />
                </details>
              ) : null}
              {values ? <ValuesList t={t} language={language} formId={s.formId} values={values} /> : null}
              <div className="fr-actions">
                {!s.valuesErased ? (
                  <button type="button" onClick={() => toggleValues(s)} aria-expanded={Boolean(values)}>
                    {values ? t('mine.hideValues') : t('mine.showValues')}
                  </button>
                ) : null}
                {confirming === s.submissionId ? (
                  <span className="fr-confirm-delete" role="group" aria-labelledby={`fr-del-${s.submissionId}`}>
                    <span id={`fr-del-${s.submissionId}`}>{t('mine.deleteConfirm')}</span>{' '}
                    <button type="button" className="fr-danger" onClick={() => remove(s)}>{t('mine.deleteYes')}</button>{' '}
                    <button type="button" autoFocus onClick={() => setConfirming(null)}>{t('mine.deleteNo')}</button>
                  </span>
                ) : (
                  <button type="button" className="fr-danger" onClick={() => setConfirming(s.submissionId)}>{t('mine.delete')}</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
