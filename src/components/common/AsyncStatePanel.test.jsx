import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  LoadingState,
  EmptyState,
  ErrorState,
  AsyncStateContainer,
} from './AsyncStatePanel.jsx';

describe('AsyncStatePanel', () => {
  it('renders accessible LoadingState, EmptyState, and ErrorState with PII sanitization', () => {
    const loadingHtml = renderToStaticMarkup(<LoadingState title="Loading Services" message="Please wait..." />);
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain('Loading Services');

    const emptyHtml = renderToStaticMarkup(
      <EmptyState title="No Notices" message="Nothing here." actionLabel="Reload" onAction={() => {}} />
    );
    expect(emptyHtml).toContain('No Notices');
    expect(emptyHtml).toContain('Reload');

    const errorHtml = renderToStaticMarkup(
      <ErrorState
        title="Request Failed"
        message="Error for 1234 5678 9012"
        errorCode="503"
        onRetry={() => {}}
        retryCount={3}
        maxRetries={3}
      />
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Request Failed (503)');
    expect(errorHtml).toContain('[REDACTED_ID]');
    expect(errorHtml).not.toContain('1234 5678 9012');
    expect(errorHtml).toContain('Retry Limit Reached');
  });

  it('renders children when AsyncStateContainer status is ready', () => {
    const readyHtml = renderToStaticMarkup(
      <AsyncStateContainer status="ready">
        <p>Loaded Content</p>
      </AsyncStateContainer>
    );
    expect(readyHtml).toContain('Loaded Content');
  });
});
