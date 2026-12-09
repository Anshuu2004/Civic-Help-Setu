/**
 * src/pages/ToiletInspectionWorkspace.jsx
 *
 * Public toilet inspection and maintenance workspace (#2746).
 *
 * Staff record a structured checklist (water, broken fixtures, cleanliness,
 * accessibility, lighting) with manually chosen condition values. A supervisor
 * confirms or corrects it; only then does the existing rule-based score create
 * maintenance tickets. Maintenance staff move tickets to in progress and done.
 * Everyone sees their in-app notifications.
 *
 * Live mode (staff sign-in configured): data and roles come from
 * /api/toilet-inspections. Demo mode (no sign-in configured): the same workflow
 * runs in this tab on SYNTHETIC facilities with a role selector; nothing is sent.
 *
 * No photos, no image analysis, no model: scores come from computeScore() in
 * src/services/toiletInspectionService.js.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, ClipboardCheck, History, ShieldCheck, Wrench, WifiOff } from 'lucide-react';
import { useOptionalAuth } from '../context/AuthContext';
import { LanguageContext } from '../context/LanguageContext';
import { DEFAULT_SCORING, computeScore, createOfflineQueue } from '../services/toiletInspectionService';
import { CHECKLIST_SCHEMA_VERSION, checklistConfig, planTickets, workflowMessages } from '../services/toiletInspectionWorkflow';
import { createDemoInspectionClient, createHttpInspectionClient } from '../services/toiletInspectionClient';

// Registered in privacyConsentService.js, so "Clear my data" deletes unsent drafts.
export const OFFLINE_QUEUE_KEY = 'civic_toilet_inspection_queue_v1';
const ROLE_LABELS = { inspector: 'Inspector', supervisor: 'Supervisor', maintenance: 'Maintenance staff', auditor: 'Auditor' };
const GRADE_LABELS = { good: 'Good', fair: 'Fair', poor: 'Poor', critical_attention: 'Needs urgent attention', incomplete: 'Incomplete' };
const STATUS_LABELS = { submitted: 'Waiting for review', confirmed: 'Confirmed', rejected: 'Rejected', open: 'Open', in_progress: 'In progress', done: 'Done' };
const LETTERS = 'abcdefghjkmnpqrstuvwxyz';

const panel = { padding: '1.1rem', marginBottom: '1rem' };
const heading2 = { marginTop: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '0.45rem' };
const touch = { minHeight: '44px' };
const fieldInput = { width: '100%', padding: '0.55rem', minHeight: '44px', boxSizing: 'border-box' };
const tableWrap = { overflowX: 'auto' };
// Tables keep a readable width and scroll inside their focusable region on small screens.
const table = { width: '100%', minWidth: '640px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.95rem' };
const cell = { padding: '0.45rem 0.5rem', borderBottom: '1px solid rgba(127,127,127,0.25)', verticalAlign: 'top' };

const EMPTY_VIEW = { status: 'loading', errorCode: '', me: null, config: null, facilities: [], inspections: [], queue: [], tickets: [], notifications: [], audit: null };

/** ISO time as "YYYY-MM-DD HH:MM UTC": deterministic, no locale surprises. */
const when = (iso) => (typeof iso === 'string' && iso.length >= 16 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '');

function newInspectionId() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  return `insp-${Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('')}`;
}

function loadQueue() {
  const queue = createOfflineQueue();
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(OFFLINE_QUEUE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      for (const draft of list.slice(0, 50)) {
        try { queue.enqueue(draft); } catch { /* malformed entry: skip */ }
      }
    }
  } catch { /* storage unavailable: start empty */ }
  return queue;
}

function saveQueue(queue) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.pending()));
  } catch { /* storage full or blocked: the queue still lives in memory */ }
}

function itemLabel(config, itemId) {
  return config?.checklist?.items.find((i) => i.itemId === itemId)?.label || itemId;
}

function stateLabel(config, itemId, state) {
  const item = config?.checklist?.items.find((i) => i.itemId === itemId);
  return item?.states.find((s) => s.state === state)?.label || state;
}

function facilityLabel(facilities, id) {
  return facilities.find((f) => f.id === id)?.label || id;
}

