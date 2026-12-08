import { useState } from 'react';
import { Link } from 'react-router-dom';
import { WATER_NOTICES } from '../data/waterNotices.js';
import { NOTICE_KINDS, buildBoard, forArea } from '../services/waterNoticeService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const kindLabel = (id) => NOTICE_KINDS.find((kind) => kind.id === id)?.label;
const when = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function Notice({ notice }) {
  return (
    <article aria-label={`${kindLabel(notice.kind)}, ${notice.area}`}>
      <h3>{kindLabel(notice.kind)}: {notice.area}</h3>
      {notice.stale && <p><strong>Not re-issued recently. Check with the source.</strong></p>}
      {notice.archivedBecause && <p><strong>Archived: {notice.archivedBecause}.</strong></p>}
      <blockquote>{notice.message}</blockquote>
      <p>
        Source: <a href={notice.sourceUrl} rel="noreferrer">{notice.sourceName}</a>. Issued {when(notice.issuedAt)};
        expires {when(notice.expiresAt)}.
      </p>
    </article>
  );
}

export default function WaterNoticesPage({ notices = WATER_NOTICES, now }) {
  const [query, setQuery] = useState('');
  const [openedAt] = useState(() => Date.now());
  const board = buildBoard(notices, now ?? openedAt);
  const current = forArea(board.current, query);
  const archived = forArea(board.archived, query);
  const conflicts = forArea(board.conflicts, query);

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Water service notices</h1>
        <p>
          Notices copied from official sources, by area. This page does not say whether water is safe. A missing
          notice does not mean supply is normal or the water is fit to drink; ask your water provider.
        </p>
        <label>
          Search by area
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} style={field} />
        </label>
        <p role="status">
          {current.length ? `${current.length} current.` : 'No current notice is recorded here for this search.'}
        </p>

        {conflicts.length > 0 && (
          <section aria-label="Sources disagree">
            <h2>Sources disagree</h2>
            <ul>
              {conflicts.map((conflict) => (
                <li key={conflict.ids.join()}>
                  {conflict.area}: current notices from different sources do not match. Both are shown below.
                  Confirm with the provider before relying on either.
                </li>
              ))}
            </ul>
          </section>
        )}

        {current.map((notice) => <Notice key={notice.id} notice={notice} />)}

        {archived.length > 0 && (
          <details>
            <summary>Archived notices ({archived.length})</summary>
            {archived.map((notice) => <Notice key={notice.id} notice={notice} />)}
          </details>
        )}
        {board.rejected.length > 0 && (
          <p>{board.rejected.length} record(s) are hidden because the source, area or times are missing or invalid.</p>
        )}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
