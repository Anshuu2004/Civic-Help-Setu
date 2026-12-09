/**
 * src/pages/WaterPointLocator.jsx
 *
 * Ward-wise public drinking-water point locator and status reports (#2839).
 * Citizens search published points by ward, text, opening hours and accessibility, see the official
 * source, last-verified time and change history, report an outage and suggest a missing point.
 * Moderators (admin role) confirm or correct entries and review pending reports.
 *
 * The data on a fresh deployment is SYNTHETIC. Status shown here is not an official guarantee that
 * water is safe to drink; the page says so near the top.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOptionalAuth } from '../context/AuthContext';
import {
  getQueue,
  listPoints,
  moderatePointRequest,
  moderateReportRequest,
  reportStatus,
  suggestPoint,
} from '../services/waterPointLocatorApi.js';
import { POINT_TYPES, REPORT_STATUSES } from '../services/waterPointLocatorService.js';
import './WaterPointLocator.css';

const STATUS_LABEL = {
  working: 'Working',
  broken: 'Broken',
  no_supply: 'No water supply',
  unconfirmed: 'Reported, not yet confirmed',
  unknown: 'No recent reports',
};
const TYPE_LABEL = { tap: 'Tap', kiosk: 'Water kiosk', handpump: 'Handpump', tank: 'Tank', dispenser: 'Dispenser' };
const FRESH_LABEL = { fresh: 'Verified', stale: 'Verification is old', unverified: 'Not verified' };

const fmt = (iso) => {
  if (!iso) return 'never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toISOString().slice(0, 10);
};
const hoursText = (h) => (!h ? 'Not listed' : h.allDay ? 'Open all day' : `${h.open} to ${h.close}`);

function MapSurface({ points, selectedId, onSelect }) {
  const box = useMemo(() => {
    if (!points.length) return null;
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    const pad = 0.002;
    return {
      minLat: Math.min(...lats) - pad,
      maxLat: Math.max(...lats) + pad,
      minLng: Math.min(...lngs) - pad,
      maxLng: Math.max(...lngs) + pad,
    };
  }, [points]);
  return (
    <div className="wpl-map" role="group" aria-label="Schematic map of water points. The list below has the same information.">
      {box &&
        points.map((p) => {
          const left = ((p.lng - box.minLng) / (box.maxLng - box.minLng)) * 100;
          const top = (1 - (p.lat - box.minLat) / (box.maxLat - box.minLat)) * 100;
          return (
            <button
              key={p.id}
              type="button"
              className="wpl-pin"
              data-status={p.operational.status}
              data-selected={p.id === selectedId ? 'true' : 'false'}
              style={{ left: `${left}%`, top: `${top}%` }}
              aria-label={`${p.name}, ${STATUS_LABEL[p.operational.status]}`}
              aria-pressed={p.id === selectedId}
              onClick={() => onSelect(p.id)}
            />
          );
        })}
      <span className="wpl-map-note">Schematic only, not to scale</span>
    </div>
  );
}

export default function WaterPointLocator({ fetchImpl } = {}) {
  const auth = useOptionalAuth();
  const user = auth?.user || null;
  const isAdmin = user?.role === 'admin';
  const getSessionToken = auth?.getSessionToken;
  const isClerkConfigured = auth?.isClerkConfigured;

  const [filters, setFilters] = useState({ ward: '', query: '', type: '', openNow: false, accessibleOnly: false });
  const [loaded, setLoaded] = useState({ key: null, phase: 'loading', points: [], wards: [], error: '' });
  const [selectedId, setSelectedId] = useState(null);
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

  // The page is "loading" whenever the results on screen were fetched for a different filter set.
  const requestKey = JSON.stringify([filters, reload]);
  const state = loaded.key === requestKey ? loaded : { ...loaded, phase: 'loading', error: '' };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        listPoints(filters, { fetchImpl, signal: controller.signal })
          .then((data) => {
            setLoaded({ key: requestKey, phase: data.points.length ? 'ready' : 'empty', points: data.points, wards: data.wards, error: '' });
            setSelectedId((cur) => (data.points.some((p) => p.id === cur) ? cur : data.points[0]?.id || null));
          })
          .catch((err) => {
            if (err && err.name === 'AbortError') return;
            setLoaded((s) => ({ ...s, key: requestKey, phase: 'error', error: err.message || 'Could not load water points.' }));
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

  const selected = state.points.find((p) => p.id === selectedId) || null;

  const run = async (action, okText) => {
    setBusy(true);
    setFieldErrors([]);
    setNotice({ kind: '', text: '' });
    let ok = false;
    try {
      const out = await action(await authHeaders());
      setNotice({ kind: 'ok', text: okText(out) });
      setReload((n) => n + 1);
      await loadQueue();
      ok = true;
    } catch (err) {
      setFieldErrors(Array.isArray(err.details) ? err.details.filter((d) => d && d.message && !d.name) : []);
      const matches = err.code === 'DUPLICATE_POINT' && Array.isArray(err.details) ? ` Matching point: ${err.details.map((d) => d.name).join(', ')}.` : '';
      setNotice({ kind: 'error', text: `${err.message}${matches}` });
    } finally {
      setBusy(false);
      if (noticeRef.current) noticeRef.current.focus();
    }
    return ok;
  };

  const onReport = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(
      (headers) => reportStatus(selected.id, { status: f.get('status'), note: f.get('note') || '' }, { fetchImpl, headers }),
      () => 'Thank you. Your report is waiting for a moderator and will not change the public status until then.'
    );
  };

  const onSuggest = async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const f = new FormData(formEl);
    const allDay = f.get('allDay') === 'on';
    const body = {
      name: f.get('name'),
      ward: f.get('ward'),
      locality: f.get('locality'),
      lat: f.get('lat'),
      lng: f.get('lng'),
      sourceType: f.get('sourceType'),
      hours: allDay ? { allDay: true } : { open: f.get('open'), close: f.get('close') },
      accessibilityNotes: f.get('accessibilityNotes'),
    };
    const ok = await run(
      (headers) => suggestPoint(body, { fetchImpl, headers }),
      (out) => (out.status === 'published' ? 'Point published.' : 'Thank you. A moderator will check this point before it appears.')
    );
    if (ok) formEl.reset();
  };

  const onModerateQueueItem = (e, item) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const choice = e.nativeEvent.submitter?.value || '';
    const reason = f.get('reason') || '';
    if (item.kind === 'report') {
      run(
        (headers) => moderateReportRequest(item.pointId, item.reportId, { decision: choice === 'reject' ? 'reject' : 'approve', reason }, { fetchImpl, headers }),
        () => 'Report reviewed.'
      );
    } else {
      const officialSource = f.get('sourceName') ? { name: f.get('sourceName'), url: f.get('sourceUrl') || '' } : undefined;
      run(
        (headers) => moderatePointRequest(item.pointId, { action: choice === 'reject' ? 'reject' : 'confirm', reason, officialSource }, { fetchImpl, headers }),
        () => 'Point updated and history recorded.'
      );
    }
  };

  const sourceOf = (f) => ({ name: f.get('sourceName'), url: f.get('sourceUrl') || '' });

  const onCorrect = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const changes = {};
    if (f.get('accessibilityNotes') !== selected.accessibilityNotes) changes.accessibilityNotes = f.get('accessibilityNotes');
    changes.hours = f.get('allDay') === 'on' ? { allDay: true } : { open: f.get('open'), close: f.get('close') };
    run(
      (headers) => moderatePointRequest(selected.id, { action: 'correct', reason: f.get('reason'), changes, officialSource: sourceOf(f) }, { fetchImpl, headers }),
      () => 'Correction saved. The previous values stay in the change history.'
    );
  };

  const onConfirm = (e) => {
    const f = new FormData(e.currentTarget.form);
    run(
      (headers) => moderatePointRequest(selected.id, { action: 'confirm', reason: f.get('reason'), officialSource: sourceOf(f) }, { fetchImpl, headers }),
      () => 'Point confirmed. Last verified time updated.'
    );
  };

  const set = (patch) => setFilters((cur) => ({ ...cur, ...patch }));
  const signedIn = Boolean(user);

  return (
    <main className="section wpl" aria-labelledby="wpl-heading">
      <div className="container wpl-wrap">
        <header className="wpl-header">
          <h1 id="wpl-heading">Drinking-water points by ward</h1>
          <p>
            Find public taps, kiosks and handpumps, check opening hours and access, and report a point that is not working.
            Status comes from moderated citizen reports. It does not say the water is safe to drink.
          </p>
          <p className="wpl-synthetic">Demonstration data. The points listed here are synthetic.</p>
        </header>

        <section aria-label="Filters" className="wpl-filters">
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
            Search
            <input type="search" value={filters.query} maxLength={60} placeholder="Name, locality or type" onChange={(e) => set({ query: e.target.value })} />
          </label>
          <label>
            Type
            <select value={filters.type} onChange={(e) => set({ type: e.target.value })}>
              <option value="">All types</option>
              {POINT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="wpl-check">
            <input type="checkbox" checked={filters.openNow} onChange={(e) => set({ openNow: e.target.checked })} /> Open now
          </label>
          <label className="wpl-check">
            <input type="checkbox" checked={filters.accessibleOnly} onChange={(e) => set({ accessibleOnly: e.target.checked })} /> Has access notes
          </label>
        </section>

        <div ref={noticeRef} tabIndex={-1} role="status" aria-live="polite" className={`wpl-notice${notice.text ? ` wpl-notice-${notice.kind}` : ''}`}>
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
          <p role="status" className="wpl-state">
            Loading water points...
          </p>
        )}
        {state.phase === 'error' && (
          <div role="alert" className="wpl-state wpl-error">
            <p>{state.error}</p>
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Retry
            </button>
          </div>
        )}
        {state.phase === 'empty' && <p className="wpl-state">No water points match these filters. Clear a filter, or suggest the missing point below.</p>}

        {state.phase === 'ready' && (
          <div className="wpl-grid">
            <div>
              <MapSurface points={state.points} selectedId={selectedId} onSelect={setSelectedId} />
              <ul className="wpl-list" aria-label={`${state.points.length} water points`}>
                {state.points.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="wpl-row" aria-current={p.id === selectedId ? 'true' : undefined} onClick={() => setSelectedId(p.id)}>
                      <strong>{p.name}</strong>
                      <span>
                        {p.ward} - {TYPE_LABEL[p.sourceType]}
                      </span>
                      <span className="wpl-tags">
                        <span data-status={p.operational.status}>{STATUS_LABEL[p.operational.status]}</span>
                        <span>{p.openNow ? 'Open now' : 'Closed now'}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {selected && (
              <article className="wpl-detail" aria-labelledby="wpl-detail-title">
                <h2 id="wpl-detail-title">{selected.name}</h2>
                <dl>
                  <dt>Ward</dt>
                  <dd>
                    {selected.ward}
                    {selected.locality ? `, ${selected.locality}` : ''}
                  </dd>
                  <dt>Type</dt>
                  <dd>{TYPE_LABEL[selected.sourceType]}</dd>
                  <dt>Opening hours</dt>
                  <dd>
                    {hoursText(selected.hours)} ({selected.openNow ? 'open now' : 'closed now'}, India time)
                  </dd>
                  <dt>Access notes</dt>
                  <dd>{selected.accessibilityNotes || 'None recorded'}</dd>
                  <dt>Current status</dt>
                  <dd>
                    {STATUS_LABEL[selected.operational.status]}
                    {selected.pendingReports ? ` (${selected.pendingReports} report(s) awaiting review)` : ''}
                  </dd>
                  <dt>Official source</dt>
                  <dd>
                    {selected.officialSource ? (
                      <>
                        {selected.officialSource.name}
                        {selected.officialSource.url && (
                          <>
                            {' - '}
                            <a href={selected.officialSource.url} rel="noopener noreferrer" target="_blank">
                              source link
                            </a>
                          </>
                        )}
                      </>
                    ) : (
                      'Not recorded'
                    )}
                  </dd>
                  <dt>Last verified</dt>
                  <dd data-freshness={selected.freshness.state}>
                    {fmt(selected.lastVerifiedAt)} - {FRESH_LABEL[selected.freshness.state]}
                  </dd>
                </dl>

                <details>
                  <summary>Change history ({selected.history.length})</summary>
                  <ol className="wpl-history">
                    {selected.history.map((h) => (
                      <li key={h.id}>
                        {fmt(h.at)}: {h.action.replace('_', ' ')} by {h.actorRole}
                        {h.changedFields.length ? ` (changed: ${h.changedFields.join(', ')})` : ''}
                        {h.reason ? `. ${h.reason}` : ''}
                      </li>
                    ))}
                  </ol>
                </details>

                <form onSubmit={onReport} className="wpl-form" aria-label="Report the status of this point">
                  <h3>Report this point</h3>
                  {!signedIn && <p className="wpl-hint">Sign in to send a report.</p>}
                  <label>
                    What did you see?
                    <select name="status" defaultValue="broken" disabled={!signedIn || busy}>
                      {REPORT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Note (optional, no phone numbers or names)
                    <textarea name="note" rows={2} maxLength={200} disabled={!signedIn || busy} />
                  </label>
                  <button type="submit" disabled={!signedIn || busy}>
                    Send report
                  </button>
                </form>

                {isAdmin && (
                  <form onSubmit={onCorrect} className="wpl-form wpl-mod" aria-label="Moderator correction">
                    <h3>Moderator: confirm or correct</h3>
                    <label>
                      Access notes
                      <textarea name="accessibilityNotes" rows={2} maxLength={300} defaultValue={selected.accessibilityNotes} key={`${selected.id}-acc`} />
                    </label>
                    <label className="wpl-check">
                      <input type="checkbox" name="allDay" defaultChecked={selected.hours.allDay} key={`${selected.id}-ad`} /> Open all day
                    </label>
                    <label>
                      Opens
                      <input type="time" name="open" defaultValue={selected.hours.allDay ? '06:00' : selected.hours.open} key={`${selected.id}-o`} />
                    </label>
                    <label>
                      Closes
                      <input type="time" name="close" defaultValue={selected.hours.allDay ? '20:00' : selected.hours.close} key={`${selected.id}-c`} />
                    </label>
                    <label>
                      Official source name
                      <input name="sourceName" required maxLength={120} defaultValue={selected.officialSource?.name || ''} key={`${selected.id}-sn`} />
                    </label>
                    <label>
                      Official source link (https)
                      <input name="sourceUrl" type="url" defaultValue={selected.officialSource?.url || ''} key={`${selected.id}-su`} />
                    </label>
                    <label>
                      Reason (at least 10 characters)
                      <input name="reason" required minLength={10} maxLength={300} />
                    </label>
                    <div className="wpl-actions">
                      <button type="submit" disabled={busy}>
                        Save correction
                      </button>
                      <button type="button" disabled={busy} onClick={onConfirm}>
                        Confirm as verified today
                      </button>
                    </div>
                  </form>
                )}
              </article>
            )}
          </div>
        )}

        {isAdmin && (
          <section className="wpl-queue" aria-labelledby="wpl-queue-title">
            <h2 id="wpl-queue-title">Moderation queue</h2>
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
                <form key={`${item.pointId}-${item.reportId || 'point'}`} className="wpl-form wpl-mod" onSubmit={(e) => onModerateQueueItem(e, item)}>
                  <p>
                    <strong>{item.kind === 'report' ? 'Report' : 'Suggested point'}:</strong> {item.name} ({item.ward})
                    {item.kind === 'report' ? ` - ${STATUS_LABEL[item.status]}${item.note ? `: ${item.note}` : ''}` : ''}
                  </p>
                  <label>
                    Reason
                    <input name="reason" maxLength={300} required={item.kind === 'point'} minLength={item.kind === 'point' ? 10 : undefined} />
                  </label>
                  {item.kind === 'point' && (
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
                  <div className="wpl-actions">
                    <button type="submit" value="accept" disabled={busy}>
                      {item.kind === 'report' ? 'Approve' : 'Publish'}
                    </button>
                    <button type="submit" value="reject" formNoValidate disabled={busy}>
                      Reject
                    </button>
                  </div>
                </form>
              ))}
          </section>
        )}

        <section className="wpl-suggest" aria-labelledby="wpl-suggest-title">
          <h2 id="wpl-suggest-title">Suggest a missing water point</h2>
          {!signedIn && <p className="wpl-hint">Sign in to suggest a point. Browsing and searching do not need an account.</p>}
          <form onSubmit={onSuggest} className="wpl-form" aria-label="Suggest a water point">
            <label>
              Name
              <input name="name" required minLength={3} maxLength={80} disabled={!signedIn || busy} />
            </label>
            <label>
              Ward
              <input name="ward" required maxLength={60} list="wpl-wards" disabled={!signedIn || busy} />
            </label>
            <datalist id="wpl-wards">
              {state.wards.map((w) => (
                <option key={w} value={w} />
              ))}
            </datalist>
            <label>
              Locality
              <input name="locality" maxLength={80} disabled={!signedIn || busy} />
            </label>
            <label>
              Type
              <select name="sourceType" defaultValue="tap" disabled={!signedIn || busy}>
                {POINT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Latitude
              <input name="lat" required inputMode="decimal" disabled={!signedIn || busy} />
            </label>
            <label>
              Longitude
              <input name="lng" required inputMode="decimal" disabled={!signedIn || busy} />
            </label>
            <label className="wpl-check">
              <input type="checkbox" name="allDay" disabled={!signedIn || busy} /> Open all day
            </label>
            <label>
              Opens
              <input type="time" name="open" defaultValue="06:00" disabled={!signedIn || busy} />
            </label>
            <label>
              Closes
              <input type="time" name="close" defaultValue="20:00" disabled={!signedIn || busy} />
            </label>
            <label>
              Access notes (optional)
              <textarea name="accessibilityNotes" rows={2} maxLength={300} disabled={!signedIn || busy} />
            </label>
            <button type="submit" disabled={!signedIn || busy}>
              Submit for review
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
