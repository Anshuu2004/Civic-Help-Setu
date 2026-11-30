import { useState } from 'react';
import {
  BASICS,
  LIMITS,
  SETTINGS,
  SOURCE,
  buildRequest,
} from '../services/accommodationGuideService.js';

const QUESTIONS = [
  ['barrier', 'What is getting in your way?'],
  ['change', 'What change would help?'],
];

export default function AccommodationRequestGuidePage() {
  const [form, setForm] = useState({ setting: 'governmentJob', barrier: '', change: '' });
  const [result, setResult] = useState(null);
  const update = (key, value) => {
    setForm({ ...form, [key]: value });
    setResult(null);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760 }}>
        <h1>Ask for a disability accommodation</h1>
        <p>
          You do not need to describe your health to use this guide. Nothing you type is saved or sent;
          it disappears when you leave the page.
        </p>

        <h2>What the law says</h2>
        <ul style={{ paddingLeft: '1.5em' }}>
          {BASICS.map((item) => (
            <li key={item.section}>
              {item.text} (Section {item.section})
            </li>
          ))}
        </ul>
        <p>
          Source: <a href={SOURCE.url}>{SOURCE.label}</a>, checked {SOURCE.checkedOn}. The law may have
          been amended since, and this guide is not legal advice.
        </p>

        <h2>Write your request</h2>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setResult(buildRequest(form));
          }}
        >
          <label style={{ display: 'block', margin: '0.75rem 0' }}>
            Where do you need it?
            <select style={{ display: 'block', width: '100%' }} value={form.setting} onChange={(e) => update('setting', e.target.value)}>
              {Object.entries(SETTINGS).map(([key, setting]) => (
                <option key={key} value={key}>
                  {setting.title}
                </option>
              ))}
            </select>
          </label>
          {QUESTIONS.map(([key, question]) => (
            <label key={key} style={{ display: 'block' }}>
              {question}
              <textarea
                rows={3}
                maxLength={LIMITS[key]}
                value={form[key]}
                onChange={(e) => update(key, e.target.value)}
                style={{ display: 'block', width: '100%' }}
              />
            </label>
          ))}
          <button type="submit" className="btn">
            Write request
          </button>
        </form>

        {result && !result.ok && <p role="alert">{result.error}</p>}
        {result?.ok && (
          <section aria-live="polite">
            <h2>Your request</h2>
            {result.warnings.length > 0 && (
              <p>
                Check before sharing: your answers mention {result.warnings.join(', ')}. You can usually
                describe the barrier without health details.
              </p>
            )}
            <pre style={{ whiteSpace: 'pre-wrap' }}>{result.letter}</pre>
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
          </section>
        )}

        <h2>If you get no answer or a refusal</h2>
        <ol style={{ paddingLeft: '1.5em' }}>
          {SETTINGS[form.setting].escalation.map((step) => (
            <li key={step.section}>
              {step.text} (Section {step.section})
            </li>
          ))}
        </ol>
        <p>
          You can also look at the <a href="https://disabilityaffairs.gov.in">Department of Empowerment of Persons with Disabilities</a>{' '}
          and file a public grievance at <a href="https://pgportal.gov.in">pgportal.gov.in</a>.
        </p>
      </div>
    </div>
  );
}
