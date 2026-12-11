/**
 * One field of a form under review (#2755): its value, where it came from, the OCR
 * confidence band in words (not only colour), the format checks, and the controls to
 * confirm, correct or keep it. Identity numbers stay masked until the applicant asks to
 * edit them. Every control has a visible label and is reachable by keyboard; the result of
 * each action is announced by the page's live region.
 */
import { useEffect, useRef, useState } from 'react';
import { localized, optionLabel } from '../../data/formOcrGovernmentForms.js';

const INPUT_MODE = Object.freeze({ number: 'numeric', phone: 'tel', pincode: 'numeric', aadhaar: 'numeric', email: 'email' });

export default function FieldReviewCard({ t, language, def, field, flagged = false, onConfirm, onCorrect, onAcknowledge, onReveal }) {
  const id = `fr-field-${field.key}`;
  const [draft, setDraft] = useState(field.masked ? '' : field.displayValue);
  const [revealed, setRevealed] = useState(!field.masked);
  const [seen, setSeen] = useState(field.displayValue);
  const focusAfter = useRef(null);
  if (seen !== field.displayValue) {
    // The value changed (saved correction): start the next edit from it, masked again if needed.
    setSeen(field.displayValue);
    setDraft(field.masked ? '' : field.displayValue);
    setRevealed(!field.masked);
  }

  const label = localized(def.label, language);
  const help = localized(def.help, language);
  const isEnum = Array.isArray(def.options);
  const shown = isEnum && def.options.includes(field.displayValue) ? optionLabel(def, field.displayValue, language) : field.displayValue;
  const sourceText = field.source === 'ocr' ? t(`band.${field.band}`) : field.displayValue === '' ? t('band.none') : t('source.manual');
  const issuesVisible = field.status !== 'pending' && field.issues.length > 0;
  const openIssues = issuesVisible && field.issues.some((i) => !i.acknowledged);
  const canConfirm = field.status === 'needs_review' || field.status === 'pending';
  const describedBy = [`${id}-value`, `${id}-help`, issuesVisible ? `${id}-issues` : null].filter(Boolean).join(' ');

  // Keeps keyboard focus in this field when the control that was used disappears.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const el = document.getElementById(target === 'input' ? `${id}-input` : id) || document.getElementById(id);
    if (el) el.focus();
  });

  const reveal = () => {
    const value = onReveal();
    if (typeof value === 'string') {
      focusAfter.current = 'input';
      setDraft(value);
      setRevealed(true);
    }
  };

  const save = (event) => {
    event.preventDefault();
    focusAfter.current = 'input';
    onCorrect(draft);
  };

  const confirm = () => {
    focusAfter.current = 'field';
    onConfirm();
  };

  const keep = (code) => {
    focusAfter.current = 'field';
    onAcknowledge(code);
  };

  return (
    <fieldset id={id} tabIndex={-1} className={`fr-field fr-band-${field.source === 'ocr' ? field.band : 'none'} fr-status-${field.status}`}>
      <legend>
        <span className="fr-field-label">{label}</span>{' '}
        <span className="fr-tag">{def.required ? t('field.required') : t('field.optional')}</span>
      </legend>
      <p className="fr-badges">
        <span className={`fr-badge fr-badge-band fr-badge-${field.source === 'ocr' ? field.band : 'none'}`}>{sourceText}</span>{' '}
        <span className={`fr-badge fr-badge-status fr-badge-${field.status}`}>{t(`status.${field.status}`)}</span>
      </p>
      {flagged ? <p className="fr-note fr-note-warn">{t('field.flagged')}</p> : null}
      <p id={`${id}-value`} className="fr-value">
        <span className="fr-value-label">{t('field.value')}:</span>{' '}
        <bdi>{shown === '' ? t('field.empty') : shown}</bdi>
        {field.masked ? <span className="fr-help"> {t('field.masked')}</span> : null}
      </p>
      <p id={`${id}-help`} className="fr-help">{help}</p>
      {issuesVisible ? (
        <ul id={`${id}-issues`} className="fr-issues" aria-label={t('field.issues')}>
          {field.issues.map((issue) => (
            <li key={issue.code} className={issue.acknowledged ? 'fr-issue fr-issue-kept' : 'fr-issue'}>
              <span id={`${id}-issue-${issue.code}`}>{t(`issue.${issue.code}`)}</span>{' '}
              {issue.acknowledged ? (
                <span className="fr-badge">{t('field.kept')}</span>
              ) : (
                <button type="button" className="fr-link-button" onClick={() => keep(issue.code)} aria-describedby={`${id}-issue-${issue.code}`}>
                  {t('field.keep')}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <form className="fr-correct" onSubmit={save}>
        {field.masked && !revealed ? (
          <button type="button" onClick={reveal} aria-describedby={`${id}-value`}>{t('field.reveal')}</button>
        ) : (
          <>
            <label htmlFor={`${id}-input`}>{t('field.correct')}</label>
            <div className="fr-correct-row">
              {isEnum ? (
                <select
                  id={`${id}-input`}
                  value={def.options.includes(draft) ? draft : ''}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={openIssues ? 'true' : undefined}
                >
                  <option value="">{t('field.choose')}</option>
                  {def.options.map((o) => <option key={o} value={o}>{optionLabel(def, o, language)}</option>)}
                </select>
              ) : (
                <input
                  id={`${id}-input`}
                  type="text"
                  inputMode={INPUT_MODE[def.type]}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={def.maxLength || 300}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={openIssues ? 'true' : undefined}
                />
              )}
              <button type="submit">{t('field.save')}</button>
            </div>
          </>
        )}
        {canConfirm ? (
          <button type="button" className="fr-confirm" onClick={confirm} aria-describedby={`${id}-value`}>{t('field.confirm')}</button>
        ) : null}
      </form>
    </fieldset>
  );
}
