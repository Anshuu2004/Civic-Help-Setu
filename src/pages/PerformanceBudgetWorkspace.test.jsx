import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import PerformanceBudgetWorkspace from './PerformanceBudgetWorkspace.jsx';

describe('PerformanceBudgetWorkspace', () => {
  it('renders accessible performance budgets, regression check form, and retry button', () => {
    const html = renderToStaticMarkup(<PerformanceBudgetWorkspace />);
    expect(html).toContain('Application Performance Budget');
    expect(html).toContain('Configured Budgets (Official Record)');
    expect(html).toContain('Evaluate Budgets');
    expect(html).toContain('Retry / Refresh Budgets');
  });
});
