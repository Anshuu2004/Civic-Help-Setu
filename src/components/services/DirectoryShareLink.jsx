import { useEffect, useId, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import { copyLinkToClipboard, OMITTED_FILTER_LABELS } from '../../services/directoryShareLinkService';
import './DirectoryShareLink.css';

/**
 * "Copy Shareable Link" for the service directory (#1964).
 *
 * Shows a visible result for everyone, not only for screen readers: either "copied", or a
 * read-only field with the link to copy by hand when the browser blocks the clipboard. It also
 * says which choices the link leaves out. The result hides itself as soon as the filters change
 * (`resetKey`), so an out-of-date link is never on screen.
 *
 * @param {{ buildLink: () => { url: string, omitted?: string[] }, resetKey?: string }} props
 */
const DirectoryShareLink = ({ buildLink, resetKey = '' }) => {
  const [result, setResult] = useState(null);
  const buttonRef = useRef(null);
  const fieldRef = useRef(null);
  const fieldId = useId();
  const visible = result && result.resetKey === resetKey ? result : null;

  // When the link has to be copied by hand, put it under the cursor ready for Ctrl+C / long-press.
  useEffect(() => {
    if (visible?.status === 'manual' && fieldRef.current) {
      fieldRef.current.focus();
      fieldRef.current.select();
    }
  }, [visible]);

  const handleCopy = async () => {
    const link = buildLink();
    const status = await copyLinkToClipboard(link.url);
    setResult({ status, url: link.url, omitted: link.omitted || [], resetKey });
  };

  const handleDismiss = () => {
    setResult(null);
    buttonRef.current?.focus();
  };

  const omittedText = (visible?.omitted || []).map((key) => OMITTED_FILTER_LABELS[key]).filter(Boolean);

  return (
    <div className="dir-share">
      <button
        ref={buttonRef}
        type="button"
        onClick={handleCopy}
        className="btn btn-outline dir-share-button"
      >
        <Share2 size={14} aria-hidden="true" />
        <span>Copy Shareable Link</span>
      </button>

      <div className={visible ? 'dir-share-panel' : undefined} data-status={visible?.status}>
        <div role="status" aria-live="polite">
          {visible && (
            <>
              <p className="dir-share-message">
                {visible.status === 'copied'
                  ? 'Link copied. It opens the directory with the same search, filters and sort.'
                  : 'Your browser did not let this page copy the link. Select the link below and copy it.'}
              </p>
              {omittedText.length > 0 && (
                <p className="dir-share-note">Not included in the link: {omittedText.join('; ')}.</p>
              )}
            </>
          )}
        </div>
        {visible?.status === 'manual' && (
          <div className="dir-share-field">
            <label htmlFor={fieldId}>Shareable directory link</label>
            <input
              id={fieldId}
              ref={fieldRef}
              type="text"
              readOnly
              value={visible.url}
              onFocus={(event) => event.target.select()}
            />
          </div>
        )}
        {visible && (
          <button type="button" className="dir-share-dismiss" onClick={handleDismiss}>
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
};

export default DirectoryShareLink;
