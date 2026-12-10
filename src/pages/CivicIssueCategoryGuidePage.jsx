/**
 * src/pages/CivicIssueCategoryGuidePage.jsx
 *
 * Civic issue category guide (#2849). Residents search complaint categories, see examples, the
 * details a complete report needs and the usual responsible department, and tick off what they
 * have ready. Admins get an editor with draft, submitted and official status and an audit trail.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import { getCurrentActor } from '../services/accessControl.js';
import { safeHttpUrl } from '../utils/safeContent.js';
import {
  GUIDE_STATUS,
  changeGuideStatus,
  createGuide,
  deleteGuide,
  getReadiness,
  isGuideEditor,
  listEditorGuides,
  listOfficialGuides,
  loadGuideState,
  saveGuideState,
  updateGuide,
} from '../services/civicIssueCategoryGuideService.js';

const EMPTY = { title: '', summary: '', examples: '', requiredDetails: '', department: '', keywords: '', sourceName: '', sourceUrl: '' };

const FIELDS = [
  { key: 'title', label: 'Category title', required: true },
  { key: 'summary', label: 'What this covers', required: true, area: true, rows: 2 },
  { key: 'examples', label: 'Examples (one per line)', required: true, area: true, rows: 3 },
  { key: 'requiredDetails', label: 'Details a complete report needs (one per line)', required: true, area: true, rows: 4 },
  { key: 'department', label: 'Usually handled by', required: true },
  { key: 'keywords', label: 'Search keywords (comma separated)' },
  { key: 'sourceName', label: 'Official source name', hint: 'Needed before a category can be approved as official.' },
  { key: 'sourceUrl', label: 'Official source link', hint: 'Starts with https://' },
];

const STATUS_TEXT = {
  [GUIDE_STATUS.DRAFT]: 'Draft: not visible to residents',
  [GUIDE_STATUS.SUBMITTED]: 'Submitted: waiting for a second admin',
  [GUIDE_STATUS.OFFICIAL]: 'Official: visible to residents',
};

const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const smallBtn = { padding: '0.5rem 1rem', minHeight: '44px', fontSize: '0.9rem' };
const badge = (color) => ({ display: 'inline-block', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.78rem', border: `1px solid ${color}`, color: 'var(--text-primary)' });

function GuideCard({ guide }) {
  const [checked, setChecked] = useState([]);
  const readiness = getReadiness(guide, checked);
  const source = safeHttpUrl(guide.sourceUrl);
  const toggle = (i) => setChecked((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));
  return (
    <li className="glass-panel" style={{ padding: '1.1rem', listStyle: 'none' }} data-testid="guide-card">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.4rem' }}>
        <span style={badge('#10b981')}>{guide.starter ? 'Official: general starter guidance' : 'Official guidance'}</span>
      </div>
      <h3 style={{ margin: '0 0 0.3rem', fontSize: '1.1rem' }}>{guide.title}</h3>
      <p style={{ margin: '0 0 0.6rem' }}>{guide.summary}</p>
      <p style={{ margin: '0 0 0.6rem', fontSize: '0.92rem' }}><strong>Usually handled by:</strong> {guide.department}</p>
      <h4 style={{ margin: '0.6rem 0 0.25rem', fontSize: '0.95rem' }}>Examples</h4>
      <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>{guide.examples.map((x) => <li key={x}>{x}</li>)}</ul>
      <fieldset style={{ border: '1px solid var(--border-main)', borderRadius: '10px', margin: '0.9rem 0 0', padding: '0.7rem 0.9rem' }}>
        <legend style={{ fontWeight: 600, padding: '0 0.4rem' }}>Details to have ready</legend>
        {guide.requiredDetails.map((d, i) => (
          <label key={d} style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start', minHeight: '44px', padding: '0.3rem 0' }}>
            <input type="checkbox" checked={checked.includes(i)} onChange={() => toggle(i)} style={{ marginTop: '0.3rem', width: '1.1rem', height: '1.1rem' }} />
            <span>{d}</span>
          </label>
        ))}
        <p role="status" aria-live="polite" style={{ margin: '0.4rem 0 0', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
          {readiness.ready ? 'You have everything listed. Your report is ready to submit.' : `${readiness.done} of ${readiness.total} details ready. ${readiness.missing} still needed.`}
        </p>
      </fieldset>
      <p style={{ margin: '0.7rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
        {source ? <>Source: <a href={source} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-main)' }}>{guide.sourceName || source}<span className="sr-only"> (opens in a new tab)</span></a>. </> : 'General guidance with no single official source. '}
        The responsible department can differ by city; confirm with your local body.
      </p>
    </li>
  );
}

export default function CivicIssueCategoryGuidePage({ actor: actorProp }) {
  const auth = useOptionalAuth();
  const actor = actorProp !== undefined ? actorProp : auth?.user || getCurrentActor();
  const editor = isGuideEditor(actor);

  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [state, setState] = useState(null);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState({ kind: '', text: '' });

  const load = useCallback(() => {
    setStatus('loading');
    setLoadError('');
    try {
      setState(loadGuideState());
      setStatus('ready');
    } catch (err) {
      setLoadError(err?.message || 'The guide could not be loaded.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const guides = useMemo(() => (state ? listOfficialGuides(state, { query }) : []), [state, query]);
  const editorGuides = useMemo(() => (state && editor ? listEditorGuides(state, actor) : []), [state, editor, actor]);

  const run = (fn, ok) => {
    setMessage({ kind: '', text: '' });
    try {
      const result = fn();
      saveGuideState(result.state);
      setState(result.state);
      setMessage({ kind: 'success', text: ok });
      return true;
    } catch (err) {
      setFieldErrors(Object.fromEntries((err?.details || []).filter((d) => d.field && d.message !== 'Duplicate').map((d) => [d.field, d.message])));
      setMessage({ kind: 'error', text: err?.message || 'The change could not be saved.' });
      return false;
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    setFieldErrors({});
    const version = state.entries.find((x) => x.id === editingId)?.version;
    const ok = editingId
      ? run(() => updateGuide(state, editingId, form, { actor, expectedVersion: version }), 'Changes saved to the draft.')
      : run(() => createGuide(state, form, { actor }), 'Draft saved. Submit it for review when it is ready.');
    if (ok) {
      setForm(EMPTY);
      setEditingId(null);
    }
  };

  const startEdit = (entry) => {
    setEditingId(entry.id);
    setFieldErrors({});
    setForm({
      title: entry.title, summary: entry.summary, examples: entry.examples.join('\n'), requiredDetails: entry.requiredDetails.join('\n'),
      department: entry.department, keywords: (entry.keywords || []).join(', '), sourceName: entry.sourceName || '', sourceUrl: entry.sourceUrl || '',
    });
  };

  const transition = (entry, action, text) => {
    const ok = run(() => changeGuideStatus(state, entry.id, action, { actor, reason }), text);
    if (ok) setReason('');
  };

  return (
    <main className="section" aria-labelledby="icg-heading">
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="icg-heading" style={{ margin: 0, fontSize: '1.65rem' }}>Civic issue category guide</h1>
          <p style={{ margin: '0.4rem 0 0', color: 'var(--text-secondary)' }}>
            Find the right category for your complaint, see examples, and check which details to have ready so your report is complete the first time.
            Never put Aadhaar, PAN, OTP or passwords in a complaint. In an emergency call 112.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}><Link to="/services" style={{ color: 'var(--accent-main)' }}>Back to service guides</Link></p>
        </header>

        {status === 'loading' && <p role="status" aria-live="polite" className="glass-panel" style={panel}>Loading the guide...</p>}

        {status === 'error' && (
          <div role="alert" className="glass-panel" style={{ ...panel, borderLeft: '4px solid #ef4444' }}>
            <p style={{ margin: '0 0 0.75rem' }}>{loadError}</p>
            <button type="button" className="btn btn-primary" style={smallBtn} onClick={load}>Try again</button>
          </div>
        )}

        {status === 'ready' && (
          <>
            <section className="glass-panel" style={panel} aria-labelledby="icg-search-heading">
              <h2 id="icg-search-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>Find a category</h2>
              <label htmlFor="icg-q" style={{ display: 'block', fontWeight: 600 }}>Search by problem, for example pothole, water leak or garbage</label>
              <input id="icg-q" type="search" className="input-field" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
              <p role="status" aria-live="polite" style={{ margin: '0.75rem 0 0', color: 'var(--text-secondary)' }}>
                {guides.length === 1 ? '1 category found.' : `${guides.length} categories found.`}
              </p>
            </section>

            {guides.length === 0 ? (
              <section className="glass-panel" style={{ ...panel, textAlign: 'center' }}>
                <h2 style={{ marginTop: 0 }}>No category found</h2>
                <p>Nothing matches your search. Try a shorter word such as road, water or waste.</p>
                {query && <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => setQuery('')}>Clear search</button>}
              </section>
            ) : (
              <ul aria-label="Complaint categories" style={{ margin: '0 0 1.25rem', padding: 0, display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
                {guides.map((g) => <GuideCard key={g.id} guide={g} />)}
              </ul>
            )}

            {editor && (
              <section id="icg-editor" className="glass-panel" style={panel} aria-labelledby="icg-editor-heading">
                <h2 id="icg-editor-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>Editor tools</h2>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Status flow: draft, then submitted, then official. A different admin must approve what you submit. Only official entries are shown to residents. Every change is recorded below each entry.
                </p>
                {message.text && (
                  <p role={message.kind === 'error' ? 'alert' : 'status'} style={{ padding: '0.6rem 0.8rem', borderLeft: `4px solid ${message.kind === 'error' ? '#ef4444' : '#10b981'}` }}>{message.text}</p>
                )}
                <form onSubmit={onSubmit} noValidate aria-labelledby="icg-form-heading" style={{ display: 'grid', gap: '0.8rem' }}>
                  <h3 id="icg-form-heading" style={{ margin: 0 }}>{editingId ? 'Edit draft' : 'Add a category (saved as a draft)'}</h3>
                  {FIELDS.map((f) => {
                    const Tag = f.area ? 'textarea' : 'input';
                    return (
                      <div key={f.key}>
                        <label htmlFor={`icg-f-${f.key}`} style={{ display: 'block', fontWeight: 600 }}>{f.label}{f.required ? ' (required)' : ''}</label>
                        <Tag
                          id={`icg-f-${f.key}`}
                          className="input-field"
                          {...(f.area ? { rows: f.rows } : { type: 'text' })}
                          value={form[f.key]}
                          onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                          aria-invalid={fieldErrors[f.key] ? 'true' : undefined}
                          aria-describedby={[f.hint ? `icg-h-${f.key}` : '', fieldErrors[f.key] ? `icg-e-${f.key}` : ''].filter(Boolean).join(' ') || undefined}
                          style={f.area ? { borderRadius: '12px', width: '100%' } : undefined}
                        />
                        {f.hint && <span id={`icg-h-${f.key}`} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{f.hint}</span>}
                        {fieldErrors[f.key] && <p id={`icg-e-${f.key}`} role="alert" style={{ margin: '0.25rem 0 0', color: '#f87171' }}>{fieldErrors[f.key]}</p>}
                      </div>
                    );
                  })}
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <button type="submit" className="btn btn-primary" style={smallBtn}>{editingId ? 'Save changes' : 'Save draft'}</button>
                    {editingId && <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => { setEditingId(null); setForm(EMPTY); setFieldErrors({}); }}>Cancel editing</button>}
                  </div>
                </form>

                <h3 style={{ marginBottom: '0.5rem' }}>All categories ({editorGuides.length})</h3>
                <div>
                  <label htmlFor="icg-reason" style={{ display: 'block', fontWeight: 600 }}>Reason (needed to return or withdraw an entry)</label>
                  <input id="icg-reason" className="input-field" type="text" value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
                </div>
                <ul style={{ margin: '0.8rem 0 0', padding: 0, display: 'grid', gap: '0.8rem' }}>
                  {editorGuides.map((entry) => (
                    <li key={entry.id} style={{ listStyle: 'none', border: '1px solid var(--border-main)', borderRadius: '12px', padding: '0.9rem' }}>
                      <p style={{ margin: 0, fontWeight: 600 }}>{entry.title}</p>
                      <p style={{ margin: '0.25rem 0 0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        <span style={badge(entry.status === GUIDE_STATUS.OFFICIAL ? '#10b981' : '#fbbf24')}>{STATUS_TEXT[entry.status]}</span> Version {entry.version}
                      </p>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {entry.status === GUIDE_STATUS.DRAFT && (
                          <>
                            <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Edit ${entry.title}`} onClick={() => startEdit(entry)}>Edit</button>
                            <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Submit ${entry.title} for review`} onClick={() => transition(entry, 'submit', `${entry.title} was submitted for review.`)}>Submit for review</button>
                            <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Delete ${entry.title}`} onClick={() => { if (window.confirm(`Delete the draft ${entry.title}?`)) run(() => deleteGuide(state, entry.id, { actor }), `${entry.title} was deleted.`); }}>Delete</button>
                          </>
                        )}
                        {entry.status === GUIDE_STATUS.SUBMITTED && (
                          <>
                            <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Approve ${entry.title}`} onClick={() => transition(entry, 'approve', `${entry.title} is now official.`)}>Approve</button>
                            <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Return ${entry.title} to draft`} onClick={() => transition(entry, 'return', `${entry.title} was returned to draft.`)}>Return to draft</button>
                          </>
                        )}
                        {entry.status === GUIDE_STATUS.OFFICIAL && (
                          <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Withdraw ${entry.title}`} onClick={() => transition(entry, 'withdraw', `${entry.title} was withdrawn to draft.`)}>Withdraw to draft</button>
                        )}
                      </div>
                      <details style={{ marginTop: '0.6rem' }}>
                        <summary style={{ cursor: 'pointer', minHeight: '44px', display: 'flex', alignItems: 'center' }}>Audit trail ({entry.audit.length})</summary>
                        <ol style={{ margin: '0.4rem 0 0', paddingLeft: '1.25rem' }}>
                          {entry.audit.map((a, i) => (
                            <li key={`${a.at}-${i}`} style={{ marginBottom: '0.3rem', fontSize: '0.88rem' }}>{a.at.slice(0, 10)}: {a.action} by {a.by}{a.detail ? `. ${a.detail}` : ''}</li>
                          ))}
                        </ol>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
