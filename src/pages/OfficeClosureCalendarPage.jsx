import { useState } from 'react';
import {
  CLOSURE_LABEL_MAX,
  NATIONAL_HOLIDAY_SOURCE,
  addUserClosure,
  checkDate,
  closuresForYear,
  loadUserClosures,
  removeUserClosure,
} from '../services/officeClosureCalendarService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export default function OfficeClosureCalendarPage() {
  const [saved, setSaved] = useState(() => loadUserClosures());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [lookup, setLookup] = useState('');
  const [date, setDate] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');

  const entries = closuresForYear(year, saved.closures);
  const answer = lookup ? checkDate(lookup, saved.closures) : null;

  const apply = (result) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError('');
    setSaved({ ok: true, closures: result.closures });
    return true;
  };

  const handleAdd = (event) => {
    event.preventDefault();
    if (apply(addUserClosure({ date, label }))) {
      setDate('');
      setLabel('');
    }
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Office holiday and closure calendar</h1>
        <p>
          National holidays are built in. State, festival and local holidays differ by place and year,
          so add them from your office notice. Always confirm with the office before you travel.
        </p>

        {!saved.ok && (
          <div role="alert">
            <p>{saved.error}</p>
            <button type="button" className="btn" onClick={() => setSaved(loadUserClosures())}>
              Retry
            </button>
          </div>
        )}

        <h2>Check a date</h2>
        <label htmlFor="closure-lookup">Visit date</label>{' '}
        <input id="closure-lookup" type="date" value={lookup} onChange={(e) => setLookup(e.target.value)} />
        <div aria-live="polite">
          {answer?.ok && answer.status === 'closed' && (
            <p>
              <strong>Closure listed:</strong> {answer.entries.map((c) => c.label).join(', ')}
            </p>
          )}
          {answer?.ok && answer.status === 'not-known' && (
            <p>No closure is listed for this date. That does not confirm the office is open.</p>
          )}
        </div>

        <h2>Add a closure</h2>
        <form onSubmit={handleAdd} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
          <label>
            Date
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Reason
            <input
              type="text"
              required
              maxLength={CLOSURE_LABEL_MAX}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-primary">
            Add closure
          </button>
        </form>
        {error && <p role="alert">{error}</p>}

        <h2>
          <label htmlFor="closure-year">Closures in</label>{' '}
          <input
            id="closure-year"
            type="number"
            min="1950"
            max="9999"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            style={{ width: '6rem' }}
          />
        </h2>
        {entries.length === 0 ? (
          <p>No closures to show for this year.</p>
        ) : (
          <ul>
            {entries.map((c) => (
              <li key={c.id}>
                <time dateTime={c.date}>{c.date}</time> {c.label}{' '}
                <small>({c.origin === 'national' ? 'National holiday' : 'Added by you'})</small>{' '}
                {c.origin === 'user' && (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Remove ${c.label} on ${c.date}`}
                    onClick={() => apply(removeUserClosure(c.id))}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <p>
          <small>
            Source for national holidays:{' '}
            <a href={safeHttpUrl(NATIONAL_HOLIDAY_SOURCE.url)} target="_blank" rel="noopener noreferrer">
              {NATIONAL_HOLIDAY_SOURCE.name}
            </a>
            . Last verified {NATIONAL_HOLIDAY_SOURCE.lastVerified}. Your entries stay on this device.
          </small>
        </p>
      </div>
    </div>
  );
}