async function loadSnapshot(client) {
  const [config, me] = await Promise.all([client.config(), client.whoami()]);
  const cfg = config && config.ok && config.checklist ? { checklist: config.checklist, scoring: config.scoring } : { checklist: checklistConfig(DEFAULT_SCORING), scoring: DEFAULT_SCORING };
  if (!me.ok) return { ...EMPTY_VIEW, status: 'error', errorCode: me.code, config: cfg };
  const perms = new Set(me.actor.permissions);
  const viewAll = perms.has('view_all');
  const results = await Promise.all([
    client.facilities(),
    viewAll || perms.has('view_own') ? client.inspections({ limit: 50 }) : null,
    perms.has('confirm') ? client.inspections({ status: 'submitted', limit: 50 }) : null,
    viewAll || perms.has('view_tickets') ? client.tickets({ limit: 100 }) : null,
    client.notifications(),
    perms.has('view_audit') ? client.auditLog() : null,
  ]);
  const failed = results.find((r) => r && !r.ok);
  if (failed) return { ...EMPTY_VIEW, status: 'error', errorCode: failed.code, me, config: cfg };
  const [facilities, inspections, queue, tickets, notifications, audit] = results;
  return {
    status: 'ready',
    errorCode: '',
    me,
    config: cfg,
    facilities: facilities.facilities,
    inspections: inspections ? inspections.items : [],
    queue: queue ? queue.items : [],
    tickets: tickets ? tickets.items : [],
    notifications: notifications.items,
    audit,
  };
}

