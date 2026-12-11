import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  NOT_LIVE_NOTICE,
  displayOrder,
  findPack,
  latestVerified,
  loadPacks,
  moveStep,
  scoreRound,
  startingOrder,
  summarise,
} from '../services/civicLearningGameService.js';

const box = { border: '1px solid var(--border-main, #cbd5e1)', borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0' };
const notice = { ...box, background: 'var(--bg-secondary, #f1f5f9)' };

function Sources({ pack }) {
  return (
    <section aria-labelledby="game-sources">
      <h2 id="game-sources" style={{ fontSize: '1.05rem' }}>Where to check the real rules</h2>
      <p>
        Jurisdiction: {pack.jurisdiction} Last verified: {latestVerified(pack)}.
      </p>
      <ul style={{ paddingLeft: '1.25em' }}>
        {pack.sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a> (checked {s.checkedOn})
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChooseRound({ round, index, value, locked, onChange }) {
  return (
    <fieldset disabled={locked} style={{ border: 'none', padding: 0, margin: 0 }}>
      <legend style={{ fontWeight: 600 }}>{round.prompt}</legend>
      {displayOrder(round.options, index + 11).map((o) => (
        <label key={o.id} style={{ display: 'block', margin: '0.5rem 0' }}>
          <input
            type="radio"
            name={`round-${index}`}
            value={o.id}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
          />{' '}
          {o.text}
        </label>
      ))}
    </fieldset>
  );
}

function MatchRound({ round, index, value = {}, locked, onChange }) {
  const [dragging, setDragging] = useState(null);
  const items = displayOrder(round.items, index + 5);
  const place = (itemId, binId) => onChange({ ...value, [itemId]: binId });
  return (
    <fieldset disabled={locked} style={{ border: 'none', padding: 0, margin: 0 }}>
      <legend style={{ fontWeight: 600 }}>{round.prompt}</legend>
      <p style={{ margin: '0.25rem 0 0.5rem' }}>
        Choose a category for each item from its list. You can also drag an item onto a category box.
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {items.map((it) => (
          <li
            key={it.id}
            draggable={!locked}
            onDragStart={() => setDragging(it.id)}
            onDragEnd={() => setDragging(null)}
            style={{ ...box, display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', cursor: locked ? 'default' : 'grab' }}
          >
            <label htmlFor={`m-${index}-${it.id}`} style={{ flex: '1 1 14rem' }}>{it.text}</label>
            <select
              id={`m-${index}-${it.id}`}
              value={value[it.id] || ''}
              onChange={(e) => place(it.id, e.target.value)}
              style={{ flex: '0 1 16rem' }}
            >
              <option value="">Choose a category</option>
              {round.bins.map((b) => (
                <option key={b.id} value={b.id}>{b.label}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }} aria-label="Category boxes">
        {round.bins.map((b) => (
          <div
            key={b.id}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging && !locked) place(dragging, b.id);
              setDragging(null);
            }}
            style={{ ...box, flex: '1 1 12rem', minHeight: '4rem' }}
          >
            <strong>{b.label}</strong>
            <ul style={{ paddingLeft: '1.1em', margin: '0.25rem 0 0' }}>
              {round.items.filter((it) => value[it.id] === b.id).map((it) => (
                <li key={it.id}>{it.text}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function OrderRound({ round, index, value, locked, onChange }) {
  const order = value || startingOrder(round, index);
  const byId = Object.fromEntries(round.steps.map((s) => [s.id, s]));
  return (
    <fieldset disabled={locked} style={{ border: 'none', padding: 0, margin: 0 }}>
      <legend style={{ fontWeight: 600 }}>{round.prompt}</legend>
      <p style={{ margin: '0.25rem 0 0.5rem' }}>Use the Move up and Move down buttons to put the steps in order, then check.</p>
      <ol style={{ paddingLeft: '1.25em' }}>
        {order.map((id, i) => (
          <li key={id} style={{ margin: '0.5rem 0' }}>
            {byId[id].text}{' '}
            <button type="button" className="btn btn-secondary" onClick={() => onChange(moveStep(order, i, -1))} disabled={i === 0} aria-label={`Move up: ${byId[id].text}`}>
              Move up
            </button>{' '}
            <button type="button" className="btn btn-secondary" onClick={() => onChange(moveStep(order, i, 1))} disabled={i === order.length - 1} aria-label={`Move down: ${byId[id].text}`}>
              Move down
            </button>
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

function Feedback({ round, result }) {
  return (
    <div role="status" aria-live="polite" style={notice}>
      <strong>{result.correct ? 'Well done.' : result.total > 1 ? `${result.score} of ${result.total} right.` : 'Not quite.'}</strong>
      <ul style={{ paddingLeft: '1.25em', margin: '0.5rem 0' }}>
        {result.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p style={{ margin: 0 }}>Why it matters: {round.why}</p>
    </div>
  );
}

export function CivicLearningGame({ pack }) {
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState({});
  const [checked, setChecked] = useState({});
  const heading = useRef(null);
  const done = current >= pack.rounds.length;

  useEffect(() => {
    if (heading.current && current > 0) heading.current.focus();
  }, [current]);

  const restart = () => {
    setCurrent(0);
    setAnswers({});
    setChecked({});
  };

  const summary = summarise(pack, answers);

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <p><Link to="/learn/games">All learning games</Link></p>
        <h1>{pack.title}</h1>
        <p>{pack.summary}</p>
        <div style={notice} role="note">
          <strong>Practice only.</strong> {NOT_LIVE_NOTICE} {pack.fictional} No personal details are asked for, saved or counted.
        </div>

        {!done && (
          <section aria-labelledby="round-heading">
            <h2 id="round-heading" ref={heading} tabIndex={-1} style={{ fontSize: '1.1rem' }}>
              Round {current + 1} of {pack.rounds.length}
            </h2>
            {pack.rounds[current].scenario && <p><em>{pack.rounds[current].scenario}</em></p>}
            {(() => {
              const round = pack.rounds[current];
              const locked = Boolean(checked[current]);
              const set = (v) => setAnswers((a) => ({ ...a, [current]: v }));
              const common = { round, index: current, value: answers[current], locked, onChange: set };
              const result = checked[current] ? scoreRound(round, answers[current]) : null;
              const ready = scoreRound(round, answers[current]) !== null || (round.type === 'order' && !answers[current]);
              return (
                <>
                  {round.type === 'choose' && <ChooseRound {...common} />}
                  {round.type === 'match' && <MatchRound {...common} />}
                  {round.type === 'order' && <OrderRound {...common} />}
                  {!locked && (
                    <p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          if (round.type === 'order' && !answers[current]) set(startingOrder(round, current));
                          setChecked((c) => ({ ...c, [current]: true }));
                        }}
                        disabled={!ready}
                      >
                        Check my answer
                      </button>
                      {!ready && <span style={{ marginLeft: '0.5rem' }}>Answer every part to check.</span>}
                    </p>
                  )}
                  {locked && result && <Feedback round={round} result={result} />}
                  {locked && (
                    <p>
                      <button type="button" className="btn btn-primary" onClick={() => setCurrent(current + 1)}>
                        {current + 1 === pack.rounds.length ? 'See my result' : 'Next round'}
                      </button>
                    </p>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {done && (
          <section aria-labelledby="result-heading">
            <h2 id="result-heading" ref={heading} tabIndex={-1}>Your result</h2>
            <p>
              You got {summary.score} of {summary.total} parts right, and {summary.roundsRight} of {pack.rounds.length} rounds fully right.
              The score is only for you: it is not saved or sent anywhere.
            </p>
            <button type="button" className="btn btn-primary" onClick={restart}>Play again</button>
          </section>
        )}

        <Sources pack={pack} />
      </div>
    </div>
  );
}

export function CivicLearningGameIndex({ packs }) {
  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 780 }}>
        <h1>Civic learning games</h1>
        <p>{NOT_LIVE_NOTICE}</p>
        {packs.length === 0 && <p>No games are available yet.</p>}
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {packs.map((p) => (
            <li key={p.slug} style={box}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                <Link to={`/learn/games/${p.slug}`}>{p.title}</Link>
              </h2>
              <p style={{ margin: '0.25rem 0 0' }}>{p.summary}</p>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem' }}>
                {p.rounds.length} rounds. Last verified {latestVerified(p)}.
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function CivicLearningGamePage() {
  const { slug } = useParams();
  const packs = loadPacks();
  if (!slug) return <CivicLearningGameIndex packs={packs} />;
  const pack = findPack(slug, packs);
  if (!pack) {
    return (
      <div className="section">
        <div className="container">
          <h1>Game not found</h1>
          <p><Link to="/learn/games">See all learning games</Link></p>
        </div>
      </div>
    );
  }
  return <CivicLearningGame key={pack.slug} pack={pack} />;
}
