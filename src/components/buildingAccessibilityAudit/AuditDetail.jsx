import { useCallback, useEffect, useState } from 'react';
import { newClientId } from '../../services/buildingAccessibilityAuditClient.js';
import { GUIDED_STEPS, MANUAL_OBSERVATION_KINDS } from '../../services/buildingAccessibilityAuditWorkflow.js';
import GuidedStepForm from './GuidedStepForm.jsx';
import AuditReport from './AuditReport.jsx';
import { checkLabel, errorText, formatDate, requirementText, shortRef, useAuditData } from './auditUiHelpers.js';

function ObservationForm({ client, t, auditId, onDone }) {
  const [element, setElement] = useState(GUIDED_STEPS[0]);
  const [kind, setKind] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function add(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const r = await client.addObservation(auditId, { observationId: newClientId('obs'), element, kind, note });
    setBusy(false);
    if (r.ok) {
      setKind('');
      setNote('');
      onDone(t('obs.added'));
    } else {
      setError(errorText(t, r));
    }
  }
  return (
    <form className="baa-subform" onSubmit={add} noValidate>
      <div className="baa-grid">
        <label className="baa-label" htmlFor="baa-obs-element">
          {t('obs.element')}
          <select id="baa-obs-element" className="baa-input" value={element} onChange={(e) => setElement(e.target.value)}>
            {GUIDED_STEPS.map((el) => <option key={el} value={el}>{t(`element.${el}`)}</option>)}
          </select>
        </label>
        <label className="baa-label" htmlFor="baa-obs-kind">
          {t('obs.kind')}
          <select id="baa-obs-kind" className="baa-input" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('obs.chooseKind')}</option>
            {MANUAL_OBSERVATION_KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </select>
        </label>
      </div>
      <label className="baa-label" htmlFor="baa-obs-note">
        {t('obs.note')}
        <textarea id="baa-obs-note" className="baa-input" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error ? <p role="alert" className="baa-alert baa-alert--error">{error}</p> : null}
      <button type="submit" className="baa-button" disabled={busy}>{t('obs.add')}</button>
    </form>
  );
}

function ResolveControls({ client, t, auditId, observation, onDone }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const id = `baa-resolve-${observation.observationId}`;
  async function resolve(decision) {
    setBusy(true);
    setError(null);
    const r = await client.resolveObservation(auditId, observation.observationId, { decision, note });
    setBusy(false);
    if (r.ok) onDone(t('obs.resolved', { decision: t(`obs.status.${r.decision}`) }));
    else setError(errorText(t, r));
  }
  return (
    <div className="baa-subform">
      <label className="baa-label" htmlFor={id}>
        {t('obs.resolveNote')}
        <input id={id} className="baa-input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error ? <p role="alert" className="baa-alert baa-alert--error">{error}</p> : null}
      <div className="baa-button-row">
        <button type="button" className="baa-button baa-button--primary" disabled={busy} onClick={() => resolve('confirm')}>{t('obs.confirm')}</button>
        <button type="button" className="baa-button" disabled={busy} onClick={() => resolve('reject')}>{t('obs.reject')}</button>
      </div>
    </div>
  );
}

function TextAction({ t, id, label, buttonLabel, minLength, onSubmit, primary = false }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const r = await onSubmit(text);
    setBusy(false);
    if (!r.ok) setError(errorText(t, r));
  }
  return (
    <form className="baa-subform" onSubmit={submit} noValidate>
      <label className="baa-label" htmlFor={id}>
        {label}
        <textarea id={id} className="baa-input" rows={2} minLength={minLength} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {error ? <p role="alert" className="baa-alert baa-alert--error">{error}</p> : null}
      <button type="submit" className={`baa-button${primary ? ' baa-button--primary' : ''}`} disabled={busy}>{buttonLabel}</button>
    </form>
  );
}

const observedText = (t, row) => {
  if (row.observed === undefined || row.observed === null) return '—';
  if (typeof row.observed === 'boolean') return t(row.observed ? 'answer.yes' : 'answer.no');
  return `${row.observed} ${t(`unit.${row.unit}`)} (± ${row.uncertainty})`;
};

/**
 * One audit: guided walkthrough while it is a draft, observations and their review,
 * results from the core evaluation, submission, the auditor's return or independent
 * sign-off, the history, and the remediation report.
 */
