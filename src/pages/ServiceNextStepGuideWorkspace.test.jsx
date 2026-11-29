import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ServiceNextStepGuideWorkspace from './ServiceNextStepGuideWorkspace.jsx';

describe('ServiceNextStepGuideWorkspace', () => {
  it('renders accessible service selector, context inputs, and next-step guidance section', () => {
    const html = renderToStaticMarkup(<ServiceNextStepGuideWorkspace />);
    expect(html).toContain('Rules-Based Next-Step Guide');
    expect(html).toContain('Step 1: Select Service &amp; Current State (Citizen-Entered Context)');
    expect(html).toContain('Show Recommended Next Steps');
    expect(html).toContain('Recommended Next Steps');
  });
});
