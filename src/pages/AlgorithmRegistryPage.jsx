import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ALGORITHM_REGISTRY } from '../data/algorithmRegistry.js';
import {
  IMPACT_LEVELS,
  OVERSIGHT_FIELDS,
  TEXT_FIELDS,
  latest,
  proposalText,
  reviewStatus,
} from '../services/algorithmRegistryService.js';

const STATUS = { current: 'Review current', 'due-soon': 'Review due soon', overdue: 'Review overdue' };
const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const EMPTY = { dataCategories: '', impact: '', reviewDate: '', oversight: {} };

export default function AlgorithmRegistryPage({
  registry = ALGORITHM_REGISTRY,
  today = new Date().toISOString().slice(0, 10),
}) {
  const [filter, setFilter] = useState('all');
  const [draft, setDraft] = useState(EMPTY);
  const [result, setResult] = useState(null);
  const shown = registry.filter((tool) => filter === 'all' || latest(tool).entry.impact === filter);

  const set = (id, value) => {
    setDraft({ ...draft, [id]: value });
    setResult(null);
  };
  const check = (event) => {
    event.preventDefault();
    const dataCategories = draft.dataCategories.split(',').map((item) => item.trim()).filter(Boolean);
    setResult(proposalText({ ...draft, dataCategories }, today));
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Algorithm transparency registry</h1>
        <p>What each listed automated tool does, what it uses, where it falls short and who answers for it.</p>

        <label htmlFor="impact-filter">Show tools</label>
        <select id="impact-filter" value={filter} onChange={(e) => setFilter(e.target.value)} style={field}>
          <option value="all">All impact levels</option>
          {IMPACT_LEVELS.map((level) => (
            <option key={level.id} value={level.id}>{level.label}</option>
          ))}
        </select>

        <p role="status">{shown.length ? `${shown.length} listed.` : 'No tools are listed for this impact level.'}</p>
        {shown.map((tool) => {
          const { entry, version } = latest(tool);
          return (
            <article key={tool.id} aria-labelledby={`tool-${tool.id}`}>
              <h2 id={`tool-${tool.id}`}>{entry.name}</h2>
              <p>
                <strong>{STATUS[reviewStatus(entry, today)]}</strong> (next review {entry.reviewDate}). Version {version},{' '}
                {entry.impact} impact.
              </p>
              <dl>
                {TEXT_FIELDS.slice(1).map(({ id }) => (
                  <div key={id}>
                    <dt>{id[0].toUpperCase() + id.slice(1)}</dt>
                    <dd>{entry[id]}</dd>
                  </div>
                ))}
                <div>
                  <dt>Data categories</dt>
                  <dd>{entry.dataCategories.join(', ')}</dd>
                </div>
                {entry.impact === 'high' &&
                  OVERSIGHT_FIELDS.map(({ id, label }) => (
                    <div key={id}>
                      <dt>{label}</dt>
                      <dd>{entry.oversight?.[id] || 'Not recorded'}</dd>
                    </div>
                  ))}
              </dl>
              {entry.claims?.length > 0 && (
                <ul>
                  {entry.claims.map((claim) => (
                    <li key={claim.text}>
                      {claim.text} (measured {claim.measuredOn},{' '}
                      <a href={claim.evidenceUrl} rel="noreferrer">evidence</a>)
                    </li>
                  ))}
                </ul>
              )}
              <details>
                <summary>Version history</summary>
                <ol>
                  {tool.versions.map((item) => (
                    <li key={item.version} value={item.version}>
                      {item.date}: {item.note} Changed: {item.changed.join(', ')}.
                    </li>
                  ))}
                </ol>
              </details>
            </article>
          );
        })}

        <h2>Draft an entry</h2>
        <p>The draft stays in this page. Nothing is published or sent; a reviewer has to add it to the registry.</p>
        <form onSubmit={check} noValidate>
          {TEXT_FIELDS.map(({ id, label }) => (
            <label key={id} style={{ display: 'block' }}>
              {label}
              <textarea name={id} rows={2} value={draft[id] || ''} onChange={(e) => set(id, e.target.value)} style={field} />
            </label>
          ))}
          <label style={{ display: 'block' }}>
            Data categories (comma separated)
            <input name="dataCategories" value={draft.dataCategories} onChange={(e) => set('dataCategories', e.target.value)} style={field} />
          </label>
          <label style={{ display: 'block' }}>
            Impact
            <select name="impact" value={draft.impact} onChange={(e) => set('impact', e.target.value)} style={field}>
              <option value="">Choose one</option>
              {IMPACT_LEVELS.map((level) => (
                <option key={level.id} value={level.id}>{level.label}</option>
              ))}
            </select>
          </label>
          {draft.impact === 'high' &&
            OVERSIGHT_FIELDS.map(({ id, label }) => (
              <label key={id} style={{ display: 'block' }}>
                {label}
                <textarea
                  name={id}
                  rows={2}
                  value={draft.oversight[id] || ''}
                  onChange={(e) => set('oversight', { ...draft.oversight, [id]: e.target.value })}
                  style={field}
                />
              </label>
            ))}
          <label style={{ display: 'block' }}>
            Next review date
            <input type="date" name="reviewDate" value={draft.reviewDate} onChange={(e) => set('reviewDate', e.target.value)} style={field} />
          </label>
          <button type="submit" className="btn">Check draft</button>
        </form>
        {result && !result.ok && (
          <ul role="alert">
            {result.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {result?.ok && (
          <label style={{ display: 'block' }}>
            Ready to send to a reviewer
            <textarea readOnly rows={10} value={result.text} style={field} />
          </label>
        )}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