export default function AuditDetail({ client, t, language, locale, actor, auditId, onBack, onChanged, refreshKey }) {
  const load = useCallback(() => client.audit(auditId), [client, auditId]);
  const { data, error, loading } = useAuditData(load, refreshKey);
  const [step, setStep] = useState(0);
  const [showReport, setShowReport] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const loadedId = data?.audit?.auditId;
  // Move focus to the audit heading when a different audit opens (keyboard and screen-reader users).
  useEffect(() => {
    if (loadedId) document.getElementById('baa-detail-title')?.focus();
  }, [loadedId]);

  if (loading && !data) return <p role="status">{t('loading')}</p>;
  if (error) {
    return (
      <div>
        <p role="alert" className="baa-alert baa-alert--error">{errorText(t, error)}</p>
        <button type="button" className="baa-button" onClick={onBack}>{t('detail.back')}</button>
      </div>
    );
  }
  if (!data) return null;
  const { audit, standard, evaluation, blockers, integrity, independentSignOffPossible } = data;
  const perms = actor?.permissions || [];
  const mine = audit.surveyorRef === actor?.ref;
  const canEdit = audit.status === 'draft' && perms.includes('record') && (perms.includes('view_all') || mine);
  const canResolve = audit.status === 'draft' && perms.includes('resolve_observation');
  const canReview = audit.status === 'submitted' && perms.includes('sign_off');
  const unresolved = audit.observations.filter((o) => o.status === 'proposed');
  const checks = new Map((standard?.checks || []).map((c) => [c.id, c]));
  const element = GUIDED_STEPS[step];

  async function submit() {
    setSubmitError(null);
    const r = await client.submit(audit.auditId, { revision: audit.revision });
    if (r.ok) onChanged(t('submit.done'));
    else setSubmitError(errorText(t, r));
  }

  return (
    <article className="baa-detail" aria-labelledby="baa-detail-title">
      <button type="button" className="baa-button baa-button--link" onClick={onBack}>{t('detail.back')}</button>
      <h2 id="baa-detail-title" tabIndex={-1}>{t('detail.heading', { building: audit.buildingLabel })}</h2>
      <dl className="baa-facts">
        <div><dt>{t('list.status')}</dt><dd><span className={`baa-badge baa-badge--${audit.status}`}>{t(`status.${audit.status}`)}</span></dd></div>
        <div><dt>{t('detail.standard')}</dt><dd>{audit.standard.title} ({audit.standard.version}) <span className={`baa-badge baa-badge--pack-${audit.standard.status}`}>{t(`packStatus.${audit.standard.status}`)}</span></dd></div>
        <div><dt>{t('detail.reference')}</dt><dd><code>{audit.auditId}</code></dd></div>
        {audit.summary ? (
          <div><dt>{t('detail.progress')}</dt><dd>{t('summary.line', { answered: audit.summary.answered, total: standard ? standard.checks.length : '?', actions: audit.summary.actions, open: audit.summary.openItems })}</dd></div>
        ) : null}
      </dl>
      {audit.standard.status !== 'reviewed' ? <p className="baa-alert baa-alert--warn">{t(`pack.${audit.standard.status}`)}</p> : null}
      {integrity === 'verified' ? <p className="baa-alert baa-alert--info">{t('detail.integrity.verified')}</p> : null}
      {integrity === 'mismatch' ? <p role="alert" className="baa-alert baa-alert--error">{t('detail.integrity.mismatch')}</p> : null}

      {canEdit && standard ? (
        <section className="baa-block" aria-labelledby="baa-steps-title">
          <h3 id="baa-steps-title">{t('steps.heading')}</h3>
          <nav aria-label={t('steps.nav')}>
            <ol className="baa-steps">
              {GUIDED_STEPS.map((el, i) => {
                const count = standard.checks.filter((c) => c.element === el);
                const done = count.filter((c) => audit.answers.some((a) => a.checkId === c.id)).length;
                return (
                  <li key={el}>
                    <button type="button" className="baa-step" aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
                      {`${i + 1}. ${t(`element.${el}`)}`}
                      <span className="baa-muted"> {t('steps.done', { done, total: count.length })}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          <h4>{t('steps.step', { n: step + 1, total: GUIDED_STEPS.length, element: t(`element.${element}`) })}</h4>
          <GuidedStepForm
            key={`${audit.auditId}:${element}:${audit.revision}`}
            client={client}
            t={t}
            audit={audit}
            standard={standard}
            element={element}
            onSaved={onChanged}
          />
          <div className="baa-button-row">
            <button type="button" className="baa-button" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>{t('steps.prev')}</button>
            <button type="button" className="baa-button" disabled={step === GUIDED_STEPS.length - 1} onClick={() => setStep((s) => Math.min(GUIDED_STEPS.length - 1, s + 1))}>{t('steps.next')}</button>
          </div>
        </section>
      ) : null}
      {audit.status !== 'draft' && !canReview ? <p className="baa-hint">{t('steps.readOnly')}</p> : null}

      <section className="baa-block" aria-labelledby="baa-obs-title">
        <h3 id="baa-obs-title">{t('obs.heading')}</h3>
        <p className="baa-hint">{t('obs.help')}</p>
        {audit.observations.length ? (
          <ul className="baa-list">
            {audit.observations.map((o) => {
              const independent = o.recordedByRef !== actor?.ref && !mine;
              return (
                <li key={o.observationId} className="baa-list-item">
                  <p>
                    <strong>{t(`element.${o.element}`)}: {t(`kind.${o.kind}`)}</strong>{' '}
                    <span className={`baa-badge baa-badge--obs-${o.status}`}>{t(`obs.status.${o.status}`)}</span>
                  </p>
                  <p>{o.note}</p>
                  {o.resolutionNote ? <p className="baa-muted">{t('obs.resolution', { note: o.resolutionNote })}</p> : null}
                  {o.status === 'proposed' && canResolve && independent ? (
                    <ResolveControls client={client} t={t} auditId={audit.auditId} observation={o} onDone={onChanged} />
                  ) : null}
                  {o.status === 'proposed' && canResolve && !independent ? <p className="baa-hint">{t('obs.notIndependent')}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : <p>{t('obs.none')}</p>}
        {canEdit ? <ObservationForm client={client} t={t} auditId={audit.auditId} onDone={onChanged} /> : null}
      </section>

      {canEdit ? (
        <section className="baa-block" aria-labelledby="baa-submit-title">
          <h3 id="baa-submit-title">{t('submit.heading')}</h3>
          <p className="baa-hint">{t('submit.help')}</p>
          {unresolved.length ? <p className="baa-alert baa-alert--warn">{t('submit.waiting', { count: unresolved.length })}</p> : null}
          {submitError ? <p role="alert" className="baa-alert baa-alert--error">{submitError}</p> : null}
          <button type="button" className="baa-button baa-button--primary" onClick={submit}>{t('submit.button')}</button>
        </section>
      ) : null}

      {canReview ? (
        <section className="baa-block" aria-labelledby="baa-review-title">
          <h3 id="baa-review-title">{t('review.heading')}</h3>
          {blockers.length ? (
            <p className="baa-alert baa-alert--warn">{t('review.blockers', { list: blockers.map((b) => t(`blocker.${b}`)).join(', ') })}</p>
          ) : null}
          {independentSignOffPossible && actor?.hasCredential ? (
            <>
              <p className="baa-hint">{t('signoff.help')}</p>
              <TextAction
                t={t}
                id="baa-signoff-statement"
                label={t('signoff.statement')}
                buttonLabel={t('signoff.button')}
                minLength={10}
                primary
                onSubmit={async (statement) => {
                  const r = await client.signOff(audit.auditId, { statement });
                  if (r.ok) onChanged(t('signoff.done'));
                  return r;
                }}
              />
            </>
          ) : (
            <p className="baa-hint">{independentSignOffPossible ? t('you.noCredential') : t('signoff.notIndependent')}</p>
          )}
          <TextAction
            t={t}
            id="baa-return-reason"
            label={t('return.reason')}
            buttonLabel={t('return.button')}
            minLength={5}
            onSubmit={async (reason) => {
              const r = await client.returnToDraft(audit.auditId, { reason });
              if (r.ok) onChanged(t('return.done'));
              return r;
            }}
          />
        </section>
      ) : null}

      {evaluation ? (
        <section className="baa-block" aria-labelledby="baa-eval-title">
          <h3 id="baa-eval-title">{t('eval.heading')}</h3>
          <div className="baa-table-wrap" role="region" aria-label={t('eval.caption')} tabIndex={0}>
            <table className="baa-table">
              <caption>{t('eval.caption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('eval.check')}</th>
                  <th scope="col">{t('eval.element')}</th>
                  <th scope="col">{t('eval.result')}</th>
                  <th scope="col">{t('eval.observed')}</th>
                  <th scope="col">{t('eval.limit')}</th>
                </tr>
              </thead>
              <tbody>
                {evaluation.rows.map((row) => (
                  <tr key={row.checkId}>
                    <th scope="row">{checkLabel(t, checks.get(row.checkId) || { id: row.checkId })}</th>
                    <td>{t(`element.${row.element}`)}</td>
                    <td><span className={`baa-result baa-result--${row.result}`}>{t(`result.${row.result}`)}</span></td>
                    <td>{observedText(t, row)}</td>
                    <td>{requirementText(t, checks.get(row.checkId))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="baa-block" aria-labelledby="baa-history-title">
        <h3 id="baa-history-title">{t('detail.history')}</h3>
        <ol className="baa-history">
          {[...audit.history].reverse().map((h, i) => (
            <li key={`${h.at}-${i}`}>
              {t('history.item', { date: formatDate(h.at, locale), event: t(`history.${h.event}`), who: h.byRef === actor?.ref ? t('history.you') : shortRef(h.byRef) })}
            </li>
          ))}
        </ol>
        {audit.returns.length ? (
          <>
            <h4>{t('detail.returns')}</h4>
            <ul>{audit.returns.map((r) => <li key={r.at}>{formatDate(r.at, locale)}: {r.reason}</li>)}</ul>
          </>
        ) : null}
      </section>

      <section className="baa-block">
        <button type="button" className="baa-button" aria-expanded={showReport} aria-controls="baa-report-region" onClick={() => setShowReport((v) => !v)}>
          {showReport ? t('report.hide') : t('report.show')}
        </button>
        <div id="baa-report-region">
          {showReport ? <AuditReport client={client} t={t} language={language} locale={locale} auditId={audit.auditId} standard={standard} refreshKey={refreshKey} /> : null}
        </div>
      </section>
    </article>
  );
}
