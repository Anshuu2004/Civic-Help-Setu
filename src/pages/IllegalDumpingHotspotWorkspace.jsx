/**
 * Illegal-dumping reports and hotspot inspections (#2745).
 *
 * One page with four parts: a resident report form (place, waste category, date, description), a
 * public ward-wise hotspot map built from the existing heatmap data, the signed-in resident's own
 * reports and notifications, and a staff dashboard to review reports and hotspot suggestions,
 * approve inspection tasks and record inspection progress. All logic runs on the server through the
 * existing hotspot service; this page only collects input and shows results.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import { validateCitizenReport } from '../services/dumpingHotspotService.js';
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  WARD_IDS,
  locationInWard,
  publicConfig,
} from '../services/illegalDumpingWorkflowService.js';
import { dumpingRequest, newSubmissionId } from '../services/illegalDumpingHotspotApi.js';
import './IllegalDumpingHotspotWorkspace.css';

const CONFIG = publicConfig();
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shiftDate = (day, days) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
};
const formatWhen = (iso) => (iso ? iso.replace('T', ' ').slice(0, 16) + ' UTC' : '');
const STAFF_ROLE_TEXT = {
  reviewer: 'reviewer (reports and hotspot suggestions)',
  supervisor: 'supervisor (reviews, boundaries, inspection approval and progress)',
  inspector: 'inspector (inspection progress)',
  auditor: 'auditor (read only)',
};

/** Turns validation messages from the service or the API into per-field messages. */
function fieldErrors(errors = []) {
  const out = {};
  for (const e of errors) {
    if (e.startsWith('wardId')) out.wardId = 'Choose the ward where you saw the dumping.';
    else if (e === 'location outside ward') out.location = 'This place is outside the selected ward. Check the ward or the coordinates.';
    else if (e.startsWith('location')) out.location = 'Enter a latitude and a longitude, or use your current location.';
    else if (e.startsWith('observedOn is in the future')) out.observedOn = 'The date cannot be in the future.';
    else if (e.startsWith('observedOn is too old')) out.observedOn = `Only dumping seen in the last ${CONFIG.windowDays} days can be reported here.`;
    else if (e.startsWith('observedOn')) out.observedOn = 'Enter the date you saw the dumping.';
    else if (e.startsWith('wasteType')) out.wasteType = 'Choose a waste category.';
    else if (e.includes('contact details') || e.startsWith('forbidden content')) out.description = 'Remove phone numbers, e-mail addresses and other personal details.';
    else if (e.startsWith('description')) out.description = `Describe the waste and the place in ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX} characters.`;
  }
  return out;
}

const FIELD_ORDER = ['wardId', 'location', 'observedOn', 'wasteType', 'description'];
const FIELD_INPUT = { wardId: 'idh-ward', location: 'idh-lat', observedOn: 'idh-date', wasteType: 'idh-waste', description: 'idh-description' };

