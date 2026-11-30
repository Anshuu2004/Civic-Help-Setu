import { useState } from 'react';
import {
  FLOOD_ITEMS,
  FLOOD_SOURCE,
  loadTicks,
  reviewItems,
  saveTicks,
} from '../services/floodPreparednessChecklistService.js';

export default function FloodPreparednessChecklistPage() {
  const [loaded] = useState(() => loadTicks());
  const [ticks, setTicks] = useState(loaded.ticks);
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);
  const stale = reviewItems(FLOOD_ITEMS).some((problem) => problem.type === 'stale');
  const preparation = FLOOD_ITEMS.filter((item) => item.kind === 'prepare');

  const change = (next) => {
    setTicks(next);
    const result = saveTicks(next);
    setError(result.ok ? '' : result.error);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Flood preparedness checklist</h1>
        <p>No location is needed. Only your ticks are saved, in this browser.</p>
        {stale && (
          <p role="status">This list has not been checked against its source recently. Open the source link.</p>
        )}
        {error && <p role="alert">{error}</p>}

        <section aria-labelledby="flood-now" style={{ border: '2px solid currentColor', padding: '1rem' }}>
          <h2 id="flood-now">If flooding is happening now</h2>
          <p>
            These are emergency actions, not a checklist. In danger, call <a href="tel:112">112</a> and follow
            local authorities.
          </p>
          <ul>
            {FLOOD_ITEMS.filter((item) => item.kind === 'emergency').map((item) => (
              <li key={item.id}>{item.text}</li>
            ))}
          </ul>
        </section>

        <h2>Prepare before the flood season</h2>
        <p aria-live="polite">
          {preparation.filter((item) => ticks.includes(item.id)).length} of {preparation.length} done
        </p>
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {preparation.map((item) => (
            <li key={item.id}>
              <label>
                <input
                  type="checkbox"
                  checked={ticks.includes(item.id)}
                  onChange={() =>
                    change(ticks.includes(item.id) ? ticks.filter((id) => id !== item.id) : [...ticks, item.id])
                  }
                />{' '}
                {item.text}
              </label>
            </li>
          ))}
        </ul>
        <button type="button" className="btn" onClick={() => change([])}>
          Clear ticks
        </button>{' '}
        <button type="button" className="btn" onClick={() => window.print()}>
          Print or save as PDF
        </button>
        <p>
          Source:{' '}
          <a href={FLOOD_SOURCE.url} target="_blank" rel="noopener noreferrer">
            {FLOOD_SOURCE.name}
          </a>
          . Page last updated {FLOOD_SOURCE.pageUpdated}, checked {FLOOD_SOURCE.checkedOn}. Wording here is
          shortened.
        </p>
      </div>
    </div>
  );
}
