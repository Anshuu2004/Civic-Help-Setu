/**
 * src/pages/RoadworkNoticeboard.jsx
 *
 * Local roadwork schedule and temporary diversion noticeboard (#2841).
 * Citizens filter notices by ward, text and timing, and see dates, affected segments, diversion
 * details, the department contact, the official source, last-verified time and change history.
 * Signed-in citizens can suggest a notice. Moderators (admin role) publish, correct, confirm or
 * close notices and review notices that have passed their end date.
 *
 * Data on a fresh deployment is SYNTHETIC; always check the official source before travelling.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import { getQueue, listNotices, moderateNoticeRequest, parseSegments, suggestNotice } from '../services/roadworkNoticeApi.js';
import './RoadworkNoticeboard.css';

const STATUS_LABEL = { upcoming: 'Upcoming', active: 'In progress', expired: 'Ended, awaiting review', unknown: 'Unknown' };
const FILTER_LABEL = { current: 'Current and upcoming', active: 'In progress now', upcoming: 'Upcoming only', expired: 'Ended, awaiting review', all: 'All' };

const dateText = (iso) => (iso ? String(iso).slice(0, 10) : 'never');
const segmentText = (s) => [s.road, s.from || s.to ? `(${[s.from, s.to].filter(Boolean).join(' to ')})` : ''].filter(Boolean).join(' ');
const timing = (n) =>
  n.status === 'active'
    ? `${n.daysLeft} day(s) left`
    : n.status === 'upcoming'
      ? `starts in ${n.daysToStart} day(s)`
      : `ended ${n.daysOverdue} day(s) ago`;

export default function RoadworkNoticeboard({ fetchImpl } = {}) {
  const auth = useOptionalAuth();
  const user = auth?.user || null;
  const isAdmin = user?.role === 'admin';
  const getSessionToken = auth?.getSessionToken;
  const isClerkConfigured = auth?.isClerkConfigured;

  const [filters, setFilters] = useState({ ward: '', query: '', status: 'current' });
  const [loaded, setLoaded] = useState({ key: null, phase: 'loading', notices: [], wards: [], error: '' });
  const [notice, setNotice] = useState({ kind: '', text: '' });
  const [fieldErrors, setFieldErrors] = useState([]);
  const [queue, setQueue] = useState({ phase: 'idle', items: [], error: '' });
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const noticeRef = useRef(null);

  const authHeaders = useCallback(async () => {
    const headers = {};
    if (typeof getSessionToken === 'function') {
      try {
        const token = await getSessionToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // fall through to the local development headers below
      }
    }
    if (!headers.Authorization && !isClerkConfigured && user) {
      // Local development only: the API ignores these headers when a Clerk secret is set or in production.
      headers['x-user-role'] = user.role === 'admin' ? 'admin' : 'citizen';
      headers['x-user-id'] = String(user.id || 'dev-user');
    }
    return headers;
  }, [getSessionToken, isClerkConfigured, user]);

  const requestKey = JSON.stringify([filters, reload]);
  const state = loaded.key === requestKey ? loaded : { ...loaded, phase: 'loading', error: '' };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        listNotices(filters, { fetchImpl, signal: controller.signal })
          .then((data) => setLoaded({ key: requestKey, phase: data.notices.length ? 'ready' : 'empty', notices: data.notices, wards: data.wards, error: '' }))
          .catch((err) => {
            if (err && err.name === 'AbortError') return;
            setLoaded((s) => ({ ...s, key: requestKey, phase: 'error', error: err.message || 'Could not load roadwork notices.' }));
          }),
      filters.query ? 250 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filters, reload, fetchImpl, requestKey]);

  const loadQueue = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await getQueue({ fetchImpl, headers: await authHeaders() });
      setQueue({ phase: 'ready', items: data.items, error: '' });
    } catch (err) {
      setQueue({ phase: 'error', items: [], error: err.message });
    }
  }, [isAdmin, fetchImpl, authHeaders]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let cancelled = false;
    authHeaders()
      .then((headers) => getQueue({ fetchImpl, headers }))
      .then((data) => !cancelled && setQueue({ phase: 'ready', items: data.items, error: '' }))
      .catch((err) => !cancelled && setQueue({ phase: 'error', items: [], error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [isAdmin, fetchImpl, authHeaders]);

  const run = async (action, okText) => {
    setBusy(true);
    setFieldErrors([]);
    setNotice({ kind: '', text: '' });
    let ok = false;
    try {
      await action(await authHeaders());
      setNotice({ kind: 'ok', text: okText });
      setReload((n) => n + 1);
      await loadQueue();
      ok = true;
    } catch (err) {
      setFieldErrors(Array.isArray(err.details) ? err.details.filter((d) => d && d.message) : []);
      const dup = err.code === 'DUPLICATE_NOTICE' && Array.isArray(err.details) ? ` Existing notice: ${err.details.map((d) => `${d.title} (${d.startDate} to ${d.endDate})`).join('; ')}.` : '';
      setNotice({ kind: 'error', text: `${err.message}${dup}` });
    } finally {
      setBusy(false);
      if (noticeRef.current) noticeRef.current.focus();
    }
    return ok;
  };

  const sourceOf = (f) => ({ name: f.get('sourceName'), url: f.get('sourceUrl') || '' });

  const onSuggest = async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = new FormData(formEl);
    const body = {
      title: f.get('title'),
      ward: f.get('ward'),
      segments: parseSegments(f.get('segments')),
      diversion: f.get('diversion'),
      startDate: f.get('startDate'),
      endDate: f.get('endDate'),
      department: { name: f.get('deptName'), phone: f.get('deptPhone'), email: f.get('deptEmail') },
    };
    const ok = await run((headers) => suggestNotice(body, { fetchImpl, headers }), 'Thank you. A moderator will check this notice before it appears.');
    if (ok) formEl.reset();
  };

  const onQueueItem = (e, item) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const choice = e.nativeEvent.submitter?.value || '';
    const reason = f.get('reason') || '';
    const action = item.kind === 'pending' ? (choice === 'reject' ? 'reject' : 'confirm') : choice === 'close' ? 'close' : 'confirm';
    const body = { action, reason };
    if (f.get('sourceName')) body.officialSource = sourceOf(f);
    run((headers) => moderateNoticeRequest(item.noticeId, body, { fetchImpl, headers }), 'Notice updated and history recorded.');
  };

  const onCorrect = (e, n) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const changes = {};
    if (f.get('endDate') !== n.endDate) changes.endDate = f.get('endDate');
    if (f.get('diversion') !== n.diversion) changes.diversion = f.get('diversion');
    const choice = e.nativeEvent.submitter?.value || 'correct';
    const body =
      choice === 'close'
        ? { action: 'close', reason: f.get('reason') }
        : choice === 'confirm'
          ? { action: 'confirm', reason: f.get('reason'), officialSource: sourceOf(f) }
          : { action: 'correct', reason: f.get('reason'), changes, officialSource: sourceOf(f) };
    run((headers) => moderateNoticeRequest(n.id, body, { fetchImpl, headers }), 'Notice updated and history recorded.');
  };

  const set = (patch) => setFilters((cur) => ({ ...cur, ...patch }));
  const signedIn = Boolean(user);

  return (
    <main className="section rwn" aria-labelledby="rwn-heading">
      <div className="container rwn-wrap">
        <header className="rwn-header">
          <h1 id="rwn-heading">Roadwork schedule and diversions</h1>
          <p>
            See planned roadworks in your ward: dates, the roads affected, the diversion and who to contact.
            Check the official source before you travel.
          </p>
          <p className="rwn-synthetic">Demonstration data. The notices listed here are synthetic.</p>
        </header>

        <section aria-label="Filters" className="rwn-filters">
          <label>
            Ward
            <select value={filters.ward} onChange={(e) => set({ ward: e.target.value })}>
              <option value="">All wards</option>
              {state.wards.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search roads and diversions
            <input type="search" value={filters.query} maxLength={60} placeholder="Road, landmark or word" onChange={(e) => set({ query: e.target.value })} />
          </label>
          <label>
            Show
            <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
              {Object.entries(FILTER_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </section>

        <div ref={noticeRef} tabIndex={-1} role="status" aria-live="polite" className={`rwn-notice${notice.text ? ` rwn-notice-${notice.kind}` : ''}`}>
          {notice.text}
          {fieldErrors.length > 0 && (
            <ul>
              {fieldErrors.map((d, i) => (
                <li key={`${d.field}-${i}`}>{d.message}</li>
              ))}
            </ul>
          )}
        </div>

        {state.phase === 'loading' && (
          <p role="status" className="rwn-state">
            Loading roadwork notices...
          </p>
        )}
        {state.phase === 'error' && (
          <div role="alert" className="rwn-state rwn-error">
            <p>{state.error}</p>
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Retry
            </button>
          </div>
        )}
        {state.phase === 'empty' && <p className="rwn-state">No roadwork notices match these filters. Try another ward or choose "All".</p>}

        {state.phase === 'ready' && (
          <ul className="rwn-list" aria-label={`${state.notices.length} roadwork notices`}>
            {state.notices.map((n) => (
              <li key={n.id}>
                <article className="rwn-card" aria-labelledby={`rwn-t-${n.id}`}>
                  <header>
                    <h2 id={`rwn-t-${n.id}`}>{n.title}</h2>
                    <span className="rwn-badge" data-status={n.status}>
                      {STATUS_LABEL[n.status]}
                    </span>
                  </header>
                  <p className="rwn-dates">
                    {n.ward}. {n.startDate} to {n.endDate} ({timing(n)})
                  </p>
                  {n.needsReview && (
                    <p className="rwn-flag" role="note">
                      This notice has passed its end date and is waiting for a moderator. The work may be finished or extended.
                    </p>
                  )}
                  <dl>
                    <dt>Affected roads</dt>
                    <dd>
                      <ul>
                        {n.segments.map((s, i) => (
                          <li key={i}>{segmentText(s)}</li>
                        ))}
                      </ul>
                    </dd>
                    <dt>Diversion</dt>
                    <dd>{n.diversion}</dd>
                    <dt>Department contact</dt>
                    <dd>
                      {n.department.name}
                      {n.department.phone ? `, ${n.department.phone}` : ''}
                      {n.department.email ? `, ${n.department.email}` : ''}
                    </dd>
                    <dt>Official source</dt>
                    <dd>
                      {n.officialSource ? n.officialSource.name : 'Not recorded'}
                      {n.officialSource?.url && (
                        <>
                          {' - '}
                          <a href={n.officialSource.url} rel="noopener noreferrer" target="_blank">
                            source link
                          </a>
                        </>
                      )}
                    </dd>
                    <dt>Last verified</dt>
                    <dd>{dateText(n.lastVerifiedAt)}</dd>
                  </dl>
                  <details>
                    <summary>Change history ({n.history.length})</summary>
                    <ol className="rwn-history">
                      {n.history.map((h) => (
                        <li key={h.id}>
                          {dateText(h.at)}: {h.action} by {h.actorRole}
                          {h.changedFields.length ? ` (changed: ${h.changedFields.join(', ')})` : ''}
                          {h.reason ? `. ${h.reason}` : ''}
                        </li>
                      ))}
                    </ol>
                  </details>
                  {isAdmin && (
                    <form className="rwn-form rwn-mod" aria-label={`Moderator controls for ${n.title}`} onSubmit={(e) => onCorrect(e, n)}>
                      <h3>Moderator</h3>
                      <label>
                        End date
                        <input type="date" name="endDate" defaultValue={n.endDate} required />
                      </label>
                      <label>
                        Diversion details
                        <textarea name="diversion" rows={2} maxLength={400} defaultValue={n.diversion} />
                      </label>
                      <label>
                        Official source name
                        <input name="sourceName" maxLength={120} defaultValue={n.officialSource?.name || ''} />
                      </label>
                      <label>
                        Official source link (https)
                        <input name="sourceUrl" type="url" defaultValue={n.officialSource?.url || ''} />
                      </label>
                      <label>
                        Reason (at least 10 characters)
                        <input name="reason" required minLength={10} maxLength={300} />
                      </label>
                      <div className="rwn-actions">
                        <button type="submit" value="correct" disabled={busy}>
                          Save correction
                        </button>
                        <button type="submit" value="confirm" disabled={busy}>
                          Confirm as verified today
                        </button>
                        <button type="submit" value="close" disabled={busy}>
                          Close notice
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}

        {isAdmin && (
          <section className="rwn-queue" aria-labelledby="rwn-queue-title">
            <h2 id="rwn-queue-title">Moderation queue</h2>
            {(queue.phase === 'loading' || queue.phase === 'idle') && <p role="status">Loading queue...</p>}
            {queue.phase === 'error' && (
              <p role="alert">
                {queue.error}{' '}
                <button type="button" onClick={loadQueue}>
                  Retry
                </button>
              </p>
            )}
            {queue.phase === 'ready' && queue.items.length === 0 && <p>Nothing is waiting for review.</p>}
            {queue.phase === 'ready' &&
              queue.items.map((item) => (
                <form key={item.noticeId} className="rwn-form rwn-mod" aria-label={`Review ${item.title}`} onSubmit={(e) => onQueueItem(e, item)}>
                  <p>
                    <strong>{item.kind === 'pending' ? 'Suggested notice' : 'Ended, needs review'}:</strong> {item.title} ({item.ward}), {item.startDate} to {item.endDate}.
                    Roads: {item.segments.map(segmentText).join('; ')}. Diversion: {item.diversion} Contact: {item.department.name}
                    {item.department.phone ? `, ${item.department.phone}` : ''}
                    {item.department.email ? `, ${item.department.email}` : ''}.
                  </p>
                  <label>
                    Reason (at least 10 characters)
                    <input name="reason" required minLength={10} maxLength={300} />
                  </label>
                  {item.kind === 'pending' && (
                    <>
                      <label>
                        Official source name
                        <input name="sourceName" maxLength={120} />
                      </label>
                      <label>
                        Official source link (https)
                        <input name="sourceUrl" type="url" />
                      </label>
                    </>
                  )}
                  <div className="rwn-actions">
                    {item.kind === 'pending' ? (
                      <>
                        <button type="submit" value="confirm" disabled={busy}>
                          Publish
                        </button>
                        <button type="submit" value="reject" disabled={busy}>
                          Reject
                        </button>
                      </>
                    ) : (
                      <button type="submit" value="close" disabled={busy}>
                        Close notice
                      </button>
                    )}
                  </div>
                </form>
              ))}
          </section>
        )}

        <section className="rwn-suggest" aria-labelledby="rwn-suggest-title">
          <h2 id="rwn-suggest-title">Suggest a roadwork notice</h2>
          {!signedIn && <p className="rwn-hint">Sign in to suggest a notice. Browsing and searching do not need an account.</p>}
          <form onSubmit={onSuggest} className="rwn-form" aria-label="Suggest a roadwork notice">
            <label>
              Title
              <input name="title" required minLength={5} maxLength={100} disabled={!signedIn || busy} />
            </label>
            <label>
              Ward
              <input name="ward" required maxLength={60} list="rwn-wards" disabled={!signedIn || busy} />
            </label>
            <datalist id="rwn-wards">
              {state.wards.map((w) => (
                <option key={w} value={w} />
              ))}
            </datalist>
            <label>
              Start date
              <input type="date" name="startDate" required disabled={!signedIn || busy} />
            </label>
            <label>
              End date
              <input type="date" name="endDate" required disabled={!signedIn || busy} />
            </label>
            <label className="rwn-wide">
              Affected roads, one per line as: road | from | to
              <textarea name="segments" rows={3} required disabled={!signedIn || busy} />
            </label>
            <label className="rwn-wide">
              Diversion details
              <textarea name="diversion" rows={2} required minLength={10} maxLength={400} disabled={!signedIn || busy} />
            </label>
            <label>
              Department name
              <input name="deptName" required maxLength={80} disabled={!signedIn || busy} />
            </label>
            <label>
              Department phone (office line)
              <input name="deptPhone" inputMode="tel" maxLength={20} disabled={!signedIn || busy} />
            </label>
            <label>
              Department email
              <input name="deptEmail" type="email" maxLength={80} disabled={!signedIn || busy} />
            </label>
            <button type="submit" className="rwn-wide" disabled={!signedIn || busy}>
              Submit for review
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