function ReportForm({ getToken, signedIn, today, onSubmitted }) {
  const [form, setForm] = useState({ wardId: '', lat: '', lon: '', observedOn: today, wasteType: '', description: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [sending, setSending] = useState(false);
  const [locating, setLocating] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const submissionId = useRef(null);
  const summaryRef = useRef(null);
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const errorList = FIELD_ORDER.filter((k) => errors[k]);

  // Move focus to the error summary after a failed submit, so screen reader users hear what to fix.
  useEffect(() => {
    if (focusTick && summaryRef.current) summaryRef.current.focus();
  }, [focusTick]);

  const fillMyLocation = () => {
    setFailure('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFailure('This browser cannot share your location. Enter the coordinates instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setForm((f) => ({ ...f, lat: pos.coords.latitude.toFixed(3), lon: pos.coords.longitude.toFixed(3) }));
        setMessage('Location filled in, rounded to about 100 metres.');
      },
      () => {
        setLocating(false);
        setFailure('Your location could not be read. Enter the coordinates instead.');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const submit = async (e) => {
    e.preventDefault();
    setMessage('');
    setFailure('');
    const location = { lat: form.lat === '' ? NaN : Number(form.lat), lon: form.lon === '' ? NaN : Number(form.lon) };
    const check = validateCitizenReport(
      { reportId: 'client-check', wardId: form.wardId, location, observedOn: form.observedOn, wasteType: form.wasteType, description: form.description },
      { wards: WARD_IDS, nowMs: Date.now(), maxAgeDays: CONFIG.windowDays, descriptionMin: DESCRIPTION_MIN, descriptionMax: DESCRIPTION_MAX },
    );
    const problems = check.ok ? [] : check.errors;
    if (check.ok && !locationInWard(form.wardId, location)) problems.push('location outside ward');
    const found = fieldErrors(problems);
    setErrors(found);
    if (Object.keys(found).length) {
      setFocusTick((n) => n + 1);
      return;
    }
    if (!submissionId.current) submissionId.current = newSubmissionId();
    setSending(true);
    try {
      const data = await dumpingRequest('/reports', {
        method: 'POST', getToken,
        body: {
          submissionId: submissionId.current, wardId: form.wardId, location: { lat: Number(form.lat), lon: Number(form.lon) },
          observedOn: form.observedOn, wasteType: form.wasteType, description: form.description.trim(),
        },
      });
      submissionId.current = null;
      setForm({ wardId: form.wardId, lat: '', lon: '', observedOn: today, wasteType: '', description: '' });
      setMessage(`Report sent. Reference ${data.report.reportId}. ${data.report.statusText}`);
      onSubmitted();
    } catch (err) {
      const mapped = fieldErrors(err.details || []);
      if (Object.keys(mapped).length) {
        setErrors(mapped);
        setFocusTick((n) => n + 1);
      }
      setFailure(err.message);
    } finally {
      setSending(false);
    }
  };

  if (!signedIn) {
    return (
      <p className="idh-note">
        <Link to="/login">Sign in</Link> to send a report. Reports are linked to your account by a pseudonym so you can follow
        them; your name and contact details are not stored with the report.
      </p>
    );
  }

  const describedBy = (name, hint) => [hint, errors[name] ? `${FIELD_INPUT[name]}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <form className="idh-form" onSubmit={submit} noValidate aria-describedby="idh-privacy">
      <p id="idh-privacy" className="idh-note">{CONFIG.privacy[0]}</p>
      {errorList.length > 0 && (
        <div id="idh-errors" className="idh-alert" role="alert" tabIndex={-1} ref={summaryRef}>
          <p>Please fix {errorList.length === 1 ? 'this' : 'these'}:</p>
          <ul>{errorList.map((k) => <li key={k}><a href={`#${FIELD_INPUT[k]}`}>{errors[k]}</a></li>)}</ul>
        </div>
      )}
      <div className="idh-field">
        <label htmlFor="idh-ward">Ward</label>
        <select id="idh-ward" name="wardId" value={form.wardId} onChange={set('wardId')} aria-invalid={!!errors.wardId} aria-describedby={describedBy('wardId')} required>
          <option value="">Choose a ward</option>
          {CONFIG.wards.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.zone})</option>)}
        </select>
        {errors.wardId && <p id="idh-ward-error" className="idh-error">{errors.wardId}</p>}
      </div>
      <fieldset className="idh-field" aria-describedby={describedBy('location', 'idh-location-hint')}>
        <legend>Location of the dumped waste</legend>
        <p id="idh-location-hint" className="idh-hint">Stand near the waste and use your location, or copy the coordinates from a maps app. The place is rounded to about 100 metres.</p>
        <div className="idh-row">
          <div className="idh-field idh-field--inline">
            <label htmlFor="idh-lat">Latitude</label>
            <input id="idh-lat" name="lat" type="text" inputMode="decimal" autoComplete="off" value={form.lat} onChange={set('lat')} aria-invalid={!!errors.location} aria-describedby={describedBy('location')} />
          </div>
          <div className="idh-field idh-field--inline">
            <label htmlFor="idh-lon">Longitude</label>
            <input id="idh-lon" name="lon" type="text" inputMode="decimal" autoComplete="off" value={form.lon} onChange={set('lon')} aria-invalid={!!errors.location} aria-describedby={describedBy('location')} />
          </div>
        </div>
        <button type="button" className="idh-btn idh-btn--secondary" onClick={fillMyLocation} disabled={locating}>
          {locating ? 'Reading your location...' : 'Use my current location'}
        </button>
        {errors.location && <p id="idh-lat-error" className="idh-error">{errors.location}</p>}
      </fieldset>
      <div className="idh-field">
        <label htmlFor="idh-date">Date you saw it</label>
        <input id="idh-date" name="observedOn" type="date" value={form.observedOn} min={shiftDate(today, -CONFIG.windowDays)} max={today} onChange={set('observedOn')} aria-invalid={!!errors.observedOn} aria-describedby={describedBy('observedOn')} />
        {errors.observedOn && <p id="idh-date-error" className="idh-error">{errors.observedOn}</p>}
      </div>
      <div className="idh-field">
        <label htmlFor="idh-waste">Waste category</label>
        <select id="idh-waste" name="wasteType" value={form.wasteType} onChange={set('wasteType')} aria-invalid={!!errors.wasteType} aria-describedby={describedBy('wasteType')}>
          <option value="">Choose a category</option>
          {CONFIG.wasteTypes.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </select>
        {errors.wasteType && <p id="idh-waste-error" className="idh-error">{errors.wasteType}</p>}
      </div>
      <div className="idh-field">
        <label htmlFor="idh-description">Description</label>
        <textarea id="idh-description" name="description" rows={4} maxLength={DESCRIPTION_MAX} value={form.description} onChange={set('description')} aria-invalid={!!errors.description} aria-describedby={describedBy('description', 'idh-description-hint')} />
        <p id="idh-description-hint" className="idh-hint">What is dumped, roughly how much, and a landmark. {form.description.length} of {DESCRIPTION_MAX} characters.</p>
        {errors.description && <p id="idh-description-error" className="idh-error">{errors.description}</p>}
      </div>
      <button type="submit" className="idh-btn" disabled={sending}>{sending ? 'Sending...' : 'Send report'}</button>
      <div aria-live="polite" role="status" className="idh-status">{message}</div>
      {failure && <p className="idh-alert" role="alert">{failure}</p>}
    </form>
  );
}

