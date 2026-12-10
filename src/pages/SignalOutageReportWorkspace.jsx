/**
 * src/pages/SignalOutageReportWorkspace.jsx
 *
 * Traffic-signal outage and pedestrian-crossing visibility reports (#2743).
 *
 * Citizens report a dark or faulty signal, a faded or missing crossing, or a hidden or
 * damaged sign, and follow its status. Municipal staff claim, confirm, correct or dismiss
 * reports, mark repairs, decide appeals and run the SLA escalation check. Every step is a
 * human decision; the rules (priority, merging, routing, escalation) are deterministic and
 * live in signalCrossingMonitorService.js and signalOutageWorkflowService.js.
 *
 * No photos are collected and no personal details are asked for. All data goes through
 * /api/signal-outage-reports; nothing is kept in the browser.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CONDITIONS, sanitizeNote } from '../services/signalCrossingMonitorService.js';
import {
  APPEAL_REASON_MAX,
  ASSET_TYPE_LABELS,
  CONDITION_LABELS,
  NOTE_MAX,
  ROAD_CLASS_LABELS,
  TEAM_LABELS,
  TIER_LABELS,
} from '../services/signalOutageWorkflowService.js';
import { localInputToUtcIso, newClientRequestId, signalOutageRequest, toLocalInputValue } from '../services/signalOutageApi.js';

const MAX_AGE_MS = 14 * 24 * 3600000;
const MAX_FUTURE_MS = 5 * 60000;

const inputClass = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500';
const labelClass = 'block text-sm font-semibold text-slate-800';
const hintClass = 'mt-1 text-xs text-slate-600';
const buttonPrimary = 'rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60';
const buttonSecondary = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60';

const TIER_STYLES = {
  urgent: 'border-red-300 bg-red-50 text-red-900',
  priority: 'border-amber-300 bg-amber-50 text-amber-900',
  routine: 'border-slate-300 bg-slate-50 text-slate-800',
  none: 'border-slate-200 bg-white text-slate-600',
};

const STAFF_STATUS = {
  open_unverified: 'Waiting for verification',
  verified: 'Verified',
  dismissed: 'Dismissed',
  resolved: 'Repaired',
};

const REVIEW_STATUS = {
  pending: 'Not claimed',
  in_review: 'Being checked',
  confirmed: 'Confirmed',
  corrected: 'Corrected',
  dismissed: 'Dismissed',
  appealed: 'Appeal waiting for decision',
  appeal_upheld: 'Appeal accepted',
  appeal_rejected: 'Appeal not accepted',
};

const ESCALATION_TEXT = {
  notify_review_lead: 'Verification is overdue. The review lead is to be told.',
  escalate_supervisor: 'Past its service target. A supervisor is to be told.',
  escalate_department_head: 'Well past its service target. The department head is to be told.',
};

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function noteProblem(text, max) {
  if (!text.trim()) return '';
  const n = sanitizeNote(text, max);
  if (n.ok) return '';
  return /contact/.test(n.error) ? 'Remove phone numbers and e-mail addresses.' : `Keep it under ${max} characters.`;
}

function validateReportForm(form, config, nowMs) {
  const errors = [];
  const area = config ? config.jurisdictions.find((j) => j.code === form.jurisdiction) : null;
  if (!area) errors.push({ field: 'so-jurisdiction', message: 'Choose the area.' });
  if (!form.assetType) errors.push({ field: 'so-asset-type', message: 'Choose what is affected.' });
  if (!form.declaredCondition) errors.push({ field: 'so-condition', message: 'Choose the problem you saw.' });
  if (form.locationMode === 'listed') {
    if (!form.assetId) errors.push({ field: 'so-asset', message: 'Choose the location from the list, or choose "Somewhere else".' });
  } else {
    const lat = Number(form.lat);
    const lon = Number(form.lon);
    if (form.lat === '' || form.lon === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      errors.push({ field: 'so-lat', message: 'Enter the latitude and longitude, or use your current location.' });
    } else if (area && (lat < area.bounds.minLat || lat > area.bounds.maxLat || lon < area.bounds.minLon || lon > area.bounds.maxLon)) {
      errors.push({ field: 'so-lat', message: 'This location is outside the chosen area.' });
    }
    if (!form.roadClass) errors.push({ field: 'so-road-class', message: 'Choose the type of road.' });
  }
  const observedAtIso = localInputToUtcIso(form.observedAt);
  if (!observedAtIso) errors.push({ field: 'so-observed', message: 'Enter when you saw the problem.' });
  else {
    const ms = Date.parse(observedAtIso);
    if (ms > nowMs + MAX_FUTURE_MS) errors.push({ field: 'so-observed', message: 'The time cannot be in the future.' });
    else if (nowMs - ms > MAX_AGE_MS) errors.push({ field: 'so-observed', message: 'Report problems seen in the last 14 days.' });
  }
  const noteError = noteProblem(form.note, NOTE_MAX);
  if (noteError) errors.push({ field: 'so-note', message: `Note: ${noteError}` });
  return { errors, observedAtIso };
}

function ErrorSummary({ id, errors, summaryRef }) {
  if (!errors.length) return null;
  return (
    <div id={id} ref={summaryRef} tabIndex={-1} role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <p className="font-semibold">Please fix the following:</p>
      <ul className="mt-1 list-disc pl-5">
        {errors.map((e) => (
          <li key={`${e.field}-${e.message}`}>{e.field ? <a href={`#${e.field}`} className="underline">{e.message}</a> : e.message}</li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Citizen: report form
// ---------------------------------------------------------------------------

function ReportForm({ config, canCallApi, getToken, now, onSubmitted }) {
  const firstArea = config.jurisdictions[0] ? config.jurisdictions[0].code : '';
  const [form, setForm] = useState(() => ({
    jurisdiction: firstArea,
    assetType: 'traffic_signal',
    declaredCondition: '',
    locationMode: 'listed',
    assetId: '',
    lat: '',
    lon: '',
    roadClass: '',
    observedAt: toLocalInputValue(now()),
    note: '',
  }));
  const [errors, setErrors] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [geoMessage, setGeoMessage] = useState('');
  const requestId = useRef(newClientRequestId());
  const summaryRef = useRef(null);
  const resultRef = useRef(null);

  const update = (patch) => setForm((f) => ({ ...f, ...patch }));
  const assetType = config.assetTypes.find((t) => t.value === form.assetType);
  const listed = config.assets.filter((a) => a.jurisdiction === form.jurisdiction && a.type === form.assetType);
  const hasError = (field) => errors.some((e) => e.field === field);

  const fillMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage('This device cannot share its location. Enter the coordinates instead.');
      return;
    }
    setGeoMessage('Finding your location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        update({ lat: String(Math.round(pos.coords.latitude * 10000) / 10000), lon: String(Math.round(pos.coords.longitude * 10000) / 10000) });
        setGeoMessage('Location added, rounded to about 11 metres.');
      },
      () => setGeoMessage('Your location could not be read. Enter the coordinates instead.'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setResult(null);
    const { errors: found, observedAtIso } = validateReportForm(form, config, now());
    setErrors(found);
    if (found.length) {
      window.setTimeout(() => summaryRef.current && summaryRef.current.focus(), 0);
      return;
    }
    const body = {
      jurisdiction: form.jurisdiction,
      assetType: form.assetType,
      declaredCondition: form.declaredCondition,
      observedAt: observedAtIso,
      clientRequestId: requestId.current,
      ...(form.locationMode === 'listed'
        ? { assetId: form.assetId }
        : { location: { lat: Number(form.lat), lon: Number(form.lon) }, roadClass: form.roadClass }),
      ...(form.note.trim() ? { note: form.note.trim() } : {}),
    };
    setSubmitting(true);
    try {
      const data = await signalOutageRequest('/reports', { method: 'POST', body, getToken });
      setResult(data);
      requestId.current = newClientRequestId();
      setForm((f) => ({ ...f, declaredCondition: '', assetId: '', lat: '', lon: '', note: '', observedAt: toLocalInputValue(now()) }));
      onSubmitted();
      window.setTimeout(() => resultRef.current && resultRef.current.focus(), 0);
    } catch (err) {
      // The request id is kept, so sending again cannot create a duplicate report.
      setErrors([{ field: '', message: err.details && err.details.length ? `${err.message} (${err.details.join('; ')})` : err.message }]);
      window.setTimeout(() => summaryRef.current && summaryRef.current.focus(), 0);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="so-report-heading" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="so-report-heading" className="text-lg font-bold text-slate-900">Report a problem</h2>
      <p className="mt-1 text-sm text-slate-700">{config.notices.privacy}</p>

      {result && (
        <div ref={resultRef} tabIndex={-1} role="status" className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
          <p className="font-semibold">{result.replay ? 'This report was already received.' : 'Thank you. Your report was received.'}</p>
          {result.merged && <p className="mt-1">Others already reported this problem. Your report was added to it and counts toward its priority.</p>}
          <p className="mt-1">Status: {result.report.status.label}. {result.report.status.detail}</p>
          <p className="mt-1 break-all">Tracking reference: <code>{result.report.trackingRef}</code></p>
          <p className="mt-1">You can follow it under &quot;My reports&quot;.</p>
        </div>
      )}

      <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <ErrorSummary id="so-report-errors" errors={errors} summaryRef={summaryRef} />
        </div>

        <div>
          <label htmlFor="so-jurisdiction" className={labelClass}>Area</label>
          <select id="so-jurisdiction" name="jurisdiction" className={inputClass} value={form.jurisdiction} aria-invalid={hasError('so-jurisdiction')}
            onChange={(e) => update({ jurisdiction: e.target.value, assetId: '' })}>
            {config.jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.label}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="so-asset-type" className={labelClass}>What is affected?</label>
          <select id="so-asset-type" name="assetType" className={inputClass} value={form.assetType} aria-invalid={hasError('so-asset-type')}
            onChange={(e) => update({ assetType: e.target.value, declaredCondition: '', assetId: '' })}>
            {config.assetTypes.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="so-condition" className={labelClass}>What is wrong?</label>
          <select id="so-condition" name="declaredCondition" className={inputClass} value={form.declaredCondition} aria-invalid={hasError('so-condition')}
            onChange={(e) => update({ declaredCondition: e.target.value })}>
            <option value="">Choose the problem</option>
            {(assetType ? assetType.conditions : []).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>

        <fieldset className="sm:col-span-2">
          <legend className={labelClass}>Where is it?</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="locationMode" value="listed" checked={form.locationMode === 'listed'} onChange={() => update({ locationMode: 'listed' })} />
              A listed location
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="locationMode" value="other" checked={form.locationMode === 'other'} onChange={() => update({ locationMode: 'other', assetId: '' })} />
              Somewhere else
            </label>
          </div>
          {form.locationMode === 'listed' ? (
            <div className="mt-3">
              <label htmlFor="so-asset" className={labelClass}>Location</label>
              <select id="so-asset" name="assetId" className={inputClass} value={form.assetId} aria-invalid={hasError('so-asset')}
                onChange={(e) => update({ assetId: e.target.value })}>
                <option value="">Choose the location</option>
                {listed.map((a) => <option key={a.id} value={a.id}>{a.label} ({ROAD_CLASS_LABELS[a.roadClass]})</option>)}
              </select>
              {listed.length === 0 && <p className={hintClass}>No listed locations of this kind in this area. Choose &quot;Somewhere else&quot;.</p>}
            </div>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="so-lat" className={labelClass}>Latitude</label>
                <input id="so-lat" name="lat" inputMode="decimal" className={inputClass} value={form.lat} aria-invalid={hasError('so-lat')} aria-describedby="so-location-hint"
                  onChange={(e) => update({ lat: e.target.value })} />
              </div>
              <div>
                <label htmlFor="so-lon" className={labelClass}>Longitude</label>
                <input id="so-lon" name="lon" inputMode="decimal" className={inputClass} value={form.lon} aria-invalid={hasError('so-lat')} aria-describedby="so-location-hint"
                  onChange={(e) => update({ lon: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <button type="button" className={buttonSecondary} onClick={fillMyLocation}>Use my current location</button>
                <p id="so-location-hint" className={hintClass}>The location is rounded to about 11 metres. It is only used to find the asset.</p>
                {geoMessage && <p role="status" className={hintClass}>{geoMessage}</p>}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="so-road-class" className={labelClass}>Type of road</label>
                <select id="so-road-class" name="roadClass" className={inputClass} value={form.roadClass} aria-invalid={hasError('so-road-class')}
                  onChange={(e) => update({ roadClass: e.target.value })}>
                  <option value="">Choose the type of road</option>
                  {config.roadClasses.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
            </div>
          )}
        </fieldset>

        <div>
          <label htmlFor="so-observed" className={labelClass}>When did you see it?</label>
          <input id="so-observed" name="observedAt" type="datetime-local" className={inputClass} value={form.observedAt} aria-invalid={hasError('so-observed')}
            aria-describedby="so-observed-hint" onChange={(e) => update({ observedAt: e.target.value })} />
          <p id="so-observed-hint" className={hintClass}>Within the last 14 days.</p>
        </div>

        <div>
          <label htmlFor="so-note" className={labelClass}>Anything else a reviewer should know? (optional)</label>
          <textarea id="so-note" name="note" rows={3} maxLength={NOTE_MAX} className={inputClass} value={form.note} aria-invalid={hasError('so-note')}
            aria-describedby="so-note-hint" onChange={(e) => update({ note: e.target.value })} />
          <p id="so-note-hint" className={hintClass}>Up to {NOTE_MAX} characters. No names, phone numbers or vehicle numbers.</p>
        </div>

        <div className="sm:col-span-2">
          {!canCallApi && (
            <p className="mb-2 text-sm text-amber-900">Sign in to send a report. <Link to="/login" className="font-semibold underline">Sign in</Link></p>
          )}
          <button type="submit" className={buttonPrimary} disabled={submitting || !canCallApi}>
            {submitting ? 'Sending...' : 'Send report'}
          </button>
          <p className={hintClass}>{config.notices.review}</p>
        </div>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Citizen: my reports and appeal
// ---------------------------------------------------------------------------

function AppealForm({ incidentId, getToken, onDone, onCancel }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const fieldId = `so-appeal-${incidentId}`;
  const send = async (event) => {
    event.preventDefault();
    const problem = !reason.trim() ? 'Write why you think the decision is wrong.' : noteProblem(reason, APPEAL_REASON_MAX);
    if (problem) {
      setError(problem);
      return;
    }
    setSending(true);
    try {
      await signalOutageRequest(`/incidents/${encodeURIComponent(incidentId)}/appeal`, { method: 'POST', body: { reason: reason.trim() }, getToken });
      onDone('Your appeal was sent. A different reviewer will decide it.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };
  return (
    <form onSubmit={send} noValidate className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <label htmlFor={fieldId} className={labelClass}>Why is the decision wrong?</label>
      <textarea id={fieldId} rows={3} maxLength={APPEAL_REASON_MAX} className={inputClass} value={reason} aria-invalid={!!error}
        aria-describedby={error ? `${fieldId}-error` : undefined} onChange={(e) => setReason(e.target.value)} />
      {error && <p id={`${fieldId}-error`} role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" className={buttonPrimary} disabled={sending}>{sending ? 'Sending...' : 'Send appeal'}</button>
        <button type="button" className={buttonSecondary} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function MyReports({ getToken, refreshKey }) {
  const [state, setState] = useState({ status: 'loading', reports: [], error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [appealFor, setAppealFor] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    signalOutageRequest('/reports/mine', { getToken })
      .then((data) => { if (active) setState({ status: 'ready', reports: data.reports || [], error: '' }); })
      .catch((err) => { if (active) setState({ status: 'error', reports: [], error: err.message }); });
    return () => { active = false; };
  }, [getToken, refreshKey, reloadKey]);

  const reload = () => {
    setState((s) => ({ ...s, status: 'loading' }));
    setReloadKey((k) => k + 1);
  };

  return (
    <section aria-labelledby="so-mine-heading" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="so-mine-heading" className="text-lg font-bold text-slate-900">My reports</h2>
        <button type="button" className={buttonSecondary} onClick={reload}>Refresh</button>
      </div>
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950">{message}</p>}
      <div aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' && <p className="mt-4 text-sm text-slate-700">Loading your reports...</p>}
        {state.status === 'error' && (
          <div role="alert" className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
            <p>{state.error}</p>
            <button type="button" className={`${buttonSecondary} mt-2`} onClick={reload}>Try again</button>
          </div>
        )}
        {state.status === 'ready' && state.reports.length === 0 && (
          <p className="mt-4 text-sm text-slate-700">You have not reported anything yet.</p>
        )}
        {state.status === 'ready' && state.reports.length > 0 && (
          <ul className="mt-4 space-y-3">
            {state.reports.map((r) => (
              <li key={r.trackingRef}>
                <article aria-labelledby={`so-r-${r.trackingRef}`} className="rounded-lg border border-slate-200 p-4">
                  <h3 id={`so-r-${r.trackingRef}`} className="text-base font-semibold text-slate-900">
                    {CONDITION_LABELS[r.declaredCondition] || r.declaredCondition}: {r.assetLabel || ASSET_TYPE_LABELS[r.assetType]}
                  </h3>
                  <p className="mt-1 text-sm">
                    <span className="mr-2 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-900">{r.status.label}</span>
                    {r.status.detail}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Sent {formatTime(r.submittedAt)}
                    {r.incident && r.incident.distinctReports > 1 ? ` · ${r.incident.distinctReports} people reported this` : ''}
                    {r.incident && r.incident.updatedAt ? ` · Last update ${formatTime(r.incident.updatedAt)}` : ''}
                  </p>
                  <p className="mt-1 break-all text-xs text-slate-600">Tracking reference: <code>{r.trackingRef}</code></p>
                  {r.canAppeal && appealFor !== r.trackingRef && (
                    <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => { setMessage(''); setAppealFor(r.trackingRef); }}>
                      Appeal this decision
                    </button>
                  )}
                  {r.canAppeal && appealFor === r.trackingRef && r.incident && (
                    <AppealForm
                      incidentId={r.incident.id}
                      getToken={getToken}
                      onCancel={() => setAppealFor(null)}
                      onDone={(text) => { setAppealFor(null); setMessage(text); reload(); }}
                    />
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Staff: review queue
// ---------------------------------------------------------------------------

function DecideForm({ incident, onAction }) {
  const [decision, setDecision] = useState('confirmed');
  const [finalLabel, setFinalLabel] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const base = `so-decide-${incident.id}`;
  const submit = (event) => {
    event.preventDefault();
    if (decision === 'corrected' && !finalLabel) return setError('Choose the correct condition.');
    const problem = noteProblem(note, 500);
    if (problem) return setError(`Note: ${problem}`);
    setError('');
    return onAction(incident.id, 'decide', { decision, ...(decision === 'corrected' ? { finalLabel } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
  };
  return (
    <form onSubmit={submit} noValidate className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <fieldset>
        <legend className={labelClass}>Your decision</legend>
        {[['confirmed', 'Confirm the reported problem'], ['corrected', 'Correct the condition'], ['dismissed', 'Dismiss: no fault found']].map(([value, text]) => (
          <label key={value} className="mt-1 flex items-center gap-2 text-sm">
            <input type="radio" name={`${base}-decision`} value={value} checked={decision === value} onChange={() => setDecision(value)} />
            {text}
          </label>
        ))}
      </fieldset>
      {decision === 'corrected' && (
        <div className="mt-2">
          <label htmlFor={`${base}-label`} className={labelClass}>Correct condition</label>
          <select id={`${base}-label`} className={inputClass} value={finalLabel} onChange={(e) => setFinalLabel(e.target.value)}>
            <option value="">Choose</option>
            {(CONDITIONS[incident.assetType] || []).map((c) => <option key={c} value={c}>{CONDITION_LABELS[c] || c}</option>)}
          </select>
        </div>
      )}
      <div className="mt-2">
        <label htmlFor={`${base}-note`} className={labelClass}>Note (optional)</label>
        <input id={`${base}-note`} className={inputClass} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      <button type="submit" className={`${buttonPrimary} mt-2`}>Save decision</button>
    </form>
  );
}

function ResolveForm({ incident, onAction }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const id = `so-resolve-${incident.id}`;
  const submit = (event) => {
    event.preventDefault();
    const problem = noteProblem(note, 500);
    if (problem) return setError(`Note: ${problem}`);
    setError('');
    return onAction(incident.id, 'resolve', note.trim() ? { note: note.trim() } : {});
  };
  return (
    <form onSubmit={submit} noValidate className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="flex-1">
        <label htmlFor={id} className={labelClass}>Repair note (optional)</label>
        <input id={id} className={inputClass} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      </div>
      <button type="submit" className={buttonPrimary}>Mark as repaired</button>
    </form>
  );
}

function AppealDecisionForm({ incident, onAction }) {
  const [outcome, setOutcome] = useState('rejected');
  const [finalLabel, setFinalLabel] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const base = `so-appeal-decision-${incident.id}`;
  const submit = (event) => {
    event.preventDefault();
    if (outcome === 'upheld' && !finalLabel) return setError('Choose the correct condition.');
    const problem = noteProblem(note, 500);
    if (problem) return setError(`Note: ${problem}`);
    setError('');
    return onAction(incident.id, 'appeal-decision', { outcome, ...(outcome === 'upheld' ? { finalLabel } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
  };
  return (
    <form onSubmit={submit} noValidate className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <fieldset>
        <legend className={labelClass}>Appeal decision</legend>
        {[['upheld', 'Accept the appeal'], ['rejected', 'Keep the earlier decision']].map(([value, text]) => (
          <label key={value} className="mt-1 flex items-center gap-2 text-sm">
            <input type="radio" name={`${base}-outcome`} value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
            {text}
          </label>
        ))}
      </fieldset>
      {outcome === 'upheld' && (
        <div className="mt-2">
          <label htmlFor={`${base}-label`} className={labelClass}>Correct condition</label>
          <select id={`${base}-label`} className={inputClass} value={finalLabel} onChange={(e) => setFinalLabel(e.target.value)}>
            <option value="">Choose</option>
            {(CONDITIONS[incident.assetType] || []).map((c) => <option key={c} value={c}>{CONDITION_LABELS[c] || c}</option>)}
          </select>
        </div>
      )}
      <div className="mt-2">
        <label htmlFor={`${base}-note`} className={labelClass}>Note (optional)</label>
        <input id={`${base}-note`} className={inputClass} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
      <button type="submit" className={`${buttonPrimary} mt-2`}>Save appeal decision</button>
    </form>
  );
}

function IncidentCard({ incident, onAction }) {
  const review = incident.review || {};
  const where = incident.assetLabel || (incident.location ? `${ASSET_TYPE_LABELS[incident.assetType]} near ${incident.location.lat}, ${incident.location.lon}` : ASSET_TYPE_LABELS[incident.assetType]);
  const titleId = `so-inc-${incident.id}`;
  const routing = incident.routing || {};
  return (
    <li>
      <article aria-labelledby={titleId} className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 id={titleId} className="text-base font-semibold text-slate-900">{CONDITION_LABELS[incident.condition] || incident.condition}: {where}</h3>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TIER_STYLES[incident.tier] || TIER_STYLES.none}`}>
            {TIER_LABELS[incident.tier] || incident.tier} ({incident.priorityScore})
          </span>
        </div>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline font-semibold">Status: </dt><dd className="inline">{STAFF_STATUS[incident.status] || incident.status}</dd></div>
          <div><dt className="inline font-semibold">Review: </dt><dd className="inline">{REVIEW_STATUS[review.status] || 'None'}{review.claimedByMe ? ' (by you)' : ''}</dd></div>
          <div><dt className="inline font-semibold">Reported by: </dt><dd className="inline">{incident.distinctReports} {incident.distinctReports === 1 ? 'person' : 'people'}</dd></div>
          <div><dt className="inline font-semibold">Road: </dt><dd className="inline">{ROAD_CLASS_LABELS[incident.roadClass] || incident.roadClass}</dd></div>
          <div><dt className="inline font-semibold">First reported: </dt><dd className="inline">{formatTime(incident.firstReportedAt)}</dd></div>
          <div>
            <dt className="inline font-semibold">Team: </dt>
            <dd className="inline">{routing.team ? TEAM_LABELS[routing.team] : 'None'}{(routing.alsoNotify || []).map((t) => ` + ${TEAM_LABELS[t] || t}`).join('')}</dd>
          </div>
        </dl>
        {incident.escalation && incident.escalation.action !== 'none' && (
          <p className="mt-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-sm font-semibold text-red-900">{ESCALATION_TEXT[incident.escalation.action] || incident.escalation.action}</p>
        )}
        {incident.citizenNotes.length > 0 && (
          <div className="mt-2 text-sm">
            <p className="font-semibold">Notes from reporters</p>
            <ul className="list-disc pl-5">
              {incident.citizenNotes.map((n) => <li key={`${n.at}-${n.note}`}>{n.note}</li>)}
            </ul>
          </div>
        )}
        {review.decision && (
          <p className="mt-2 text-sm text-slate-700">
            Decision: {REVIEW_STATUS[review.decision.decision] || review.decision.decision}
            {review.decision.finalLabel ? ` as "${CONDITION_LABELS[review.decision.finalLabel] || review.decision.finalLabel}"` : ''}
            {review.decision.note ? `. Note: ${review.decision.note}` : ''}
          </p>
        )}
        {review.appeal && (
          <p className="mt-1 text-sm text-slate-700">Appeal: {review.appeal.reason}{review.appeal.outcome ? ` (${review.appeal.outcome.outcome})` : ''}</p>
        )}
        {incident.availableActions.includes('claim') && (
          <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => onAction(incident.id, 'claim', {})}>Claim for review</button>
        )}
        {incident.availableActions.includes('decide') && <DecideForm incident={incident} onAction={onAction} />}
        {incident.availableActions.includes('resolve') && <ResolveForm incident={incident} onAction={onAction} />}
        {incident.availableActions.includes('resolve_appeal') && <AppealDecisionForm incident={incident} onAction={onAction} />}
        {review.status === 'appealed' && !incident.availableActions.includes('resolve_appeal') && (
          <p className="mt-2 text-xs text-slate-600">A supervisor who did not make the first decision must decide this appeal.</p>
        )}
      </article>
    </li>
  );
}

function ReviewPanel({ config, getToken, defaultJurisdiction }) {
  const [jurisdiction, setJurisdiction] = useState(defaultJurisdiction);
  const [view, setView] = useState('open');
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ status: 'loading', incidents: [], actor: null, notifications: [], error: '' });
  const [message, setMessage] = useState('');
  const [audit, setAudit] = useState(null);

  useEffect(() => {
    let active = true;
    const q = `?jurisdiction=${encodeURIComponent(jurisdiction)}`;
    signalOutageRequest(`/incidents${q}&view=${view}`, { getToken })
      .then(async (data) => {
        let notifications = [];
        if (data.actor && data.actor.permissions.includes('view_notifications')) {
          notifications = (await signalOutageRequest(`/notifications${q}`, { getToken }).catch(() => ({ notifications: [] }))).notifications || [];
        }
        if (active) setState({ status: 'ready', incidents: data.incidents || [], actor: data.actor, notifications, error: '' });
      })
      .catch((err) => { if (active) setState({ status: 'error', incidents: [], actor: null, notifications: [], error: err.message }); });
    return () => { active = false; };
  }, [getToken, jurisdiction, view, reloadKey]);

  const reload = () => {
    setState((s) => ({ ...s, status: 'loading' }));
    setReloadKey((k) => k + 1);
  };

  const onAction = useCallback(async (incidentId, segment, body) => {
    setMessage('');
    try {
      await signalOutageRequest(`/incidents/${encodeURIComponent(incidentId)}/${segment}`, { method: 'POST', body, getToken });
      setMessage({ claim: 'Claimed. You can now decide it.', decide: 'Decision saved.', resolve: 'Marked as repaired.', 'appeal-decision': 'Appeal decision saved.' }[segment]);
      setState((s) => ({ ...s, status: 'loading' }));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setMessage(`Not saved: ${err.message}`);
    }
  }, [getToken]);

  const runEscalation = async () => {
    setMessage('');
    try {
      const data = await signalOutageRequest('/escalations/run', { method: 'POST', body: { jurisdiction }, getToken });
      setMessage(`Checked ${data.checked} open incidents. ${data.notified} new escalation ${data.notified === 1 ? 'notice' : 'notices'}.`);
      reload();
    } catch (err) {
      setMessage(`Escalation check failed: ${err.message}`);
    }
  };

  const loadAudit = async () => {
    try {
      const data = await signalOutageRequest(`/audit?jurisdiction=${encodeURIComponent(jurisdiction)}&limit=20`, { getToken });
      setAudit({ entries: data.entries || [], chain: data.chain, error: '' });
    } catch (err) {
      setAudit({ entries: [], chain: null, error: err.message });
    }
  };

  const permissions = state.actor ? state.actor.permissions : [];

  return (
    <section aria-labelledby="so-review-heading" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="so-review-heading" className="text-lg font-bold text-slate-900">Municipal review</h2>
      <p className="mt-1 text-sm text-slate-700">Claim a report, check it, then confirm, correct or dismiss it. Priority and routing come from fixed rules shown on each card.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="so-review-area" className={labelClass}>Area</label>
          <select id="so-review-area" className={inputClass} value={jurisdiction}
            onChange={(e) => { setJurisdiction(e.target.value); setAudit(null); setState((s) => ({ ...s, status: 'loading' })); }}>
            {config.jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="so-review-view" className={labelClass}>Show</label>
          <select id="so-review-view" className={inputClass} value={view} onChange={(e) => { setView(e.target.value); setState((s) => ({ ...s, status: 'loading' })); }}>
            <option value="open">Open incidents</option>
            <option value="closed">Closed incidents</option>
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" className={buttonSecondary} onClick={reload}>Refresh</button>
          {permissions.includes('run_escalation') && <button type="button" className={buttonSecondary} onClick={runEscalation}>Run escalation check</button>}
        </div>
      </div>
      {state.actor && <p className="mt-2 text-xs text-slate-600">Your role here: {state.actor.role}.</p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900">{message}</p>}

      <div aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' && <p className="mt-4 text-sm text-slate-700">Loading incidents...</p>}
        {state.status === 'error' && (
          <div role="alert" className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
            <p>{state.error}</p>
            <button type="button" className={`${buttonSecondary} mt-2`} onClick={reload}>Try again</button>
          </div>
        )}
        {state.status === 'ready' && state.incidents.length === 0 && (
          <p className="mt-4 text-sm text-slate-700">{view === 'open' ? 'No open incidents in this area.' : 'No closed incidents in this area.'}</p>
        )}
        {state.status === 'ready' && state.incidents.length > 0 && (
          <ul className="mt-4 space-y-3">
            {state.incidents.map((inc) => <IncidentCard key={inc.id} incident={inc} onAction={onAction} />)}
          </ul>
        )}
      </div>

      {state.status === 'ready' && permissions.includes('view_notifications') && (
        <section aria-labelledby="so-notifications-heading" className="mt-6">
          <h3 id="so-notifications-heading" className="text-base font-bold text-slate-900">Notifications</h3>
          {state.notifications.length === 0 ? (
            <p className="mt-1 text-sm text-slate-700">No notifications yet.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {state.notifications.map((n) => (
                <li key={n.id} className="rounded border border-slate-200 px-2 py-1">
                  <span className="font-semibold">{TEAM_LABELS[n.to] || n.to.replace(/_/g, ' ')}:</span> {n.text} <span className="text-xs text-slate-600">({formatTime(n.createdAt)})</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {permissions.includes('view_audit') && (
        <section aria-labelledby="so-audit-heading" className="mt-6">
          <h3 id="so-audit-heading" className="text-base font-bold text-slate-900">Audit trail</h3>
          <button type="button" className={`${buttonSecondary} mt-2`} onClick={loadAudit}>Show the latest 20 entries</button>
          {audit && audit.error && <p role="alert" className="mt-2 text-sm text-red-800">{audit.error}</p>}
          {audit && audit.chain && (
            <p className="mt-2 text-sm">{audit.chain.ok ? 'Hash chain check passed for the entries shown.' : 'Hash chain check FAILED. Report this to the administrator.'}</p>
          )}
          {audit && audit.entries.length > 0 && (
            <ol className="mt-2 space-y-1 text-xs text-slate-700">
              {audit.entries.map((e) => <li key={e.seq}>#{e.seq} {formatTime(e.at)} {e.type} ({e.actorRole})</li>)}
            </ol>
          )}
        </section>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SignalOutageReportWorkspace({ now = Date.now }) {
  const { user, loading: authLoading, getSessionToken } = useAuth();
  const signedIn = !!user;
  const canCallApi = signedIn && typeof getSessionToken === 'function';
  const isStaff = !!user && user.role === 'admin';
  const getToken = canCallApi ? getSessionToken : null;

  const [config, setConfig] = useState(null);
  const [configState, setConfigState] = useState({ status: 'loading', error: '' });
  const [configKey, setConfigKey] = useState(0);
  const [tab, setTab] = useState('report');
  const [mineKey, setMineKey] = useState(0);

  useEffect(() => {
    let active = true;
    signalOutageRequest('')
      .then((data) => { if (active) { setConfig(data); setConfigState({ status: 'ready', error: '' }); } })
      .catch((err) => { if (active) setConfigState({ status: 'error', error: err.message }); });
    return () => { active = false; };
  }, [configKey]);

  const retryConfig = () => {
    setConfigState({ status: 'loading', error: '' });
    setConfigKey((k) => k + 1);
  };

  const metaJurisdiction = user && user.raw && user.raw.publicMetadata && typeof user.raw.publicMetadata.jurisdiction === 'string'
    ? user.raw.publicMetadata.jurisdiction.trim().toUpperCase()
    : '';
  const defaultJurisdiction = config
    ? (config.jurisdictions.some((j) => j.code === metaJurisdiction) ? metaJurisdiction : (config.jurisdictions[0] || {}).code || '')
    : '';

  const tabs = [['report', 'Report a problem'], ['mine', 'My reports'], ...(isStaff ? [['review', 'Municipal review']] : [])];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8" aria-labelledby="so-title">
      <header className="mb-6 border-b border-slate-200 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Road safety</p>
        <h1 id="so-title" className="mt-1 text-2xl font-bold text-slate-900">Traffic signal and crossing problems</h1>
        <p className="mt-2 text-sm text-slate-700">
          Report a signal that is off or stuck, a faded or missing zebra crossing, or a hidden or damaged road sign. A municipal
          reviewer checks every report before it is sent to a repair team. In an emergency, call 112.
        </p>
      </header>

      {configState.status === 'loading' && <p role="status" className="text-sm text-slate-700">Loading the reporting form...</p>}
      {configState.status === 'error' && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <p>The reporting service could not be loaded. {configState.error}</p>
          <button type="button" className={`${buttonSecondary} mt-2`} onClick={retryConfig}>Try again</button>
        </div>
      )}

      {configState.status === 'ready' && config && (
        <>
          {config.storage && !config.storage.persistent && (
            <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Demo storage: reports are kept in server memory and are lost when the server restarts. The locations are synthetic demo data.
            </p>
          )}
          {!authLoading && !signedIn && (
            <p className="mb-4 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-800">
              You can read the form without signing in. <Link to="/login" className="font-semibold underline">Sign in</Link> to send a report and follow its status.
            </p>
          )}
          {signedIn && !canCallApi && (
            <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Sign-in is not configured on this deployment, so reports cannot be sent from here.
            </p>
          )}

          <nav aria-label="Sections" className="mb-4 flex flex-wrap gap-2">
            {tabs.map(([value, text]) => (
              <button key={value} type="button" aria-pressed={tab === value}
                className={tab === value ? buttonPrimary : buttonSecondary}
                onClick={() => setTab(value)}>
                {text}
              </button>
            ))}
          </nav>

          {tab === 'report' && (
            <ReportForm config={config} canCallApi={canCallApi} getToken={getToken} now={now} onSubmitted={() => setMineKey((k) => k + 1)} />
          )}
          {tab === 'mine' && (canCallApi
            ? <MyReports getToken={getToken} refreshKey={mineKey} />
            : <p className="text-sm text-slate-700">Sign in to see your reports.</p>)}
          {tab === 'review' && isStaff && (canCallApi
            ? <ReviewPanel config={config} getToken={getToken} defaultJurisdiction={defaultJurisdiction} />
            : <p className="text-sm text-slate-700">Sign in with a municipal account to review reports.</p>)}
        </>
      )}
    </main>
  );
}
