import { useState } from 'react';
import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import {
  buildExplanationRecord,
  formatInput,
  inputLabel,
  saveExplanationRecord,
} from '../../services/eligibilityExplanationTrailService';

/**
 * Shows which rule set version and answers informed the wizard results, and lets the
 * person keep that as an explanation record on this device (#1912).
 */
export default function EligibilityExplanationRecordPanel({ evaluations, profile, applicantId }) {
  // Tied to the exact results it was made for, so a re-run offers a fresh record.
  const [outcome, setOutcome] = useState({ for: null });
  const current = outcome.for === evaluations ? outcome : null;
  const preview = buildExplanationRecord({ evaluations, profile, applicantId });

  const keep = () => {
    if (current?.ok) return;
    const built = buildExplanationRecord({ evaluations, profile, applicantId });
    const saved = built.ok ? saveExplanationRecord(built.record) : built;
    setOutcome({ for: evaluations, ok: saved.ok, error: saved.error });
  };

  return (
    <section
      aria-labelledby="explanation-record-heading"
      style={{
        padding: '1rem 1.15rem',
        borderRadius: '0.75rem',
        border: '1px solid var(--border-light)',
        background: 'var(--glass-bg)',
        fontSize: '0.85rem',
        lineHeight: 1.5,
        color: 'var(--text-secondary)',
        overflowWrap: 'anywhere',
      }}
    >
      <h3
        id="explanation-record-heading"
        style={{ margin: '0 0 0.35rem', fontSize: '1rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
      >
        <History size={16} aria-hidden="true" /> Explanation record
      </h3>
      <p style={{ margin: '0 0 0.6rem' }}>
        Each result comes from this checker&apos;s rule set for that scheme and only the answers listed below. Keep a
        record to see later which rules and answers were used. It stays in this browser and does not store your name,
        exact age, exact income or social category.
      </p>

      {preview.ok && (
        <details style={{ marginBottom: '0.75rem' }}>
          <summary style={{ cursor: 'pointer', color: 'var(--text-primary)', fontWeight: 600 }}>
            Rule versions and answers used
          </summary>
          <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
            {preview.record.results.map((result) => (
              <li key={result.schemeId} style={{ marginBottom: '0.35rem' }}>
                <strong style={{ color: 'var(--text-primary)' }}>{result.schemeName}</strong>:{' '}
                {result.ruleVersion ? `rule set v${result.ruleVersion}` : 'no versioned rule set'}. Answers used:{' '}
                {result.inputs.length
                  ? result.inputs.map((input) => `${inputLabel(input.key)} (${formatInput(input)})`).join(', ')
                  : 'none'}
                .
              </li>
            ))}
          </ul>
        </details>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={keep}
          aria-disabled={current?.ok ? 'true' : undefined}
          style={{ padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}
        >
          {current?.ok ? 'Record kept' : 'Keep explanation record'}
        </button>
        <Link to="/eligibility/explanation-trail" style={{ color: 'var(--accent-main)', fontWeight: 600 }}>
          Open explanation trail
        </Link>
      </div>
      <p role="status" style={{ margin: '0.5rem 0 0' }}>
        {current?.ok ? 'Explanation record kept on this device.' : ''}
      </p>
      {current && !current.ok && (
        <p role="alert" style={{ margin: '0.25rem 0 0', color: '#ef4444' }}>
          {current.error}
        </p>
      )}
    </section>
  );
}
