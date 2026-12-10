/**
 * src/pages/StreetlightOutageReportingWorkspace.jsx
 *
 * Streetlight outage reporting and municipal review (#2744). Connects the core
 * streetlight service from #2724 to the app through /api/streetlight-outage-reports:
 * citizens report an outage and track it with a code, anyone can see reported
 * outages with their status, and municipal staff verify, update and resolve them.
 * Rule based only: no photos, no image analysis. A person verifies every report.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Lightbulb, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  streetlightRequest,
  createTrackingCode,
  normaliseTrackingCode,
  toLocalInputValue,
  localInputToUtcIso,
  loadTrackedReports,
  saveTrackedReports,
  STATUS_LABELS,
  STAGE_LABELS,
  BAND_LABELS,
  STATE_LABELS,
  humanise,
} from '../services/streetlightOutageReportsApi.js';

const VIEWS = [
  { id: 'report', label: 'Report an outage' },
  { id: 'track', label: 'Track my reports' },
  { id: 'outages', label: 'Reported outages' },
  { id: 'review', label: 'Municipal review', staffOnly: true },
];
const DECISION_LABELS = { confirmed: 'Verify: the light is out', corrected: 'Correct the label', dismissed: 'Dismiss (for example a duplicate)' };

const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.9rem' };
const fieldStyle = { display: 'grid', gap: '0.35rem', fontSize: '0.95rem' };
const inputStyle = {
  padding: '0.55rem 0.65rem', minHeight: '44px', width: '100%', boxSizing: 'border-box', font: 'inherit', color: 'inherit',
  borderRadius: '8px', border: '1px solid var(--border-main)', background: 'var(--bg-card)',
};
const row = { display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' };
const listReset = { listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.75rem' };
const card = { border: '1px solid var(--border-main)', borderRadius: '10px', padding: '0.9rem 1rem' };
const muted = { opacity: 0.8, fontSize: '0.9rem' };

const nowLocalInput = () => toLocalInputValue(new Date());
const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : '');

/**
 * Loads data for `requestKey` and keeps it until the key changes. The loading state is
 * derived from the key, so the effect only sets state when the request settles.
 */
function useApiData(loader, requestKey) {
  const [result, setResult] = useState({ key: null, status: 'loading', data: null, error: '' });
  useEffect(() => {
    const controller = new AbortController();
    loader(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ key: requestKey, status: 'ready', data, error: '' }); },
      (err) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, status: 'error', data: null, error: (err && err.message) || 'Something went wrong.', httpStatus: err && err.status });
      },
    );
    return () => controller.abort();
  }, [loader, requestKey]);
  return result.key === requestKey ? result : { key: requestKey, status: 'loading', data: null, error: '' };
}

