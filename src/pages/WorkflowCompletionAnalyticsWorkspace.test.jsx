import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WorkflowCompletionAnalyticsWorkspace from './WorkflowCompletionAnalyticsWorkspace';

describe('WorkflowCompletionAnalyticsWorkspace', () => {
  it('renders accessible headings, opt-in toggle, and zero-identifier notice', () => {
    const html = renderToStaticMarkup(<WorkflowCompletionAnalyticsWorkspace />);
    expect(html).toContain('Civic Service Workflow Completion Analytics');
    expect(html).toContain('Opt-in to aggregate step completion metrics (zero identifiers)');
    expect(html).toContain('All Allowlisted Workflows');
  });
});
