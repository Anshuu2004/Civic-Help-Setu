import { useState } from 'react';
import {
  ANSWERS,
  MAX_COMPARED,
  answerKey,
  buildWorkspace,
  comparableServices,
  loadWorkspace,
  saveWorkspace,
} from '../services/eligibilityWorkspaceService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export default function EligibilityCompareWorkspacePage() {
  const [loaded, setLoaded] = useState(() => loadWorkspace());
  const [error, setError] = useState('');
  const { draft } = loaded;
  const view = buildWorkspace(draft.serviceIds, draft.answers);

  const update = (next) => {
    setLoaded({ ok: true, draft: next });
    const result = saveWorkspace(next);
    setError(result.ok ? '' : result.error);
  };

  const toggle = (id) => {
    const serviceIds = draft.serviceIds.includes(id)
      ? draft.serviceIds.filter((x) => x !== id)
      : [...draft.serviceIds, id];
    update({ ...draft, serviceIds });
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 980 }}>
        <h1>Eligibility comparison workspace</h1>
        <p>
          Compare the published conditions of up to {MAX_COMPARED} services and note where you stand. Your
          answers stay on this device. This is not an eligibility decision.
        </p>

        {(!loaded.ok || error) && (
          <div role="alert">
            <p>{error || loaded.error}</p>
            <button type="button" className="btn" onClick={() => { setLoaded(loadWorkspace()); setError(''); }}>
              Retry
            </button>
          </div>
        )}

        <fieldset style={{ maxHeight: 220, overflow: 'auto' }}>
          <legend>
            Services ({draft.serviceIds.length} of {MAX_COMPARED})
          </legend>
          {comparableServices().map((service) => (
            <label key={service.id} style={{ display: 'block' }}>
              <input
                type="checkbox"
                checked={draft.serviceIds.includes(service.id)}
                disabled={!draft.serviceIds.includes(service.id) && draft.serviceIds.length >= MAX_COMPARED}
                onChange={() => toggle(service.id)}
              />{' '}
              {service.name}
            </label>
          ))}
        </fieldset>
        <button type="button" className="btn" onClick={() => update({ serviceIds: [], answers: {} })}>
          Clear all
        </button>

        {!view.comparison && <p aria-live="polite">Choose at least two services to compare.</p>}

        {view.comparison && (
          <>
            <p>{view.comparison.advisoryNotice}</p>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <caption>Published conditions by topic</caption>
                <thead>
                  <tr>
                    <th scope="col">Topic</th>
                    {view.comparison.services.map((service) => (
                      <th scope="col" key={service.id}>
                        {service.title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {view.comparison.dimensions.map((dimension) => (
                    <tr key={dimension.label}>
                      <th scope="row">{dimension.label}</th>
                      {dimension.serviceEntries.map((entry) => (
                        <td key={entry.serviceId}>{entry.text}</td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">Other conditions</th>
                    {view.services.map((service) => (
                      <td key={service.id}>{service.uncategorised.join('; ') || 'None listed'}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {view.services.map((service) => (
          <section key={service.id}>
            <h2>{service.name}</h2>
            <p aria-live="polite">
              {service.tally.meets} met, {service.tally.not} not met, {service.tally.unsure} not sure.
            </p>
            {service.criteria.map((criterion) => {
              const key = answerKey(service.id, criterion);
              return (
                <label key={key} style={{ display: 'block', marginBottom: '0.5rem' }}>
                  {criterion}{' '}
                  <select
                    value={draft.answers[key] || 'unsure'}
                    onChange={(e) => update({ ...draft, answers: { ...draft.answers, [key]: e.target.value } })}
                  >
                    {ANSWERS.map((answer) => (
                      <option key={answer.id} value={answer.id}>
                        {answer.label}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
            <p>
              {service.source ? (
                <a href={safeHttpUrl(service.source.url) || undefined} target="_blank" rel="noopener noreferrer">
                  {service.source.name}
                </a>
              ) : (
                'No official source linked'
              )}
              . Last verified: {service.lastVerified || 'unknown'}.
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}
