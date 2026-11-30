import { useState } from 'react';
import {
  ROLES,
  classStatus,
  importRuns,
  loadLog,
  requestRetry,
  saveLog,
} from '../services/retentionVerificationService.js';

export default function RetentionVerificationPage() {
  const [loaded] = useState(() => loadLog());
  const [state, setState] = useState(loaded.state);
  const [role, setRole] = useState('viewer');
  const [text, setText] = useState('');
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);

  const apply = (result) => {
    const saved = saveLog(result.state);
    if (saved.ok) setState(result.state);
    setError(result.ok ? (saved.ok ? '' : saved.error) : result.error);
    return result.ok && saved.ok;
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 960 }}>
        <h1>Retention and deletion verification</h1>
        <p>
          Shows whether deletion jobs have reported, from counts you import. It does not run or delete
          anything, and an absent report is shown as a problem.
        </p>
        <label>
          Acting as
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {Object.keys(ROLES).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div style={{ overflowX: 'auto' }}>
          <table>
            <caption>Deletion jobs by data class</caption>
            <thead>
              <tr>
                {['Data class', 'Kept for', 'Expected every', 'Status', 'Last report', 'Succeeded', 'Failed', 'Deleted'].map(
                  (heading) => (
                    <th key={heading} scope="col">
                      {heading}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {classStatus(state).map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.title}</th>
                  <td>{row.keepDays} days</td>
                  <td>{row.runEveryDays} day(s)</td>
                  <td>
                    {row.status}
                    {row.unresolved.map((run) => (
                      <div key={run.id}>
                        {run.id}: {run.failed} failed{' '}
                        {state.retries.includes(run.id) ? (
                          '(retry requested)'
                        ) : (
                          ROLES[role].includes('retry') && (
                            <button
                              type="button"
                              className="btn"
                              aria-label={`Request retry of ${run.id}`}
                              onClick={() => apply(requestRetry(state, run.id, role))}
                            >
                              Request retry
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </td>
                  <td>{row.lastRun || 'none'}</td>
                  <td>{row.successfulRuns}</td>
                  <td>{row.failedRuns}</td>
                  <td>{row.deleted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {ROLES[role].includes('import') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (apply(importRuns(state, text, role))) setText('');
            }}
          >
            <label>
              Run reports (JSON list with id, classId, finishedAt, deleted, failed, retryOf)
              <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <button type="submit" className="btn">
              Import runs
            </button>
          </form>
        )}

        <h2>Audit events</h2>
        {state.audit.length === 0 ? (
          <p>No events yet.</p>
        ) : (
          <ol>
            {state.audit.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                {entry.at}: {entry.action} ({entry.detail})
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
