import { useState } from 'react';
import { DEADLINE_RULES, calculateDeadline, parseHolidays } from '../services/applicationDeadlineRulesService.js';

export default function ApplicationDeadlineRulesPage() {
  const [ruleId, setRuleId] = useState(DEADLINE_RULES[0].id);
  const [startDate, setStartDate] = useState('');
  const [holidayText, setHolidayText] = useState('');
  const [graceDays, setGraceDays] = useState(0);

  const { holidays, invalid } = parseHolidays(holidayText);
  const result = startDate ? calculateDeadline(ruleId, { startDate, holidays, graceDays }) : null;

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Application deadline calculator</h1>
        <p>
          Works out a date from a cited rule and shows what it assumed. It is not legal advice. Nothing you
          enter is saved or sent.
        </p>
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <label>
            Rule
            <select value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
              {DEADLINE_RULES.map((rule) => (
                <option key={rule.id} value={rule.id}>
                  {rule.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            Local holidays (YYYY-MM-DD, separated by commas)
            <input value={holidayText} onChange={(e) => setHolidayText(e.target.value)} />
          </label>
          <label>
            Extra grace days
            <input type="number" min="0" max="365" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} />
          </label>
        </div>
        {invalid.length > 0 && <p role="alert">Ignored holiday entries: {invalid.join(', ')}</p>}

        <div aria-live="polite">
          {!result && <p>Enter a start date to see the deadline.</p>}
          {result && !result.ok && <p role="alert">{result.error}</p>}
          {result?.ok && (
            <>
              <h2>
                Due date: {result.dueDate}
                {result.ambiguous ? ' (check before relying on it)' : ''}
              </h2>
              {result.nextOpenDay && <p>Next day that is not a Sunday or listed holiday: {result.nextOpenDay}</p>}
              <h3>Warnings</h3>
              <ul>
                {result.warnings.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
              <h3>Assumptions</h3>
              <ul>
                {result.assumptions.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
              <p>
                Source:{' '}
                <a href={result.rule.source.url} target="_blank" rel="noopener noreferrer">
                  {result.rule.source.name}, {result.rule.citation}
                </a>
                . Last checked: {result.rule.checkedOn || 'not yet checked'}.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
