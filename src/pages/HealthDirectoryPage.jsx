import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HEALTH_SERVICES } from '../data/healthServices.js';
import {
  CORRECTION_FIELDS,
  EMERGENCY_NUMBERS,
  SERVICE_TYPES,
  buildDirectory,
  correctionDraft,
  search,
} from '../services/healthDirectoryService.js';

const field = { display: 'block', width: '100%', maxWidth: '100%', padding: '0.5em', margin: '0.25em 0 1em' };
const block = { display: 'block' };
const when = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const UNKNOWN = {
  none: 'No recent availability report.',
  expired: 'The last availability report has expired.',
  invalid: 'The availability report cannot be used.',
};

function Service({ service }) {
  const { availability } = service;
  return (
    <article aria-label={service.name}>
      <h3>{service.name}</h3>
      <p>{SERVICE_TYPES.find((type) => type.id === service.type)?.label}. {service.location}</p>
      <p>Listed hours: {service.hours}</p>
      <p>Contact: {service.contact}</p>
      {availability.status === 'reported' ? (
        <p>
          Reported {when(availability.reportedAt)}, valid until {when(availability.validUntil)}: {availability.note}.
          Call before you travel.
        </p>
      ) : (
        <p><strong>Availability unknown.</strong> {UNKNOWN[availability.reason]} Call before you travel.</p>
      )}
      <p>
        <a href={service.sourceUrl} rel="noreferrer">Source</a>, checked on {service.checkedOn}.
        {service.needsRecheck && <strong> These details need a recheck.</strong>}
      </p>
    </article>
  );
}

export default function HealthDirectoryPage({ services = HEALTH_SERVICES, now }) {
  const [openedAt] = useState(() => Date.now());
  const [filters, setFilters] = useState({ type: '', place: '' });
  const [form, setForm] = useState({ id: '', field: '', correct: '' });
  const [result, setResult] = useState(null);
  const { listed, hidden } = buildDirectory(services, now ?? openedAt);
  const shown = search(listed, filters);

  const filter = (key) => (event) => setFilters({ ...filters, [key]: event.target.value });
  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setResult(null);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760, overflowWrap: 'anywhere' }}>
        <h1>Public health services</h1>
        <aside aria-label="Urgent care">
          <p>
            <strong>In an emergency call {EMERGENCY_NUMBERS}.</strong> This directory cannot confirm that a service
            is open or has a doctor, bed or medicine.
          </p>
        </aside>

        <label style={block}>
          Service type
          <select value={filters.type} onChange={filter('type')} style={field}>
            <option value="">All types</option>
            {SERVICE_TYPES.map((type) => (
              <option key={type.id} value={type.id}>{type.label}</option>
            ))}
          </select>
        </label>
        <label style={block}>
          Place
          <input type="search" value={filters.place} onChange={filter('place')} style={field} />
        </label>
        <p role="status">
          {shown.length ? `${shown.length} listed.` : 'No service is recorded here for this search.'}
        </p>
        {shown.map((service) => <Service key={service.id} service={service} />)}
        {hidden > 0 && <p>{hidden} record(s) are hidden because they are incomplete, invalid or conflicting.</p>}

        <h2>Suggest a correction</h2>
        <p>This prepares a draft for review. It does not change the directory and nothing is sent.</p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setResult(correctionDraft(listed.find((service) => service.id === form.id), form));
          }}
        >
          <label style={block}>
            Service
            <select name="id" value={form.id} onChange={set('id')} style={field}>
              <option value="">Choose one</option>
              {listed.map((service) => (
                <option key={service.id} value={service.id}>{service.name}</option>
              ))}
            </select>
          </label>
          <label style={block}>
            What is wrong?
            <select name="field" value={form.field} onChange={set('field')} style={field}>
              <option value="">Choose one</option>
              {CORRECTION_FIELDS.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
          <label style={block}>
            Correct detail (no personal or health information)
            <textarea name="correct" rows={3} value={form.correct} onChange={set('correct')} style={field} />
          </label>
          <button type="submit" className="btn">Prepare correction</button>
        </form>
        {result && !result.ok && (
          <ul role="alert">
            {result.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        {result?.ok && (
          <label style={block}>
            Copy this draft
            <textarea readOnly rows={6} value={result.text} style={field} />
          </label>
        )}
        <p><Link to="/">Back to home</Link></p>
      </div>
    </div>
  );
}
