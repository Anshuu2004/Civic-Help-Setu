import { useCallback, useId, useMemo, useState } from 'react';
import { TASK_OUTCOMES, TASK_STATUSES } from '../../services/roadSignInspectionWorkflowService.js';
import { errorMessage, fieldErrors, fieldMessage, formatDateTime, isConflict, noteError, useInspectionData, whoLabel } from './inspectionUiHelpers.js';

const STATUS_RANK = Object.freeze({ open: 0, in_progress: 0, completed: 1, cancelled: 2 });

function TaskCard({ task, client, t, language, actor, onChanged, onSuggestChange }) {
  const uid = useId();
  const id = (name) => `${uid}-${name}`;
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState(TASK_OUTCOMES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const isSupervisor = actor?.role === 'supervisor';
  const active = task.status === 'open' || task.status === 'in_progress';

  async function move(status) {
    setError('');
    const closing = status === 'completed' || status === 'cancelled';
    const local = noteError(note, 'note', { required: closing }) || {};
    setErrors(local);
    if (Object.keys(local).length) {
      setError(t('form.fixErrors'));
      return;
    }
    setBusy(true);
    try {
      const body = { status, expectedVersion: task.version };
      if (note.trim()) body.note = note.trim();
      if (status === 'completed') body.outcome = outcome;
      const result = await client.updateTask(task.id, body);
      if (result.suggestedChange) onSuggestChange(result.suggestedChange);
      onChanged(result.suggestedChange ? t('tasks.suggest') : t('tasks.updated'));
    } catch (err) {
      setError(errorMessage(t, err));
      setErrors(fieldErrors(err));
      if (isConflict(err)) onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rsi-card" aria-labelledby={id('title')}>
      <header className="rsi-card-header">
        <h3 id={id('title')} className="rsi-card-title">
          {t('tasks.heading', { id: task.id })}
        </h3>
        <p className="rsi-badges">
          <span className={`rsi-badge rsi-badge--band-${task.priorityBand}`}>{t(`band.${task.priorityBand}`)}</span>{' '}
          <span className={`rsi-badge rsi-badge--zone-${task.zone}`}>{t(`zone.${task.zone}`)}</span>{' '}
          <span className="rsi-badge">{t(`taskStatus.${task.status}`)}</span>
        </p>
      </header>
      <p>
        {t('tasks.for', {
          signClass: t(`signClass.${task.signClass}`),
          assetId: task.assetId,
          finding: t(`finding.${task.finding}`),
          band: t(`band.${task.priorityBand}`),
        })}
      </p>
      <p className="rsi-help">{t('tasks.inspectionOnly')}</p>
      {task.outcome ? (
        <p>
          {t('tasks.outcome')}: {t(`outcome.${task.outcome}`)}
        </p>
      ) : null}
      <details className="rsi-details">
        <summary>{t('queue.history')}</summary>
        <p className={task.auditCheck?.ok === false ? 'rsi-field-error' : 'rsi-help'}>{task.auditCheck?.ok === false ? t('queue.auditBroken') : t('queue.auditOk')}</p>
        <ol className="rsi-plain-list">
          {(task.history || []).map((h, index) => (
            <li key={`${h.at}-${index}`}>
              {t('history.entry', { date: formatDateTime(h.at, language), action: t(`action.${h.action}`), who: whoLabel(t, h.by, h.role, actor) })}
              {h.toStatus ? ` (${t(`taskStatus.${h.toStatus}`)})` : ''}
            </li>
          ))}
        </ol>
        {(task.notes || []).length ? (
          <ul className="rsi-plain-list">
            {task.notes.map((n, index) => (
              <li key={`${n.at}-${index}`} className="rsi-quote">
                {n.note}
              </li>
            ))}
          </ul>
        ) : null}
      </details>

      {active ? (
        <div className="rsi-actions">
          {task.status === 'in_progress' ? (
            <label className="rsi-label" htmlFor={id('outcome')}>
              {t('tasks.outcome')}
              <select id={id('outcome')} className="rsi-input" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {TASK_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {t(`outcome.${o}`)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="rsi-label" htmlFor={id('note')}>
            {t('tasks.note')}
            <textarea
              id={id('note')}
              className="rsi-input"
              rows={2}
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={Boolean(errors.note)}
              aria-describedby={errors.note ? id('note-error') : undefined}
            />
          </label>
          {errors.note ? (
            <p id={id('note-error')} className="rsi-field-error">
              {fieldMessage(t, errors.note)}
            </p>
          ) : null}
          {!isSupervisor ? <p className="rsi-help">{t('tasks.cancelSupervisor')}</p> : null}
          <div className="rsi-button-row">
            {task.status === 'open' ? (
              <button type="button" className="rsi-button rsi-button--primary" disabled={busy} onClick={() => move('in_progress')}>
                {t('tasks.start')}
              </button>
            ) : (
              <button type="button" className="rsi-button rsi-button--primary" disabled={busy} onClick={() => move('completed')}>
                {t('tasks.complete')}
              </button>
            )}
            <button type="button" className="rsi-button rsi-button--danger" disabled={busy || !isSupervisor} onClick={() => move('cancelled')}>
              {t('tasks.cancelTask')}
            </button>
          </div>
          {error ? (
            <p role="alert" className="rsi-field-error">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/** Inspection tasks created after a human approval, with status tracking. */
export default function TaskPanel({ client, t, language, actor, refreshKey, onChanged, onSuggestChange }) {
  const uid = useId();
  const [status, setStatus] = useState('all');
  const load = useCallback(() => client.listTasks({ status: status === 'all' ? undefined : status, limit: 100 }), [client, status]);
  const { data, error, loading } = useInspectionData(load, refreshKey);
  const items = useMemo(
    () =>
      [...(data?.items || [])].sort(
        (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.priorityScore ?? 0) - (a.priorityScore ?? 0) || (a.updatedAt < b.updatedAt ? 1 : -1),
      ),
    [data],
  );

  return (
    <div>
      <div className="rsi-toolbar">
        <label className="rsi-label rsi-label--inline" htmlFor={`${uid}-status`}>
          {t('queue.show')}
          <select id={`${uid}-status`} className="rsi-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">{t('filter.all')}</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`taskStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading && !data ? <p role="status">{t('loading')}</p> : null}
      {error ? (
        <div role="alert" className="rsi-alert rsi-alert--error">
          <p>{errorMessage(t, error)}</p>
          <button type="button" className="rsi-button" onClick={() => onChanged()}>
            {t('retry')}
          </button>
        </div>
      ) : null}
      {!error && data && items.length === 0 ? <p>{t('tasks.empty')}</p> : null}
      <ul className="rsi-card-list">
        {items.map((task) => (
          <li key={`${task.id}:${task.version}`}>
            <TaskCard task={task} client={client} t={t} language={language} actor={actor} onChanged={onChanged} onSuggestChange={onSuggestChange} />
          </li>
        ))}
      </ul>
    </div>
  );
}
