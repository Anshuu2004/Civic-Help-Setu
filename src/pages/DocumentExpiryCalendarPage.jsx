import { useState } from 'react';
import {
  DEFAULT_LEAD_DAYS,
  EXPIRY_NAME_MAX,
  LEAD_DAY_CHOICES,
  addExpiryDocument,
  buildExpiryCalendar,
  buildExpiryIcs,
  loadExpiryDocuments,
  removeExpiryDocument,
} from '../services/documentExpiryCalendarService.js';

const describeState = ({ state, daysLeft }) => {
  if (state === 'expired') return `Expired ${-daysLeft} day(s) ago`;
  if (daysLeft === 0) return 'Expires today';
  return `${state === 'due' ? 'Reminder due: ' : ''}${daysLeft} day(s) left`;
};

const downloadCalendar = (documents) => {
  const url = URL.createObjectURL(new Blob([buildExpiryIcs(documents)], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'document-expiry-reminders.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export default function DocumentExpiryCalendarPage() {
  const [saved, setSaved] = useState(() => loadExpiryDocuments());
  const [name, setName] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [leadDays, setLeadDays] = useState(DEFAULT_LEAD_DAYS);
  const [error, setError] = useState('');
  const calendar = buildExpiryCalendar(saved.documents);

  const apply = (result) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError('');
    setSaved(result);
    return true;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (apply(addExpiryDocument({ name, expiryDate, leadDays }))) {
      setName('');
      setExpiryDate('');
    }
  };

  const toggleLead = (days) =>
    setLeadDays((current) => (current.includes(days) ? current.filter((d) => d !== days) : [...current, days]));

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Document expiry calendar</h1>
        <p>
          Note when your documents expire and choose when to be reminded. Entries stay on this device and
          no document number is needed. Check each expiry date on the document itself.
        </p>

        {!saved.ok && (
          <div role="alert">
            <p>{saved.error}</p>
            <button type="button" className="btn" onClick={() => setSaved(loadExpiryDocuments())}>
              Retry
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
            <label>
              Document name
              <input
                type="text"
                required
                maxLength={EXPIRY_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Expiry date
              <input type="date" required value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
            </label>
          </div>
          <fieldset>
            <legend>Remind me this many days before</legend>
            {LEAD_DAY_CHOICES.map((days) => (
              <label key={days} style={{ marginRight: '0.75rem' }}>
                <input type="checkbox" checked={leadDays.includes(days)} onChange={() => toggleLead(days)} /> {days}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="btn btn-primary">
            Add document
          </button>
        </form>
        {error && <p role="alert">{error}</p>}

        <h2>Calendar</h2>
        {calendar.length === 0 ? (
          <p>No documents added yet.</p>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => downloadCalendar(saved.documents)}>
              Download reminders (.ics)
            </button>
            {calendar.map(({ month, items }) => (
              <section key={month} aria-label={`Expiring in ${month}`}>
                <h3>{month}</h3>
                <ul>
                  {items.map((doc) => (
                    <li key={doc.id}>
                      <strong>{doc.name}</strong> <time dateTime={doc.expiryDate}>{doc.expiryDate}</time>.{' '}
                      {describeState(doc)}{' '}
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Remove ${doc.name}`}
                        onClick={() => apply(removeExpiryDocument(doc.id))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
