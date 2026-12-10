import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  KIND_LABEL,
  NOT_LEGAL_ADVICE,
  buildBrief,
  findGuide,
  latestVerified,
  loadGuides,
  longestPath,
  walk,
} from '../services/rightsGuideService.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const note = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };

function Sources({ guide }) {
  return (
    <section aria-labelledby="rg-sources">
      <h2 id="rg-sources" style={{ fontSize: '1.05rem' }}>Official sources</h2>
      <p>Jurisdiction: {guide.jurisdiction} Last verified: {latestVerified(guide)}.</p>
      <ul style={{ paddingLeft: '1.25em' }}>
        {guide.sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a> (checked {s.checkedOn})
          </li>
        ))}
      </ul>
      <p>{guide.reviewNote}</p>
    </section>
  );
}

function Result({ guide, node, answers, onBack, onRestart }) {
  const [ticked, setTicked] = useState({});
  const [copied, setCopied] = useState('');
  const brief = buildBrief(guide, answers);
  const heading = useRef(null);

  // The last question unmounts when the result appears, so move focus to the result heading.
  useEffect(() => {
    if (heading.current) heading.current.focus();
  }, []);

  const copy = async (what, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(`${what} copied`);
    } catch {
      setCopied('Copying is not available here. Select the text and copy it by hand.');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([brief], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${guide.slug}-notes.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <article aria-labelledby="rg-result">
      <h2 id="rg-result" ref={heading} tabIndex={-1}>{node.title}</h2>
      <p>{node.summary}</p>

      <h3>Provisions that may be relevant</h3>
      <p>These are starting points to ask a lawyer about. They are not a finding that any right was violated.</p>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {node.provisions.map((p) => (
          <li key={p.ref} style={box}>
            <strong>{p.ref}</strong> <span style={{ fontSize: '0.9rem' }}>({KIND_LABEL[p.kind]})</span>
            <p style={{ margin: '0.25rem 0' }}>{p.why}</p>
            <p style={{ margin: 0 }}><em>Limits and exceptions:</em> {p.limits}</p>
          </li>
        ))}
      </ul>

      <h3>What is still unknown</h3>
      <ul style={{ paddingLeft: '1.25em' }}>{node.unknowns.map((u) => <li key={u}>{u}</li>)}</ul>

      <h3>Steps</h3>
      <ol style={{ paddingLeft: '1.25em' }}>
        {node.steps.map((s, i) => (
          <li key={s.who + s.what} style={{ margin: '0.6rem 0' }}>
            <strong>{s.who}:</strong> {s.what}
            {s.documents && s.documents.length > 0 && (
              <fieldset style={{ border: 'none', padding: 0, margin: '0.4rem 0 0' }}>
                <legend style={{ fontSize: '0.9rem' }}>
                  Have ready ({s.documents.filter((_, k) => ticked[`${i}-${k}`]).length} of {s.documents.length}). Ticks are not saved.
                </legend>
                {s.documents.map((d, k) => (
                  <label key={d} style={{ display: 'block' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(ticked[`${i}-${k}`])}
                      onChange={(e) => setTicked({ ...ticked, [`${i}-${k}`]: e.target.checked })}
                    />{' '}
                    {d}
                  </label>
                ))}
              </fieldset>
            )}
          </li>
        ))}
      </ol>

      <h3>Keeping evidence safely</h3>
      <ul style={{ paddingLeft: '1.25em' }}>{node.evidence.map((e) => <li key={e}>{e}</li>)}</ul>

      <h3>If this does not resolve it</h3>
      <ol style={{ paddingLeft: '1.25em' }}>{node.escalation.map((e) => <li key={e}>{e}</li>)}</ol>

      {node.letter && (
        <section aria-labelledby="rg-letter">
          <h3 id="rg-letter">{node.letter.title}</h3>
          <p>Fill in the words in square brackets yourself, in your own copy. Nothing you type here is saved, and this page does not send it anywhere.</p>
          <div style={box}>
            {node.letter.paragraphs.map((p) => <p key={p} style={{ margin: '0.4rem 0' }}>{p}</p>)}
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => copy('Letter', node.letter.paragraphs.join('\n\n'))}>Copy the letter</button>
        </section>
      )}

      <div style={note} role="note">
        <strong>How sure is this guide?</strong> {node.uncertainty}
      </div>

      <p style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        <button type="button" className="btn btn-primary" onClick={() => copy('Notes', brief)}>Copy my notes</button>
        <button type="button" className="btn btn-secondary" onClick={download}>Download my notes (text file)</button>
        <button type="button" className="btn btn-secondary" onClick={onBack}>Change my last answer</button>
        <button type="button" className="btn btn-secondary" onClick={onRestart}>Start again</button>
      </p>
      <p role="status" aria-live="polite">{copied}</p>
      <p style={{ fontSize: '0.9rem' }}>The notes hold only the options you chose. They are preparation notes, not a petition or a legal opinion.</p>
    </article>
  );
}

export function RightsGuide({ guide }) {
  const [answers, setAnswers] = useState([]);
  const [picked, setPicked] = useState('');
  const heading = useRef(null);
  const { path, current, node, done } = walk(guide, answers);

  useEffect(() => {
    if (heading.current && answers.length > 0) heading.current.focus();
  }, [answers.length]);

  const submit = (e) => {
    e.preventDefault();
    if (!picked) return;
    setAnswers([...answers, { node: current, option: picked }]);
    setPicked('');
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <p><Link to="/learn/rights-guides">All rights guides</Link></p>
        <h1>{guide.title}</h1>
        <p>{guide.summary}</p>
        <div style={note} role="note">
          <strong>If someone is in danger right now:</strong> {guide.urgentNote}
        </div>
        <div style={note} role="note">
          <strong>Please read.</strong> {NOT_LEGAL_ADVICE} No account of what happened is asked for or stored: you only choose from the options.
        </div>

        {!done && node && (
          <form onSubmit={submit} aria-labelledby="rg-question">
            <h2 id="rg-question" ref={heading} tabIndex={-1} style={{ fontSize: '1.1rem' }}>
              Question {path.length + 1} of up to {longestPath(guide)}
            </h2>
            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 600 }}>{node.prompt}</legend>
              {node.help && <p style={{ margin: '0.25rem 0' }}>{node.help}</p>}
              {node.options.map((o) => (
                <label key={o.id} style={{ display: 'block', margin: '0.5rem 0' }}>
                  <input type="radio" name={`rg-${current}`} value={o.id} checked={picked === o.id} onChange={() => setPicked(o.id)} />{' '}
                  {o.label}
                </label>
              ))}
            </fieldset>
            <p style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="submit" className="btn btn-primary" disabled={!picked}>Next</button>
              {answers.length > 0 && (
                <button type="button" className="btn btn-secondary" onClick={() => { setAnswers(answers.slice(0, -1)); setPicked(''); }}>
                  Back
                </button>
              )}
            </p>
          </form>
        )}

        {done && (
          <Result
            guide={guide}
            node={node}
            answers={answers}
            onBack={() => setAnswers(answers.slice(0, -1))}
            onRestart={() => setAnswers([])}
          />
        )}

        <Sources guide={guide} />
      </div>
    </div>
  );
}

export function RightsGuideIndex({ guides }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <h1>Constitutional rights guides</h1>
        <p>{NOT_LEGAL_ADVICE}</p>
        {guides.length === 0 && <p>No guides are available yet.</p>}
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {guides.map((g) => (
            <li key={g.slug} style={box}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}><Link to={`/learn/rights-guides/${g.slug}`}>{g.title}</Link></h2>
              <p style={{ margin: '0.25rem 0 0' }}>{g.summary}</p>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem' }}>Last verified {latestVerified(g)}.</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function RightsGuidePage() {
  const { slug } = useParams();
  const guides = loadGuides();
  if (!slug) return <RightsGuideIndex guides={guides} />;
  const guide = findGuide(slug, guides);
  if (!guide) {
    return (
      <div className="section">
        <div className="container">
          <h1>Guide not found</h1>
          <p><Link to="/learn/rights-guides">See all rights guides</Link></p>
        </div>
      </div>
    );
  }
  return <RightsGuide key={guide.slug} guide={guide} />;
}
