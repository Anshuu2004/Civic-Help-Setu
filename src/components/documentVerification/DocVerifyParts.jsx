/**
 * Small shared pieces of the document verification pages (#2757): language picker, notice
 * box and the "file or fingerprint" input. Inputs are labelled, touch targets are at least
 * 44 px, and long fingerprints wrap instead of widening the page.
 */
import { DOC_VERIFY_LANGUAGES } from '../../data/documentVerificationStrings.js';
import { fieldStyle, hashStyle, labelStyle, touch } from './docVerifyHelpers.js';

export function LanguagePicker({ id, language, onChange, t }) {
  return (
    <p>
      <label htmlFor={id} style={{ fontWeight: 600, marginRight: '0.5rem' }}>
        {t('language')}
      </label>
      <select id={id} value={language} onChange={(e) => onChange(e.target.value)} style={{ ...touch, padding: '0.35rem' }}>
        {DOC_VERIFY_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </p>
  );
}

const TONES = { info: '#3b82f6', ok: '#10b981', warn: '#f59e0b', error: '#ef4444' };

/** A bordered message. Errors are announced as alerts; `live` makes other tones a polite status. */
export function Notice({ tone = 'info', live = false, children, labelledBy }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : live ? 'status' : undefined}
      aria-labelledby={labelledBy}
      className="glass-panel"
      style={{ padding: '0.8rem 1rem', margin: '0 0 0.9rem', borderLeft: `4px solid ${TONES[tone] || TONES.info}`, overflowWrap: 'anywhere' }}
    >
      {children}
    </div>
  );
}

/**
 * A file input and a fingerprint text input for one document. The parent keeps
 * { file, text } and resolves it with hashFile / normaliseFingerprint on submit.
 */
export function FingerprintInput({ idPrefix, value, onChange, fileLabel, textLabel, hint, invalid = false, errorId }) {
  return (
    <>
      <label htmlFor={`${idPrefix}-file`} style={labelStyle}>
        {fileLabel}
      </label>
      {hint ? (
        <span id={`${idPrefix}-file-hint`} style={{ display: 'block', fontSize: '0.9rem', opacity: 0.85 }}>
          {hint}
        </span>
      ) : null}
      <input
        id={`${idPrefix}-file`}
        type="file"
        aria-describedby={hint ? `${idPrefix}-file-hint` : undefined}
        onChange={(e) => onChange({ ...value, file: (e.target.files && e.target.files[0]) || null })}
        style={fieldStyle}
      />
      <label htmlFor={`${idPrefix}-text`} style={labelStyle}>
        {textLabel}
      </label>
      <input
        id={`${idPrefix}-text`}
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        value={value.text}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid && errorId ? errorId : undefined}
        onChange={(e) => onChange({ ...value, text: e.target.value })}
        style={{ ...fieldStyle, ...hashStyle }}
      />
    </>
  );
}
