import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HELP_TASKS,
  STEPS,
  TEXT_SIZES,
  helperNote,
  nextStep,
  progress,
} from '../services/seniorPathwayService.js';

const toggle = (list, value) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
const row = { display: 'flex', alignItems: 'center', gap: '0.6em', padding: '0.5em 0', margin: 0 };
const box = { width: '1.3em', height: '1.3em' };

export default function SeniorCitizenPathwayPage() {
  const [size, setSize] = useState(TEXT_SIZES[0].id);
  const [ticked, setTicked] = useState([]);
  const [help, setHelp] = useState([]);
  const scale = TEXT_SIZES.find((item) => item.id === size).scale;
  const count = progress(ticked);
  const next = nextStep(ticked);
  const note = helperNote(help);

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, fontSize: `${scale}rem`, lineHeight: 1.6 }}>
        <h1>Step by step help for senior citizens</h1>
        <p>
          You do not need to give your age, name or any identity number. Nothing here is saved or sent.
        </p>
        <fieldset>
          <legend>Text size</legend>
          {TEXT_SIZES.map((item) => (
            <label key={item.id} style={row}>
              <input type="radio" name="text-size" checked={size === item.id} onChange={() => setSize(item.id)} style={box} />
              {item.label}
            </label>
          ))}
        </fieldset>

        <p role="status">
          {count.done} of {count.total} done. {next ? `Next: ${next.title}.` : 'Your checklist is complete.'}
        </p>
        <ol style={{ paddingLeft: '1.5em' }}>
          {STEPS.map((step) => (
            <li key={step.id}>
              <h2 style={{ fontSize: '1.25em' }}>{step.title}</h2>
              <p>{step.detail}</p>
              {step.items.map((item) => (
                <label key={item} style={row}>
                  <input type="checkbox" checked={ticked.includes(item)} onChange={() => setTicked(toggle(ticked, item))} style={box} />
                  {item}
                </label>
              ))}
            </li>
          ))}
        </ol>
        <button type="button" className="btn" onClick={() => window.print()}>
          Print checklist
        </button>

        <h2>Ask someone to help</h2>
        <fieldset>
          <legend>I want help with only these</legend>
          {HELP_TASKS.map((task) => (
            <label key={task.id} style={row}>
              <input type="checkbox" checked={help.includes(task.id)} onChange={() => setHelp(toggle(help, task.id))} style={box} />
              {task.label}
            </label>
          ))}
        </fieldset>
        {note.ok ? (
          <section aria-label="Note for your helper">
            <h3>Note for your helper</h3>
            <p>Please help me with: {note.tasks.join('; ')}.</p>
            <ul>
              {note.steps.map((step) => (
                <li key={step.title}>
                  {step.title}. {step.detail}
                </li>
              ))}
            </ul>
            <p>This note does not allow:</p>
            <ul>
              {note.never.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p>I can change or withdraw this at any time.</p>
          </section>
        ) : (
          <p>{note.error}</p>
        )}
        <p>
          Looking for an office? <Link to="/nearby-offices">See nearby offices</Link>.
        </p>
      </div>
    </div>
  );
}
