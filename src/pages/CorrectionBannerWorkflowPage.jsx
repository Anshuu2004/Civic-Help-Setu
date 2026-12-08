import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  activeBanners,
  isReviewer,
  loadBanners,
  publish,
  saveBanners,
  saveDraft,
  withdraw,
} from '../services/correctionBannerService.js';

const BLANK = { claim: '', correction: '', sourceUrl: '', startsOn: '', expiresOn: '' };
const INPUTS = [
  ['claim', 'Claim being corrected', 'text'],
  ['correction', 'Correction', 'text'],
  ['sourceUrl', 'Official source link', 'url'],
  ['startsOn', 'Show from', 'date'],
  ['expiresOn', 'Show until', 'date'],
];

export default function CorrectionBannerWorkflowPage() {
  const { user } = useAuth();
  const [loaded] = useState(() => loadBanners());
  const [state, setState] = useState(loaded.state);
  const [draft, setDraft] = useState(BLANK);
  const [editing, setEditing] = useState('');
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);
  const reviewer = isReviewer(user);
  const live = activeBanners(state);

  const apply = (result) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    const saved = saveBanners(result.state);
    setError(saved.ok ? '' : saved.error);
    if (saved.ok) setState(result.state);
    return saved.ok;
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 860 }}>
        <h1>Correction banners</h1>
        <h2>Showing now</h2>
        {live.length === 0 && <p>No corrections are showing.</p>}
        {live.map((banner) => (
          <aside key={banner.id} aria-label="Correction" className="card" style={{ padding: '1rem' }}>
            <p>
              <strong>Correction:</strong> {banner.correction}
            </p>
            <p>Claim corrected: {banner.claim}</p>
            <p>
              <a href={banner.sourceUrl}>Official source</a>. Shown until {banner.expiresOn}.
            </p>
          </aside>
        ))}
        {error && <p role="alert">{error}</p>}

        {!user?.id ? (
          <p>Sign in to draft a correction.</p>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (apply(saveDraft(state, draft, { bannerId: editing || undefined }))) {
                setDraft(BLANK);
                setEditing('');
              }
            }}
          >
            <h2>{editing ? `New version of ${editing}` : 'Draft a correction'}</h2>
            {INPUTS.map(([key, label, type]) => (
              <label key={key} style={{ display: 'block' }}>
                {label}
                <input style={{ display: 'block', width: '100%' }} type={type} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
              </label>
            ))}
            <button type="submit" className="btn">
              Save draft
            </button>
          </form>
        )}

        <h2>Versions</h2>
        {state.banners.map((banner) => {
          const latest = banner.versions.at(-1);
          return (
            <section key={banner.id}>
              <h3>{banner.id}</h3>
              <ol style={{ paddingLeft: '1.5em' }}>
                {banner.versions.map((version) => (
                  <li key={version.number}>
                    Version {version.number} ({version.status}): {version.correction}, {version.startsOn} to{' '}
                    {version.expiresOn}. <a href={version.sourceUrl}>Source</a>
                  </li>
                ))}
              </ol>
              {user?.id && (
                <button
                  type="button"
                  className="btn"
                  aria-label={`Edit ${banner.id}`}
                  onClick={() => {
                    setEditing(banner.id);
                    setDraft(Object.fromEntries(Object.keys(BLANK).map((key) => [key, latest[key]])));
                  }}
                >
                  Edit
                </button>
              )}
              {reviewer && latest.status === 'draft' && (
                <button
                  type="button"
                  className="btn"
                  aria-label={`Publish ${banner.id}`}
                  onClick={() => apply(publish(state, banner.id, latest.number))}
                >
                  Publish
                </button>
              )}
              {reviewer && banner.versions.some((version) => version.status === 'published') && (
                <button
                  type="button"
                  className="btn"
                  aria-label={`Withdraw ${banner.id}`}
                  onClick={() => apply(withdraw(state, banner.id))}
                >
                  Withdraw
                </button>
              )}
            </section>
          );
        })}

        <h2>Audit events</h2>
        {state.audit.length === 0 ? (
          <p>No events yet.</p>
        ) : (
          <ol style={{ paddingLeft: '1.5em' }}>
            {state.audit.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                {entry.at}: {entry.by} {entry.action} {entry.bannerId} version {entry.version}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