function WardHotspotMap({ summary }) {
  const wards = summary.wards;
  const box = useMemo(() => {
    const b = wards.reduce((a, w) => ({
      north: Math.max(a.north, w.bounds.north), south: Math.min(a.south, w.bounds.south),
      east: Math.max(a.east, w.bounds.east), west: Math.min(a.west, w.bounds.west),
    }), { north: -90, south: 90, east: -180, west: 180 });
    const pad = 0.01;
    return { north: b.north + pad, south: b.south - pad, east: b.east + pad, west: b.west - pad };
  }, [wards]);
  const width = 640;
  const kx = Math.cos(((box.north + box.south) / 2) * (Math.PI / 180));
  const height = Math.round(width * ((box.north - box.south) / ((box.east - box.west) * kx)));
  const x = (lon) => ((lon - box.west) / (box.east - box.west)) * width;
  const y = (lat) => ((box.north - lat) / (box.north - box.south)) * height;
  const cells = wards.flatMap((w) => w.cells.map((c) => ({ ...c, wardId: w.wardId })));
  return (
    <figure className="idh-map">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="idh-map-title idh-map-desc" preserveAspectRatio="xMidYMid meet">
        <title id="idh-map-title">Schematic ward map of dumping reports and confirmed hotspots</title>
        <desc id="idh-map-desc">
          {`${wards.length} wards drawn as boxes. ${cells.length} shaded report cells and ${summary.hotspots.length} confirmed hotspots. The table below lists the same numbers by ward.`}
        </desc>
        {wards.map((w) => (
          <g key={w.wardId}>
            <rect className="idh-map__ward" x={x(w.bounds.west)} y={y(w.bounds.north)} width={x(w.bounds.east) - x(w.bounds.west)} height={y(w.bounds.south) - y(w.bounds.north)} />
            <text className="idh-map__label" x={x(w.bounds.west) + 3} y={y(w.bounds.north) + 11}>{w.name}</text>
          </g>
        ))}
        {cells.map((c) => (
          <circle key={`${c.wardId}-${c.lat}-${c.lon}`} className="idh-map__cell" cx={x(c.lon)} cy={y(c.lat)} r={4 + 8 * c.intensity} />
        ))}
        {summary.hotspots.map((h) => (
          <rect key={`${h.wardId}-${h.point.lat}-${h.point.lon}`} className={`idh-map__hotspot idh-map__hotspot--${h.status}`} x={x(h.point.lon) - 5} y={y(h.point.lat) - 5} width={10} height={10} transform={`rotate(45 ${x(h.point.lon)} ${y(h.point.lat)})`} />
        ))}
      </svg>
      <figcaption className="idh-legend">
        <span><span className="idh-swatch idh-swatch--cell" aria-hidden="true" /> Reports in the last {summary.windowDays} days (larger means more)</span>
        <span><span className="idh-swatch idh-swatch--hotspot" aria-hidden="true" /> Confirmed hotspot</span>
        <span>Map boxes are approximate ward extents, not legal boundaries.</span>
      </figcaption>
    </figure>
  );
}

