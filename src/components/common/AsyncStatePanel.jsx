/**
 * src/components/common/AsyncStatePanel.jsx
 *
 * Reusable, accessible Loading, Empty, Error, and Retry UI states (#1586).
 */

import './AsyncStatePanel.css';
import { sanitizeErrorMessage } from '../../services/asyncRetryPolicyService.js';

export function LoadingState({
  title = 'Loading',
  message = 'Fetching records...',
  compact = false,
}) {
  return (
    <div
      className={`chs-state-panel chs-state-panel--loading${compact ? ' chs-state-panel--compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <h3 className="chs-state-panel__title">{title}</h3>
      <p className="chs-state-panel__message">{message}</p>
    </div>
  );
}

export function EmptyState({
  title = 'No records found',
  message = 'There are no items to display right now.',
  actionLabel = '',
  onAction = null,
  provenanceNote = '',
  compact = false,
}) {
  return (
    <div
      className={`chs-state-panel chs-state-panel--empty${compact ? ' chs-state-panel--compact' : ''}`}
      role="status"
      aria-live="polite"
    >
      <h3 className="chs-state-panel__title">{title}</h3>
      <p className="chs-state-panel__message">{message}</p>
      {provenanceNote && <p className="chs-state-panel__message"><small>{provenanceNote}</small></p>}
      {actionLabel && typeof onAction === 'function' && (
        <div className="chs-state-panel__actions">
          <button type="button" className="chs-state-panel__btn" onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load data',
  message = '',
  errorCode = '',
  onRetry = null,
  retryLabel = 'Retry',
  retryCount = 0,
  maxRetries = 3,
  isRetrying = false,
  fallbackContent = null,
  compact = false,
}) {
  const safeMessage = sanitizeErrorMessage(message);
  const exhausted = retryCount >= maxRetries;

  return (
    <div
      className={`chs-state-panel chs-state-panel--error${compact ? ' chs-state-panel--compact' : ''}`}
      role="alert"
      aria-live="assertive"
    >
      <h3 className="chs-state-panel__title">
        {title}{errorCode ? ` (${errorCode})` : ''}
      </h3>
      <p className="chs-state-panel__message">{safeMessage}</p>
      <div className="chs-state-panel__actions">
        {typeof onRetry === 'function' && (
          <button
            type="button"
            className="chs-state-panel__btn"
            onClick={onRetry}
            disabled={isRetrying || exhausted}
          >
            {isRetrying ? 'Retrying...' : exhausted ? 'Retry Limit Reached' : retryLabel}
          </button>
        )}
      </div>
      {fallbackContent}
    </div>
  );
}

export function AsyncStateContainer({
  status = 'ready',
  loadingProps = {},
  emptyProps = {},
  errorProps = {},
  children = null,
}) {
  if (status === 'loading') return <LoadingState {...loadingProps} />;
  if (status === 'empty') return <EmptyState {...emptyProps} />;
  if (status === 'error') return <ErrorState {...errorProps} />;
  return children;
}
