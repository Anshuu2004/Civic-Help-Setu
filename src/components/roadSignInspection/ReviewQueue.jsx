import { useCallback, useId, useMemo, useState } from 'react';
import {
  DAMAGE_TYPES,
  FACE_CONDITIONS,
  INSPECTION_CONDITIONS,
  OBSTRUCTION_CAUSES,
  REPORT_STATUSES,
  validateInspectionInput,
} from '../../services/roadSignInspectionWorkflowService.js';
import { TILT_OPTIONS, errorMessage, fieldErrors, fieldMessage, formatDateTime, isConflict, noteError, useInspectionData, whoLabel } from './inspectionUiHelpers.js';

const PRIORITY_ZONES = Object.freeze(['school_zone', 'intersection']);

function toCorrectionForm(observation) {
  return {
    condition: observation.condition,
    obstructionPercent: String(observation.obstructionPercent ?? 0),
    faceCondition: observation.faceCondition || 'clear',
    tiltDeg: String(TILT_OPTIONS.includes(observation.tiltDeg) ? observation.tiltDeg : 0),
    damageType: observation.damageType || 'none',
    obstructionCause: observation.obstructionCause || 'none',
  };
}

function fromCorrectionForm(form) {
  if (form.condition === 'possibly_missing') return { condition: form.condition };
  return {
    condition: form.condition,
    obstructionPercent: Number(form.obstructionPercent),
    faceCondition: form.faceCondition,
    tiltDeg: Number(form.tiltDeg),
    damageType: form.damageType,
    obstructionCause: form.obstructionCause,
  };
}

