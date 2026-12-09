/**
 * src/pages/ComplaintStatusTimelineWorkspace.jsx
 *
 * Complaint status timeline with department handoff history (#2846).
 * A resident looks up a complaint reference and reads what happened, when and
 * which department was responsible. Staff roles (demonstration selector) add
 * steps, correct entries and verify the source. Demo data is synthetic.
 */

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDot, RotateCcw, Search } from 'lucide-react';
import {
  DEMO_REFERENCES,
  STATE_LABELS,
  TimelineError,
  createDemoTimelineStore,
} from '../services/complaintStatusTimelineService.js';

const ROLES = [
  { id: 'citizen', label: 'Resident' },
  { id: 'officer', label: 'Officer' },
  { id: 'moderator', label: 'Moderator' },
  { id: 'admin', label: 'Administrator' },
];
const SMALL = { padding: '0.45rem 1rem', fontSize: '0.95rem', gap: '0.4rem' };
const BOX = { padding: '1.25rem', marginBottom: '1.25rem' };

const fmt = (iso) => {
  try {
    return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
};

function message(e) {
  return e instanceof TimelineError ? e.message : 'Something went wrong. Try again.';
}

export default function ComplaintStatusTimelineWorkspace({ store: injected, initialRef = '', initialRole = 'citizen' } = {}) {
  const [store] = useState(() => injected || createDemoTimelineStore());
  const [ref, setRef] = useState(initialRef);
  const [view, setView] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState(initialRole);
  const [officerDept, setOfficerDept] = useState('dept-water');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [stepStatus, setStepStatus] = useState('');
  const [stepDept, setStepDept] = useState('');
  const [stepNote, setStepNote] = useState('');
  const [stepAt, setStepAt] = useState('');
  const [reason, setReason] = useState('');
  const [corrEvent, setCorrEvent] = useState('');
  const [corrNote, setCorrNote] = useState('');
  const [corrReason, setCorrReason] = useState('');

  const departments = store.departments();
  const actor =
    role === 'citizen'
      ? { id: 'demo-resident', role, complaintRefs: view ? [view.complaintRef] : [] }
      : { id: `demo-${role}`, role, departmentId: officerDept };

  async function lookup(value) {
    const wanted = (value ?? ref).trim().toUpperCase();
    setRef(wanted);
    setLookupError('');
    setActionError('');
    setNotice('');
    setLoading(true);
    // Let the loading state paint; a real source would be asynchronous.
    await new Promise((r) => setTimeout(r, 0));
    try {
      const v = store.getTimeline(wanted);
      setView(v);
      setOfficerDept(v.currentDepartmentId);
    } catch (e) {
      setView(null);
      setLookupError(message(e));
    }
    setLoading(false);
  }

  function run(fn, done) {
    setActionError('');
    setNotice('');
    try {
      fn();
      setView(store.getTimeline(view.complaintRef));
      setNotice(done);
    } catch (e) {
      setActionError(message(e));
    }
  }

  const submitStep = (e) => {
    e.preventDefault();
    run(
      () =>
        store.recordEvent(actor, view.complaintRef, {
          status: stepStatus || view.nextStates[0],
          departmentId: stepDept || undefined,
          note: stepNote,
          at: stepAt ? new Date(stepAt).toISOString() : new Date().toISOString(),
        }),
      'Step recorded.'
    );
    setStepNote('');
  };

  const submitReopen = (e) => {
    e.preventDefault();
    run(() => store.requestReopen(actor, view.complaintRef, { reason }), 'Your reopen request was recorded.');
    setReason('');
  };

  const submitCorrection = (e) => {
    e.preventDefault();
    run(
      () => store.correctEvent(actor, view.complaintRef, corrEvent || view.steps[view.steps.length - 1].eventId, { note: corrNote }, corrReason),
      'Entry corrected. The earlier version is kept in the change history.'
    );
    setCorrReason('');
  };

  const effectiveStatus = stepStatus || (view && view.nextStates[0]) || '';

  return (
    <section className="section" aria-labelledby="cst-heading">
      <div className="container" style={{ maxWidth: '980px', margin: '0 auto' }}>
        <header className="glass-panel" style={{ ...BOX, marginBottom: '1rem' }}>
          <h1 id="cst-heading" style={{ margin: 0, fontSize: '1.55rem' }}>Complaint status timeline</h1>
          <p style={{ margin: '0.4rem 0 0' }}>
            Enter your complaint reference to see where it is, who is responsible, and every handoff between departments. The examples below are synthetic.
          </p>
        </header>

        <section className="glass-panel" aria-labelledby="cst-find" style={BOX}>
          <h2 id="cst-find" style={{ marginTop: 0, fontSize: '1.15rem' }}>Find a complaint</h2>
          <form onSubmit={(e) => { e.preventDefault(); lookup(); }} style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <label htmlFor="cst-ref" style={{ display: 'block', fontWeight: 600 }}>Complaint reference</label>
              <input id="cst-ref" value={ref} onChange={(e) => setRef(e.target.value)} autoComplete="off" aria-describedby="cst-ref-help" style={{ padding: '0.5rem', minWidth: '14rem', maxWidth: '100%' }} />
            </div>
            <button type="submit" className="btn btn-primary" style={SMALL} disabled={loading}>
              <Search size={14} aria-hidden="true" /> {loading ? 'Looking up...' : 'Show timeline'}
            </button>
          </form>
          <p id="cst-ref-help" style={{ fontSize: '0.9rem', marginBottom: 0 }}>
            Try{' '}
            {DEMO_REFERENCES.map((d, i) => (
              <span key={d}>
                {i > 0 && ', '}
                <button type="button" className="btn btn-secondary" style={{ ...SMALL, padding: '0.15rem 0.6rem' }} onClick={() => lookup(d)}>{d}</button>
              </span>
            ))}
          </p>
          {lookupError && (
            <div role="alert" style={{ borderLeft: '4px solid #ef4444', padding: '0.5rem 0.75rem', marginTop: '0.75rem' }}>
              <div>{lookupError}</div>
              <button type="button" className="btn btn-secondary" style={{ ...SMALL, marginTop: '0.4rem' }} onClick={() => lookup()}>
                <RotateCcw size={14} aria-hidden="true" /> Try again
              </button>
            </div>
          )}
        </section>

        <div role="status" aria-live="polite" style={{ minHeight: '1.4rem', marginBottom: '0.5rem' }}>
          {loading && 'Loading the timeline...'}
          {notice && (
            <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
              <CheckCircle2 size={16} aria-hidden="true" /> {notice}
            </span>
          )}
        </div>

        {!view && !lookupError && !loading && (
          <section className="glass-panel" style={BOX}>
            <p style={{ margin: 0 }}>No complaint is shown yet. Enter a reference above to see its timeline.</p>
          </section>
        )}

        {view && (
          <>
            <section className="glass-panel" aria-labelledby="cst-now" style={BOX}>
              <h2 id="cst-now" style={{ marginTop: 0, fontSize: '1.15rem' }}>
                {view.complaintRef}: {view.currentStatusLabel}
              </h2>
              <p style={{ margin: '0 0 0.4rem' }}>
                With <strong>{view.currentDepartmentName}</strong>. Open for {view.openDays} days.
              </p>
              {view.noRecentUpdate && (
                <p role="note" style={{ display: 'flex', gap: '0.4rem', margin: '0 0 0.4rem' }}>
                  <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.2rem' }} />
                  No update has been recorded for {view.idleDays} days. You can ask the department for a status update using this reference.
                </p>
              )}
              <p style={{ fontSize: '0.9rem', margin: 0 }}>{view.advisory}</p>
            </section>

            <section className="glass-panel" aria-labelledby="cst-steps" style={BOX}>
              <h2 id="cst-steps" style={{ marginTop: 0, fontSize: '1.15rem' }}>Timeline</h2>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {view.steps.map((s) => (
                  <li key={s.eventId} style={{ display: 'flex', gap: '0.75rem', paddingBottom: '1rem' }}>
                    <CircleDot size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.2rem' }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>Step {s.seq}: {s.label}</div>
                      <div>{s.description}</div>
                      <div style={{ fontSize: '0.9rem' }}>
                        <time dateTime={s.at}>{fmt(s.at)}</time>. Responsible: {s.departmentName}.
                      </div>
                      {s.note && <div style={{ fontSize: '0.9rem', overflowWrap: 'anywhere' }}>{s.byResident ? 'Your reason' : 'Note'}: {s.note}</div>}
                      {s.corrected && <div style={{ fontSize: '0.85rem' }}>This entry was corrected. See the change history.</div>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="glass-panel" aria-labelledby="cst-hand" style={BOX}>
              <h2 id="cst-hand" style={{ marginTop: 0, fontSize: '1.15rem' }}>Department handoff history</h2>
              {view.handoffs.length === 0 ? (
                <p style={{ margin: 0 }}>This complaint has not been referred to another department.</p>
              ) : (
                <ul aria-label="Referrals between departments" data-testid="handoffs" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {view.handoffs.map((h) => (
                    <li key={h.at} style={{ marginBottom: '0.75rem' }}>
                      <div style={{ fontWeight: 700 }}>{h.fromDepartmentName} to {h.toDepartmentName}</div>
                      <div style={{ fontSize: '0.92rem' }}>
                        <time dateTime={h.at}>{fmt(h.at)}</time>. It had been with the first department for {h.daysInPreviousDepartment} days.
                      </div>
                      <div style={{ fontSize: '0.92rem', overflowWrap: 'anywhere' }}>Reason: {h.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="glass-panel" aria-labelledby="cst-src" style={BOX}>
              <h2 id="cst-src" style={{ marginTop: 0, fontSize: '1.15rem' }}>Source and change history</h2>
              <p style={{ margin: '0 0 0.4rem', overflowWrap: 'anywhere' }}>
                Official source: <a href={view.source.officialSource} rel="noopener noreferrer" target="_blank">{view.source.officialSource}</a>. Last verified {fmt(view.source.lastVerifiedAt)} ({view.source.verificationAgeDays} days ago).
                {view.source.verificationStale && ' This is older than 30 days, so the record may be out of date.'}
              </p>
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {view.changeHistory.map((c) => (
                  <li key={c.changeId}>{fmt(c.at)}, {c.actorRole}: {c.reason}</li>
                ))}
              </ul>
            </section>

            <section className="glass-panel" aria-labelledby="cst-act" style={BOX}>
              <h2 id="cst-act" style={{ marginTop: 0, fontSize: '1.15rem' }}>Update this complaint</h2>
              <label htmlFor="cst-role" style={{ display: 'block', fontWeight: 600 }}>Acting as (demo role)</label>
              <select id="cst-role" value={role} onChange={(e) => { setRole(e.target.value); setActionError(''); }} style={{ padding: '0.45rem', marginBottom: '0.5rem' }}>
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
              {role !== 'citizen' && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <label htmlFor="cst-dept" style={{ display: 'block', fontWeight: 600 }}>Your department (officers)</label>
                  <select id="cst-dept" value={officerDept} onChange={(e) => setOfficerDept(e.target.value)} style={{ padding: '0.45rem' }}>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )}
              {actionError && <div role="alert" style={{ borderLeft: '4px solid #ef4444', padding: '0.5rem 0.75rem', marginBottom: '0.75rem' }}>{actionError}</div>}

              {role === 'citizen' && (
                <form onSubmit={submitReopen} aria-label="Reopen complaint">
                  {view.reopen.allowed ? (
                    <>
                      <label htmlFor="cst-reason" style={{ display: 'block', fontWeight: 600 }}>Why should this be reopened?</label>
                      <input id="cst-reason" value={reason} onChange={(e) => setReason(e.target.value)} style={{ padding: '0.5rem', width: '100%', maxWidth: '30rem' }} />
                      <p style={{ fontSize: '0.9rem' }}>You can reopen until {fmt(view.reopen.until)}. Do not write phone numbers or ID numbers.</p>
                      <button type="submit" className="btn btn-primary" style={SMALL}>Request reopen</button>
                    </>
                  ) : (
                    <p style={{ margin: 0 }}>{view.currentStatus === 'resolved' ? 'The window to reopen this complaint has passed. File a new complaint and mention this reference.' : 'A complaint can be reopened only after it is resolved.'}</p>
                  )}
                </form>
              )}

              {(role === 'officer' || role === 'admin') && (
                <form onSubmit={submitStep} aria-label="Add a step" style={{ display: 'grid', gap: '0.6rem' }}>
                  {view.nextStates.length === 0 ? (
                    <p style={{ margin: 0 }}>No further step can be added while the complaint is resolved. The resident can ask to reopen it.</p>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="cst-status" style={{ display: 'block', fontWeight: 600 }}>Next step</label>
                        <select id="cst-status" value={effectiveStatus} onChange={(e) => setStepStatus(e.target.value)} style={{ padding: '0.45rem' }}>
                          {view.nextStates.map((s) => <option key={s} value={s}>{STATE_LABELS[s]}</option>)}
                        </select>
                      </div>
                      {effectiveStatus === 'referred' && (
                        <div>
                          <label htmlFor="cst-to" style={{ display: 'block', fontWeight: 600 }}>Refer to</label>
                          <select id="cst-to" value={stepDept} onChange={(e) => setStepDept(e.target.value)} style={{ padding: '0.45rem' }}>
                            <option value="">Choose a department</option>
                            {departments.filter((d) => d.id !== view.currentDepartmentId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                          </select>
                        </div>
                      )}
                      <div>
                        <label htmlFor="cst-at" style={{ display: 'block', fontWeight: 600 }}>Time (leave empty for now)</label>
                        <input id="cst-at" type="datetime-local" value={stepAt} onChange={(e) => setStepAt(e.target.value)} style={{ padding: '0.45rem' }} />
                      </div>
                      <div>
                        <label htmlFor="cst-note" style={{ display: 'block', fontWeight: 600 }}>Note shown to the resident{effectiveStatus === 'referred' ? ' (reason, required)' : ' (optional)'}</label>
                        <input id="cst-note" value={stepNote} onChange={(e) => setStepNote(e.target.value)} maxLength={280} style={{ padding: '0.5rem', width: '100%', maxWidth: '30rem' }} />
                      </div>
                      <div><button type="submit" className="btn btn-primary" style={SMALL}>Record step</button></div>
                    </>
                  )}
                </form>
              )}

              {(role === 'moderator' || role === 'admin') && (
                <form onSubmit={submitCorrection} aria-label="Correct an entry" style={{ display: 'grid', gap: '0.6rem', marginTop: '1rem' }}>
                  <h3 style={{ fontSize: '1rem', margin: 0 }}>Correct an entry</h3>
                  <div>
                    <label htmlFor="cst-ce" style={{ display: 'block', fontWeight: 600 }}>Entry</label>
                    <select id="cst-ce" value={corrEvent || view.steps[view.steps.length - 1].eventId} onChange={(e) => setCorrEvent(e.target.value)} style={{ padding: '0.45rem', maxWidth: '100%' }}>
                      {view.steps.map((s) => <option key={s.eventId} value={s.eventId}>Step {s.seq}: {s.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cst-cn" style={{ display: 'block', fontWeight: 600 }}>Corrected note</label>
                    <input id="cst-cn" value={corrNote} onChange={(e) => setCorrNote(e.target.value)} maxLength={280} style={{ padding: '0.5rem', width: '100%', maxWidth: '30rem' }} />
                  </div>
                  <div>
                    <label htmlFor="cst-cr" style={{ display: 'block', fontWeight: 600 }}>Reason for the correction</label>
                    <input id="cst-cr" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} style={{ padding: '0.5rem', width: '100%', maxWidth: '30rem' }} />
                  </div>
                  <div><button type="submit" className="btn btn-secondary" style={SMALL}>Save correction</button></div>
                </form>
              )}
              {role === 'moderator' && (
                <p style={{ fontSize: '0.9rem' }}>Moderators can correct entries but cannot add steps.</p>
              )}
            </section>
          </>
        )}
        <p style={{ fontSize: '0.85rem' }}>Roles on this page are a demonstration, not real sign-in. Complaints and departments are synthetic.</p>
      </div>
    </section>
  );
}
