import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  STATUS_GUIDE_SOURCE,
  STATUS_QUERY_MAX_LENGTH,
  explainStatus,
  listApplicationStatuses,
} from '../services/applicationStatusGuideService.js';

function StatusCard({ status }) {
  return (
    <article className="card" style={{ padding: '1rem', marginBottom: '0.75rem' }}>
      <h3 style={{ marginTop: 0 }}>{status.label}</h3>
      <p>{status.description}</p>
      <p>
        <strong>What it does not mean:</strong> {status.whatItDoesNotMean}
      </p>
      <p>
        <strong>What to do next:</strong> {status.nextSteps}
      </p>
    </article>
  );
}

export default function ApplicationStatusGuidePage() {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);

  const handleSubmit = (event) => {
    event.preventDefault();
    setResult(explainStatus(query));
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Application status guide</h1>
        <p>
          What each tracking status means, what it does not mean and what you can do next. These are
          Civic Help Setu statuses, not official government decisions.
        </p>
        <p>
          <Link to="/track">Track an application</Link>
        </p>

        <form onSubmit={handleSubmit} role="search">
          <label htmlFor="status-query">Status you see</label>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              id="status-query"
              type="text"
              value={query}
              maxLength={STATUS_QUERY_MAX_LENGTH}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="For example: Action Required"
            />
            <button type="submit" className="btn btn-primary">
              Explain
            </button>
          </div>
        </form>

        <div aria-live="polite">
          {result && !result.ok && <p role="alert">{result.error}</p>}
          {result?.ok && <StatusCard status={result.status} />}
        </div>

        <h2>All statuses</h2>
        {listApplicationStatuses().map((status) => (
          <StatusCard key={status.key} status={status} />
        ))}

        <p>
          <small>
            Source: {STATUS_GUIDE_SOURCE.name}. Last verified {STATUS_GUIDE_SOURCE.lastVerified}. No
            official government status list is included.
          </small>
        </p>
      </div>
    </div>
  );
}
