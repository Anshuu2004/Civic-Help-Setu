/**
 * src/pages/OfficeServiceHoursWorkspace.jsx
 *
 * Municipal office service hours and holiday calendar (#2843).
 * Citizens look up counter hours, weekly closures and holidays, see the official source and
 * last-verified time, read the change history and report a wrong entry. Administrators can
 * edit records and resolve correction reports. Records stay on this device in this build.
 */

import { useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import {
  CORRECTION_STATUS,
  OfficeHoursError,
  SOURCE_KINDS,
  WEEK_DAYS,
  addHoliday,
  createOffice,
  freshnessOf,
  getOfficeStatus,
  removeHoliday,
  resolveCorrection,
  searchOffices,
  submitCorrection,
  updateOffice,
  upcomingHolidays,
} from '../services/officeServiceHoursService.js';
import { loadOfficeHoursState, saveOfficeHoursState } from '../services/officeServiceHoursStorage.js';
import { safeHttpUrl } from '../utils/safeContent.js';

const DAY_LABELS = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const FIELD_LABELS = { weekly_hours: 'Weekly hours', counter: 'A counter', holiday: 'A holiday', closure: 'A closure', other: 'Something else' };
const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const input = { width: '100%', padding: '0.5rem', minHeight: 44 };

const localToday = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
};

const errorText = (err) =>
  err instanceof OfficeHoursError ? [err.message, ...(err.details || [])].join(' ') : 'Something went wrong. Please try again.';

const hoursToForm = (weekly) =>
  Object.fromEntries(WEEK_DAYS.map((d) => [d, weekly[d] ? { closed: false, ...weekly[d] } : { closed: true, open: '10:00', close: '17:00' }]));

const formToHours = (form) =>
  Object.fromEntries(WEEK_DAYS.map((d) => [d, form[d].closed ? null : { open: form[d].open, close: form[d].close }]));

