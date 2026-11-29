import { useState } from 'react';
import {
  FACILITIES,
  SEARCH_MAX_LENGTH,
  findOffices,
  officeStates,
} from '../services/facilityDirectoryService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

const STATUS_TEXT = { present: 'recorded as available', absent: 'recorded as not available', unknown: 'not known' };

export default function AccessibleOfficeDirectoryPage() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [needs, setNeeds] = useState([]);
  const offices = findOffices({ query, state, needs });

  const toggle = (id) =>
    setNeeds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  const reset = () => {
    setQuery('');
    setState('');
    setNeeds([]);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <h1>Office accessibility and facility directory</h1>
        <p>
          See what is recorded about each office. Records can be out of date, so phone the office
          before you travel. Your filters are not saved or sent anywhere.
        </p>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label>
            Office, city or PIN code
            <input type="search" maxLength={SEARCH_MAX_LENGTH} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label>
            State
            <select value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">All states</option>
              {officeStates().map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Facilities you need</legend>
          {FACILITIES.map((item) => (
            <label key={item.id} style={{ marginRight: '1rem', display: 'inline-block' }}>
              <input type="checkbox" checked={needs.includes(item.id)} onChange={() => toggle(item.id)} /> {item.label}
            </label>
          ))}
        </fieldset>

        <p aria-live="polite">
          {offices.length === 0
            ? 'No office has all of this recorded. An office with no record may still have it.'
            : `${offices.length} office${offices.length === 1 ? '' : 's'} shown.`}
        </p>
        {offices.length === 0 && (
          <button type="button" className="btn" onClick={reset}>
            Clear filters
          </button>
        )}

        {offices.map((office) => (
          <article key={office.id} className="card" style={{ padding: '1rem', marginBottom: '1rem' }}>
            <h2>{office.name}</h2>
            <p>
              {office.address || `${office.city}, ${office.state}`}
              <br />
              Phone: {office.phone || 'not known'}
              {safeHttpUrl(office.portalUrl) && (
                <>
                  {' · '}
                  <a href={safeHttpUrl(office.portalUrl)} target="_blank" rel="noopener noreferrer">
                    Office website
                  </a>
                </>
              )}
            </p>
            <ul>
              {office.facilities.map((item) => (
                <li key={item.id}>
                  {item.label}: {STATUS_TEXT[item.status]}
                </li>
              ))}
            </ul>
            <p>
              Reviewed by: {office.reviewedBy || 'not recorded'}. Last verified: {office.lastVerified || 'unknown'}.
              {safeHttpUrl(office.sourceUrl) && (
                <>
                  {' '}
                  <a href={safeHttpUrl(office.sourceUrl)} target="_blank" rel="noopener noreferrer">
                    Source
                  </a>
                </>
              )}
            </p>
            {office.isStale && <p>This record is more than 180 days old or undated. Confirm it by phone.</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
