import { useState } from 'react';
import { Link } from 'react-router-dom';
import { WASTE_NOTICES } from '../data/wasteNotices.js';
import { NOTICE_KINDS, buildBoard, forArea, mismatchReport } from '../services/wasteCollectionService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const block = { display: 'block' };
const kindLabel = (id) => NOTICE_KINDS.find((kind) => kind.id === id)?.label;
const when = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function Notice({ notice }) {
  return (
    <article aria-label={`${kindLabel(notice.kind)}, ${notice.area}`}>
      <h3>{kindLabel(notice.kind)}: {notice.area}</h3>
      {notice.expired && <p><strong>Expired. Do not rely on it.</strong></p>}
      {notice.stale && <p><strong>Issued some time ago. Check with the source.</strong></p>}
      <blockquote>{notice.message}</blockquote>
      {notice.alternative && !notice.expired && <p>Alternative stated in the notice: {notice.alternative}</p>}
      <p>
        Source: <a href={notice.sourceUrl} rel="noreferrer">{notice.sourceName}</a>. Issued {when(notice.issuedAt)};
        expires {when(notice.expiresAt)}.
      </p>
    </article>
  );
}

export default function WasteCollectionPage({ notices = WASTE_NOTICES, now }) {
  const [query, setQuery] = useState('');
  const [openedAt] = useState(() => Date.now());
  const [form, setForm] = useState({ area: '', date: '', observed: '' });
  const [result, setResult] = useState(null);
  const time = now ?? openedAt;
  const board = buildBoard(notices, time);
  const current = forArea(board.current, query);
  const expired = forArea(board.expired, query);
  const conflicts = forArea(board.conflicts, query);

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setResult(null);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Waste collection disruptions</h1>
        <p>
          Notices copied from official sources, by area. A missing notice does not mean collection is running as
          usual. Ask your municipal office how to handle waste that was not collected.
        </p>
        <label style={block}>
          Search by area
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} style={field} />
        </label>
        <p role="status">
          {current.length ? `${current.length} current.` : 'No current notice is recorded here for this search.'}
        </p>

        {conflicts.length > 0 && (
          <section aria-label="Notices disagree">
            <h2>Notices disagree</h2>
            <ul>
              {conflicts.map((conflict) => (
                <li key={conflict.ids.join()}>
                  {conflict.area}: current notices do not match. Confirm with the office before relying on any.
                </li>
              ))}
            </ul>
          </section>
        )}

        {current.map((notice) => <Notice key={notice.id} notice={notice} />)}

        {expired.length > 0 && (
          <details>
            <summary>Expired notices ({expired.length})</summary>
            {expired.map((notice) => <Notice key={notice.id} notice={notice} />)}
          </details>
        )}
        {board.rejected.length > 0 && (
          <p>{board.rejected.length} record(s) are hidden because the source, area or times are missing or invalid.</p>
        )}

        <h2>Report a mismatch</h2>
        <p>The report is only prepared here. Copy it and send it to your municipal office yourself.</p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const today = new Date(time).toISOString().slice(0, 10);
            const match = board.current.find(
              (notice) => notice.area.trim().toLowerCase() === form.area.trim().toLowerCase()
            );
            setResult(mismatchReport(form, today, match));
          }}
        >
          <label style={block}>
            Area
            <input name="area" value={form.area} onChange={set('area')} style={field} />
          </label>
          <label style={block}>
            Date noticed
            <input type="date" name="date" value={form.date} onChange={set('date')} style={field} />
          </label>
          <label style={block}>
            What happened (no phone or ID numbers)
            <textarea name="observed" rows={3} value={form.observed} onChange={set('observed')} style={field} />
          </label>
          <button type="submit" className="btn">Prepare report</button>
        </form>
        {result && !result.ok && (
          <ul role="alert">
            {result.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {result?.ok && (
          <label style={block}>
            Copy this report
            <textarea readOnly rows={6} value={result.text} style={field} />
          </label>
        )}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