function Notice({ tone = 'info', children }) {
  const colour = tone === 'error' ? '#ef4444' : tone === 'success' ? '#10b981' : '#f59e0b';
  const Icon = tone === 'error' ? AlertTriangle : tone === 'success' ? CheckCircle2 : ShieldCheck;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className="glass-panel" style={{ padding: '0.85rem 1.1rem', marginBottom: '1rem', borderLeft: `4px solid ${colour}`, display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
      <Icon size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
      <div>{children}</div>
    </div>
  );
}

function poleText(poles, poleId) {
  if (!poleId) return 'No pole matched';
  const pole = poles.find((p) => p.id === poleId);
  return pole && pole.label ? `Pole ${poleId} (${pole.label})` : `Pole ${poleId}`;
}

function AreaSelect({ id, jurisdictions, value, onChange }) {
  return (
    <label htmlFor={id} style={fieldStyle}>
      Area
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} style={inputStyle}>
        {jurisdictions.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
      </select>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Citizen report form
// ---------------------------------------------------------------------------

function ReportForm({ config, user, getToken, onSubmitted }) {
  const jurisdictions = config.jurisdictions;
  const [jurisdictionId, setJurisdictionId] = useState(jurisdictions[0].id);
  const [poleId, setPoleId] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [declaredState, setDeclaredState] = useState('');
  const [observedAt, setObservedAt] = useState(nowLocalInput);
  const [pendingCode, setPendingCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const jurisdiction = jurisdictions.find((j) => j.id === jurisdictionId) || jurisdictions[0];
  const canSubmit = Boolean(user && getToken);
  const geoAvailable = typeof navigator !== 'undefined' && Boolean(navigator.geolocation);

  const choosePole = (value) => {
    setPoleId(value);
    const pole = jurisdiction.poles.find((p) => p.id === value);
    if (pole) { setLat(String(pole.lat)); setLon(String(pole.lon)); }
  };

  const fillMyLocation = () => {
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLat(pos.coords.latitude.toFixed(5)); setLon(pos.coords.longitude.toFixed(5)); },
      () => setError('Your location could not be read. Choose a pole or type the coordinates.'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setResult(null);
    const latNum = Number(lat);
    const lonNum = Number(lon);
    const iso = localInputToUtcIso(observedAt);
    if (!declaredState) return setError('Say whether the light is off, flickering or dim.');
    if (lat === '' || lon === '' || !Number.isFinite(latNum) || !Number.isFinite(lonNum)) return setError('Choose a pole or enter a latitude and longitude.');
    if (!iso) return setError('Enter when you saw the light.');
    // Keep the same tracking code for a retry, so a repeated request cannot create a second report.
    const reportId = pendingCode || createTrackingCode();
    setPendingCode(reportId);
    setBusy(true);
    try {
      const data = await streetlightRequest('/reports', {
        method: 'POST',
        getToken,
        body: { reportId, jurisdiction: jurisdiction.id, location: { lat: latNum, lon: lonNum }, observedAt: iso, poleCode: poleId || undefined, declaredState },
      });
      setResult(data);
      setPendingCode('');
      setDeclaredState('');
      onSubmitted(data.trackingCode, data.outage);
    } catch (err) {
      if (err && err.code === 'idempotency_conflict') setPendingCode('');
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel" aria-labelledby="slr-report-heading" style={panel}>
      <h2 id="slr-report-heading" style={{ marginTop: 0, fontSize: '1.2rem' }}>Report a streetlight that is out</h2>
      <p style={muted}>No photo is needed and we do not ask for your name or phone number. A municipal reviewer checks every report before any repair is planned.</p>
      {!user && (
        <Notice>
          <Link to="/login">Sign in</Link> to send a report. You can track a code and see reported outages without signing in.
        </Notice>
      )}
      {user && !getToken && (
        <Notice>Reports need a full sign-in. Demo accounts can view outages and track codes but cannot send reports.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {result && (
        <Notice tone="success">
          <p style={{ margin: 0 }}>
            Report sent. Your tracking code is <strong data-testid="slr-tracking-code">{result.trackingCode}</strong>. It is saved on this device under Track my reports.
          </p>
          <p style={{ margin: '0.4rem 0 0' }}>{result.merged ? result.outage.yourReport.mergedMessage : result.outage.latestMessage}</p>
          <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
            {result.explanation.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </Notice>
      )}
      <form onSubmit={submit} noValidate aria-describedby="slr-report-help">
        <p id="slr-report-help" className="sr-only">All fields except the pole are required.</p>
        <div style={grid}>
          <AreaSelect id="slr-area" jurisdictions={jurisdictions} value={jurisdictionId} onChange={(v) => { setJurisdictionId(v); setPoleId(''); }} />
          <label htmlFor="slr-pole" style={fieldStyle}>
            Pole (optional)
            <select id="slr-pole" value={poleId} onChange={(e) => choosePole(e.target.value)} style={inputStyle}>
              <option value="">I do not know the pole number</option>
              {jurisdiction.poles.map((p) => (
                <option key={p.id} value={p.id}>{p.id} - {p.label || humanise(p.ward)}{p.criticalClass !== 'none' ? ` (${humanise(p.criticalClass)})` : ''}</option>
              ))}
            </select>
          </label>
          <label htmlFor="slr-lat" style={fieldStyle}>
            Latitude
            <input id="slr-lat" type="number" inputMode="decimal" step="any" value={lat} onChange={(e) => setLat(e.target.value)} style={inputStyle} required />
          </label>
          <label htmlFor="slr-lon" style={fieldStyle}>
            Longitude
            <input id="slr-lon" type="number" inputMode="decimal" step="any" value={lon} onChange={(e) => setLon(e.target.value)} style={inputStyle} required />
          </label>
          <label htmlFor="slr-seen" style={fieldStyle}>
            When did you see it?
            <input id="slr-seen" type="datetime-local" value={observedAt} onChange={(e) => setObservedAt(e.target.value)} style={inputStyle} required />
          </label>
        </div>
        {geoAvailable && (
          <p style={{ margin: '0.75rem 0 0' }}>
            <button type="button" className="btn btn-secondary" onClick={fillMyLocation}>Use my current location</button>
          </p>
        )}
        <fieldset style={{ border: 'none', padding: 0, margin: '1rem 0 0' }}>
          <legend style={{ fontWeight: 600, marginBottom: '0.4rem' }}>What is the light doing?</legend>
          <div style={row}>
            {config.declaredStates.map((s) => (
              <label key={s} style={{ ...row, gap: '0.35rem', minHeight: '44px' }}>
                <input type="radio" name="slr-state" value={s} checked={declaredState === s} onChange={() => setDeclaredState(s)} />
                {STATE_LABELS[s] || humanise(s)}
              </label>
            ))}
          </div>
        </fieldset>
        <p style={{ margin: '1rem 0 0' }}>
          <button type="submit" className="btn btn-primary" disabled={!canSubmit || busy}>
            {busy ? 'Sending...' : 'Send report'}
          </button>
        </p>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Tracking
// ---------------------------------------------------------------------------

function TrackPanel({ tracked, setTracked }) {
  const [codeInput, setCodeInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [tick, setTick] = useState(0);
  const codesKey = `${tracked.map((t) => t.code).join(',')}#${tick}`;
  const loader = useCallback(async (signal) => {
    const codes = codesKey.split('#')[0].split(',').filter(Boolean);
    const settled = await Promise.allSettled(codes.map((c) => streetlightRequest(`/track/${c}`, { signal })));
    return Object.fromEntries(codes.map((c, i) => [c, settled[i].status === 'fulfilled' ? { outage: settled[i].value.outage } : { error: settled[i].reason.message }]));
  }, [codesKey]);
  const data = useApiData(loader, codesKey);
  const results = data.data || {};
  const updated = tracked.filter((t) => results[t.code] && results[t.code].outage && results[t.code].outage.timeline.length > t.seenEvents);

  const addCode = (e) => {
    e.preventDefault();
    const code = normaliseTrackingCode(codeInput);
    if (!code) return setInputError('Tracking codes look like SL-ABCD-EFGH-JKMN-PQRS.');
    setInputError('');
    setCodeInput('');
    if (!tracked.some((t) => t.code === code)) setTracked([{ code, seenEvents: 0 }, ...tracked]);
    else setTick((n) => n + 1);
  };
  const markRead = (code, count) => setTracked(tracked.map((t) => (t.code === code ? { ...t, seenEvents: count } : t)));
  const remove = (code) => setTracked(tracked.filter((t) => t.code !== code));

  return (
    <section className="glass-panel" aria-labelledby="slr-track-heading" style={panel}>
      <h2 id="slr-track-heading" style={{ marginTop: 0, fontSize: '1.2rem' }}>Track my reports</h2>
      <form onSubmit={addCode} style={{ ...row, alignItems: 'flex-end', marginBottom: '1rem' }}>
        <label htmlFor="slr-track-code" style={{ ...fieldStyle, flex: '1 1 240px' }}>
          Tracking code
          <input id="slr-track-code" value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="SL-ABCD-EFGH-JKMN-PQRS" autoComplete="off" style={inputStyle} aria-invalid={Boolean(inputError)} aria-describedby={inputError ? 'slr-track-error' : undefined} />
        </label>
        <button type="submit" className="btn btn-primary">Check status</button>
        {tracked.length > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => setTick((n) => n + 1)}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        )}
      </form>
      {inputError && <p id="slr-track-error" role="alert" style={{ color: '#ef4444', marginTop: 0 }}>{inputError}</p>}
      <p role="status" aria-live="polite" style={muted}>
        {tracked.length === 0
          ? 'No tracking codes saved on this device yet.'
          : data.status === 'loading'
            ? 'Checking your reports...'
            : updated.length
              ? `${updated.length} of your reports ${updated.length === 1 ? 'has' : 'have'} a new update.`
              : 'No new updates since your last check.'}
      </p>
      {data.status === 'error' && <Notice tone="error">{data.error}</Notice>}
      <ul style={listReset}>
        {tracked.map((t) => {
          const r = results[t.code];
          const outage = r && r.outage;
          const isNew = Boolean(outage) && outage.timeline.length > t.seenEvents;
          return (
            <li key={t.code} style={card}>
              <div style={{ ...row, justifyContent: 'space-between' }}>
                <strong>{t.code}</strong>
                {isNew && <span className="badge" style={{ borderColor: '#10b981' }}>New update</span>}
              </div>
              {!r && <p style={muted}>Loading...</p>}
              {r && r.error && <p role="alert" style={{ color: '#ef4444' }}>{r.error}</p>}
              {outage && (
                <>
                  <p style={{ margin: '0.4rem 0' }}>
                    <strong>{STATUS_LABELS[outage.status] || humanise(outage.status)}</strong>
                    {outage.workStage ? ` - ${STAGE_LABELS[outage.workStage] || humanise(outage.workStage)}` : ''}
                  </p>
                  <p style={{ margin: '0.25rem 0' }}>{outage.latestMessage}</p>
                  {outage.yourReport && outage.yourReport.merged && <p style={muted}>{outage.yourReport.mergedMessage}</p>}
                  <ol aria-label={`Status history for ${t.code}`} style={{ margin: '0.5rem 0', paddingLeft: '1.2rem' }}>
                    {outage.timeline.map((e) => (
                      <li key={`${e.at}-${e.key}`}><time dateTime={e.at}>{formatTime(e.at)}</time>: {e.message}</li>
                    ))}
                  </ol>
                </>
              )}
              <div style={row}>
                {isNew && <button type="button" className="btn btn-secondary" onClick={() => markRead(t.code, outage.timeline.length)}>Mark update as read</button>}
                <button type="button" className="btn btn-secondary" onClick={() => remove(t.code)} aria-label={`Stop tracking ${t.code}`}>Remove</button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Public list
// ---------------------------------------------------------------------------

function OutageCard({ outage, poles, children }) {
  return (
    <li style={card}>
      <div style={{ ...row, justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0, fontSize: '1.02rem' }}>{poleText(poles, outage.poleId)}</h3>
        <span className="badge" data-band={outage.priority.band}>Priority: {BAND_LABELS[outage.priority.band] || humanise(outage.priority.band)}</span>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.2rem 0.75rem', margin: '0.6rem 0 0', fontSize: '0.92rem' }}>
        <dt>Status</dt>
        <dd style={{ margin: 0 }}>{STATUS_LABELS[outage.status] || humanise(outage.status)}{outage.workStage ? ` - ${STAGE_LABELS[outage.workStage] || humanise(outage.workStage)}` : ''}</dd>
        <dt>Ward</dt>
        <dd style={{ margin: 0 }}>{outage.ward ? humanise(outage.ward) : 'Not matched yet'}</dd>
        <dt>Location type</dt>
        <dd style={{ margin: 0 }}>{outage.criticalClass && outage.criticalClass !== 'none' ? `Critical: ${humanise(outage.criticalClass)}` : 'Regular street'}</dd>
        <dt>First reported</dt>
        <dd style={{ margin: 0 }}><time dateTime={outage.firstReportedAt}>{formatTime(outage.firstReportedAt)}</time></dd>
        <dt>People reporting</dt>
        <dd style={{ margin: 0 }}>{outage.distinctReports}</dd>
        <dt>Approximate location</dt>
        <dd style={{ margin: 0 }}>{outage.location.lat}, {outage.location.lon}</dd>
      </dl>
      {children}
    </li>
  );
}

function OutageList({ config }) {
  const [jurisdictionId, setJurisdictionId] = useState(config.jurisdictions[0].id);
  const [state, setState] = useState('open');
  const [tick, setTick] = useState(0);
  const key = `${jurisdictionId}|${state}|${tick}`;
  const loader = useCallback((signal) => {
    const [j, s] = key.split('|');
    return streetlightRequest(`/outages?jurisdiction=${encodeURIComponent(j)}&state=${s}`, { signal });
  }, [key]);
  const data = useApiData(loader, key);
  const jurisdiction = config.jurisdictions.find((j) => j.id === jurisdictionId) || config.jurisdictions[0];
  const outages = data.data ? data.data.outages : [];

  return (
    <section className="glass-panel" aria-labelledby="slr-list-heading" style={panel}>
      <h2 id="slr-list-heading" style={{ marginTop: 0, fontSize: '1.2rem' }}>Reported outages</h2>
      <p style={muted}>Open outages are listed by priority: escalated first, then critical locations (junctions, crossings, schools, hospital access, underpasses), then the oldest.</p>
      <div style={{ ...grid, alignItems: 'end', marginBottom: '1rem' }}>
        <AreaSelect id="slr-list-area" jurisdictions={config.jurisdictions} value={jurisdictionId} onChange={setJurisdictionId} />
        <label htmlFor="slr-list-state" style={fieldStyle}>
          Show
          <select id="slr-list-state" value={state} onChange={(e) => setState(e.target.value)} style={inputStyle}>
            <option value="open">Open outages</option>
            <option value="closed">Recently closed</option>
          </select>
        </label>
        <div><button type="button" className="btn btn-secondary" onClick={() => setTick((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div>
      </div>
      {data.status === 'loading' && <p role="status">Loading outages...</p>}
      {data.status === 'error' && (
        <Notice tone="error">
          {data.error} <button type="button" className="btn btn-secondary" onClick={() => setTick((n) => n + 1)}>Try again</button>
        </Notice>
      )}
      {data.status === 'ready' && outages.length === 0 && (
        <p role="status">{state === 'open' ? 'No open outages reported in this area.' : 'No closed outages yet in this area.'}</p>
      )}
      {outages.length > 0 && (
        <ul style={listReset} aria-label={state === 'open' ? 'Open outages' : 'Closed outages'}>
          {outages.map((o) => <OutageCard key={o.id} outage={o} poles={jurisdiction.poles} />)}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Municipal review
// ---------------------------------------------------------------------------

function ReviewItem({ outage, config, poles, getToken, onChanged }) {
  const [decision, setDecision] = useState('confirmed');
  const [finalLabel, setFinalLabel] = useState('working');
  const [verifyNote, setVerifyNote] = useState('');
  const [stage, setStage] = useState('');
  const [newPole, setNewPole] = useState('');
  const [updateNote, setUpdateNote] = useState('');
  const [resolveNote, setResolveNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = `slr-${outage.id}`;

  const send = async (action, body) => {
    setBusy(true);
    setError('');
    try {
      await streetlightRequest(`/outages/${outage.id}/${action}`, { method: 'POST', getToken, body: { ...body, expectedVersion: outage.version } });
      onChanged(`${poleText(poles, outage.poleId)}: ${action === 'verify' ? 'decision saved' : action === 'update' ? 'update saved' : 'marked repaired'}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const verify = (e) => {
    e.preventDefault();
    send('verify', { decision, ...(decision === 'corrected' ? { finalLabel } : {}), note: verifyNote });
  };
  const update = (e) => {
    e.preventDefault();
    if (!stage && !newPole) return setError('Choose a repair stage or a pole.');
    send('update', { ...(stage ? { workStage: stage } : {}), ...(newPole ? { poleId: newPole } : {}), note: updateNote });
  };
  const resolve = (e) => {
    e.preventDefault();
    send('resolve', { note: resolveNote });
  };
  const textarea = { ...inputStyle, minHeight: '64px' };

  return (
    <OutageCard outage={outage} poles={poles}>
      <p style={{ ...muted, margin: '0.5rem 0' }}>
        {outage.priority.reasons.length ? `Why: ${outage.priority.reasons.map(humanise).join(', ')}.` : 'No escalation.'}
        {' '}Reports: {outage.reports.map((r) => STATE_LABELS[r.declaredState] || r.declaredState).join(', ')}.
        {' '}Pole match: {humanise(outage.poleMatch)}.
        {outage.darkZone ? ` Inside an intentionally dark zone (${outage.darkZone.reason}); confirm only with a reason.` : ''}
      </p>
      {error && <p role="alert" style={{ color: '#ef4444' }}>{error}</p>}
      {outage.status === 'open_unconfirmed' && (
        <form onSubmit={verify} aria-label={`Verify ${outage.id}`} style={{ ...grid, alignItems: 'end', marginTop: '0.75rem' }}>
          <label htmlFor={`${base}-decision`} style={fieldStyle}>
            Decision
            <select id={`${base}-decision`} value={decision} onChange={(e) => setDecision(e.target.value)} style={inputStyle}>
              {config.verifyDecisions.map((d) => <option key={d} value={d}>{DECISION_LABELS[d] || humanise(d)}</option>)}
            </select>
          </label>
          {decision === 'corrected' && (
            <label htmlFor={`${base}-label`} style={fieldStyle}>
              Correct label
              <select id={`${base}-label`} value={finalLabel} onChange={(e) => setFinalLabel(e.target.value)} style={inputStyle}>
                {config.finalLabels.map((l) => <option key={l} value={l}>{humanise(l)}</option>)}
              </select>
            </label>
          )}
          <label htmlFor={`${base}-vnote`} style={fieldStyle}>
            Reason {decision === 'confirmed' && !outage.darkZone ? '(optional)' : '(required)'}
            <textarea id={`${base}-vnote`} value={verifyNote} onChange={(e) => setVerifyNote(e.target.value)} maxLength={500} style={textarea} />
          </label>
          <div><button type="submit" className="btn btn-primary" disabled={busy}>Save decision</button></div>
        </form>
      )}
      {(outage.status === 'open_unconfirmed' || outage.status === 'confirmed') && (
        <form onSubmit={update} aria-label={`Update ${outage.id}`} style={{ ...grid, alignItems: 'end', marginTop: '0.75rem' }}>
          {outage.status === 'confirmed' && (
            <label htmlFor={`${base}-stage`} style={fieldStyle}>
              Repair stage
              <select id={`${base}-stage`} value={stage} onChange={(e) => setStage(e.target.value)} style={inputStyle}>
                <option value="">Keep current stage</option>
                {config.workStages.map((s) => <option key={s} value={s}>{STAGE_LABELS[s] || humanise(s)}</option>)}
              </select>
            </label>
          )}
          <label htmlFor={`${base}-pole`} style={fieldStyle}>
            Correct the pole
            <select id={`${base}-pole`} value={newPole} onChange={(e) => setNewPole(e.target.value)} style={inputStyle}>
              <option value="">Keep current pole</option>
              {poles.filter((p) => p.id !== outage.poleId).map((p) => <option key={p.id} value={p.id}>{p.id} - {p.label || humanise(p.ward)}</option>)}
            </select>
          </label>
          <label htmlFor={`${base}-unote`} style={fieldStyle}>
            Note (optional)
            <textarea id={`${base}-unote`} value={updateNote} onChange={(e) => setUpdateNote(e.target.value)} maxLength={500} style={textarea} />
          </label>
          <div><button type="submit" className="btn btn-secondary" disabled={busy}>Save update</button></div>
        </form>
      )}
      {outage.status === 'confirmed' && (
        <form onSubmit={resolve} aria-label={`Resolve ${outage.id}`} style={{ ...grid, alignItems: 'end', marginTop: '0.75rem' }}>
          <label htmlFor={`${base}-rnote`} style={fieldStyle}>
            Repair note (optional)
            <textarea id={`${base}-rnote`} value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} maxLength={500} style={textarea} />
          </label>
          <div><button type="submit" className="btn btn-primary" disabled={busy}>Mark repaired</button></div>
        </form>
      )}
      <details style={{ marginTop: '0.75rem' }}>
        <summary>History ({outage.history.length})</summary>
        <ol style={{ paddingLeft: '1.2rem' }}>
          {outage.history.map((h, i) => (
            <li key={`${h.at}-${i}`}><time dateTime={h.at}>{formatTime(h.at)}</time>: {humanise(h.event)}{h.note ? ` - ${h.note}` : ''}</li>
          ))}
        </ol>
      </details>
    </OutageCard>
  );
}

function ReviewPanel({ config, getToken }) {
  const [jurisdictionId, setJurisdictionId] = useState(config.jurisdictions[0].id);
  const [state, setState] = useState('open');
  const [tick, setTick] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const key = `${jurisdictionId}|${state}|${tick}`;
  const loader = useCallback((signal) => {
    const [j, s] = key.split('|');
    return streetlightRequest(`/review-queue?jurisdiction=${encodeURIComponent(j)}&state=${s}`, { signal, getToken });
  }, [key, getToken]);
  const data = useApiData(loader, key);
  const jurisdiction = config.jurisdictions.find((j) => j.id === jurisdictionId) || config.jurisdictions[0];
  const queue = data.data;
  const onChanged = (message) => { setAnnouncement(message); setTick((n) => n + 1); };

  return (
    <section className="glass-panel" aria-labelledby="slr-review-heading" style={panel}>
      <h2 id="slr-review-heading" style={{ marginTop: 0, fontSize: '1.2rem' }}>Municipal review</h2>
      <p style={muted}>Verify each report, move verified outages through the repair stages and mark them repaired. Nothing is confirmed or closed automatically. Escalations below are notices for staff; they do not change an outage.</p>
      <div style={{ ...grid, alignItems: 'end', marginBottom: '1rem' }}>
        <AreaSelect id="slr-review-area" jurisdictions={config.jurisdictions} value={jurisdictionId} onChange={setJurisdictionId} />
        <label htmlFor="slr-review-state" style={fieldStyle}>
          Queue
          <select id="slr-review-state" value={state} onChange={(e) => setState(e.target.value)} style={inputStyle}>
            <option value="open">Open</option>
            <option value="closed">Recently closed</option>
          </select>
        </label>
        <div><button type="button" className="btn btn-secondary" onClick={() => setTick((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div>
      </div>
      <p role="status" aria-live="polite" className={announcement ? undefined : 'sr-only'}>{announcement}</p>
      {!getToken && <Notice>The review queue needs a full sign-in with a municipal role.</Notice>}
      {data.status === 'loading' && <p role="status">Loading the review queue...</p>}
      {data.status === 'error' && (
        <Notice tone="error">
          {data.httpStatus === 403 ? 'Your account does not have a municipal review role for this area.' : data.error}
          {' '}<button type="button" className="btn btn-secondary" onClick={() => setTick((n) => n + 1)}>Try again</button>
        </Notice>
      )}
      {queue && (
        <>
          <p style={muted}>Signed in as {humanise(queue.role)}, area scope {queue.scope}.</p>
          {queue.notifications.length > 0 && (
            <div className="glass-panel" style={{ ...card, marginBottom: '1rem', borderLeft: '4px solid #f59e0b' }}>
              <h3 style={{ margin: '0 0 0.4rem', fontSize: '1rem' }}>Escalations ({queue.notifications.length})</h3>
              <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {queue.notifications.map((n) => <li key={`${n.id}-${n.to}`}>{BAND_LABELS[n.band] || n.band}: {n.text} (for the {humanise(n.to)})</li>)}
              </ul>
            </div>
          )}
          {queue.clusters.some((c) => c.possibleFeederFault) && (
            <div style={{ ...card, marginBottom: '1rem' }}>
              <h3 style={{ margin: '0 0 0.4rem', fontSize: '1rem' }}>Possible feeder faults</h3>
              <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {queue.clusters.filter((c) => c.possibleFeederFault).map((c) => <li key={c.poleIds.join(',')}>Feeder {c.feeders.join(', ')}: poles {c.poleIds.join(', ')}</li>)}
              </ul>
            </div>
          )}
          {queue.outages.length === 0 ? (
            <p role="status">{state === 'open' ? 'The review queue is empty.' : 'No closed outages yet.'}</p>
          ) : (
            <ul style={listReset} aria-label="Review queue">
              {queue.outages.map((o) => (
                <ReviewItem key={`${o.id}-${o.version}`} outage={o} config={config} poles={jurisdiction.poles} getToken={getToken} onChanged={onChanged} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const loadConfig = (signal) => streetlightRequest('', { signal });

export default function StreetlightOutageReportingWorkspace() {
  const { user, getSessionToken } = useAuth();
  const getToken = typeof getSessionToken === 'function' ? getSessionToken : null;
  const isStaff = Boolean(user) && user.role === 'admin';
  const [view, setView] = useState('report');
  const [configTick, setConfigTick] = useState(0);
  const [tracked, setTrackedState] = useState(loadTrackedReports);
  const config = useApiData(loadConfig, configTick);
  const setTracked = useCallback((list) => setTrackedState(saveTrackedReports(list)), []);
  const onSubmitted = (code, outage) => {
    const seen = outage && outage.timeline ? outage.timeline.length : 0;
    setTracked([{ code, seenEvents: seen }, ...tracked.filter((t) => t.code !== code)]);
  };
  const views = VIEWS.filter((v) => !v.staffOnly || isStaff);
  const cfg = config.data;

  return (
    <main className="section" aria-labelledby="slr-heading">
      <div className="container" style={{ maxWidth: '1100px', margin: '0 auto', padding: '0 1rem' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="slr-heading" style={{ margin: 0, fontSize: '1.6rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Lightbulb size={26} aria-hidden="true" /> Streetlight outage reporting
          </h1>
          <p style={{ margin: '0.5rem 0 0', opacity: 0.88 }}>
            Report a streetlight that is off, flickering or dim, follow its status with a tracking code, and see what is already reported.
            Rules decide the priority from how long an outage has been open and whether it is at a junction, crossing, school, hospital access road or underpass. A municipal reviewer verifies every report.
          </p>
        </header>

        {config.status === 'loading' && <p role="status">Loading the streetlight service...</p>}
        {config.status === 'error' && (
          <Notice tone="error">
            {config.error} <button type="button" className="btn btn-secondary" onClick={() => setConfigTick((n) => n + 1)}>Try again</button>
          </Notice>
        )}
        {cfg && !cfg.storage.available && (
          <Notice tone="error">Report storage is not configured on this server, so reports cannot be saved right now. Reported outages and tracking are unavailable too.</Notice>
        )}
        {cfg && cfg.storage.available && !cfg.storage.persistent && (
          <Notice>Demo storage: reports are kept in server memory and are lost when the server restarts.</Notice>
        )}

        {cfg && (
          <>
            <nav aria-label="Streetlight outage sections" style={{ marginBottom: '1rem' }}>
              <ul style={{ ...row, listStyle: 'none', padding: 0, margin: 0 }}>
                {views.map((v) => (
                  <li key={v.id}>
                    <button type="button" className={view === v.id ? 'btn btn-primary' : 'btn btn-secondary'} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                      {v.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {view === 'report' && <ReportForm config={cfg} user={user} getToken={getToken} onSubmitted={onSubmitted} />}
            {view === 'track' && <TrackPanel tracked={tracked} setTracked={setTracked} />}
            {view === 'outages' && <OutageList config={cfg} />}
            {view === 'review' && isStaff && <ReviewPanel config={cfg} getToken={getToken} />}
          </>
        )}
      </div>
    </main>
  );
}