function Notice({ tone = 'info', children, live = false }) {
  const colors = { info: '#3b82f6', ok: '#10b981', warn: '#f59e0b', error: '#ef4444' };
  const Icon = tone === 'error' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : tone === 'warn' ? WifiOff : ShieldCheck;
  return (
    <div
      role={tone === 'error' ? 'alert' : live ? 'status' : undefined}
      aria-live={tone !== 'error' && live ? 'polite' : undefined}
      className="glass-panel"
      style={{ padding: '0.8rem 1rem', marginBottom: '0.9rem', borderLeft: `4px solid ${colors[tone]}`, display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}
    >
      <Icon size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
      <div>{children}</div>
    </div>
  );
}

function ScoreLine({ score }) {
  if (!score) return null;
  if (!score.complete) return <span>{GRADE_LABELS.incomplete}</span>;
  return (
    <span>
      {score.score} of 100, <strong>{GRADE_LABELS[score.grade] || score.grade}</strong>
    </span>
  );
}

function ChecklistFields({ idPrefix, config, states, onChoose, reported = null }) {
  return config.checklist.items.map((item) => {
    const hintId = `${idPrefix}-${item.itemId}-hint`;
    const changed = reported && states[item.itemId] && reported[item.itemId] !== states[item.itemId];
    return (
      <fieldset key={item.itemId} style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: '8px', padding: '0.6rem 0.8rem', margin: 0 }}>
        <legend style={{ fontWeight: 600, padding: '0 0.3rem' }}>
          {item.label}
          {changed ? ' (corrected)' : ''}
        </legend>
        <p id={hintId} style={{ margin: '0 0 0.4rem', fontSize: '0.88rem', opacity: 0.85 }}>
          {item.hint}
          {reported ? ` Reported: ${stateLabel(config, item.itemId, reported[item.itemId])}.` : ''}
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.35rem' }}>
          {item.states.map((s) => (
            <label key={s.state} style={{ ...touch, display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="radio"
                name={`${idPrefix}-${item.itemId}`}
                value={s.state}
                checked={states[item.itemId] === s.state}
                onChange={() => onChoose(item.itemId, s.state)}
                aria-describedby={hintId}
                style={{ width: '1.15rem', height: '1.15rem' }}
              />
              <span>
                {s.label}
                {s.createsTicket ? <small> (ticket if confirmed)</small> : null}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  });
}

function InspectionForm({ config, facilities, onSubmit, t }) {
  const [facilityId, setFacilityId] = useState('');
  const [states, setStates] = useState({});
  const [note, setNote] = useState('');
  const [startedAt, setStartedAt] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const preview = computeScore(states, config.scoring);
  const tickets = preview.complete ? planTickets(states, config.scoring) : [];

  const choose = (itemId, state) => {
    if (!startedAt) setStartedAt(new Date().toISOString());
    setStates((prev) => ({ ...prev, [itemId]: state }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const missing = config.checklist.items.filter((i) => !states[i.itemId]).map((i) => i.label);
    if (!facilityId) {
      setMessage({ tone: 'error', text: 'Choose the facility you inspected.' });
      return;
    }
    if (missing.length) {
      setMessage({ tone: 'error', text: `${t('error.incomplete_states')} Missing: ${missing.join(', ')}.` });
      return;
    }
    setBusy(true);
    const body = {
      schemaVersion: CHECKLIST_SCHEMA_VERSION,
      inspectionId: newInspectionId(),
      facilityId,
      startedAt: startedAt || new Date().toISOString(),
      states,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const result = await onSubmit(body);
    setBusy(false);
    if (result.ok) {
      setMessage(result.queued
        ? { tone: 'warn', text: t('notice.offline_saved') }
        : { tone: 'ok', text: `Inspection sent for review (reference ${result.inspection.inspectionId}). ${t('notice.tickets')}` });
      setStates({});
      setNote('');
      setStartedAt('');
    } else {
      const detail = result.errors && result.errors.length ? ` ${result.errors.join('; ')}` : '';
      setMessage({ tone: 'error', text: `${t(`error.${result.code}`) || t('error.request_failed')}${detail}` });
    }
  };

  return (
    <section className="glass-panel" aria-labelledby="ti-new-heading" style={panel}>
      <h2 id="ti-new-heading" style={heading2}><ClipboardCheck size={18} aria-hidden="true" /> New inspection</h2>
      <form onSubmit={submit} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
        <div>
          <label htmlFor="ti-facility" style={{ display: 'block', fontWeight: 600 }}>Facility</label>
          <select id="ti-facility" value={facilityId} onChange={(e) => setFacilityId(e.target.value)} style={fieldInput} required>
            <option value="">Choose a facility</option>
            {facilities.map((f) => <option key={f.id} value={f.id}>{f.label} ({f.id})</option>)}
          </select>
        </div>
        <ChecklistFields idPrefix="ti-new" config={config} states={states} onChoose={choose} />
        <div>
          <label htmlFor="ti-note" style={{ display: 'block', fontWeight: 600 }}>Note (optional)</label>
          <textarea id="ti-note" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} aria-describedby="ti-note-hint" style={{ ...fieldInput, minHeight: '4.5rem' }} />
          <p id="ti-note-hint" style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', opacity: 0.85 }}>
            Describe the facility only. No names, phone numbers or details about people. Up to 500 characters.
          </p>
        </div>
        <div aria-live="polite" style={{ fontSize: '0.95rem' }}>
          Provisional score: <ScoreLine score={preview} />.
          {preview.complete ? ` If confirmed as reported: ${tickets.length} maintenance ticket(s).` : ''}
          {' '}A supervisor must confirm before anything happens.
        </div>
        {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
        <div>
          <button type="submit" className="btn btn-primary" style={touch} disabled={busy} aria-disabled={busy}>
            {busy ? 'Sending...' : 'Send for review'}
          </button>
        </div>
      </form>
    </section>
  );
}

function InspectionTable({ title, id, items, facilities, config, emptyText }) {
  return (
    <section className="glass-panel" aria-labelledby={id} style={panel}>
      <h2 id={id} style={heading2}><History size={18} aria-hidden="true" /> {title} ({items.length})</h2>
      {items.length === 0 ? <p>{emptyText}</p> : (
        <div role="region" aria-labelledby={id} tabIndex={0} style={tableWrap}>
          <table style={table}>
            <caption style={{ textAlign: 'left', marginBottom: '0.4rem', opacity: 0.85 }}>Newest first. Scores before review are provisional.</caption>
            <thead>
              <tr>
                <th scope="col" style={cell}>Reference</th>
                <th scope="col" style={cell}>Facility</th>
                <th scope="col" style={cell}>Sent</th>
                <th scope="col" style={cell}>Status</th>
                <th scope="col" style={cell}>Score</th>
                <th scope="col" style={cell}>Conditions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => {
                const states = r.review && r.review.finalStates ? r.review.finalStates : r.reported.states;
                return (
                  <tr key={r.inspectionId}>
                    <th scope="row" style={cell}>{r.inspectionId}</th>
                    <td style={cell}>{facilityLabel(facilities, r.facilityId)}</td>
                    <td style={cell}>{when(r.submittedAt)}</td>
                    <td style={cell}>
                      {STATUS_LABELS[r.status] || r.status}
                      {r.review && r.review.corrections && r.review.corrections.length ? ` (${r.review.corrections.length} corrected)` : ''}
                    </td>
                    <td style={cell}>
                      <ScoreLine score={r.review && r.review.score ? r.review.score : r.reported.score} />
                      {r.status === 'submitted' ? ' (provisional)' : ''}
                    </td>
                    <td style={cell}>
                      <ul style={{ margin: 0, paddingLeft: '1rem' }}>
                        {Object.keys(states).map((itemId) => <li key={itemId}>{itemLabel(config, itemId)}: {stateLabel(config, itemId, states[itemId])}</li>)}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReviewPanel({ config, queue, facilities, onReview, t }) {
  const [selectedId, setSelectedId] = useState('');
  const [finalStates, setFinalStates] = useState({});
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const selected = queue.find((r) => r.inspectionId === selectedId) || null;
  const preview = selected ? computeScore(finalStates, config.scoring) : null;
  const tickets = preview && preview.complete ? planTickets(finalStates, config.scoring) : [];
  const corrections = selected ? Object.keys(finalStates).filter((id) => finalStates[id] !== selected.reported.states[id]) : [];

  const open = (record) => {
    setSelectedId(record.inspectionId);
    setFinalStates({ ...record.reported.states });
    setNote('');
    setMessage(null);
  };

  const decide = async (decision) => {
    if (!selected || busy) return;
    setBusy(true);
    const result = await onReview(selected.inspectionId, decision === 'confirm' ? { decision, finalStates, note } : { decision, note });
    setBusy(false);
    if (result.ok) {
      setMessage({ tone: 'ok', text: decision === 'confirm'
        ? `Inspection ${selected.inspectionId} confirmed. ${result.tickets.length} maintenance ticket(s) created.`
        : `Inspection ${selected.inspectionId} rejected. No tickets were created.` });
      setSelectedId('');
    } else {
      setMessage({ tone: 'error', text: t(`error.${result.code}`) || t('error.request_failed') });
    }
  };

  return (
    <section className="glass-panel" aria-labelledby="ti-review-heading" style={panel}>
      <h2 id="ti-review-heading" style={heading2}><CheckCircle2 size={18} aria-hidden="true" /> Review queue ({queue.length})</h2>
      <p style={{ marginTop: 0 }}>{t('notice.tickets')} You cannot review an inspection you sent yourself.</p>
      {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
      {queue.length === 0 ? <p>No inspections are waiting for review.</p> : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 0.75rem', display: 'grid', gap: '0.4rem' }}>
          {queue.map((r) => (
            <li key={r.inspectionId} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>
                <strong>{facilityLabel(facilities, r.facilityId)}</strong>, sent {when(r.submittedAt)}, provisional <ScoreLine score={r.reported.score} />
              </span>
              <button type="button" className="btn btn-secondary" style={touch} onClick={() => open(r)} aria-pressed={selectedId === r.inspectionId}>
                Review {r.inspectionId}
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected ? (
        <form onSubmit={(e) => { e.preventDefault(); decide('confirm'); }} aria-label={`Review of inspection ${selected.inspectionId}`} style={{ display: 'grid', gap: '0.75rem' }}>
          <p style={{ margin: 0 }}>
            Check each condition. Change any that are wrong; every change is recorded as a correction.
            {selected.reported.note ? ` Inspector note: "${selected.reported.note}"` : ''}
          </p>
          <ChecklistFields
            idPrefix="ti-review"
            config={config}
            states={finalStates}
            reported={selected.reported.states}
            onChoose={(itemId, state) => setFinalStates((prev) => ({ ...prev, [itemId]: state }))}
          />
          <div>
            <label htmlFor="ti-review-note" style={{ display: 'block', fontWeight: 600 }}>
              Reason {corrections.length ? '(required for corrections)' : '(required to reject)'}
            </label>
            <textarea id="ti-review-note" value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} style={{ ...fieldInput, minHeight: '3.5rem' }} />
          </div>
          <div aria-live="polite">
            Confirmed score: <ScoreLine score={preview} />. Corrections: {corrections.length}.
            {' '}Tickets on confirm: {tickets.length ? tickets.map((tk) => `${itemLabel(config, tk.itemId)} (${tk.priority})`).join(', ') : 'none'}.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" style={touch} disabled={busy}>Confirm inspection</button>
            <button type="button" className="btn btn-secondary" style={touch} disabled={busy} onClick={() => decide('reject')}>Reject inspection</button>
            <button type="button" className="btn btn-secondary" style={touch} onClick={() => setSelectedId('')}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function FacilityConditions({ facilities, config, onHistory, history, t }) {
  return (
    <section className="glass-panel" aria-labelledby="ti-conditions-heading" style={panel}>
      <h2 id="ti-conditions-heading" style={heading2}><ShieldCheck size={18} aria-hidden="true" /> Facility conditions</h2>
      <p style={{ marginTop: 0 }}>Latest confirmed inspection per facility. Scores support maintenance planning only.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
        {facilities.map((f) => {
          const s = f.summary;
          return (
            <article key={f.id} aria-labelledby={`ti-fac-${f.id}`} style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: '8px', padding: '0.75rem' }}>
              <h3 id={`ti-fac-${f.id}`} style={{ margin: '0 0 0.35rem', fontSize: '1rem' }}>{f.label}</h3>
              {s && s.latest ? (
                <>
                  <p style={{ margin: '0 0 0.35rem' }}>
                    Score <ScoreLine score={{ complete: true, score: s.latest.score, grade: s.latest.grade }} />, confirmed {when(s.latest.confirmedAt)}
                  </p>
                  <ul style={{ margin: '0 0 0.35rem', paddingLeft: '1rem' }}>
                    {Object.keys(s.latest.states).map((itemId) => <li key={itemId}>{itemLabel(config, itemId)}: {stateLabel(config, itemId, s.latest.states[itemId])}</li>)}
                  </ul>
                </>
              ) : <p style={{ margin: '0 0 0.35rem' }}>No confirmed inspection yet.</p>}
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem' }}>
                Waiting for review: {s ? s.pendingReview : 0}. Open tickets: {s ? s.openTickets : 0}.
              </p>
              <button type="button" className="btn btn-secondary" style={touch} onClick={() => onHistory(f.id)}>Show history for {f.id}</button>
            </article>
          );
        })}
      </div>
      {history ? (
        <div style={{ marginTop: '0.9rem' }}>
          {history.error ? <Notice tone="error">{t(`error.${history.error}`) || t('error.request_failed')}</Notice> : (
            <div role="region" aria-label={`Score history for ${history.facilityId}`} tabIndex={0} style={tableWrap}>
              <table style={table}>
                <caption style={{ textAlign: 'left', marginBottom: '0.4rem' }}>Score history for {facilityLabel(facilities, history.facilityId)}, oldest first</caption>
                <thead><tr><th scope="col" style={cell}>Inspection</th><th scope="col" style={cell}>Confirmed</th><th scope="col" style={cell}>Score</th><th scope="col" style={cell}>Rules version</th></tr></thead>
                <tbody>
                  {history.items.length === 0 ? <tr><td colSpan={4} style={cell}>No confirmed inspections yet.</td></tr> : history.items.map((h) => (
                    <tr key={h.inspectionId}>
                      <th scope="row" style={cell}>{h.inspectionId}</th>
                      <td style={cell}>{when(h.at)}</td>
                      <td style={cell}><ScoreLine score={{ complete: true, score: h.score, grade: h.grade }} /></td>
                      <td style={cell}>{h.configVersion}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

function TicketPanel({ tickets, facilities, config, canUpdate, onUpdate, t }) {
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState('in_progress');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const selected = tickets.find((tk) => tk.ticketId === selectedId) || null;
  const active = tickets.filter((tk) => tk.status !== 'done').length;

  const pick = (ticket) => {
    setSelectedId(ticket.ticketId);
    setStatus(ticket.status === 'open' ? 'in_progress' : 'done');
    setNote('');
    setMessage(null);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    const result = await onUpdate(selected.ticketId, { status, ...(note.trim() ? { note: note.trim() } : {}) });
    setBusy(false);
    if (result.ok) {
      setMessage({ tone: 'ok', text: `Ticket ${selected.ticketId} is now ${STATUS_LABELS[result.ticket.status]}.` });
      setSelectedId('');
    } else {
      setMessage({ tone: 'error', text: t(`error.${result.code}`) || t('error.request_failed') });
    }
  };

  return (
    <section className="glass-panel" aria-labelledby="ti-tickets-heading" style={panel}>
      <h2 id="ti-tickets-heading" style={heading2}><Wrench size={18} aria-hidden="true" /> Maintenance tickets ({active} not done)</h2>
      {message ? <Notice tone={message.tone} live>{message.text}</Notice> : null}
      {tickets.length === 0 ? <p>No maintenance tickets. Tickets appear after a supervisor confirms an inspection with a poor condition.</p> : (
        <div role="region" aria-labelledby="ti-tickets-heading" tabIndex={0} style={tableWrap}>
          <table style={table}>
            <caption style={{ textAlign: 'left', marginBottom: '0.4rem', opacity: 0.85 }}>Newest first. Urgent means a critical condition such as no water.</caption>
            <thead>
              <tr>
                <th scope="col" style={cell}>Ticket</th>
                <th scope="col" style={cell}>Facility</th>
                <th scope="col" style={cell}>Problem</th>
                <th scope="col" style={cell}>Priority</th>
                <th scope="col" style={cell}>Status</th>
                <th scope="col" style={cell}>Last change</th>
                {canUpdate ? <th scope="col" style={cell}>Action</th> : null}
              </tr>
            </thead>
            <tbody>
              {tickets.map((tk) => (
                <tr key={tk.ticketId}>
                  <th scope="row" style={cell}>{tk.ticketId}</th>
                  <td style={cell}>{facilityLabel(facilities, tk.facilityId)}</td>
                  <td style={cell}>{itemLabel(config, tk.itemId)}: {stateLabel(config, tk.itemId, tk.state)}</td>
                  <td style={cell}>{tk.priority === 'urgent' ? <strong>Urgent</strong> : 'Normal'}</td>
                  <td style={cell}>{STATUS_LABELS[tk.status] || tk.status}</td>
                  <td style={cell}>
                    {when(tk.updatedAt)}
                    {tk.history && tk.history.length > 1 && tk.history[tk.history.length - 1].note ? ` - ${tk.history[tk.history.length - 1].note}` : ''}
                  </td>
                  {canUpdate ? (
                    <td style={cell}>
                      {tk.status === 'done' ? 'Closed' : (
                        <button type="button" className="btn btn-secondary" style={touch} onClick={() => pick(tk)} aria-pressed={selectedId === tk.ticketId}>Update {tk.ticketId}</button>
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canUpdate && selected ? (
        <form onSubmit={save} aria-label={`Update ticket ${selected.ticketId}`} style={{ display: 'grid', gap: '0.6rem', marginTop: '0.75rem' }}>
          <div>
            <label htmlFor="ti-ticket-status" style={{ display: 'block', fontWeight: 600 }}>New status for {selected.ticketId}</label>
            <select id="ti-ticket-status" value={status} onChange={(e) => setStatus(e.target.value)} style={fieldInput}>
              {selected.status === 'open' ? <option value="in_progress">In progress</option> : null}
              <option value="done">Done</option>
            </select>
          </div>
          <div>
            <label htmlFor="ti-ticket-note" style={{ display: 'block', fontWeight: 600 }}>Work note (optional, no personal details)</label>
            <input id="ti-ticket-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} style={fieldInput} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" style={touch} disabled={busy}>Save status</button>
            <button type="button" className="btn btn-secondary" style={touch} onClick={() => setSelectedId('')}>Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function NotificationList({ items, config, t }) {
  return (
    <section className="glass-panel" aria-labelledby="ti-notify-heading" style={panel}>
      <h2 id="ti-notify-heading" style={heading2}><Bell size={18} aria-hidden="true" /> Notifications ({items.length})</h2>
      {items.length === 0 ? <p style={{ margin: 0 }}>No notifications.</p> : (
        <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.3rem' }}>
          {items.slice(0, 10).map((n) => (
            <li key={n.id}>
              <span>
                {t(`notify.${n.type}`, {
                  subjectId: n.subjectId,
                  facilityId: n.facilityId,
                  ...n.params,
                  ...(n.params && n.params.itemId ? { itemId: itemLabel(config, n.params.itemId) } : {}),
                  ...(n.params && n.params.state ? { state: stateLabel(config, n.params.itemId, n.params.state) } : {}),
                  ...(n.params && n.params.status ? { status: STATUS_LABELS[n.params.status] || n.params.status } : {}),
                })}
              </span>
              {' '}<small>({when(n.createdAt)})</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AuditPanel({ audit }) {
  return (
    <section className="glass-panel" aria-labelledby="ti-audit-heading" style={panel}>
      <h2 id="ti-audit-heading" style={heading2}><ShieldCheck size={18} aria-hidden="true" /> Audit trail (latest {audit.entries.length})</h2>
      <p style={{ marginTop: 0 }}>
        Hash chain check: <strong>{audit.verify.ok ? 'intact' : `broken at entry ${audit.verify.brokenAt}`}</strong>.
        {' '}Staff appear as pseudonymous references; notes are not copied into the audit trail.
      </p>
      <div role="region" aria-labelledby="ti-audit-heading" tabIndex={0} style={tableWrap}>
        <table style={table}>
          <thead><tr><th scope="col" style={cell}>#</th><th scope="col" style={cell}>Time</th><th scope="col" style={cell}>Event</th><th scope="col" style={cell}>Role</th><th scope="col" style={cell}>Subject</th></tr></thead>
          <tbody>
            {[...audit.entries].reverse().slice(0, 25).map((e) => (
              <tr key={e.seq}>
                <th scope="row" style={cell}>{e.seq}</th>
                <td style={cell}>{when(e.at)}</td>
                <td style={cell}>{e.type}</td>
                <td style={cell}>{e.actorRole}</td>
                <td style={cell}>{e.subjectId || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ToiletInspectionWorkspace() {
  const auth = useOptionalAuth();
  const language = useContext(LanguageContext)?.language || 'en';
  const t = useCallback((key, params) => workflowMessages.t(language, key, params), [language]);
  const live = Boolean(auth && auth.isClerkConfigured && typeof auth.getSessionToken === 'function');
  // Clerk's getToken reads the current session each time it is called, so it is captured once.
  const [client] = useState(() => (live ? createHttpInspectionClient({ getToken: auth.getSessionToken }) : createDemoInspectionClient()));
  const [queue] = useState(loadQueue);
  const [pending, setPending] = useState(() => queue.pending().length);
  const [syncMessage, setSyncMessage] = useState(null);
  const [demoRole, setDemoRole] = useState('inspector');
  const [view, setView] = useState(EMPTY_VIEW);
  const [reloadKey, setReloadKey] = useState(0);
  const [history, setHistory] = useState(null);
  const retryTimer = useRef(null);
  const syncRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    loadSnapshot(client).then((snapshot) => {
      if (!cancelled) setView(snapshot);
    });
    return () => { cancelled = true; };
  }, [client, reloadKey, demoRole]);

  const refresh = () => setReloadKey((k) => k + 1);

  const syncQueue = useCallback(async () => {
    const drafts = queue.pending();
    if (drafts.length === 0) return;
    let waitFor = null; let conflicts = 0; let rejected = 0; let sent = 0;
    for (const draft of drafts) {
      const r = await client.submit(draft);
      if (r.ok) { queue.markResult(draft.inspectionId, r.duplicate ? 'duplicate' : 'accepted'); sent += 1; }
      else if (r.code === 'network_error' || r.code === 'storage_unavailable' || r.code === 'rate_limited') {
        queue.markResult(draft.inspectionId, 'retry');
        waitFor = queue.retryDelay(draft.inspectionId);
        break;
      } else if (r.code === 'conflict') { queue.markResult(draft.inspectionId, 'conflict'); conflicts += 1; }
      else { queue.markResult(draft.inspectionId, 'rejected'); rejected += 1; }
    }
    saveQueue(queue);
    setPending(queue.pending().length);
    const parts = [];
    if (sent) parts.push(`${sent} saved inspection(s) sent.`);
    if (conflicts) parts.push(t('notice.offline_conflict'));
    if (rejected) parts.push(`${rejected} saved inspection(s) were not accepted and were removed from this device.`);
    if (waitFor !== null) {
      parts.push(`${t('error.network_error')} Next automatic try in ${waitFor} seconds.`);
      clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => { if (syncRef.current) syncRef.current(); }, waitFor * 1000);
    }
    setSyncMessage({ tone: waitFor !== null || conflicts || rejected ? 'warn' : 'ok', text: parts.join(' ') });
    if (sent) setReloadKey((k) => k + 1);
  }, [client, queue, t]);

  useEffect(() => { syncRef.current = syncQueue; }, [syncQueue]);

  useEffect(() => {
    const onOnline = () => { syncQueue(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [syncQueue]);

  useEffect(() => () => clearTimeout(retryTimer.current), []);

  const submit = async (body) => {
    const result = await client.submit(body);
    if (!result.ok && result.code === 'network_error' && client.mode === 'live') {
      queue.enqueue(body);
      saveQueue(queue);
      setPending(queue.pending().length);
      return { ok: true, queued: true };
    }
    if (result.ok) refresh();
    return result;
  };

  const review = async (id, body) => {
    const result = await client.review(id, body);
    if (result.ok || result.code === 'already_reviewed') refresh();
    return result;
  };

  const updateTicket = async (id, body) => {
    const result = await client.updateTicket(id, body);
    if (result.ok || result.code === 'bad_state') refresh();
    return result;
  };

  const showHistory = async (facilityId) => {
    const result = await client.history(facilityId);
    setHistory(result.ok
      ? { facilityId, items: result.summary.history, error: null }
      : { facilityId, items: [], error: result.code });
  };

  const changeRole = (role) => {
    client.setRole(role);
    setDemoRole(role);
    setHistory(null);
    setView((prev) => ({ ...prev, status: 'loading' }));
  };

  const retry = () => {
    setView((prev) => ({ ...prev, status: 'loading' }));
    refresh();
  };

  const perms = new Set(view.me && view.me.ok ? view.me.actor.permissions : []);
  const actor = view.me && view.me.ok ? view.me.actor : null;

  return (
    <div className="section" aria-labelledby="ti-heading">
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '0 0.75rem' }}>
        <header className="glass-panel" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
          <h1 id="ti-heading" style={{ margin: 0, fontSize: '1.6rem' }}>Public toilet inspection and maintenance</h1>
          <p style={{ margin: '0.4rem 0 0', opacity: 0.9 }}>
            Record a checklist for water, broken fixtures, cleanliness, accessibility and lighting. A supervisor confirms or corrects it,
            and only then does the rule-based score create maintenance tickets.
          </p>
        </header>

        <Notice tone="info">{t('notice.privacy')}</Notice>

        {client.mode === 'demo' ? (
          <Notice tone="warn">
            <p style={{ margin: '0 0 0.5rem' }}>
              <strong>Demo mode.</strong> Staff sign-in is not configured, so this runs in your browser tab with synthetic facilities and
              simulated roles. Nothing is sent to a server and everything is lost on reload.
            </p>
            <label htmlFor="ti-demo-role" style={{ fontWeight: 600, marginRight: '0.5rem' }}>Demo role</label>
            <select id="ti-demo-role" value={demoRole} onChange={(e) => changeRole(e.target.value)} style={{ ...touch, padding: '0.4rem' }}>
              {client.roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </Notice>
        ) : null}

        {actor ? (
          <p style={{ margin: '0 0 0.9rem' }}>
            {client.mode === 'demo' ? 'Acting as' : 'Signed in as'} <strong>{ROLE_LABELS[actor.role]}</strong>, jurisdiction <strong>{actor.jurisdiction === '*' ? 'all' : actor.jurisdiction}</strong>.
            {view.me.storage === 'memory' && client.mode === 'live' ? ' Development storage: data is kept in server memory and lost on restart.' : ''}
          </p>
        ) : null}

        {pending > 0 ? (
          <Notice tone="warn" live>
            {pending} inspection(s) saved on this device and not sent yet.{' '}
            <button type="button" className="btn btn-secondary" style={touch} onClick={() => syncQueue()}>Send saved inspections now</button>
          </Notice>
        ) : null}
        {syncMessage ? <Notice tone={syncMessage.tone} live>{syncMessage.text}</Notice> : null}

        {view.status === 'loading' ? (
          <div className="glass-panel" role="status" aria-live="polite" style={panel}>Loading inspections...</div>
        ) : null}

        {view.status === 'error' ? (
          <Notice tone="error">
            <p style={{ margin: '0 0 0.5rem' }}>{t(`error.${view.errorCode}`) || t('error.request_failed')}</p>
            {view.errorCode === 'authentication_required' ? <p style={{ margin: '0 0 0.5rem' }}><a href="/login">Sign in</a></p> : null}
            <button type="button" className="btn btn-secondary" style={touch} onClick={retry}>Try again</button>
          </Notice>
        ) : null}

        {view.status === 'ready' ? (
          <>
            <NotificationList items={view.notifications} config={view.config} t={t} />
            {perms.has('submit') ? <InspectionForm key={`form-${demoRole}`} config={view.config} facilities={view.facilities} onSubmit={submit} t={t} /> : null}
            {perms.has('confirm') ? <ReviewPanel key={`review-${demoRole}`} config={view.config} queue={view.queue} facilities={view.facilities} onReview={review} t={t} /> : null}
            {perms.has('view_all') ? <FacilityConditions facilities={view.facilities} config={view.config} onHistory={showHistory} history={history} t={t} /> : null}
            {perms.has('view_all') || perms.has('view_own') ? (
              <InspectionTable
                id="ti-history-heading"
                title={perms.has('view_all') ? 'Inspection history' : 'My inspections'}
                items={view.inspections}
                facilities={view.facilities}
                config={view.config}
                emptyText={perms.has('view_all') ? 'No inspections recorded yet.' : 'You have not sent any inspections yet.'}
              />
            ) : null}
            {perms.has('view_tickets') || perms.has('view_all') ? (
              <TicketPanel key={`tickets-${demoRole}`} tickets={view.tickets} facilities={view.facilities} config={view.config} canUpdate={perms.has('update_ticket')} onUpdate={updateTicket} t={t} />
            ) : null}
            {view.audit ? <AuditPanel audit={view.audit} /> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
