import { useState } from 'react';
import {
  CRITERIA,
  FLOWS,
  METHODS,
  NO_CLAIM_NOTICE,
  ROLES,
  addFinding,
  changeStatus,
  loadFindings,
  saveFindings,
  summarize,
} from '../services/accessibilityConformanceTrackerService.js';

const EMPTY = { criterion: CRITERIA[0].id, flow: FLOWS[0], method: 'manual', summary: '', evidence: '' };
const ACTIONS = { open: ['fix'], fixed: ['verify', 'reopen'], verified: ['reopen'] };
const LABELS = { fix: 'Mark fixed', verify: 'Verify by hand', reopen: 'Reopen' };

export default function AccessibilityConformanceTrackerPage() {
  const [loaded] = useState(() => loadFindings());
  const [findings, setFindings] = useState(loaded.findings);
  const [role, setRole] = useState('viewer');
  const [draft, setDraft] = useState(EMPTY);
  const [notes, setNotes] = useState({});
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);
  const totals = summarize(findings);

  const apply = (result) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    const saved = saveFindings(result.findings);
    setError(saved.ok ? '' : saved.error);
    if (saved.ok) setFindings(result.findings);
    return saved.ok;
  };

  const select = (key, label, options) => (
    <label>
      {label}
      <select value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}>
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <h1>Accessibility conformance tracker</h1>
        <p>{NO_CLAIM_NOTICE}</p>
        <p aria-live="polite">
          <strong>
            {totals.open} open, {totals.fixed} fixed awaiting check, {totals.verified} verified.{' '}
            {totals.criteriaWithoutRecords} listed criteria have no record.
          </strong>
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

        {ROLES[role].includes('add') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (apply(addFinding(findings, draft, role))) setDraft(EMPTY);
            }}
            style={{ display: 'grid', gap: '0.75rem' }}
          >
            {select('criterion', 'WCAG criterion', CRITERIA.map((c) => [c.id, `${c.id} ${c.name} (${c.level})`]))}
            {select('flow', 'Flow', FLOWS.map((f) => [f, f]))}
            {select('method', 'Found by', METHODS.map((m) => [m, `${m} check`]))}
            <label>
              Defect
              <input value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} />
            </label>
            <label>
              Evidence
              <textarea value={draft.evidence} onChange={(e) => setDraft({ ...draft, evidence: e.target.value })} />
            </label>
            <button type="submit" className="btn">
              Add finding
            </button>
          </form>
        )}

        {findings.length === 0 ? (
          <p>No findings recorded. That does not mean there are no defects.</p>
        ) : (
          <ul>
            {findings.map((finding) => (
              <li key={finding.id}>
                <h2>{finding.summary}</h2>
                <p>
                  {finding.criterion} · {finding.flow} · found by {finding.method} check · {finding.status}
                </p>
                <ol>
                  {finding.history.map((entry, index) => (
                    <li key={`${entry.at}-${index}`}>
                      {entry.at.slice(0, 10)} {entry.status} ({entry.method}): {entry.note}
                    </li>
                  ))}
                </ol>
                {ACTIONS[finding.status].some((action) => ROLES[role].includes(action)) && (
                  <>
                    <label>
                      Note for {finding.summary}
                      <input
                        value={notes[finding.id] || ''}
                        onChange={(e) => setNotes({ ...notes, [finding.id]: e.target.value })}
                      />
                    </label>{' '}
                    {ACTIONS[finding.status]
                      .filter((action) => ROLES[role].includes(action))
                      .map((action) => (
                        <button
                          key={action}
                          type="button"
                          className="btn"
                          onClick={() => {
                            const options = { role, note: notes[finding.id] };
                            if (apply(changeStatus(findings, finding.id, action, options))) {
                              setNotes({ ...notes, [finding.id]: '' });
                            }
                          }}
                        >
                          {LABELS[action]}
                        </button>
                      ))}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
