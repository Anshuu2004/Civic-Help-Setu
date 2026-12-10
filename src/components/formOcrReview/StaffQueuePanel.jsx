/**
 * Staff queue for the government-form OCR review (#2755). Help-desk assistants see the status
 * of submissions in their area; officers also see the values (each view is audited), start
 * a review, ask the applicant for a correction (reason code and field keys only, no free
 * text) and complete a submission, which erases its values. The field table shows only
 * metadata: OCR band, whether the applicant corrected the value, which checks they kept.
 */
import { useEffect, useState } from 'react';
import { ACTION_REASON_CODES, STAFF_STATUS_TRANSITIONS, SUBMISSION_STATUSES } from '../../services/formOcrReviewWorkflow.js';
import HandoffSummary from './HandoffSummary.jsx';
import { ValuesList } from './MySubmissionsPanel.jsx';
import { areaLabel, errorMessage, fieldLabel, formDefinition, formTitle, formatDateTime, workflowName } from './formReviewUi.js';

function FieldTable({ t, language, submission }) {
  const perField = (submission.analytics && submission.analytics.perField) || {};
  return (
    <div className="fr-table-wrap">
      <table className="fr-table">
        <caption>{t('queue.fields')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('queue.col.field')}</th>
            <th scope="col">{t('queue.col.band')}</th>
            <th scope="col">{t('queue.col.corrected')}</th>
            <th scope="col">{t('queue.col.issues')}</th>
          </tr>
        </thead>
        <tbody>
          {(submission.fieldSummary || []).map((f) => {
            const a = perField[f.key];
            return (
              <tr key={f.key}>
                <th scope="row">{fieldLabel(submission.formId, f.key, language)}</th>
                <td>{a ? t(`band.${a.band}`) : '-'}</td>
                <td>{a ? (a.corrected ? t('queue.yes') : t('queue.no')) : '-'}</td>
                <td>{f.acknowledged.length ? f.acknowledged.map((code) => t(`issue.${code}`)).join(' ') : t('queue.none')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AskForm({ t, language, submission, onSend }) {
  const form = formDefinition(submission.formId);
  const [reasonCode, setReasonCode] = useState(ACTION_REASON_CODES[0]);
  const [fields, setFields] = useState([]);
  const [error, setError] = useState(null);
  const id = `fr-ask-${submission.submissionId}`;
  const toggle = (key, on) => setFields((prev) => (on ? [...prev, key] : prev.filter((k) => k !== key)));
  const send = (event) => {
    event.preventDefault();
    if (fields.length === 0) {
      setError(t('queue.chooseFields'));
      return;
    }
    setError(null);
    onSend({ status: 'action_required', reasonCode, fields });
  };
  return (
    <form className="fr-ask" onSubmit={send} aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>{t('queue.ask')}</h4>
      <div className="fr-control">
        <label htmlFor={`${id}-reason`}>{t('queue.reason')}</label>
        <select id={`${id}-reason`} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
          {ACTION_REASON_CODES.map((code) => <option key={code} value={code}>{t(`reason.${code}`)}</option>)}
        </select>
      </div>
      <fieldset className="fr-choices fr-choices-grid">
        <legend>{t('queue.askFields')}</legend>
        {(form ? form.fields : []).map((f) => (
          <label key={f.key} className="fr-choice">
            <input type="checkbox" checked={fields.includes(f.key)} onChange={(e) => toggle(f.key, e.target.checked)} /> {fieldLabel(submission.formId, f.key, language)}
          </label>
        ))}
      </fieldset>
      {error ? <p className="fr-error" role="alert">{error}</p> : null}
      <div className="fr-actions">
        <button type="submit">{t('queue.askSend')}</button>
      </div>
    </form>
  );
}

export default function StaffQueuePanel({ t, language, client, permissions, jurisdiction, active, refreshKey, announce }) {
  const [filter, setFilter] = useState('');
  const [list, setList] = useState({ status: 'loading', items: [], error: null });
  const [reload, setReload] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [values, setValues] = useState(null);
  const [message, setMessage] = useState(null);
  const canValues = permissions.includes('view_values');
  const canStatus = permissions.includes('set_status');

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    client.queue({ status: filter || undefined }).then((r) => {
      if (cancelled) return;
      setList(r.ok ? { status: 'ready', items: r.submissions || [], error: null } : { status: 'error', items: [], error: r });
    });
    return () => {
      cancelled = true;
    };
  }, [client, active, refreshKey, reload, filter]);

  const report = (text, tone = 'ok') => {
    setMessage({ text, tone });
    announce(text);
  };

  async function showValues(s) {
    const r = await client.queueValues(s.submissionId);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    setValues({ id: s.submissionId, values: r.values, detail: r.handoffDetail });
    return undefined;
  }

  async function changeStatus(s, body) {
    const r = await client.setStatus(s.submissionId, body);
    if (!r.ok) return report(errorMessage(t, r), 'error');
    if (body.status === 'completed') setValues(null);
    report(t('queue.updated', { status: t(`sub.status.${body.status}`) }));
    setReload((n) => n + 1);
    return undefined;
  }

  return (
    <section className="fr-section" aria-labelledby="fr-queue-heading">
      <h2 id="fr-queue-heading">{t('queue.heading', { area: areaLabel(t, jurisdiction, language) })}</h2>
      <div className="fr-control fr-inline">
        <label htmlFor="fr-queue-filter">{t('queue.filter')}</label>
        <select id="fr-queue-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">{t('queue.all')}</option>
          {SUBMISSION_STATUSES.map((s) => <option key={s} value={s}>{t(`sub.status.${s}`)}</option>)}
        </select>
      </div>
      {message ? <p className={message.tone === 'error' ? 'fr-error' : 'fr-note fr-note-ok'} role="status">{message.text}</p> : null}
      {list.status === 'loading' ? <p>{t('loading')}</p> : null}
      {list.status === 'error' ? <p className="fr-error" role="alert">{errorMessage(t, list.error)}</p> : null}
      {list.status === 'ready' && list.items.length === 0 ? <p>{t('queue.empty')}</p> : null}
      <ul className="fr-list">
        {list.items.map((s) => {
          const open = openId === s.submissionId;
          const next = STAFF_STATUS_TRANSITIONS[s.status] || [];
          const shownValues = values && values.id === s.submissionId ? values : null;
          const detailId = `fr-queue-item-${s.submissionId}`;
          return (
            <li key={s.submissionId} className="fr-card">
              <h3>{formTitle(s.formId, language)}</h3>
              <p className="fr-reference">{t('result.reference', { ref: s.reference })}</p>
              <p>
                <span className={`fr-badge fr-sub fr-sub-${s.status}`}>{t('mine.status', { status: t(`sub.status.${s.status}`) })}</span>{' '}
                <span className="fr-badge">{areaLabel(t, s.jurisdiction, language)}</span>{' '}
                <span className="fr-badge">{t(`queue.mode.${s.mode}`)}</span>{' '}
                {s.assisted ? <span className="fr-badge">{t('queue.assisted')}</span> : null}
              </p>
              <p className="fr-help">{t('mine.updated', { date: formatDateTime(s.updatedAtMs, language) })}. {t('mine.kept', { date: formatDateTime(s.expiresAtMs, language, { time: false }) })}</p>
              <div className="fr-actions">
                <button type="button" aria-expanded={open} aria-controls={detailId} onClick={() => setOpenId(open ? null : s.submissionId)}>
                  {open ? t('queue.close') : t('queue.open')}
                </button>
              </div>
              <div id={detailId} hidden={!open} className="fr-queue-detail">
                {open ? (
                  <>
                    {s.actionRequest ? (
                      <p className="fr-note fr-note-warn">
                        {t('mine.request', { fields: s.actionRequest.fields.map((k) => fieldLabel(s.formId, k, language)).join(', '), reason: t(`reason.${s.actionRequest.reasonCode}`) })}
                      </p>
                    ) : null}
                    {s.handoff ? (
                      <details className="fr-details">
                        <summary>{t('result.sentTo', { workflow: workflowName(t, s.handoff.workflowId) })}</summary>
                        <HandoffSummary t={t} handoff={s.handoff} />
                      </details>
                    ) : null}
                    {s.crossNotes && s.crossNotes.length ? (
                      <ul className="fr-bullets" aria-label={t('cross.heading')}>
                        {s.crossNotes.map((c) => (
                          <li key={c.id}>{t(`cross.${c.code}`, { a: fieldLabel(s.formId, c.fields[0], language), b: fieldLabel(s.formId, c.fields[1], language) })}</li>
                        ))}
                      </ul>
                    ) : null}
                    <FieldTable t={t} language={language} submission={s} />
                    {s.valuesErased ? <p className="fr-help">{t('mine.erased')}</p> : null}
                    {canValues && !s.valuesErased ? (
                      <div className="fr-values-block">
                        <p className="fr-help">{t('queue.valuesNotice')}</p>
                        {shownValues ? (
                          <>
                            <ValuesList t={t} language={language} formId={s.formId} values={shownValues.values} />
                            {shownValues.detail && shownValues.detail.printableApplicationDraft ? <pre className="fr-draft">{shownValues.detail.printableApplicationDraft}</pre> : null}
                            <button type="button" onClick={() => setValues(null)}>{t('mine.hideValues')}</button>
                          </>
                        ) : (
                          <button type="button" onClick={() => showValues(s)}>{t('queue.showValues')}</button>
                        )}
                      </div>
                    ) : null}
                    {canStatus && next.length ? (
                      <div className="fr-status-controls">
                        <div className="fr-actions">
                          {next.includes('in_review') ? <button type="button" onClick={() => changeStatus(s, { status: 'in_review' })}>{t('queue.startReview')}</button> : null}
                          {next.includes('completed') ? <button type="button" className="fr-danger" onClick={() => changeStatus(s, { status: 'completed' })}>{t('queue.complete')}</button> : null}
                        </div>
                        {next.includes('action_required') ? <AskForm key={`${s.submissionId}:${s.revision}:${s.status}`} t={t} language={language} submission={s} onSend={(body) => changeStatus(s, body)} /> : null}
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
