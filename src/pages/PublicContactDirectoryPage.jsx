/**
 * src/pages/PublicContactDirectoryPage.jsx
 *
 * Public-service contact directory (#2848). Citizens search verified helplines, office contacts and
 * escalation channels. Admins also see an editor to add, edit, publish, withdraw and delete entries
 * and to read each entry's change history.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOptionalAuth } from '../context/AuthContext';
import { getCurrentActor } from '../services/accessControl.js';
import { safeHttpUrl, safeMailtoHref, safeTelHref } from '../utils/safeContent.js';
import {
  CONTACT_CATEGORIES,
  CONTACT_STATES,
  VERIFICATION_MAX_AGE_DAYS,
  changeContactState,
  createContact,
  deleteContact,
  isEditor,
  listEditorContacts,
  listPublicContacts,
  loadContactDirectory,
  saveContactDirectory,
  updateContact,
} from '../services/publicContactDirectoryService.js';

const EMPTY_FORM = {
  name: '', category: 'helpline', department: '', jurisdiction: '', phone: '', email: '', website: '',
  hours: '', sourceName: '', sourceUrl: '', lastVerifiedAt: '', note: '',
};

const FORM_FIELDS = [
  { key: 'name', label: 'Name', required: true },
  { key: 'department', label: 'Responsible department', required: true },
  { key: 'jurisdiction', label: 'City, district or state served', required: true },
  { key: 'phone', label: 'Phone', hint: 'For example 1800 000 0000' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'website', label: 'Website', type: 'url', hint: 'Starts with https://' },
  { key: 'hours', label: 'Hours' },
  { key: 'sourceName', label: 'Official source name', required: true },
  { key: 'sourceUrl', label: 'Official source link', required: true, type: 'url', hint: 'Starts with https://' },
  { key: 'lastVerifiedAt', label: 'Last verified on', required: true, type: 'date' },
  { key: 'note', label: 'Note for citizens' },
];

const categoryLabel = (id) => CONTACT_CATEGORIES.find((c) => c.id === id)?.label || id;

const formatDate = (iso) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
};

const panel = { padding: '1.25rem', marginBottom: '1.25rem' };
const smallBtn = { padding: '0.5rem 1rem', minHeight: '44px', fontSize: '0.9rem' };
const badgeStyle = (color) => ({
  display: 'inline-block', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.78rem',
  border: `1px solid ${color}`, color: 'var(--text-primary)',
});

function ContactCard({ contact }) {
  const tel = safeTelHref(contact.phone);
  const mail = safeMailtoHref(contact.email);
  const site = safeHttpUrl(contact.website);
  const source = safeHttpUrl(contact.sourceUrl);
  const stale = contact.verification !== 'verified';
  return (
    <li className="glass-panel" style={{ padding: '1rem', listStyle: 'none' }} data-testid="contact-card">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.4rem' }}>
        <span style={badgeStyle('var(--border-light, #888)')}>{categoryLabel(contact.category)}</span>
        {contact.synthetic && <span style={badgeStyle('#fbbf24')}>Sample entry</span>}
        {stale && <span style={badgeStyle('#fbbf24')}>Needs re-verification</span>}
      </div>
      <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>{contact.name}</h3>
      <p style={{ margin: '0 0 0.5rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
        {contact.department}, {contact.jurisdiction}
      </p>
      <ul style={{ margin: 0, padding: 0, display: 'grid', gap: '0.35rem' }}>
        {contact.phone && (
          <li style={{ listStyle: 'none' }}>
            Phone: {tel ? <a href={tel} style={{ color: 'var(--accent-main)' }}>{contact.phone}</a> : contact.phone}
          </li>
        )}
        {contact.email && (
          <li style={{ listStyle: 'none', overflowWrap: 'anywhere' }}>
            Email: {mail ? <a href={mail} style={{ color: 'var(--accent-main)' }}>{contact.email}</a> : contact.email}
          </li>
        )}
        {site && (
          <li style={{ listStyle: 'none', overflowWrap: 'anywhere' }}>
            Website: <a href={site} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-main)' }}>{site}<span className="sr-only"> (opens in a new tab)</span></a>
          </li>
        )}
        {contact.hours && <li style={{ listStyle: 'none' }}>Hours: {contact.hours}</li>}
      </ul>
      {contact.note && <p style={{ margin: '0.5rem 0 0', fontSize: '0.9rem' }}>{contact.note}</p>}
      <p style={{ margin: '0.6rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
        Verified on {formatDate(contact.lastVerifiedAt)}. Source:{' '}
        {source ? <a href={source} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-main)' }}>{contact.sourceName}<span className="sr-only"> (opens in a new tab)</span></a> : contact.sourceName}
        {stale && ` This entry was last verified more than ${VERIFICATION_MAX_AGE_DAYS} days ago. Check the source before relying on it.`}
      </p>
    </li>
  );
}

function EditorForm({ form, errors, editingId, onChange, onSubmit, onCancel }) {
  return (
    <form onSubmit={onSubmit} noValidate aria-labelledby="pcd-form-heading" style={{ display: 'grid', gap: '0.8rem' }}>
      <h3 id="pcd-form-heading" style={{ margin: 0 }}>{editingId ? 'Edit contact' : 'Add a contact (saved as a draft)'}</h3>
      {errors.contact && <p role="alert" style={{ margin: 0, color: '#f87171' }}>{errors.contact}</p>}
      <div>
        <label htmlFor="pcd-f-category" style={{ display: 'block', fontWeight: 600 }}>Category (required)</label>
        <select id="pcd-f-category" className="input-field" value={form.category} onChange={(e) => onChange('category', e.target.value)}
          aria-invalid={errors.category ? 'true' : undefined} aria-describedby={errors.category ? 'pcd-e-category' : undefined}>
          {CONTACT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        {errors.category && <p id="pcd-e-category" role="alert" style={{ margin: '0.25rem 0 0', color: '#f87171' }}>{errors.category}</p>}
      </div>
      {FORM_FIELDS.map((f) => (
        <div key={f.key}>
          <label htmlFor={`pcd-f-${f.key}`} style={{ display: 'block', fontWeight: 600 }}>
            {f.label}{f.required ? ' (required)' : ''}
          </label>
          <input
            id={`pcd-f-${f.key}`}
            className="input-field"
            type={f.type === 'date' ? 'date' : 'text'}
            inputMode={f.key === 'phone' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : undefined}
            autoComplete="off"
            value={form[f.key]}
            onChange={(e) => onChange(f.key, e.target.value)}
            aria-invalid={errors[f.key] ? 'true' : undefined}
            aria-describedby={[f.hint ? `pcd-h-${f.key}` : '', errors[f.key] ? `pcd-e-${f.key}` : ''].filter(Boolean).join(' ') || undefined}
          />
          {f.hint && <span id={`pcd-h-${f.key}`} style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{f.hint}</span>}
          {errors[f.key] && <p id={`pcd-e-${f.key}`} role="alert" style={{ margin: '0.25rem 0 0', color: '#f87171' }}>{errors[f.key]}</p>}
        </div>
      ))}
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" style={smallBtn}>{editingId ? 'Save changes' : 'Save draft'}</button>
        {editingId && <button type="button" className="btn btn-secondary" style={smallBtn} onClick={onCancel}>Cancel editing</button>}
      </div>
    </form>
  );
}

export default function PublicContactDirectoryPage({ actor: actorProp }) {
  const auth = useOptionalAuth();
  const actor = actorProp !== undefined ? actorProp : auth?.user || getCurrentActor();
  const editor = isEditor(actor);

  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [state, setState] = useState(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState({ kind: '', text: '' });

  const load = useCallback(() => {
    setStatus('loading');
    setLoadError('');
    try {
      const loaded = loadContactDirectory();
      setState(loaded);
      setStatus('ready');
    } catch (err) {
      setLoadError(err?.message || 'The directory could not be loaded.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    // Deferred one tick so the loading state is real and no state is set synchronously in the effect.
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const publicContacts = useMemo(
    () => (state ? listPublicContacts(state, { query, category }) : []),
    [state, query, category],
  );
  const editorContacts = useMemo(() => (state && editor ? listEditorContacts(state, actor) : []), [state, editor, actor]);

  const run = (fn, successText) => {
    setMessage({ kind: '', text: '' });
    try {
      const result = fn();
      saveContactDirectory(result.state);
      setState(result.state);
      setMessage({ kind: 'success', text: successText });
      return true;
    } catch (err) {
      setFieldErrors(Object.fromEntries((err?.details || []).filter((d) => d.field && d.message !== 'Duplicate').map((d) => [d.field, d.message])));
      setMessage({ kind: 'error', text: err?.message || 'The change could not be saved.' });
      return false;
    }
  };

  const onFormChange = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const onSubmit = (e) => {
    e.preventDefault();
    setFieldErrors({});
    const ok = editingId
      ? run(() => updateContact(state, editingId, form, { actor, expectedVersion: state.records.find((r) => r.id === editingId)?.version }), 'Changes saved and recorded in the history.')
      : run(() => createContact(state, form, { actor }), 'Draft saved. Publish it when it is ready for citizens.');
    if (ok) {
      setForm(EMPTY_FORM);
      setEditingId(null);
    }
  };

  const startEdit = (rec) => {
    setEditingId(rec.id);
    setFieldErrors({});
    setForm(Object.fromEntries(Object.keys(EMPTY_FORM).map((k) => [k, rec[k] || EMPTY_FORM[k]])));
    document.getElementById('pcd-editor')?.scrollIntoView?.({ block: 'start' });
  };

  return (
    <main className="section" aria-labelledby="pcd-heading">
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto' }}>
        <header className="glass-panel" style={panel}>
          <h1 id="pcd-heading" style={{ margin: 0, fontSize: '1.65rem' }}>Public-service contact directory</h1>
          <p style={{ margin: '0.4rem 0 0', color: 'var(--text-secondary)' }}>
            Official helplines, office contacts and escalation channels. Each entry shows its official source and the date it was last verified.
            Always check the source link before sharing personal details. For emergencies call 112.
          </p>
          <p style={{ margin: '0.5rem 0 0' }}><Link to="/services" style={{ color: 'var(--accent-main)' }}>Back to service guides</Link></p>
        </header>

        {status === 'loading' && <p role="status" aria-live="polite" className="glass-panel" style={panel}>Loading the directory...</p>}

        {status === 'error' && (
          <div role="alert" className="glass-panel" style={{ ...panel, borderLeft: '4px solid #ef4444' }}>
            <p style={{ margin: '0 0 0.75rem' }}>{loadError}</p>
            <button type="button" className="btn btn-primary" style={smallBtn} onClick={load}>Try again</button>
          </div>
        )}

        {status === 'ready' && (
          <>
            <section className="glass-panel" style={panel} aria-labelledby="pcd-search-heading">
              <h2 id="pcd-search-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>Find a contact</h2>
              <div style={{ display: 'grid', gap: '0.8rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
                <div>
                  <label htmlFor="pcd-q" style={{ display: 'block', fontWeight: 600 }}>Search by name, department, place or phone</label>
                  <input id="pcd-q" type="search" className="input-field" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
                </div>
                <div>
                  <label htmlFor="pcd-cat" style={{ display: 'block', fontWeight: 600 }}>Type of contact</label>
                  <select id="pcd-cat" className="input-field" value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">All types</option>
                    {CONTACT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </div>
              </div>
              <p role="status" aria-live="polite" style={{ margin: '0.75rem 0 0', color: 'var(--text-secondary)' }}>
                {publicContacts.length === 1 ? '1 contact found.' : `${publicContacts.length} contacts found.`}
              </p>
            </section>

            {publicContacts.length === 0 ? (
              <section className="glass-panel" style={{ ...panel, textAlign: 'center' }}>
                <h2 style={{ marginTop: 0 }}>No contacts found</h2>
                <p>No published contact matches your search. Try a shorter word, or choose all types.</p>
                {(query || category) && (
                  <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => { setQuery(''); setCategory(''); }}>Clear search</button>
                )}
              </section>
            ) : (
              <ul aria-label="Contacts" style={{ margin: '0 0 1.25rem', padding: 0, display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))' }}>
                {publicContacts.map((c) => <ContactCard key={c.id} contact={c} />)}
              </ul>
            )}

            {editor && (
              <section id="pcd-editor" className="glass-panel" style={panel} aria-labelledby="pcd-editor-heading">
                <h2 id="pcd-editor-heading" style={{ marginTop: 0, fontSize: '1.15rem' }}>Editor tools</h2>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Only entries with an official source link and a verification date can be published. Published entries older than {VERIFICATION_MAX_AGE_DAYS} days are flagged to citizens.
                </p>
                {message.text && (
                  <p role={message.kind === 'error' ? 'alert' : 'status'} style={{ padding: '0.6rem 0.8rem', borderLeft: `4px solid ${message.kind === 'error' ? '#ef4444' : '#10b981'}` }}>
                    {message.text}
                  </p>
                )}
                <EditorForm form={form} errors={fieldErrors} editingId={editingId} onChange={onFormChange} onSubmit={onSubmit}
                  onCancel={() => { setEditingId(null); setForm(EMPTY_FORM); setFieldErrors({}); }} />

                <h3 style={{ marginBottom: '0.5rem' }}>All entries ({editorContacts.length})</h3>
                <ul style={{ margin: 0, padding: 0, display: 'grid', gap: '0.8rem' }}>
                  {editorContacts.map((rec) => (
                    <li key={rec.id} style={{ listStyle: 'none', border: '1px solid var(--border-main)', borderRadius: '12px', padding: '0.9rem' }}>
                      <p style={{ margin: 0, fontWeight: 600 }}>
                        {rec.name} <span style={badgeStyle('var(--border-light, #888)')}>{rec.state}</span>
                      </p>
                      <p style={{ margin: '0.25rem 0 0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {categoryLabel(rec.category)}, version {rec.version}, verified {rec.lastVerifiedAt}
                      </p>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-secondary" style={smallBtn} onClick={() => startEdit(rec)} aria-label={`Edit ${rec.name}`}>Edit</button>
                        {rec.state !== CONTACT_STATES.PUBLISHED && (
                          <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Publish ${rec.name}`}
                            onClick={() => run(() => changeContactState(state, rec.id, 'publish', { actor }), `${rec.name} is now public.`)}>Publish</button>
                        )}
                        {rec.state === CONTACT_STATES.PUBLISHED && (
                          <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Withdraw ${rec.name}`}
                            onClick={() => run(() => changeContactState(state, rec.id, 'withdraw', { actor }), `${rec.name} was withdrawn from public view.`)}>Withdraw</button>
                        )}
                        {rec.state !== CONTACT_STATES.PUBLISHED && (
                          <button type="button" className="btn btn-secondary" style={smallBtn} aria-label={`Delete ${rec.name}`}
                            onClick={() => { if (window.confirm(`Delete ${rec.name} permanently?`)) run(() => deleteContact(state, rec.id, { actor }), `${rec.name} was deleted.`); }}>Delete</button>
                        )}
                      </div>
                      <details style={{ marginTop: '0.6rem' }}>
                        <summary style={{ cursor: 'pointer', minHeight: '44px', display: 'flex', alignItems: 'center' }}>Change history ({rec.history.length})</summary>
                        <ol style={{ margin: '0.4rem 0 0', paddingLeft: '1.25rem' }}>
                          {rec.history.map((h) => (
                            <li key={`${h.version}-${h.at}`} style={{ marginBottom: '0.35rem', fontSize: '0.88rem' }}>
                              Version {h.version}, {h.action} by {h.by} on {h.at.slice(0, 10)}
                              {h.changes.length > 0 && (
                                <ul style={{ margin: '0.2rem 0 0' }}>
                                  {h.changes.map((c) => <li key={c.field}>{c.field}: {c.from || 'empty'} to {c.to || 'empty'}</li>)}
                                </ul>
                              )}
                            </li>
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
