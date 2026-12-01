import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import { useModalKeyboard } from '../../hooks/useModalKeyboard';
import { DIRECTORY_KEYBOARD_GROUPS } from '../../data/serviceDirectoryKeyboardControls';
import {
  getControlGroups,
  loadHelpPrefs,
  saveHelpPrefs,
  shouldOpenHelp,
} from '../../services/directoryKeyboardHelpService';
import './DirectoryKeyboardHelp.css';

const KeyCombos = ({ keys }) =>
  keys.map((combo, i) => (
    <Fragment key={combo.join('+')}>
      {i > 0 && <span className="kbd-help-or">or</span>}
      {combo.map((key, j) => (
        <Fragment key={key}>
          {j > 0 && <span className="kbd-help-plus">+</span>}
          <kbd>{key}</kbd>
        </Fragment>
      ))}
    </Fragment>
  ));

const HelpDialog = ({ groups, onClose, shortcutEnabled, onShortcutChange, saveNotice }) => {
  // onClose must stay stable: useModalKeyboard re-runs (and moves focus) when it changes.
  const dialogRef = useModalKeyboard(true, onClose);
  const id = useId();
  const titleId = `${id}-title`;
  const introId = `${id}-intro`;
  const settingId = `${id}-setting`;

  return createPortal(
    <div
      className="kbd-help-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="kbd-help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={introId}
        tabIndex={-1}
      >
        <header className="kbd-help-header">
          <h2 id={titleId}>Keyboard help for the service directory</h2>
          <button type="button" className="compare-icon-btn" onClick={onClose} aria-label="Close keyboard help">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="kbd-help-body">
          <p id={introId} className="kbd-help-intro">
            These keys work on this page today. Your browser and screen reader keep all of their own shortcuts.
          </p>

          {groups.map((group) => (
            <section key={group.id} aria-labelledby={`${id}-${group.id}`}>
              <h3 id={`${id}-${group.id}`}>{group.title}</h3>
              {group.note && <p className="kbd-help-note">{group.note}</p>}
              <dl className="kbd-help-list">
                {group.controls.map((control) => (
                  <div key={control.action} className="kbd-help-row">
                    <dt>
                      <KeyCombos keys={control.keys} />
                    </dt>
                    <dd>
                      {control.shortcut && !shortcutEnabled
                        ? 'Turned off. Use the Keyboard help button to open this help.'
                        : control.action}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}

          <div className="kbd-help-setting">
            <label>
              <input
                type="checkbox"
                checked={shortcutEnabled}
                onChange={(event) => onShortcutChange(event.target.checked)}
                aria-describedby={settingId}
              />
              <span>
                Open this help with the <kbd>?</kbd> key
              </span>
            </label>
            <p id={settingId} className="kbd-help-note">
              Turn this off if the ? key clashes with your screen reader, browser or keyboard layout. The Keyboard
              help button always works.
            </p>
            <p className="kbd-help-note" role="status" aria-live="polite">
              {saveNotice}
            </p>
          </div>
        </div>

        <footer className="kbd-help-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
};

/**
 * "Keyboard help" button for the service directory plus the dialog it opens (#1976). The ? key
 * also opens it while focus is not in a text field; the person can turn that key off.
 */
const DirectoryKeyboardHelp = ({ groups = DIRECTORY_KEYBOARD_GROUPS }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [prefs, setPrefs] = useState(loadHelpPrefs);
  const [saveNotice, setSaveNotice] = useState('');
  const { shortcutEnabled } = prefs;
  const validGroups = getControlGroups(groups);

  const open = useCallback(() => {
    setSaveNotice('');
    setIsOpen(true);
  }, []);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    if (!shortcutEnabled) return undefined;
    const handleKeyDown = (event) => {
      const otherDialogOpen = Boolean(document.querySelector('[aria-modal="true"]'));
      if (!shouldOpenHelp(event, { enabled: true, otherDialogOpen })) return;
      event.preventDefault();
      open();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [shortcutEnabled, open]);

  const handleShortcutChange = (enabled) => {
    const next = { shortcutEnabled: enabled };
    setPrefs(next);
    if (!saveHelpPrefs(next)) {
      setSaveNotice('This browser did not save the change. It lasts until you leave this page.');
    } else {
      setSaveNotice(enabled ? 'The ? key opens this help again.' : 'The ? key is off. Use the Keyboard help button.');
    }
  };

  return (
    <>
      <button type="button" className="kbd-help-trigger" onClick={open} aria-haspopup="dialog">
        <Keyboard size={15} aria-hidden="true" />
        <span>Keyboard help</span>
        {shortcutEnabled && <kbd aria-hidden="true">?</kbd>}
      </button>
      {isOpen && (
        <HelpDialog
          groups={validGroups}
          onClose={close}
          shortcutEnabled={shortcutEnabled}
          onShortcutChange={handleShortcutChange}
          saveNotice={saveNotice}
        />
      )}
    </>
  );
};

export default DirectoryKeyboardHelp;
