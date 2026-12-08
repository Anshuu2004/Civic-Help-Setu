import { useState } from 'react';
import {
  CLAIMS,
  JURISDICTIONS,
  STATUS_TEXT,
  findRequirements,
  readiness,
} from '../services/reliefReadinessService.js';

export default function ReliefDocumentReadinessPage({ today = new Date().toISOString().slice(0, 10) }) {
  const [jurisdiction, setJurisdiction] = useState('IN');
  const [claim, setClaim] = useState('death');
  const [ticked, setTicked] = useState([]);
  const result = findRequirements(jurisdiction, claim, today);
  const progress = readiness(result, ticked);
  const choose = (setter) => (e) => {
    setter(e.target.value);
    setTicked([]);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 760 }}>
        <h1>Disaster relief document check</h1>
        <p>
          See which proofs a published rule asks for before you visit an office. Nothing is uploaded or
          saved, and ticking a box does not make you eligible or file a claim.
        </p>
        <label style={{ display: 'block', margin: '0.75rem 0' }}>
          Where
          <select style={{ display: 'block', width: '100%' }} value={jurisdiction} onChange={choose(setJurisdiction)}>
            {JURISDICTIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>{' '}
        <label style={{ display: 'block', margin: '0.75rem 0' }}>
          Kind of loss
          <select style={{ display: 'block', width: '100%' }} value={claim} onChange={choose(setClaim)}>
            {CLAIMS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>

        <p role="status">
          <strong>{STATUS_TEXT[result.status]}</strong>
        </p>

        {progress.total > 0 && (
          <fieldset>
            <legend>
              Conditions in the rule ({progress.done} of {progress.total} ready)
            </legend>
            {progress.items.map((item) => (
              <label key={item} style={{ display: 'flex', alignItems: 'center', gap: '0.6em' }}>
                <input
                  type="checkbox"
                  checked={ticked.includes(item)}
                  onChange={() =>
                    setTicked(ticked.includes(item) ? ticked.filter((x) => x !== item) : [...ticked, item])
                  }
                />{' '}
                {item}
              </label>
            ))}
          </fieldset>
        )}

        {result.rules.map((rule) => (
          <p key={`${rule.version}-${rule.requirements.join()}`}>
            Version {rule.version}, {rule.effectiveFrom} to {rule.effectiveTo}, checked {rule.checkedOn}.
            Source: <a href={rule.source.url}>{rule.source.label}</a>
          </p>
        ))}

        <p>
          Offices often also ask for identity, address or bank papers. This page lists only what the
          cited rule states. For current guidance see <a href="https://ndma.gov.in">ndma.gov.in</a> or
          your district disaster management office.
        </p>
        <button type="button" className="btn" onClick={() => window.print()}>
          Print this checklist
        </button>
      </div>
    </div>
  );
}
