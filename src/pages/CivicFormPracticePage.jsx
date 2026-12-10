import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PRACTICE_NOTICE, checkForm, findForm, latestVerified, loadForms } from '../services/civicFormPracticeService.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const note = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };
const input = { display: 'block', width: '100%', maxWidth: 420 };

export function CivicFormPractice({ form }) {
  const [values, setValues] = useState({});
  const [shown, setShown] = useState({});
  const [stage, setStage] = useState('fill');
  const heading = useRef(null);
  const result = checkForm(form, values);
  const set = (id, v) => setValues({ ...values, [id]: v });

  useEffect(() => {
    if (heading.current && stage !== 'fill') heading.current.focus();
  }, [stage]);

  const review = (e) => {
    e.preventDefault();
    setShown(Object.fromEntries(form.fields.map((f) => [f.id, true])));
    setStage(result.ok ? 'review' : 'fill');
  };
  const reset = () => { setValues({}); setShown({}); setStage('fill'); };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <p><Link to="/learn/form-practice">All practice forms</Link></p>
        <h1>{form.title}</h1>
        <p>{form.summary}</p>
        <div style={note} role="note"><strong>Simulation only.</strong> {PRACTICE_NOTICE} {form.fictional}</div>
        <div style={note} role="note"><strong>Privacy caution.</strong> {form.privacyCaution}</div>

        <section aria-labelledby="persona" style={box}>
          <h2 id="persona" style={{ fontSize: '1.05rem', marginTop: 0 }}>Persona card (invented)</h2>
          <dl style={{ margin: 0 }}>
            {form.persona.map((f) => (
              <div key={f.id} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <dt style={{ fontWeight: 600 }}>{f.label}:</dt><dd style={{ margin: 0 }}>{f.value}</dd>
              </div>
            ))}
          </dl>
          <p style={{ marginBottom: 0 }}>Papers she has: {form.documents.map((d) => d.name).join('; ')}.</p>
        </section>

        {stage === 'fill' && (
          <form onSubmit={review} noValidate aria-labelledby="fill-heading">
            <h2 id="fill-heading" ref={heading} tabIndex={-1} style={{ fontSize: '1.1rem' }}>The practice form</h2>
            {Object.keys(shown).length > 0 && !result.ok && (
              <div role="alert" style={{ ...box, borderColor: '#b91c1c' }}>
                {Object.keys(result.errors).length} {Object.keys(result.errors).length === 1 ? 'field needs' : 'fields need'} fixing. Each one explains what to change. Fix them and try again.
              </div>
            )}
            {form.fields.map((f) => {
              const err = shown[f.id] ? result.errors[f.id] : null;
              const id = `ff-${f.id}`;
              return (
                <div key={f.id} style={{ margin: '0.9rem 0' }}>
                  <label htmlFor={id} style={{ fontWeight: 600 }}>{f.label}</label>
                  <div id={`${id}-hint`} style={{ fontSize: '0.9rem' }}>{f.hint}</div>
                  {f.type === 'select' || f.type === 'radio' ? (
                    <select id={id} style={input} value={values[f.id] || ''} aria-describedby={`${id}-hint`} aria-invalid={Boolean(err)} onChange={(e) => set(f.id, e.target.value)}>
                      <option value="">Choose one</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : f.type === 'attachment' ? (
                    <select id={id} style={input} value={values[f.id] || ''} aria-describedby={`${id}-hint`} aria-invalid={Boolean(err)} onChange={(e) => set(f.id, e.target.value)}>
                      <option value="">Choose a pretend file to attach</option>
                      {form.documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  ) : (
                    <input id={id} style={input} type={f.type === 'date' ? 'date' : 'text'} value={values[f.id] || ''} aria-describedby={`${id}-hint`} aria-invalid={Boolean(err)} onChange={(e) => set(f.id, e.target.value)} />
                  )}
                  {err && <div role="alert" style={{ color: '#b91c1c', marginTop: '0.25rem' }}>{err}</div>}
                </div>
              );
            })}
            <button type="submit" className="btn btn-primary">Review my practice form</button>
          </form>
        )}

        {stage === 'review' && (
          <section aria-labelledby="review-heading">
            <h2 id="review-heading" ref={heading} tabIndex={-1}>Review before the pretend submit</h2>
            <p>Read each answer against the persona card. On a real form, this is the moment to check names, dates and attachments.</p>
            <dl style={box}>
              {form.fields.map((f) => (
                <div key={f.id}><dt style={{ fontWeight: 600 }}>{f.label}</dt><dd>{f.type === 'attachment' ? form.documents.find((d) => d.id === values[f.id])?.name : values[f.id]}</dd></div>
              ))}
            </dl>
            <button type="button" className="btn btn-primary" onClick={() => setStage('done')}>Pretend submit</button>{' '}
            <button type="button" className="btn btn-secondary" onClick={() => setStage('fill')}>Go back and edit</button>
          </section>
        )}

        {stage === 'done' && (
          <section aria-labelledby="done-heading">
            <h2 id="done-heading" ref={heading} tabIndex={-1}>Practice complete</h2>
            <p role="status">Nothing was sent. This was a simulation, so no application exists and nobody received anything. To apply for real, use the official portal or office for your own State.</p>
            <h3 style={{ fontSize: '1rem' }}>Mistakes people often make</h3>
            <ul style={{ paddingLeft: '1.25em' }}>
              {form.fields.map((f) => <li key={f.id}><strong>{f.label}:</strong> {f.mistake}</li>)}
            </ul>
            <button type="button" className="btn btn-primary" onClick={reset}>Practise again (clears everything)</button>
          </section>
        )}

        <section aria-labelledby="ff-sources">
          <h2 id="ff-sources" style={{ fontSize: '1.05rem' }}>Official sources</h2>
          <p>Jurisdiction: {form.jurisdiction} Last verified: {latestVerified(form)}.</p>
          <ul style={{ paddingLeft: '1.25em' }}>
            {form.sources.map((s) => <li key={s.url}><a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a> (checked {s.checkedOn})</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function CivicFormPracticeIndex({ forms }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <h1>Form-filling practice</h1>
        <p>{PRACTICE_NOTICE}</p>
        {forms.length === 0 && <p>No practice forms are available yet.</p>}
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {forms.map((f) => (
            <li key={f.slug} style={box}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}><Link to={`/learn/form-practice/${f.slug}`}>{f.title}</Link></h2>
              <p style={{ margin: '0.25rem 0 0' }}>{f.summary}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function CivicFormPracticePage() {
  const { slug } = useParams();
  const forms = loadForms();
  if (!slug) return <CivicFormPracticeIndex forms={forms} />;
  const form = findForm(slug, forms);
  if (!form) {
    return <div className="section"><div className="container"><h1>Practice form not found</h1><p><Link to="/learn/form-practice">See all practice forms</Link></p></div></div>;
  }
  return <CivicFormPractice key={form.slug} form={form} />;
}