function ReportCard({ report, client, t, language, actor, onChanged }) {
  const uid = useId();
  const id = (name) => `${uid}-${name}`;
  const [correcting, setCorrecting] = useState(false);
  const [note, setNote] = useState('');
  const [form, setForm] = useState(() => toCorrectionForm(report.observation));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});

  const pending = report.status === 'pending_review';
  const isSupervisor = actor?.role === 'supervisor';
  const ownWork = Boolean(actor) && (report.submittedBy === actor.ref || report.lastCorrectedBy === actor.ref);
  const auditOk = report.auditCheck?.ok !== false;
  const canDecide = pending && isSupervisor && !ownWork && auditOk;
  const assessment = report.assessment || {};
  const priority = assessment.priority || {};
  const parts = priority.parts || {};
  const titleId = id('title');

  /** Same checks as the server, so field messages show even when the API returns only a generic error. */
  function localErrors(decision) {
    const found = { ...noteError(note, 'note') };
    if (decision === 'correct') {
      const merged = { ...report.observation, ...fromCorrectionForm(form), assetId: report.assetId };
      const check = validateInspectionInput(merged, { now: report.createdAt });
      for (const e of check.errors) if (!found[`correction.${e.field}`]) found[`correction.${e.field}`] = e.code;
    }
    return found;
  }

  async function decide(decision) {
    setError('');
    const local = localErrors(decision);
    setErrors(local);
    if (Object.keys(local).length) {
      setError(t('form.fixErrors'));
      return;
    }
    setBusy(true);
    try {
      const body = { decision, note, expectedRevision: report.revision };
      if (decision === 'correct') body.correction = fromCorrectionForm(form);
      const result = await client.reviewReport(report.id, body);
      let message = t('queue.rejected');
      if (decision === 'correct') message = t('queue.corrected');
      else if (decision === 'approve') message = result.task ? t('queue.taskCreated', { id: result.task.id }) : t('queue.approvedNoTask');
      onChanged(message);
    } catch (err) {
      setError(errorMessage(t, err));
      setErrors(fieldErrors(err));
      if (isConflict(err)) onChanged();
    } finally {
      setBusy(false);
    }
  }

  const setField = (name, value) => setForm((prev) => ({ ...prev, [name]: value }));
  const correctionInvalid = (field) => {
    const code = errors[`correction.${field}`];
    return { 'aria-invalid': Boolean(code), 'aria-describedby': code ? id(`c-${field}-error`) : undefined };
  };
  const correctionError = (field) => {
    const code = errors[`correction.${field}`];
    return code ? (
      <p id={id(`c-${field}-error`)} className="rsi-field-error">
        {fieldMessage(t, code)}
      </p>
    ) : null;
  };

  return (
    <article className="rsi-card" aria-labelledby={titleId}>
      <header className="rsi-card-header">
        <h3 id={titleId} className="rsi-card-title">
          {t('queue.heading', { signClass: t(`signClass.${report.signClass}`), assetId: report.assetId })}
        </h3>
        <p className="rsi-badges">
          <span className={`rsi-badge rsi-badge--band-${priority.band || 'P4'}`}>{t(`band.${priority.band || 'P4'}`)}</span>{' '}
          <span className={`rsi-badge rsi-badge--zone-${report.zone}`}>{t(`zone.${report.zone}`)}</span>{' '}
          <span className="rsi-badge">{t(`reportStatus.${report.status}`)}</span>
        </p>
      </header>

      <dl className="rsi-facts">
        <div>
          <dt>{t('queue.condition')}</dt>
          <dd>{t(`condition.${report.observation?.condition}`)}</dd>
        </div>
        <div>
          <dt>{t('queue.finding')}</dt>
          <dd>{t(`finding.${assessment.finding}`)}</dd>
        </div>
        {assessment.readability ? (
          <div>
            <dt>{t('queue.readability')}</dt>
            <dd>{assessment.readability.score}</dd>
          </div>
        ) : null}
        <div>
          <dt>{t('queue.priority')}</dt>
          <dd>
            {t(`band.${priority.band || 'P4'}`)}
            {priority.parts ? (
              <span className="rsi-help">
                {' '}
                {t('queue.why', { zone: parts.zone, signClass: parts.signClass, finding: parts.finding, overdue: parts.overdue, score: priority.score })}
              </span>
            ) : null}
          </dd>
        </div>
      </dl>

      <p className="rsi-help">
        {t('queue.sentBy', { who: whoLabel(t, report.submittedBy, report.submittedRole, actor), date: formatDateTime(report.createdAt, language), revision: report.revision })}
      </p>
      {report.observation?.note ? <p className="rsi-quote">{report.observation.note}</p> : null}

      {(assessment.warnings || []).length ? (
        <div className="rsi-alert rsi-alert--warn">
          <p>
            <strong>{t('queue.warning')}</strong>
          </p>
          <ul className="rsi-plain-list">
            {assessment.warnings.map((w) => (
              <li key={w}>{t(`warning.${w}`)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {report.decision ? (
        <p>{t('queue.decision', { decision: t(`reportStatus.${report.status}`), who: whoLabel(t, report.decision.by, report.decision.role, actor) })}</p>
      ) : null}

      <details className="rsi-details">
        <summary>{t('queue.history')}</summary>
        <p className={auditOk ? 'rsi-help' : 'rsi-field-error'}>{auditOk ? t('queue.auditOk') : t('queue.auditBroken')}</p>
        <ol className="rsi-plain-list">
          {(report.history || []).map((h, index) => (
            <li key={`${h.at}-${index}`}>
              {t('history.entry', { date: formatDateTime(h.at, language), action: t(`action.${h.action}`), who: whoLabel(t, h.by, h.role, actor) })}
            </li>
          ))}
        </ol>
        {(report.reviewNotes || []).length ? (
          <ul className="rsi-plain-list">
            {report.reviewNotes.map((n, index) => (
              <li key={`${n.at}-${index}`} className="rsi-quote">
                {t(`queue.${n.decision}`)}: {n.note}
              </li>
            ))}
          </ul>
        ) : null}
      </details>

      {pending ? (
        <div className="rsi-actions">
          {correcting ? (
            <fieldset className="rsi-fieldset">
              <legend>{t('queue.correct')}</legend>
              <div className="rsi-grid">
                <label className="rsi-label" htmlFor={id('c-condition')}>
                  {t('form.condition')}
                  <select id={id('c-condition')} className="rsi-input" value={form.condition} onChange={(e) => setField('condition', e.target.value)}>
                    {INSPECTION_CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {t(`condition.${c}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {form.condition !== 'possibly_missing' ? (
                  <>
                    <div>
                      <label className="rsi-label" htmlFor={id('c-obstruction')}>
                        {t('form.obstruction')}
                        <input
                          id={id('c-obstruction')}
                          className="rsi-input"
                          type="number"
                          min="0"
                          max="100"
                          step="5"
                          value={form.obstructionPercent}
                          onChange={(e) => setField('obstructionPercent', e.target.value)}
                          aria-invalid={Boolean(errors['correction.obstructionPercent'])}
                          aria-describedby={errors['correction.obstructionPercent'] ? id('c-obstruction-error') : undefined}
                        />
                      </label>
                      {errors['correction.obstructionPercent'] ? (
                        <p id={id('c-obstruction-error')} className="rsi-field-error">
                          {fieldMessage(t, errors['correction.obstructionPercent'])}
                        </p>
                      ) : null}
                    </div>
                    <label className="rsi-label" htmlFor={id('c-face')}>
                      {t('form.face')}
                      <select id={id('c-face')} className="rsi-input" value={form.faceCondition} onChange={(e) => setField('faceCondition', e.target.value)}>
                        {FACE_CONDITIONS.map((f) => (
                          <option key={f} value={f}>
                            {t(`face.${f}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="rsi-label" htmlFor={id('c-tilt')}>
                      {t('form.tilt')}
                      <select id={id('c-tilt')} className="rsi-input" value={form.tiltDeg} onChange={(e) => setField('tiltDeg', e.target.value)}>
                        {TILT_OPTIONS.map((deg) => (
                          <option key={deg} value={String(deg)}>
                            {t(`tilt.${deg}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div>
                      <label className="rsi-label" htmlFor={id('c-damage')}>
                        {t('form.damage')}
                        <select
                          id={id('c-damage')}
                          className="rsi-input"
                          value={form.damageType}
                          onChange={(e) => setField('damageType', e.target.value)}
                          {...correctionInvalid('damageType')}
                        >
                          {DAMAGE_TYPES.map((d) => (
                            <option key={d} value={d}>
                              {t(`damage.${d}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {correctionError('damageType')}
                    </div>
                    <div>
                      <label className="rsi-label" htmlFor={id('c-cause')}>
                        {t('form.cause')}
                        <select
                          id={id('c-cause')}
                          className="rsi-input"
                          value={form.obstructionCause}
                          onChange={(e) => setField('obstructionCause', e.target.value)}
                          {...correctionInvalid('obstructionCause')}
                        >
                          {OBSTRUCTION_CAUSES.map((c) => (
                            <option key={c} value={c}>
                              {t(`cause.${c}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {correctionError('obstructionCause')}
                    </div>
                  </>
                ) : null}
              </div>
            </fieldset>
          ) : null}

          <label className="rsi-label" htmlFor={id('note')}>
            {t('queue.reason')}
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

          {!isSupervisor ? <p className="rsi-help">{t('queue.supervisorOnly')}</p> : ownWork ? <p className="rsi-help">{t('queue.ownWork')}</p> : null}

          <div className="rsi-button-row">
            {correcting ? (
              <>
                <button type="button" className="rsi-button rsi-button--primary" disabled={busy} onClick={() => decide('correct')}>
                  {t('queue.saveCorrection')}
                </button>
                <button type="button" className="rsi-button" disabled={busy} onClick={() => setCorrecting(false)}>
                  {t('queue.cancel')}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="rsi-button rsi-button--primary" disabled={busy || !canDecide} onClick={() => decide('approve')}>
                  {t('queue.approve')}
                </button>
                <button type="button" className="rsi-button rsi-button--danger" disabled={busy || !canDecide} onClick={() => decide('reject')}>
                  {t('queue.reject')}
                </button>
                <button type="button" className="rsi-button" disabled={busy || !auditOk} onClick={() => setCorrecting(true)}>
                  {t('queue.correct')}
                </button>
              </>
            )}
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

/** Dashboard list of inspection reports for review, sorted by the core priority score. */
export default function ReviewQueue({ client, t, language, actor, refreshKey, onChanged }) {
  const uid = useId();
  const [status, setStatus] = useState('pending_review');
  const [priorityOnly, setPriorityOnly] = useState(false);
  const load = useCallback(() => client.listReports({ status, limit: 100 }), [client, status]);
  const { data, error, loading } = useInspectionData(load, refreshKey);

  const items = useMemo(
    () =>
      (data?.items || [])
        .filter((r) => !priorityOnly || PRIORITY_ZONES.includes(r.zone))
        .sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0) || (a.updatedAt < b.updatedAt ? 1 : -1)),
    [data, priorityOnly],
  );

  return (
    <div>
      <div className="rsi-toolbar">
        <label className="rsi-label rsi-label--inline" htmlFor={`${uid}-status`}>
          {t('queue.show')}
          <select id={`${uid}-status`} className="rsi-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {REPORT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`reportStatus.${s}`)}
              </option>
            ))}
            <option value="all">{t('filter.all')}</option>
          </select>
        </label>
        <label className="rsi-choice">
          <input type="checkbox" checked={priorityOnly} onChange={(e) => setPriorityOnly(e.target.checked)} />
          <span>{t('queue.priorityOnly')}</span>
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
      {!error && data && items.length === 0 ? <p>{t('queue.empty')}</p> : null}
      <ul className="rsi-card-list">
        {items.map((r) => (
          <li key={`${r.id}:${r.version}`}>
            <ReportCard report={r} client={client} t={t} language={language} actor={actor} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </div>
  );
}
