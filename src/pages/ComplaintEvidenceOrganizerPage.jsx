import { useState } from 'react';
import {
  CHANNELS,
  EVIDENCE_CATEGORIES,
  buildManifest,
  deleteAll,
  groupByCategory,
  loadItems,
  makeItem,
  saveItems,
} from '../services/complaintEvidenceOrganizerService.js';

const EMPTY = {
  type: 'note',
  title: '',
  category: EVIDENCE_CATEGORIES[0],
  channel: CHANNELS[0],
  submittedOn: '',
  note: '',
  fileName: '',
  sizeBytes: null,
};

export default function ComplaintEvidenceOrganizerPage() {
  const [loaded] = useState(() => loadItems());
  const [items, setItems] = useState(loaded.items);
  const [draft, setDraft] = useState(EMPTY);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [error, setError] = useState(loaded.ok ? '' : loaded.error);

  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));

  const keep = (next) => {
    const result = saveItems(next);
    if (result.ok) setItems(next);
    setError(result.ok ? '' : result.error);
    return result.ok;
  };

  const add = (event) => {
    event.preventDefault();
    const result = makeItem(draft);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (keep([...items, result.item])) setDraft(EMPTY);
  };

  const download = () => {
    const blob = new Blob([JSON.stringify(buildManifest(items, { includeNotes }), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'complaint-evidence-manifest.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Complaint evidence organizer</h1>
        <p>
          Keep track of what you have for a complaint and how you sent it. The list stays in this browser.
          Files are not uploaded or copied; only the file name and size are noted.
        </p>
        {error && <p role="alert">{error}</p>}

        <form onSubmit={add} style={{ display: 'grid', gap: '0.75rem' }}>
          <label>
            Kind
            <select value={draft.type} onChange={(e) => set({ type: e.target.value })}>
              <option value="note">Note</option>
              <option value="file">File</option>
            </select>
          </label>
          {draft.type === 'file' && (
            <label>
              File
              <input
                type="file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  set({ fileName: file?.name || '', sizeBytes: file?.size ?? null });
                }}
              />
            </label>
          )}
          <label>
            Title
            <input value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label>
            Category
            <select value={draft.category} onChange={(e) => set({ category: e.target.value })}>
              {EVIDENCE_CATEGORIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Channel
            <select value={draft.channel} onChange={(e) => set({ channel: e.target.value })}>
              {CHANNELS.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Date submitted (leave empty if not sent yet)
            <input type="date" value={draft.submittedOn} onChange={(e) => set({ submittedOn: e.target.value })} />
          </label>
          <label>
            Private note
            <textarea value={draft.note} maxLength={1000} onChange={(e) => set({ note: e.target.value })} />
          </label>
          <button type="submit" className="btn">
            Add item
          </button>
        </form>

        <p aria-live="polite">
          <strong>{items.length} item(s) listed.</strong>
        </p>
        {groupByCategory(items).map((group) => (
          <section key={group.category}>
            <h2>{group.category}</h2>
            <ul>
              {group.items.map((item) => (
                <li key={item.id}>
                  {item.title} ({item.channel}, {item.submittedOn || 'not submitted'})
                  {item.fileName ? ` — ${item.fileName}` : ''}{' '}
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => keep(items.filter((entry) => entry.id !== item.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <label>
          <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} />{' '}
          Include my private notes in the export
        </label>
        <p>
          <button type="button" className="btn" disabled={items.length === 0} onClick={download}>
            Export manifest
          </button>{' '}
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!window.confirm('Delete the whole evidence list from this browser?')) return;
              const result = deleteAll();
              if (result.ok) setItems([]);
              setError(result.ok ? '' : result.error);
            }}
          >
            Delete everything
          </button>
        </p>
        <p>
          Retention: nothing expires on its own. Items stay until you remove them or clear this site&apos;s data.
          A file you exported is a separate copy that you must delete yourself.
        </p>
      </div>
    </div>
  );
}
