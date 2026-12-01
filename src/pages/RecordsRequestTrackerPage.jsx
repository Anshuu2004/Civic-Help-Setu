import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RTI_STATUTORY_CITATIONS, RTI_STATUTORY_RULES } from '../data/rtiStatutoryTimelineData.js';
import {
  REMINDER_LEAD_DAYS,
  RTI_ONLINE_PORTAL,
  browserStorage,
  dueReminders,
  exportText,
  importText,
  loadRequests,
  localDate,
  milestones,
  removeRequest,
  saveRequests,
  setReminder,
  upsertRequest,
} from '../services/recordsRequestService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const block = { display: 'block' };
const row = { display: 'flex', flexWrap: 'wrap', gap: '0.5rem', margin: '0.5rem 0 1rem' };
const EMPTY = { id: '', agency: '', reference: '', label: '', filedOn: '', replyOn: '', appealOn: '', lifeOrLiberty: false, reminderDays: '' };
const GUIDANCE = ['Section 7(1)', 'Section 7(2)', 'Section 19(1)'];
const DONE = { reply: 'reply received', appeal: 'appeal filed' };

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const days = (n) => count(n, 'day');
const title = (request) => request.label || request.agency;

function statusText(item) {
  if (item.status === 'done') return `done, ${DONE[item.id]} on ${item.doneOn}`;
  if (item.status === 'today') return 'today';
  if (item.status === 'passed') return `passed ${days(-item.daysLeft)} ago`;
  return `in ${days(item.daysLeft)}`;
}

const PROBLEMS = {
  unavailable: 'This browser is blocking storage, so requests cannot be saved here.',
  unreadable:
    'Saved requests on this device could not be read. Import an export file to restore them, or delete the unreadable data. Saving a new request will also replace it.',
};