function WardTable({ summary }) {
  const rows = summary.wards;
  return (
    <div className="idh-table-wrap">
      <table className="idh-table">
        <caption>Ward-wise summary (last {summary.windowDays} days)</caption>
        <thead>
          <tr>
            <th scope="col">Ward</th>
            <th scope="col">Zone</th>
            <th scope="col">Mapped reports</th>
            <th scope="col">Confirmed hotspots</th>
            <th scope="col">Open inspections</th>
            <th scope="col">Completed inspections</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((w) => (
            <tr key={w.wardId}>
              <th scope="row">{w.name}</th>
              <td>{w.zone}</td>
              <td>{w.mappedReports}</td>
              <td>{w.confirmedHotspots}</td>
              <td>{w.inspectionsOpen}</td>
              <td>{w.inspectionsCompleted}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportReviewItem({ report, canReview, busy, onReview }) {
  const [note, setNote] = useState('');
  const noteId = `idh-rnote-${report.reportId}`;
  return (
    <li className="idh-card">
      <p className="idh-card__title">{report.wasteTypeLabel} in {report.wardName}</p>
      <p className="idh-meta">Seen on {report.observedOn}. Near {report.location.lat}, {report.location.lon}.</p>
      <p>{report.description}</p>
      {canReview && (
        <div className="idh-actions">
          <label htmlFor={noteId}>Reviewer note (optional)</label>
          <input id={noteId} type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="idh-row">
            <button type="button" className="idh-btn" disabled={busy} onClick={() => onReview(report, 'dumping', note)}>Confirm dumping</button>
            <button type="button" className="idh-btn idh-btn--secondary" disabled={busy} onClick={() => onReview(report, 'not_dumping', note)}>Not dumping</button>
          </div>
        </div>
      )}
    </li>
  );
}

function parseVertices(text) {
  const lines = String(text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const points = lines.map((l) => l.split(/[\s,]+/).filter(Boolean).map(Number));
  if (points.length < 3 || points.length > 12 || points.some((p) => p.length !== 2 || !p.every(Number.isFinite))) return null;
  return points.map(([lat, lon]) => ({ lat, lon }));
}

function HotspotItem({ hotspot, can, busy, onAction }) {
  const [note, setNote] = useState('');
  const [boundary, setBoundary] = useState('');
  const [boundaryError, setBoundaryError] = useState('');
  const id = hotspot.key;
  const rule = hotspot.rule || {};
  const reviewable = hotspot.status === 'proposed' && can.decide;
  const claimedByOther = hotspot.review && hotspot.review.claimed && !hotspot.review.claimedByYou && hotspot.review.status === 'in_review';
  const submitBoundary = () => {
    const vertices = parseVertices(boundary);
    if (!vertices) {
      setBoundaryError('Enter 3 to 12 points, one per line, as latitude, longitude.');
      return;
    }
    setBoundaryError('');
    onAction('Boundary corrected', `/hotspots/${id}/boundary`, { vertices, note });
  };
  return (
    <li className="idh-card">
      <p className="idh-card__title">Hotspot in {hotspot.wardName}: {hotspot.statusLabel}</p>
      <p className="idh-meta">
        {hotspot.memberCount} reports, {rule.distinctReporters} different reporters, {rule.distinctDays} different days,
        {' '}{rule.strongReports} confirmed by a reviewer. Rule {rule.meets ? 'met' : `not met (${(rule.failures || []).join(', ')})`}.
        {' '}Area about {hotspot.areaM2} square metres{hotspot.boundaryOverridden ? ' (boundary corrected by a supervisor)' : ''}.
        {' '}Centre {hotspot.centroid.lat}, {hotspot.centroid.lon}.
      </p>
      {hotspot.task && <p className="idh-meta">Inspection: {hotspot.task.statusLabel}.</p>}
      {claimedByOther && <p className="idh-meta">Another reviewer is reviewing this suggestion.</p>}
      {(reviewable || (can.createTask && hotspot.status === 'confirmed') || (can.editBoundary && ['proposed', 'confirmed'].includes(hotspot.status))) && (
        <div className="idh-actions">
          <label htmlFor={`idh-hnote-${id}`}>Note (optional)</label>
          <input id={`idh-hnote-${id}`} type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="idh-row">
            {reviewable && !claimedByOther && (
              <>
                <button type="button" className="idh-btn" disabled={busy} onClick={() => onAction('Hotspot confirmed', `/hotspots/${id}/decide`, { decision: 'confirmed', note })}>Confirm hotspot</button>
                <button type="button" className="idh-btn idh-btn--secondary" disabled={busy} onClick={() => onAction('Hotspot rejected', `/hotspots/${id}/decide`, { decision: 'dismissed', note })}>Reject (not a hotspot)</button>
              </>
            )}
            {can.createTask && hotspot.status === 'confirmed' && (
              <button type="button" className="idh-btn" disabled={busy} onClick={() => onAction('Inspection task approved', `/hotspots/${id}/task`, { note })}>Approve inspection task</button>
            )}
          </div>
          {can.editBoundary && ['proposed', 'confirmed'].includes(hotspot.status) && (
            <details className="idh-details">
              <summary>Correct the boundary</summary>
              <label htmlFor={`idh-boundary-${id}`}>Boundary points, one per line: latitude, longitude</label>
              <textarea id={`idh-boundary-${id}`} rows={4} value={boundary} onChange={(e) => setBoundary(e.target.value)}
                placeholder={(hotspot.boundary || []).slice(0, 4).map((v) => `${v.lat}, ${v.lon}`).join('\n')} aria-invalid={!!boundaryError}
                aria-describedby={boundaryError ? `idh-boundary-${id}-error` : undefined} />
              {boundaryError && <p id={`idh-boundary-${id}-error`} className="idh-error">{boundaryError}</p>}
              <button type="button" className="idh-btn idh-btn--secondary" disabled={busy} onClick={submitBoundary}>Save boundary</button>
            </details>
          )}
        </div>
      )}
    </li>
  );
}

function TaskItem({ task, can, outcomes, busy, onAction }) {
  const [status, setStatus] = useState(task.nextStatuses[0] || '');
  const [outcome, setOutcome] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [note, setNote] = useState('');
  const id = task.id;
  const submit = (e) => {
    e.preventDefault();
    onAction('Inspection status updated', `/tasks/${id}/status`, {
      status, note,
      ...(status === 'completed' ? { outcome } : {}),
      ...(status === 'scheduled' && scheduledFor ? { scheduledFor } : {}),
    });
  };
  return (
    <li className="idh-card">
      <p className="idh-card__title">Site inspection in {task.wardName}: {task.statusLabel}</p>
      <p className="idh-meta">
        Approved {formatWhen(task.createdAt)}.{task.scheduledFor ? ` Scheduled for ${task.scheduledFor}.` : ''}
        {task.outcome ? ` Outcome: ${outcomes.find((o) => o.id === task.outcome)?.label || task.outcome}.` : ''}
      </p>
      {task.history.length > 0 && (
        <ol className="idh-history">
          {task.history.map((h) => (
            <li key={`${h.at}-${h.to}`}>{formatWhen(h.at)}: {h.from} to {h.to}{h.byRole ? ` by ${h.byRole}` : ''}{h.note ? ` (${h.note})` : ''}</li>
          ))}
        </ol>
      )}
      {can.updateTask && task.nextStatuses.length > 0 && (
        <form className="idh-actions" onSubmit={submit}>
          <label htmlFor={`idh-tstatus-${id}`}>New status</label>
          <select id={`idh-tstatus-${id}`} value={status} onChange={(e) => setStatus(e.target.value)}>
            {task.nextStatuses.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
          {status === 'scheduled' && (
            <>
              <label htmlFor={`idh-tdate-${id}`}>Visit date (optional)</label>
              <input id={`idh-tdate-${id}`} type="date" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} />
            </>
          )}
          {status === 'completed' && (
            <>
              <label htmlFor={`idh-toutcome-${id}`}>Outcome</label>
              <select id={`idh-toutcome-${id}`} value={outcome} onChange={(e) => setOutcome(e.target.value)} required>
                <option value="">Choose an outcome</option>
                {outcomes.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </>
          )}
          <label htmlFor={`idh-tnote-${id}`}>{status === 'cancelled' ? 'Reason (required)' : 'Note (optional)'}</label>
          <input id={`idh-tnote-${id}`} type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="submit" className="idh-btn" disabled={busy}>Update status</button>
        </form>
      )}
    </li>
  );
}

function StaffDashboard({ dashboard, busy, onAction, onReview }) {
  const { can } = dashboard;
  return (
    <div className="idh-staff">
      <p className="idh-note">
        You are signed in as {STAFF_ROLE_TEXT[dashboard.staffRole] || dashboard.staffRole} for{' '}
        {dashboard.wardScope.includes('*') ? 'all wards' : dashboard.wardScope.join(', ') || 'no wards'}.
        {' '}{CONFIG.privacy[1]}
      </p>
      <ul className="idh-stats" aria-label="Dashboard totals">
        <li><strong>{dashboard.stats.pendingReports}</strong> reports to review</li>
        <li><strong>{dashboard.stats.proposed}</strong> suggested hotspots</li>
        <li><strong>{dashboard.stats.openTasks}</strong> open inspections</li>
        <li><strong>{dashboard.stats.falsePositives}</strong> of {dashboard.stats.decided} decided suggestions rejected</li>
      </ul>
      {can.reviewReports && (
        <button type="button" className="idh-btn idh-btn--secondary" disabled={busy} onClick={() => onAction('Hotspot analysis run', '/analyze', {})}>Run hotspot analysis now</button>
      )}

      <h3>Reports waiting for review</h3>
      {dashboard.reportsToReview.length === 0 ? <p className="idh-empty">No reports are waiting for review in your wards.</p> : (
        <ul className="idh-list">
          {dashboard.reportsToReview.map((r) => <ReportReviewItem key={r.reportId} report={r} canReview={can.reviewReports} busy={busy} onReview={onReview} />)}
        </ul>
      )}

      <h3>Hotspot suggestions</h3>
      <p className="idh-hint">
        A suggestion appears when reports cluster within about 150 metres and the rule is met: at least {CONFIG.thresholds.minDistinctReporters} different
        reporters, {CONFIG.thresholds.minDistinctDays} different days and {CONFIG.thresholds.minStrongReports} reports confirmed by a reviewer. Only a
        confirmed hotspot can get an inspection task, and only when a supervisor approves it.
      </p>
      {dashboard.hotspots.length === 0 ? <p className="idh-empty">No hotspot suggestions in your wards.</p> : (
        <ul className="idh-list">
          {dashboard.hotspots.map((h) => <HotspotItem key={h.key} hotspot={h} can={can} busy={busy} onAction={onAction} />)}
        </ul>
      )}

      <h3>Inspection tasks</h3>
      {dashboard.tasks.length === 0 ? <p className="idh-empty">No inspection tasks in your wards.</p> : (
        <ul className="idh-list">
          {dashboard.tasks.map((x) => <TaskItem key={`${x.id}-${x.status}`} task={x} can={can} outcomes={dashboard.inspectionOutcomes} busy={busy} onAction={onAction} />)}
        </ul>
      )}
    </div>
  );
}

const initial = { status: 'loading', data: null, error: '' };

export default function IllegalDumpingHotspotWorkspace({ today: todayProp } = {}) {
  const auth = useOptionalAuth();
  const user = auth ? auth.user : null;
  const getToken = auth ? auth.getSessionToken : null;
  const [today] = useState(() => todayProp || localDate());
  const [summary, setSummary] = useState(initial);
  const [me, setMe] = useState(initial);
  const [mine, setMine] = useState(initial);
  const [notes, setNotes] = useState(initial);
  const [dashboard, setDashboard] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [staffMessage, setStaffMessage] = useState('');
  const [staffError, setStaffError] = useState('');

  const load = useCallback(async (path, setter, pick) => {
    setter((s) => ({ ...s, status: s.data ? 'refreshing' : 'loading', error: '' }));
    try {
      const data = await dumpingRequest(path, { getToken });
      setter({ status: 'ready', data: pick(data), error: '' });
      return data;
    } catch (err) {
      setter((s) => ({ ...s, status: 'error', error: err.message }));
      return null;
    }
  }, [getToken]);

  const loadSummary = useCallback(() => load('/summary', setSummary, (d) => ({ ...d.summary, storage: d.storage })), [load]);
  const loadMine = useCallback(() => load('/reports/mine', setMine, (d) => d.reports), [load]);
  const loadNotes = useCallback(() => load('/notifications', setNotes, (d) => d.notifications), [load]);
  const loadDashboard = useCallback(() => load('/dashboard', setDashboard, (d) => d.dashboard), [load]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const who = await load('/me', setMe, (d) => d);
      loadMine();
      loadNotes();
      if (who && who.staffRole) loadDashboard();
    })();
  }, [user, load, loadMine, loadNotes, loadDashboard]);

  const afterStaffChange = useCallback(async (label) => {
    setStaffMessage(`${label}.`);
    await Promise.all([loadDashboard(), loadSummary(), loadNotes()]);
  }, [loadDashboard, loadSummary, loadNotes]);

  const onAction = useCallback(async (label, path, body) => {
    setBusy(true);
    setStaffError('');
    setStaffMessage('');
    try {
      await dumpingRequest(path, { method: 'POST', body, getToken });
      await afterStaffChange(label);
    } catch (err) {
      setStaffError(err.message);
    } finally {
      setBusy(false);
    }
  }, [getToken, afterStaffChange]);

  const onReview = useCallback((report, label, note) => onAction(
    label === 'dumping' ? 'Report confirmed as dumping' : 'Report marked as not dumping',
    `/reports/${report.reportId}/review`, { label, note },
  ), [onAction]);

  const storage = summary.data ? summary.data.storage : null;
  const staffRole = me.data ? me.data.staffRole : null;

  return (
    <div className="container idh">
      <header className="idh-header">
        <h1>Illegal dumping reports and hotspots</h1>
        <p>
          Report dumped waste in your ward. Staff check each report, look at places where reports cluster, and approve a site
          inspection when a hotspot is confirmed. {CONFIG.privacy[1]}
        </p>
      </header>

      {storage === 'memory' && (
        <p className="idh-banner" role="note">
          Demo storage: this server keeps reports in memory with synthetic sample data, so they are lost when it restarts.
        </p>
      )}

      <section className="idh-section" aria-labelledby="idh-report-heading">
        <h2 id="idh-report-heading">Report illegal dumping</h2>
        <ReportForm getToken={getToken} signedIn={!!user} today={today} onSubmitted={() => { loadMine(); loadSummary(); }} />
      </section>

      <section className="idh-section" aria-labelledby="idh-map-heading">
        <h2 id="idh-map-heading">Ward hotspot map</h2>
        {summary.status === 'loading' && <p className="idh-empty" role="status">Loading the ward map...</p>}
        {summary.status === 'error' && (
          <div className="idh-alert" role="alert">
            <p>{summary.error}</p>
            <button type="button" className="idh-btn idh-btn--secondary" onClick={loadSummary}>Try again</button>
          </div>
        )}
        {summary.data && (
          <>
            <p className="idh-hint">
              Places with reports from fewer than {summary.data.minDistinctReporters} different people are not shown, to protect reporters
              ({summary.data.suppressedCells} {summary.data.suppressedCells === 1 ? 'place' : 'places'} hidden).
              {summary.data.hotspots.length === 0 ? ' No confirmed hotspots yet.' : ''}
            </p>
            <WardHotspotMap summary={summary.data} />
            <WardTable summary={summary.data} />
          </>
        )}
      </section>

      {user && (
        <section className="idh-section" aria-labelledby="idh-mine-heading">
          <h2 id="idh-mine-heading">Your reports and notifications</h2>
          <button type="button" className="idh-btn idh-btn--secondary" onClick={() => { loadMine(); loadNotes(); }}>Refresh</button>
          <h3>Your reports</h3>
          {mine.status === 'loading' && <p className="idh-empty" role="status">Loading your reports...</p>}
          {mine.status === 'error' && <p className="idh-alert" role="alert">{mine.error}</p>}
          {mine.data && mine.data.length === 0 && <p className="idh-empty">You have not sent any reports yet.</p>}
          {mine.data && mine.data.length > 0 && (
            <ul className="idh-list">
              {mine.data.map((r) => (
                <li key={r.reportId} className="idh-card">
                  <p className="idh-card__title">{r.wasteTypeLabel} in {r.wardName}, seen on {r.observedOn}</p>
                  <p className="idh-meta">Reference {r.reportId}</p>
                  <p><strong>Status:</strong> {r.statusText}</p>
                </li>
              ))}
            </ul>
          )}
          <h3>Notifications</h3>
          {notes.status === 'loading' && <p className="idh-empty" role="status">Loading notifications...</p>}
          {notes.status === 'error' && <p className="idh-alert" role="alert">{notes.error}</p>}
          {notes.data && notes.data.length === 0 && <p className="idh-empty">No notifications yet.</p>}
          {notes.data && notes.data.length > 0 && (
            <ul className="idh-list idh-list--compact">
              {notes.data.map((n) => (
                <li key={n.id}>
                  <span className="idh-meta">{formatWhen(n.createdAt)}{n.forStaff ? ' (staff)' : ''}: </span>{n.text}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {user && staffRole && (
        <section className="idh-section" aria-labelledby="idh-staff-heading">
          <h2 id="idh-staff-heading">Municipal staff dashboard</h2>
          <div aria-live="polite" role="status" className="idh-status">{staffMessage}</div>
          {staffError && <p className="idh-alert" role="alert">{staffError}</p>}
          {dashboard.status === 'loading' && <p className="idh-empty" role="status">Loading the dashboard...</p>}
          {dashboard.status === 'error' && (
            <div className="idh-alert" role="alert">
              <p>{dashboard.error}</p>
              <button type="button" className="idh-btn idh-btn--secondary" onClick={loadDashboard}>Try again</button>
            </div>
          )}
          {dashboard.data && <StaffDashboard dashboard={dashboard.data} busy={busy} onAction={onAction} onReview={onReview} />}
        </section>
      )}
      {user && me.status === 'error' && <p className="idh-alert" role="alert">{me.error}</p>}
    </div>
  );
}
