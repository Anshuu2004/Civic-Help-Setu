/**
 * Field review for one handwritten counter intake record (#2756).
 *
 * Shows each field of the core record (src/services/handwrittenCounterIntakeService.js) with
 * its uncertainty level and reasons as text, where the value came from, a labelled input,
 * and two separate actions: save a correction (the core's `edit`, which clears an earlier
 * check) and mark this one field as checked (the core's `verify`). There is no "check all".
 *
 * The order is fixed when the record opens (least certain first, from the core's
 * reviewList), so fields do not jump around while staff work through them.
 */
import { CheckCircle2, CircleDashed } from 'lucide-react';
import { looksLikeIdentityNumber } from '../../services/handwrittenIntakeWorkflow';

const INPUT_MODES = { phone: 'tel', digits: 'numeric', date: 'text', text: 'text' };

export default function IntakeRecordReview({ t, fields, drafts, onDraft, onSave, onVerify, busy }) {
  return (
    <ol className="hci-fields">
      {fields.map((f) => {
        const label = t(`field_${f.key}`) === `field_${f.key}` ? f.label : t(`field_${f.key}`);
        const draft = drafts[f.key] ?? '';
        const dirty = draft !== f.text;
        const identity = f.type !== 'phone' && looksLikeIdentityNumber(draft);
        const inputId = `hci-field-${f.key}`;
        const describedBy = [`${inputId}-reasons`, identity ? `${inputId}-identity` : null, dirty ? `${inputId}-dirty` : null].filter(Boolean).join(' ');
        const reasons = f.uncertainty.reasons;
        return (
          <li key={f.key} className={`hci-field hci-field--${f.uncertainty.level}${f.verified ? ' hci-field--checked' : ''}`}>
            <fieldset>
              <legend>{label}</legend>
              <p className="hci-level">
                <strong>{t('uncertainty')}:</strong> {t(`level_${f.uncertainty.level}`)}
              </p>
              <div id={`${inputId}-reasons`}>
                {reasons.length ? (
                  <>
                    <p className="hci-sub">{t('reasons')}:</p>
                    <ul className="hci-reasons">
                      {reasons.map((r) => <li key={r}>{t(`reason_${r}`)}</li>)}
                    </ul>
                  </>
                ) : (
                  <p className="hci-sub">{t('noReasons')}</p>
                )}
              </div>
              <p className="hci-source">
                {f.source === 'recogniser' ? t('sourceRecogniser', { confidence: Math.round((f.confidence || 0) * 100) }) : t('sourceManual')}
              </p>
              <label htmlFor={inputId} className="hci-label">{t('valueLabel', { field: label })}</label>
              <input
                id={inputId}
                className="hci-input"
                type="text"
                inputMode={INPUT_MODES[f.type] || 'text'}
                autoComplete="off"
                spellCheck={false}
                value={draft}
                maxLength={500}
                aria-invalid={identity ? 'true' : undefined}
                aria-describedby={describedBy}
                onChange={(e) => onDraft(f.key, e.target.value)}
              />
              {identity && <p id={`${inputId}-identity`} className="hci-warn" role="alert">{t('identityWarning')}</p>}
              {dirty && <p id={`${inputId}-dirty`} className="hci-hint">{t('saveFirst')}</p>}
              <div className="hci-actions">
                <button type="button" id={`${inputId}-save`} className="hci-btn" onClick={() => onSave(f.key)} disabled={busy || !dirty}>
                  {t('saveChange')}
                </button>
                <button
                  type="button"
                  id={`${inputId}-verify`}
                  className="hci-btn hci-btn--primary"
                  onClick={() => onVerify(f.key)}
                  disabled={busy || dirty || identity || f.verified}
                >
                  {t('markChecked')}
                </button>
              </div>
              <p className={f.verified ? 'hci-state hci-state--ok' : 'hci-state'}>
                {f.verified ? <CheckCircle2 size={18} aria-hidden="true" /> : <CircleDashed size={18} aria-hidden="true" />}
                <span>{f.verified ? t('checked') : t('notChecked')}</span>
              </p>
            </fieldset>
          </li>
        );
      })}
    </ol>
  );
}
