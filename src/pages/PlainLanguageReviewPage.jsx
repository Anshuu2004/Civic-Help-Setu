import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  LIMIT,
  analyse,
  changedFigures,
  decide,
  loadReviews,
  saveReviews,
  submitReview,
} from '../services/plainLanguageReviewService.js';

const BLANK = { original: '', revision: '', sourceUrl: '' };
const CHECKS = [
  ['meaning', 'The meaning is the same as the original'],
  ['source', 'It agrees with the source'],
  ['figuresChecked', 'I checked any changed numbers and dates'],
];
const columns = { display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' };

function ReviewItem({ review, canDecide, onDecide }) {
  const [checks, setChecks] = useState({ meaning: false, source: false, figuresChecked: false, note: '' });
  const changes = changedFigures(review.original, review.revision);
  return (
    <section>
      <h3>
        {review.id}: {review.status}
      </h3>
      <div style={columns}>
        <div>
          <h4>Original</h4>
          <p style={{ whiteSpace: 'pre-wrap' }}>{review.original}</p>
        </div>
        <div>
          <h4>Revision</h4>
          <p style={{ whiteSpace: 'pre-wrap' }}>{review.revision}</p>
        </div>
      </div>
      <p>
        <a href={review.sourceUrl}>Source to compare against</a>
      </p>
      {(changes.removed.length > 0 || changes.added.length > 0) && (
        <p>
          Figures differ. Only in the original: {changes.removed.join(', ') || 'none'}. Only in the
          revision: {changes.added.join(', ') || 'none'}.
        </p>
      )}
      {review.note && <p>Reviewer note: {review.note}</p>}
      {canDecide && review.status === 'needs review' && (
        <fieldset>
          <legend>Review {review.id}</legend>
          {CHECKS.map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.6em' }}>
              <input type="checkbox" checked={checks[key]} onChange={() => setChecks({ ...checks, [key]: !checks[key] })} />
              {label}
            </label>
          ))}
          <label style={{ display: 'block' }}>
            Note
            <input style={{ display: 'block', width: '100%' }} value={checks.note} onChange={(e) => setChecks({ ...checks, note: e.target.value })} />
          </label>
          <button type="button" className="btn" onClick={() => onDecide(review.id, { ...checks, approve: true })}>
            Approve
          </button>{' '}
          <button type="button" className="btn" onClick={() => onDecide(review.id, { ...checks, approve: false })}>
            Send back
          </button>
        </fieldset>
      )}
    </section>
  );
}

export default function PlainLanguageReviewPage() {
  const { user } = useAuth();
  const [loaded] = useState(() => loadReviews());
  const [state, setState] = useState(loaded.state);
  const [form, setForm] = useState(BLANK);
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);
  const signals = analyse(form.original);
  const draftSignals = analyse(form.revision);

  const apply = (result) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    const saved = saveReviews(result.state);
    setError(saved.ok ? '' : saved.error);
    if (saved.ok) setState(result.state);
    return saved.ok;
  };
  const field = (key, label) => (
    <label style={{ display: 'block' }}>
      {label}
      <textarea
        rows={6}
        maxLength={LIMIT}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        style={{ display: 'block', width: '100%' }}
      />
    </label>
  );

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 960 }}>
        <h1>Plain language review</h1>
        <p>
          Points out wording that may be hard to read. It does not rewrite or publish anything. Text is
          checked and saved in this browser only, so do not paste personal details.
        </p>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (apply(submitReview(state, form))) setForm(BLANK);
          }}
        >
          <div style={columns}>
            {field('original', 'Original wording')}
            {field('revision', 'Your plainer revision')}
          </div>
          <h2>Signals in the original</h2>
          {signals.length === 0 ? (
            <p>No signals. That does not prove the text is easy to understand.</p>
          ) : (
            <ul style={{ paddingLeft: '1.5em' }}>
              {signals.map((signal, index) => (
                <li key={`${signal.kind}-${index}`}>
                  {signal.kind}: &quot;{signal.found}&quot;. {signal.why}
                </li>
              ))}
            </ul>
          )}
          {form.revision && <p>Your revision has {draftSignals.length} signal(s).</p>}
          <label style={{ display: 'block', margin: '0.75rem 0' }}>
            Source link
            <input style={{ display: 'block', width: '100%' }} type="url" value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} />
          </label>
          <button type="submit" className="btn" disabled={!user?.id}>
            Send for review
          </button>
          {!user?.id && <p>Sign in to send a revision for review.</p>}
        </form>
        {error && <p role="alert">{error}</p>}

        <h2>Reviews</h2>
        {state.reviews.length === 0 && <p>Nothing has been sent for review.</p>}
        {state.reviews.map((review) => (
          <ReviewItem
            key={review.id}
            review={review}
            canDecide={user?.role === 'admin' && user.id !== review.author}
            onDecide={(id, decision) => apply(decide(state, id, decision))}
          />
        ))}
      </div>
    </div>
  );
}
