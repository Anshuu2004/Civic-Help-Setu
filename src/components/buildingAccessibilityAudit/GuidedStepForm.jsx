import { useState } from 'react';
import { MEASURE_SOURCES } from '../../services/buildingAccessibilityWalkthroughService.js';
import { answerErrors, checkLabel, errorText, requirementText } from './auditUiHelpers.js';

const domId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '-');

/** Form state of one check from its stored answer. */
function initialState(stored) {
  const a = stored && stored.answer;
  if (!a) return { mode: '', value: '', source: '', uncertainty: '', reason: '', note: '' };
  if (a.notAssessed) return { mode: 'not_assessed', value: '', source: '', uncertainty: '', reason: a.reason || '', note: '' };
  if (a.exception) return { mode: 'exception', value: '', source: '', uncertainty: '', reason: '', note: a.exception.note || '' };
  if (typeof a.value === 'boolean') return { mode: a.value ? 'yes' : 'no', value: '', source: '', uncertainty: '', reason: '', note: '' };
  return { mode: 'measured', value: String(a.value), source: a.source || '', uncertainty: String(a.uncertainty ?? ''), reason: '', note: '' };
}

const toNumber = (v) => (String(v).trim() === '' ? null : Number(String(v).replace(',', '.')));

/** Answer in the core format, or null when the check was left unanswered. */
function toAnswer(check, s) {
  if (s.mode === 'not_assessed') return { checkId: check.id, notAssessed: true, reason: s.reason };
  if (s.mode === 'exception') return { checkId: check.id, exception: { note: s.note } };
  if (s.mode === 'yes' || s.mode === 'no') return { checkId: check.id, value: s.mode === 'yes' };
  if (s.mode === 'measured') return { checkId: check.id, value: toNumber(s.value), unit: check.unit, source: s.source, uncertainty: toNumber(s.uncertainty) };
  return null;
}

/**
 * One step of the guided walkthrough: every check of one element, each as a fieldset
 * with a measured value (tape, laser or document, never a photo estimate), yes / no,
 * "not assessed" with a reason, or a documented exception. Saving sends the step to the
 * workflow, which validates each answer with the core rules.
 */
export default function GuidedStepForm({ client, t, audit, standard, element, onSaved }) {
  const checks = standard.checks.filter((c) => c.element === element);
  const stored = new Map((audit.answers || []).map((a) => [a.checkId, a]));
  const [form, setForm] = useState(() => Object.fromEntries(checks.map((c) => [c.id, initialState(stored.get(c.id))])));
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const synthetic = standard.status === 'synthetic';

  const update = (checkId, patch) => setForm((f) => ({ ...f, [checkId]: { ...f[checkId], ...patch } }));

  async function save(event) {
    event.preventDefault();
    const answers = checks.map((c) => toAnswer(c, form[c.id])).filter(Boolean);
    if (!answers.length) {
      setError(t('steps.nothing'));
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErrors({});
    const r = await client.saveAnswers(audit.auditId, { answers, revision: audit.revision });
    setBusy(false);
    if (r.ok) {
      onSaved(t('steps.saved'));
      return;
    }
    setFieldErrors(answerErrors(r.errors));
    setError(errorText(t, r));
    if (r.code === 'stale') onSaved(null);
  }

  return (
    <form className="baa-step-form" onSubmit={save} noValidate aria-describedby="baa-no-images">
      <p id="baa-no-images" className="baa-hint">{t('answer.noImages')}</p>
      {checks.map((check) => {
        const id = domId(check.id);
        const s = form[check.id];
        const err = fieldErrors[check.id];
        const modes = check.type === 'boolean' ? ['yes', 'no', 'not_assessed', 'exception'] : ['measured', 'not_assessed', 'exception'];
        const describedBy = [`${id}-req`, err ? `${id}-err` : null].filter(Boolean).join(' ');
        return (
          <fieldset key={check.id} className={`baa-check${err ? ' baa-check--error' : ''}`} aria-describedby={describedBy}>
            <legend>{checkLabel(t, check)}</legend>
            <p id={`${id}-req`} className="baa-hint">
              {requirementText(t, check)}
              {synthetic ? ` ${t('check.syntheticValue')}` : ''}
            </p>
            <fieldset className="baa-radios">
              <legend className="baa-sublegend">{t('answer.how')}</legend>
              {modes.map((mode) => (
                <label key={mode} className="baa-radio" htmlFor={`${id}-${mode}`}>
                  <input
                    type="radio"
                    id={`${id}-${mode}`}
                    name={`ans-${id}`}
                    value={mode}
                    checked={s.mode === mode}
                    onChange={() => update(check.id, { mode })}
                  />
                  {t(`answer.${mode}`)}
                </label>
              ))}
            </fieldset>
            {s.mode === 'measured' ? (
              <div className="baa-grid">
                <label className="baa-label" htmlFor={`${id}-value`}>
                  {t('answer.value', { unit: t(`unit.${check.unit}`) })}
                  <input
                    id={`${id}-value`}
                    className="baa-input"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={s.value}
                    aria-invalid={err === 'value' ? 'true' : undefined}
                    onChange={(e) => update(check.id, { value: e.target.value })}
                  />
                </label>
                <label className="baa-label" htmlFor={`${id}-source`}>
                  {t('answer.source')}
                  <select
                    id={`${id}-source`}
                    className="baa-input"
                    value={s.source}
                    aria-invalid={err && err.startsWith('source') ? 'true' : undefined}
                    onChange={(e) => update(check.id, { source: e.target.value })}
                  >
                    <option value="">{t('answer.chooseSource')}</option>
                    {MEASURE_SOURCES.map((src) => <option key={src} value={src}>{t(`source.${src}`)}</option>)}
                  </select>
                </label>
                <label className="baa-label" htmlFor={`${id}-unc`}>
                  {t('answer.uncertainty', { unit: t(`unit.${check.unit}`) })}
                  <input
                    id={`${id}-unc`}
                    className="baa-input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={s.uncertainty}
                    aria-invalid={err === 'uncertainty' ? 'true' : undefined}
                    onChange={(e) => update(check.id, { uncertainty: e.target.value })}
                  />
                </label>
              </div>
            ) : null}
            {s.mode === 'not_assessed' ? (
              <label className="baa-label" htmlFor={`${id}-reason`}>
                {t('answer.reason')}
                <textarea id={`${id}-reason`} className="baa-input" rows={2} maxLength={300} value={s.reason} onChange={(e) => update(check.id, { reason: e.target.value })} />
              </label>
            ) : null}
            {s.mode === 'exception' ? (
              <label className="baa-label" htmlFor={`${id}-note`}>
                {t('answer.exceptionNote')}
                <textarea id={`${id}-note`} className="baa-input" rows={3} maxLength={500} value={s.note} onChange={(e) => update(check.id, { note: e.target.value })} />
              </label>
            ) : null}
            {err ? <p id={`${id}-err`} className="baa-field-error">{t(`answerError.${err}`) === `answerError.${err}` ? t('answerError.value') : t(`answerError.${err}`)}</p> : null}
          </fieldset>
        );
      })}
      {error ? <p role="alert" className="baa-alert baa-alert--error">{error}</p> : null}
      <div className="baa-button-row">
        <button type="submit" className="baa-button baa-button--primary" disabled={busy} aria-busy={busy ? 'true' : undefined}>
          {t('steps.save')}
        </button>
      </div>
    </form>
  );
}