export default function OfficeServiceHoursWorkspace() {
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === 'admin';
  const actor = { actorId: auth?.user?.id || 'local-admin', role: isAdmin ? 'admin' : 'citizen' };

  const [load, setLoad] = useState(() => loadOfficeHoursState());
  const [state, setState] = useState(load.state);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(load.state.offices[0]?.officeId || null);
  const [when, setWhen] = useState(localToday);
  const [message, setMessage] = useState({ kind: '', text: '' });

  const [corrField, setCorrField] = useState('weekly_hours');
  const [corrText, setCorrText] = useState('');

  const [hoursForm, setHoursForm] = useState(null);
  const [sourceForm, setSourceForm] = useState(null);
  const [holidayForm, setHolidayForm] = useState({ date: '', label: '', scope: 'local' });
  const [newOffice, setNewOffice] = useState({ name: '', jurisdiction: '', sourceName: '' });

  const offices = searchOffices(state, { query });
  const office = state.offices.find((o) => o.officeId === selectedId) || offices[0] || null;
  const status = office ? getOfficeStatus(office, when) : null;
  const fresh = office ? freshnessOf(office, new Date().toISOString()) : null;
  const pending = state.corrections.filter((c) => c.status === CORRECTION_STATUS.PENDING);

  const persist = (next, okText) => {
    const saved = saveOfficeHoursState(next);
    setState(next);
    setMessage(saved.ok ? { kind: 'ok', text: okText } : { kind: 'error', text: saved.error });
  };

  const run = (fn, okText) => {
    try {
      const result = fn();
      persist(result.state, okText);
      return result;
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
      return null;
    }
  };

  const retry = () => {
    const next = loadOfficeHoursState();
    setLoad(next);
    setState(next.state);
    setSelectedId(next.state.offices[0]?.officeId || null);
    setMessage({ kind: '', text: '' });
  };

  const selectOffice = (id) => {
    setSelectedId(id);
    setHoursForm(null);
    setSourceForm(null);
  };

  const onCorrection = (event) => {
    event.preventDefault();
    const result = run(
      () => submitCorrection(state, office.officeId, { field: corrField, message: corrText }, { now: new Date().toISOString(), reporterId: actor.actorId }),
      'Thank you. Your correction was sent for review and the published record is unchanged.'
    );
    if (result) setCorrText('');
  };

  const onSaveHours = (event) => {
    event.preventDefault();
    run(
      () =>
        updateOffice(
          state,
          office.officeId,
          {
            weeklyHours: formToHours(hoursForm),
            source: { name: sourceForm.name, kind: sourceForm.kind, url: sourceForm.url || null },
            lastVerifiedAt: new Date().toISOString(),
            changeNote: sourceForm.note,
          },
          actor,
          { now: new Date().toISOString() }
        ),
      'Office record updated and the change was added to the history.'
    );
  };

  const onAddHoliday = (event) => {
    event.preventDefault();
    const result = run(() => addHoliday(state, office.officeId, holidayForm, actor, { now: new Date().toISOString() }), 'Holiday added.');
    if (result) setHolidayForm({ date: '', label: '', scope: 'local' });
  };

  const onCreateOffice = (event) => {
    event.preventDefault();
    const base = {
      name: newOffice.name,
      jurisdiction: newOffice.jurisdiction,
      weeklyHours: Object.fromEntries(WEEK_DAYS.map((d) => [d, d === 'sat' || d === 'sun' ? null : { open: '10:00', close: '17:00' }])),
      counters: [],
      holidays: [],
      source: { name: newOffice.sourceName, kind: 'official_notice', url: null },
      lastVerifiedAt: new Date().toISOString(),
    };
    const result = run(() => createOffice(state, base, actor, { now: new Date().toISOString() }), 'Office created. Edit its hours below.');
    if (result) {
      setNewOffice({ name: '', jurisdiction: '', sourceName: '' });
      selectOffice(result.office.officeId);
    }
  };

  const startEdit = () => {
    setHoursForm(hoursToForm(office.weeklyHours));
    setSourceForm({ name: office.source.name, kind: office.source.kind, url: office.source.url || '', note: '' });
  };

  const sourceUrl = office?.source?.url ? safeHttpUrl(office.source.url) : '';

  return (
    <main className="section" aria-labelledby="osh-heading">
      <div className="container" style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="osh-heading" style={{ margin: 0, fontSize: '1.65rem' }}>Office service hours and holiday calendar</h1>
          <p style={{ marginTop: '0.4rem', opacity: 0.85 }}>
            Check counter hours, weekly closures and holidays before you travel. Every record shows its official
            source and when it was last verified. Sample records on this screen are synthetic and not official.
          </p>
        </header>

        {!load.ok && (
          <div role="alert" className="glass-panel" style={{ ...panel, borderLeft: '4px solid #ef4444' }}>
            <p style={{ margin: 0 }}>{load.error}</p>
            <button type="button" className="btn btn-secondary" style={{ marginTop: '0.75rem', minHeight: 44 }} onClick={retry}>
              Retry loading
            </button>
          </div>
        )}

        {message.text && (
          <div
            role={message.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className="glass-panel"
            style={{ ...panel, borderLeft: `4px solid ${message.kind === 'error' ? '#ef4444' : '#10b981'}` }}
          >
            {message.text}
          </div>
        )}

        <section className="glass-panel" style={panel} aria-labelledby="osh-find">
          <h2 id="osh-find" style={{ marginTop: 0, fontSize: '1.1rem' }}>Find an office</h2>
          <label htmlFor="osh-q" style={{ display: 'block', fontWeight: 600 }}>Office or area name</label>
          <input id="osh-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type part of a name" style={input} />
          {offices.length === 0 ? (
            <p role="status" style={{ marginBottom: 0 }}>
              {state.offices.length === 0 ? 'No office records are published yet.' : 'No office matches this search. Try a shorter name.'}
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.75rem 0 0', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {offices.map((o) => (
                <li key={o.officeId}>
                  <button
                    type="button"
                    className={`btn ${office?.officeId === o.officeId ? 'btn-primary' : 'btn-secondary'}`}
                    aria-pressed={office?.officeId === o.officeId}
                    style={{ minHeight: 44 }}
                    onClick={() => selectOffice(o.officeId)}
                  >
                    {o.name} ({o.jurisdiction})
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {office && (
          <>
            <section className="glass-panel" style={panel} aria-labelledby="osh-check">
              <h2 id="osh-check" style={{ marginTop: 0, fontSize: '1.1rem' }}>Is {office.name} open?</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="osh-date" style={{ display: 'block', fontWeight: 600 }}>Date</label>
                  <input id="osh-date" type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} style={input} />
                </div>
                <div>
                  <label htmlFor="osh-time" style={{ display: 'block', fontWeight: 600 }}>Time</label>
                  <input id="osh-time" type="time" value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} style={input} />
                </div>
              </div>
              <p role="status" aria-live="polite" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {status.state === 'open' && `Open. ${status.reason}.`}
                {status.state === 'closed' && `Closed. ${status.reason}.`}
                {status.state === 'unknown' && status.reason}
              </p>
              <p style={{ marginBottom: 0, opacity: 0.8 }}>
                Office local time. Always confirm with the office for urgent work.
              </p>
            </section>

            <section className="glass-panel" style={{ ...panel, overflowX: 'auto' }} aria-labelledby="osh-counters">
              <h2 id="osh-counters" style={{ marginTop: 0, fontSize: '1.1rem' }}>Counters and service availability</h2>
              {office.counters.length === 0 ? (
                <p>No separate counters are listed. The general office hours apply.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <caption style={{ textAlign: 'left', opacity: 0.8 }}>Counter hours and whether each is open at the selected time.</caption>
                  <thead>
                    <tr><th scope="col">Counter</th><th scope="col">Hours</th><th scope="col">Service</th><th scope="col">At selected time</th></tr>
                  </thead>
                  <tbody>
                    {office.counters.map((c) => {
                      const live = status.counters.find((x) => x.counterId === c.counterId);
                      return (
                        <tr key={c.counterId}>
                          <th scope="row">{c.name}</th>
                          <td>{c.open} to {c.close}</td>
                          <td>{c.available ? 'Available' : 'Not available now'}</td>
                          <td>{live?.state === 'open' ? 'Open' : 'Closed'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <section className="glass-panel" style={{ ...panel, overflowX: 'auto' }} aria-labelledby="osh-week">
              <h2 id="osh-week" style={{ marginTop: 0, fontSize: '1.1rem' }}>Weekly hours and closures</h2>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <caption style={{ textAlign: 'left', opacity: 0.8 }}>Usual opening hours for each day of the week.</caption>
                <thead><tr><th scope="col">Day</th><th scope="col">Hours</th></tr></thead>
                <tbody>
                  {WEEK_DAYS.map((d) => (
                    <tr key={d}>
                      <th scope="row">{DAY_LABELS[d]}</th>
                      <td>{office.weeklyHours[d] ? `${office.weeklyHours[d].open} to ${office.weeklyHours[d].close}` : 'Closed every week'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {office.nthClosures.length > 0 && (
                <p style={{ marginBottom: 0 }}>
                  Extra closures: {office.nthClosures.map((r) => `${DAY_LABELS[r.day]} number ${r.nth.join(' and ')} of the month`).join('; ')}.
                </p>
              )}
            </section>

            <section className="glass-panel" style={panel} aria-labelledby="osh-holidays">
              <h2 id="osh-holidays" style={{ marginTop: 0, fontSize: '1.1rem' }}>Public holidays and closures</h2>
              {office.holidays.length === 0 ? (
                <p>No holidays are listed for this office. This does not mean it is open on every date.</p>
              ) : (
                <ul style={{ marginBottom: 0 }}>
                  {office.holidays.map((h) => (
                    <li key={h.date}>
                      {h.date}: {h.label} ({h.scope})
                      {upcomingHolidays(office, when.date, 1)[0]?.date === h.date ? ' - next closure' : ''}
                      {isAdmin && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ marginLeft: '0.5rem', minHeight: 36 }}
                          aria-label={`Remove holiday ${h.label} on ${h.date}`}
                          onClick={() => run(() => removeHoliday(state, office.officeId, h.date, actor, { now: new Date().toISOString() }), 'Holiday removed.')}
                        >
                          Remove
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="glass-panel" style={panel} aria-labelledby="osh-source">
              <h2 id="osh-source" style={{ marginTop: 0, fontSize: '1.1rem' }}>Official source and last update</h2>
              <p>
                Source: {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer">{office.source.name}</a> : office.source.name}
                {' '}({office.source.kind.replace(/_/g, ' ')})
              </p>
              <p>
                Last verified: <time dateTime={office.lastVerifiedAt}>{office.lastVerifiedAt.slice(0, 10)}</time>.{' '}
                {fresh.label === 'stale' && <strong>This record is older than 90 days. Confirm with the office.</strong>}
                {fresh.label === 'fresh' && <span>Recently verified ({fresh.days} days ago).</span>}
                {fresh.label === 'unverified' && <strong>The verification date could not be read.</strong>}
              </p>
              <h3 style={{ fontSize: '1rem' }}>Change history</h3>
              <ol style={{ marginBottom: 0 }}>
                {office.history.map((h, i) => (
                  <li key={`${h.at}-${i}`}>
                    <time dateTime={h.at}>{h.at.slice(0, 10)}</time> - {h.action.replace(/_/g, ' ')}: {h.summary}
                  </li>
                ))}
              </ol>
            </section>

            <section className="glass-panel" style={panel} aria-labelledby="osh-report">
              <h2 id="osh-report" style={{ marginTop: 0, fontSize: '1.1rem' }}>Report a wrong or outdated entry</h2>
              <p>Your report goes to a moderator. The published record changes only after an administrator verifies it. Do not include phone numbers or email addresses.</p>
              <form onSubmit={onCorrection} style={{ display: 'grid', gap: '0.75rem' }}>
                <div>
                  <label htmlFor="osh-corr-field" style={{ display: 'block', fontWeight: 600 }}>What is wrong?</label>
                  <select id="osh-corr-field" value={corrField} onChange={(e) => setCorrField(e.target.value)} style={input}>
                    {Object.entries(FIELD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="osh-corr-text" style={{ display: 'block', fontWeight: 600 }}>Describe the problem</label>
                  <textarea id="osh-corr-text" value={corrText} onChange={(e) => setCorrText(e.target.value)} rows={3} maxLength={240} required style={input} />
                </div>
                <div><button type="submit" className="btn btn-primary" style={{ minHeight: 44 }}>Send correction</button></div>
              </form>
            </section>

            {isAdmin && (
              <section className="glass-panel" style={panel} aria-labelledby="osh-admin">
                <h2 id="osh-admin" style={{ marginTop: 0, fontSize: '1.1rem' }}>Administrator tools</h2>

                <h3 style={{ fontSize: '1rem' }}>Pending corrections ({pending.length})</h3>
                {pending.length === 0 ? <p>No corrections are waiting.</p> : (
                  <ul>
                    {pending.map((c) => (
                      <li key={c.correctionId} style={{ marginBottom: '0.5rem' }}>
                        [{FIELD_LABELS[c.field]}] {c.message} <em>({c.officeId})</em>{' '}
                        <button type="button" className="btn btn-secondary" style={{ minHeight: 36 }} onClick={() => run(() => resolveCorrection(state, c.correctionId, CORRECTION_STATUS.ACCEPTED, 'Verified with the office.', actor, { now: new Date().toISOString() }), 'Correction accepted. Edit the record to apply it.')}>Accept</button>{' '}
                        <button type="button" className="btn btn-secondary" style={{ minHeight: 36 }} onClick={() => run(() => resolveCorrection(state, c.correctionId, CORRECTION_STATUS.REJECTED, 'Could not be verified.', actor, { now: new Date().toISOString() }), 'Correction rejected.')}>Reject</button>
                      </li>
                    ))}
                  </ul>
                )}

                <h3 style={{ fontSize: '1rem' }}>Edit {office.name}</h3>
                {!hoursForm ? (
                  <button type="button" className="btn btn-secondary" style={{ minHeight: 44 }} onClick={startEdit}>Edit hours and source</button>
                ) : (
                  <form onSubmit={onSaveHours} style={{ display: 'grid', gap: '0.75rem' }}>
                    {WEEK_DAYS.map((d) => (
                      <fieldset key={d} style={{ border: '1px solid rgba(148,163,184,0.3)', padding: '0.5rem' }}>
                        <legend>{DAY_LABELS[d]}</legend>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', minHeight: 44 }}>
                          <input type="checkbox" checked={hoursForm[d].closed} onChange={(e) => setHoursForm({ ...hoursForm, [d]: { ...hoursForm[d], closed: e.target.checked } })} />
                          Closed
                        </label>{' '}
                        <label htmlFor={`osh-open-${d}`}>Opens</label>{' '}
                        <input id={`osh-open-${d}`} type="time" disabled={hoursForm[d].closed} value={hoursForm[d].open} onChange={(e) => setHoursForm({ ...hoursForm, [d]: { ...hoursForm[d], open: e.target.value } })} style={{ minHeight: 40 }} />{' '}
                        <label htmlFor={`osh-close-${d}`}>Closes</label>{' '}
                        <input id={`osh-close-${d}`} type="time" disabled={hoursForm[d].closed} value={hoursForm[d].close} onChange={(e) => setHoursForm({ ...hoursForm, [d]: { ...hoursForm[d], close: e.target.value } })} style={{ minHeight: 40 }} />
                      </fieldset>
                    ))}
                    <div>
                      <label htmlFor="osh-src-name" style={{ display: 'block', fontWeight: 600 }}>Official source name</label>
                      <input id="osh-src-name" value={sourceForm.name} onChange={(e) => setSourceForm({ ...sourceForm, name: e.target.value })} required style={input} />
                    </div>
                    <div>
                      <label htmlFor="osh-src-kind" style={{ display: 'block', fontWeight: 600 }}>Source type</label>
                      <select id="osh-src-kind" value={sourceForm.kind} onChange={(e) => setSourceForm({ ...sourceForm, kind: e.target.value })} style={input}>
                        {SOURCE_KINDS.map((k) => <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="osh-src-url" style={{ display: 'block', fontWeight: 600 }}>Source link (optional)</label>
                      <input id="osh-src-url" type="url" value={sourceForm.url} onChange={(e) => setSourceForm({ ...sourceForm, url: e.target.value })} style={input} />
                    </div>
                    <div>
                      <label htmlFor="osh-src-note" style={{ display: 'block', fontWeight: 600 }}>Change note for the history</label>
                      <input id="osh-src-note" value={sourceForm.note} onChange={(e) => setSourceForm({ ...sourceForm, note: e.target.value })} maxLength={240} style={input} />
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <button type="submit" className="btn btn-primary" style={{ minHeight: 44 }}>Save and mark verified now</button>
                      <button type="button" className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => { setHoursForm(null); setSourceForm(null); }}>Cancel</button>
                    </div>
                  </form>
                )}

                <h3 style={{ fontSize: '1rem' }}>Add a holiday</h3>
                <form onSubmit={onAddHoliday} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                  <div>
                    <label htmlFor="osh-h-date" style={{ display: 'block', fontWeight: 600 }}>Date</label>
                    <input id="osh-h-date" type="date" required value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} style={input} />
                  </div>
                  <div>
                    <label htmlFor="osh-h-label" style={{ display: 'block', fontWeight: 600 }}>Name</label>
                    <input id="osh-h-label" required value={holidayForm.label} onChange={(e) => setHolidayForm({ ...holidayForm, label: e.target.value })} style={input} />
                  </div>
                  <div>
                    <label htmlFor="osh-h-scope" style={{ display: 'block', fontWeight: 600 }}>Scope</label>
                    <select id="osh-h-scope" value={holidayForm.scope} onChange={(e) => setHolidayForm({ ...holidayForm, scope: e.target.value })} style={input}>
                      <option value="national">National</option><option value="state">State</option><option value="local">Local</option>
                    </select>
                  </div>
                  <div><button type="submit" className="btn btn-primary" style={{ minHeight: 44 }}>Add holiday</button></div>
                </form>

                <h3 style={{ fontSize: '1rem' }}>Add an office</h3>
                <form onSubmit={onCreateOffice} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                  <div>
                    <label htmlFor="osh-n-name" style={{ display: 'block', fontWeight: 600 }}>Office name</label>
                    <input id="osh-n-name" required value={newOffice.name} onChange={(e) => setNewOffice({ ...newOffice, name: e.target.value })} style={input} />
                  </div>
                  <div>
                    <label htmlFor="osh-n-jur" style={{ display: 'block', fontWeight: 600 }}>Jurisdiction</label>
                    <input id="osh-n-jur" required value={newOffice.jurisdiction} onChange={(e) => setNewOffice({ ...newOffice, jurisdiction: e.target.value })} style={input} />
                  </div>
                  <div>
                    <label htmlFor="osh-n-src" style={{ display: 'block', fontWeight: 600 }}>Official source name</label>
                    <input id="osh-n-src" required value={newOffice.sourceName} onChange={(e) => setNewOffice({ ...newOffice, sourceName: e.target.value })} style={input} />
                  </div>
                  <div><button type="submit" className="btn btn-primary" style={{ minHeight: 44 }}>Create office</button></div>
                </form>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
