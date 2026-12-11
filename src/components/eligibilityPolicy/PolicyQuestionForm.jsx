/**
 * Questions generated from a published rule set (#2754). Only the fields the rules read
 * are asked. Every question can be left as "I do not know", which the engine treats as
 * missing information, never as a "no". No free text, no names, no ID numbers.
 */

function NumberQuestion({ id, field, q, value, onChange, t, invalid }) {
  const helpId = `${id}-help`;
  return (
    <div className="epw-field">
      <label htmlFor={id} className="epw-label">
        {q.label}
      </label>
      <input
        id={id}
        name={field}
        className="epw-input epw-input--number"
        type="number"
        inputMode="numeric"
        min={q.min}
        max={q.max}
        value={value ?? ''}
        aria-describedby={helpId}
        aria-invalid={invalid ? 'true' : undefined}
        onChange={(e) => onChange(field, e.target.value)}
      />
      <p id={helpId} className="epw-help">
        {q.help ? `${q.help} ` : ''}
        {t('form.numberHelp')}
      </p>
      {invalid ? <p className="epw-field-error">{t('form.invalid')}</p> : null}
    </div>
  );
}

function ChoiceQuestion({ id, field, q, value, onChange, t, invalid }) {
  const options = q.kind === 'boolean' ? [{ value: 'true', label: t('form.yes') }, { value: 'false', label: t('form.no') }] : q.options;
  const current = value ?? 'unknown';
  return (
    <fieldset className="epw-fieldset">
      <legend className="epw-label">{q.label}</legend>
      {q.help ? <p className="epw-help">{q.help}</p> : null}
      <div className="epw-options">
        {[...options, { value: 'unknown', label: t('form.unknown') }].map((o) => (
          <label key={o.value} className="epw-option">
            <input type="radio" name={id} value={o.value} checked={current === o.value} onChange={() => onChange(field, o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {invalid ? <p className="epw-field-error">{t('form.invalid')}</p> : null}
    </fieldset>
  );
}

export default function PolicyQuestionForm({ idPrefix, policy, local, values, onChange, evidence, onEvidenceChange, invalidFields = [], t }) {
  const required = policy.requiredFields || [];
  const bad = new Set(invalidFields);
  return (
    <div className="epw-questions">
      {required.map((field) => {
        const q = local.questions[field];
        if (!q) return null;
        const id = `${idPrefix}-${field}`;
        const props = { id, field, q, value: values[field], onChange, t, invalid: bad.has(field) };
        return q.kind === 'number' ? <NumberQuestion key={field} {...props} /> : <ChoiceQuestion key={field} {...props} />;
      })}

      <fieldset className="epw-fieldset">
        <legend className="epw-label">{t('form.documents')}</legend>
        {local.documents.length ? (
          <>
            <p className="epw-help">{t('form.documentsHelp')}</p>
            <div className="epw-options">
              {local.documents.map((d) => (
                <label key={d.id} className="epw-option">
                  <input
                    type="checkbox"
                    checked={evidence.includes(d.id)}
                    onChange={(e) => onEvidenceChange(e.target.checked ? [...evidence, d.id] : evidence.filter((x) => x !== d.id))}
                  />
                  <span>{d.label}</span>
                </label>
              ))}
            </div>
          </>
        ) : (
          <p className="epw-help">{local.documentsNote || t('form.noDocuments')}</p>
        )}
      </fieldset>
    </div>
  );
}
