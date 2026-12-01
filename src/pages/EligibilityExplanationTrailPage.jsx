import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import OfficialGuidanceDisclaimer from '../components/eligibility/OfficialGuidanceDisclaimer';
import { ELIGIBILITY_RULE_VERSIONS } from '../data/eligibilityRuleVersions.js';
import { getActiveApplicantProfile, getApplicantProfiles } from '../services/applicantProfileService';
import { CRITERION_STATE_LABELS, RESULT_STATUS_LABELS } from '../services/eligibilityCriteria';
import {
  MAX_RECORDS_PER_APPLICANT,
  RETENTION_DAYS,
  clearExplanationRecords,
  deleteExplanationRecord,
  describeResult,
  exportExplanationRecords,
  formatInput,
  inputLabel,
  listExplanationRecords,
} from '../services/eligibilityExplanationTrailService';

const field = { display: 'block', width: '100%', maxWidth: 360, padding: '0.5em', margin: '0.25em 0 1em' };
const row = { display: 'flex', flexWrap: 'wrap', gap: '0.6rem', margin: '0 0 1rem' };
const term = { fontWeight: 600, marginTop: '0.5rem' };
const formatDate = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ResultDetails({ result, versions }) {
  const about = describeResult(result, versions);
  const rule =
    about.ruleState === 'unversioned'
      ? 'no versioned rule set'
      : `rule set v${result.ruleVersion}${about.ruleState === 'updated' ? `, now v${about.currentVersion}` : ''}`;

  return (
    <details style={{ margin: '0.5rem 0' }}>
      <summary style={{ cursor: 'pointer' }}>
        <strong>{result.schemeName}</strong>: {RESULT_STATUS_LABELS[result.status]} ({rule})
      </summary>
      <dl style={{ margin: '0.5rem 0 0 1rem' }}>
        {about.ruleState !== 'current' && (
          <>
            <dt style={term}>Rule changes since this record</dt>
            <dd>
              {about.ruleState === 'unversioned'
                ? 'This result has no rule version to compare, so treat it with extra care.'
                : 'Run the checker again for guidance under the current rules.'}
              {about.changesSince.length > 0 && (
                <ul>
                  {about.changesSince.map((entry) => (
                    <li key={entry.version}>
                      v{entry.version} ({entry.date}): {entry.note}
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </>
        )}
        <dt style={term}>Published source</dt>
        <dd>
          {result.source ? (
            <>
              <a href={result.source.url} target="_blank" rel="noopener noreferrer">
                {result.source.name}
              </a>
              {result.source.lastVerified && ` (last checked in this app on ${result.source.lastVerified})`}
            </>
          ) : (
            'No official source is listed in this app for this scheme. Check with the office before relying on it.'
          )}
        </dd>
        <dt style={term}>Criteria checked</dt>
        <dd>
          <ul>
            {result.criteria.map((criterion) => (
              <li key={criterion.id || criterion.label}>
                {criterion.label}: {CRITERION_STATE_LABELS[criterion.state]}
              </li>
            ))}
          </ul>
        </dd>
        <dt style={term}>Answers used</dt>
        <dd>
          {result.inputs.length ? (
            <ul>
              {result.inputs.map((input) => (
                <li key={input.key}>
                  {inputLabel(input.key)}: {formatInput(input)}
                </li>
              ))}
            </ul>
          ) : (
            'None recorded.'
          )}
        </dd>
        {(about.unknown.length > 0 || about.blankInputs.length > 0) && (
          <>
            <dt style={term}>Missing or not asked here</dt>
            <dd>{[...about.blankInputs, ...about.unknown].join('; ')}</dd>
          </>
        )}
        {about.confirm.length > 0 && (
          <>
            <dt style={term}>An office still has to confirm</dt>
            <dd>{about.confirm.join('; ')}</dd>
          </>
        )}
      </dl>
    </details>
  );
}

export default function EligibilityExplanationTrailPage({ versions = ELIGIBILITY_RULE_VERSIONS }) {
  const [profiles] = useState(() => getApplicantProfiles());
  const [applicantId, setApplicantId] = useState(() => getActiveApplicantProfile().id);
  const [records, setRecords] = useState(() => listExplanationRecords(applicantId));
  const [confirmClear, setConfirmClear] = useState(false);
  const [message, setMessage] = useState('');
  const statusRef = useRef(null);
  const name = profiles.find((profile) => profile.id === applicantId)?.name || 'this applicant';

  // After a delete the clicked button is gone, so focus moves to the status line.
  const refresh = (id, text, moveFocus = true) => {
    setRecords(listExplanationRecords(id));
    setMessage(text);
    setConfirmClear(false);
    if (moveFocus) statusRef.current?.focus();
  };

  const remove = (record) => {
    const result = deleteExplanationRecord(record.id, applicantId);
    refresh(applicantId, result.ok ? `Deleted the record from ${formatDate(record.recordedAt)}.` : result.error);
  };

  const clearAll = () => {
    const result = clearExplanationRecords(applicantId);
    refresh(applicantId, result.ok ? `Deleted ${plural(result.removed, 'record')}.` : result.error);
  };

  const download = () => {
    const blob = new Blob([exportExplanationRecords(applicantId)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `eligibility-explanation-trail-${applicantId}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setMessage(`Exported ${plural(records.length, 'record')}.`);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820, overflowWrap: 'anywhere' }}>
        <h1>Eligibility explanation trail</h1>
        <p>
          Records you kept from the eligibility checker. Each one shows the rule set version, the criteria checked and
          the answers that informed every scheme result, so you can see later why a scheme was or was not suggested.
        </p>
        <OfficialGuidanceDisclaimer compact />
        <p>
          Records stay in this browser. They hold the date, rule versions, criteria outcomes and which answers were
          used, never a name, exact age, exact income or social category. Records older than {RETENTION_DAYS} days are
          removed and only the newest {MAX_RECORDS_PER_APPLICANT} per applicant are kept.
        </p>

        <label htmlFor="trail-applicant">Applicant</label>
        <select
          id="trail-applicant"
          value={applicantId}
          onChange={(event) => {
            setApplicantId(event.target.value);
            refresh(event.target.value, '', false);
          }}
          style={field}
        >
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>

        <div style={row}>
          <button type="button" className="btn btn-secondary" onClick={download} disabled={records.length === 0}>
            Export as JSON
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirmClear(true)}
            disabled={records.length === 0}
            aria-expanded={confirmClear}
            aria-controls="trail-confirm-clear"
          >
            Delete all records
          </button>
        </div>
        {confirmClear && (
          <div id="trail-confirm-clear" role="group" aria-label="Confirm deleting all records" style={row}>
            <p style={{ margin: 0, flexBasis: '100%' }}>
              Delete all {plural(records.length, 'record')} for {name}? This cannot be undone.
            </p>
            <button type="button" className="btn btn-primary" onClick={clearAll}>
              Yes, delete all
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
          </div>
        )}

        <p role="status" ref={statusRef} tabIndex={-1}>
          {message ? `${message} ` : ''}
          {records.length ? `${plural(records.length, 'record')} for ${name}.` : `No records for ${name}.`}
        </p>

        {records.length === 0 && (
          <p>
            Run the <Link to="/eligibility">eligibility checker</Link> and choose Keep explanation record under the
            results.
          </p>
        )}

        {records.map((record) => {
          const updated = record.results.filter((result) => describeResult(result, versions).ruleState === 'updated');
          return (
            <article
              key={record.id}
              aria-labelledby={`trail-${record.id}`}
              style={{ padding: '1rem 0', borderTop: '1px solid var(--border-light)' }}
            >
              <h2 id={`trail-${record.id}`} style={{ fontSize: '1.15rem' }}>
                Checked on {formatDate(record.recordedAt)}
              </h2>
              {updated.length > 0 && (
                <p role="note">
                  <strong>Rules changed since this record</strong> for {plural(updated.length, 'scheme')}:{' '}
                  {updated.map((result) => result.schemeName).join(', ')}.
                </p>
              )}
              {record.results.map((result) => (
                <ResultDetails key={result.schemeId} result={result} versions={versions} />
              ))}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => remove(record)}
                aria-label={`Delete record from ${formatDate(record.recordedAt)}`}
              >
                Delete record
              </button>
            </article>
          );
        })}

        <p>
          <Link to="/eligibility">Back to the eligibility checker</Link>
        </p>
      </div>
    </div>
  );
}
