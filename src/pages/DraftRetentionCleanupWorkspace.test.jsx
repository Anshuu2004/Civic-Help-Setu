import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import DraftRetentionCleanupWorkspace from './DraftRetentionCleanupWorkspace.jsx';

describe('DraftRetentionCleanupWorkspace', () => {
  it('renders accessible retention policies, dry-run/enforce controls, and retry button', () => {
    const html = renderToStaticMarkup(<DraftRetentionCleanupWorkspace actorId="maint-ssr" role="maintainer" />);
    expect(html).toContain('Draft Data Retention Policy');
    expect(html).toContain('Published Draft Retention Policies (Official Record)');
    expect(html).toContain('Run Dry-Run Preview');
    expect(html).toContain('Enforce Cleanup (Admin/Maintainer)');
    expect(html).toContain('Retry / Refresh Policies');
  });
});
