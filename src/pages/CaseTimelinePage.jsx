import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DEADLINE_BASIS,
  ENTRY_KINDS,
  HELP_LINE,
  NO_CALCULATION_NOTE,
  attentionList,
  buildBrief,
  buildDocumentIndex,
  decryptEntries,
  deadlineStatus,
  encryptEntries,
  sortEntries,
  validateEntry,
} from '../services/caseTimelineService.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const note = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };
const field = { display: 'block', margin: '0.6rem 0' };
const input = { display: 'block', width: '100%', maxWidth: 420 };

const EMPTY = { kind: 'incident', date: '', title: '', note: '', document: '', private: false, basis: '', dueDate: '', source: '', checkedOn: '', disputed: false };

function toEntry(form, id) {
  const e = {
    id,
    kind: form.kind,
    date: form.date,
    title: form.title.trim(),
    note: form.note.trim(),
    document: form.document.trim(),
    private: form.private,
  };
  if (form.basis) {
    e.deadline = { basis: form.basis, dueDate: form.dueDate, source: form.source.trim(), checkedOn: form.checkedOn, disputed: form.disputed };
  }
  return e;
}

function saveFile(name, text, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function CaseTimelinePage({ today = new Date().toISOString().slice(0, 10), initialEntries = [] }) {
  const [entries, setEntries] = useState(initialEntries);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState([]);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [pass, setPass] = useState('');
  const [message, setMessage] = useState('');
  const set = (k, v) => setForm({ ...form, [k]: v });

  const add = (e) => {
    e.preventDefault();
    const next = toEntry(form, entries.reduce((n, x) => Math.max(n, x.id), 0) + 1);
    const problems = validateEntry(next);
    setErrors(problems);
    if (problems.length) return;
    setEntries([...entries, next]);
    setForm({ ...EMPTY, kind: form.kind });
  };

  const attention = attentionList(entries, today);
  const sorted = sortEntries(entries);

  const exportEncrypted = async () => {
    try {
      saveFile('case-timeline.encrypted.json', await encryptEntries(entries, pass), 'application/json');
      setMessage('Encrypted file downloaded. Keep the passphrase safe: without it the file cannot be opened.');
    } catch (err) {
      setMessage(err.message);
    }
  };
  const importEncrypted = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setEntries(await decryptEntries(await file.text(), pass));
      setMessage('Timeline opened. It is held only in this page until you close it.');
    } catch (err) {
      setMessage(err.message);
    }
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <p><Link to="/learn">All learning tools</Link></p>
        <h1>Case timeline and deadline organiser</h1>
        <p>Keep a private list of what happened, what was sent, and what you were told, in date order. Then make a brief and a document index to take to a lawyer or legal aid.</p>

        <div style={note} role="note">
          <strong>If someone is in danger right now,</strong> call 112 (the national emergency number) first.
        </div>
        <div style={note} role="note">
          <strong>Please read.</strong> {NO_CALCULATION_NOTE} This page is not legal advice. Your entries stay in this page only: they are not saved, not sent anywhere and disappear when you close or reload it. Save an encrypted file if you want to keep them.
        </div>

        {attention.length > 0 && (
          <section aria-labelledby="tl-attention" style={{ ...box, borderColor: '#b45309' }}>
            <h2 id="tl-attention" style={{ fontSize: '1.05rem', marginTop: 0 }}>Needs attention now</h2>
            <p>{HELP_LINE}</p>
            <ul style={{ paddingLeft: '1.25em' }}>
              {attention.map(({ entry, status }) => (
                <li key={entry.id}>{entry.date} {entry.title}: {status.text}</li>
              ))}
            </ul>
          </section>
        )}

        <form onSubmit={add} noValidate aria-labelledby="tl-add">
          <h2 id="tl-add" style={{ fontSize: '1.1rem' }}>Add an event</h2>
          <p>Use only what you are comfortable keeping. Mark an entry private to leave it out of the brief.</p>
          <label style={field}>What kind of event?
            <select style={input} value={form.kind} onChange={(e) => set('kind', e.target.value)}>
              {Object.entries(ENTRY_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          <label style={field}>Date of the event
            <input style={input} type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />
          </label>
          <label style={field}>Short title
            <input style={input} type="text" maxLength={120} value={form.title} onChange={(e) => set('title', e.target.value)} />
          </label>
          <label style={field}>Note (optional, kept out of the brief unless you choose to include notes)
            <textarea style={input} rows={3} maxLength={600} value={form.note} onChange={(e) => set('note', e.target.value)} />
          </label>
          <label style={field}>Document name (optional), for the document index
            <input style={input} type="text" value={form.document} onChange={(e) => set('document', e.target.value)} />
          </label>
          <label style={{ display: 'block', margin: '0.6rem 0' }}>
            <input type="checkbox" checked={form.private} onChange={(e) => set('private', e.target.checked)} /> Private: leave this out of the brief and index
          </label>

          <fieldset style={{ ...box }}>
            <legend>Is there a due date attached to this? (optional)</legend>
            <label style={field}>Where does the due date come from?
              <select style={input} value={form.basis} onChange={(e) => set('basis', e.target.value)}>
                <option value="">No due date</option>
                {Object.entries(DEADLINE_BASIS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            {form.basis && form.basis !== 'unknown' && (
              <>
                <label style={field}>Due date
                  <input style={input} type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
                </label>
                {form.basis !== 'mine' && (
                  <label style={field}>Exactly where is it written, or who told you?
                    <input style={input} type="text" value={form.source} onChange={(e) => set('source', e.target.value)} />
                  </label>
                )}
                {form.basis === 'statute' && (
                  <label style={field}>Date this was confirmed to you
                    <input style={input} type="date" value={form.checkedOn} onChange={(e) => set('checkedOn', e.target.value)} />
                  </label>
                )}
                <label style={{ display: 'block' }}>
                  <input type="checkbox" checked={form.disputed} onChange={(e) => set('disputed', e.target.checked)} /> This date is disputed
                </label>
              </>
            )}
          </fieldset>

          {errors.length > 0 && (
            <div role="alert" style={{ ...box, borderColor: '#b91c1c' }}>
              <strong>Please fix:</strong>
              <ul style={{ paddingLeft: '1.25em', margin: '0.25rem 0 0' }}>{errors.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          <button type="submit" className="btn btn-primary">Add to timeline</button>
        </form>

        <section aria-labelledby="tl-list">
          <h2 id="tl-list" style={{ fontSize: '1.1rem' }}>Timeline ({entries.length})</h2>
          {entries.length === 0 && <p>Nothing added yet.</p>}
          <ol style={{ paddingLeft: '1.25em' }}>
            {sorted.map((e) => {
              const s = deadlineStatus(e, today);
              return (
                <li key={e.id} style={{ margin: '0.6rem 0' }}>
                  <strong>{e.date}</strong> {ENTRY_KINDS[e.kind]}: {e.title} {e.private && <em>(private)</em>}
                  {e.document && <div>Document: {e.document}</div>}
                  {s && <div>{s.text} {s.advice}</div>}
                  <button type="button" className="btn btn-secondary" onClick={() => setEntries(entries.filter((x) => x.id !== e.id))} aria-label={`Remove: ${e.title}`}>Remove</button>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="tl-out">
          <h2 id="tl-out" style={{ fontSize: '1.1rem' }}>Brief, index and saving</h2>
          <label style={{ display: 'block' }}>
            <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} /> Include my notes in the brief
          </label>
          <p style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="button" className="btn btn-primary" disabled={entries.length === 0} onClick={() => saveFile('case-brief.txt', buildBrief(entries, { today, includeNotes }))}>Download brief</button>
            <button type="button" className="btn btn-secondary" disabled={entries.length === 0} onClick={() => saveFile('document-index.txt', buildDocumentIndex(entries))}>Download document index</button>
          </p>
          <label style={field}>Passphrase for an encrypted file (at least 8 characters; we cannot recover it)
            <input style={input} type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
          </label>
          <p style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <button type="button" className="btn btn-secondary" disabled={entries.length === 0} onClick={exportEncrypted}>Save encrypted file</button>
            <label>Open an encrypted file <input type="file" accept="application/json,.json" onChange={importEncrypted} /></label>
          </p>
          <p>
            <button type="button" className="btn btn-secondary" onClick={() => { setEntries([]); setMessage('Everything was cleared from this page.'); }}>Clear everything now</button>
          </p>
          <p role="status" aria-live="polite">{message}</p>
        </section>
      </div>
    </div>
  );
}