export default function RecordsRequestTrackerPage({ storage = browserStorage(), today }) {
  const [openedOn] = useState(() => localDate());
  const day = today ?? openedOn;
  const [loaded] = useState(() => loadRequests(storage, day));
  const [requests, setRequests] = useState(loaded.requests);
  const [problem, setProblem] = useState(loaded.problem);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState([]);
  const [failure, setFailure] = useState('');
  const [message, setMessage] = useState(
    loaded.skipped
      ? `${count(loaded.skipped, 'saved entry', 'saved entries')} could not be read and ${loaded.skipped === 1 ? 'was' : 'were'} left out.`
      : ''
  );
  const [confirming, setConfirming] = useState(null);
  const focusNext = useRef(null);
  const reminders = dueReminders(requests, day);

  // Moves focus after React has rendered the element it should go to.
  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  });

  const persist = (next, done, focusId) => {
    const saved = saveRequests(storage, next);
    if (!saved.ok) {
      setFailure(saved.error);
      focusNext.current = 'rr-failure';
      return false;
    }
    setRequests(next);
    setProblem(null);
    setFailure('');
    setConfirming(null);
    setMessage(done);
    focusNext.current = focusId;
    return true;
  };

  const set = (key) => (event) => {
    const { type, checked, value } = event.target;
    setForm({ ...form, [key]: type === 'checkbox' ? checked : value });
  };

  const submit = (event) => {
    event.preventDefault();
    const result = upsertRequest(requests, form, day);
    if (!result.ok) {
      setErrors(result.errors);
      focusNext.current = 'rr-errors';
      return;
    }
    if (persist(result.requests, form.id ? 'Changes saved on this device.' : 'Request saved on this device.', `rr-item-${result.request.id}`)) {
      setForm(EMPTY);
      setErrors([]);
    }
  };

  const edit = (request) => {
    setForm({ ...request, reminderDays: request.reminderDays ? String(request.reminderDays) : '' });
    setErrors([]);
    setConfirming(null);
    focusNext.current = 'rr-agency';
  };

  const cancelEdit = () => {
    const id = form.id;
    setForm(EMPTY);
    setErrors([]);
    focusNext.current = `rr-item-${id}`;
  };

  const reminderOff = (request) => {
    const result = setReminder(requests, request.id, null);
    if (result.ok) persist(result.requests, `Reminder for ${title(request)} turned off and its setting removed.`, `rr-item-${request.id}`);
  };

  const remove = (request) => {
    if (form.id === request.id) setForm(EMPTY);
    persist(removeRequest(requests, request.id), `${title(request)} deleted from this device.`, 'rr-list');
  };

  const removeAll = () => {
    setForm(EMPTY);
    persist([], 'All requests deleted from this device.', 'rr-list');
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportText(requests, day)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `records-requests-${day}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMessage('Export file downloaded. It is not encrypted, so keep it somewhere private.');
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const result = importText(await file.text(), requests, day);
    if (!result.ok) {
      setFailure(result.errors[0]);
      focusNext.current = 'rr-failure';
      return;
    }
    persist(result.requests, `Imported ${count(result.added, 'request')}, skipped ${result.skipped}.`, 'rr-list');
  };

  const askDelete = (id) => {
    setConfirming(id);
    focusNext.current = `rr-keep-${id}`;
  };
  const keep = (id, back) => {
    setConfirming(null);
    focusNext.current = back || `rr-delete-${id}`;
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Records request tracker</h1>
        <p>
          Keep the dates of the RTI (public records) requests you have filed in one place. Everything stays in this
          browser on this device and nothing is sent anywhere.
        </p>
        <p>
          <strong>Do not type the questions you asked, your name, address or phone number.</strong> The tracker only
          needs the authority, the reference number and the dates.
        </p>

        {problem && (
          <div role="alert">
            <p>{PROBLEMS[problem]}</p>
            {problem === 'unreadable' && (
              <button type="button" className="btn btn-secondary" onClick={() => persist([], 'Unreadable data deleted.', 'rr-list')}>
                Delete unreadable data
              </button>
            )}
          </div>
        )}
        <p id="rr-failure" role="alert" tabIndex={-1}>{failure}</p>
        <p role="status">{message}</p>

        <section aria-labelledby="rr-reminders">
          <h2 id="rr-reminders">Reminders</h2>
          <p>Reminders show here when you open this page. No notification, email or calendar entry is created.</p>
          {reminders.length > 0 ? (
            <ul>
              {reminders.map(({ request, milestone }) => (
                <li key={`${request.id}-${milestone.id}`}>
                  <strong>{title(request)}</strong>: {milestone.label} on {milestone.due} ({statusText(milestone)})
                </li>
              ))}
            </ul>
          ) : (
            <p>{requests.some((r) => r.reminderDays) ? 'Nothing is due inside your reminder windows.' : 'No reminders are set.'}</p>
          )}
        </section>

        <section aria-labelledby="rr-list">
          <h2 id="rr-list" tabIndex={-1}>Your requests ({requests.length})</h2>
          {requests.length === 0 && <p>No requests saved on this device yet.</p>}
          {requests.map((request) => (
            <article key={request.id} aria-labelledby={`rr-item-${request.id}`}>
              <h3 id={`rr-item-${request.id}`} tabIndex={-1}>{title(request)}</h3>
              <p>
                {request.label && <>{request.agency}. </>}
                Reference: {request.reference || 'not recorded'}. Filed on {request.filedOn}.
                {request.lifeOrLiberty && ' Marked as life or liberty.'}
              </p>
              <ul>
                {milestones(request, day).map((item) => (
                  <li key={item.id}>
                    <strong>{item.label}</strong>: {item.due} ({statusText(item)}). Estimate from {item.section} of the
                    RTI Act.
                  </li>
                ))}
              </ul>
              <p>Reminder: {request.reminderDays ? `${days(request.reminderDays)} before each open date` : 'off'}.</p>
              {confirming === request.id ? (
                <div role="group" aria-label={`Delete ${title(request)}?`} style={row}>
                  <span>Delete this request from this device?</span>
                  <button type="button" className="btn btn-secondary" onClick={() => remove(request)}>Yes, delete</button>
                  <button type="button" id={`rr-keep-${request.id}`} className="btn btn-secondary" onClick={() => keep(request.id)}>
                    Keep it
                  </button>
                </div>
              ) : (
                <div style={row}>
                  <button type="button" className="btn btn-secondary" onClick={() => edit(request)} aria-label={`Edit ${title(request)}`}>
                    Edit
                  </button>
                  {request.reminderDays && (
                    <button type="button" className="btn btn-secondary" onClick={() => reminderOff(request)} aria-label={`Turn reminder off for ${title(request)}`}>
                      Turn reminder off
                    </button>
                  )}
                  <button type="button" id={`rr-delete-${request.id}`} className="btn btn-secondary" onClick={() => askDelete(request.id)} aria-label={`Delete ${title(request)}`}>
                    Delete
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>

        <section aria-labelledby="rr-form">
          <h2 id="rr-form">{form.id ? 'Edit request' : 'Add a request'}</h2>
          <form onSubmit={submit} noValidate>
            <label style={block}>
              Public authority
              <input id="rr-agency" name="agency" value={form.agency} onChange={set('agency')} maxLength={120} required style={field} />
            </label>
            <label style={block}>
              Reference or registration number (optional)
              <input name="reference" value={form.reference} onChange={set('reference')} maxLength={60} style={field} />
            </label>
            <label style={block}>
              Short label for yourself (optional)
              <input name="label" value={form.label} onChange={set('label')} maxLength={80} aria-describedby="rr-label-hint" style={field} />
            </label>
            <p id="rr-label-hint" style={{ marginTop: '-0.75em' }}>Only to tell requests apart. Not the question you asked.</p>
            <label style={block}>
              Date you filed it
              <input type="date" name="filedOn" value={form.filedOn} max={day} onChange={set('filedOn')} required style={field} />
            </label>
            <label style={block}>
              Reply received on (optional)
              <input type="date" name="replyOn" value={form.replyOn} max={day} onChange={set('replyOn')} style={field} />
            </label>
            <label style={block}>
              First appeal filed on (optional)
              <input type="date" name="appealOn" value={form.appealOn} max={day} onChange={set('appealOn')} style={field} />
            </label>
            <label style={{ ...block, marginBottom: '1em' }}>
              <input type="checkbox" name="lifeOrLiberty" checked={form.lifeOrLiberty} onChange={set('lifeOrLiberty')} /> It
              concerns a person&apos;s life or liberty (reply due in 48 hours)
            </label>
            <label style={block}>
              Reminder
              <select name="reminderDays" value={form.reminderDays} onChange={set('reminderDays')} style={field}>
                <option value="">Off</option>
                {REMINDER_LEAD_DAYS.map((n) => (
                  <option key={n} value={n}>{days(n)} before each date</option>
                ))}
              </select>
            </label>
            {errors.length > 0 && (
              <ul id="rr-errors" role="alert" tabIndex={-1}>
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
            <div style={row}>
              <button type="submit" className="btn btn-primary">{form.id ? 'Save changes' : 'Save request'}</button>
              {form.id && (
                <button type="button" className="btn btn-secondary" onClick={cancelEdit}>Cancel editing</button>
              )}
            </div>
          </form>
        </section>

        <section aria-labelledby="rr-guidance">
          <h2 id="rr-guidance">How the dates are worked out</h2>
          <ul>
            {RTI_STATUTORY_CITATIONS.filter((item) => GUIDANCE.includes(item.section)).map((item) => (
              <li key={item.section}>
                <strong>{item.section}, {item.act}:</strong> {item.summary}
              </li>
            ))}
            <li>
              <strong>Section 19(6):</strong> a first appeal is normally decided within{' '}
              {RTI_STATUTORY_RULES.FIRST_APPEAL_DISPOSAL_DAYS} days, or {RTI_STATUTORY_RULES.FIRST_APPEAL_DISPOSAL_EXTENDED_DAYS}{' '}
              days with written reasons.
            </li>
          </ul>
          <p>
            Every date is an estimate counted in calendar days from the date you enter. The real date can move: the
            clock runs from when the office received your request, time spent waiting for an extra fee does not count,
            a transfer to another authority restarts it there, and late appeals can be allowed. Check the dates with the
            Public Information Officer or First Appellate Authority named on your papers before you rely on them. For
            requests filed online, the status is on <a href={RTI_ONLINE_PORTAL} rel="noreferrer">RTI Online</a>. This page
            is not legal advice.
          </p>
        </section>

        <section aria-labelledby="rr-data">
          <h2 id="rr-data">Your data</h2>
          <p>
            Requests are stored only in this browser. They are not encrypted or synced, so anyone using this browser
            profile can read them. <Link to="/privacy">Clear my data</Link> (Tracking records) also deletes them.
          </p>
          {confirming === 'all' ? (
            <div role="group" aria-label="Delete all requests?" style={row}>
              <span>Delete {count(requests.length, 'request')} from this device? Export first if you want a copy.</span>
              <button type="button" className="btn btn-secondary" onClick={removeAll}>Yes, delete all</button>
              <button type="button" id="rr-keep-all" className="btn btn-secondary" onClick={() => keep('all', 'rr-delete-all')}>
                Keep them
              </button>
            </div>
          ) : (
            <div style={row}>
              <button type="button" className="btn btn-secondary" onClick={download} disabled={!requests.length}>
                Export as a file
              </button>
              <button type="button" id="rr-delete-all" className="btn btn-secondary" onClick={() => askDelete('all')} disabled={!requests.length}>
                Delete all
              </button>
            </div>
          )}
          <label style={block}>
            Restore from an export file
            <input type="file" accept=".json,application/json" onChange={upload} style={field} />
          </label>
        </section>

        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
