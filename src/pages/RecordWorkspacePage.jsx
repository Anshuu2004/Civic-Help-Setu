import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  FINDING_LABEL,
  NOT_ADVICE,
  STATE_LABEL,
  addRecord,
  analyseRecords,
  buildChronology,
  buildPacket,
  buildRecord,
  clearState,
  compareRecords,
  displayValue,
  emptyState,
  fieldStates,
  findWorkspace,
  latestCheck,
  loadExample,
  localToday,
  loadState,
  loadWorkspaces,
  packetFileName,
  provenanceLabel,
  recordTitle,
  recordToInput,
  removeRecord,
  saveState,
  updateRecord,
} from '../services/recordWorkspaceService.js';
import { prepareEvidence } from '../services/recordWorkspaceEvidence.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const note = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };
const row = { display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' };
const small = { fontSize: '0.9rem' };

/** "a bill", "an entry": the article for a record type, which a definition can override. */
function withArticle(type) {
  const word = type.label.toLowerCase();
  return `${type.article || (/^[aeiou]/.test(word) ? 'an' : 'a')} ${word}`;
}

function safeStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function RecordWorkspaceIndex({ workspaces = loadWorkspaces() }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Record workspaces</h1>
        <p>{NOT_ADVICE}</p>
        <p>Each workspace keeps your own copies of one kind of civic paperwork in order, shows the arithmetic it works out, and makes a packet you can print or save. Entries stay in this browser, and are kept only if you choose to.</p>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {workspaces.map((w) => (
            <li key={w.slug} style={box}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                <Link to={`/learn/workspaces/${w.slug}`}>{w.title}</Link>
              </h2>
              <p style={{ margin: '0.25rem 0 0' }}>{w.summary}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function FieldInput({ field, value, onChange, error, idBase }) {
  const states = fieldStates(field);
  const id = `${idBase}-${field.id}`;
  const errId = `${id}-error`;
  const helpId = `${id}-help`;
  const describedBy = [field.help ? helpId : null, error ? errId : null].filter(Boolean).join(' ') || undefined;
  const state = value.state || 'value';
  const common = {
    id,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': describedBy,
    disabled: state !== 'value',
  };
  let input;
  if (field.kind === 'select' || field.kind === 'yesno') {
    const options = field.kind === 'yesno' ? [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] : field.options;
    input = (
      <select {...common} value={value.raw || ''} onChange={(e) => onChange({ ...value, raw: e.target.value })}>
        <option value="">Choose</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    );
  } else if (field.kind === 'longtext') {
    input = <textarea {...common} rows={3} value={value.raw || ''} onChange={(e) => onChange({ ...value, raw: e.target.value })} />;
  } else {
    const type = field.kind === 'date' ? 'date' : 'text';
    const inputMode = field.kind === 'number' || field.kind === 'money' ? 'decimal' : undefined;
    input = <input {...common} type={type} inputMode={inputMode} value={value.raw || ''} onChange={(e) => onChange({ ...value, raw: e.target.value })} />;
  }
  return (
    <div style={{ margin: '0.6rem 0' }}>
      <label htmlFor={id} style={{ display: 'block', fontWeight: 600 }}>
        {field.label}
        {field.kind === 'money' ? ' (₹)' : ''}
        {field.unit ? ` (${field.unit})` : ''}
      </label>
      {field.help && <p id={helpId} style={{ ...small, margin: '0.1rem 0' }}>{field.help}</p>}
      <div style={row}>
        {input}
        {states.length > 1 && (
          <select
            aria-label={`${field.label}: what the document shows`}
            value={state}
            onChange={(e) => onChange({ ...value, state: e.target.value })}
          >
            {states.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
          </select>
        )}
      </div>
      {error && <p id={errId} style={{ ...small, color: 'var(--danger, #b91c1c)', margin: '0.2rem 0' }}>{error}</p>}
    </div>
  );
}

function blankInput(ws, type) {
  const fields = {};
  for (const f of type.fields) fields[f.id] = { state: 'value', raw: '' };
  const allowed = type.provenance || ws.provenance.map((p) => p.id);
  return { fields, provenance: allowed[0] };
}

function RecordForm({ ws, type, initial, onSave, onCancel }) {
  const [input, setInput] = useState(initial || blankInput(ws, type));
  const [errors, setErrors] = useState({});
  const formRef = useRef(null);
  const idBase = `rw-${type.id}`;
  const allowed = type.provenance || ws.provenance.map((p) => p.id);

  const submit = (e) => {
    e.preventDefault();
    const { record, errors: errs } = buildRecord(ws, type.id, input);
    if (!record) {
      setErrors(errs);
      // Move focus to the first field that needs attention.
      const first = Object.keys(errs)[0];
      const el = formRef.current && formRef.current.querySelector(`#${idBase}-${first}`);
      if (el) el.focus();
      return;
    }
    setErrors({});
    onSave(record);
  };

  const count = Object.keys(errors).length;
  return (
    <form ref={formRef} onSubmit={submit} noValidate style={box}>
      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 700 }}>{initial ? `Edit ${type.label.toLowerCase()}` : `Add ${withArticle(type)}`}</legend>
        {count > 0 && (
          <p role="alert" style={{ color: 'var(--danger, #b91c1c)' }}>
            {count === 1 ? '1 entry needs attention.' : `${count} entries need attention.`} Nothing was saved.
          </p>
        )}
        <div style={{ margin: '0.6rem 0' }}>
          <label htmlFor={`${idBase}-provenance`} style={{ display: 'block', fontWeight: 600 }}>Where does this information come from?</label>
          <select
            id={`${idBase}-provenance`}
            value={input.provenance}
            onChange={(e) => setInput({ ...input, provenance: e.target.value })}
            aria-invalid={errors.provenance ? 'true' : undefined}
          >
            {allowed.map((p) => <option key={p} value={p}>{provenanceLabel(ws, p)}</option>)}
          </select>
        </div>
        {type.fields.map((f) => (
          <FieldInput
            key={f.id}
            field={f}
            idBase={idBase}
            value={input.fields[f.id] || { state: 'value', raw: '' }}
            error={errors[f.id]}
            onChange={(v) => setInput({ ...input, fields: { ...input.fields, [f.id]: v } })}
          />
        ))}
      </fieldset>
      <div style={row}>
        <button type="submit" className="btn btn-primary">{initial ? 'Save changes' : `Add ${type.label.toLowerCase()}`}</button>
        <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function RecordList({ ws, type, records, onEdit, onRemove }) {
  if (!records.length) return <p>No {type.plural || `${type.label.toLowerCase()}s`} yet.</p>;
  return (
    <ul style={{ listStyle: 'none', padding: 0 }}>
      {records.map((r) => (
        <li key={r.id} style={box}>
          <h4 style={{ margin: 0 }}>{recordTitle(ws, r)}</h4>
          <p style={{ ...small, margin: '0.2rem 0' }}>Source: {provenanceLabel(ws, r.provenance)}</p>
          <dl style={{ margin: '0.4rem 0', display: 'grid', gridTemplateColumns: 'minmax(8rem, 40%) 1fr', gap: '0.15rem 0.75rem' }}>
            {type.fields.map((f) => (
              <div key={f.id} style={{ display: 'contents' }}>
                <dt style={small}>{f.label}</dt>
                <dd style={{ ...small, margin: 0 }}>{displayValue(f, r.values[f.id])}</dd>
              </div>
            ))}
          </dl>
          <div style={row}>
            <button type="button" className="btn btn-outline" onClick={() => onEdit(r)}>Edit<span className="sr-only"> {recordTitle(ws, r)}</span></button>
            <button type="button" className="btn btn-outline" onClick={() => onRemove(r)}>Remove<span className="sr-only"> {recordTitle(ws, r)}</span></button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Compare({ ws, type, records }) {
  const [a, setA] = useState(records[0] ? records[0].id : '');
  const [b, setB] = useState(records[1] ? records[1].id : '');
  const ra = records.find((r) => r.id === a);
  const rb = records.find((r) => r.id === b);
  const rows = ra && rb && ra.id !== rb.id ? compareRecords(ws, ra, rb) : [];
  const idA = `rw-compare-${type.id}-a`;
  const idB = `rw-compare-${type.id}-b`;
  return (
    <section aria-labelledby={`rw-compare-${type.id}`} style={note}>
      <h4 id={`rw-compare-${type.id}`} style={{ marginTop: 0 }}>Compare two {type.plural || `${type.label.toLowerCase()}s`}</h4>
      <p style={small}>{type.compareNote || 'Differences are shown as arithmetic only. A difference is not a finding that either record is wrong.'}</p>
      <div style={row}>
        <label htmlFor={idA}>Earlier</label>
        <select id={idA} value={a} onChange={(e) => setA(e.target.value)}>
          {records.map((r) => <option key={r.id} value={r.id}>{recordTitle(ws, r)}</option>)}
        </select>
        <label htmlFor={idB}>Later</label>
        <select id={idB} value={b} onChange={(e) => setB(e.target.value)}>
          {records.map((r) => <option key={r.id} value={r.id}>{recordTitle(ws, r)}</option>)}
        </select>
      </div>
      {rows.length > 0 ? (
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '0.5rem' }}>
          <caption className="sr-only">Field by field comparison</caption>
          <thead>
            <tr><th scope="col" style={{ textAlign: 'left' }}>Field</th><th scope="col" style={{ textAlign: 'left' }}>Earlier</th><th scope="col" style={{ textAlign: 'left' }}>Later</th><th scope="col" style={{ textAlign: 'left' }}>Change</th></tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.field}>
                <th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{x.label}</th>
                <td>{x.before}</td>
                <td>{x.after}</td>
                <td>{x.delta || x.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p style={small}>Choose two different records to compare.</p>
      )}
    </section>
  );
}

function Questions({ ws, answers, setAnswers }) {
  const result = ws.route(answers);
  return (
    <section aria-labelledby="rw-questions">
      <h2 id="rw-questions">{ws.questionsTitle || 'Which route may apply'}</h2>
      <p>{ws.questionsNote || 'Your answers stay on this page only and are never saved.'}</p>
      {ws.questions.map((q) => (
        <fieldset key={q.id} style={box}>
          <legend style={{ fontWeight: 600 }}>{q.text}</legend>
          {q.help && <p style={small}>{q.help}</p>}
          {q.options.map((o) => (
            <label key={o.id} style={{ display: 'block' }}>
              <input
                type="radio"
                name={`rw-q-${q.id}`}
                value={o.id}
                checked={answers[q.id] === o.id}
                onChange={() => setAnswers({ ...answers, [q.id]: o.id })}
              />{' '}
              {o.label}
            </label>
          ))}
        </fieldset>
      ))}
      {result && (
        <div style={note} role="status" aria-live="polite">
          <h3 style={{ marginTop: 0 }}>{result.title}</h3>
          <p>{result.text}</p>
          {result.reasons && result.reasons.length > 0 && (
            <ul style={{ paddingLeft: '1.25em' }}>{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          )}
          {result.uncertain && <p><strong>Not settled yet:</strong> some answers are missing or "not sure", so confirm this with the office named in the steps or a legal-aid clinic.</p>}
        </div>
      )}
    </section>
  );
}

function Evidence({ ws, evidence, setEvidence }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Object URLs for the cleaned copies: made when a photo is added, revoked when it leaves the list.
  const [tracked] = useState(() => new Set());

  useEffect(() => {
    const now = new Set(evidence.map((i) => i.url).filter(Boolean));
    for (const u of [...tracked]) {
      if (!now.has(u)) {
        URL.revokeObjectURL(u);
        tracked.delete(u);
      }
    }
    for (const u of now) tracked.add(u);
  }, [evidence, tracked]);
  useEffect(() => () => {
    for (const u of tracked) URL.revokeObjectURL(u);
    tracked.clear();
  }, [tracked]);

  const add = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    let list = evidence;
    const notes = [];
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const item = await prepareEvidence(bytes, file.name, { count: list.length });
        const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(new Blob([item.bytes], { type: item.type })) : null;
        list = [...list, { ...item, url, key: `${item.sha256}-${list.length}` }];
        notes.push(`${item.name} added. Removed: ${item.removed.length ? item.removed.join(', ') : 'no hidden details found'}.`);
      } catch (err) {
        notes.push(`${file.name}: ${err.message}`);
      }
    }
    setEvidence(list);
    setMessage(notes.join(' '));
    setBusy(false);
  };

  const remove = (item) => {
    setEvidence(evidence.filter((x) => x.key !== item.key));
    setMessage(`${item.name} removed.`);
  };

  return (
    <section aria-labelledby="rw-evidence">
      <h2 id="rw-evidence">Photos (optional)</h2>
      <p>{ws.evidenceNote || 'You can add photos as your own evidence. Hidden details such as GPS location and camera data are removed first.'} Photos stay in this page only: they are not saved, and they disappear when you leave. Download the cleaned copy to keep it.</p>
      <label htmlFor="rw-evidence-input" style={{ display: 'block', fontWeight: 600 }}>Add photos (JPEG, PNG or WebP)</label>
      <input id="rw-evidence-input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={add} disabled={busy} />
      <p role="status" aria-live="polite" style={small}>{busy ? 'Checking photos...' : message}</p>
      {evidence.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {evidence.map((item) => (
            <li key={item.key} style={box}>
              <strong>{item.name}</strong> ({Math.max(1, Math.round(item.size / 1024))} KB)
              <p style={{ ...small, margin: '0.2rem 0' }}>Removed: {item.removed.length ? item.removed.join(', ') : 'no hidden details found'}. SHA-256: <code style={{ wordBreak: 'break-all' }}>{item.sha256}</code></p>
              <div style={row}>
                {item.url && <a className="btn btn-outline" href={item.url} download={item.name}>Download cleaned copy<span className="sr-only"> of {item.name}</span></a>}
                <button type="button" className="btn btn-outline" onClick={() => remove(item)}>Remove<span className="sr-only"> {item.name}</span></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RecordWorkspace({ workspace: ws, storage = safeStorage(), today = localToday() }) {
  const initial = useMemo(() => loadState(ws, storage), [ws, storage]);
  const [state, setState] = useState(initial.state);
  const [keep, setKeep] = useState(initial.saved);
  const [status, setStatus] = useState(initial.notice);
  const [editing, setEditing] = useState(null); // { typeId, record|null }
  const [answers, setAnswers] = useState({});
  const [ticked, setTicked] = useState({});
  const [evidence, setEvidence] = useState([]);
  const [showPacket, setShowPacket] = useState(false);

  useEffect(() => {
    if (keep) saveState(ws, state, storage);
  }, [keep, state, ws, storage]);

  const findings = useMemo(() => analyseRecords(ws, state.records, { today }), [ws, state.records, today]);
  const chronology = useMemo(() => buildChronology(ws, state.records), [ws, state.records]);
  const routeResult = ws.questions ? ws.route(answers) : null;
  const packet = buildPacket(ws, state, { today, evidence, ticked, routeResult });

  const announce = (text) => setStatus(text);

  const save = (typeId, record) => {
    const type = ws.recordTypes.find((t) => t.id === typeId);
    if (editing && editing.record) {
      setState((s) => updateRecord(s, editing.record.id, record));
      announce(`${type.label} updated.`);
    } else {
      try {
        setState((s) => addRecord(s, record));
        announce(`${type.label} added.`);
      } catch (e) {
        announce(e.message);
      }
    }
    setEditing(null);
  };

  const remove = (r) => {
    setState((s) => removeRecord(s, r.id));
    announce(`${recordTitle(ws, r)} removed.`);
  };

  const toggleKeep = (on) => {
    setKeep(on);
    if (on) {
      saveState(ws, state, storage);
      announce('Your entries are now kept in this browser on this device. Photos are never kept.');
    } else {
      clearState(ws, storage);
      announce('Saved entries were removed from this device. What is on the page stays until you leave.');
    }
  };

  const eraseAll = () => {
    clearState(ws, storage);
    setKeep(false);
    setState(emptyState(ws));
    setAnswers({});
    setTicked({});
    setEvidence([]);
    setEditing(null);
    setShowPacket(false);
    announce('Everything on this page was erased.');
  };

  const quickExit = () => {
    eraseAll();
    window.location.replace(ws.quickExitUrl || 'https://www.google.com/');
  };

  const loadInvented = () => {
    const { state: ex } = loadExample(ws);
    setState(ex);
    announce(`Invented example loaded: ${ws.example.title}. Remove it before adding your own records.`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(packet);
      announce('Packet copied.');
    } catch {
      announce('Copying is not available here. Use "Show printable packet" and copy the text by hand.');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([packet], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = packetFileName(ws, today);
    a.click();
    URL.revokeObjectURL(url);
    announce('Packet downloaded as a text file.');
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 860 }}>
        <p><Link to="/learn/workspaces">All record workspaces</Link></p>
        <h1>{ws.title}</h1>
        <p>{ws.summary}</p>
        {ws.quickExit && (
          <p>
            <button type="button" className="btn btn-primary" onClick={quickExit}>Leave this page quickly</button>{' '}
            <span style={small}>Erases everything here and opens another site.</span>
          </p>
        )}
        <div style={note}>
          <p style={{ marginTop: 0 }}><strong>{NOT_ADVICE}</strong></p>
          {ws.urgentNote && <p>{ws.urgentNote}</p>}
          <p style={{ marginBottom: 0 }}>{ws.reviewNote}</p>
        </div>
        {ws.intro.map((p) => <p key={p}>{p}</p>)}

        <section aria-labelledby="rw-privacy" style={box}>
          <h2 id="rw-privacy" style={{ fontSize: '1.05rem', marginTop: 0 }}>Your entries</h2>
          {ws.persistence === 'device' ? (
            <label style={{ display: 'block' }}>
              <input type="checkbox" checked={keep} onChange={(e) => toggleKeep(e.target.checked)} /> Keep my entries in this browser on this device (off by default; photos are never kept)
            </label>
          ) : (
            <p style={{ margin: 0 }}>Nothing you enter here is saved anywhere. Leaving or closing the page erases it.</p>
          )}
          <div style={{ ...row, marginTop: '0.5rem' }}>
            <button type="button" className="btn btn-outline" onClick={eraseAll}>Erase everything on this page</button>
            {state.records.length === 0 && ws.example && (
              <button type="button" className="btn btn-outline" onClick={loadInvented}>Try it with an invented example</button>
            )}
          </div>
          <p role="status" aria-live="polite" style={{ ...small, margin: '0.5rem 0 0' }}>{status}</p>
        </section>

        {ws.questions && <Questions ws={ws} answers={answers} setAnswers={setAnswers} />}

        {(ws.sections || []).map((s) => (
          <section key={s.id} aria-labelledby={`rw-sec-${s.id}`}>
            <h2 id={`rw-sec-${s.id}`}>{s.title}</h2>
            {s.paragraphs.map((p) => <p key={p}>{p}</p>)}
            {s.items && <ul style={{ paddingLeft: '1.25em' }}>{s.items.map((i) => <li key={i}>{i}</li>)}</ul>}
          </section>
        ))}

        {ws.glossary && ws.glossary.length > 0 && (
          <details style={box}>
            <summary><strong>Words used here</strong></summary>
            <dl>
              {ws.glossary.map((g) => (
                <div key={g.term} style={{ margin: '0.4rem 0' }}>
                  <dt style={{ fontWeight: 600 }}>{g.term}{g.also ? <span style={small}> ({g.also})</span> : null}</dt>
                  <dd style={{ margin: '0 0 0 1rem' }}>{g.meaning}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        <section aria-labelledby="rw-steps">
          <h2 id="rw-steps">Steps and who to approach</h2>
          <ol style={{ paddingLeft: '1.25em' }}>
            {ws.steps.map((s) => (
              <li key={s.title} style={{ margin: '0.6rem 0' }}>
                <strong>{s.title}:</strong> {s.what}{s.who ? ` (${s.who})` : ''}
                <span style={{ ...small, display: 'block' }}>
                  Source: {s.sources.map((id) => ws.sources.find((x) => x.id === id)).filter(Boolean).map((x, i) => (
                    <span key={x.id}>{i > 0 ? '; ' : ''}<a href={x.url} rel="noopener noreferrer" target="_blank">{x.label}</a></span>
                  ))}
                </span>
              </li>
            ))}
          </ol>
        </section>

        {(ws.checklists || []).length > 0 && (
          <section aria-labelledby="rw-checklists">
            <h2 id="rw-checklists">Document checklist</h2>
            <p style={small}>Ticks stay on this page only. You never need to upload these documents here.</p>
            {ws.checklists.map((c) => (
              <fieldset key={c.id} style={box}>
                <legend style={{ fontWeight: 600 }}>
                  {c.title} ({c.items.filter((_, k) => ticked[`${c.id}-${k}`]).length} of {c.items.length})
                </legend>
                {c.note && <p style={small}>{c.note}</p>}
                {c.items.map((item, k) => (
                  <label key={item} style={{ display: 'block' }}>
                    <input type="checkbox" checked={Boolean(ticked[`${c.id}-${k}`])} onChange={(e) => setTicked({ ...ticked, [`${c.id}-${k}`]: e.target.checked })} /> {item}
                  </label>
                ))}
              </fieldset>
            ))}
          </section>
        )}

        <section aria-labelledby="rw-records">
          <h2 id="rw-records">Your records</h2>
          {ws.recordTypes.map((type) => {
            const list = state.records.filter((r) => r.type === type.id);
            const isEditing = editing && editing.typeId === type.id;
            return (
              <section key={type.id} aria-labelledby={`rw-type-${type.id}`}>
                <h3 id={`rw-type-${type.id}`}>{type.plural ? type.plural.replace(/^./, (c) => c.toUpperCase()) : `${type.label}s`}</h3>
                {type.description && <p style={small}>{type.description}</p>}
                {!isEditing && <RecordList ws={ws} type={type} records={list} onEdit={(r) => setEditing({ typeId: type.id, record: r })} onRemove={remove} />}
                {isEditing ? (
                  <RecordForm
                    key={editing.record ? editing.record.id : 'new'}
                    ws={ws}
                    type={type}
                    initial={editing.record ? recordToInput(ws, editing.record) : null}
                    onSave={(rec) => save(type.id, rec)}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <button type="button" className="btn btn-outline" onClick={() => setEditing({ typeId: type.id, record: null })}>
                    Add {withArticle(type)}
                  </button>
                )}
                {type.compare && list.length >= 2 && !isEditing && <Compare ws={ws} type={type} records={list} />}
              </section>
            );
          })}
        </section>

        <section aria-labelledby="rw-findings">
          <h2 id="rw-findings">Calculations and points to check</h2>
          <p style={small}>{ws.findingsNote || 'Worked out only from the values you entered. They are preparation aids, not a finding that anyone made a mistake.'}</p>
          <div aria-live="polite">
            {findings.length === 0 ? (
              <p>Add records to see the calculations.</p>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0 }}>
                {findings.map((f) => (
                  <li key={f.id} style={f.level === 'check' ? note : box}>
                    <strong>{FINDING_LABEL[f.level]}:</strong> {f.text}
                    {f.calculation.length > 0 && (
                      <ul style={{ ...small, paddingLeft: '1.25em', margin: '0.3rem 0 0', fontFamily: 'var(--font-mono, monospace)' }}>
                        {f.calculation.map((c) => <li key={c}>{c}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-labelledby="rw-chronology">
          <h2 id="rw-chronology">Chronology</h2>
          {chronology.dated.length === 0 && chronology.undated.length === 0 ? (
            <p>No dated records yet.</p>
          ) : (
            <>
              <ol style={{ paddingLeft: '1.25em' }}>
                {chronology.dated.map((e) => <li key={`${e.recordId}-${e.label}`}><time dateTime={e.date}>{e.date}</time>: {e.label} <span style={small}>({e.source})</span></li>)}
              </ol>
              {chronology.undated.length > 0 && (
                <>
                  <h3 style={{ fontSize: '1rem' }}>Without a known date</h3>
                  <ul style={{ paddingLeft: '1.25em' }}>{chronology.undated.map((e) => <li key={`${e.recordId}-${e.label}`}>{e.label} <span style={small}>({e.state})</span></li>)}</ul>
                </>
              )}
            </>
          )}
        </section>

        {ws.evidence && <Evidence ws={ws} evidence={evidence} setEvidence={setEvidence} />}

        <section aria-labelledby="rw-export">
          <h2 id="rw-export">Print or save a packet</h2>
          <p>The packet holds your records, the chronology, the calculations, the checklist, a list of photos (names and checksums only) and the sources. {ws.exportNote || ''}</p>
          <div style={row}>
            <button type="button" className="btn btn-outline" onClick={copy}>Copy packet</button>
            <button type="button" className="btn btn-outline" onClick={download}>Download packet (.txt)</button>
            <button type="button" className="btn btn-outline" aria-expanded={showPacket} aria-controls="rw-packet" onClick={() => setShowPacket(!showPacket)}>
              {showPacket ? 'Hide printable packet' : 'Show printable packet'}
            </button>
            {showPacket && <button type="button" className="btn btn-outline" onClick={() => window.print()}>Print</button>}
          </div>
          {showPacket && (
            <pre id="rw-packet" tabIndex={0} aria-label="Printable packet" style={{ ...box, whiteSpace: 'pre-wrap', fontSize: '0.85rem' }}>{packet}</pre>
          )}
        </section>

        <section aria-labelledby="rw-sources">
          <h2 id="rw-sources" style={{ fontSize: '1.05rem' }}>Official sources</h2>
          <p>Jurisdiction: {ws.jurisdiction} Last checked: {latestCheck(ws)}.</p>
          <ul style={{ paddingLeft: '1.25em' }}>
            {ws.sources.map((s) => (
              <li key={s.id}>
                <a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a> (checked {s.checkedOn}). {s.covers}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

export default function RecordWorkspacePage() {
  const { slug } = useParams();
  const ws = slug ? findWorkspace(slug) : null;
  if (!slug) return <RecordWorkspaceIndex />;
  if (!ws) {
    return (
      <div className="section">
        <div className="container" style={{ maxWidth: 780 }}>
          <h1>Workspace not found</h1>
          <p><Link to="/learn/workspaces">See all record workspaces</Link></p>
        </div>
      </div>
    );
  }
  return <RecordWorkspace key={ws.slug} workspace={ws} />;
}
