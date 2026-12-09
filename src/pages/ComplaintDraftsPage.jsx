/**
 * src/pages/ComplaintDraftsPage.jsx
 *
 * Save a complaint as a private draft, resume it later and submit it on purpose (#2850).
 * Drafts belong to the signed-in user and are kept in this browser.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import {
  COMPLAINT_CATEGORIES,
  DRAFT_STATUS,
  DRAFT_TTL_DAYS,
  LIMITS,
  MIN_DESCRIPTION,
  URGENCIES,
  deleteDraft,
  listDrafts,
  saveDraft,
  submitDraft,
} from '../services/complaintDraftService.js';

const EMPTY = { subject: '', category: '', urgency: 'medium', location: '', noticedOn: '', description: '' };

const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const smallBtn = { padding: '0.5rem 1rem', minHeight: '44px', fontSize: '0.9rem' };
const badge = (color) => ({ display: 'inline-block', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.78rem', border: `1px solid ${color}`, color: 'var(--text-primary)' });

export default function ComplaintDraftsPage({ user: userProp }) {
  const auth = useOptionalAuth();
  const user = userProp !== undefined ? userProp : auth?.user || null;
  const ownerId = user?.id ? String(user.id) : '';

  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [drafts, setDrafts] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [current, setCurrent] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState({ kind: '', text: '' });
  const [receipt, setReceipt] = useState(null);

  const refresh = useCallback(() => {
    if (!ownerId) return;
    setStatus('loading');
    setLoadError('');
    try {
      setDrafts(listDrafts(ownerId));
      setStatus('ready');
    } catch (err) {
      setLoadError(err?.message || 'Your drafts could not be loaded.');
      setStatus('error');
    }
  }, [ownerId]);

  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  const fail = (err) => {
    setFieldErrors(Object.fromEntries((err?.code === 'ERR_INCOMPLETE' ? err.details : []).map((d) => [d.field, d.message])));
    setMessage({ kind: 'error', text: err?.message || 'Something went wrong. Please try again.' });
  };

  const onChange = (key, value) => {
    setForm((p) => ({ ...p, [key]: value }));
    setDirty(true);
    setConfirming(false);
  };

  const reset = () => {
    setForm(EMPTY);
    setCurrent(null);
    setDirty(false);
    setConfirming(false);
    setFieldErrors({});
  };

  const onSave = (e) => {
    e?.preventDefault();
    setMessage({ kind: '', text: '' });
    setReceipt(null);
    setFieldErrors({});
    try {
      const saved = saveDraft(ownerId, form, { id: current?.id ?? null, expectedVersion: current?.version });
      setCurrent(saved);
      setDirty(false);
      setDrafts(listDrafts(ownerId));
      setMessage({ kind: 'success', text: `Draft saved. It stays private to you for ${DRAFT_TTL_DAYS} days from your last save.` });
    } catch (err) {
      fail(err);
    }
  };

  const resume = (draft) => {
    setCurrent(draft);
    setForm({ subject: draft.subject, category: draft.category, urgency: draft.urgency, location: draft.location, noticedOn: draft.noticedOn, description: draft.description });
    setDirty(false);
    setConfirming(false);
    setFieldErrors({});
    setReceipt(null);
    setMessage({ kind: 'success', text: 'Draft opened. Keep editing, then save or submit.' });
  };

  const onDelete = (draft) => {
    if (!window.confirm('Delete this draft? This cannot be undone.')) return;
    try {
      deleteDraft(ownerId, draft.id);
      if (current?.id === draft.id) reset();
      setDrafts(listDrafts(ownerId));
      setMessage({ kind: 'success', text: 'Draft deleted.' });
    } catch (err) {
      fail(err);
    }
  };

  const onConfirmSubmit = () => {
    setMessage({ kind: '', text: '' });
    setFieldErrors({});
    try {
      const saved = saveDraft(ownerId, form, { id: current?.id ?? null, expectedVersion: current?.version });
      setCurrent(saved);
      setDirty(false);
      const { draft, ticket } = submitDraft(ownerId, saved.id, { expectedVersion: saved.version });
      setReceipt({ ticketId: ticket.id, draft });
      reset();
      setDrafts(listDrafts(ownerId));
      setMessage({ kind: 'success', text: 'Your complaint was submitted.' });
    } catch (err) {
      setConfirming(false);
      fail(err);
      try { setDrafts(listDrafts(ownerId)); } catch { /* list error is shown on reload */ }
    }
  };

  const open = drafts.filter((d) => d.status === DRAFT_STATUS.DRAFT);
  const sent = drafts.filter((d) => d.status === DRAFT_STATUS.SUBMITTED);

  const errId = (k) => (fieldErrors[k] ? `cd-e-${k}` : undefined);
  const errNode = (k) => fieldErrors[k] && <p id={`cd-e-${k}`} role="alert" style={{ margin: '0.25rem 0 0', color: '#f87171' }}>{fieldErrors[k]}</p>;

  return (
    <main className="section" aria-labelledby="cd-heading">
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="cd-heading" style={{ margin: 0, fontSize: '1.65rem' }}>Complaint drafts</h1>
          <p style={{ margin: '0.4rem 0 0', color: 'var(--text-secondary)' }}>
            Start a complaint, save it, and come back to finish it later. A draft is private to your account on this device and is never submitted until you choose Submit complaint.
            Do not write Aadhaar, PAN, phone numbers, passwords or OTPs.
          </p>
        </header>

        {!user && (
          <section className="glass-panel" style={{ ...panel, textAlign: 'center' }} aria-labelledby="cd-signin">
            <h2 id="cd-signin" style={{ marginTop: 0 }}>Sign in to save drafts</h2>
            <p>Drafts belong to your account so nobody else can open them.</p>
            <Link to="/login" className="btn btn-primary" style={smallBtn}>Sign in</Link>
          </section>
        )}

        {user && status === 'loading' && <p role="status" aria-live="polite" className="glass-panel" style={panel}>Loading your drafts...</p>}

        {user && status === 'error' && (
          <div role="alert" className="glass-panel" style={{ ...panel, borderLeft: '4px solid #ef4444' }}>
            <p style={{ margin: '0 0 0.75rem' }}>{loadError}</p>
            <button type="button" className="btn btn-primary" style={smallBtn} onClick={refresh}>Try again</button>
          </div>
        )}

        {user && status === 'ready' && (
          <>
            {message.text && (
              <p role={message.kind === 'error' ? 'alert' : 'status'} className="glass-panel" style={{ ...panel, borderLeft: `4px solid ${message.kind === 'error' ? '#ef4444' : '#10b981'}` }}>
                {message.text}
              </p>
            )}
            {receipt && (
              <section className="glass-panel" style={panel} aria-labelledby="cd-receipt">
                <h2 id="cd-receipt" style={{ marginTop: 0, fontSize: '1.15rem' }}>Complaint submitted</h2>
                <p>Your tracking ID is <strong>{receipt.ticketId}</strong>. Keep it to follow up.</p>
              </section>
            )}

            <div style={{ display: 'grid', gap: '1.25rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>
              <section className="glass-panel" style={{ ...panel, marginBottom: 0 }} aria-labelledby="cd-form-heading">
                <h2 id="cd-form-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>
                  {current ? 'Editing a draft' : 'New complaint'}
                  <span style={{ ...badge(dirty ? '#fbbf24' : '#10b981'), marginLeft: '0.6rem' }}>{!current && !dirty ? 'Not saved' : dirty ? 'Unsaved changes' : 'Saved draft'}</span>
                </h2>
                <form onSubmit={onSave} noValidate style={{ display: 'grid', gap: '0.8rem' }}>
                  <div>
                    <label htmlFor="cd-subject" style={{ display: 'block', fontWeight: 600 }}>Short title</label>
                    <input id="cd-subject" className="input-field" type="text" maxLength={LIMITS.subject} value={form.subject} onChange={(e) => onChange('subject', e.target.value)} autoComplete="off" />
                  </div>
                  <div>
                    <label htmlFor="cd-category" style={{ display: 'block', fontWeight: 600 }}>Category (needed to submit)</label>
                    <select id="cd-category" className="input-field" value={form.category} onChange={(e) => onChange('category', e.target.value)} aria-invalid={fieldErrors.category ? 'true' : undefined} aria-describedby={errId('category')}>
                      <option value="">Choose a category</option>
                      {COMPLAINT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    {errNode('category')}
                  </div>
                  <div>
                    <label htmlFor="cd-urgency" style={{ display: 'block', fontWeight: 600 }}>Urgency</label>
                    <select id="cd-urgency" className="input-field" value={form.urgency} onChange={(e) => onChange('urgency', e.target.value)}>
                      {URGENCIES.map((u) => <option key={u} value={u}>{u.charAt(0).toUpperCase() + u.slice(1)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cd-location" style={{ display: 'block', fontWeight: 600 }}>Where is the problem? (needed to submit)</label>
                    <input id="cd-location" className="input-field" type="text" maxLength={LIMITS.location} value={form.location} onChange={(e) => onChange('location', e.target.value)} aria-invalid={fieldErrors.location ? 'true' : undefined} aria-describedby={errId('location')} autoComplete="off" />
                    {errNode('location')}
                  </div>
                  <div>
                    <label htmlFor="cd-noticed" style={{ display: 'block', fontWeight: 600 }}>When did you first notice it?</label>
                    <input id="cd-noticed" className="input-field" type="text" maxLength={LIMITS.noticed} value={form.noticedOn} onChange={(e) => onChange('noticedOn', e.target.value)} autoComplete="off" />
                  </div>
                  <div>
                    <label htmlFor="cd-description" style={{ display: 'block', fontWeight: 600 }}>What happened? (at least {MIN_DESCRIPTION} characters to submit)</label>
                    <textarea id="cd-description" className="input-field" rows={5} maxLength={LIMITS.description} value={form.description} onChange={(e) => onChange('description', e.target.value)} aria-invalid={fieldErrors.description ? 'true' : undefined} aria-describedby={`cd-count${errId('description') ? ' cd-e-description' : ''}`} style={{ borderRadius: '12px', width: '100%' }} />
                    <span id="cd-count" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{form.description.length} of {LIMITS.description} characters</span>
                    {errNode('description')}
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <button type="submit" className="btn btn-secondary" style={smallBtn}>Save draft</button>
                    <button type="button" className="btn btn-primary" style={smallBtn} onClick={() => setConfirming(true)}>Submit complaint</button>
                    {(current || dirty) && <button type="button" className="btn btn-secondary" style={smallBtn} onClick={reset}>Start a new one</button>}
                  </div>
                  {confirming && (
                    <div role="alertdialog" aria-labelledby="cd-confirm-title" style={{ border: '1px solid var(--border-main)', borderRadius: '12px', padding: '0.9rem' }}>
                      <p id="cd-confirm-title" style={{ margin: '0 0 0.6rem', fontWeight: 600 }}>Submit this complaint now? After you submit, you cannot edit it here.</p>
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-primary" style={smallBtn} onClick={onConfirmSubmit}>Yes, submit</button>
                        <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => setConfirming(false)}>Keep editing</button>
                      </div>
                    </div>
                  )}
                </form>
              </section>

              <section aria-labelledby="cd-list-heading">
                <div className="glass-panel" style={panel}>
                  <h2 id="cd-list-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>Your drafts ({open.length})</h2>
                  {open.length === 0 ? (
                    <p>You have no saved drafts. Fill in the form and choose Save draft.</p>
                  ) : (
                    <ul style={{ margin: 0, padding: 0, display: 'grid', gap: '0.8rem' }}>
                      {open.map((d) => (
                        <li key={d.id} style={{ listStyle: 'none', border: '1px solid var(--border-main)', borderRadius: '12px', padding: '0.9rem' }} data-testid="draft-item">
                          <p style={{ margin: 0, fontWeight: 600 }}>{d.subject || d.category || 'Untitled draft'} <span style={badge('#fbbf24')}>Draft</span></p>
                          <p style={{ margin: '0.25rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            Saved {d.updatedAt.slice(0, 10)}. {d.daysLeft} {d.daysLeft === 1 ? 'day' : 'days'} left before it is removed.
                          </p>
                          <p style={{ margin: '0 0 0.6rem', fontSize: '0.85rem' }}>
                            {d.missing.length === 0 ? 'Ready to submit.' : `Still needed: ${d.missing.map((m) => m.field).join(', ')}.`}
                          </p>
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => resume(d)} aria-label={`Resume draft ${d.subject || d.category || 'untitled'}`}>Resume</button>
                            <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => onDelete(d)} aria-label={`Delete draft ${d.subject || d.category || 'untitled'}`}>Delete</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="glass-panel" style={panel}>
                  <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Submitted ({sent.length})</h2>
                  {sent.length === 0 ? <p>Nothing submitted yet.</p> : (
                    <ul style={{ margin: 0, padding: 0, display: 'grid', gap: '0.6rem' }}>
                      {sent.map((d) => (
                        <li key={d.id} style={{ listStyle: 'none' }}>
                          <span style={badge('#10b981')}>Submitted</span> {d.subject || d.category}, tracking ID <strong>{d.ticketId}</strong> on {d.updatedAt.slice(0, 10)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
