import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  clearProgress,
  findAdventure,
  finish,
  isUnlocked,
  latestVerified,
  loadAdventures,
  loadProgress,
  lockedReason,
  saveProgress,
} from '../services/civicAdventureService.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const note = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };

function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

// Depth of a chapter = longest chain of prerequisites. It sets the column on the map.
function depth(adventure, chapter, seen = new Set()) {
  if (chapter.requires.length === 0 || seen.has(chapter.id)) return 0;
  seen.add(chapter.id);
  return 1 + Math.max(...chapter.requires.map((r) => depth(adventure, adventure.chapters.find((c) => c.id === r), seen)));
}

export function CivicAdventureMap({ adventure, storage = browserStorage() }) {
  const [finished, setFinished] = useState(() => (storage ? loadProgress(adventure, storage) : []));
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState(true);
  const heading = useRef(null);
  const chapter = adventure.chapters.find((c) => c.id === open) || null;

  useEffect(() => {
    if (chapter && heading.current) heading.current.focus();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const complete = (id) => {
    const next = finish(adventure, finished, id);
    setFinished(next);
    if (storage) setSaved(saveProgress(adventure, storage, next));
  };
  const reset = () => {
    setFinished([]);
    setOpen(null);
    if (storage) clearProgress(adventure, storage);
  };

  const columns = [];
  adventure.chapters.forEach((c) => {
    const d = depth(adventure, c);
    (columns[d] = columns[d] || []).push(c);
  });

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 900 }}>
        <p><Link to="/learn/adventure-map">All adventure maps</Link></p>
        <h1>{adventure.title}</h1>
        <p>{adventure.summary}</p>
        <div style={note} role="note">
          <strong>Practice only.</strong> {adventure.fictional} Finishing a chapter submits nothing and earns nothing: there are no prizes, points or random rewards. Each chapter ends with a real-world checklist.
        </div>
        <p>
          Progress: {finished.length} of {adventure.chapters.length} chapters finished. {storage ? (saved ? 'Only the list of finished chapters is kept in this browser, and no personal details.' : 'This browser would not let progress be saved.') : 'Progress is not saved here.'}
        </p>

        <nav aria-label="Map of chapters">
          <ol style={{ listStyle: 'none', padding: 0, display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-start' }}>
            {columns.map((col, i) => (
              <li key={i} style={{ flex: '1 1 14rem' }}>
                <p style={{ margin: '0 0 0.25rem', fontSize: '0.85rem' }}>Stage {i + 1}</p>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {col.map((c) => {
                    const unlocked = isUnlocked(c, finished);
                    const done = finished.includes(c.id);
                    return (
                      <li key={c.id} style={box}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          aria-disabled={!unlocked}
                          aria-describedby={`ch-state-${c.id}`}
                          onClick={() => unlocked && setOpen(c.id)}
                          style={{ opacity: unlocked ? 1 : 0.65, width: '100%', textAlign: 'left' }}
                        >
                          {c.lifeEvent}: {c.title}
                        </button>
                        <span id={`ch-state-${c.id}`} style={{ display: 'block', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                          {done ? 'Finished' : unlocked ? 'Ready to explore' : `Locked. ${lockedReason(adventure, c, finished)}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </nav>

        {chapter && (
          <article aria-labelledby="ch-title" style={box}>
            <h2 id="ch-title" ref={heading} tabIndex={-1}>{chapter.title}</h2>
            <p><em>{chapter.story}</em></p>
            <h3>Services in this chapter</h3>
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {chapter.cards.map((card) => {
                const src = adventure.sources[card.source];
                return (
                  <li key={card.service} style={box}>
                    <strong>{card.service}</strong>
                    <p style={{ margin: '0.25rem 0' }}>{card.what}</p>
                    <p style={{ margin: '0.25rem 0' }}><em>Where to start:</em> {card.where}</p>
                    <p style={{ margin: 0, fontSize: '0.9rem' }}>Source: <a href={src.url} rel="noopener noreferrer" target="_blank">{src.label}</a>, checked {src.checkedOn}.</p>
                  </li>
                );
              })}
            </ul>
            <h3>What to remember</h3>
            <ul style={{ paddingLeft: '1.25em' }}>{chapter.takeaways.map((t) => <li key={t}>{t}</li>)}</ul>
            <h3>Your real-world checklist</h3>
            <ul style={{ paddingLeft: '1.25em' }}>{chapter.checklist.map((t) => <li key={t}>{t}</li>)}</ul>
            <p style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {!finished.includes(chapter.id) && (
                <button type="button" className="btn btn-primary" onClick={() => complete(chapter.id)}>Mark this chapter finished</button>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setOpen(null)}>Back to the map</button>
            </p>
          </article>
        )}

        <p><button type="button" className="btn btn-secondary" onClick={reset}>Reset my progress</button></p>

        <section aria-labelledby="adv-sources">
          <h2 id="adv-sources" style={{ fontSize: '1.05rem' }}>Official sources</h2>
          <p>Jurisdiction: {adventure.jurisdiction} Last verified: {latestVerified(adventure)}.</p>
          <ul style={{ paddingLeft: '1.25em' }}>
            {adventure.sources.map((s) => <li key={s.url}><a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a> (checked {s.checkedOn})</li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function CivicAdventureIndex({ adventures }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <h1>Civic services adventure maps</h1>
        {adventures.length === 0 && <p>No adventure maps are available yet.</p>}
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {adventures.map((a) => (
            <li key={a.slug} style={box}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}><Link to={`/learn/adventure-map/${a.slug}`}>{a.title}</Link></h2>
              <p style={{ margin: '0.25rem 0 0' }}>{a.summary}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function CivicAdventureMapPage() {
  const { slug } = useParams();
  const adventures = loadAdventures();
  if (!slug) return <CivicAdventureIndex adventures={adventures} />;
  const adventure = findAdventure(slug, adventures);
  if (!adventure) {
    return <div className="section"><div className="container"><h1>Adventure map not found</h1><p><Link to="/learn/adventure-map">See all adventure maps</Link></p></div></div>;
  }
  return <CivicAdventureMap key={adventure.slug} adventure={adventure} />;
}
