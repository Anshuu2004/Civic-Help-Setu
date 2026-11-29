import { useState } from 'react';
import {
  MAX_COPIES,
  buildPrepPlan,
  loadPrep,
  prepProgress,
  prepServices,
  savePrep,
} from '../services/appointmentPrepChecklistService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

const SERVICES = prepServices();

export default function AppointmentPrepChecklistPage() {
  const [serviceId, setServiceId] = useState(SERVICES[0]?.id || '');
  const [saved, setSaved] = useState(() => loadPrep(SERVICES[0]?.id));
  const [error, setError] = useState('');

  const plan = buildPrepPlan(serviceId, saved);
  const progress = prepProgress(plan, saved.packed);

  const open = (id) => {
    setServiceId(id);
    setSaved(loadPrep(id));
    setError('');
  };

  const change = (patch) => {
    const next = { ...saved, ...patch };
    setSaved(next);
    const result = savePrep(serviceId, next);
    setError(result.ok ? '' : result.error);
  };

  const toggle = (id) =>
    change({ packed: saved.packed.includes(id) ? saved.packed.filter((x) => x !== id) : [...saved.packed, id] });

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Appointment preparation checklist</h1>
        <p>
          Tick off what you have packed for your visit. The list is saved on this device. It does not
          book an appointment, and the office may ask for more or fewer items.
        </p>

        {(!saved.ok || error) && (
          <div role="alert">
            <p>{error || saved.error}</p>
            <button type="button" className="btn" onClick={() => open(serviceId)}>
              Retry
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label>
            Service
            <select value={serviceId} onChange={(e) => open(e.target.value)}>
              {SERVICES.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </label>
          {[
            ['copies', 'Copies of each document'],
            ['photos', 'Photographs'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min="0"
                max={MAX_COPIES}
                value={saved[key]}
                onChange={(e) => change({ [key]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>

        {!plan ? (
          <p>No service with a published document list is available.</p>
        ) : (
          <>
            <p aria-live="polite">
              <strong>
                {progress.done} of {progress.total} packed
              </strong>
              {progress.ready && ' — everything on this list is packed.'}
            </p>
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {plan.items.map((item) => (
                <li key={item.id}>
                  <label>
                    <input type="checkbox" checked={saved.packed.includes(item.id)} onChange={() => toggle(item.id)} />{' '}
                    {item.label}
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" className="btn" onClick={() => change({ packed: [] })}>
              Clear ticks
            </button>{' '}
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
            <p>
              Document names are from{' '}
              {plan.source ? (
                <a href={safeHttpUrl(plan.source.url) || undefined} target="_blank" rel="noopener noreferrer">
                  {plan.source.name}
                </a>
              ) : (
                'the service record (no official source linked)'
              )}
              . Last verified: {plan.lastVerified || 'unknown'}. Copies and photographs are your own choice.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
