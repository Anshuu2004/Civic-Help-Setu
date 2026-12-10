/**
 * Small presentational parts for the complaint triage workspace (#2752).
 */
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';

/** A message box. Errors are alerts; other messages are polite status updates when `live`. */
export function Notice({ tone = 'info', live = false, children, id }) {
  const Icon = tone === 'error' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : Info;
  return (
    <div
      id={id}
      className={`ct-notice ct-notice--${tone}`}
      role={tone === 'error' ? 'alert' : live ? 'status' : undefined}
      aria-live={tone !== 'error' && live ? 'polite' : undefined}
    >
      <Icon size={18} aria-hidden="true" className="ct-notice__icon" />
      <div>{children}</div>
    </div>
  );
}

/** A list of the fields to fix, each linking to its control. */
export function ErrorSummary({ title, errors, labels, idPrefix }) {
  const fields = Object.keys(errors || {});
  if (!fields.length) return null;
  return (
    <div className="ct-notice ct-notice--error" role="alert">
      <AlertTriangle size={18} aria-hidden="true" className="ct-notice__icon" />
      <div>
        <p className="ct-strong">{title}</p>
        <ul>
          {fields.map((field) => (
            <li key={field}>
              <a href={`#${idPrefix}-${field}`}>{labels[field] || field}</a>: {errors[field]}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The message under a control; pair it with aria-describedby and aria-invalid. */
export function FieldMessage({ id, message }) {
  if (!message) return null;
  return <p id={id} className="ct-field-error">{message}</p>;
}

/** A labelled block of read-only facts. */
export function Facts({ items }) {
  const shown = items.filter((item) => item && item.value !== null && item.value !== undefined && item.value !== '');
  if (!shown.length) return null;
  return (
    <dl className="ct-facts">
      {shown.map((item) => (
        <div key={item.label} className="ct-facts__row">
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
