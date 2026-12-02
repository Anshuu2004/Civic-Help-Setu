import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CheckSquare, Info, RotateCcw, Save, Square, Trash2 } from 'lucide-react';
import {
  CHECKLIST_STORAGE_KEY,
  createChecklistSession,
} from '../services/checklistStorage';
import { getCurrentActor, subscribeActor } from '../services/accessControl';
import { summarizeRequirementProgress } from '../services/requirementTypes';
import RequirementNote from './RequirementNote';

const STATUS_TEXT = {
  saving: 'Saving...',
  saved: 'All changes saved locally in this browser.',
  updated: 'Resumed saved checklist progress.',
  forbidden:
    'Progress saved here belongs to another account. Your ticks are not being saved.',
};

const formatSavedTime = (isoString) => {
  if (!isoString) return '';
  const timestamp = Date.parse(isoString);
  if (Number.isNaN(timestamp)) return '';
  try {
    return new Date(timestamp).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return isoString;
  }
};

// `items` is an array of labels. Pass `checklistId` to save progress in the
// browser; without it the list only lives in memory, as before.
// `requirements` is an optional map of item label -> { type, condition, source }
// (see requirementTypes.js). When given, each item shows its type and progress
// counts official requirements only.
const Checklist = ({ items = [], checklistId, label = 'Checklist', requirements, storage }) => {
  const itemsKey = items.join('\u0000');
  const getActorId = () => getCurrentActor()?.id ?? null;
  // Saved progress is per account, so start over when the account changes.
  const actorId = useSyncExternalStore(subscribeActor, getActorId, getActorId);
  const session = useMemo(
    () =>
      createChecklistSession(
        storage !== undefined
          ? { id: checklistId, items, storage }
          : { id: checklistId, items }
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [checklistId, itemsKey, actorId, storage]
  );

  const { checked, status } = useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState
  );
  const meta = useSyncExternalStore(
    session.subscribe,
    session.getMeta,
    session.getMeta
  );

  // Remember which session asked, so the question does not carry over to
  // another checklist or account.
  const [confirmingFor, setConfirmingFor] = useState(null);
  const [actionMessage, setActionMessage] = useState('');
  const checkboxRefs = useRef({});
  const resetButtonRef = useRef(null);
  const restoreResetFocusRef = useRef(false);

  useEffect(() => {
    if (restoreResetFocusRef.current && confirmingFor === null && resetButtonRef.current) {
      restoreResetFocusRef.current = false;
      resetButtonRef.current.focus();
    }
  }, [confirmingFor]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onStorage = (event) => {
      if (event.key === null || event.key === CHECKLIST_STORAGE_KEY) {
        session.refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [session]);

  const persisted = Boolean(checklistId);
  const done = items.filter((item) => checked.includes(item)).length;
  const remaining = Math.max(0, items.length - done);
  const firstUncheckedItem = items.find((item) => !checked.includes(item)) ?? null;
  const blocked = status === 'conflict';
  const canReset = (done > 0 || meta.hasSavedEntry) && !blocked && status !== 'forbidden';
  const confirming = canReset && confirmingFor === session;

  const resetProgress = () => {
    session.deleteChecklistData();
    setConfirmingFor(null);
    setActionMessage('Saved checklist progress cleared from this browser.');
  };

  const handleSaveProgress = () => {
    session.saveNow();
    const nextState = session.getState();
    if (nextState.status === 'saved') {
      setActionMessage('Checklist progress saved in this browser.');
    } else if (nextState.status === 'error') {
      setActionMessage('');
    }
  };

  const handleResumeSaved = () => {
    session.resume();
    const nextState = session.getState();
    if (nextState.checked.length > 0) {
      setActionMessage('Resumed saved checklist progress.');
    } else {
      setActionMessage('No saved checklist progress found to resume.');
    }
  };

  const handleJumpToRemaining = () => {
    if (!firstUncheckedItem) return;
    const targetInput = checkboxRefs.current[firstUncheckedItem];
    if (targetInput && typeof targetInput.focus === 'function') {
      targetInput.focus();
      if (typeof targetInput.scrollIntoView === 'function') {
        targetInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  };

  const summary = requirements
    ? summarizeRequirementProgress(items, checked, requirements)
    : null;
  const formattedSavedAt = formatSavedTime(meta.updatedAt);

  return (
    <div className="cl-root">
      <div className="cl-header-meta">
        <p className="cl-progress">
          {summary ? (
            <>
              {summary.mandatoryTotal === 0
                ? 'No official requirements confirmed'
                : `${summary.mandatoryDone} of ${summary.mandatoryTotal} official requirements completed`}
              {items.length > 0 && (
                <span className="cl-remaining">
                  {' · '}
                  {remaining === 0
                    ? 'All checklist items checked'
                    : `${remaining} checklist ${remaining === 1 ? 'item' : 'items'} remaining`}
                </span>
              )}
            </>
          ) : items.length === 0 ? (
            '0 of 0 completed'
          ) : (
            `${done} of ${items.length} completed · ${remaining} remaining`
          )}
        </p>
        {summary && (summary.conditionalCount + summary.optionalCount + summary.unverifiedCount > 0) && (
          <p className="cl-progress">
            Not counted above:
            {[
              summary.conditionalCount && ` ${summary.conditionalCount} conditional`,
              summary.optionalCount && ` ${summary.optionalCount} optional`,
              summary.unverifiedCount && ` ${summary.unverifiedCount} not verified`,
            ].filter(Boolean).join(',')}
            .
          </p>
        )}
      </div>

      {persisted && meta.resumedFromStorage && items.length > 0 && status !== 'forbidden' && !meta.storageIssue && (
        <div className="cl-resume-banner" role="status">
          <div className="cl-resume-text">
            <strong>Saved progress resumed:</strong> {done} of {items.length} done, {remaining} remaining
            {formattedSavedAt ? ` (last saved ${formattedSavedAt})` : ''}.
          </div>
          {firstUncheckedItem && (
            <button
              type="button"
              className="btn btn-secondary cl-action-btn"
              onClick={handleJumpToRemaining}
            >
              Continue next remaining
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <p className="cl-empty">No documents are listed for this service yet. Check with the official source before you visit.</p>
      ) : (
      <ul className="cl-list" aria-label={label}>
        {items.map((item) => {
          const isChecked = checked.includes(item);
          const reqType = requirements?.[item]?.type;
          return (
            <li
              key={item}
              className={`cl-item${reqType ? ` cl-item--${reqType}` : ''}${isChecked ? ' is-done' : ''}`}
            >
              <label className="cl-label">
                <input
                  ref={(node) => {
                    if (node) checkboxRefs.current[item] = node;
                    else delete checkboxRefs.current[item];
                  }}
                  type="checkbox"
                  className="cl-input"
                  checked={isChecked}
                  disabled={blocked}
                  onChange={() => {
                    setActionMessage('');
                    session.toggle(item);
                  }}
                />
                <span className="cl-box" aria-hidden="true">
                  {isChecked ? <CheckSquare size={22} /> : <Square size={22} />}
                </span>
                <span className="cl-text">
                  {item}
                  {requirements && <RequirementNote requirement={requirements[item]} />}
                </span>
                <span className="cl-state">{isChecked ? 'Done' : 'To do'}</span>
              </label>
            </li>
          );
        })}
      </ul>
      )}

      <p className="cl-status" role="status" aria-live="polite">
        {STATUS_TEXT[status] || actionMessage || ''}
      </p>

      {persisted && items.length > 0 && status !== 'forbidden' && (
        <div className="cl-toolbar" role="group" aria-label="Checklist save and reset controls">
          <button
            type="button"
            className="btn btn-secondary cl-action-btn"
            disabled={blocked}
            onClick={handleSaveProgress}
          >
            <Save size={15} aria-hidden="true" />
            Save progress
          </button>

          {meta.hasSavedEntry && (
            <button
              type="button"
              className="btn btn-secondary cl-action-btn"
              disabled={blocked}
              onClick={handleResumeSaved}
            >
              <RotateCcw size={15} aria-hidden="true" />
              Resume saved
            </button>
          )}

          {canReset && !confirming && (
            <button
              ref={resetButtonRef}
              type="button"
              className="btn btn-secondary cl-action-btn cl-action-btn--danger"
              aria-label="Reset progress and delete saved checklist"
              onClick={() => setConfirmingFor(session)}
            >
              <Trash2 size={15} aria-hidden="true" />
              Reset progress
            </button>
          )}
        </div>
      )}

      {persisted && items.length === 0 && canReset && !confirming && (
        <div className="cl-toolbar" role="group" aria-label="Checklist reset controls">
          <button
            ref={resetButtonRef}
            type="button"
            className="btn btn-secondary cl-action-btn cl-action-btn--danger"
            aria-label="Reset progress and delete saved checklist"
            onClick={() => setConfirmingFor(session)}
          >
            <Trash2 size={15} aria-hidden="true" />
            Reset progress
          </button>
        </div>
      )}

      {confirming && (
        <div className="cl-actions cl-confirm" role="group" aria-label="Confirm reset">
          <span>Clear all ticks and delete saved progress from this browser?</span>
          <button
            type="button"
            className="btn btn-secondary cl-action-btn cl-action-btn--danger"
            onClick={resetProgress}
          >
            Yes, clear all
          </button>
          <button
            type="button"
            className="btn btn-secondary cl-action-btn"
            onClick={() => {
              restoreResetFocusRef.current = true;
              setConfirmingFor(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {persisted && (
        <p className="cl-storage-note">
          <Info size={14} aria-hidden="true" />
          <span>
            Saved locally in this browser&apos;s storage (<code>localStorage</code>) on this device — no account required.
            Separate from official application submission. Identity documents and sensitive form values are never stored here.
            You can clear or delete saved checklist data from this browser anytime once progress is saved.
          </span>
        </p>
      )}

      {persisted && meta.storageIssue === 'unavailable' && (
        <div className="cl-alert cl-alert-error" role="alert">
          <span>
            Browser storage is unavailable in this session. You can still use this checklist in memory,
            but progress will not be saved after you leave.
          </span>
          {status === 'error' && (
            <button type="button" className="btn btn-secondary cl-action-btn" onClick={session.retry}>
              Retry saving
            </button>
          )}
        </div>
      )}

      {persisted && meta.storageIssue === 'malformed' && (
        <div className="cl-alert cl-alert-conflict" role="alert">
          <span>
            Previously saved checklist data in this browser was malformed and safely ignored so you can continue cleanly.
          </span>
          <button
            type="button"
            className="btn btn-secondary cl-action-btn"
            onClick={() => {
              session.clearCorruptedData();
              setActionMessage('Unreadable checklist data cleared from this browser.');
            }}
          >
            Clear unreadable data
          </button>
        </div>
      )}

      {status === 'error' && meta.storageIssue !== 'unavailable' && (
        <div className="cl-alert cl-alert-error" role="alert">
          <span>
            Your changes could not be saved in this browser. They are shown here
            but may be lost if you leave.
          </span>
          <button type="button" className="btn btn-secondary cl-action-btn" onClick={session.retry}>
            Retry saving
          </button>
        </div>
      )}

      {status === 'conflict' && (
        <div className="cl-alert cl-alert-conflict" role="alert">
          <span>
            This checklist was changed in another tab or window, so your latest
            change was not saved. Choose which version to keep.
          </span>
          <span className="cl-actions">
            <button type="button" className="btn btn-secondary cl-action-btn" onClick={session.reloadLatest}>
              Load latest version
            </button>
            <button type="button" className="btn btn-secondary cl-action-btn" onClick={session.overwrite}>
              Keep mine and save
            </button>
          </span>
        </div>
      )}
    </div>
  );
};
export default Checklist;
