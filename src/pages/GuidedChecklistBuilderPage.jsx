import { useState } from 'react';
import {
  ITEM_MAX_LENGTH,
  MAX_SERVICES,
  addOwnItem,
  buildGuidedChecklist,
  checklistProgress,
  checklistServices,
  loadDraft,
  saveDraft,
} from '../services/guidedChecklistService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

function Items({ items, done, onToggle }) {
  return (
    <ul style={{ listStyle: 'none', padding: 0 }}>
      {items.map((item) => (
        <li key={item.id}>
          <label>
            <input type="checkbox" checked={done.includes(item.id)} onChange={() => onToggle(item.id)} /> {item.label}
          </label>
          {item.neededFor && <small> ({item.neededFor.join(', ')})</small>}
        </li>
      ))}
    </ul>
  );
}

export default function GuidedChecklistBuilderPage() {
  const [loaded, setLoaded] = useState(() => loadDraft());
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const { draft } = loaded;
  const checklist = buildGuidedChecklist(draft.serviceIds, draft.ownItems);
  const progress = checklistProgress(checklist, draft.done);

  const update = (next) => {
    setLoaded({ ok: true, draft: next });
    const result = saveDraft(next);
    setError(result.ok ? '' : result.error);
  };

  const flip = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const toggleDone = (id) => update({ ...draft, done: flip(draft.done, id) });

  const handleAdd = (event) => {
    event.preventDefault();
    const result = addOwnItem(draft, text);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setText('');
    update(result.draft);
  };

  return (
    <div className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <h1>Guided application checklist</h1>
        <p>
          Planning several applications together? Choose up to {MAX_SERVICES}, collect the documents once, follow
          the steps and add your own reminders. Saved on this device only.
        </p>

        {(!loaded.ok || error) && (
          <div role="alert">
            <p>{error || loaded.error}</p>
            <button type="button" className="btn" onClick={() => { setLoaded(loadDraft()); setError(''); }}>
              Retry
            </button>
          </div>
        )}

        <h2>1. Choose applications</h2>
        <fieldset style={{ maxHeight: 220, overflow: 'auto' }}>
          <legend>
            {draft.serviceIds.length} of {MAX_SERVICES} chosen
          </legend>
          {checklistServices().map((service) => (
            <label key={service.id} style={{ display: 'block' }}>
              <input
                type="checkbox"
                checked={draft.serviceIds.includes(service.id)}
                disabled={!draft.serviceIds.includes(service.id) && draft.serviceIds.length >= MAX_SERVICES}
                onChange={() => update({ ...draft, serviceIds: flip(draft.serviceIds, service.id) })}
              />{' '}
              {service.name}
            </label>
          ))}
        </fieldset>

        <p aria-live="polite">
          <strong>
            {progress.done} of {progress.total} done
          </strong>
        </p>

        <h2>2. Gather documents</h2>
        {checklist.documents.length === 0 ? (
          <p>Choose an application to see its documents.</p>
        ) : (
          <Items items={checklist.documents} done={draft.done} onToggle={toggleDone} />
        )}

        <h2>3. Follow the steps</h2>
        {checklist.stepGroups.map((group) => (
          <section key={group.serviceId}>
            <h3>{group.serviceName}</h3>
            {group.steps.length === 0 ? (
              <p>No steps are published for this service.</p>
            ) : (
              <Items items={group.steps} done={draft.done} onToggle={toggleDone} />
            )}
            <p>
              {group.source ? (
                <a href={safeHttpUrl(group.source.url) || undefined} target="_blank" rel="noopener noreferrer">
                  {group.source.name}
                </a>
              ) : (
                'No official source linked'
              )}
              . Last verified: {group.lastVerified || 'unknown'}.
            </p>
          </section>
        ))}

        <h2>4. Your own reminders</h2>
        <form onSubmit={handleAdd}>
          <label>
            Reminder (no ID numbers or passwords)
            <input type="text" maxLength={ITEM_MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />
          </label>{' '}
          <button type="submit" className="btn btn-primary">
            Add
          </button>
        </form>
        <Items items={checklist.ownItems} done={draft.done} onToggle={toggleDone} />

        <button type="button" className="btn" onClick={() => window.print()}>
          Print
        </button>{' '}
        <button type="button" className="btn" onClick={() => update({ serviceIds: [], done: [], ownItems: [] })}>
          Start again
        </button>
      </div>
    </div>
  );
}
